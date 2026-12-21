// random_seed.js: makes logic_case PickRandom / PickRandomShuffle differ from one game launch to the next, as in CS:GO.
//
// What CS2 does (CS2 server.dll, read from the binary 2026-12-06): logic_case's PickRandom takes RandomInt(0, n - 1) from one random
// stream that lives in server.dll (pointer at 0x181e1a598 -> 0x18219df68). server.dll never seeds it (its only SetSeed on it is in
// the chicken's code): it keeps the seed its constructor in tier0.dll gives it. tier0.dll was not read; Source 1's constructor seeds
// with 0, and if CS2's does too the numbers come in the same order every time the game is started: a map that picks at map start
// (mg_divine's pickspawn: which spawn room) then picks the same on every first load, and the picks that follow repeat as long as
// nothing else draws a different number of them. Reported in game: spawns do not seem random.
// What this script does: at each map start and round start it takes a number of picks, 1 to 64, chosen by the script's own random
// (which is seeded by the clock), from that stream, by firing PickRandom at a logic_case of its own (random_seed__case, whose two
// cases come back here and do nothing). The map's picks after that land somewhere else in the stream every time.
// Not covered: a pick the map makes on the very tick the map starts, before these have run, on the first round after the game starts.
//
// SETUP: vmap_asset_slop_import.py adds this point_script (random_seed) and the logic_case random_seed__case to a map that sends
// PickRandom or PickRandomShuffle to a logic_case.
// Written against Valve's point_script.d.ts and checked with a stand-in engine only. Not run in CS2.

import { Instance } from "cs_script/point_script";
import * as CS_API from "cs_script/point_script";
// Valve's point_script.d.ts marks Instance.Msg, EntFireAtName ... as "will be removed in a future update". While the game still has
// them they are called exactly as before; once it does not, the same calls go to their replacements (Console, Entities).
const csApi = (() => {
    const I = /** @type {any} */ (Instance), C = /** @type {any} */ (CS_API).Console, E = /** @type {any} */ (CS_API).Entities;
    const old = (n) => typeof I[n] === "function";
    return {
        Msg: old("Msg") ? (t) => I.Msg(t) : (t) => C.Log(t),
        EntFireAtName: old("EntFireAtName") ? (cfg) => I.EntFireAtName(cfg) : (cfg) => E.FireInput(cfg),
    };
})();

const CASE = "random_seed__case";
function draw(why) {
    const n = 1 + Math.floor(Math.random() * 64);
    for (let i = 0; i < n; i++) csApi.EntFireAtName({ name: CASE, input: "PickRandom" });
    csApi.Msg(`[random_seed] ${why}: ${n} pick(s) taken`);
}
Instance.OnScriptInput("rs_nop", () => {});
Instance.OnActivate(() => draw("on"));
Instance.OnRoundStart(() => draw("round start"));
