// game_ui.js: CS:GO's game_ui for CS2 (the entity is gone there; cs_script / point_script).
//
// What CS:GO did (Source SDK game_ui.cpp CGameUI): Activate (activator = a player) gave that player's keys to the entity until
// Deactivate, the player's death, or - by flag - a jump (256) or +use (128). One player at a time: Activate while it has a player is
// ignored. While active it fired, on each key going down / up, PressedForward / UnpressedForward, ...Back, ...MoveLeft, ...MoveRight,
// ...Attack, ...Attack2, with the player as activator; PlayerOn on Activate and PlayerOff on Deactivate. Flag 32 (Freeze Player) set
// FL_ATCONTROLS: the movement keys no longer moved the player (he still fell and jumped). Flag 64 hid the weapon.
//
// What this script does: the same, on the layout the CS2Fixes plugin documents for its own game_ui (a logic_case whose CaseNN values
// are the event names: Case01 PlayerOn, Case02 PlayerOff, Case11-16 PressedForward / MoveLeft / Back / MoveRight / Attack / Attack2,
// Case21-26 the Unpressed ones). An event is sent to the logic_case as InValue <event name> with the player as activator, which fires
// its OnCaseNN output. Keys are read with the pawn's WasInputJustPressed / WasInputJustReleased.
//   Freeze Player: no engine flag can be set from a script, so while a movement key is held on the ground the player's speed across
//   the ground is taken away each tick (see freeze(); falling and jumping are left alone, on a moving floor he is held to his place on it). NOT COPIED: Hide Weapon (64), FieldOfView, the XAxis / YAxis / AttackAxis /
//   Attack2Axis outputs.
//
// SETUP: vmap_asset_slop_import.py (GAME_UI_MODE "script") turns each game_ui into that logic_case (same name; outputs renamed to
// OnCaseNN), sends Activate / Deactivate aimed at it to this point_script as RunScriptInput gui_on_<key> / gui_off_<key> and writes the
// list below. Nothing to set by hand.
// Written against Valve's point_script.d.ts and checked with a stand-in engine only. Not run in CS2.
//
// Console (sv_cheats 1): gui_log 0|1.

import { Instance, CSInputs } from "cs_script/point_script";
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

/** map -> [[key, logic_case name, CS:GO spawnflags]]; a key ending in * with no name is a wildcard target */
const DATA = /*GAMEUI_DATA_BEGIN*/{}/*GAMEUI_DATA_END*/;

const SF_FREEZE = 32, SF_USE_OFF = 128, SF_JUMP_OFF = 256;
const KEYS = [["Forward", "FORWARD"], ["MoveLeft", "LEFT"], ["Back", "BACK"], ["MoveRight", "RIGHT"], ["Attack", "ATTACK"], ["Attack2", "ATTACK2"]];

let LOG = 0;
const say = (s) => csApi.Msg(`[game_ui] ${s}`);

// CS2 refuses a second SetThink ("Callback \"Think\" already registered"): the think is set once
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

/** key -> {key, name, flags, pawn, since} */
const uis = new Map();

function fire(ui, event, pawn) {
    csApi.EntFireAtName({ name: ui.name, input: "InValue", value: event, activator: pawn });
    if (LOG) say(`${ui.name}: ${event}`);
}

function activate(ui, who) {
    const pawn = pawnOf(who);
    if (!pawn || !pawn.IsValid()) {
        if (LOG) say(`${ui.name}: Activate without a player as activator: ignored (as in CS:GO)`);
        return;
    }
    if (ui.pawn && ui.pawn.IsValid()) return;                    // it has a player: ignored, as in CS:GO
    ui.pawn = pawn;
    ui.since = Instance.GetGameTime();
    const at = pawn.GetAbsOrigin();
    ui.anchor = { x: at.x, y: at.y };                            // Freeze Player: held where he stood when he took the game_ui
    fire(ui, "PlayerOn", pawn);
}

