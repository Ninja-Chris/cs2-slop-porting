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
//   the ground is taken away each tick (see freeze(); falling and jumping are left alone, on a moving floor he is held to his place on it). The speed he arrives with is not taken away at once: as in CS:GO it runs out under ground friction (coast), so he can slide or jump on through a trigger. NOT COPIED: Hide Weapon (64), FieldOfView.
//   XAxis / YAxis / AttackAxis / Attack2Axis (a cannon turned by game_ui: XAxis -> a logic_case -> func_rotating StartForward / Stop /
//   StartBackward): as CS:GO's CGameUI::Think (Source SDK game_ui.cpp) x = 1 with move right held, else -1 with move left, else 0;
//   y = 1 forward, else -1 back; the attack axes 1 while held. Each is sent when the player takes the game_ui and whenever it
//   changes, and all four as 0 when he leaves it. The converter gives the logic_case a case for every value a used axis can take
//   ("XAxis:-1", "XAxis:0", "XAxis:1" ...) whose outputs pass that number on, and marks the game_ui in the list below.
//
// SETUP: vmap_asset_slop_import.py (GAME_UI_MODE "script") turns each game_ui into that logic_case (same name; outputs renamed to
// OnCaseNN), sends Activate / Deactivate aimed at it to this point_script as RunScriptInput gui_on_<key> / gui_off_<key> and writes the
// list below. Nothing to set by hand.
// Written against Valve's point_script.d.ts and checked with a stand-in engine only. Not run in CS2.
//
// Console (sv_cheats 1): gui_log 0|1|2|3 (2: the riders' line every tick instead of twice a second). A rider's line ends with what
// stopped his walk on a fast deck ("stopped by <class> <name>"), or with "walked untraced" and why. 3 adds a "probe" line a tick for
// each rider (riderProbe: where the game has him on the deck, whether his hull is inside something there, how far the thing he
// walks at is) and one when he is off the deck; it traces three times a rider a tick and changes nothing.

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
/** map -> { deck name: the pieces of that boat's player-only deck (the converter's RIDER_DECK_WALLS), each
 *  [[x, y, z, ...] its corners on the deck's own axes, [[the corners of a face, by number], ...]], or the name of a deck with the same pieces } */
const DECKS = /*GAMEUI_DECKS_BEGIN*/{}/*GAMEUI_DECKS_END*/;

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

// this map's part of a table the converter filled in (DATA, DECKS)
function mapEntries(table = DATA, none = []) {
    let name = "";
    try {
        name = String(Instance.GetMapName() || "");
    } catch (e) {
        name = "";
    }
    name = name.replace(/\\/g, "/").split("/").pop().replace(/\.vpk$|\.vmap$/i, "").toLowerCase();
    if (table[name]) return table[name];
    const keys = Object.keys(table);
    return keys.length === 1 ? table[keys[0]] : none;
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
    const av = pawn.GetAbsVelocity();
    // Freeze Player: CS:GO only stopped his keys from moving him (FL_ATCONTROLS); the speed he arrived with ran out under ground
    // friction, so a player who ran or jumped through a game_ui's trigger slid on and could leave it again. coast = that speed.
    ui.coast = Math.hypot(av.x, av.y) > COAST_MIN ? { x: av.x, y: av.y } : undefined;
    ui.anchor = ui.coast ? undefined : { x: at.x, y: at.y };     // no speed: held where he stood when he took the game_ui
    fire(ui, "PlayerOn", pawn);
    ui.sent = {};                                                // (every axis is sent anew)
}

function deactivate(ui) {
    const pawn = ui.pawn && ui.pawn.IsValid() ? ui.pawn : undefined;
    if (!ui.pawn) return;
    ui.pawn = undefined;
    fire(ui, "PlayerOff", pawn);
    if (ui.axes) {                                               // CS:GO: "clear out the axis controls"
        for (const a of AXES) fire(ui, `${a}:0`, pawn);
        ui.sent = {};
    }
}

