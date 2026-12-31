// raise.js — bringing somebody up who cannot yet hold their own.
//
// The grinder puts a Pokémon in front of things its own size, which is safe
// and for a LAPRAS at 25 with a League to win is a night's work: measured at
// 144 experience a minute, with ninety thousand wanted. What anybody playing
// does instead is put it in front of things twice its size and change places.
// It gets half for having been there, and half of an ONIX at 46 is more than
// all of a PIDGEY.
//
// So this goes where the best are that the strongest of the party can beat,
// leads with the one being brought up, and lets the captain decide each time
// whether it fights or steps back.

import { BTN } from "./buttons.js";
import { asFighter, outlook } from "./captain.js";
import { hold, settle } from "./drive.js";
import { access, centresOf, goTo, healInside, leadWith, throughBattle } from "./journey.js";
import { likely } from "./lessons.js";
import { spent } from "./policy.js";
import { slotOfMon } from "./recovery.js";

const PRESS = [BTN.DOWN, BTN.UP, BTN.LEFT, BTN.RIGHT];

/** The best of the party to have beside somebody: strongest, and not them. */
const guardOf = (party, mon) => {
  const at = slotOfMon(party, mon, -1);
  const best = party.reduce((most, m, i) => (i === at || (most && most.level >= m.level) ? most : m), null);
  // The strongest needs nobody beside them.
  return at >= 0 && (!best || party[at].level > best.level) ? party[at] : best;
};

/**
 * Places to do it, best first.
 *
 * What a place is worth is the level of what lives there, as long as whoever
 * is standing guard would win, less what it costs to go and be healed.
 */
export function grounds(world, state, guard) {
  const me = { ...asFighter(guard), hp: guard.maxHp };
  return world.placesNear(state.position, { code: state.code, ...access(world, state) })
    .filter((p) => p.wild.length)
    .map((p) => {
      let level = 0;
      let share = 0;
      let bad = 0;
      for (const [species, low, high, percent] of p.wild) {
        const foe = likely(species, (low + high) / 2);
        // Not known what they know, so taken to hit about as hard as they can.
        const seen = outlook(me, { ...foe, moves: [] });
        if (seen.turns > 3) bad += percent;
        level += foe.level * percent;
        share += percent;
      }
      return { ...p, level: level / share, bad: bad / share };
    })
    .filter((p) => p.bad < 0.3)
    .map((p) => ({ ...p, worth: p.level - p.centre / 25 - p.steps / 150 }))
    .sort((a, b) => b.worth - a.worth);
}

const tired = (state, mon) => {
  const guard = guardOf(state.party, mon);
  const own = state.party[slotOfMon(state.party, mon, 0)];
  return !guard || guard.hp < guard.maxHp * 0.35 || spent(guard) || own.hp < own.maxHp * 0.2;
};

/** Up and down wherever this is, a few steps each way, until something comes. */
function* pace(ticks) {
  let state = yield 0;
  let dir = 3;
  for (let i = 0; i < ticks; i++) {
    const was = state.position;
    if (state.inBattle || !was) return state;
    state = yield* hold(PRESS[dir] | BTN.B, 14);
    if (state.inBattle || state.fieldLocked === true) return state;
    const now = state.position;
    if (now && now.x === was.x && now.y === was.y) dir = i % 7 === 6 ? (dir + 2) % 4 : dir ^ 1;
  }
  return state;
}

/**
 * Bring `mon` up to `level`.
 *
 * It goes in front as soon as it is among things worth meeting and stays
 * there, to the nurse and back as well, since every battle on the way is one
 * it would otherwise have had no part in. `learning` says what to do about a
 * new move.
 */
export function* raise(world, mon, level, { learning = null } = {}) {
  let where = null;
  let away = 0;
  let fought = 0;
  for (let round = 0; round < 6000; round++) {
    const state = yield* settle(4);
    const { party } = state;
    if (!party || party.some((m) => !m.record) || !state.position) continue;
    const at = slotOfMon(party, mon, -1);
    if (at < 0) return { ok: false, reason: `${mon.name} is not in the party any more` };
    const raising = { raising: party[at], learning };
    if (state.inBattle) {
      const out = yield* throughBattle(raising);
      if (!out.ok) return out;
      fought += 1;
      continue;
    }
    if (party[at].level >= level) return { ok: true, reason: `${mon.name} reached level ${party[at].level}.` };
    if (tired(state, mon)) {
      const there = yield* goTo(world, centresOf(world), { raising });
      if (!there.ok) return there;
      yield* settle(60);
      const well = yield* healInside(world);
      if (!well.ok) return well;
      // Straight back from the nurse for more is a place that is too much.
      away = fought < 2 ? away + 1 : 0;
      fought = 0;
      if (away >= 2) { where = null; away = 0; }
      continue;
    }
    if (!where) {
      const list = grounds(world, state, guardOf(party, mon));
      if (!list.length) return { ok: false, final: true, reason: "there is nowhere near enough to train" };
      [where] = list;
    }
    const far = !(state.position.map.mapGroup === where.mapGroup && state.position.map.mapNum === where.mapNum) ||
      Math.abs(state.position.x - where.spot.x) + Math.abs(state.position.y - where.spot.y) > 9;
    // A long way is walked by the strongest, and a short one is part of it.
    const trek = far && where.steps > 150 && fought === 0 && at !== 0;
    const front = trek ? guardOf(party, mon) : party[at];
    if (slotOfMon(party, front, 0) !== 0) {
      const led = yield* leadWith(front);
      if (!led.ok) return led;
      continue;
    }
    if (far) {
      const there = yield* goTo(world, where.spot, trek ? { careful: true } : { raising });
      if (there.lost) return there;
      if (!there.ok && !there.tired) where = null;
      if (trek && there.ok) fought = 1;
      continue;
    }
    yield* pace(40);
  }
  return { ok: false, reason: "that is as far as it got" };
}
