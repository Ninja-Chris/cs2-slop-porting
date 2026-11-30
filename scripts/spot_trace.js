// spot_trace.js: the beam of a point_spotlight that rides a moving parent ends at whatever it points at, as in CS:GO.
//
// What CS:GO did (Source SDK point_spotlight.cpp SpotlightUpdate): a spotlight with a parent traced a line from the lamp along its
// direction every tick and put the end of its beam where the line hit (brushes only), at most SpotlightLength away as far as the
// visible beam goes. So the beam of a lamp on a func_rotating grew and shrank as it swept across walls, floor and ceiling.
// What the converter builds: the beam as a particle between the lamp and an info_particle_system <name>__spotend<N>, both carried
// by the parent, so its length never changed: it was either cut to the nearest wall of the whole turn or passed through walls.
// What this script does: every tick, for each such beam whose parent has moved or turned, it traces from the lamp along the beam
// and moves the beam's end entity to where the trace stops. A beam whose parent stands still costs nothing after the first trace.
//
// SETUP: vmap_asset_slop_import.py (SPOTLIGHT_TRACE_SCRIPT) writes the list below: nothing to set by hand.
// Written against Valve's point_script.d.ts. Not run in CS2.
//
// Console (sv_cheats 1): spt_log 0|1 (a line per beam moved, at most one a second each), spt_on 0|1.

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

/** beams: { end name, parent name, off, dir, max, endEnt, parentEnt, last: "origin angles" of the parent at the last trace } */
let beams = [];
function find(name) {
    return csApi.FindEntitiesByName(name).find((e) => e && e.IsValid());
}
function reset(why) {
    beams = mapEntries().map(([end, parent, off, dir, max]) => ({ end, parent, off, dir, max: Number(max) || 500, endEnt: undefined, parentEnt: undefined, last: "", said: 0 }));
    for (const b of beams) {
        b.endEnt = find(b.end);
        b.parentEnt = find(b.parent);
    }
    say(`${why}: ${beams.filter((b) => b.endEnt && b.parentEnt).length} of ${beams.length} moving spotlight beam(s) found`);
}

// CS:GO traced brushes only: a prop or a player in the way does not end the beam. A hit on anything that is not the world or a
// brush entity (func_...) is passed through, a few times at most.
const isBrush = (e) => !e || !e.IsValid() || e.IsWorld() || /^func_/.test(e.GetClassName());
function beamLength(b, from, dir) {
    let start = from, gone = 0;
    const skip = [b.parentEnt];
    for (let i = 0; i < 4 && gone < b.max; i++) {
        const left = b.max - gone;
        const tr = Instance.TraceLine({
            start,
            end: { x: start.x + dir.x * left, y: start.y + dir.y * left, z: start.z + dir.z * left },
            ignoreEntity: skip,
            ignorePlayers: true,
        });
        if (!tr.didHit) return b.max;
        const d = gone + tr.fraction * left;
        if (isBrush(tr.hitEntity)) return d;
        skip.push(tr.hitEntity);                 // a prop: look past it
        gone = d;
        start = { x: from.x + dir.x * gone, y: from.y + dir.y * gone, z: from.z + dir.z * gone };
    }
    return b.max;
}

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
            if (key === b.last) continue;         // its parent has not moved: the beam is where it was traced
            b.last = key;
            const ax = axes(pa);
            const o = toWorld(ax, b.off), dir = toWorld(ax, b.dir);
            const from = { x: po.x + o.x, y: po.y + o.y, z: po.z + o.z };
            const len = Math.max(1, beamLength(b, from, dir));
            b.endEnt.Teleport({ position: { x: from.x + dir.x * len, y: from.y + dir.y * len, z: from.z + dir.z * len } });
            if (LOG && now - b.said >= 1) {
                b.said = now;
                say(`${b.end}: ${len.toFixed(0)} of ${b.max} units`);
            }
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