// The four axis outputs: see the header. sent = the value last sent for each (none after Activate: all are sent once).
const AXES = ["XAxis", "YAxis", "AttackAxis", "Attack2Axis"];
function axes(ui, p) {
    const held = (k) => CSInputs[k] !== undefined && p.IsInputPressed(CSInputs[k]);
    const now = { XAxis: held("RIGHT") ? 1 : held("LEFT") ? -1 : 0, YAxis: held("FORWARD") ? 1 : held("BACK") ? -1 : 0, AttackAxis: held("ATTACK") ? 1 : 0, Attack2Axis: held("ATTACK2") ? 1 : 0 };
    for (const a of AXES) {
        if (ui.sent[a] === now[a]) continue;
        ui.sent[a] = now[a];
        fire(ui, `${a}:${now[a]}`, p);
    }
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
// Coasting (see ui.coast): CS:GO's ground friction, CGameMovement::Friction with its default sv_friction 5.2 and sv_stopspeed 80:
// each tick the speed drops by max(speed, stopspeed) x friction x dt. Under COAST_MIN u/s he counts as stopped and is held.
const COAST_FRICTION = 5.2, COAST_STOPSPEED = 80, COAST_MIN = 1;
let carryVotes = 0;                               // > 0: a rider's velocity includes his ground's; < 0: it does not
function freeze(ui, p, dt) {
    const g = p.GetGroundEntity();
    // (in the air he is still held while carryRiders() counts him as riding a deck: a boat bobs, and for the ticks its driver was off
    // the deck he was not held at all, so the key he held to steer walked him off the boat. In game 2026-12-06, gui_log: "in the air
    // ... his velocity x dt -3.89", 250 u/s, then falling. CS:GO's game_ui froze him on the ground or off it.)
    if ((g === undefined && !carried.get(p)) || p.IsNoclipping()) {
        ui.anchor = undefined;
        const a = p.GetAbsVelocity();                              // in the air: what he lands with is what he coasts on with
        ui.coast = Math.hypot(a.x, a.y) > COAST_MIN ? { x: a.x, y: a.y } : undefined;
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
        // (carryRiders() holds a frozen driver to his place on the deck itself, height included, and gives him the deck's velocity)
        if (cd.held) {
            ui.anchor = { x: o.x, y: o.y };
            return;
        }
        if (!ui.anchor || Math.hypot(o.x - ui.anchor.x, o.y - ui.anchor.y) > 4 + Math.hypot(cd.x, cd.y)) ui.anchor = { x: o.x, y: o.y };
        else {
            ui.anchor.x += cd.x;
            ui.anchor.y += cd.y;
        }
        const dvx = dt > 0 ? cd.x / dt : 0, dvy = dt > 0 ? cd.y / dt : 0;      // the deck's velocity
        const keyHeld = MOVE_KEYS.some((k) => CSInputs[k] !== undefined && p.IsInputPressed(CSInputs[k]));
        if (ui.coast) {
            // He came with speed of his own (ran or jumped into the game_ui's trigger; seen on mg_piratewars' cannons, 2026-12-12:
            // held here, he lost that speed in the air and dropped straight down). CS:GO only ignored his keys: in the air he flew
            // on, on the deck his speed over it ran out under friction. Only then is he held to his place.
            const rx = ui.coast.x - dvx, ry = ui.coast.y - dvy, sp = Math.hypot(rx, ry);
            const ns = g !== undefined ? Math.max(0, sp - Math.max(sp, COAST_STOPSPEED) * COAST_FRICTION * dt) : sp;
            if (sp > 0 && ns > COAST_MIN) {
                ui.anchor = undefined;
                if (keyHeld) {
                    ui.coast = { x: dvx + rx * ns / sp, y: dvy + ry * ns / sp };
                    p.Teleport({ velocity: { x: ui.coast.x, y: ui.coast.y, z: v.z } });
                } else ui.coast = { x: v.x, y: v.y };          // no key: what the game itself makes of his speed
                return;
            }
            ui.coast = undefined;
        }
        if (!keyHeld) {
            if (Math.hypot(v.x - dvx, v.y - dvy) > COAST_MIN) ui.coast = { x: v.x, y: v.y };   // moving over the deck with no key held
            return;
        }
        // He is given the deck's own velocity, not none. CS2 moves a player standing on something by his velocity less that
        // thing's (in game 2026-12-06, gui_log: no key held, velocity equal to the deck's, "he moved 0.00"; a driver set to no
        // velocity was moved back by the deck's motion every tick: against the boat's back when one was there, off the boat
        // when not). So a velocity of none is "walking backwards as fast as the boat goes".
        if (Math.abs(v.x - dvx) + Math.abs(v.y - dvy) < 0.01 && Math.abs(o.x - ui.anchor.x) + Math.abs(o.y - ui.anchor.y) < 0.01) return;
        p.Teleport({ position: { x: ui.anchor.x, y: ui.anchor.y, z: o.z }, velocity: { x: dvx, y: dvy, z: v.z } });
        return;
    }
    const gs = Math.hypot(gv.x, gv.y);
    if (!MOVE_KEYS.some((k) => CSInputs[k] !== undefined && p.IsInputPressed(CSInputs[k]))) {
        if (gs > 20 && Math.abs(carryVotes) < 64) carryVotes += Math.hypot(v.x - gv.x, v.y - gv.y) < Math.hypot(v.x, v.y) ? 1 : -1;
        // where he stands with no key held. A tap moves him a fraction of a unit before the script sees the key (one tick), and taken
        // as his new place each time, tapping crept him along (seen in game): the spot only follows him when he is well away from it
        // (carried, pushed, fell), and otherwise moves with his ground
        // no key held: the game itself lets his speed run out; a key pressed while he still slides must not stop him dead
        ui.coast = gs <= 1 && Math.hypot(v.x, v.y) > COAST_MIN ? { x: v.x, y: v.y } : undefined;
        if (!ui.anchor || Math.hypot(o.x - ui.anchor.x, o.y - ui.anchor.y) > 4) ui.anchor = { x: o.x, y: o.y };
        else {
            ui.anchor.x += gv.x * dt;
            ui.anchor.y += gv.y * dt;
        }
        return;
    }
    if (ui.coast && gs <= 1) {
        // a key is held while he still has the speed he came with: the key adds nothing (CS:GO ignored it), the speed runs out under
        // ground friction, and only then is he held. Not on moving ground: there he is held to his place on it, as before.
        const sp = Math.hypot(ui.coast.x, ui.coast.y);
        const ns = Math.max(0, sp - Math.max(sp, COAST_STOPSPEED) * COAST_FRICTION * dt);
        if (ns > COAST_MIN) {
            ui.coast = { x: ui.coast.x * ns / sp, y: ui.coast.y * ns / sp };
            ui.anchor = undefined;
            p.Teleport({ velocity: { x: ui.coast.x, y: ui.coast.y, z: v.z } });
            return;
        }
        ui.coast = undefined;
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

// ---- riders of a boat's player-only deck (<physbox>__deck, the converter's PHYSBOX_RIDER_DECK), and of anything else that only
// moves because its parent does (platform()).
// What CS2 does (server.dll, read from the binary 2026-12-06; the same code as the Source SDK's CGameMovement::SetGroundEntity and
// CBaseEntity::PhysicsSimulate):
//   - when a player lands on something (0x180adb740: no ground before, a ground now) its velocity is taken off his base velocity;
//     when he leaves it through his own movement it is added on. So on the ground his velocity is his speed OVER what he stands
//     on, in the air it is his speed over the world.
//   - a base velocity nobody renewed is put into his velocity at his next simulation (0x180e833b1, x (1 + dt/2)) and cleared.
//   - the thing he stands on is expected to carry him itself (a mover pushes its riders). A deck that is only parented to a physics
//     boat does not: in game (2026-11-28, and every gui_log line since) riders were never taken along.
// So the script carries them: every tick everyone on a deck is moved by as much as the deck moved and turned under him. Moving
// him takes him off the ground for the game, which then lands him again and takes the deck's velocity off him AGAIN, every tick:
// left alone his velocity ran to 250 u/s against the boat's motion within half a second and he was off (gui_log 2026-12-06,
// passenger and driver alike), and no ground friction ever acted on him. So with his place he is given, every tick, the deck's
// velocity plus his own speed over the deck; that speed is what the game shows next tick less the deck velocity he was given,
// with CS:GO's ground friction put on it here while he holds no key. Standing with no key held, or held by a game_ui that freezes
// him (its driver, whatever keys he holds), he is simply kept at his place on the deck, in all three directions (deckCarry).
// Seen stable in game for the driver (20 log lines, "he moved 0.00"); for walking riders not yet seen.
const PIN_SLACK = 4;                             // units a tick: a standing rider the game moved further than this, beyond what the deck's
                                                 // own velocity he was given can move him in a tick, is not put back
const RIDE_KEYS = ["FORWARD", "BACK", "LEFT", "RIGHT", "JUMP"];
const RIDE_MAX = 260;                            // u/s: the most a rider's speed over the deck is let be (a walk is 250)
const RIDE_AIR = 1;                              // seconds a rider who left the deck is still carried sideways (a jump lasts about 0.7 s)
const RIDE_FAST = 200;                           // u/s: on a deck faster than this a walking rider's speed over it is worked out from his keys
const RIDE_WALK = 250;                           // u/s: the speed he then walks at
const RIDE_FLOOR = 0.7;                          // a deck tilted further than this (its up axis' z) is no floor: nobody is held to it
let deckWas = new Map();                         // deck entity -> { o: origin, ax: its three axes } last tick
let riderWas = new Map();                        // pawn -> { o: origin, deck, on, idle, vg, r: his speed over the deck, jam } last tick
let rideSaid = 0;
// What a rider is carried by: a boat's deck, anything else that is parented (the boat's button, a brush fixed to it: CS2 carries
// nobody on a thing that only moves because its parent does), or a physics brush itself.
function platform(g) {
    if (String(g.GetEntityName() || "").endsWith("__deck")) return true;
    const par = typeof g.GetParent === "function" ? g.GetParent() : undefined;
    return !!(par && par.IsValid()) || String(g.GetClassName() || "").startsWith("func_physbox");
}
const carried = new Map();                       // pawn -> { x, y, held } the deck's motion under him this tick (for freeze())
// The deck's whole motion at a place: where that place, fixed to the deck, is now. Its turn about all three axes counts, not
// only its yaw: a boat lifts its bow when its thruster starts and leans in a turn, and that raises or lowers the deck under
// anyone who does not stand at its origin. (Until 2026-12-06 only the yaw and the origin's own rise were followed: in game a
// rider sank into the boat he saw whenever it tilted up under him, "the player's copy of the boat sinks, the boat does not".)
function deckCarry(was, now, at) {
    const v = { x: at.x - was.o.x, y: at.y - was.o.y, z: at.z - was.o.z };
    const l = was.ax.map((u) => v.x * u.x + v.y * u.y + v.z * u.z);
    return { x: now.o.x + now.ax[0].x * l[0] + now.ax[1].x * l[1] + now.ax[2].x * l[2] - at.x,
        y: now.o.y + now.ax[0].y * l[0] + now.ax[1].y * l[1] + now.ax[2].y * l[2] - at.y,
        z: now.o.z + now.ax[0].z * l[0] + now.ax[1].z * l[1] + now.ax[2].z * l[2] - at.z };
}
// ---- the walk of a rider on a fast deck (carryRiders works it out from his keys) is made the way the game makes a walk: his own
// hull is traced along it (Instance.TracePlayer, "trace as a player would collide": against the boat's player-only deck with its
// rails and walls, and whatever else is fixed to the boat), it slides along what it meets, goes up a step and stays down on the
// deck (CS:GO's TryPlayerMove, StepMove, StayOnGround; as trigger_push.js does it). Until 2026-12-08 this walk was not traced at
// all and a rider walked through the rails of a fast boat.
//   The trace starts a little over his place: his place is the one he had on the deck a tick ago, and the deck he is traced
//   against is not at exactly that pose (it tilts and turns between ticks), so at his very place he is often a hair inside the
//   floor, and a trace that starts inside something tells nothing. When even that start is inside something a free one is
//   looked for higher and around it, the nearest first, and the walk starts from there. That happens to a rider who STOOD by a
//   wall: one who stands is held to his place on the deck untraced, while his hull is an upright box that neither turns nor
//   tilts with the boat (beside a rail of a boat that turns by 45 degrees it is 6.6 units wider toward the rail than it was;
//   under a wall that leans 10 degrees with the boat its top is 12.7 units into it). The search ends at 16 units: further out a
//   free place may be the far side of a thin rail (32 units of hull + the rail, less how far in he is).
const STEP = 18;                                 // sv_stepsize
const WALL = 0.7;                                // a surface whose normal's z is under this is a wall, at or over it a floor
const SKIN = 0.25;                               // units a rider stopped by a wall is kept off it: his next walk then starts free of it
const LEAN = 0.26;                               // a wall's face whose normal's z is under this (15 degrees) is taken for the upright face of a step, leaning with the boat
const GRAZE = 0.1;                               // a move that meets a wall at a flatter angle than this cosine is stopped as if at this one
const LIFT = 0.5;                                // units over his place on the deck his walk is traced from
const JAM = 0.25;                                // seconds until a free place is looked for again for a rider who had none
// where the trace of a walk may start, from his place, along the deck's own axes (forward, left, up: over a tilted deck "up" must
// be the deck's, or the start is lifted into a wall that leans with the boat, and a start beside his place into the deck)
const STARTS = [[0, 0, LIFT]];
for (const z of [1, 2, 4, 8, STEP]) STARTS.push([0, 0, z]);
const AROUND = [0.5, 1, 2, 4, 8, 12, 16];
for (const r of AROUND) for (let a = 0; a < 8; a++) STARTS.push([Math.cos(a * Math.PI / 4) * r, Math.sin(a * Math.PI / 4) * r, LIFT]);
// the hull moved by d from q, sliding along what it hits -> where it ends (undefined: q itself is inside something, hits.inside
// is what, when the game tells); what it hit is added to hits as { n: normal, e: entity }. A floor is gone up to; a wall is
// stopped SKIN short of (a move that is already nearer is not made at all), and the rest of the move goes on along it. Each
// trace reaches SKIN / GRAZE further than the move, so that a wall just past the move's end keeps it SKIN off as well.
function hullSlide(p, q, d, hits) {
    for (let i = 0; i < 3; i++) {
        const len = Math.hypot(d.x, d.y, d.z);
        if (len < 0.01) break;
        const far = (len + SKIN / GRAZE) / len;
        const tr = Instance.TracePlayer({ start: q, end: { x: q.x + d.x * far, y: q.y + d.y * far, z: q.z + d.z * far }, player: p });
        if (tr.startedInSolid) {
            if (!i) hits.inside = tr.hitEntity;
            return i ? q : undefined;
        }
        const n = tr.normal, into = tr.didHit ? d.x * n.x + d.y * n.y + d.z * n.z : 0;
        // the part of the move that is made
        const f = !tr.didHit ? 1 : Math.min(1, Math.max(0, tr.fraction * far - (n.z < WALL ? SKIN / Math.max(-into, GRAZE * len) : 0)));
        q = { x: q.x + d.x * f, y: q.y + d.y * f, z: q.z + d.z * f };
        if (f >= 1) break;
        const gap = tr.fraction * far * -into;      // how far from it he was, along its normal
        if (n.z < WALL && gap < SKIN) {
            // nearer the wall than SKIN already: it came at him (his hull does not turn with the boat, so a turning boat's rail
            // closes in on it by up to 0.2 units a tick). He is moved off it again, when nothing is in the way of that.
            const e = { x: q.x + n.x * (SKIN - gap), y: q.y + n.y * (SKIN - gap), z: q.z + n.z * (SKIN - gap) };
            const off = Instance.TracePlayer({ start: q, end: e, player: p });
            if (!off.startedInSolid && !off.didHit) q = e;
        }
        hits.push({ n, e: tr.hitEntity });
        d = { x: (d.x - n.x * into) * (1 - f), y: (d.y - n.y * into) * (1 - f), z: (d.z - n.z * into) * (1 - f) };
    }
    return q;
}
// down from q, as far as a step under his place (height cz) -> { at: where that ends, floor: it is a floor he can stand on }; with
// nothing under him (he walked off the deck) his place in the air at his height, the game drops him
function hullLand(p, q, cz) {
    const dn = Instance.TracePlayer({ start: q, end: { x: q.x, y: q.y, z: cz - STEP }, player: p });
    if (dn.startedInSolid) return undefined;
    if (!dn.didHit) return { at: { x: q.x, y: q.y, z: Math.min(q.z, cz) }, floor: true };
    return { at: dn.end, floor: dn.normal.z >= WALL };
}
// a rider at c on the deck (whose axes are ax) walks by mx, my -> { at: where that takes him, hits: what stopped or turned him }.
// With no free place to walk from among the first `tries` of STARTS, or when he stands inside another player, the walk is made
// untraced, as all walks were before: { at, hits: [], stuck: why }. (Held in place instead he could not walk at all for as long
// as the boat stays fast, and whether that can happen often in game is not known.)
function deckWalk(p, c, mx, my, ax, tries) {
    const d = { x: mx, y: my, z: 0 }, want = Math.hypot(mx, my);
    if (want < 0.01) return { at: c, hits: [] };  // (no walk: he stays at his place on the deck, as a rider who stands)
    let stuck = `no free place to walk from within ${AROUND[AROUND.length - 1]} units`;
    for (let i = 0; i < tries; i++) {
        const [u, v, w] = STARTS[i];
        const s = { x: c.x + ax[0].x * u + ax[1].x * v + ax[2].x * w, y: c.y + ax[0].y * u + ax[1].y * v + ax[2].y * w, z: c.z + ax[0].z * u + ax[1].z * v + ax[2].z * w };
        let hits = [];
        const a = hullSlide(p, s, d, hits);
        if (!a) {
            const e = hits.inside;
            if (!i && e && e !== p && e.IsValid() && e.GetClassName() === "player") {
                stuck = "inside another player";
                break;
            }
            continue;
        }
        const l = hullLand(p, a, c.z);
        let at = l ? l.at : a;
        const got = Math.hypot(a.x - s.x, a.y - s.y);
        if (got < want - 0.01 && s.z < c.z + STEP - LIFT) {
            // stopped short: the same walk from a step higher, taken when it ends on a floor (or over none) and either up on
            // something or further on. If what stopped him is only a step he must get over its edge up there, and he was held
            // SKIN off its face, a face that on a tilted boat leans with it (away from him when its normal points up: by
            // STEP x that slope at the height he is raised to). So up there the walk reaches that much further toward it.
            const wall = hits.find((h) => h.n.z < WALL && Math.hypot(h.n.x, h.n.y) > 0.01);
            const nh = wall ? Math.hypot(wall.n.x, wall.n.y) : 1;
            const reach = wall ? SKIN + 0.05 + (wall.n.z > 0 && wall.n.z < LEAN ? STEP * wall.n.z / nh : 0) : 0;
            const d2 = wall ? { x: d.x - wall.n.x / nh * reach, y: d.y - wall.n.y / nh * reach, z: 0 } : d;
            const up = Instance.TracePlayer({ start: s, end: { x: s.x, y: s.y, z: c.z + STEP }, player: p });
            const hits2 = [], b = up.startedInSolid ? undefined : hullSlide(p, up.end, d2, hits2);
            const l2 = b ? hullLand(p, b, c.z) : undefined;
            if (l2 && l2.floor && (l2.at.z > at.z + 1 || Math.hypot(b.x - s.x, b.y - s.y) > got + reach + 0.01)) [at, hits] = [l2.at, hits2];
        }
        return { at, hits };
    }
    return { at: { x: c.x + mx, y: c.y + my, z: c.z }, hits: [], stuck };
}
// ---- the walls of a boat's deck, held by the script (the converter's RIDER_DECK_WALLS writes each deck's pieces into DECKS).
// The deck is a moving body of its own, joined to its boat's by the game (CS2's server.dll: a solid parented to a moving physics
// object becomes one too, held by a weld joint), and to CS2's physics a player cannot be moved: a rider who presses on a wall of
// the deck pushes that wall away. In game (gui_log 3, 2026-12-13, mg_piratewars) the game's own collision kept a rider 0.03 off
// the wall every tick while the wall went 19 units out of its place on the boat within two seconds, and he fell out of the boat.
// The deck ENTITY never left its boat: what gave way was its collision. (Hung from a point entity instead, the deck is a body
// nothing pushes; in game, 2026-12-19, riders fared worse on it.)
// So a rider is held by the deck's pieces as they lie on the deck entity's own axes, worked out here with no trace (a trace meets
// the collision that gave way). Checked against those logs: with the boat frozen the game stopped him at 25.92 and -25.02 across
// the deck, and so do these pieces; on the boat turned 45.8 degrees the game at -18.41, these pieces at -18.39.
//   - his box is the game's: upright, 32 x 32 x 72 (54 ducked); it does not turn or tilt with the boat;
//   - only what a piece has higher than a step (STEP) over his feet counts: his box is taken from that height up, so a floor, a
//     slope he stands on and anything he can step onto are left to the game;
//   - box and piece are apart when some direction shows a gap between them: the piece's faces, the box's own three axes, and each
//     edge of the piece crossed with each of those (the separating axes of two convex shapes);
//   - the way from his place a tick ago (as the deck has it now) to where he is to be put is gone in steps of WALL_SUB: a box
//     found in a piece is put WALL_SKIN outside it the shortest way that goes sideways (when he is moving: the shortest that goes
//     against his move), and the rest of the way goes on along that face (CS:GO's TryPlayerMove); the part of his speed over the
//     deck that goes into the face is taken off (ClipVelocity);
//   - a piece he is further inside than WALL_MAX is not a wall he walked into (he was put there): left to the game.
// A rider who touches no wall is put exactly where he was going to be put.
const WALL_SKIN = 0.03125;                       // units off a wall, as the game's own collision keeps
const WALL_IN = 0.01;                            // units inside a piece from which his box counts as in it
const WALL_SUB = 0.5;                            // units a step
const WALL_MAX = 4;                              // units
const HULL = 16, HULL_STAND = 72, HULL_DUCK = 54;
const deckShapes = new Map();                    // deck name -> its pieces [{ n: face normals, e: edge directions, v: corners, c: middle, r }] (on the deck's axes), or null
function deckShape(name) {
    name = String(name || "").toLowerCase();
    if (deckShapes.has(name)) return deckShapes.get(name);
    const all = mapEntries(DECKS, {});
    let raw = all[name], shape = null;
    if (typeof raw === "string") raw = all[raw];
    if (Array.isArray(raw)) {
        shape = [];
        for (const [flat, faces] of raw) {
            const v = [];
            for (let i = 0; i + 2 < flat.length; i += 3) v.push([flat[i], flat[i + 1], flat[i + 2]]);
            if (v.length < 4) continue;
            const c = [0, 1, 2].map((k) => v.reduce((t, q) => t + q[k], 0) / v.length);
            const n = [], e = [];
            for (const f of faces) {
                // (Newell's normal of the face's outline)
                let q = [0, 0, 0];
                for (let i = 0; i < f.length; i++) {
                    const a = v[f[i]], b = v[f[(i + 1) % f.length]];
                    q = [q[0] + (a[1] - b[1]) * (a[2] + b[2]), q[1] + (a[2] - b[2]) * (a[0] + b[0]), q[2] + (a[0] - b[0]) * (a[1] + b[1])];
                    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], dl = Math.hypot(d[0], d[1], d[2]);
                    if (dl > 1e-3 && !e.some((o) => Math.abs(o[0] * d[0] + o[1] * d[1] + o[2] * d[2]) > 0.9999 * dl)) e.push(d.map((x) => x / dl));
                }
                const l = Math.hypot(q[0], q[1], q[2]);
                if (l > 1e-6 && !n.some((o) => Math.abs(o[0] * q[0] + o[1] * q[1] + o[2] * q[2]) > 0.9999 * l)) n.push(q.map((x) => x / l));
            }
            if (n.length >= 3) shape.push({ n, e, v, c, r: Math.max(...v.map((q) => Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]))) });
        }
        if (!shape.length) shape = null;
    }
    deckShapes.set(name, shape);
    return shape;
}
const hullOf = (p) => ((typeof p.IsDucked === "function" && p.IsDucked()) || (typeof p.IsDucking === "function" && p.IsDucking()) ? HULL_DUCK : HULL_STAND);
// P: the deck now { o, ax }; from, to: his place (x, y) a tick ago as the deck has it now, and where he is to be put (x, y, z);
// h: his box's height -> { x, y, hits: [{ x, y } the way out of each face that held him] }, or undefined when no wall held him
function deckWalls(shape, P, from, to, h) {
    const [f, l, u] = P.ax, hz = (h - STEP) / 2, cz = to.z + STEP + hz;        // (his box from a step over his feet up)
    let sx = to.x - from.x, sy = to.y - from.y;
    const len = Math.hypot(sx, sy);
    if (len > 32) return undefined;                  // (put somewhere else altogether: not a walk)
    // the pieces his box can reach on that way, as they lie in the world now: for each direction that can show a gap, the
    // piece's reach along it (lo..hi) and the box's (r either side of its middle)
    const m = { x: (from.x + to.x) / 2 - P.o.x, y: (from.y + to.y) / 2 - P.o.y, z: cz - P.o.z };
    const ml = [m.x * f.x + m.y * f.y + m.z * f.z, m.x * l.x + m.y * l.y + m.z * l.z, m.x * u.x + m.y * u.y + m.z * u.z];
    const reach = Math.hypot(HULL, HULL, hz) + len / 2 + WALL_MAX + 1;
    const turn = (q) => [f.x * q[0] + l.x * q[1] + u.x * q[2], f.y * q[0] + l.y * q[1] + u.y * q[2], f.z * q[0] + l.z * q[1] + u.z * q[2]];
    const near = [];
    for (const pc of shape) {
        if (Math.hypot(pc.c[0] - ml[0], pc.c[1] - ml[1], pc.c[2] - ml[2]) > pc.r + reach) continue;
        const vw = pc.v.map((q) => { const w = turn(q); return [w[0] + P.o.x, w[1] + P.o.y, w[2] + P.o.z]; });
        const axes = [];
        const add = (a) => {
            let lo = Infinity, hi = -Infinity;
            for (const w of vw) {
                const t = a[0] * w[0] + a[1] * w[1] + a[2] * w[2];
                if (t < lo) lo = t;
                if (t > hi) hi = t;
            }
            axes.push({ x: a[0], y: a[1], z: a[2], lo, hi, r: HULL * (Math.abs(a[0]) + Math.abs(a[1])) + hz * Math.abs(a[2]), side: Math.hypot(a[0], a[1]) });
        };
        add([1, 0, 0]);
        add([0, 1, 0]);
        add([0, 0, 1]);
        for (const q of pc.n) add(turn(q));
        for (const q of pc.e) {
            const d = turn(q);
            // (the edge crossed with the box's three axes)
            for (const a of [[0, d[2], -d[1]], [-d[2], 0, d[0]], [d[1], -d[0], 0]]) {
                const al = Math.hypot(a[0], a[1], a[2]);
                if (al > 1e-3) add([a[0] / al, a[1] / al, a[2] / al]);
            }
        }
        near.push(axes);
    }
    if (!near.length) return undefined;
    let x = from.x, y = from.y;
    const hits = [];
    // his box at (x, y) put out of the pieces it is in; (mx, my): the way it was going, or 0 0
    const settle = (mx, my) => {
        for (let pass = 0; pass < 4; pass++) {
            let best;
            for (const axes of near) {
                let c;
                for (const a of axes) {
                    const mid = a.x * x + a.y * y + a.z * cz;
                    const up = a.hi - (mid - a.r), down = mid + a.r - a.lo;      // how far the box is in, going up and down this direction
                    if (up <= WALL_IN || down <= WALL_IN) { c = undefined; break; }     // a gap: apart
                    if (a.side < WALL) continue;                                         // (no way out up or down)
                    for (const [far, sg] of [[(up + WALL_SKIN) / a.side, 1], [(down + WALL_SKIN) / a.side, -1]]) {
                        const ux = sg * a.x / a.side, uy = sg * a.y / a.side, back = mx * ux + my * uy < -0.01;
                        if (!c || (back && !c.back) || (back === c.back && far < c.far)) c = { x: ux, y: uy, far, back };
                    }
                }
                if (c && c.far <= WALL_MAX && (!best || c.far > best.far)) best = c;
            }
            if (!best) return;
            [x, y] = [x + best.x * best.far, y + best.y * best.far];
            hits.push({ x: best.x, y: best.y });
            // (the rest of the way goes on along that face)
            const k = sx * best.x + sy * best.y;
            if (k < 0) [sx, sy] = [sx - k * best.x, sy - k * best.y];
        }
    };
    settle(0, 0);                                    // where he was: the deck has turned or tilted since, his box has not
    const steps = Math.ceil(len / WALL_SUB);
    [sx, sy] = steps ? [sx / steps, sy / steps] : [0, 0];
    for (let i = 0; i < steps; i++) {
        const sl = Math.hypot(sx, sy);
        if (sl < 1e-6) break;
        [x, y] = [x + sx, y + sy];
        settle(sx / sl, sy / sl);
    }
    return hits.length ? { x, y, hits } : undefined;
}
function carryRiders(dt) {
    const decks = new Map(), riders = new Map();
    const tNow = Instance.GetGameTime();
    carried.clear();
    const frozen = new Set();
    for (const ui of uis.values()) if (ui.pawn && ui.flags & SF_FREEZE) frozen.add(ui.pawn);
    for (const p of csApi.FindEntitiesByClass("player")) {
        if (!p || !p.IsValid() || typeof p.GetGroundEntity !== "function" || !p.IsAlive()) continue;
        let g = p.GetGroundEntity();
        const pw = riderWas.get(p);
        let air = false;
        if (!g || !g.IsValid() || !platform(g)) {
            // off the deck for a moment (it bobs, he jumps): still taken along sideways for RIDE_AIR seconds, as a player in CS:GO
            // kept the speed of the boat he jumped from. Reported in game: riders slid off a moving boat.
            if ((!g || !g.IsValid()) && pw && pw.deck.IsValid() && tNow - pw.on <= RIDE_AIR) {
                g = pw.deck;
                air = true;
            } else {
                if (LOG > 2 && pw && pw.deck.IsValid()) {
                    const P = { o: pw.deck.GetAbsOrigin(), ax: axesOf(pw.deck.GetAbsAngles()) }, q = p.GetAbsOrigin();
                    const l = P.ax.map((u) => ((q.x - P.o.x) * u.x + (q.y - P.o.y) * u.y + (q.z - P.o.z) * u.z).toFixed(2)).join(" ");
                    say(`  probe t ${tNow.toFixed(3)}: rider off ${pw.deck.GetEntityName()}: stands on ${g && g.IsValid() ? `${g.GetClassName()} ${g.GetEntityName()}` : "nothing"}, at ${l} on that deck`);
                }
                continue;
            }
        }
        if (!decks.has(g)) decks.set(g, { o: g.GetAbsOrigin(), ax: axesOf(g.GetAbsAngles()) });
        const now = decks.get(g), was = deckWas.get(g), o = p.GetAbsOrigin();
        let at = o, vg, rr, jam, met = "";
        const keys = RIDE_KEYS.some((k) => CSInputs[k] !== undefined && p.IsInputPressed(CSInputs[k]));
        // who stands still on the deck: no movement or jump key held, or a game_ui that freezes him has him (the keys he holds
        // steer the boat, he does not walk; only a jump is his own)
        const still = frozen.has(p) ? !(CSInputs.JUMP !== undefined && p.IsInputPressed(CSInputs.JUMP)) : !keys;
        if (was && pw && pw.deck === g && dt > 0) {
            const d = deckCarry(was, now, pw.o);      // the deck's motion at the place he stood last tick
            const dx = d.x, dy = d.y, dz = d.z;
            if (Math.hypot(dx, dy, dz) < 64) {       // (a teleported boat is not followed)
                const v = p.GetAbsVelocity();
                const gx = dx / dt, gy = dy / dt;        // the deck's velocity under him
                // (a deck that only rises: a standing rider is raised with it however slowly it goes; a walking one is left to the
                // game below 0.01 a tick, as before)
                const rest = Math.hypot(dx, dy) <= 0.005 && Math.abs(dz) <= (still ? 0.001 : 0.01);
                let nx = o.x, ny = o.y, nz = o.z, how, held = false;
                // the deck's walls (deckWalls): from his place a tick ago, as the deck has it now, to where he is put
                const shape = deckShape(g.GetEntityName());
                const walls = () => (shape ? deckWalls(shape, now, { x: pw.o.x + dx, y: pw.o.y + dy }, { x: nx, y: ny, z: nz }, hullOf(p)) : undefined);
                if (air) {
                    // in the air his own velocity moves him (the game put the boat's into it as he left the deck): only what
                    // that falls short of the deck's motion, along it, is made up
                    const dl = Math.hypot(dx, dy);
                    if (dl > 0.005) {
                        const f = 1 - Math.max(0, Math.min(1, (v.x * dt * dx + v.y * dt * dy) / (dl * dl)));
                        [nx, ny] = [o.x + dx * f, o.y + dy * f];
                    }
                    const wl = walls();
                    if (wl) [nx, ny] = [wl.x, wl.y];
                    if (nx !== o.x || ny !== o.y) {
                        at = { x: nx, y: ny, z: nz };
                        p.Teleport({ position: at });
                    }
                    how = `in the air, made up to the deck's motion${wl ? ", held by the deck's wall" : ""}`;
                } else if (rest && !pw.vg) {
                    how = "deck at rest";                 // nothing to carry him by, and he was not being carried: left to the game
                } else {
                    // on the deck. His speed over the deck: what he has now less the deck's velocity he was given last tick (or,
                    // having just landed, the deck's now: the game takes that off him itself, see the notes above carryRiders)
                    let rx2 = v.x - (pw.vg ? pw.vg.x : gx), ry2 = v.y - (pw.vg ? pw.vg.y : gy);
                    // (the game moves him by some part of the velocity he was given last tick, which is the deck's: on a fast boat that
                    // alone is more than PIN_SLACK. In game 2026-12-07, mg_piratewars, a boat at 1250 u/s: every tick the game's
                    // move passed 4 units the standing driver was taken for walking against the boat at 260 u/s and lost 4 units.)
                    const reach = PIN_SLACK + (pw.vg ? Math.hypot(pw.vg.x, pw.vg.y) * dt : 0);
                    const pinned = still && pw.idle && now.ax[2].z >= RIDE_FLOOR && Math.hypot(o.x - pw.o.x, o.y - pw.o.y, o.z - pw.o.z) <= reach;
                    if (pinned) {
                        // he stood still this tick and the last: he stays at his place ON THE DECK, in height as well. The game
                        // itself never raises a rider with a deck that only moves because its parent does (in game 2026-11-28:
                        // riders sank into the deck whenever the boat rose), and what it did to his height while the script has
                        // been moving him is not known (every gui_log line: 0.06 units down a tick from where he was put)
                        [rx2, ry2] = [0, 0];
                        [nx, ny, nz] = [pw.o.x + dx, pw.o.y + dy, pw.o.z + dz];
                        held = true;
                    } else if (pw.vg && Math.hypot(pw.vg.x, pw.vg.y) > RIDE_FAST) {
                        // A fast deck. The game caps the speed of a player on the ground at about his walking speed, so on a deck
                        // faster than that the velocity read back says nothing about how he walks (in game 2026-12-07,
                        // mg_piratewars, boat at 1250 u/s: read back as 250 u/s whatever he was given). His speed over the deck is
                        // worked out here instead: toward RIDE_WALK the way his movement keys and his view point (CS:GO's
                        // sv_accelerate 5.5), ground friction with no key; and he is put where that walk takes him from his last place
                        // on the deck, in height as well (deckWalk: his hull traced along it, so the boat's rails and walls stop him).
                        let [px, py] = pw.r ? [pw.r.x, pw.r.y] : [0, 0];
                        const held = (k) => (CSInputs[k] !== undefined && p.IsInputPressed(CSInputs[k]) ? 1 : 0);
                        const fwd = held("FORWARD") - held("BACK"), left = held("LEFT") - held("RIGHT");
                        if (fwd || left) {
                            const yaw = (typeof p.GetEyeAngles === "function" ? p.GetEyeAngles().yaw : p.GetAbsAngles().yaw) * Math.PI / 180;
                            let [wx, wy] = [Math.cos(yaw) * fwd - Math.sin(yaw) * left, Math.sin(yaw) * fwd + Math.cos(yaw) * left];
                            const wl = Math.hypot(wx, wy) || 1;
                            [wx, wy] = [wx / wl * RIDE_WALK, wy / wl * RIDE_WALK];
                            const al = Math.hypot(wx - px, wy - py), step = 5.5 * RIDE_WALK * dt;
                            const k = al > step ? step / al : 1;
                            [px, py] = [px + (wx - px) * k, py + (wy - py) * k];
                        } else {
                            const sp = Math.hypot(px, py);
                            const k = sp > 0.1 ? Math.max(0, sp - Math.max(sp, 80) * 5.2 * dt) / sp : 0;
                            [px, py] = [px * k, py * k];
                        }
                        const w = deckWalk(p, { x: pw.o.x + dx, y: pw.o.y + dy, z: pw.o.z + dz }, px * dt, py * dt, now.ax, pw.jam > tNow ? 1 : STARTS.length);
                        if (w.stuck) {
                            jam = pw.jam > tNow ? pw.jam : tNow + JAM;
                            met = `, ${w.stuck}: walked untraced`;
                        }
                        for (const { n, e } of w.hits) {
                            // a wall takes the part of his speed that goes into it (CS:GO's ClipVelocity): he is not left
                            // pressing into it for as long as his speed takes to turn round
                            const h = Math.hypot(n.x, n.y);
                            if (n.z >= WALL || h < 0.01) continue;
                            const into = (px * n.x + py * n.y) / h;
                            if (into < 0) [px, py] = [px - n.x / h * into, py - n.y / h * into];
                            met = `, stopped by ${e && e.IsValid() ? `${e.GetClassName()} ${e.GetEntityName()}` : "the world"}`;
                        }
                        [rx2, ry2] = [px, py];
                        [nx, ny, nz] = [w.at.x, w.at.y, w.at.z];
                    } else {
                        if (!keys) {
                            // ground friction on his speed over the deck (CS:GO's: sv_friction 5.2, sv_stopspeed 80): the game's
                            // own does not act, he is off the ground for the game every tick the script moves him
                            const sp = Math.hypot(rx2, ry2);
                            const k = sp > 0.1 ? Math.max(0, sp - Math.max(sp, 80) * 5.2 * dt) / sp : 0;
                            [rx2, ry2] = [rx2 * k, ry2 * k];
                        }
                        const sp = Math.hypot(rx2, ry2);
                        if (sp > RIDE_MAX) [rx2, ry2] = [rx2 * RIDE_MAX / sp, ry2 * RIDE_MAX / sp];
                        [nx, ny] = [o.x + dx, o.y + dy];
                        // walking: his height is the game's (he steps up and down the boat's own parts), raised when the deck
                        // rose under him and he did not rise with it
                        if (dz > 0 && o.z - pw.o.z < dz) nz = pw.o.z + dz;
                    }
                    const wl = walls();
                    if (wl) {
                        met += `, held by the deck's wall (${Math.hypot(wl.x - nx, wl.y - ny).toFixed(2)} units)`;
                        [nx, ny] = [wl.x, wl.y];
                        for (const n of wl.hits) {
                            const into = rx2 * n.x + ry2 * n.y;
                            if (into < 0) [rx2, ry2] = [rx2 - n.x * into, ry2 - n.y * into];
                        }
                    }
                    at = { x: nx, y: ny, z: nz };
                    vg = rest ? undefined : { x: gx, y: gy };
                    rr = { x: rx2, y: ry2 };
                    p.Teleport({ position: at, velocity: { x: gx + rx2, y: gy + ry2, z: v.z } });
                    how = pinned ? `held to his place${met}` : `carried, his speed over the deck ${rx2.toFixed(0)} ${ry2.toFixed(0)}${met}`;
                }
                carried.set(p, { x: dx, y: dy, held });
                if (LOG && (LOG > 1 || Math.hypot(dx, dy) > 0.05) && (LOG > 1 || tNow - rideSaid >= 0.5)) {
                    rideSaid = tNow;
                    // (the height he is put at, over the deck's origin along the deck's own up: steady for a rider who stands)
                    const up = now.ax[2], hp = (at.x - now.o.x) * up.x + (at.y - now.o.y) * up.y + (at.z - now.o.z) * up.z;
                    say(`rider on ${g.GetClassName()} ${g.GetEntityName()}: deck moved ${dx.toFixed(2)} ${dy.toFixed(2)} ${dz.toFixed(2)}, he moved ${(o.x - pw.o.x).toFixed(2)} ${(o.y - pw.o.y).toFixed(2)} ` +
                        `${(o.z - pw.o.z).toFixed(2)}, his velocity x dt ${(v.x * dt).toFixed(2)} ${(v.y * dt).toFixed(2)} ${(v.z * dt).toFixed(2)}, height on the deck ${hp.toFixed(2)}: ${how}`);
                    if (LOG > 2) say(riderProbe(p, o, at, now, was, v, pw));
                }
            }
        }
        riders.set(p, { o: at, deck: g, on: air ? pw.on : tNow, idle: !air && still, vg, r: rr, jam });
    }
    deckWas = decks;
    riderWas = riders;
}

