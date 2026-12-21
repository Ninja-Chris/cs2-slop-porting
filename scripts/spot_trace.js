// spot_trace.js: the dynamic light at the end of a point_spotlight's beam is lost when the beam's end moves, as in CS:GO.
//
// What CS:GO did (read from its server.dll and client.dll, 2026-12-06):
//   - a spotlight with a parent traced a line from the lamp along its direction every tick, twice its length long, brushes only
//     (CPointSpotlight::SpotlightUpdate). While the end of that line stayed within 1 unit of the spotlight's end entity nothing
//     else happened.
//   - once it was further away the end entity was moved there and its render alpha was set anew (ComputeRenderInfo, 0x103450a0):
//     to 1 while the beam is no longer than the spotlight's length, to 0 beyond it. Never to more than 1.
//   - the client colours the dynamic light with render colour x alpha / 255, rounded down, and makes no light when that is
//     black (C_SpotlightEnd::ClientThink, 0x102525b0). With alpha 1 a colour of 255 becomes 1 and anything less 0.
// So the lit patch is there only until the beam's end first moves: seen in CS:GO on ba_jail_ds_dom (2026-12-06), the patches on
// the disco floor are gone once the lamps turn. Nothing gives the alpha back when the lamp stops, so the light stays away until
// the spotlight is made anew (the next round). A spotlight that reaches nothing within its length loses its light at once: its
// end entity is made at its length, the line goes on to twice that.
// (Not traced: why the light is there before the first move, since the same alpha is also set when the spotlight is made. It is,
// in game.)
// What the converter builds: the beam is a particle that traces for itself, in each player's game (SPOTLIGHT_BEAM_TRACE): this
// script has nothing to do with the beam. The light is a light_omni2 parented to an info_particle_system <name>__spotend<N> that
// the lamp's parent carries.
// What this script does: every tick the lamp's parent has moved or turned it traces the same line, and when the line's end is 1
// unit or more from where the end was, it puts that end entity, and so the light, far under the map for the rest of the round.
// (Until 2026-12-06 it moved the light along with the beam instead and only hid it while the beam was longer than the
// spotlight's length: in game the patches went round the room with the lamps, which CS:GO never showed.)
//
// SETUP: vmap_asset_slop_import.py (SPOTLIGHT_TRACE_SCRIPT) writes the list below: nothing to set by hand.
// Written against Valve's point_script.d.ts. Not run in CS2.
//
// Console (sv_cheats 1): spt_log 0|1 (a line when a light is put away), spt_on 0|1.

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
        RegisterCheatCommand: con("RegisterCheatCommand"),
        FindEntitiesByName: old("FindEntitiesByName") ? (n) => I.FindEntitiesByName(n) : (n) => E.FindByName(n),
    };
})();

/** map -> [[end entity name, parent name, [x, y, z] lamp from the parent's origin in the parent's own axes, [x, y, z] beam direction
 *  in the parent's own axes, SpotlightLength]] */
const DATA = /*SPT_DATA_BEGIN*/{}/*SPT_DATA_END*/;

let LOG = 0, ON = 1;
const say = (s) => csApi.Msg(`[spot_trace] ${s}`);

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

// Source QAngle -> the entity's own axes in world space: forward (x), left (y), up (z)
function axes(a) {
    const d = Math.PI / 180;
    const sp = Math.sin(a.pitch * d), cp = Math.cos(a.pitch * d);
    const sy = Math.sin(a.yaw * d), cy = Math.cos(a.yaw * d);
    const sr = Math.sin(a.roll * d), cr = Math.cos(a.roll * d);
    return [
        { x: cp * cy, y: cp * sy, z: -sp },
        { x: sr * sp * cy - cr * sy, y: sr * sp * sy + cr * cy, z: sr * cp },
        { x: cr * sp * cy + sr * sy, y: cr * sp * sy - sr * cy, z: cr * cp },
    ];
}
const toWorld = (ax, v) => ({
    x: ax[0].x * v[0] + ax[1].x * v[1] + ax[2].x * v[2],
    y: ax[0].y * v[0] + ax[1].y * v[1] + ax[2].y * v[2],
    z: ax[0].z * v[0] + ax[1].z * v[1] + ax[2].z * v[2],
});

/** beams: { end name, parent name, off, dir, max, endEnt, parentEnt, last: "origin angles" of the parent at the last look, home: where
 *  the beam's end was made, gone: its light is lost for this round } */
let beams = [];
function find(name) {
    return csApi.FindEntitiesByName(name).find((e) => e && e.IsValid());
}
function reset(why) {
    beams = mapEntries().map(([end, parent, off, dir, max]) => ({ end, parent, off, dir, max: Number(max) || 500, endEnt: undefined, parentEnt: undefined, last: "", home: undefined, gone: false }));
    for (const b of beams) {
        b.endEnt = find(b.end);
        b.parentEnt = find(b.parent);
        b.rootEnt = b.parentEnt ? rootOf(b.parentEnt) : undefined;
    }
    say(`${why}: ${beams.filter((b) => b.endEnt && b.parentEnt).length} of ${beams.length} moving spotlight light(s) found`);
}

