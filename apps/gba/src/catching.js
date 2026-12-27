// catching.js — getting a wild Pokémon into a ball without knocking it out.

import { BTN, cursorStep } from "./buttons.js";
import { MOVES } from "./moves.js";
import { CATCH_RATE } from "./wild.js";

const MASTER = 1, ULTRA = 2, GREAT = 3, POKE = 4;
const BAG = 1, FIGHT = 0;
const BALL_POCKET = 2;

/** Moves that hit more than once, by the most times they can. */
const HITS = {
  "DOUBLE SLAP": 5, "COMET PUNCH": 5, "FURY ATTACK": 5, "PIN MISSILE": 5, "SPIKE CANNON": 5,
  BARRAGE: 5, "FURY SWIPES": 5, "BONE RUSH": 5, "ARM THRUST": 5, "BULLET SEED": 5,
  "ICICLE SPEAR": 5, "ROCK BLAST": 5, "DOUBLE KICK": 2, TWINEEDLE: 2, BONEMERANG: 2, "TRIPLE KICK": 6,
};

/**
 * The most a move could possibly do: critical, every hit landing, the best
 * type matchup the foe's types allow. It is a ceiling rather than an estimate
 * because the mistake it prevents is knocking out the one that was wanted.
 */
export function worstCase(me, foe, id) {
  const move = MOVES[id];
  if (!move || move.p < 2) return 0;
  const special = move.t >= 10; // Gen 3 splits by type, and FIRE is 10
  const a = special ? me.spAttack : me.attack;
  const d = (special ? foe.spDefense : foe.defense) || 1;
  const base = Math.floor(((2 * me.level) / 5 + 2) * move.p * a / d / 50) + 2;
  const own = me.types.includes(move.t) ? 1.5 : 1;
  const matchup = foe.types[0] === foe.types[1] ? 2 : 4;
  return Math.ceil(base * own * matchup * 2 * (HITS[move.n] || 1));
}

/** A move that is certain not to knock the foe out, or -1. The strongest such,
 *  since the point is to get its HP down. */
export function gentleMove(fight, moves) {
  if (!fight || !fight.me || !fight.foe || !moves) return -1;
  let best = -1;
  let most = 0;
  moves.forEach((move, i) => {
    if (!move.id || move.pp === 0) return;
    const hit = worstCase(fight.me, fight.foe, move.id);
    if (hit > most && hit < fight.foe.hp) { best = i; most = hit; }
  });
  return best;
}

/** Which row of the ball pocket to throw: an ordinary one at something easy, the
 *  best at something hard, and never the Master Ball. */
export function ballRow(balls, species) {
  const usable = (balls || []).map((b, row) => ({ ...b, row })).filter((b) => b.count > 0 && b.id !== MASTER);
  if (!usable.length) return -1;
  const order = (CATCH_RATE[species] || 0) >= 90 ? [POKE, GREAT, ULTRA] : [ULTRA, GREAT, POKE];
  for (const id of order) {
    const found = usable.find((b) => b.id === id);
    if (found) return found.row;
  }
  return usable[0].row;
}

export const ballsLeft = (bag) =>
  ((bag && bag.balls) || []).reduce((n, b) => n + (b.id === MASTER ? 0 : b.count), 0);

/**
 * The buttons for one frame of trying to catch what is in front of us.
 *
 * `softened` is how many times it has been hit already; past a few, more
 * hitting is worth less than another ball. Null means there is nothing to
 * throw and somebody else should decide.
 */
export function catchKeys(state, moves, { on, softened }) {
  const { battle, bag, fight, screen } = state;
  if (screen === "bag") {
    const row = ballRow(bag && bag.balls, fight && fight.foe ? fight.foe.species : 0);
    if (row < 0) return on ? BTN.B : 0;
    if (!on) return 0;
    if (bag.pocket !== BALL_POCKET) return bag.pocket < BALL_POCKET ? BTN.RIGHT : BTN.LEFT;
    if (bag.row !== row) return bag.row < row ? BTN.DOWN : BTN.UP;
    // USE is the first entry of the little menu this opens, so A twice throws.
    return BTN.A;
  }
  // Text, and B for all of it. After a catch the game asks whether to give a
  // nickname before it records that anything was caught, so there is no moment
  // at which A becomes unsafe -- it has to have been B already. An ODDISH was
  // named AAAAAAAAAA finding that out.
  if (!battle || !battle.menu) return on ? BTN.B : 0;

  const foe = fight && fight.foe;
  const gentle = foe && foe.hp > foe.maxHp / 2 && softened < 3 ? gentleMove(fight, moves) : -1;
  if (battle.menu === "action") {
    if (gentle < 0 && ballsLeft(bag) === 0) return null;
    const step = cursorStep(battle.action, gentle >= 0 ? FIGHT : BAG);
    return on ? step || BTN.A : 0;
  }
  if (battle.menu === "move") {
    if (gentle < 0) return on ? BTN.B : 0;
    return on ? cursorStep(battle.cursor, gentle) || BTN.A : 0;
  }
  return on ? BTN.A : 0;
}
