// push_mass.js (v30): the tag for the mass (and footprint / weight) may stand at the END of a name:
// <name>__pm<mass>[_s<x>x<y>[o<x>x<y>] | _w<x>x<y>x<z>[a]] (12.5 is written 12p5), read as push_<mass>[_<tag>]_<name>. The
// converter writes that where the map picks the entity by the start of its name (a filtername "crate*"), which a push_ in front
// would break. Nothing else differs from v26: v27 to v29 also handled the props the converter makes of a
// func_physbox_multiplayer, and that is taken out again. CS:GO's players did not collide with a func_physbox_multiplayer (it is
// in the pushaway collision group: CS:GO server.dll 0x10360ab0, 0x102b5703), so there is nothing to push; the converter makes it
// a prop_physics_multiplayer, which this script leaves to CS2. Checked with node only, not in CS2.
// v26: the next think is asked for before a tick's work and an error in a tick is caught and reported (five
// times at most). Until v25 the next think was asked for at the end of the tick, so one error anywhere in it (an entity removed
// in the middle of a tick, a player leaving the server) stopped the whole script for every player until the map changed. A new
// round starts the think again as well. Found in a review for servers with several players; no such stop was reported.
// v25: the one-second "still riding" rule of v23 now also holds where a prop knocks a player and where a player
// pushes a prop (ridden()): a boat's rider who is off the deck for a tick is no longer knocked or carried off by his own boat.
// v24: friction where the player's box presses on a prop (CONTACT_FRICTION, see pushCsgo): moving along the face
// while pushing now drags and turns the prop too. Not seen in game: pm_log 1 prints the pushes.
// v23: a rider who leaves a boat's deck for a moment (it bobs, they jump) still counts as riding it for a second
// (MOVER_RIDE_GRACE). Without that the boat's own deck and parts moving under them were taken for brushes coming at them, and
// the v20 pass put them "ahead" of the boat each such tick (the report: players slide off the hellz boats, whoever steers). Not
// seen in game. Console: pm_mover 0|1 prints each time a player is moved by this pass, pm_log 0|1 the pushes on props.
// v22: two cases v21 missed (the report: sometimes the player still ends inside the thwomp and drops out about a
// second later, which is the game's own once-a-second stuck check). 1: when any other brush near the player moved on the tick
// the door stopped inside them (the next thwomp along), the door was not put back. 2: a player the door already carries along
// inside it was left there; they are now put out of it the way it came from. Not seen in game.
// v21: a door that comes down on a player standing under it ends against them, as in CS:GO, instead of inside
// them (moverCrush; the report: stuck in the thwomps, "Interpenetrating entities! (player and func_door)" in the console).
// The game still stops the door itself (hurting, turning back or pressing on, as the door is set up); this pass then puts
// the door back off the player, since there is no room to put the player ahead of it. Brushes are now looked for 96 units
// from the player (was 48), so a fast door is known to move before it arrives. Not seen in game: DEBUG_MOVER prints it.
// v20: a player in the way of a moving or turning brush is now kept ahead of it (moverPass, MOVER_LEAD). v17-v19
// only acted on a player found inside a brush, and put them just clear of where the brush's collision was. In CS2 (order read
// in its server binary) the player moves first, then the brush entity, and the brush's collision body only follows in the
// physics step at the end of the tick; the brush's push tests against that body, so it is a tick late too. A player just clear
// of the body was inside it again when it arrived, started the next move inside it and lost all speed: still hanging (the
// report: jumping in front of a turning cannon). Now the player's box is swept back against the brush's movement and put far
// enough ahead that the body does not reach them; their own speed is left alone, so they fall on. Not seen in game:
// DEBUG_MOVER prints each time a player is moved.
// v19: what a player stands on means the whole parented assembly (a boat's physbox, its player-only deck,
// the button on it), not only the one entity under their feet: the rider is no longer moved "clear" of his own boat's parts
// (the v15 moving-brush pass), does not push his own boat through its deck, and is not knocked by it. Not seen in game.
// v18: a physics prop or physbox that runs into a player now knocks them, as in CS:GO with
// cs_enable_player_physics_box 1 (knockPass, KNOCK_PLAYERS; the comment there says what is CS:GO's rule and what is an
// estimate). Only props the converter tagged with a mass. A prop that is pressed steadily into a player (no speed of its own
// left once CS2 has stopped it) does not move them. Not seen in game: DEBUG_KNOCK prints each knock.
// v17: a player caught by a moving or turning brush falls clear of it again, as in CS:GO with
// cs_enable_player_physics_box 1 (moverPass, MOVER_UNSTICK). Both games push a player out of a moving brush's way with the
// same code (Source 1's push, read in CS2's server binary), and that push can leave the player's box inside the brush or
// exactly on it. CS2's player move (read there too) then cannot move at all and gives up all its speed: the player hangs on
// the brush. CS:GO's player also had an 85 kg physics box that the brush's physics body shoved clear, and a player found
// inside something was put where that box was (Source SDK player.cpp, CBasePlayer::VPhysicsShadowUpdate: the player's place
// is traced, and "allsolid / startsolid" sets it to the box's). A brush moved by the game does not count as touching a
// physics object there (CS:GO's vphysics.dll, the player controller's IsInContact skips objects the game controls), so the
// player's speed was left alone and they simply fell on. CS2 has no such box.
// Here a player whose box is inside a brush, or in the air and stopped at once on a face that is no floor, is put at the
// nearest place clear of the brush along the way its surface moved there since the last tick; nothing else about them
// changes. The brushes next to a player in the air are read every tick, and those next to a standing player every fourth
// tick (v17; what is read stays read for a second), so a brush that catches a player is already known to move. Only a brush
// that comes from more than 96 units (v21; was 48) away within those four ticks (over 1500 units a second) still costs one tick.
// Not seen in game. If players still hang on a brush, debug_watch.js's dw_player says what the game has them standing on / in.
// v14: a flat side of the player's box against a flat face of a prop is now two contacts, the two ends of the
// strip where they touch, both belonging to the one 85 kg box. v13 used one contact in the middle of the strip. A player
// overlapping the prop's middle then turned it (the middle of the strip is off-centre), the next tick the turned face touched
// the box's corner on the other side of the prop's middle and was turned back, and so on: the prop shook instead of being
// pushed straight, and turned or not depending on the tick. With the two ends a strip that reaches both sides of the prop's
// middle pushes it straight (neither end can leave the box), and a strip all on one side turns it about the end nearest the
// middle, which is the same point the box's corner touches once the prop has started to turn.
// v13: pushing and turning a prop now go together as they did in CS:GO. Two things were wrong in v11 / v12:
// - The push was applied at the player's CENTRE. CS:GO's player box touches a prop with a face or a corner, up to 16 units to
//   the side of its centre: a push that turned the prop in CS:GO could go straight through its middle here (push, no turn), and a
//   player standing off to one side kept turning a prop that had already swung flush against them (turn, no push). The push is
//   now applied where the box touches (contactOffsets).
// - Every prop turned as if it were a 49-unit box (ROT_K2 = 400): a wide crate turned on the spot and took none of the push
//   along, a small prop hardly turned. The converter now writes the footprint into the name (push_<mass>_s<x>x<y>_<name>);
//   names without it keep ROT_K2. The tag also says where the middle of the model is when its origin is somewhere else
//   (o<x>x<y>): the prop turns about its middle.
// v12 adds CS:GO's 2000 u/s cap on physics objects (capSpeeds, end of file).
// push_mass.js (v11): make player pushes on physics props scale with prop mass, and let players' weight tip
// func_physbox balance plates.
//
// v11: pushes follow CS:GO's player physics box (Source 1 vphysics player controller + CBasePlayer, with
// cs_enable_player_physics_box 1). CSGO_PUSH = false gives v10's pushes. The weight pass is unchanged.
// - Running into a prop: the player's 85 kg box hits it at the player's speed. The impact is inelastic (the "player"
//   surfaceprop's elasticity is 0.001), so the prop gets the impulse of an 85 kg body stopping against it, any mass.
// - Pushing while touching: the box is steered half-way toward where the player wants to go each tick, and the
//   controller caps its speed into anything it touches at 50 u/s (SetPushSpeedLimit(50)), or 0 for anything over 350 kg
//   (SetPushMassLimit(350)). The box keeps pressing the prop at that speed; the prop's own floor friction decides how
//   fast it actually goes. Light props end up near 50 u/s (about 43 walking, 28 crouched), heavy ones slower.
// - Several players: each box pushes in turn. Off-centre pushes spin the prop about its yaw (a real angular velocity,
//   so it keeps turning after the push).
//
// v10: player weight on plates follows CS:GO's player physics box (read from Source 1's vphysics player controller;
// cs_enable_player_physics_box 1). Nothing else changed.
// - Standing still (no movement keys): the controller is off and the 85 kg player box rests on the plate as a normal
//   physics object -> 1 x weight (as v9).
// - Moving (movement keys held) on a plate within ~8 degrees of level: the controller leaves the box's vertical speed
//   alone (gravity still acts) and also adds one tick of gravity itself while touching ground -> 2 x weight.
// - Moving on a plate tilted further than that: the contact is no longer "floor" (normal z above -0.99) and the push
//   limit (350 kg) removes the box's speed into anything heavier -> about 0.
// - Landing: the box hits the plate at its fall speed -> one impulse of 85 x fall speed (not when moving on a tilted plate).
// CSGO_WEIGHT_RULES = false gives v9's 1 x weight for everyone on a plate.
//
// v9 fixes (nothing else changed)
// - Plates / physboxes / props that share a name are kept apart: a player on one same-named plate no longer tips another one,
//   and two same-named physboxes pushed at once both move (v8 merged them by name and moved only the first).
// - The angular-velocity unit guess is gone: when a plate stopped (hit its rest, the floor), the spin read back was ~1/57 of what
//   was written, v8 took that for a unit mismatch and scaled every later read by 57, spinning plates up to MAX_TILT_SPIN.
//   Reads and writes now use the same units (ANGVEL_DEGREES).
// - Standing on a plate is found with the player's footprint (as CS:GO's ground check), not a line from the centre, so a player
//   near a plate's edge counts; and a player riding a plate that tips fast still counts (v8 dropped anyone moving faster than
//   60 u/s vertically, so the weight cut out mid-tilt). Only a player jumping up (rising faster than 140) is off it.
// - A player no longer pushes the prop / physbox they are standing on (CS:GO's player ignores its ground entity when touching
//   physics objects: CBasePlayer::Touch). Standing on a tilted prop could push it along under them.
// - Keeps running after a tools-mode save (OnScriptReload).
//
// v8 changes
// - func_physbox / func_physbox_multiplayer can be pushed too. Their mass comes from the name, which
//   vmap_asset_slop_import.py now writes for physboxes as well (push_<mass>_<name>), or from PHYSBOX_MASS below.
// - Balance plates get a weight tag from the importer: push_<mass>_w<x>x<y>x<z>[a]_<name> (size in units;
//   "a" = only after RunScriptInput arm_<full name>, which the importer adds next to the plate's EnableMotion).
// - NEW weight pass: a player standing on an entry with weight: true in PHYSBOX_MASS presses it down
//   with REF_MASS of weight at their feet, so off-centre players tilt it (torque about its centre).
//   v7 only did horizontal pushes and deliberately ignored players standing on top.
// - The weight pass is UNTESTED in game. See WEIGHT_* below; DEBUG_WEIGHT prints what it applies.
//
// Runs inside the map via a point_script entity, so no server plugin is needed.
// The core push is the v3 push, which was confirmed working in-game. CONTACT_GRACE
// is now on (0.12 s). The other experimental switches (SMOOTH_PUSH, DETECT_BLOCKED,
// SLOW_PLAYER) are off and UNTESTED: turn them on one at a time.
// The damage settings are separate and do not change how props are pushed.
//
// How it works
// - Props stay normal physics props, so collisions with walls, players and other
//   props, and forces from other props, are still handled by the engine.
// - Each tick, for every player, a player-sized box is traced toward the prop
//   they are approaching. On contact the script remembers the player's approach
//   velocity, because the engine zeroes it while the prop blocks them. If the
//   player is pressed flush against the prop, the remembered prop keeps being pushed.
// - The push goes along the contact surface normal (straight into the face),
//   at a mass-based fraction of how fast the player was moving INTO the prop:
//   target = into * pushMass / (pushMass + propMass), with pushMass = 85 per player.
//   Sliding sideways along a prop adds no push. Props heavier than
//   PUSH_MASS_LIMIT are left to the engine.
// - Several players pushing the same prop in roughly the same direction add
//   their mass together.
// - By default the prop's speed is set straight to its target each tick. With
//   SMOOTH_PUSH on, it is ramped toward the target instead, so engine kicks and
//   script pushes fight less (less bouncing, more delay).
// - With DETECT_BLOCKED on, a prop that stops moving when pushed into a wall or
//   other static object is no longer fed speed for a moment, which avoids
//   bounce-back and jitter. Props blocked by other movable props are left to the engine.
// - A player is not hurt by a slow prop they are pushing themselves (e.g. squeezed
//   between it and a wall). All other prop damage is normal, unless
//   CANCEL_SLOW_DAMAGE is turned on.
//
// SETUP
// 1. Save in: <Steam>/steamapps/common/Counter-Strike Global Offensive/
//    content/csgo_addons/<your addon>/scripts/push_mass.js
// 2. In Hammer, add a point_script entity and pick this file in its cs_script field.
// 3. The mass comes from the prop's name: push_<mass>_<name> (written by vmap_asset_slop_import.py, with the footprint tag
//    s<x>x<y>[o<x>x<y>] after the mass; or by hand, e.g. "push_5_ball1"), or the older <name>__pm<mass>. Props without either
//    are left alone.
// 4. Without the o<x>x<y> part of the tag, rotation takes the prop's origin as its horizontal centre.