function deactivate(ui) {
    const pawn = ui.pawn && ui.pawn.IsValid() ? ui.pawn : undefined;
    if (!ui.pawn) return;
    ui.pawn = undefined;
    fire(ui, "PlayerOff", pawn);
}

// Freeze Player: while a movement key is held and the player is on the ground, he is held where he stood when he took the game_ui (plus
// however far his ground has moved since; if he is carried, pushed or falls more than 4 units from there with no key held, there) and his
// speed across the ground is taken away. With no key held nothing is touched. Standing on a physics object when he takes the game_ui
// (a boat he drives) he is made its child until he lets go, and is then not held by this at all. On other moving ground (a lift) the place moves with the ground. It is not known whether CS2
// counts the ground's motion in the player's velocity, so the script watches riders who hold no key: if their velocity follows the
// ground's, the frozen player is given the ground's velocity instead of none.
// (Holding him by his position: taking the speed away alone left him creeping forward about 20 units a second, and putting him back by
// speed x tick time sent him backwards, both seen in game 2026-11-26.)
const MOVE_KEYS = ["FORWARD", "BACK", "LEFT", "RIGHT"];
let carryVotes = 0;                               // > 0: a rider's velocity includes his ground's; < 0: it does not
function freeze(ui, p, dt) {
    const g = p.GetGroundEntity();
    if (g === undefined || p.IsNoclipping()) {
        ui.anchor = undefined;
        return;
    }
    const v = p.GetAbsVelocity(), o = p.GetAbsOrigin();
    let gv = { x: 0, y: 0, z: 0 };
    try {
        // his ground's velocity; a ground that is carried by its parent (the player-only deck of a boat) has none of its own: its parent's
        let src = g;
        for (let k = 0; k < 4 && src && src.IsValid(); k++) {
            const sv = typeof src.GetAbsVelocity === "function" ? src.GetAbsVelocity() : undefined;
            if (sv && Math.hypot(sv.x, sv.y, sv.z) > 0.01) {
                gv = sv;
                break;
            }
            src = typeof src.GetParent === "function" ? src.GetParent() : undefined;
        }
    } catch (e) {
        gv = { x: 0, y: 0, z: 0 };
    }
    // on a boat's deck carryRiders() has already moved him with it this tick: his place moves by the same, and he keeps no speed of his own
    const cd = carried.get(p);
    if (cd) {
        if (!ui.anchor || Math.hypot(o.x - ui.anchor.x, o.y - ui.anchor.y) > 4 + Math.hypot(cd.x, cd.y)) ui.anchor = { x: o.x, y: o.y };
        else {
            ui.anchor.x += cd.x;
            ui.anchor.y += cd.y;
        }
        if (!MOVE_KEYS.some((k) => CSInputs[k] !== undefined && p.IsInputPressed(CSInputs[k]))) return;
        if (v.x === 0 && v.y === 0 && Math.abs(o.x - ui.anchor.x) + Math.abs(o.y - ui.anchor.y) < 0.01) return;
        p.Teleport({ position: { x: ui.anchor.x, y: ui.anchor.y, z: o.z }, velocity: { x: 0, y: 0, z: v.z } });
        return;
    }
    const gs = Math.hypot(gv.x, gv.y);
    if (!MOVE_KEYS.some((k) => CSInputs[k] !== undefined && p.IsInputPressed(CSInputs[k]))) {
        if (gs > 20 && Math.abs(carryVotes) < 64) carryVotes += Math.hypot(v.x - gv.x, v.y - gv.y) < Math.hypot(v.x, v.y) ? 1 : -1;
        // where he stands with no key held. A tap moves him a fraction of a unit before the script sees the key (one tick), and taken
        // as his new place each time, tapping crept him along (seen in game): the spot only follows him when he is well away from it
        // (carried, pushed, fell), and otherwise moves with his ground
        if (!ui.anchor || Math.hypot(o.x - ui.anchor.x, o.y - ui.anchor.y) > 4) ui.anchor = { x: o.x, y: o.y };
        else {
            ui.anchor.x += gv.x * dt;
            ui.anchor.y += gv.y * dt;
        }
        return;
    }
    let tx = 0, ty = 0;
    // On moving ground (a boat he drives): held to his place on it. Until it is known whether his velocity includes his ground's
    // (carryVotes, counted while he coasts with no key held) it is taken not to: his place is set every tick either way. (He was left
    // alone here until that was known, so a driver holding a key from the start walked about his boat and pressed on its hull.)
    if (gs > 1 && carryVotes > 0) [tx, ty] = [gv.x, gv.y];
    if (!ui.anchor) ui.anchor = { x: o.x, y: o.y };
    ui.anchor.x += gv.x * dt;                     // his ground carried him this far this tick
    ui.anchor.y += gv.y * dt;
    if (v.x === tx && v.y === ty && Math.abs(o.x - ui.anchor.x) + Math.abs(o.y - ui.anchor.y) < 0.01) return;
    p.Teleport({ position: { x: ui.anchor.x, y: ui.anchor.y, z: o.z }, velocity: { x: tx, y: ty, z: v.z } });
}