// ---- a boat's player-only deck must sit where its boat is. It is parented to the boat, yet in game (2026-12-06) it was seen to
// sink or stay behind while the boat itself did not (players then seem to slide off the boat they see: they stand still on a deck
// that is no longer under it). Nothing in the scripts moves a deck. So its place in its boat's own frame is noted when it is first
// seen (map / round start, the boat at rest), and every tick a deck found more than DECK_SLACK units from that place is put back.
// gui_log 1 prints each time that happens, with how far it was off.
const DECK_SLACK = 0.25;
const deckHome = new Map();                      // deck entity -> { par, l: its origin in the parent's frame, same: angles equal the parent's }
let deckScan = 0, deckSaid = 0;
// gui_log 3: what the game has done with a rider this tick (nothing here moves him). Positions are on the deck's own axes (forward,
// left, up from its origin), so they can be laid over the boat's brushes in the map.
function riderProbe(p, o, at, now, was, v, pw) {
    const loc = (q, P) => P.ax.map((u) => ((q.x - P.o.x) * u.x + (q.y - P.o.y) * u.y + (q.z - P.o.z) * u.z).toFixed(2)).join(" ");
    const tp = (a, b) => { try { return Instance.TracePlayer({ start: a, end: b, player: p }); } catch (e) { return undefined; } };
    const who = (t) => (t && t.hitEntity && t.hitEntity.IsValid() ? `${t.hitEntity.GetClassName()} ${t.hitEntity.GetEntityName()}` : "the world");
    const up = now.ax[2], lift = (q, h) => ({ x: q.x + up.x * h, y: q.y + up.y * h, z: q.z + up.z * h });
    const o1 = lift(o, 0.5), t0 = tp(o, { x: o.x, y: o.y, z: o.z + 0.01 }), t1 = tp(o1, lift(o, 0.51));
    const inside = (t) => (!t ? "trace failed" : t.startedInSolid ? `inside ${who(t)}` : "free");
    const k = (n) => (CSInputs[n] !== undefined && p.IsInputPressed(CSInputs[n]) ? 1 : 0), fw = k("FORWARD") - k("BACK"), lf = k("LEFT") - k("RIGHT");
    let probe = "no key";
    if (fw || lf) {
        const yaw = (typeof p.GetEyeAngles === "function" ? p.GetEyeAngles().yaw : p.GetAbsAngles().yaw) * Math.PI / 180;
        const wx = Math.cos(yaw) * fw - Math.sin(yaw) * lf, wy = Math.sin(yaw) * fw + Math.cos(yaw) * lf, wl = Math.hypot(wx, wy) || 1;
        const t2 = tp(o1, { x: o1.x + wx / wl * 24, y: o1.y + wy / wl * 24, z: o1.z });
        probe = !t2 ? "trace failed" : t2.startedInSolid ? `starts inside ${who(t2)}` : !t2.didHit ? "nothing within 24"
            : `${(t2.fraction * 24).toFixed(2)} to ${who(t2)}, normal ${t2.normal.x.toFixed(2)} ${t2.normal.y.toFixed(2)} ${t2.normal.z.toFixed(2)}`;
    }
    const yawOf = (P) => (Math.atan2(P.ax[0].y, P.ax[0].x) * 180 / Math.PI).toFixed(2);
    return `  probe t ${Instance.GetGameTime().toFixed(3)}: on the deck ${loc(o, now)} (by the deck a tick ago ${loc(o, was)}), put at ${loc(at, now)}; ` +
        `hull where the game has him ${inside(t0)}, 0.5 higher ${inside(t1)}; toward his keys (${fw} ${lf}): ${probe}; ` +
        `velocity ${v.x.toFixed(1)} ${v.y.toFixed(1)} ${v.z.toFixed(1)}, given ${pw.vg ? `${pw.vg.x.toFixed(1)} ${pw.vg.y.toFixed(1)}` : "none"}; ` +
        `deck yaw ${yawOf(now)} (a tick ago ${yawOf(was)})`;
}