import { Instance, CSInputs, CSMoveType } from "cs_script/point_script";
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
// CS2 now refuses a second SetThink ("Callback \"Think\" already registered"): the think is set once (a script reload re-runs
// this file, so it is set again then)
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


// ---- Push strength ----
// Prop mass at which the prop moves at half the player's push speed.
// 85 = the player's physics mass in the Source engine (CBasePlayer::SetupVPhysicsShadow,
// solid.params.mass = 85). With target = into * REF/(REF + mass) this is the speed a
// perfectly inelastic collision between the player and the prop would give. The real
// push is solved inside vphysics (closed source), so treat it as the best engine-derived
// starting point and compare in-game. The previous value was 20.
const REF_MASS = 85;
// Props heavier than this cannot be pushed by a player (the engine sets the player
// controller's push mass limit to 350: m_pPhysicsController->SetPushMassLimit(350)).
// 0 = no limit (old behaviour: heavy props creep at MIN_PUSH_SPEED).
const PUSH_MASS_LIMIT = 350;
// Smallest speed (units/s) a pushed prop is given, so heavy props still creep.
const MIN_PUSH_SPEED = 10;
// Speed (units/s) into a prop needed to start a push.
const MIN_INTO_SPEED = 20;
// Props already moving faster than this are assumed hit by an explosion or
// bullet, and are left to the engine.
const MAX_EXTERNAL_SPEED = 400;

// ---- CS:GO push (v11) ----
// true = pushes follow CS:GO's player physics box (see the v11 notes at the top). false = v10's pushes (the
// REF_MASS / MIN_PUSH_SPEED / SMOOTH_PUSH / DETECT_BLOCKED / SLOW_PLAYER / ROT_GAIN settings only apply then).
const CSGO_PUSH = true;
// The player box's top speed into anything it touches while pushing (CBasePlayer: SetPushSpeedLimit(50)).
const PUSH_SPEED_LIMIT = 50;
// The player's wish speed: 250 runs (knife); CS:GO walks at 0.52 of it and crouches at 0.34.
const RUN_SPEED = 250;
const WALK_SPEED_MOD = 0.52;
const DUCK_SPEED_MOD = 0.34;
// Spin safety cap, radians per second (CS:GO has none; only guards against a bad ROT_K2 guess).
const MAX_PUSH_SPIN = 20;
// Friction between the player's box and a prop it presses on (0 = none, v23 and before). An estimate: Source's "player"
// surfaceprop has friction 0.5 as remembered from the SDK's surfaceproperties.txt (not read again), and vphysics multiplies the two
// surfaces' frictions (0.8 for wood gives 0.4).
const CONTACT_FRICTION = 0.4;

// ---- func_physbox masses (v8) ----
// CS2 doesn't expose a physbox's mass to scripts, so it is listed here by entity name.
//   mass   - kg, compared against REF_MASS (85 = one player)
//   size   - [x, y, z] extent in units in the entity's own axes (for rotational inertia). Optional.
//   weight - true: players standing on it press it down at their feet (balance plates)
//   push   - false: no horizontal player push (balance plates on a pin would be shoved off it)
//   arm    - "auto": weight works whenever the plate exists. "input": weight only works after the
//            point_script gets RunScriptInput arm_<name> (send it at the same time as the plate's
//            EnableMotion); it is disarmed again on round start. Use "input" if the plate tilts while
//            it is still motion-disabled.
// mg_hellz mg4 disks: 1024x1024x8 plates resting on an 8x8 pin, massScale 0.2 in CS:GO. vbsp gives a brush with a hollow
// surfaceprop (plain "metal" is 0.1 in sheet metal) surface area x thickness x density, not volume x density: ~9400 kg for a
// metal 1024x1024x8 box, times 0.2 = ~1900 kg (the converter works it out from the brush since its shell-mass fix).
// Not needed for maps converted by vmap_asset_slop_import.py (the names carry this); use it for hand-made
// maps or to override a converted plate. Example:
//   mg4_disk_t: { mass: 1885, size: [1024, 1024, 8], weight: true, push: false, arm: "auto" },
const PHYSBOX_MASS = {};
const PHYSBOX_CLASSES = ["func_physbox", "func_physbox_multiplayer"];

// ---- Player weight on balance plates (v8, UNTESTED) ----
const WEIGHT_ON = true;
// World gravity in units/s^2 (sv_gravity).
const GRAVITY = 800;
// Multiplier on the player's weight. 1 = one REF_MASS player at full gravity (CS:GO: the player box is 85 kg).
const WEIGHT_GAIN = 1;
// CS:GO's rules for how hard the player box presses (see the v10 notes at the top). false = 1 x weight always (v9).
const CSGO_WEIGHT_RULES = true;
// Weight multiplier while moving on a plate whose top is within FLAT_NORMAL_Z of level, and on a steeper one.
const WALK_WEIGHT = 2;
const WALK_WEIGHT_TILTED = 0;
// vphysics treats a contact as floor (skipped by the push limit) when its normal z is at least 0.99 (about 8.1 degrees).
const FLAT_NORMAL_Z = 0.99;
// One impulse of REF_MASS x fall speed when a player lands on a plate.
const LANDING_IMPULSE = true;
// Also push the plate straight down (on a pin or in water the engine turns this into tilt / sinking).
const WEIGHT_LINEAR = true;
// Tilt speed cap in radians per second (the engine still adds its own gravity tilt on top).
const MAX_TILT_SPIN = 1.5;
// Angular velocity units the engine uses for Teleport/GetAbsAngularVelocity. Source uses degrees per
// second; if plates spin ~57x too fast or barely at all, flip this.
const ANGVEL_DEGREES = true;
// How far below the feet (units) to look for the plate when the engine doesn't report it as the ground entity.
const GROUND_TRACE = 6;
// Fallback k^2 (units^2) for weight entries without a size: I = mass * k^2 on every axis.
const WEIGHT_K2_DEFAULT = 2700;
// Print the weight each plate gets, about twice a second.
const DEBUG_WEIGHT = false;

// ---- Smoothing (EXPERIMENTAL, off) ----
// Ramp the prop's speed toward its target instead of setting it directly.
// Can reduce bouncing but adds delay.
const SMOOTH_PUSH = false;
// How fast (units/s per second) a pushed prop's speed may rise or fall toward
// its target when SMOOTH_PUSH is on. Higher = snappier, lower = smoother.
const PUSH_ACCEL = 2000;
const PUSH_DECEL = 2000;

// ---- Contact detection ----
// How far ahead (units) to look when a player starts approaching a prop.
const CONTACT_DIST = 8;
// How far (units) to look to KEEP a push going.
const HOLD_DIST = 3;
// EXPERIMENTAL: seconds a push is remembered after contact is briefly lost
// (stops flicker). 0 = off. Try 0.05 to 0.12.
const CONTACT_GRACE = 0.12;

// ---- Blocked props (wall, other props) (EXPERIMENTAL, off) ----
// Stop injecting speed into a prop that isn't moving when pushed. Can misfire
// and delay pushes, so leave off unless wall bounce-back/damage is the problem.
const DETECT_BLOCKED = false;
// If a prop we pushed at least this fast ends up moving slower than
// BLOCK_RATIO of that, it is treated as blocked.
const BLOCK_MIN_SPEED = 15;
const BLOCK_RATIO = 0.3;
// Seconds to stop pushing a blocked prop before trying again.
const BLOCK_HOLD = 0.3;
// How far (units) ahead of the prop's origin to look for a wall. Set it to
// roughly the prop's half-length plus a few units. Only static things count:
// if what's in the way is another movable prop, the prop is NOT treated as
// blocked, and the engine handles the prop-vs-prop forces as normal.
const BLOCK_REACH = 60;
// Height above the prop's origin for that look-ahead (keeps it off the floor).
const BLOCK_TRACE_Z = 12;

// ---- Rotation ----
const ROTATE_PROPS = true;
// Higher = props resist turning more. About (width^2 + depth^2) / 12 for a box. Only for names without the converter's
// footprint tag (push_<mass>_s<x>x<y>_<name>).
const ROT_K2 = 400;
// Multiplier on the computed spin. 0 disables, 1 is physically proportional.
const ROT_GAIN = 0.5;
// Spin speed cap in radians per second.
const MAX_SPIN = 2.0;

// ---- Moving brushes (v15, see the top) ----
const MOVER_UNSTICK = true;
// How far (units) from the middle of the player's box a brush is looked for, along the six axes.
const MOVER_REACH = 96;
// The places tried, in units along the brush surface's own movement, nearest first. The first one free is used.
const MOVER_STEPS = [0.25, 0.5, 1, 2, 3, 4, 6, 8, 12, 16];
// A brush that moved less than this (units, at the player) since it was last looked at is standing still: not this pass's business.
const MOVER_MIN_MOVE = 0.01;
// A move down of 1 unit that gets no further than this (as a part of it) counts as stopped at once.
const MOVER_FLUSH = 0.02;
// ticks of a brush's travel a player in its way is kept ahead of it (2: the brush's collision is a tick behind the brush, and
// the player moves before the brush does)
const MOVER_LEAD = 2;
const MOVER_GAP = 0.1;
// (v21, moverCrush) a brush counts as just stopped this long (seconds) after its last movement; and how many of its last steps
// it is put back (2: one is the tick its collision lags, one so the player has a free tick before it is on them again)
const MOVER_STOPPED = 0.25;
const MOVER_BACK = 2;
const moverRode = new Map(); // slot -> { e: what the player last stood on, t: when }
const MOVER_RIDE_GRACE = 1; // seconds a player still counts as riding what they last stood on (a jump lasts about 0.7 s)
const MOVER_GROUND_EVERY = 4; // ticks between looks around a player who stands (a player in the air is looked around every tick)
// Print each player moved clear of a brush.
let DEBUG_MOVER = false; // console (sv_cheats 1): pm_mover 0|1