// ---- riders of a boat's player-only deck (<physbox>__deck, the converter's PHYSBOX_RIDER_DECK). The deck is carried by its parent,
// which CS2 does not treat as a mover. In game (2026-11-28) riders were not taken along: the boat left from under anyone who was not
// walking with it, and they sank into the deck when it rose. So every tick everyone standing on a deck is moved by as much as the
// deck moved and turned under him since the last tick (sideways always, upwards when it rose; it falling away under him needs
// nothing). Whether the engine already took him along that tick is measured, not assumed: where he is now is compared with where
// his own velocity alone would have put him, with and without the deck's motion, and the deck's motion is only added when it is
// missing.
let deckWas = new Map();                         // deck entity -> { o: origin, yaw } last tick
let riderWas = new Map();                        // pawn -> { o: origin, deck } last tick
const carried = new Map();                       // pawn -> { x, y } the deck's motion under him this tick (for freeze())
function carryRiders(dt) {
    const decks = new Map(), riders = new Map();
    carried.clear();
    for (const p of csApi.FindEntitiesByClass("player")) {
        if (!p || !p.IsValid() || typeof p.GetGroundEntity !== "function" || !p.IsAlive()) continue;
        const g = p.GetGroundEntity();
        if (!g || !g.IsValid() || !String(g.GetEntityName() || "").endsWith("__deck")) continue;
        if (!decks.has(g)) decks.set(g, { o: g.GetAbsOrigin(), yaw: g.GetAbsAngles().yaw });
        const now = decks.get(g), was = deckWas.get(g), o = p.GetAbsOrigin();
        const pw = riderWas.get(p);
        let at = o;
        if (was && pw && pw.deck === g && dt > 0) {
            // the deck's motion at the place he stood last tick: its turn about its origin, then its shift
            const a = (now.yaw - was.yaw) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
            const rx = pw.o.x - was.o.x, ry = pw.o.y - was.o.y;
            const dx = now.o.x + rx * c - ry * s - pw.o.x, dy = now.o.y + rx * s + ry * c - pw.o.y, dz = now.o.z - was.o.z;
            if (Math.hypot(dx, dy, dz) < 64) {       // (a teleported boat is not followed)
                const v = p.GetAbsVelocity();
                const ex = o.x - pw.o.x - v.x * dt, ey = o.y - pw.o.y - v.y * dt;      // how far he moved beyond his own speed
                const taken = Math.hypot(ex - dx, ey - dy) < Math.hypot(ex, ey);       // nearer "moved with the deck" than "was left"
                let nx = o.x, ny = o.y, nz = o.z;
                if (!taken && Math.hypot(dx, dy) > 0.005) [nx, ny] = [o.x + dx, o.y + dy];
                if (dz > 0.01 && o.z - pw.o.z < dz - 0.01) nz = pw.o.z + dz;            // it rose and he did not rise with it
                if (nx !== o.x || ny !== o.y || nz !== o.z) {
                    at = { x: nx, y: ny, z: nz };
                    p.Teleport({ position: at });
                }
                carried.set(p, { x: dx, y: dy });
            }
        }
        riders.set(p, { o: at, deck: g });
    }
    deckWas = decks;
    riderWas = riders;
}

