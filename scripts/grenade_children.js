// grenade_children.js (v3) - a used-up grenade leaves the player as in CS:GO, also when it was his only weapon.
// CS:GO removed a grenade's weapon entity as soon as its last grenade had been thrown, whatever else the player carried; what a map
// had parented to it (trails, sprites, triggers on a special grenade) went with it. CS2 removes a used-up grenade when the player
// switches to another weapon. A player with NO other weapon never switches: the empty grenade stays in his hands, what is parented
// to it stays on him, and a grenade he picks up next cannot be selected or thrown until he drops it and picks it up again (seen in
// game on mg_piratewars, 2026-12-12; with a knife CS2 behaves as CS:GO did). This script removes the thrown grenade in exactly that
// case: it is used up (no clip and no reserve ammo), it is still the thrower's weapon, and he holds nothing else to switch to.
// No timer decides anything: every other case (CS2 removed it, he switched away, grenades are left, he is gone) just ends the watch.
// Added by vmap_asset_slop_import.py (GRENADE_CHILDREN_SCRIPT) to maps with grenades.
import { Instance } from "cs_script/point_script";

const POLL = 0.1;         // seconds between two looks at a thrown grenade (how soon after the throw the removal comes)
const SLOTS = 12;         // gear slots asked for another weapon (FindWeaponBySlot; a slot that does not exist answers nothing)
let watch = [];           // { weapon, pawn, cls }
let thinkSet = false;

function valid(e) {
    try { return !!e && e.IsValid(); } catch (err) { return false; }
}
function num(f) {
    try { const n = f(); return typeof n === "number" ? n : undefined; } catch (err) { return undefined; }
}
function className(e) {
    try { return e.GetClassName(); } catch (err) { return ""; }
}
// used up: neither a clip nor a reserve holds a grenade. Unknown (no number from the game) counts as not used up: nothing is removed.
function usedUp(w) {
    const clip = num(() => w.GetClipAmmo()), res = num(() => w.GetReserveAmmo());
    if (clip === undefined && res === undefined) return false;
    return (clip === undefined || clip <= 0) && (res === undefined || res <= 0);
}
// something CS2 could switch to: any weapon in any slot other than a used-up grenade of the thrown kind
function holdsOther(pawn, cls) {
    for (let s = 0; s < SLOTS; s++) {
        let w;
        try { w = pawn.FindWeaponBySlot(s); } catch (err) { w = undefined; }
        if (valid(w) && !(className(w) === cls && usedUp(w))) return true;
    }
    return false;
}

function tick() {
    const keep = [];
    for (const w of watch) {
        if (!valid(w.weapon) || !valid(w.pawn)) continue;            // CS2 removed it (its children went with it), or the thrower is gone
        if (!usedUp(w.weapon)) continue;                             // grenades are left: CS:GO kept the weapon too
        let active;
        try { active = w.pawn.GetActiveWeapon(); } catch (err) { active = undefined; }
        if (valid(active) && className(active) !== w.cls) continue;  // he switched away: CS2 removes the used-up grenade itself
        if (holdsOther(w.pawn, w.cls)) { keep.push(w); continue; }   // CS2 is about to switch him: wait for it
        try {
            if (typeof w.pawn.DestroyWeapon === "function") w.pawn.DestroyWeapon(w.weapon);
            if (valid(w.weapon)) w.weapon.Remove();
        } catch (err) {
            Instance.Msg("grenade_children: could not remove a used-up grenade: " + err);
        }
    }
    watch = keep;
    if (watch.length) Instance.SetNextThink(Instance.GetGameTime() + POLL);
}

function onThrow(a, b) {
    const ev = (a && typeof a === "object" && "weapon" in a) ? a : { weapon: a, projectile: b };
    const weapon = ev.weapon;
    if (!valid(weapon)) return;
    let pawn;
    try { pawn = weapon.GetOwner(); } catch (err) { pawn = undefined; }
    if (!valid(pawn)) return;
    watch.push({ weapon, pawn, cls: className(weapon) });
    // CS2 refuses a second SetThink ("Callback \"Think\" already registered"): the think is set once (a script reload runs this file again)
    if (!thinkSet) {
        try {
            Instance.SetThink(tick);
        } catch (e) {
            if (!String(e).includes("already registered")) throw e;
        }
        thinkSet = true;
    }
    Instance.SetNextThink(Instance.GetGameTime() + POLL);
}

Instance.OnGrenadeThrow(onThrow);
Instance.OnRoundStart(() => { watch = []; });