// A physics prop / physbox that runs into a player gives them part of its speed, as CS:GO's player physics box did (knockPass).
// CS2 only takes impact damage there (read in its server binary: the player's collision handler works out damage and nothing
// else, and the box update that carried the speed over in CS:GO is gone).
const KNOCK_PLAYERS = true;
// (u/s) props slower than this are not followed, and a knock smaller than this is not given (CS:GO: VPHYS_MAX_VEL 10)
const KNOCK_MIN_SPEED = 10;
const DEBUG_KNOCK = false;

// ---- Player ----
// Cut the part of the player's speed into the prop that exceeds the prop's
// speed, so player and prop move together instead of the player repeatedly
// bumping the prop. May cause rubber-banding (client prediction): try both.
const SLOW_PLAYER = false;

// ---- Damage ----
// Damage from a pushed prop moving slower than this (units/s) is cancelled.
const SAFE_PROP_SPEED = 150;
// false = props deal their normal damage at any speed (slow crushing included). true = cancel it below SAFE_PROP_SPEED.
const CANCEL_SLOW_DAMAGE = false;
// Pushing a prop into a wall makes the engine squeeze the pusher between the two. Cancel that, and only that:
// damage whose cause is a prop this same player was pushing through this script within the last
// SELF_PUSH_WINDOW seconds, while the prop is still slower than SAFE_PROP_SPEED. Everything else keeps its normal
// damage: another player squeezed by the prop, a prop that falls or is thrown, a prop pushed by someone else.
const NO_SELF_PUSH_DAMAGE = true;
const SELF_PUSH_WINDOW = 0.3;

// ---- Debug ----
// Print push events to the console for tuning (console, sv_cheats 1: pm_log 0|1).
let DEBUG = false;
// Print every player damage event (inflictor, types, amount) for tuning.
const DEBUG_DAMAGE = false;

// Player collision boxes (standing 72 tall, crouched 54), lifted slightly off
// the floor so the trace doesn't start touching the ground.
const HULL_STAND = { mins: { x: -16, y: -16, z: 4 }, maxs: { x: 16, y: 16, z: 72 } };
const HULL_DUCK = { mins: { x: -16, y: -16, z: 4 }, maxs: { x: 16, y: 16, z: 54 } };

// Per-player push memory: slot -> { vx, vy, px, py, t, prop }
//   vx,vy = remembered approach velocity, px,py = push direction (into the prop),
//   t = last time contact was confirmed, prop = the prop being pushed
const state = new Map();
// Per-prop push memory: prop entity -> { lastSet, lastTime, blockedUntil, pushers }
const propState = new Map();
let lastTime = 0;

// Template-spawned props share one name, so each is given a unique suffix.
// How often (seconds) to look for newly spawned props to rename.
const SCAN_INTERVAL = 0.5;
let nextScan = 0;
let uid = 0;
const UNIQUE_RE = /_u\d+$/;

// The mass is read from the prop's name, in either form:
//   push_<mass>[_<tag>]_<name>    e.g. "push_200_crate1", "push_208.44_s30x30_ball"
//   <name>__pm<mass>[_<tag>]      the same at the end of the name (12.5 is written 12p5), e.g. "crate1__pm120", "ball__pm208p44_s30x30"
// A trailing "&0001" / "_1" (template name fixup, CS:GO / CS2) or "_u3" (added below) is ignored.
// tagFirst: a name of the second form as one of the first (what the readers below take).
const TAIL_TAG_RE = /^(.*?)__pm(\d+(?:p\d+)?)(_s\d+x\d+(?:om?\d+xm?\d+)?|_w\d+x\d+x\d+a?)?((?:&\d+|_\d+)?(?:_u\d+)?)$/;
function tagFirst(name) {
    const m = TAIL_TAG_RE.exec(String(name || ""));
    return m ? `push_${m[2].replace("p", ".")}${m[3] || ""}_${m[1]}${m[4]}` : String(name || "");
}
function massFromName(name) {
    const m = /^push_(\d+(?:\.\d+)?)_/.exec(tagFirst(name));
    return m ? Number(m[1]) : undefined;
}

// The footprint tag of a name (push_<mass>_s<x>x<y>_<name>, units) -> k^2 for turning about the vertical, or undefined
function k2FromName(name) {
    const m = /^push_\d+(?:\.\d+)?_s(\d+)x(\d+)(?:om?\d+xm?\d+)?_/.exec(tagFirst(name));
    return m ? (Number(m[1]) * Number(m[1]) + Number(m[2]) * Number(m[2])) / 12 : undefined;
}
// The middle of the prop (what a push turns it about): its origin, moved by the name tag's o<x>x<y> (the model's own axes,
// m = minus; written when the model's origin is not in the middle of it), turned by the prop's yaw.
function middleOf(prop, name) {
    const po = prop.GetAbsOrigin();
    const m = /^push_\d+(?:\.\d+)?_s\d+x\d+o(m?)(\d+)x(m?)(\d+)_/.exec(tagFirst(name));
    if (!m) return po;
    const ox = (m[1] ? -1 : 1) * Number(m[2]), oy = (m[3] ? -1 : 1) * Number(m[4]);
    const y = (prop.GetAbsAngles().yaw * Math.PI) / 180;
    return { x: po.x + Math.cos(y) * ox - Math.sin(y) * oy, y: po.y + Math.sin(y) * ox + Math.cos(y) * oy, z: po.z };
}

// Where the player's box touches the prop, as an offset from the player's origin (horizontal). (px, py) = the push direction
// (into the prop), from the box trace's surface normal.
// - Normal not along x or y: the prop's face met one of the box's upright edges, the corner furthest along the push.
// - Normal along x or y: the prop met the box's flat side. Thin upright slices of that side are traced toward the prop; the
//   ones that reach it first are the contact: one slice for a corner of the prop, a strip of them for a face flush against
//   the side, and then the two ends of the strip are the contacts (a list of one or two offsets is returned).
const PROBE_OFFSETS = [-14, -10, -6, -2, 2, 6, 10, 14];
function contactOffsets(pawn, o, hull, prop, px, py, dist) {
    if (Math.abs(px) > 0.02 && Math.abs(py) > 0.02) return [{ x: 16 * Math.sign(px), y: 16 * Math.sign(py) }];
    const len = 16 + dist + 2;
    const hits = [];
    let best = Infinity;
    for (const s of PROBE_OFFSETS) {
        const start = { x: o.x - py * s, y: o.y + px * s, z: o.z };
        const tr = Instance.TraceBox({
            mins: { x: -2, y: -2, z: hull.mins.z },
            maxs: { x: 2, y: 2, z: hull.maxs.z },
            start,
            end: { x: start.x + px * len, y: start.y + py * len, z: start.z },
            ignoreEntity: pawn,
            ignorePlayers: true,
        });
        if (!tr.didHit || tr.startedInSolid || !tr.hitEntity || !sameEnt(tr.hitEntity, prop)) continue;
        const d = tr.fraction * len;
        hits.push([s, d]);
        if (d < best) best = d;
    }
    const near = hits.filter(([, d]) => d <= best + 0.75).map(([x]) => x);
    if (!near.length) return [{ x: 0, y: 0 }];
    const at = (s) => ({ x: px * 16 - py * s, y: py * 16 + px * s });
    if (near.length === 1) return [at(near[0])];
    // (each slice is 4 wide: the strip runs 2 past the outer slices' middles)
    return [at(Math.min(...near) - 2), at(Math.max(...near) + 2)];
}

// ducking or ducked (IsCrouching / IsCrouched are marked for removal: IsDucking / IsDucked where the game has them)
function isDucked(pawn) {
    if (typeof pawn.IsDucking === "function" && typeof pawn.IsDucked === "function") return pawn.IsDucking() || pawn.IsDucked();
    return pawn.IsCrouching() || pawn.IsCrouched();
}

function isProp(cls) {
    return cls === "prop_physics" || cls === "prop_physics_override";
}
function isPhysbox(cls) {
    return PHYSBOX_CLASSES.includes(cls);
}

// A point_template renames its copies: CS:GO adds "&0001", CS2 adds "_1" (seen in game: t_ball1 -> t_ball1_1). The name as it is comes
// first, so a name that really ends in _<number> is still found.
const nameForms = (n) => { const s = String(n || ""); return [s, s.replace(/&\d+$/, ""), s.replace(/_\d+$/, "")]; };
// The name a physbox is known by: itself, else without the template fixup, whichever the table or a weight tag knows.
function tableName(name) {
    const f = nameForms(name);
    return f.find((k) => PHYSBOX_MASS[k] || WEIGHT_TAG_RE.test(tagFirst(k))) || f[1];
}
// Table entry for a physbox (name with any template fixup removed), else what its name tag says, or undefined.
const WEIGHT_TAG_RE = /^push_(\d+(?:\.\d+)?)_w(\d+)x(\d+)x(\d+)(a?)_/;
function physboxInfo(name) {
    const n = tableName(name);
    if (PHYSBOX_MASS[n]) return PHYSBOX_MASS[n];
    const m = WEIGHT_TAG_RE.exec(tagFirst(n));
    if (!m) return undefined;
    return { mass: Number(m[1]), size: [Number(m[2]), Number(m[3]), Number(m[4])], weight: true, push: false, arm: m[5] ? "input" : "auto" };
}
// Mass of a pushable entity, or undefined if the script should leave it alone.
function massOf(ent, cls, name) {
    if (isProp(cls)) return massFromName(name);
    if (!isPhysbox(cls)) return undefined;
    const info = physboxInfo(name);
    if (info) return info.push === false ? undefined : info.mass;
    return massFromName(name);
}

// The same entity? The API has no entity index, and the same entity can come back as a different object, so entities sharing a
// name are told apart by position.
function sameEnt(a, b) {
    if (a === b) return true;
    if (!a || !b || !a.IsValid() || !b.IsValid() || a.GetClassName() !== b.GetClassName() || a.GetEntityName() !== b.GetEntityName()) return false;
    const p = a.GetAbsOrigin(), q = b.GetAbsOrigin();
    return Math.abs(p.x - q.x) + Math.abs(p.y - q.y) + Math.abs(p.z - q.z) < 0.01;
}
// The entity everything it is parented to hangs on (itself when it has no parent).
function rootOf(e) {
    let r = e;
    for (let i = 0; i < 8; i++) {
        const p = typeof r.GetParent === "function" ? r.GetParent() : undefined;
        if (!p || !p.IsValid()) break;
        r = p;
    }
    return r;
}
// The same entity, or two parts of one parented assembly (a boat's physbox, the player-only deck the converter parents to it,
// the button on it): a player standing on one part stands on all of it.
function sameBody(a, b) {
    if (!a || !b || !a.IsValid() || !b.IsValid()) return false;
    return sameEnt(a, b) || sameEnt(rootOf(a), rootOf(b));
}
// The key a map already uses for this entity (or the entity itself).
function entKey(map, ent) {
    if (map.has(ent)) return ent;
    for (const k of map.keys()) if (sameEnt(k, ent)) return k;
    return ent;
}

