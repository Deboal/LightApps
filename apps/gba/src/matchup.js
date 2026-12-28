// matchup.js — who should be out against whom.

import { TYPES, against } from "./wild.js";
import { bestMove } from "./policy.js";

/**
 * How well one Pokémon does against one other: what its best move is worth
 * there, scaled by level, over how badly it takes what the other is likely to
 * throw. Only good for comparing, which is all it is used for.
 */
export function rate(mon, foe) {
  const types = foe.types || TYPES[foe.species] || [];
  const move = bestMove(mon, { types });
  const hit = move ? move.power : 0;
  const mine = mon.record ? TYPES[mon.record.species] || [] : [];
  const taken = Math.max(0.5, ...types.map((t) => against(t, mine)));
  const edge = (mon.level + 8) / ((foe.level || mon.level) + 8);
  return ((hit + 5) * edge * edge) / taken;
}

/** The party slot to send against one foe, or -1 if nobody can stand. */
export function pickFor(party, foe) {
  let best = -1;
  let most = -1;
  (party || []).forEach((mon, i) => {
    if (mon.fainted) return;
    const score = foe && (foe.types || foe.species) ? rate(mon, foe) : mon.level;
    if (score > most) { most = score; best = i; }
  });
  return best;
}

/** The one to lead against a whole team: the best worst day, near enough --
 *  a champion that walks over two and loses to the third has lost. */
export function champion(party, team) {
  let best = 0;
  let most = -1;
  party.forEach((mon, i) => {
    if (!mon.record) return;
    const each = team.map(([species, level]) => rate(mon, { species, level }));
    const score = Math.min(...each) * 2 + each.reduce((a, b) => a + b, 0) / each.length;
    if (score > most) { most = score; best = i; }
  });
  return best;
}
