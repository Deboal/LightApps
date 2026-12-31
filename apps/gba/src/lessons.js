// lessons.js — which machine in the bag is worth using, on whom, and for what.
//
// Giovanni hands over EARTHQUAKE and Blaine FIRE BLAST, and both sat in the
// bag while a CHARIZARD went on to the League with EMBER. A machine is used
// up and a move is forgotten for good, so this is only for when somebody has
// asked to be got ready for something, and it is judged against that thing:
// how much sooner the battles that are left would be won.

import { asFighter, quickest } from "./captain.js";
import { MOVES } from "./moves.js";
import { isField } from "./prompts.js";
import { BASE, TEACHES, TYPES, canLearn } from "./wild.js";

/** Somebody met in a battle, as near as can be told from what they are. */
export function likely(species, level) {
  const [hp, ...rest] = BASE[species].map((b, i) => Math.floor(((2 * b + 24) * level) / 100) + (i === 0 ? level + 10 : 5));
  const [attack, defense, speed, spAttack, spDefense] = rest;
  return { species, level, hp, maxHp: hp, attack, defense, speed, spAttack, spDefense, types: TYPES[species], moves: [], status: 0 };
}

/**
 * How quickly, on the whole, these moves see off `foes` one after another.
 *
 * One after another with no nurse, because that is what is coming: FIRE BLAST
 * is the best move there is for five turns, and what matters after that is the
 * second best.
 */
const worth = (mon, moves, foes) => {
  const me = asFighter(mon);
  const left = new Map(moves.map((id) => [id, MOVES[id].pp]));
  let sum = 0;
  for (const foe of foes) {
    const best = quickest(me, foe, moves.filter((id) => left.get(id) > 0));
    if (!best) continue;
    left.set(best.id, left.get(best.id) - Math.ceil(best.turns));
    sum += 1 / best.turns;
  }
  return sum / Math.max(1, foes.length);
};

/**
 * Which of its moves to give up for `move`, and what it gains by it.
 *
 * `teams` are who is coming, a list for each battle. What counts is the battle
 * it helps most in, so long as it does no harm over all of them: FIRE BLAST is
 * nothing much by the end of the League and halves the first room of it.
 */
export function trade(mon, move, teams) {
  const moves = mon.record.moves.map((m) => m.id);
  if (moves.includes(move)) return null;
  const known = moves.filter(Boolean);
  const all = teams.flat();
  const before = [all, ...teams].map((foes) => Math.max(0.01, worth(mon, known, foes)));
  const gains = (set) => {
    const [over, ...each] = [all, ...teams].map((foes, i) => worth(mon, set, foes) / before[i]);
    return over < 0.97 ? over : Math.max(...each);
  };
  if (known.length < moves.length) return { at: -1, gain: gains([...known, move]) };
  let best = null;
  moves.forEach((id, at) => {
    if (isField(id)) return;
    const gain = gains(moves.map((m, i) => (i === at ? move : m)));
    // Of two that are missed as little, the weaker goes.
    if (!best || gain > best.gain + 0.001 || (gain > best.gain - 0.001 && MOVES[id].p < MOVES[moves[best.at]].p)) best = { at, gain };
  });
  return best;
}

/**
 * The most useful lesson going: `{ mon, item, move, at, gain }`, or null.
 *
 * For one of the `few` strongest, since a machine used on somebody who stays
 * on the bench is a machine wasted.
 */
export function bestLesson(state, teams, { few = 2, least = 1.15 } = {}) {
  const pupils = [...(state.party || [])].filter((m) => m.record && m.stats).sort((a, b) => b.level - a.level).slice(0, few);
  let best = null;
  for (const { id: item } of (state.bag && state.bag.machines) || []) {
    const move = TEACHES[item];
    if (!move || isField(move)) continue;
    for (const mon of pupils) {
      if (!canLearn(mon.record.species, item)) continue;
      const deal = trade(mon, move, teams);
      if (deal && deal.gain >= least && (!best || deal.gain > best.gain)) best = { mon, item, move, ...deal };
    }
  }
  return best;
}