// What a player stands on, like CS:GO's ground check (the player's box resting on it, not jumping up): the engine's ground
// entity, or, if that is the world or nothing (CS2 may not report physics objects as ground), a box trace down from the feet.
const FEET = { mins: { x: -16, y: -16, z: 0 }, maxs: { x: 16, y: 16, z: 2 } };
function standingOn(pawn) {
    const g = pawn.GetGroundEntity();
    if (g && g.IsValid() && !g.IsWorld()) return g;
    if (pawn.GetAbsVelocity().z > 140) return undefined; // jumping up off it
    const o = pawn.GetAbsOrigin();
    const tr = Instance.TraceBox({
        mins: FEET.mins,
        maxs: FEET.maxs,
        start: { x: o.x, y: o.y, z: o.z + 2 },
        end: { x: o.x, y: o.y, z: o.z - GROUND_TRACE },
        ignoreEntity: pawn,
        ignorePlayers: true,
    });
    const e = tr.didHit && !tr.startedInSolid ? tr.hitEntity : undefined;
    return e && e.IsValid() && !e.IsWorld() ? e : undefined;
}
// once per player per tick: slot -> entity stood on (or undefined)
let stand = new Map();
function standOf(slot, pawn) {
    if (!stand.has(slot)) stand.set(slot, standingOn(pawn));
    return stand.get(slot);
}

// (v25) What a player rides: what they stand on, or stood on within the last MOVER_RIDE_GRACE seconds. A boat bobs and its
// rider is off it for a tick now and then: on those ticks the boat was no longer "his", so it knocked him like any prop that runs
// into a player (knockPass) and he pushed it like any prop he walks into: he was shoved along and off it (reported in game).
function ridden(slot, pawn) {
    const now = Instance.GetGameTime();
    const g = standOf(slot, pawn);
    if (g) {
        moverRode.set(slot, { e: g, t: now });
        return g;
    }
    const r = moverRode.get(slot);
    return r && now - r.t <= MOVER_RIDE_GRACE && r.e.IsValid() ? r.e : undefined;
}

// True only if the prop is being pushed into a wall / static object, not into
// another movable prop and not into open space.
function isWallAhead(prop, px, py, pawn) {
    const po = prop.GetAbsOrigin();
    const tr = Instance.TraceLine({
        start: { x: po.x, y: po.y, z: po.z + BLOCK_TRACE_Z },
        end: { x: po.x + px * BLOCK_REACH, y: po.y + py * BLOCK_REACH, z: po.z + BLOCK_TRACE_Z },
        ignoreEntity: [prop, pawn],
        ignorePlayers: true,
    });
    if (!tr.didHit) return false;
    const e = tr.hitEntity;
    if (!e || e.IsWorld()) return true;
    const c = e.GetClassName();
    return !(c === "prop_physics" || c === "prop_physics_override" || c === "prop_physics_multiplayer" || isPhysbox(c));
}

// Give props that share a name (template-spawned copies) a unique name, e.g. z10props__pm120
// becomes z10props__pm120_u0, z10props__pm120_u1, ... The first prop with a name keeps it, and
// props with a unique name are never renamed. The mass still parses. Already-renamed props are
// skipped, and state for props that no longer exist is dropped.
function renameNewProps() {
    const seen = new Set();
    for (const cls of ["prop_physics", "prop_physics_override"]) {
        for (const ent of csApi.FindEntitiesByClass(cls)) {
            let name = ent.GetEntityName();
            if (massFromName(name) === undefined) continue;
            // Only props that share a name are renamed; the first keeps it, so outputs
            // aimed at a unique prop's name (e.g. "crate1__pm120") still reach it.
            if (!UNIQUE_RE.test(name)) {
                if (seen.has(name)) {
                    name = `${name}_u${uid++}`;
                    ent.SetEntityName(name);
                } else {
                    seen.add(name);
                }
            }
        }
    }
    for (const key of [...propState.keys()]) {
        if (!key.IsValid()) propState.delete(key);
    }
}

// Plates with arm: "input" only take weight after RunScriptInput arm_<name>; disarm_<name> stops it.
// Names come from PHYSBOX_MASS and from the physboxes in the map (importer weight tags).
const armed = new Set();
const armInputs = new Set();
function registerArmInputs() {
    const names = Object.keys(PHYSBOX_MASS);
    for (const cls of PHYSBOX_CLASSES) for (const ent of csApi.FindEntitiesByClass(cls)) names.push(tableName(ent.GetEntityName()));
    for (const pname of names) {
        const info = physboxInfo(pname);
        if (!info || !info.weight || info.arm !== "input" || armInputs.has(pname)) continue;
        armInputs.add(pname);
        Instance.OnScriptInput(`arm_${pname}`, () => armed.add(pname));
        Instance.OnScriptInput(`disarm_${pname}`, () => armed.delete(pname));
    }
}
try {
    registerArmInputs(); // entities may not exist yet at load; OnActivate / OnRoundStart register them again
} catch (e) {}

Instance.OnRoundStart(() => {
    armed.clear();
    registerArmInputs();
    renameNewProps();
    setThinkOnce(tick);                               // (v26) and the think, should it ever have stopped
    Instance.SetNextThink(Instance.GetGameTime());
});

function start() {
    csApi.Msg("push_mass: script activated");
    registerArmInputs();
    renameNewProps();
    lastTime = Instance.GetGameTime();
    setThinkOnce(tick);
    Instance.SetNextThink(lastTime);
}
Instance.OnActivate(start);
if (typeof csApi.RegisterCheatCommand === "function") {
    csApi.RegisterCheatCommand("pm_log", (a) => {
        DEBUG = !!Number(String(a === undefined ? "" : a).trim());
        csApi.Msg(`push_mass: log ${DEBUG ? 1 : 0}`);
    });
    csApi.RegisterCheatCommand("pm_mover", (a) => {
        DEBUG_MOVER = !!Number(String(a === undefined ? "" : a).trim());
        csApi.Msg(`push_mass: mover log ${DEBUG_MOVER ? 1 : 0}`);
    });
}
// In tools mode, saving the .js reloads the script and clears every callback (the think too); OnActivate doesn't fire again.
if (typeof Instance.OnScriptReload === "function") Instance.OnScriptReload({ after: start });

csApi.OnBeforePlayerDamage((event) => {
    const inf = event.inflictor;
    const valid = inf && inf.IsValid();
    const name = valid ? inf.GetEntityName() : "";

    if (DEBUG_DAMAGE) {
        csApi.Msg(
            `damage ${event.damage} types ${event.damageTypes} inflictor ${
                valid ? inf.GetClassName() + "/" + name : "none"
            }`,
        );
    }

    if (!valid || massOf(inf, inf.GetClassName(), name) === undefined) return;

    if (NO_SELF_PUSH_DAMAGE) {
        const ps = propState.get(entKey(propState, inf));
        const ctrl = event.player ? event.player.GetPlayerController() : undefined;
        const pushedAt = ps && ctrl && ps.pushers ? ps.pushers.get(ctrl.GetPlayerSlot()) : undefined;
        if (pushedAt !== undefined && Instance.GetGameTime() - pushedAt < SELF_PUSH_WINDOW) {
            const pv = inf.GetAbsVelocity();
            if (Math.hypot(pv.x, pv.y, pv.z) < SAFE_PROP_SPEED) {
                if (DEBUG) csApi.Msg(`${name}: damage to its own pusher cancelled`);
                return { abort: true };
            }
        }
    }

    if (!CANCEL_SLOW_DAMAGE) return;

    const v = inf.GetAbsVelocity();
    const speed = Math.hypot(v.x, v.y, v.z);
    if (speed < SAFE_PROP_SPEED) {
        if (DEBUG) csApi.Msg(`${name}: damage cancelled (prop speed ${speed.toFixed(0)})`);
        return { abort: true };
    }
});

// ---- Weight pass (v8) ----
// Source QAngle -> the entity's local axes in world space (forward = local x, left = local y, up = local z).
function axes(a) {
    const d = Math.PI / 180;
    const sp = Math.sin(a.pitch * d), cp = Math.cos(a.pitch * d);
    const sy = Math.sin(a.yaw * d), cy = Math.cos(a.yaw * d);
    const sr = Math.sin(a.roll * d), cr = Math.cos(a.roll * d);
    const f = { x: cp * cy, y: cp * sy, z: -sp };
    const r = { x: -sr * sp * cy + cr * sy, y: -sr * sp * sy - cr * cy, z: -sr * cp };
    const u = { x: cr * sp * cy + sr * sy, y: cr * sp * sy - sr * cy, z: cr * cp };
    return [f, { x: -r.x, y: -r.y, z: -r.z }, u];
}
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
let nextWeightMsg = 0;

// CS:GO's controller only runs while the player's wish velocity isn't zero, i.e. while movement keys push them.
function keysHeld(pawn) {
    if (typeof pawn.IsInputPressed !== "function") return false;
    const f = (pawn.IsInputPressed(CSInputs.FORWARD) ? 1 : 0) - (pawn.IsInputPressed(CSInputs.BACK) ? 1 : 0);
    const s = (pawn.IsInputPressed(CSInputs.RIGHT) ? 1 : 0) - (pawn.IsInputPressed(CSInputs.LEFT) ? 1 : 0);
    return f !== 0 || s !== 0;
}
// How level the face a player stands on is: the largest |z| of the plate's own axes (1 = level, 0.99 = ~8.1 degrees).
function faceUpZ(ent) {
    const ax = axes(ent.GetAbsAngles());
    return Math.max(Math.abs(ax[0].z), Math.abs(ax[1].z), Math.abs(ax[2].z));
}
// slot -> { on, vz, o, t } from the previous tick, to spot landings
const airState = new Map();

