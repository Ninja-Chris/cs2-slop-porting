// impact_damage.js: a func_physbox with a health takes damage from what it runs into, as it did in CS:GO.
// Written against Valve's point_script.d.ts and checked with a stand-in engine only. Not run in CS2.
//
// Why a script: CS:GO hurt a breakable physics object by the speed it LOST in a collision, whatever it hit (Source SDK
// physics_impact_damage.cpp, CalculatePhysicsImpactDamage: its speed loss squared x its mass, plus the other object's loss x
// the other's mass, divided by its own mass, x physdamagescale, looked up in the "props" table). CS2's routine (server.dll
// 0x180e621f0, read 2026-12-08) weighs each object's speed loss with the OTHER object's mass, and a wall, the ground or a
// parented brush has none: a physbox that hits anything that does not move takes no damage at all. mg_piratewars' cannon
// balls (health 2) broke on their first hit in CS:GO and never in CS2 (in game 2026-12-08).
//
// What it does: every tick each such physbox's speed is compared with its speed a tick ago. Where it lost 150 units a second
// or more (under that the table gives no damage at physdamagescale 1) and something solid that does not move lies within
// reach of it on the side the blow came from (so that water slowing it down is no collision), it is sent RemoveHealth with
// CS:GO's damage for that loss. The physboxes are known by their NAME, from the table the converter fills in below (per map:
// name -> [physdamagescale, which a script cannot read; half the diagonal of its box, how far from its origin its surface can
// be]; every func_physbox that has a health).
//   A tick in which it moved much further than its speed allows (a teleport) is not a collision.
//   What it hit moves by itself (an unparented func_physbox or physics prop): left to CS2, which does give damage between two
//   moving objects.
//   Not done: damage from being crushed.
// Console (sv_cheats 1): id_log 0|1 prints every physbox watched and every hit; without a value it also lists the names known.
import { Instance } from "cs_script/point_script";
import * as CS_API from "cs_script/point_script";
// Valve's point_script.d.ts marks Instance.Msg, FindEntitiesByClass, EntFireAtTarget, RegisterCheatCommand ... as "will be removed in
// a future update". While the game still has them they are called as before; once it does not, the same calls go to their
// replacements (Console, Entities), as in the other scripts.
const csApi = (() => {
    const I = /** @type {any} */ (Instance), C = /** @type {any} */ (CS_API).Console, E = /** @type {any} */ (CS_API).Entities;
    const old = (n) => typeof I[n] === "function";
    return {
        Msg: old("Msg") ? (t) => I.Msg(t) : (t) => C.Log(t),
        RegisterCheatCommand: old("RegisterCheatCommand") ? (...a) => I.RegisterCheatCommand(...a) : C && typeof C.RegisterCheatCommand === "function" ? (...a) => C.RegisterCheatCommand(...a) : undefined,
        FindEntitiesByClass: old("FindEntitiesByClass") ? (c) => I.FindEntitiesByClass(c) : (c) => E.FindByClass(c),
        EntFireAtTarget: old("EntFireAtTarget") ? (cfg) => I.EntFireAtTarget(cfg) : (cfg) => E.FireInput(cfg),
    };
})();

// ---- data from the converter: { "<map>": { "<physbox name, lower case>": [physdamagescale, radius] } } ----
const DATA = /*ID_DATA_BEGIN*/{}/*ID_DATA_END*/;
function mapData() {
    let name = "";
    try {
        name = String(Instance.GetMapName() || "");
    } catch (e) {
        name = "";
    }
    name = name.replace(/\\/g, "/").split("/").pop().replace(/\.vpk$|\.vmap$/i, "").toLowerCase();
    if (DATA[name]) return DATA[name];
    const keys = Object.keys(DATA);
    return keys.length === 1 ? DATA[keys[0]] : {};
}
const SCALE = mapData();
// A point_template renames its copies: CS:GO adds "&0001", CS2 adds "_1" (seen in game). The name as it is comes first.
function infoOf(name) {
    const n = String(name || "").toLowerCase();
    for (const k of [n, n.replace(/&\d+$/, ""), n.replace(/_\d+$/, "")]) if (k && SCALE[k] !== undefined) return SCALE[k];
    return undefined;
}

