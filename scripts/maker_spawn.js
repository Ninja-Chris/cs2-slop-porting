// maker_spawn.js: ForceSpawn of a parented env_entity_maker, done by script.
//
// What CS:GO did (Source SDK CEnvEntityMaker::SpawnEntity, CPointTemplate::CreateInstance): the template's entities were spawned at
// the maker's place and turn at that moment, each at its offset from the point_template turned with the maker. On a maker riding a
// moving parent (mg_mario_party's rotating ka cannon) that is wherever the parent has carried it.
// CS2: its own ForceSpawn put the ka cannon's Bullet Bill about a bill's length in front of the barrel, while the cannon's trigger
// (same parent) was where it should be.
//
// SETUP: vmap_asset_slop_import.py (MAKER_TEMPLATE_AT_ENTITY + MAKER_SPAWN_SCRIPT) moves the point_template onto its top entity (no
// offset left), moves the maker by that offset, and turns  <output> <maker> ForceSpawn  into  <output> maker_spawn RunScriptInput
// ms_<maker>. Only makers with no outputs of their own (their OnEntitySpawned would not fire from here).
// This script spawns the template at the maker's place and turn (PointTemplate.ForceSpawn(origin, angles)) and puts each spawned
// entity without a parent at the maker's place (the template's top entity, which had no offset).
//
// Written against Valve's point_script.d.ts. Not run in CS2.
// Console (sv_cheats 1): ms_log 0|1.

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

/** "maker name|template name" */
const PAIRS = /*MS_PAIRS_BEGIN*/[]/*MS_PAIRS_END*/;

let LOG = 0;
const say = (s) => csApi.Msg(`[maker_spawn] ${s}`);
const f0 = (v) => `${v.x.toFixed(0)} ${v.y.toFixed(0)} ${v.z.toFixed(0)}`;

function spawn(maker, template) {
    const makers = csApi.FindEntitiesByName(maker).filter((e) => e && e.IsValid());
    const templates = csApi.FindEntitiesByName(template).filter((e) => e && e.IsValid() && typeof e.ForceSpawn === "function");
    if (!makers.length || !templates.length) {
        say(`ms_${maker}: ${makers.length ? "" : "no maker"}${!makers.length && !templates.length ? ", " : ""}${templates.length ? "" : "no point_template " + template}`);
        return;
    }
    for (const mk of makers) {
        const o = mk.GetAbsOrigin(), a = mk.GetAbsAngles();
        for (const t of templates) {
            let got;
            try {
                got = t.ForceSpawn(o, a);
            } catch (e) {
                say(`ms_${maker}: ForceSpawn failed: ${e}`);
                continue;
            }
            for (const x of got || []) {
                if (x && x.IsValid() && !x.GetParent()) x.Teleport({ position: o });
            }
            if (LOG) {
                say(`ms_${maker}: ${template} -> ${(got || []).length} entit(ies) at ${f0(o)}, turned ${a.pitch.toFixed(0)} ${a.yaw.toFixed(0)} ${a.roll.toFixed(0)}`);
                for (const x of got || []) {
                    if (x && x.IsValid()) say(`   ${x.GetClassName()} ${x.GetEntityName()} at ${f0(x.GetAbsOrigin())}${x.GetParent() ? " (parented)" : ""}`);
                }
            }
        }
    }
}

for (const p of PAIRS) {
    const [mk, tp] = p.split("|");
    if (mk && tp) Instance.OnScriptInput(`ms_${mk}`, () => spawn(mk, tp));
}
Instance.OnActivate(() => say(`on: ${PAIRS.length} maker(s)`));

if (typeof csApi.RegisterCheatCommand === "function") {
    csApi.RegisterCheatCommand("ms_log", (a) => {
        LOG = Number(String(a === undefined ? "" : a).trim()) ? 1 : 0;
        say(`log ${LOG}`);
    });
}