// Every player standing on a weight plate gives it an impulse of (player weight * dt * k) straight down at
// their feet (k from CS:GO's rules, plus a landing impulse): the plate's velocity changes by J / mass and its spin by
// I^-1 (r x J), r measured from the plate's origin (its centre in a converted map). A centred player only presses down;
// an off-centre one tilts it.
function applyWeight(dt, now) {
    const plates = new Map(); // plate entity -> { ent, name, info, feet: [] } (same-named plates kept apart)
    for (let slot = 0; slot < 64; slot++) {
        const controller = Instance.GetPlayerController(slot);
        const pawn = controller ? controller.GetPlayerPawn() : undefined;
        if (!pawn || !pawn.IsValid() || !pawn.IsAlive()) continue;
        const ground = standOf(slot, pawn);
        const o = pawn.GetAbsOrigin();
        const prev = airState.get(slot);
        airState.set(slot, { on: !!ground, vz: pawn.GetAbsVelocity().z, o, t: now });
        if (!ground || !isPhysbox(ground.GetClassName())) continue;
        const name = tableName(ground.GetEntityName());
        const info = physboxInfo(name);
        if (!info || !info.weight) continue;
        if (info.arm === "input" && !armed.has(name)) continue;
        const key = entKey(plates, ground);
        let p = plates.get(key);
        if (!p) plates.set(key, (p = { ent: key, name, info, feet: [] }));
        let k = 1, land = 0;
        if (CSGO_WEIGHT_RULES) {
            const moving = keysHeld(pawn);
            const flat = faceUpZ(ground) >= FLAT_NORMAL_Z;
            k = !moving ? 1 : flat ? WALK_WEIGHT : WALK_WEIGHT_TILTED;
            // Landed this tick: in the air last tick, falling, and not a teleport or respawn.
            const fresh = prev && now - prev.t < 0.1 && Math.hypot(o.x - prev.o.x, o.y - prev.o.y, o.z - prev.o.z) < 64 + -prev.vz * dt * 2;
            if (LANDING_IMPULSE && fresh && !prev.on && prev.vz < 0 && !(moving && !flat)) land = -prev.vz;
        }
        p.feet.push({ o, k, land });
    }

    const debug = DEBUG_WEIGHT && now >= nextWeightMsg;
    if (debug) nextWeightMsg = now + 0.5;

    for (const { ent, name, info, feet } of plates.values()) {
        const m = info.mass;
        const c = ent.GetAbsOrigin();
        // Torque impulse (r x J) with J = (0, 0, -j): (-ry*j, rx*j, 0). j = this player's impulse, kg*u/s, pointing down.
        const tq = { x: 0, y: 0, z: 0 };
        let jSum = 0;
        for (const f of feet) {
            const j = REF_MASS * WEIGHT_GAIN * (GRAVITY * dt * f.k + f.land);
            tq.x += -(f.o.y - c.y) * j;
            tq.y += (f.o.x - c.x) * j;
            jSum += j;
        }
        if (jSum <= 0) continue; // only players moving on a tilted plate: CS:GO's box doesn't press it
        // Spin change = I^-1 * torque, with I diagonal in the plate's own axes.
        const ax = axes(ent.GetAbsAngles());
        let I;
        if (info.size) {
            const [sx, sy, sz] = info.size;
            I = [(m * (sy * sy + sz * sz)) / 12, (m * (sx * sx + sz * sz)) / 12, (m * (sx * sx + sy * sy)) / 12];
        } else {
            I = [m * WEIGHT_K2_DEFAULT, m * WEIGHT_K2_DEFAULT, m * WEIGHT_K2_DEFAULT];
        }
        const dw = { x: 0, y: 0, z: 0 }; // rad/s, world axes
        for (let k = 0; k < 3; k++) {
            const wl = dot(tq, ax[k]) / I[k];
            dw.x += ax[k].x * wl;
            dw.y += ax[k].y * wl;
            dw.z += ax[k].z * wl;
        }
        // Read and written in the same units (ANGVEL_DEGREES). DEBUG_WEIGHT prints both, to check them in game.
        const unit = ANGVEL_DEGREES ? 180 / Math.PI : 1;
        const w0 = ent.GetAbsAngularVelocity();
        let w = { x: w0.x / unit + dw.x, y: w0.y / unit + dw.y, z: w0.z / unit + dw.z };
        // Cap the tilt (spin about horizontal axes) without touching any yaw spin.
        const tilt = Math.hypot(w.x, w.y);
        if (tilt > MAX_TILT_SPIN) {
            w.x *= MAX_TILT_SPIN / tilt;
            w.y *= MAX_TILT_SPIN / tilt;
        }
        const angularVelocity = { x: w.x * unit, y: w.y * unit, z: w.z * unit };
        if (WEIGHT_LINEAR) {
            const v = ent.GetAbsVelocity();
            const velocity = { x: v.x, y: v.y, z: v.z - jSum / m };
            ent.Teleport({ velocity, angularVelocity });
        } else {
            ent.Teleport({ angularVelocity });
        }
        if (debug) {
            csApi.Msg(
                `weight ${name}: players ${feet.length} (x${feet.map((f) => f.k).join(" x")}${feet.some((f) => f.land) ? ", landing " + feet.filter((f) => f.land).map((f) => f.land.toFixed(0)).join(" ") + " u/s" : ""}), spin read ${w0.x.toFixed(2)} ${w0.y.toFixed(2)} ${w0.z.toFixed(2)}, ` +
                    `added ${(dw.x * unit).toFixed(3)} ${(dw.y * unit).toFixed(3)} ${(dw.z * unit).toFixed(3)} (${ANGVEL_DEGREES ? "deg" : "rad"}/s)`,
            );
        }
    }
}

