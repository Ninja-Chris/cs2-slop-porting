// view_control.js: CS:GO's point_viewcontrol for CS2 (the entity is gone there), through cs_script's custom player camera.
//
// What CS:GO did (Source SDK 2013 triggers.cpp CTriggerCamera; not re-read in CS:GO's own server.dll):
//   - Enable: the activator (the first player when it is not one) sees through the camera: from the entity's place and angles, or from
//     his own eyes with "Start At Player" (1). His view model is hidden; he can still move unless "Freeze Player" (4).
//   - every frame the camera turns towards its target ("Follow Player" (2): the player): its turning speed is the angle left x
//     trackspeed x the frame time, so it eases in (about 1.6 s to cover two thirds at the default 40); "Snap to goal angles" (16)
//     points it there at once. The entity can be parented or moved; the view goes with it.
//   - it ends on Disable, after "wait" seconds unless "Infinite Hold Time" (8), and at once when it has no target and no infinite hold.
//     Then OnEndFollow fires and the player has his own view again.
// What this script does: the same with CustomPlayerCamera in CONTROLLED mode, moved every tick to the stand-in entity's place and the
// eased angles. The camera also ends when its player dies, and every camera ends at a new round.
// "Freeze Player" (4): CS:GO set FL_FROZEN, which empties the player's movement and buttons (gravity and pushes still act). Here:
// while he holds a movement key he is kept where he stood when the camera took him (the way game_ui.js holds its players), and a
// jump is taken back.
// Not copied: Make Player non-solid (32), Interruptable By Player (64), the fov keys, "moveto" (a path for the camera to travel)
// and hiding the view model, should the custom camera not do that itself.
//
// SETUP: vmap_asset_slop_import.py (VIEWCONTROL_SCRIPT) turns each named point_viewcontrol into an info_target of the same name and
//   <output> <it> Enable / Disable  into  <output> view_control RunScriptInput vc_<k>_on / vc_<k>_off. OnEndFollow outputs move to a
//   logic_relay <name>__endfollow (OnTrigger), which this script triggers. The data block holds each map's cameras.
//
// Written against Valve's point_script.d.ts (CustomPlayerCamera is marked experimental there). Not run in CS2.
//
// Console (sv_cheats 1): vc_log 0|1.

import { Instance, CustomCameraMode, CSInputs } from "cs_script/point_script";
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

/** map -> [[k, stand-in entity name, target name, spawnflags, wait, trackspeed, relay name ("" = no OnEndFollow)]] */
const DATA = /*VC_DATA_BEGIN*/{}/*VC_DATA_END*/;

const SF_START_AT_PLAYER = 1, SF_FOLLOW_PLAYER = 2, SF_FREEZE = 4, SF_INFINITE = 8, SF_SNAP = 16;
const FRAME = 1 / 64;            // CS:GO's frame time in "angle left x trackspeed x frame time"

let LOG = 0;
const say = (s) => csApi.Msg(`[view_control] ${s}`);

let thinkSetTo = null;
function setThinkOnce(fn) {
    if (thinkSetTo === fn) return;
    try {
        Instance.SetThink(fn);
    } catch (e) {
        if (!String(e).includes("already registered")) throw e;
    }
    thinkSetTo = fn;
}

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

function pawnOf(who) {
    if (!who || !who.IsValid()) return undefined;
    if (typeof who.GetPlayerPawn === "function") return who.GetPlayerPawn();           // a controller
    return typeof who.GetPlayerController === "function" ? who : undefined;            // a pawn
}

function firstPlayer() {
    for (const p of csApi.FindEntitiesByClass("player")) {
        if (p && p.IsValid() && p.IsAlive()) return p;
    }
    return undefined;
}

const norm = (a) => {
    a = a % 360;
    return a > 180 ? a - 360 : a < -180 ? a + 360 : a;
};

