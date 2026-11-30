// client_sound.js: CS:GO's "play <sound>" sent through a point_clientcommand, for CS2 (cs_script / point_script).
//
// What CS:GO did: point_clientcommand ran "play <sound>" on the activator's own client, so only that player heard it, at full volume
// and not placed in the world (mg_mario_party: the item reel and pipe sounds when a player touches a trigger).
// What CS2 has (CS2 server.dll, read 2026-11-25): point_soundevent's StartSoundOnSingleClient <n> plays its sound to one client, n being
// that player's slot (it builds a one-player recipient filter from the slot); To Local Player drops the source entity, so the sound has
// no place. A map output can't fill in "the activator's slot", hence this script.
//
// SETUP: vmap_asset_slop_import.py (CLIENT_SOUNDS) puts the importer-dropped outputs back as RunScriptInput csnd_<key> to the point_script
// client_sound, adds a point_soundevent client_sound__<key> (To Local Player, the converted sound's event) per sound and writes the keys
// below. Nothing to set by hand.
// Written against Valve's point_script.d.ts. Not run in CS2.
//
// Console (sv_cheats 1): csnd_log 0|1, csnd_mode 1|2, csnd_test [n].

import { Instance } from "cs_script/point_script";
import * as CS_API from "cs_script/point_script";
// Valve's point_script.d.ts marks Instance.Msg, FindEntitiesByName / Class, EntFireAtName, ConnectOutput, RegisterCheatCommand,
// ServerCommand ... as "will be removed in a future update". While the game still has them they are called exactly as before; once
// it does not, the same calls go to their replacements (Console, Entities, OnModifyPlayerDamage), so the script keeps working.
const csApi = (() => {
    const I = /** @type {any} */ (Instance), C = /** @type {any} */ (CS_API).Console, E = /** @type {any} */ (CS_API).Entities;
    const old = (n) => typeof I[n] === "function";
    const con = (n) => (old(n) ? (...a) => I[n](...a) : C && typeof C[n] === "function" ? (...a) => C[n](...a) : undefined);
    return {
        Msg: old("Msg") ? (t) => I.Msg(t) : (t) => C.Log(t),
        ClientCommand: con("ClientCommand"),
        ServerCommand: con("ServerCommand"),
        RegisterCheatCommand: con("RegisterCheatCommand"),
        FindEntitiesByName: old("FindEntitiesByName") ? (n) => I.FindEntitiesByName(n) : (n) => E.FindByName(n),
        FindEntitiesByClass: old("FindEntitiesByClass") ? (c) => I.FindEntitiesByClass(c) : (c) => E.FindByClass(c),
        FindEntityByName: old("FindEntityByName") ? (n) => I.FindEntityByName(n) : (n) => E.FindByName(n)[0],
        EntFireAtName: old("EntFireAtName") ? (cfg) => I.EntFireAtName(cfg) : (cfg) => E.FireInput(cfg),
        ConnectOutput: old("ConnectOutput") ? (target, output, callback) => I.ConnectOutput(target, output, callback) : (target, output, callback) => E.ConnectOutput({ target, output, callback }),
        DisconnectOutput: old("DisconnectOutput") ? (id) => I.DisconnectOutput(id) : (id) => E.DisconnectOutput(id),
        OnBeforePlayerDamage: old("OnBeforePlayerDamage") ? (f) => I.OnBeforePlayerDamage(f) : (f) => I.OnModifyPlayerDamage(f),
    };
})();

/** map -> [[key, point_soundevent name, sound file]] */
const DATA = /*CSND_DATA_BEGIN*/{}/*CSND_DATA_END*/;

let LOG = 0;
const say = (s) => csApi.Msg(`[client_sound] ${s}`);

function mapEntries() {
    let name = "";
    try {
        name = String(Instance.GetMapName() || "");
    } catch (e) {
        name = "";
    }
    name = name.replace(/\\/g, "/").split("/").pop().replace(/\.vpk$|\.vmap$/i, "").toLowerCase();
    if (DATA[name]) return DATA[name];
    const keys = Object.keys(DATA);
    return keys.length === 1 ? DATA[keys[0]] : [];
}

/** the player slot of whatever fired the output: a player's pawn (the usual activator of a trigger) or its controller */
function slotOf(who) {
    if (!who || !who.IsValid()) return -1;
    let c;
    try {
        c = typeof who.GetPlayerController === "function" ? who.GetPlayerController() : undefined;
    } catch (e) {
        c = undefined;
    }
    if (!c && typeof who.GetPlayerSlot === "function") c = who;
    try {
        return c && c.IsValid() ? c.GetPlayerSlot() : -1;
    } catch (e) {
        return -1;
    }
}

// MODE 1: point_soundevent StartSoundOnSingleClient <slot>. MODE 2: the client command CS:GO used, "play <sound file>", sent to that
// one client with csApi.ClientCommand (works only if CS2 lets a server run "play" on a client). csnd_mode switches, for testing.
let MODE = 1;

function play(key, ent, file, who, why) {
    const slot = slotOf(who);
    if (slot < 0) {
        if (LOG) say(`${why}: the activator is not a player: nothing played (CS:GO's client command had no client either)`);
        return;
    }
    if (MODE === 2 && file) csApi.ClientCommand(slot, `play ${file}`);
    else csApi.EntFireAtName({ name: ent, input: "StartSoundOnSingleClient", value: slot });
    if (LOG) say(`${why}: ${MODE === 2 && file ? `client command play ${file}` : `${ent} StartSoundOnSingleClient`} for player slot ${slot}`);
}

const entries = mapEntries();
for (const [key, ent, file] of entries) {
    Instance.OnScriptInput(`csnd_${key}`, ({ activator }) => play(key, ent, file, activator, `csnd_${key}`));
}

if (typeof csApi.RegisterCheatCommand === "function") {
    csApi.RegisterCheatCommand("csnd_log", (a) => {
        LOG = Number(String(a === undefined ? "" : a).trim()) ? 1 : 0;
        say(`log ${LOG}; mode ${MODE}; ${entries.length} sound(s): ${entries.map((e) => e[0]).join(", ")}`);
    });
    csApi.RegisterCheatCommand("csnd_mode", (a) => {
        MODE = Number(String(a === undefined ? "" : a).trim()) === 2 ? 2 : 1;
        say(`mode ${MODE} (1 = point_soundevent to one client, 2 = client command play)`);
    });
    // csnd_test [n]: play sound n (0 = the first) to every player, the current way
    csApi.RegisterCheatCommand("csnd_test", (a) => {
        const e = entries[Number(String(a === undefined ? "" : a).trim()) || 0];
        if (!e) return say("no such sound");
        for (const c of csApi.FindEntitiesByClass("cs_player_controller")) play(e[0], e[1], e[2], c, `csnd_test ${e[0]}`);
    });
}