// CS:GO's wish direction from the movement keys and view yaw (undefined when no key moves the player)
// ---- Moving brushes ----
// entity -> { o, a, t (where it is, and when that was read), po, pa, pt (the reading before), keep }: the brushes players were
// found inside or next to. Each is read every tick for a second after the last time (keep), so its movement is known at once
// when a player is caught by it again; only the very first time costs a tick.
const moverSeen = new Map();
function moverRead(r, e, now) {
    if (r.t === now) return;
    r.po = r.o;
    r.pa = r.a;
    r.pt = r.t;
    r.o = e.GetAbsOrigin();
    r.a = e.GetAbsAngles();
    r.t = now;
}
// the entities within MOVER_REACH of the middle of a player's box, along the six axes
function moverAround(pawn, c, found) {
    for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const tr = Instance.TraceLine({
            start: c,
            end: { x: c.x + x * MOVER_REACH, y: c.y + y * MOVER_REACH, z: c.z + z * MOVER_REACH },
            ignoreEntity: pawn,
            ignorePlayers: true,
        });
        const e = tr.hitEntity;
        if ((tr.didHit || tr.startedInSolid) && e && e.IsValid() && !found.some((f) => sameEnt(f, e))) found.push(e);
    }
    return found;
}
// read an entity's place now and keep reading it for a second -> its record
function moverLook(e, now) {
    const key = entKey(moverSeen, e);
    let cur = moverSeen.get(key);
    if (!cur) moverSeen.set(key, (cur = { o: e.GetAbsOrigin(), a: e.GetAbsAngles(), t: now, po: undefined, pa: undefined, pt: 0, keep: 0 }));
    else moverRead(cur, key, now);
    cur.keep = now + 1;
    return cur;
}
let moverTick = 0;
let moverMoving = false; // something seen near a player in the last second moved this tick
function moverPass(now) {
    moverTick++;
    moverMoving = false;
    for (const [k, r] of moverSeen) {
        if (!k.IsValid() || now > r.keep) moverSeen.delete(k);
        else {
            moverRead(r, k, now);
            r.moved = !!r.po && (r.o.x !== r.po.x || r.o.y !== r.po.y || r.o.z !== r.po.z || r.a.pitch !== r.pa.pitch || r.a.yaw !== r.pa.yaw || r.a.roll !== r.pa.roll);
            if (r.moved) {
                moverMoving = true;
                // (v21) its last movement, kept for a brush the game stops on a player (lo, la -> ln, lna at time lt)
                r.lo = r.po;
                r.la = r.pa;
                r.ln = r.o;
                r.lna = r.a;
                r.lt = now;
            }
        }
    }
    for (let slot = 0; slot < 64; slot++) {
        const controller = Instance.GetPlayerController(slot);
        const pawn = controller ? controller.GetPlayerPawn() : undefined;
        if (!pawn || !pawn.IsValid() || !pawn.IsAlive()) continue;
        if (typeof pawn.IsNoclipping === "function" && pawn.IsNoclipping()) continue;
        const o = pawn.GetAbsOrigin();
        let here;
        try {
            here = Instance.TracePlayer({ start: o, player: pawn });
        } catch (e) {
            return; // no player trace in this game version: nothing this pass can do
        }
        // Caught = the box is inside something, or a move straight down is stopped at once by something that is no floor while the
        // player is in the air (CS2's player move, read in its server binary, does not move and drops all speed when every one of its
        // four tries is stopped at once: that is the hang, whether the game left the box a hair inside the brush or exactly on it)
        const half = (isDucked(pawn) ? HULL_DUCK : HULL_STAND).maxs.z / 2;
        const c = { x: o.x, y: o.y, z: o.z + half };
        const g = pawn.GetGroundEntity();
        const ground = g && g.IsValid() ? g : undefined;
        // (v23) what the player rides: what they stand on, or stood on within the last MOVER_RIDE_GRACE seconds. A rider who is
        // off the deck for a moment (the boat bobs, they jump) was no longer the boat's rider, so its own deck and parts moving
        // under them counted as brushes coming at them and they were put "ahead" of the boat every such tick: they slid off it.
        // Only for a brush that is coming at them (the lead pass below). A player found INSIDE a brush is freed from it as before:
        // with the grace there too (first v23) a boat that rose under its rider left them inside its deck, sinking through it and
        // unable to steer (reported in game the same day).
        if (ground) moverRode.set(slot, { e: ground, t: now });
        const rode = moverRode.get(slot);
        const ride = ground || (rode && now - rode.t <= MOVER_RIDE_GRACE && rode.e.IsValid() ? rode.e : undefined);
        let hint;
        if (!here.startedInSolid) {
            moverVel[slot] = { v: pawn.GetAbsVelocity(), t: now };
            const down = Instance.TracePlayer({ start: o, end: { x: o.x, y: o.y, z: o.z - 1 }, player: pawn });
            const hang = down.didHit && down.fraction <= MOVER_FLUSH && down.normal.z < 0.7 && down.hitEntity && down.hitEntity.IsValid() &&
                (!ground || sameEnt(ground, down.hitEntity)); // (standing on something else is not hanging)
            if (!hang) {
                // a player in the air: what is next to them is read now, so that a brush that catches them is already known to move
                // (without this the first tick of every catch was lost: a brush is only known to move once it has been read twice)
                // A player on the ground gets the same look every MOVER_GROUND_EVERY ticks (slots take turns): what is read stays
                // read for a second, so a brush that reaches a standing player is known to move as well
                if (!ground || moverMoving || (moverTick + slot) % MOVER_GROUND_EVERY === 0) {
                    // (v20) a brush about to reach the player: CS2 moves the brush's collision one tick after the brush pushes, and
                    // runs the player's move before both, so a player the brush is closing on starts every move inside it and
                    // hangs, although no trace made here ever finds them inside. The player's box is swept back against the
                    // brush's movement: what it meets within MOVER_LEAD ticks of travel is put that far ahead of the brush.
                    let lead;
                    // (looked at: what the six lines meet, and every brush seen in the last second that moved this tick: one whose
                    // corner alone is coming at the player is on none of the lines)
                    const cand = moverAround(pawn, c, []);
                    for (const [k, r] of moverSeen) if (r.moved && !cand.some((f) => sameEnt(f, k))) cand.push(k);
                    for (const e of cand) {
                        const m = moverShift(e, moverLook(e, now), c, ride, undefined, now);
                        if (!m) continue;
                        const back = m.len * MOVER_LEAD;
                        const tr = Instance.TracePlayer({ start: o, end: { x: o.x - m.dir.x * back, y: o.y - m.dir.y * back, z: o.z - m.dir.z * back }, player: pawn });
                        if (!tr.didHit || tr.startedInSolid || !tr.hitEntity || !sameEnt(tr.hitEntity, e)) continue;
                        const need = (1 - tr.fraction) * back + MOVER_GAP;
                        if (!lead || need > lead.need) lead = { m, need };
                    }
                    if (lead) moverPut(pawn, slot, o, c, half, lead.m, [lead.need], "in the way of");
                }
                continue;
            }
            hint = down.hitEntity;
        }
        // what is around the player: the entity the traces name, and whatever a line from the middle of the box meets
        const found = [];
        if (here.hitEntity && here.hitEntity.IsValid()) found.push(here.hitEntity);
        if (hint && !found.some((f) => sameEnt(f, hint))) found.push(hint);
        moverAround(pawn, c, found);
        // the one whose surface moved most at the player since it was last looked at is the one that caught them
        let best, bestLen = MOVER_MIN_MOVE;
        for (const e of found) {
            const m = moverShift(e, moverLook(e, now), c, ground, hint, now); // (not "ride": a deck that rose into its rider must free them)
            if (m && m.len > bestLen) {
                bestLen = m.len;
                best = m;
            }
        }
        // (v22: every way is tried in turn. v21 gave up when any brush near the player moved this tick, also a neighbour of the
        // one that had stopped inside them)
        let freed = false;
        if (best) {
            // a brush that lies ahead of the player the way it moves is moving away from them, not into them
            const ahead = Instance.TraceLine({
                start: c,
                end: { x: c.x + best.dir.x * MOVER_REACH, y: c.y + best.dir.y * MOVER_REACH, z: c.z + best.dir.z * MOVER_REACH },
                ignoreEntity: pawn,
                ignorePlayers: true,
            });
            if (ahead.didHit && !ahead.startedInSolid && ahead.hitEntity && sameEnt(ahead.hitEntity, best.e)) {
                // (v22) inside it all the same: the game carries such a player along with the brush (a door going back up with
                // the player it came down on). Put out of it the way it came from.
                if (here.startedInSolid) freed = moverPut(pawn, slot, o, c, half, moverBack(best), MOVER_STEPS, "carried by");
            } else {
                // (v20) put clear by what the brush moves in the coming ticks as well: see MOVER_LEAD
                const lead = bestLen * MOVER_LEAD;
                freed = moverPut(pawn, slot, o, c, half, best, MOVER_STEPS.map((s) => s + lead), "inside");
            }
        }
        if (!freed && here.startedInSolid) for (const e of found) if ((freed = moverCrush(pawn, slot, o, c, half, e, now, ride))) break;
        if (freed && here.startedInSolid) moverSpeed(pawn, slot, now);
    }
}
// m with its direction turned round
function moverBack(m) {
    return { e: m.e, dir: { x: -m.dir.x, y: -m.dir.y, z: -m.dir.z }, len: m.len };
}
// slot -> { v, t }: the speed a player had when last seen free. The game takes all of a player's speed on a tick they start
// inside a brush; CS:GO left it alone (see the top), so it is given back when this pass frees them.
const moverVel = [];
function moverSpeed(pawn, slot, now) {
    const sv = moverVel[slot];
    if (sv && now - sv.t < 0.05) pawn.Teleport({ velocity: sv.v });
}
// (v21) A player inside a brush that the game has just stopped on them (it moved within the last MOVER_STOPPED seconds, not
// this tick): a door that came down on a player standing under it. In CS:GO the door stopped against the player (its Blocked:
// hurt, turn back or keep pressing) and the player was never inside it. In CS2 the door's collision is a tick behind the door,
// so the game finds the player in its way a tick late, stops the door there (same Blocked) and leaves it that far inside the
// player, who cannot move; a door that then turns back carries them along ("Interpenetrating entities!" in the console is that).
// The player is put ahead of the brush if there is room; if not (the floor), the brush itself is put back MOVER_BACK of its last
// steps, which leaves it against the player as in CS:GO. Only a brush that is not parented (its place is its own to change).
function moverCrush(pawn, slot, o, c, half, e, now, ride) {
    if (!e || !e.IsValid()) return false;
    const cur = moverLook(e, now);
    if (cur.moved || !cur.lo || now - cur.lt > MOVER_STOPPED) return false;
    if (typeof e.GetMoveType === "function" && e.GetMoveType() === CSMoveType.VPHYSICS) return false;
    const [f0, l0, u0] = axes(cur.la), [f1, l1, u1] = axes(cur.lna);
    const rel = { x: c.x - cur.lo.x, y: c.y - cur.lo.y, z: c.z - cur.lo.z };
    const lx = dot(rel, f0), ly = dot(rel, l0), lz = dot(rel, u0);
    const d = {
        x: cur.ln.x + f1.x * lx + l1.x * ly + u1.x * lz - c.x,
        y: cur.ln.y + f1.y * lx + l1.y * ly + u1.y * lz - c.y,
        z: cur.ln.z + f1.z * lx + l1.z * ly + u1.z * lz - c.z,
    };
    const len = Math.hypot(d.x, d.y, d.z);
    if (len <= MOVER_MIN_MOVE) return false;
    const m = { e, dir: { x: d.x / len, y: d.y / len, z: d.z / len }, len };
    // (the brush ahead of the player the way it last moved: it was moving away from them, left alone as above)
    const ahead = Instance.TraceLine({
        start: c,
        end: { x: c.x + m.dir.x * MOVER_REACH, y: c.y + m.dir.y * MOVER_REACH, z: c.z + m.dir.z * MOVER_REACH },
        ignoreEntity: pawn,
        ignorePlayers: true,
    });
    // (the brush ahead of the player the way it last moved: it was moving away from them. Put out of it the way it came from)
    if (ahead.didHit && !ahead.startedInSolid && ahead.hitEntity && sameEnt(ahead.hitEntity, e)) {
        return moverPut(pawn, slot, o, c, half, moverBack(m), MOVER_STEPS, "inside the stopped");
    }
    if (moverPut(pawn, slot, o, c, half, m, MOVER_STEPS, "inside the stopped")) return true;
    if (typeof e.GetParent === "function") {
        const par = e.GetParent();
        if (par && par.IsValid()) return false;
    }
    // (v23) nor ever a part of what the player rides, or a boat's player-only deck (<physbox>__deck, always parented): a part
    // moved on its own no longer sits where its boat is. This does not rest on GetParent alone.
    if ((ride && sameBody(ride, e)) || String(e.GetEntityName() || "").endsWith("__deck")) return false;
    const turn = (a, b) => ((((a - b) % 360) + 540) % 360) - 180; // a - b, in -180..180
    const pos = { x: cur.o.x - (cur.ln.x - cur.lo.x) * MOVER_BACK, y: cur.o.y - (cur.ln.y - cur.lo.y) * MOVER_BACK, z: cur.o.z - (cur.ln.z - cur.lo.z) * MOVER_BACK };
    const ang = {
        pitch: cur.a.pitch - turn(cur.lna.pitch, cur.la.pitch) * MOVER_BACK,
        yaw: cur.a.yaw - turn(cur.lna.yaw, cur.la.yaw) * MOVER_BACK,
        roll: cur.a.roll - turn(cur.lna.roll, cur.la.roll) * MOVER_BACK,
    };
    e.Teleport({ position: pos, angles: ang });
    // (where it is now is what was read: this pass's own move of it is not the brush moving)
    cur.o = e.GetAbsOrigin();
    cur.a = e.GetAbsAngles();
    if (DEBUG_MOVER) {
        const free = !Instance.TracePlayer({ start: o, player: pawn }).startedInSolid;
        csApi.Msg(`player ${slot} inside the stopped ${e.GetClassName()} ${e.GetEntityName() || "(unnamed)"} with no room ahead of it: brush put back ${(len * MOVER_BACK).toFixed(2)}, player ${free ? "free" : "STILL INSIDE"}`);
    }
    return true;
}
// how far e's surface moved at point c since it was last looked at (its own turn and move, so a brush parented to a turning
// one counts as it moves) -> { e, dir, len, speed }, or undefined when that is not known yet or e is not this pass's
function moverShift(e, cur, c, ground, hint, now) {
    if (!cur.po || cur.t - cur.pt > 0.1 || cur.t <= cur.pt) return undefined; // first look at it: one tick later its movement is known
    // physics props and physboxes are not this pass's: the game collides them with players itself, and the push code above
    // has a player's box flush against (even a hair inside) the prop they push
    if (typeof e.GetMoveType === "function" && e.GetMoveType() === CSMoveType.VPHYSICS) return undefined;
    // nor is anything that is part of what the player stands on (v19: the rider of a boat was taken for caught by the boat's
    // own deck and button as it moved under them, and put "clear" of it). Left in: hanging flush on a steep face of it.
    if (ground && e !== hint && !(hint && sameEnt(e, hint)) && sameBody(ground, e)) return undefined;
    const [f0, l0, u0] = axes(cur.pa), [f1, l1, u1] = axes(cur.a);
    const rel = { x: c.x - cur.po.x, y: c.y - cur.po.y, z: c.z - cur.po.z };
    const lx = dot(rel, f0), ly = dot(rel, l0), lz = dot(rel, u0);
    const d = {
        x: cur.o.x + f1.x * lx + l1.x * ly + u1.x * lz - c.x,
        y: cur.o.y + f1.y * lx + l1.y * ly + u1.y * lz - c.y,
        z: cur.o.z + f1.z * lx + l1.z * ly + u1.z * lz - c.z,
    };
    const len = Math.hypot(d.x, d.y, d.z);
    if (len <= MOVER_MIN_MOVE) return undefined;
    return { e, dir: { x: d.x / len, y: d.y / len, z: d.z / len }, len, speed: len / (now - cur.pt) };
}
// move the player the first of the steps along m.dir that leaves them free -> true when moved
function moverPut(pawn, slot, o, c, half, m, steps, why) {
    for (const step of steps) {
        const pos = { x: o.x + m.dir.x * step, y: o.y + m.dir.y * step, z: o.z + m.dir.z * step };
        if (Instance.TracePlayer({ start: pos, player: pawn }).startedInSolid) continue;
        // (clear of the brush, not just out of it: resting exactly on it a move down would be stopped at once again)
        const on = Instance.TracePlayer({ start: pos, end: { x: pos.x, y: pos.y, z: pos.z - 1 }, player: pawn });
        if (on.didHit && on.fraction <= MOVER_FLUSH && on.normal.z < 0.7 && on.hitEntity && sameEnt(on.hitEntity, m.e)) continue;
        // not through a wall: nothing but the brush itself between the old middle and the new one
        const wall = Instance.TraceLine({ start: c, end: { x: pos.x, y: pos.y, z: pos.z + half }, ignoreEntity: m.e, ignorePlayers: true });
        if (wall.didHit) return false;
        if (typeof pawn.Move === "function") pawn.Move({ position: pos });
        else pawn.Teleport({ position: pos });
        if (DEBUG_MOVER) {
            csApi.Msg(`player ${slot} ${why} ${m.e.GetClassName()} ${m.e.GetEntityName() || "(unnamed)"} (it moved ${m.len.toFixed(2)} at them): put ${step.toFixed(2)} clear`);
        }
        return true;
    }
    return false;
}