let thinkErrors = 0;
let lastThink = 0;
function think() {
    Instance.SetNextThink(Instance.GetGameTime());
    try {
        const now = Instance.GetGameTime();
        const dt = Math.min(Math.max(now - lastThink, 0), 0.1);
        lastThink = now;
        carryRiders(dt);
        for (const ui of uis.values()) {
            const p = ui.pawn;
            if (!p) continue;
            if (!p.IsValid() || !p.IsAlive()) {
                deactivate(ui);
                continue;
            }
            // (not on the tick it was activated: the +use / jump that led to Activate must not end it at once)
            if (now > ui.since && ((ui.flags & SF_JUMP_OFF && p.WasInputJustPressed(CSInputs.JUMP)) ||
                                   (ui.flags & SF_USE_OFF && p.WasInputJustPressed(CSInputs.USE)))) {
                deactivate(ui);
                continue;
            }
            for (const [ev, key] of KEYS) {
                const k = CSInputs[key];
                if (k === undefined) continue;
                if (p.WasInputJustPressed(k)) fire(ui, `Pressed${ev}`, p);
                else if (p.WasInputJustReleased(k)) fire(ui, `Unpressed${ev}`, p);
            }
            if (ui.flags & SF_FREEZE) freeze(ui, p, dt);
        }
    } catch (e) {
        if (thinkErrors++ < 5) say(`error: ${(e && e.stack) || e}`);
    }
}

const patterns = [];
for (const [key, name, flags] of mapEntries()) {
    if (!name) {                                  // a wildcard target (name*): every game_ui whose name starts with it
        patterns.push(key);
        continue;
    }
    const ui = { key, name, flags: Number(flags) || 0, pawn: undefined, since: 0 };
    uis.set(key, ui);
    Instance.OnScriptInput(`gui_on_${key}`, ({ activator }) => activate(ui, activator));
    Instance.OnScriptInput(`gui_off_${key}`, () => deactivate(ui));
}
for (const pat of patterns) {
    const hit = [...uis.values()].filter((ui) => ui.key.startsWith(pat.slice(0, -1)));
    Instance.OnScriptInput(`gui_on_${pat}`, ({ activator }) => hit.forEach((ui) => activate(ui, activator)));
    Instance.OnScriptInput(`gui_off_${pat}`, () => hit.forEach((ui) => deactivate(ui)));
}

function start() {
    setThinkOnce(think);
    Instance.SetNextThink(Instance.GetGameTime());
}
Instance.OnActivate(start);
// In tools mode, saving the .js reloads the script and clears every callback; OnActivate doesn't fire again.
if (typeof Instance.OnScriptReload === "function") Instance.OnScriptReload({ after: start });
// a new round: nobody is at the controls (CS:GO made the entities anew)
Instance.OnRoundStart(() => {
    for (const ui of uis.values()) ui.pawn = undefined;
});

if (typeof csApi.RegisterCheatCommand === "function") {
    csApi.RegisterCheatCommand("gui_log", (a) => {
        LOG = Number(String(a === undefined ? "" : a).trim()) ? 1 : 0;
        say(`log ${LOG}; riders' velocity includes their ground's: ${carryVotes > 0 ? "yes" : carryVotes < 0 ? "no" : "not seen yet"} (${carryVotes})`);
    });
}