/** pitch and yaw looking from a to b (Source's VectorAngles) */
function lookAngles(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const flat = Math.hypot(dx, dy);
    if (flat < 1e-6 && Math.abs(dz) < 1e-6) return undefined;
    return { pitch: norm(Math.atan2(-dz, flat) * 180 / Math.PI), yaw: norm(Math.atan2(dy, dx) * 180 / Math.PI), roll: 0 };
}

/** k -> {k, name, target, flags, wait, track, relay, pawn, cam, pos, ang, until, last} */
const cams = new Map();
for (const [k, name, target, flags, wait, track, relay] of mapEntries()) {
    cams.set(String(k), { k: String(k), name, target, flags: Number(flags) || 0, wait: Number(wait) || 0, track: Number(track) || 0, relay,
        pawn: undefined, cam: undefined, pos: undefined, ang: undefined, until: -1, last: 0 });
}

function place(c) {
    const e = csApi.FindEntityByName(c.name);
    return e && e.IsValid() ? e : undefined;
}

function goal(c, from) {
    let at;
    if (c.flags & SF_FOLLOW_PLAYER) {
        at = c.pawn && c.pawn.IsValid() ? c.pawn.GetEyePosition() : undefined;
    } else if (c.target) {
        const t = csApi.FindEntityByName(c.target);
        at = t && t.IsValid() ? t.GetAbsOrigin() : undefined;
    }
    return at ? lookAngles(from, at) : undefined;
}

function disable(c, why) {
    const pawn = c.pawn;
    if (!pawn) return;
    c.pawn = undefined;
    try {
        if (c.cam && c.cam.IsValid()) c.cam.SetMode(CustomCameraMode.DISABLED);
    } catch (e) {
        say(`${c.name}: could not give the view back (${e})`);
    }
    c.cam = undefined;
    if (c.relay) csApi.EntFireAtName({ name: c.relay, input: "Trigger", activator: pawn.IsValid() ? pawn : undefined });
    if (LOG) say(`${c.name}: off (${why})`);
}

function enable(c, who) {
    const pawn = pawnOf(who) || firstPlayer();
    if (!pawn || !pawn.IsValid()) {
        if (LOG) say(`${c.name}: Enable with no player in the game: ignored`);
        return;
    }
    if (c.pawn && c.pawn !== pawn) disable(c, "another player took it");
    for (const o of cams.values()) {
        if (o !== c && o.pawn === pawn) disable(o, "its player went to another camera");
    }
    const e = place(c);
    if (!e) {
        say(`${c.name}: its stand-in entity is not in the map`);
        return;
    }
    if (typeof pawn.GetCustomCamera !== "function") {
        say("this CS2 build has no CSPlayerPawn.GetCustomCamera: the camera can't be shown");
        return;
    }
    c.pawn = pawn;
    c.hold = undefined;
    c.cam = pawn.GetCustomCamera();
    const now = Instance.GetGameTime();
    c.until = c.flags & SF_INFINITE ? -1 : now + c.wait;
    c.last = now;
    if (c.flags & SF_START_AT_PLAYER) {
        c.pos = pawn.GetEyePosition();
        c.ang = pawn.GetEyeAngles();
        c.own = true;                       // it stays where the player's eyes were (CS:GO moved the entity there)
    } else {
        c.pos = e.GetAbsOrigin();
        c.ang = e.GetAbsAngles();
        c.own = false;
    }
    c.ang = { pitch: c.ang.pitch, yaw: c.ang.yaw, roll: c.ang.roll };
    update(c, now, true);
    if (c.pawn) {
        c.cam.SetMode(CustomCameraMode.CONTROLLED);
        if (LOG) say(`${c.name}: on for slot ${pawn.GetPlayerController() ? pawn.GetPlayerController().GetPlayerSlot() : "?"}`);
    }
}