const CLASSES = ["func_physbox"];
// what CS2 itself gives damage against: a physics object that moves by itself (nothing carries it)
function movesItself(ent) {
    const c = ent.GetClassName();
    if (c !== "func_physbox" && !c.startsWith("prop_physics")) return false;
    return !(typeof ent.GetParent === "function" && ent.GetParent());
}
const RESCAN = 0.25;                             // seconds between looks for new physboxes (templates spawn them)
const REACH = 16;                                // units past its radius and what it moved in the tick: how far from its origin what it hit may be
const MAX_SPEED = 2000;                          // CS:GO's physics limit; a push's first tick can show far more (push_mass.js caps it)
// CS:GO's "props" impact damage table (physics_impact_damage.cpp gDefaultPlayerVehicleImpactDamageTable's sibling for props):
// speed lost squared x physdamagescale, at or above -> damage
const TABLE = [[22500, 5], [62500, 10], [122500, 50], [250000, 100], [1000000, 500]];
let LOG = 0;
let seen = new Map();                            // physbox -> { v, sp, o, t } a tick ago (null: not seen moving yet)
let scale = new Map();                           // physbox -> [physdamagescale, radius]
let nextScan = 0;
let errors = 0;
function say(s) { csApi.Msg(`[impact_damage] ${s}`); }
function damageFor(loss, sc) {
    const e = loss * loss * sc;
    let d = 0;
    for (const [at, dmg] of TABLE) if (e >= at) d = dmg;
    return d;
}
function scan(now) {
    nextScan = now + RESCAN;
    for (const cls of CLASSES) {
        for (const ent of csApi.FindEntitiesByClass(cls)) {
            if (!ent.IsValid() || seen.has(ent)) continue;
            const info = infoOf(ent.GetEntityName());
            if (!info || !(info[0] > 0)) continue;
            seen.set(ent, null);
            scale.set(ent, info);
            if (LOG) say(`watching ${cls} ${ent.GetEntityName()} (health ${ent.GetHealth()}, physdamagescale ${info[0]}, radius ${info[1]})`);
        }
    }
}
function work() {
    const now = Instance.GetGameTime();
    if (now >= nextScan) scan(now);
    for (const [ent, was] of seen) {
        if (!ent.IsValid()) { seen.delete(ent); scale.delete(ent); continue; }
        const v = ent.GetAbsVelocity(), o = ent.GetAbsOrigin();
        const sp = Math.min(Math.hypot(v.x, v.y, v.z), MAX_SPEED);
        seen.set(ent, { v, sp, o, t: now });
        if (!was) continue;
        const info = scale.get(ent) || [1, 0], dt = Math.min(Math.max(now - was.t, 0), 0.1);
        const loss = was.sp - sp, dmg = loss > 0 ? damageFor(loss, info[0]) : 0;
        if (!dmg) continue;
        const moved = Math.hypot(o.x - was.o.x, o.y - was.o.y, o.z - was.o.z);
        if (moved > Math.max(was.sp, sp) * dt * 2 + 16) {
            if (LOG) say(`${ent.GetEntityName()} lost ${loss.toFixed(0)} u/s but moved ${moved.toFixed(0)} units in the tick: a teleport, no damage`);
            continue;
        }
        // the blow: what its velocity changed by. What it hit lies against it (and ahead of where it was going); it may have
        // bounced off since, as far as it moved in the tick.
        const j = { x: v.x - was.v.x, y: v.y - was.v.y, z: v.z - was.v.z }, jl = Math.hypot(j.x, j.y, j.z);
        const wl = Math.hypot(was.v.x, was.v.y, was.v.z);
        const reach = info[1] + REACH + Math.max(was.sp, sp) * dt;
        const rays = [];
        if (jl > 1) rays.push({ x: -j.x / jl, y: -j.y / jl, z: -j.z / jl });
        if (wl > 1) rays.push({ x: was.v.x / wl, y: was.v.y / wl, z: was.v.z / wl });
        let hit = null, own = null;
        for (const d of rays) {
            const tr = Instance.TraceLine({ start: o, end: { x: o.x + d.x * reach, y: o.y + d.y * reach, z: o.z + d.z * reach }, ignoreEntity: ent, ignorePlayers: true });
            if (!tr.didHit) continue;
            const he = tr.hitEntity;
            if (he && he.IsValid() && he.GetClassName() === "func_water") continue;
            hit = he && he.IsValid() ? `${he.GetClassName()} ${he.GetEntityName()}` : "the world";
            own = he && he.IsValid() && movesItself(he) ? hit : null;
            break;
        }
        if (LOG) say(`${ent.GetEntityName()} lost ${loss.toFixed(0)} u/s (${was.sp.toFixed(0)} -> ${sp.toFixed(0)}): ` + (own ? `hit ${own}, which moves by itself: left to CS2` : hit ? `hit ${hit}, RemoveHealth ${dmg}` : `nothing solid within ${reach.toFixed(0)} units, no damage`));
        if (hit && !own) csApi.EntFireAtTarget({ target: ent, input: "RemoveHealth", value: dmg });
    }
}
function tick() {
    Instance.SetNextThink(Instance.GetGameTime());
    try {
        work();
    } catch (e) {
        if (errors++ < 5) say(`error: ${e && e.stack ? e.stack : e}`);
    }
}
// CS2 refuses a second SetThink ("Callback \"Think\" already registered"): the think is set once (a script reload runs this file again)
let thinkSet = false;
function start() {
    seen = new Map();
    scale = new Map();
    nextScan = 0;
    if (!thinkSet) {
        try {
            Instance.SetThink(tick);
        } catch (e) {
            if (!String(e).includes("already registered")) throw e;
        }
        thinkSet = true;
    }
    Instance.SetNextThink(Instance.GetGameTime());
}
Instance.OnActivate(start);
Instance.OnRoundStart(start);
if (typeof Instance.OnScriptReload === "function") Instance.OnScriptReload({ after: start });
if (typeof csApi.RegisterCheatCommand === "function") {
    csApi.RegisterCheatCommand("id_log", (a) => {
        const t = String(a ?? "").trim();
        LOG = Number(t || (LOG ? 0 : 1)) ? 1 : 0;
        const names = Object.keys(SCALE);
        say(`log ${LOG ? "on" : "off"}; watching ${seen.size} physbox(es) now; ${names.length} name(s) known for this map` + (names.length ? `: ${names.slice(0, 40).join(", ")}${names.length > 40 ? ", ..." : ""}` : " (the converter filled none in: convert the map again with this script in its scripts folder)"));
    });
}
