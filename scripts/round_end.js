// round_end.js: CS:GO's game_round_end for CS2 (the entity is gone there).
//
// What CS:GO did (CS:GO server.dll, the game_round_end inputs, read from the binary 2026-11-22):
//   EndRound_TerroristsWin <delay>        if the round has not ended yet: T round wins + 1, then TerminateRound(delay, Terrorists_Win)
//   EndRound_CounterTerroristsWin <delay> if the round has not ended yet: CT round wins + 1, then TerminateRound(delay, CTs_Win)
//   EndRound_Draw <delay>                 if the round has not ended yet: TerminateRound(delay, Round_Draw) (no team score)
//   <delay> is the input's float parameter, 0 when there is none: the next round starts that many seconds later.
// CS2's GameRules.TerminateRound never adds to a team's score (point_script.d.ts), so the win is added first with AddTeamScore.
//
// SETUP: vmap_asset_slop_import.py (GAME_ROUND_END_TO_SCRIPT) makes each game_round_end a point_script running this file under the
// same name, and turns  <output> <it> EndRound_<X> <delay>  into  <output> <it> RunScriptInput RoundEnd_<T|CT|Draw>_<delay>  (delay
// with "p" for the decimal point: RoundEnd_T_0, RoundEnd_CT_2p5). CS2 only takes script inputs registered when the map loads: the
// converter writes the map's names between the markers below.
//
// Written against Valve's point_script.d.ts. Not run in CS2.

import { Instance, GameRules, CSRoundEndReason } from "cs_script/point_script";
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

const RE_INPUTS = /*ROUND_END_INPUTS_BEGIN*/[]/*ROUND_END_INPUTS_END*/;
const say = (s) => csApi.Msg(`[round_end] ${s}`);

// CS:GO checked its own "round has ended" flag; here: set when a round ends, cleared when one starts
let ended = false;
Instance.OnRoundEnd(() => {
    ended = true;
});
Instance.OnRoundStart(() => {
    ended = false;
});

const num = (s) => Number(String(s).replace(/^n/, "-").replace("p", "."));
for (const name of RE_INPUTS) {
    const m = /^RoundEnd_(T|CT|Draw)_(n?\d+(?:p\d+)?)$/.exec(name);
    if (!m) continue;
    const who = m[1], delay = Math.max(0, num(m[2]) || 0);
    Instance.OnScriptInput(name, () => {
        if (ended) return;
        if (who === "T") {
            GameRules.AddTeamScore(2, 1);
            GameRules.TerminateRound(CSRoundEndReason.TERRORISTS_WIN, delay);
        } else if (who === "CT") {
            GameRules.AddTeamScore(3, 1);
            GameRules.TerminateRound(CSRoundEndReason.CTS_WIN, delay);
        } else {
            GameRules.TerminateRound(CSRoundEndReason.DRAW, delay);
        }
        ended = true;
        say(`${name}: round ended (${who === "Draw" ? "draw" : who + " win"}), next round in ${delay} s`);
    });
}