// Props that were moving at the end of the last tick, with the speed they had then (capSpeeds fills it: after this script's own
// pushes, so it is the speed they went into the game's physics step with).
let knockMoving = [];
// CS:GO (Source SDK player.cpp, CBasePlayer::VPhysicsShadowUpdate, with cs_enable_player_physics_box 1): a prop that hits the
// player's 85 kg box moves the box, the box then "touched a physics object", and when its speed differs from the player's by
// 10 u/s or more the player gets the box's speed added, less its part along the way the player already moves (never more than
// the player's own speed). Here the box's new speed is taken from an inelastic hit (the "player" surface's elasticity is 0.001):
// along the line of contact both end up at the same speed, so the box gains prop mass / (prop mass + 85) of the speed the prop
// closed in with. That share is an estimate of what CS:GO's physics solver gave; the rule for what the player gets of it is the
// SDK's. CS2 itself stops the prop against the player, which is how a hit is told from a prop that only passes close by.
function knockPass(dt) {
    if (!knockMoving.length) return;
    let pawns;
    for (const k of knockMoving) {
        const prop = k.ent;
        if (!prop.IsValid()) continue;
        const cls = prop.GetClassName(), name = prop.GetEntityName();
        const mass = massOf(prop, cls, name);
        if (mass === undefined) continue;
        const vp = k.v, sp = Math.hypot(vp.x, vp.y, vp.z);
        const d = { x: vp.x / sp, y: vp.y / sp, z: vp.z / sp };
        const vn = prop.GetAbsVelocity();
        const mid = prop.GetAbsOrigin();
        if (!pawns) {
            pawns = [];
            for (let slot = 0; slot < 64; slot++) {
                const controller = Instance.GetPlayerController(slot);
                const pawn = controller ? controller.GetPlayerPawn() : undefined;
                if (!pawn || !pawn.IsValid() || !pawn.IsAlive()) continue;
                if (typeof pawn.IsNoclipping === "function" && pawn.IsNoclipping()) continue;
                pawns.push({ slot, pawn });
            }
        }
        for (const { slot, pawn } of pawns) {
            const o = pawn.GetAbsOrigin();
            const hull = isDucked(pawn) ? HULL_DUCK : HULL_STAND;
            // the prop was heading the player's way
            if ((o.x - mid.x) * d.x + (o.y - mid.y) * d.y + (o.z + hull.maxs.z / 2 - mid.z) * d.z <= 0) continue;
            // the player's box against the prop: moved a little the way the prop came from, it meets the prop at once
            const reach = 2 + sp * dt * 0.5; // (CS2 may have bounced the prop back off the player by now)
            const tr = Instance.TraceBox({
                mins: hull.mins,
                maxs: hull.maxs,
                start: o,
                end: { x: o.x - d.x * reach, y: o.y - d.y * reach, z: o.z - d.z * reach },
                ignoreEntity: pawn,
                ignorePlayers: true,
            });
            if (!(tr.didHit || tr.startedInSolid) || !tr.hitEntity || !sameEnt(tr.hitEntity, prop)) continue;
            let n = tr.normal;
            if (tr.startedInSolid || !n || n.x * d.x + n.y * d.y + n.z * d.z <= 0.1) n = d; // (no usable face: the way the prop moved)
            const pv = pawn.GetAbsVelocity();
            // how fast the prop closed in on the player along the contact, and whether the game stopped it there this tick
            const u = (vp.x - pv.x) * n.x + (vp.y - pv.y) * n.y + (vp.z - pv.z) * n.z;
            if (u <= 0) continue;
            const lost = (vp.x - vn.x) * n.x + (vp.y - vn.y) * n.y + (vp.z - vn.z) * n.z;
            if (lost < u * 0.5) continue;
            const gain = (u * mass) / (mass + REF_MASS);
            if (gain < KNOCK_MIN_SPEED) continue;
            // CS:GO's player doesn't take this from what it stands on (that is the ground's own rule there)
            if (sameBody(ridden(slot, pawn), prop)) continue;
            // the box's speed after the hit, less its part along the player's own movement (SDK: dot clamped to the player's speed)
            const nv = { x: pv.x + n.x * gain, y: pv.y + n.y * gain, z: pv.z + n.z * gain };
            const len = Math.hypot(pv.x, pv.y, pv.z);
            if (len > 0) {
                const dir = { x: pv.x / len, y: pv.y / len, z: pv.z / len };
                const along = Math.max(-len, Math.min(len, nv.x * dir.x + nv.y * dir.y + nv.z * dir.z));
                nv.x -= dir.x * along;
                nv.y -= dir.y * along;
                nv.z -= dir.z * along;
            }
            pawn.Teleport({ velocity: { x: pv.x + nv.x, y: pv.y + nv.y, z: pv.z + nv.z } });
            if (DEBUG_KNOCK) csApi.Msg(`push_mass: ${name || cls} (mass ${mass}) hit player ${slot} at ${u.toFixed(0)} u/s -> knock ${Math.hypot(nv.x, nv.y, nv.z).toFixed(0)} u/s`);
        }
    }
}

function wishDir(pawn) {
    if (typeof pawn.IsInputPressed !== "function") return undefined;
    const f = (pawn.IsInputPressed(CSInputs.FORWARD) ? 1 : 0) - (pawn.IsInputPressed(CSInputs.BACK) ? 1 : 0);
    const s = (pawn.IsInputPressed(CSInputs.RIGHT) ? 1 : 0) - (pawn.IsInputPressed(CSInputs.LEFT) ? 1 : 0);
    if (!f && !s) return undefined;
    const y = (pawn.GetEyeAngles().yaw * Math.PI) / 180;
    const x = Math.cos(y) * f + Math.sin(y) * s, yy = Math.sin(y) * f - Math.cos(y) * s, l = Math.hypot(x, yy);
    return { x: x / l, y: yy / l };
}

// One prop, every player's box pushing it this tick (CS:GO model, see the v11 notes). Each box is an 85 kg body with
// no spin of its own moving at u into the prop, and each contact is inelastic: it pushes (never pulls) until the box and
// the contact point move together. One box: J = (u - v_contact) / (1/85 + 1/m + lever^2 / I), applied at the player's
// side offset (lever) so it also spins the prop about its yaw. Several contacts (two ends of a flat touch, several boxes)
// are solved together (passes over the contacts, as a physics solver does), so players pushing from opposite sides squeeze
// the prop instead of the last one winning; the two contacts of one box share that box's 85 kg. u = the player's speed for a new touch (any mass), or for a held push min(50, (wish speed into the prop -
// contact speed) / 2), and 0 for props over PUSH_MASS_LIMIT.
function pushCsgo(g, now) {
    const { prop, name, mass } = g;
    const pr = prop.GetAbsVelocity();
    if (Math.hypot(pr.x, pr.y) > MAX_EXTERNAL_SPEED) return;
    const po = middleOf(prop, name);
    const info = isPhysbox(prop.GetClassName()) ? physboxInfo(name) : undefined;
    const k2 = info && info.size ? (info.size[0] * info.size[0] + info.size[1] * info.size[1]) / 12 : k2FromName(name) || ROT_K2;
    const I = mass * k2;
    const unit = ANGVEL_DEGREES ? 180 / Math.PI : 1;
    const w0 = prop.GetAbsAngularVelocity();
    let vx = pr.x, vy = pr.y, wz = w0.z / unit;
    const contacts = [];
    for (const e of g.list) {
        const levers = e.cs.map((c) => (ROTATE_PROPS ? (e.o.x + c.x - po.x) * e.py - (e.o.y + c.y - po.y) * e.px : 0));
        // the box's speed into the prop before it pushes: one speed for the box, from the prop's speed at the middle of the touch
        const vc = vx * e.px + vy * e.py + (wz * levers.reduce((a, b) => a + b, 0)) / levers.length;
        const u = e.impact ? e.approach : PUSH_MASS_LIMIT > 0 && mass > PUSH_MASS_LIMIT ? 0 : Math.min(PUSH_SPEED_LIMIT, 0.5 * (e.wishN - vc));
        e.J = 0; // everything this box has pushed with so far
        e.cs.forEach((c, i) => contacts.push({ e, lever: levers[i], u, J: 0, k: 1 / (1 / REF_MASS + 1 / mass + (ROTATE_PROPS ? (levers[i] * levers[i]) / I : 0)),
            // how far the touch is from the prop's middle along the push (the arm a sideways drag at the touch turns the prop with)
            arm: ROTATE_PROPS ? (e.o.x + c.x - po.x) * e.px + (e.o.y + c.y - po.y) * e.py : 0 }));
    }
    for (let pass = 0; pass < (contacts.length > 1 ? 50 : 1); pass++) {
        for (const c of contacts) {
            const vc = vx * c.e.px + vy * c.e.py + wz * c.lever;
            const J = Math.max(0, c.J + (c.u - c.e.J / REF_MASS - vc) * c.k); // box speed after its own impulses: u - J/85
            const dj = J - c.J;
            c.J = J;
            c.e.J += dj;
            vx += (dj / mass) * c.e.px;
            vy += (dj / mass) * c.e.py;
            wz += (dj * c.lever) / I;
        }
    }
    // (v24) friction where the box presses on the prop: a player who moves along the face he pushes drags the prop that way and
    // turns it, as a physics box does (CS:GO's player box had the "player" surfaceprop). Up to CONTACT_FRICTION x the push at each
    // touch, toward the box's own sideways speed there. Without it a push square on a face only ever slid the prop straight and
    // a touch off to one side only turned it (the report: pushing and turning rarely happen together).
    if (CONTACT_FRICTION > 0) {
        for (const c of contacts) {
            if (c.J <= 1e-6) continue;
            const tx = -c.e.py, ty = c.e.px;
            const slip = c.e.pv.x * tx + c.e.pv.y * ty - (vx * tx + vy * ty + wz * c.arm);
            const kt = 1 / (1 / REF_MASS + 1 / mass + (c.arm * c.arm) / I);
            const jt = Math.max(-CONTACT_FRICTION * c.J, Math.min(CONTACT_FRICTION * c.J, slip * kt));
            vx += (jt / mass) * tx;
            vy += (jt / mass) * ty;
            wz += (jt * c.arm) / I;
        }
    }
    if (!ps(prop).pushers) ps(prop).pushers = new Map();
    for (const e of g.list) ps(prop).pushers.set(e.slot, now); // every player currently pushing this prop
    const used = contacts.filter((c) => c.J > 1e-6);
    if (!used.length) return;
    wz = Math.max(-MAX_PUSH_SPIN, Math.min(MAX_PUSH_SPIN, wz));
    const velocity = { x: vx, y: vy, z: pr.z };
    prop.Teleport(ROTATE_PROPS ? { velocity, angularVelocity: { x: w0.x, y: w0.y, z: wz * unit } } : { velocity });
    if (DEBUG) {
        csApi.Msg(
            `t=${Math.round(now * 64)} ${name} (mass ${mass}): ${used.map((c) => `${c.e.impact ? "impact" : "push"} ${c.u.toFixed(0)} u/s`).join(", ")}; lever ${used.map((c) => c.lever.toFixed(0)).join(" ")} u, k2 ${k2.toFixed(0)}; speed ${Math.hypot(pr.x, pr.y).toFixed(0)} -> ${Math.hypot(vx, vy).toFixed(0)} u/s, spin ${(w0.z / unit).toFixed(2)} -> ${wz.toFixed(2)} rad/s`,
        );
    }
}
// The prop's bookkeeping (who pushed it, for the damage filter)
function ps(prop) {
    const pk = entKey(propState, prop);
    let s = propState.get(pk);
    if (!s) propState.set(pk, (s = { lastSet: 0, lastTime: -1, blockedUntil: 0 }));
    return s;
}

