// prompts.js — the questions a battle asks that A is the wrong answer to.
//
// Most of a battle is text, and A is right for text. Two screens are not: the
// one that deletes a move, and the one that asks who comes in next. Both used
// to be handled (or not) separately by the grinder and by the walk to a
// Pokémon Center, and the copy that was missed is the one that did the damage.
// So both live here and both callers ask here first.

import { BTN } from "./buttons.js";
import { MOVES, moveName } from "./moves.js";
import { pickFor } from "./matchup.js";

/** Field moves. The game refuses to forget these, and losing one can strand a
 *  save, so they are never offered up. */
const FIELD = new Set([
  "CUT", "FLY", "SURF", "STRENGTH", "FLASH", "ROCK SMASH", "WATERFALL", "DIVE",
]);

export const isField = (id) => !!MOVES[id] && FIELD.has(MOVES[id].n);

/** Stronger on paper and worse to grind with: they charge, recoil, lock in,
 *  need a condition, or lower the user's own stats. */
const AWKWARD = new Set([
  "SOLAR BEAM", "SKULL BASH", "RAZOR WIND", "SKY ATTACK", "TAKE DOWN", "DOUBLE EDGE",
  "SUBMISSION", "VOLT TACKLE", "THRASH", "PETAL DANCE", "OUTRAGE", "DREAM EATER",
  "FUTURE SIGHT", "DOOM DESIRE", "FOCUS PUNCH", "OVERHEAT", "PSYCHO BOOST", "SUPERPOWER",
  "SNORE", "FAKE OUT", "SELF DESTRUCT", "EXPLOSION", "UPROAR", "ROLLOUT", "ICE BALL",
]);

/**
 * Which move to give up for a new one, or -1 to keep all four.
 *
 * Both answers are permanent, so only the case with no judgement in it says
 * yes: a stronger attack of the same type as one it already has. THUNDERBOLT
 * for THUNDER SHOCK is that. FOLLOW ME for POUND is not, and neither is
 * anything involving a status move, which is a matter of taste and belongs to
 * whoever owns the Pokémon.
 */
export function moveToForget(moves, newId) {
  const next = MOVES[newId];
  if (!moves || !next || next.p < 2 || next.pp < 10 || AWKWARD.has(next.n)) return -1;
  let worst = -1;
  moves.forEach((move, i) => {
    const old = MOVES[move.id];
    if (!move.id || !old || old.p < 2 || old.t !== next.t || old.p >= next.p) return;
    if (FIELD.has(old.n)) return;
    if (worst < 0 || old.p < MOVES[moves[worst].id].p) worst = i;
  });
  return worst;
}

/**
 * What to give up for a move that has been asked for: SURF, to cross the sea.
 *
 * Something always goes, so it is the least use in a fight, and never another
 * field move, which the game would refuse anyway.
 */
export function moveToSpare(moves) {
  let worst = -1;
  (moves || []).forEach((move, i) => {
    const old = MOVES[move.id];
    if (!move.id || !old || FIELD.has(old.n)) return;
    if (worst < 0 || old.p < MOVES[moves[worst].id].p) worst = i;
  });
  return worst;
}

/** What was decided about a move, in words, for the log. */
export function learnNote(learn, party) {
  const mon = party && party[learn.slot];
  if (!mon || !mon.record) return null;
  const at = moveToForget(mon.record.moves, learn.move);
  return at < 0
    ? `${mon.name} was offered ${moveName(learn.move)} and kept its own moves.`
    : `${mon.name} learned ${moveName(learn.move)} in place of ${moveName(mon.record.moves[at].id)}.`;
}

/**
 * The buttons for a learn-a-move question, or null when none is up.
 * `on` is the down half of the caller's tapping rhythm. `must` is a move that
 * has been asked for, and `spare` which to give up for it if that is known.
 * `decide(mon, move)` answers for somebody being got ready for something.
 */
export function learnKeys(state, on, { must = false, spare = -1, decide = null } = {}) {
  const learn = state && state.learn;
  if (!learn) return null;
  const mon = state.party && state.party[learn.slot];
  const moves = mon && mon.record ? mon.record.moves : null;
  // Holding still costs a frame and guessing costs a move, so a record that
  // did not decode this frame is waited out.
  if (learn.prompt === "wait" || (!moves && learn.prompt !== "stop")) return 0;
  if (!on) return 0;
  const at = !moves ? -1 : must ? (spare >= 0 ? spare : moveToSpare(moves)) : decide ? decide(mon, learn.move) : moveToForget(moves, learn.move);
  if (learn.prompt === "forget") return at < 0 ? BTN.B : BTN.A;
  if (learn.prompt === "stop") return must ? BTN.B : BTN.A;
  if (at < 0) return BTN.B;
  if (learn.cursor === at) return BTN.A;
  return learn.cursor < at ? BTN.DOWN : BTN.UP;
}

/**
 * The buttons for "choose a POKéMON" after a faint: whoever does best against
 * what is out there. A on a fainted one does nothing, forever.
 *
 * Null means nobody is left to send.
 */
export function sendOutKeys(state, on) {
  // Two against two, the first two on the list are the two already out, and
  // the one of them still standing cannot be sent out again.
  const out = state && state.battle && state.battle.double ? 2 : 0;
  const party = ((state && state.party) || []).map((m, i) => (i < out ? { ...m, fainted: true } : m));
  const best = pickFor(party, state && state.fight && state.fight.foe);
  if (best < 0) return null;
  if (!on) return 0;
  const at = state.menu && Number.isInteger(state.menu.slot) ? state.menu.slot : null;
  if (at === null || at === best) return BTN.A;
  return at < best ? BTN.DOWN : BTN.UP;
}