// Freeze Player: see the notes at the top
const MOVE_KEYS = ["FORWARD", "BACK", "LEFT", "RIGHT"];
function freeze(c, pawn) {
    const o = pawn.GetAbsOrigin(), v = pawn.GetAbsVelocity();
    const keys = MOVE_KEYS.some((k) => CSInputs[k] !== undefined && pawn.IsInputPressed(CSInputs[k]));
    const jump = CSInputs.JUMP !== undefined && pawn.IsInputPressed(CSInputs.JUMP) && v.z > 0;
    if (!c.hold || (!keys && Math.hypot(o.x - c.hold.x, o.y - c.hold.y) > 4)) c.hold = { x: o.x, y: o.y };   // carried or pushed: his place follows
    if (!keys && !jump) return;
    if (!jump && v.x === 0 && v.y === 0 && Math.abs(o.x - c.hold.x) + Math.abs(o.y - c.hold.y) < 0.01) return;
    pawn.Teleport({ position: { x: c.hold.x, y: c.hold.y, z: o.z }, velocity: { x: 0, y: 0, z: jump ? 0 : v.z } });
}

function update(c, now, first) {
    const pawn = c.pawn;
    if (!pawn || !pawn.IsValid() || !pawn.IsAlive()) return disable(c, "its player is gone");
    if (c.flags & SF_FREEZE && !first) freeze(c, pawn);
    if (!c.cam || !c.cam.IsValid()) return disable(c, "the camera entity is gone");
    if (!c.own) {
        const e = place(c);
        if (!e) return disable(c, "its stand-in entity is gone");
        c.pos = e.GetAbsOrigin();
    }
    const g = goal(c, c.pos);
    if (!(c.flags & SF_INFINITE) && (!g || now > c.until)) return disable(c, g ? "wait is over" : "it has no target");
    if (g) {
        if (c.flags & SF_SNAP) {
            c.ang = g;
        } else {
            const dt = Math.max(0, Math.min(0.1, now - c.last));
            const f = Math.min(1, c.track * FRAME * dt);
            c.ang = { pitch: c.ang.pitch + norm(g.pitch - c.ang.pitch) * f, yaw: norm(c.ang.yaw + norm(g.yaw - c.ang.yaw) * f), roll: c.ang.roll };
        }
    }
    c.last = now;
    const v = { position: c.pos, angles: c.ang };
    if (first || typeof c.cam.Move !== "function") c.cam.Teleport(v);
    else c.cam.Move(v);
}

function think() {
    const now = Instance.GetGameTime();
    for (const c of cams.values()) {
        if (!c.pawn) continue;
        try {
            update(c, now, false);
        } catch (e) {
            say(`${c.name}: ${e}`);
            disable(c, "error");
        }
    }
    Instance.SetNextThink(now);
}

for (const c of cams.values()) {
    Instance.OnScriptInput(`vc_${c.k}_on`, (d) => {
        try {
            enable(c, d && d.activator);
        } catch (e) {
            say(`${c.name}: ${e}`);
            disable(c, "error");
        }
    });
    Instance.OnScriptInput(`vc_${c.k}_off`, () => disable(c, "Disable"));
}

function start() {
    setThinkOnce(think);
    Instance.SetNextThink(Instance.GetGameTime());
}
Instance.OnActivate(start);
if (typeof Instance.OnScriptReload === "function") Instance.OnScriptReload({ after: start });
// a new round: CS:GO made the entities anew, nobody is looking through a camera
Instance.OnRoundStart(() => {
    for (const c of cams.values()) {
        const relay = c.relay;
        c.relay = "";
        disable(c, "new round");
        c.relay = relay;
    }
});

if (typeof csApi.RegisterCheatCommand === "function") {
    csApi.RegisterCheatCommand("vc_log", (a) => {
        LOG = Number(String(a === undefined ? "" : a).trim()) ? 1 : 0;
        say(`log ${LOG}; ${cams.size} camera(s): ${[...cams.values()].map((c) => c.name + (c.pawn ? " (on)" : "")).join(", ")}`);
    });
}
