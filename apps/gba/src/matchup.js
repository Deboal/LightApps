// matchup.js — who should be out against whom.

import { MOVES } from "./moves.js";
import { TYPES, against } from "./wild.js";
import { bestMove } from "./policy.js";

/**
 * How well one Pokémon does against one other: what it deals a turn times how
 * long it lasts, which is what decides a fight between two that take turns.
 *
 * With its own numbers. This used to be the move's power and the level, and
 * sent a PIKACHU ten levels down to Koga ahead of a CHARIZARD with twice its
 * HP, because THUNDERBOLT is a better move than WING ATTACK. Only good for
 * comparing, which is all it is used for.
 */
export function rate(mon, foe) {
  const types = foe.types || TYPES[foe.species] || [];
  const move = bestMove(mon, { types });
  const own = mon.level + 8;
  // In this generation the type of a move says which stat it comes from.
  const special = move && MOVES[move.id] && MOVES[move.id].t > 9;
  const [, attack, defense, , spAttack, spDefense] = mon.stats || [0, own, own, own, own, own];
  const deals = ((move ? move.power : 0) + 5) * (special ? spAttack : attack);
  const mine = mon.record ? TYPES[mon.record.species] || [] : [];
  const taken = Math.max(0.5, ...types.map((t) => against(t, mine)));
  const lasts = (mon.stats ? Math.max(1, mon.hp) : own * 2) * (defense + spDefense) / taken;
  return (deals * lasts) / ((foe.level || mon.level) + 8) ** 3;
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

/** The one to walk with: whoever is hardest to wear down. */
export function strongest(party) {
  let best = 0;
  (party || []).forEach((mon, i) => { if (!mon.fainted && (party[best].fainted || mon.level > party[best].level)) best = i; });
  return best;
}