const axesOf = (a) => {
    const r = Math.PI / 180, sp = Math.sin(a.pitch * r), cp = Math.cos(a.pitch * r), sy = Math.sin(a.yaw * r), cy = Math.cos(a.yaw * r);
    const sr = Math.sin(a.roll * r), cr = Math.cos(a.roll * r);
    return [{ x: cp * cy, y: cp * sy, z: -sp }, { x: sr * sp * cy - cr * sy, y: sr * sp * sy + cr * cy, z: sr * cp }, { x: cr * sp * cy + sr * sy, y: cr * sp * sy - sr * cy, z: cr * cp }];
};
function deckSync(now) {
    if (now >= deckScan) {
        deckScan = now + 1;
        for (const [d] of deckHome) if (!d.IsValid()) deckHome.delete(d);
        for (const d of csApi.FindEntitiesByClass("func_clip_interaction_layer")) {
            if (!d || !d.IsValid() || deckHome.has(d) || !String(d.GetEntityName() || "").endsWith("__deck")) continue;
            const par = typeof d.GetParent === "function" ? d.GetParent() : undefined;
            if (!par || !par.IsValid()) continue;
            const ax = axesOf(par.GetAbsAngles()), po = par.GetAbsOrigin(), o = d.GetAbsOrigin(), pa = par.GetAbsAngles(), da = d.GetAbsAngles();
            const v = { x: o.x - po.x, y: o.y - po.y, z: o.z - po.z };
            deckHome.set(d, { par, l: ax.map((u) => v.x * u.x + v.y * u.y + v.z * u.z),
                same: Math.abs(pa.pitch - da.pitch) + Math.abs(pa.yaw - da.yaw) + Math.abs(pa.roll - da.roll) < 0.01 });
        }
    }
    for (const [d, h] of deckHome) {
        if (!d.IsValid() || !h.par.IsValid()) continue;
        const pa = h.par.GetAbsAngles(), ax = axesOf(pa), po = h.par.GetAbsOrigin(), o = d.GetAbsOrigin();
        const want = { x: po.x + ax[0].x * h.l[0] + ax[1].x * h.l[1] + ax[2].x * h.l[2], y: po.y + ax[0].y * h.l[0] + ax[1].y * h.l[1] + ax[2].y * h.l[2],
            z: po.z + ax[0].z * h.l[0] + ax[1].z * h.l[1] + ax[2].z * h.l[2] };
        const off = Math.hypot(want.x - o.x, want.y - o.y, want.z - o.z);
        if (off <= DECK_SLACK) continue;
        d.Teleport(h.same ? { position: want, angles: pa } : { position: want });
        if (LOG && now - deckSaid >= 0.5) {
            deckSaid = now;
            say(`deck ${d.GetEntityName()} was ${off.toFixed(1)} units from its place on its boat (${(o.x - want.x).toFixed(1)} ${(o.y - want.y).toFixed(1)} ${(o.z - want.z).toFixed(1)}): put back`);
        }
    }
}