let tickErrors = 0;
function tick() {
    Instance.SetNextThink(Instance.GetGameTime());   // first, so an error can't stop the loop (v26)
    try {
        tickWork();
    } catch (e) {
        if (tickErrors++ < 5) csApi.Msg(`push_mass: error: ${(e && e.stack) || e}`);
    }
}
function tickWork() {
    const now = Instance.GetGameTime();
    const dt = Math.min(Math.max(now - lastTime, 0.001), 0.1);
    lastTime = now;
    stand = new Map();

    if (now >= nextScan) {
        nextScan = now + SCAN_INTERVAL;
        renameNewProps();
    }

    if (WEIGHT_ON) applyWeight(dt, now);
    if (MOVER_UNSTICK) moverPass(now);
    if (KNOCK_PLAYERS) knockPass(dt);

    // Every player pushing the same prop is collected first, then each prop is pushed once with their combined effect.
    const groups = new Map();
    for (let slot = 0; slot < 64; slot++) {
        const controller = Instance.GetPlayerController(slot);
        const pawn = controller ? controller.GetPlayerPawn() : undefined;
        if (!pawn || !pawn.IsValid() || !pawn.IsAlive()) {
            state.delete(slot);
            continue;
        }

        const pv = pawn.GetAbsVelocity();
        const pSpeed = Math.hypot(pv.x, pv.y);
        const st = state.get(slot);

        // Which way to look for a prop, and how far.
        let tx, ty, dist;
        const wd = CSGO_PUSH ? wishDir(pawn) : undefined;
        if (st) {
            tx = st.px;
            ty = st.py;
            dist = HOLD_DIST;
        } else if (pSpeed >= MIN_INTO_SPEED) {
            tx = pv.x / pSpeed;
            ty = pv.y / pSpeed;
            dist = CONTACT_DIST;
        } else if (wd) {
            // CS:GO: the box pushes from the keys, even when the player is already stopped against the prop
            tx = wd.x;
            ty = wd.y;
            dist = CONTACT_DIST;
        } else {
            continue;
        }

        const o = pawn.GetAbsOrigin();
        const hull = isDucked(pawn) ? HULL_DUCK : HULL_STAND;

        const tr = Instance.TraceBox({
            mins: hull.mins,
            maxs: hull.maxs,
            start: o,
            end: { x: o.x + tx * dist, y: o.y + ty * dist, z: o.z },
            ignoreEntity: pawn,
            ignorePlayers: true,
        });
        // Pressed flush against the prop the box can start inside it and report no hit. Keep pushing the prop
        // remembered from the last tick (same direction) instead of forgetting the push, which is what made a
        // prop impossible to push again until the player backed off and rammed it.
        let prop = tr.hitEntity;
        let inside = false;
        if (tr.startedInSolid && !tr.didHit && st && st.prop && st.prop.IsValid()) {
            prop = st.prop;
            inside = true;
        } else if (!tr.didHit || tr.startedInSolid || !tr.hitEntity) {
            // Brief loss of contact: keep the remembered push for a moment.
            if (st) st.touched = false; // CS:GO: the next touch is a new impact
            if (st && now - st.t < CONTACT_GRACE) continue;
            state.delete(slot);
            continue;
        }

        // CS:GO's player doesn't push what it stands on (CBasePlayer::Touch ignores its ground entity).
        if (sameBody(ridden(slot, pawn), prop)) {
            state.delete(slot);
            continue;
        }

        const cls = prop.GetClassName();
        const name = prop.GetEntityName();
        const mass = massOf(prop, cls, name);
        if (mass === undefined) {
            state.delete(slot);
            continue;
        }
        if (!CSGO_PUSH && PUSH_MASS_LIMIT > 0 && mass > PUSH_MASS_LIMIT) {
            // Too heavy for the player to move; leave it to the engine.
            state.delete(slot);
            continue;
        }

        // Surface normal (horizontal), flipped to face the player; push is the opposite.
        let nx = inside ? -st.px : tr.normal.x;
        let ny = inside ? -st.py : tr.normal.y;
        const nh = Math.hypot(nx, ny);
        if (nh < 0.5) {
            // Top/bottom surface (e.g. standing on it): not a push.
            state.delete(slot);
            continue;
        }
        nx /= nh;
        ny /= nh;
        if (nx * tx + ny * ty > 0) {
            nx = -nx;
            ny = -ny;
        }
        const px = -nx;
        const py = -ny;

        if (CSGO_PUSH) {
            // A new touch is an impact at the player's speed; a continued one is the box pressing from the keys.
            const touchedBefore = !!(st && st.touched && sameEnt(st.prop, prop));
            const ducked = typeof pawn.IsDucked === "function" ? pawn.IsDucked() : /** @type {any} */ (pawn).IsCrouched();
            const W = wd ? RUN_SPEED * (ducked ? DUCK_SPEED_MOD : pawn.IsInputPressed(CSInputs.WALK) ? WALK_SPEED_MOD : 1) : 0;
            const wishN = wd ? W * (wd.x * px + wd.y * py) : 0;
            const approach = pv.x * px + pv.y * py;
            // where the box touches the prop (pressed flush, the trace starts inside it: the last contact found is kept)
            const cs = inside ? st.cs || [{ x: 0, y: 0 }] : contactOffsets(pawn, o, hull, prop, px, py, dist);
            state.set(slot, { vx: pv.x, vy: pv.y, px, py, t: now, prop, touched: true, cs });
            if (touchedBefore ? wishN <= 0 : approach <= 0) continue; // touching, not pushing into it
            const gk = entKey(groups, prop);
            let g = groups.get(gk);
            if (!g) groups.set(gk, (g = { prop: gk, name, mass, list: [] }));
            g.list.push({ slot, pawn, pv, o, px, py, cs, into: approach, impact: !touchedBefore, approach, wishN });
            continue;
        }

        // Approach velocity: use the live one if it is pushing harder than the
        // remembered one (player moving freely into the prop), otherwise keep
        // the remembered one (player blocked by the prop, or sliding along it).
        let vx = pv.x;
        let vy = pv.y;
        if (st && st.vx * px + st.vy * py > pv.x * px + pv.y * py) {
            vx = st.vx;
            vy = st.vy;
        }
        const into = vx * px + vy * py;
        if (into < MIN_INTO_SPEED) {
            state.delete(slot);
            continue;
        }
        state.set(slot, { vx, vy, px, py, t: now, prop });

        const gk = entKey(groups, prop); // per entity: same-named physboxes are separate pushes
        let g = groups.get(gk);
        if (!g) {
            g = { prop: gk, name, mass, list: [] };
            groups.set(gk, g);
        }
        g.list.push({ slot, pawn, pv, o, px, py, into });
    }

    for (const g of groups.values()) {
        if (CSGO_PUSH) {
            pushCsgo(g, now);
            continue;
        }
        const { prop, name, mass } = g;
        // The strongest pusher sets the direction. Pushers within ~60 degrees of it add their weight; players pushing
        // from other directions do not help (opposite ones would only cancel).
        let lead = g.list[0];
        for (const e of g.list) if (e.into > lead.into) lead = e;
        const { px, py, into, pawn, pv, o } = lead;
        const team = g.list.filter((e) => e.px * px + e.py * py > 0.5);
        const crowd = team.length;

        const pr = prop.GetAbsVelocity();
        if (Math.hypot(pr.x, pr.y) > MAX_EXTERNAL_SPEED) continue;

        const pk = entKey(propState, prop);
        let ps = propState.get(pk);
        if (!ps) {
            ps = { lastSet: 0, lastTime: -1, blockedUntil: 0 };
            propState.set(pk, ps);
        }
        // Pinned against something: let the engine settle instead of pumping speed in.
        if (DETECT_BLOCKED && now < ps.blockedUntil) continue;

        // How fast the prop is actually moving away from the player right now.
        const along = pr.x * px + pr.y * py;

        // We pushed it last tick but it barely moved: it is blocked. Remove its
        // velocity along the push (including any bounce back toward the player).
        if (
            DETECT_BLOCKED &&
            ps.lastSet >= BLOCK_MIN_SPEED &&
            now - ps.lastTime < 0.15 &&
            along < BLOCK_RATIO * ps.lastSet &&
            isWallAhead(prop, px, py, pawn)
        ) {
            prop.Teleport({
                velocity: { x: pr.x - px * along, y: pr.y - py * along, z: pr.z },
            });
            ps.blockedUntil = now + BLOCK_HOLD;
            ps.lastSet = 0;
            if (DEBUG) csApi.Msg(`${name}: blocked, holding`);
            continue;
        }

        // Set (or, with SMOOTH_PUSH, ramp) the prop's speed toward its mass-based target.
        const pushMass = REF_MASS * crowd; // n players push with n times a player's mass
        const target = Math.max(MIN_PUSH_SPEED, (into * pushMass) / (pushMass + mass));
        let newAlong = !SMOOTH_PUSH
            ? target
            : along < target
              ? Math.min(target, along + PUSH_ACCEL * dt)
              : Math.max(target, along - PUSH_DECEL * dt);
        newAlong = Math.max(newAlong, 0); // never pull the prop toward the player
        ps.lastSet = newAlong;
        ps.lastTime = now;

        const velocity = { x: px * newAlong, y: py * newAlong, z: pr.z };

        let angles;
        let omega = 0;
        if (ROTATE_PROPS) {
            // Sideways offset of the player from the prop's centre line along the
            // push direction (z of r x push). Centre push = 0, corner push = max.
            const po = prop.GetAbsOrigin();
            let lever = 0;
            for (const e of team) lever += (e.o.x - po.x) * e.py - (e.o.y - po.y) * e.px;
            omega = (ROT_GAIN * newAlong * lever) / ROT_K2;
            omega = Math.max(-MAX_SPIN, Math.min(MAX_SPIN, omega));
            const ang = prop.GetAbsAngles();
            angles = {
                pitch: ang.pitch,
                yaw: ang.yaw + ((omega * dt) * 180) / Math.PI,
                roll: ang.roll,
            };
        }

        prop.Teleport(angles ? { velocity, angles } : { velocity });
        if (!ps.pushers) ps.pushers = new Map();
        for (const e of g.list) ps.pushers.set(e.slot, now); // every player currently pushing this prop

        // Cut only the part of each player's speed into the prop that exceeds
        // the prop's speed; sideways movement is left alone.
        if (SLOW_PLAYER) {
            for (const e of team) {
                const intoCur = e.pv.x * px + e.pv.y * py;
                if (intoCur > newAlong) {
                    const cut = intoCur - newAlong;
                    e.pawn.Teleport({
                        velocity: { x: e.pv.x - px * cut, y: e.pv.y - py * cut, z: e.pv.z },
                    });
                }
            }
        }

        if (DEBUG) {
            csApi.Msg(
                `${name} (mass ${mass}): pushers ${crowd} into ${into.toFixed(0)} target ${target.toFixed(0)} set ${newAlong.toFixed(0)} u/s, spin ${omega.toFixed(2)} rad/s, dt ${(dt * 1000).toFixed(1)}ms`,
            );
        }
    }

    capSpeeds();
}

// CS:GO's physics never let an object go faster than 2000 u/s (vphysics' default performance settings, maxVelocity 2000). CS2 has
// no such cap: mg_mario_party's mushroom, driven by a 1000 u/s/s thruster (Ignore Mass) for 1-3 s at a time, went well past it and
// left the spawn room through the walls (a 20-unit cube moving 30+ units a tick). Every physics prop / physbox is held to 2000.
const CSGO_MAX_SPEED = 2000;
const CAP_CLASSES = ["prop_physics", "prop_physics_override", "prop_physics_multiplayer", "func_physbox", "func_physbox_multiplayer"];
function capSpeeds() {
    knockMoving = [];
    for (const cls of CAP_CLASSES) {
        for (const ent of csApi.FindEntitiesByClass(cls)) {
            if (!ent.IsValid()) continue;
            const v = ent.GetAbsVelocity();
            const sp = Math.hypot(v.x, v.y, v.z);
            if (KNOCK_PLAYERS && sp >= KNOCK_MIN_SPEED) knockMoving.push({ ent, v: sp > CSGO_MAX_SPEED ? { x: (v.x * CSGO_MAX_SPEED) / sp, y: (v.y * CSGO_MAX_SPEED) / sp, z: (v.z * CSGO_MAX_SPEED) / sp } : v });
            if (sp <= CSGO_MAX_SPEED) continue;
            const f = CSGO_MAX_SPEED / sp;
            ent.Teleport({ velocity: { x: v.x * f, y: v.y * f, z: v.z * f } });
            if (DEBUG) csApi.Msg(`push_mass: ${ent.GetEntityName() || cls} capped ${sp.toFixed(0)} -> ${CSGO_MAX_SPEED} u/s`);
        }
    }
}