// CS:GO traced brushes only: a prop or a player in the way does not end the beam. A hit on anything that is not the world or a
// brush entity (func_...) is passed through, a few times at most.
const isBrush = (e) => !e || !e.IsValid() || e.IsWorld() || /^func_/.test(e.GetClassName());
// The entity everything it is parented to hangs on (itself when it has no parent).
function rootOf(e) {
    let r = e;
    for (let i = 0; i < 16; i++) {
        const p = r && typeof r.GetParent === "function" ? r.GetParent() : undefined;
        if (!p || !p.IsValid()) break;
        r = p;
    }
    return r;
}
function beamLength(b, from, dir) {
    let start = from, gone = 0;
    const skip = [b.parentEnt];
    const reach = 2 * b.max;                      // CS:GO traced twice the spotlight's length
    for (let i = 0; i < 8 && gone < reach; i++) {
        const left = reach - gone;
        const tr = Instance.TraceLine({
            start,
            end: { x: start.x + dir.x * left, y: start.y + dir.y * left, z: start.z + dir.z * left },
            ignoreEntity: skip,
            ignorePlayers: true,
        });
        if (!tr.didHit) return reach;
        const d = gone + tr.fraction * left;
        // (a brush that rides the same parent as the lamp, its own housing, does not end the beam either: the lamp sits on or in
        // it, and in CS2 a moving brush's collision is a tick behind the brush, so the trace can start inside it)
        const own = tr.hitEntity && tr.hitEntity.IsValid() && !tr.hitEntity.IsWorld() && rootOf(tr.hitEntity) === b.rootEnt;
        if (isBrush(tr.hitEntity) && !own) return d;
        skip.push(tr.hitEntity);                 // a prop: look past it
        gone = d;
        start = { x: from.x + dir.x * gone, y: from.y + dir.y * gone, z: from.z + dir.z * gone };
    }
    return reach;
}

const FAR_Z = -16000;                             // where a lost light is kept
let errors = 0;
function think() {
    const now = Instance.GetGameTime();
    Instance.SetNextThink(now);                   // first, so an error can't stop the loop
    if (!ON) return;
    try {
        for (const b of beams) {
            if (!b.endEnt || !b.parentEnt || !b.endEnt.IsValid() || !b.parentEnt.IsValid()) continue;
            const po = b.parentEnt.GetAbsOrigin(), pa = b.parentEnt.GetAbsAngles();
            const key = `${po.x.toFixed(2)} ${po.y.toFixed(2)} ${po.z.toFixed(2)} ${pa.pitch.toFixed(2)} ${pa.yaw.toFixed(2)} ${pa.roll.toFixed(2)}`;
            if (key === b.last) continue;             // its parent has not moved: nothing has changed
            b.last = key;
            const ax = axes(pa);
            const o = toWorld(ax, b.off), dir = toWorld(ax, b.dir);
            const from = { x: po.x + o.x, y: po.y + o.y, z: po.z + o.z };
            if (b.gone) {
                // (the end entity rides the lamp's parent: kept under the map while that turns)
                b.endEnt.Teleport({ position: { x: from.x, y: from.y, z: FAR_Z } });
                continue;
            }
            const len = Math.max(1, beamLength(b, from, dir));          // CS:GO's line, twice the spotlight's length long
            const end = { x: from.x + dir.x * len, y: from.y + dir.y * len, z: from.z + dir.z * len };
            if (!b.home) {
                // where CS:GO made the end entity: at what the beam hits within the spotlight's length, else at that length
                const l0 = Math.min(len, b.max);
                b.home = { x: from.x + dir.x * l0, y: from.y + dir.y * l0, z: from.z + dir.z * l0 };
            }
            const moved = Math.hypot(end.x - b.home.x, end.y - b.home.y, end.z - b.home.z);
            if (moved < 1) continue;                  // CS:GO: "haven't moved at all, don't recompute"
            b.gone = true;
            b.endEnt.Teleport({ position: { x: from.x, y: from.y, z: FAR_Z } });
            if (LOG) say(`${b.end}: the end of its beam is ${moved.toFixed(0)} units from where it was made (beam ${len.toFixed(0)} of ${b.max} units): its light is put away for the rest of the round`);
        }
    } catch (e) {
        if (errors++ < 5) say(`error: ${(e && e.stack) || e}`);
    }
}

function start(why) {
    reset(why);
    setThinkOnce(think);
    Instance.SetNextThink(Instance.GetGameTime());
}
Instance.OnActivate(() => start("on"));
Instance.OnRoundStart(() => start("round start"));     // map entities are new every round
if (typeof Instance.OnScriptReload === "function") Instance.OnScriptReload({ after: () => start("reloaded") });

if (typeof csApi.RegisterCheatCommand === "function") {
    csApi.RegisterCheatCommand("spt_log", (a) => {
        LOG = Number(String(a === undefined ? "" : a).trim()) ? 1 : 0;
        say(`log ${LOG}; on ${ON}; ${beams.length} beam(s)`);
    });
    csApi.RegisterCheatCommand("spt_on", (a) => {
        ON = Number(String(a === undefined ? "" : a).trim()) ? 1 : 0;
        say(`on ${ON}`);
    });
}