let thinkErrors = 0;
let lastThink = 0;
function think() {
    Instance.SetNextThink(Instance.GetGameTime());
    try {
        const now = Instance.GetGameTime();
        const dt = Math.min(Math.max(now - lastThink, 0), 0.1);
        lastThink = now;
        deckSync(now);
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
            if (ui.axes) axes(ui, p);
            if (ui.flags & SF_FREEZE) freeze(ui, p, dt);
        }
    } catch (e) {
        if (thinkErrors++ < 5) say(`error: ${(e && e.stack) || e}`);
    }
}

const patterns = [];
for (const [key, name, flags, ax] of mapEntries()) {
    if (!name) {                                  // a wildcard target (name*): every game_ui whose name starts with it
        patterns.push(key);
        continue;
    }
    const ui = { key, name, flags: Number(flags) || 0, pawn: undefined, since: 0, axes: !!ax, sent: {} };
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
        const lv = Number(String(a === undefined ? "" : a).trim());
        LOG = lv >= 3 ? 3 : lv >= 2 ? 2 : lv ? 1 : 0;   // 2: a rider line every tick; 3: and a probe line (riderProbe)
        say(`log ${LOG}; riders' velocity includes their ground's: ${carryVotes > 0 ? "yes" : carryVotes < 0 ? "no" : "not seen yet"} (${carryVotes})`);
    });
}
