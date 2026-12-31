// captain.js — fighting a battle that matters.
//
// The grinder uses its strongest move and that is enough for a RATTATA. It is
// not enough for five trainers in a row with no nurse between them, which is
// what the Pokémon League is. So this one does the sum. Both sides' stats and
// moves are in the game's memory, and so is everything the game's own damage
// formula wants, which makes "who wins this" a thing to be worked out rather
// than felt: how many hits to win, how many to lose, and who goes first.
//
// Three things come of it. The move is the one that wins soonest, and of two
// that win as soon the one with more PP, since FIRE BLAST has five and a ZUBAT
// does not need one. Somebody losing changes places with somebody who would
// not. And a turn that would win is never spent on a potion.

import { BTN, cursorStep } from "./buttons.js";
import { beat } from "./drive.js";
import { fallen, medic, resting, stocked } from "./medicine.js";
import { MOVES } from "./moves.js";
import { bestMove } from "./policy.js";
import { sameKey, slotOfMon } from "./recovery.js";
import { EXP_YIELD, TYPES, against } from "./wild.js";

const POKEMON = 2;
const GROUND = 4, FIRE = 10, WATER = 11, ELECTRIC = 13, ICE = 15;
const SPECIAL = 10; // the first of the types whose moves go by Special Attack
const BURNED = 0x10;

/** Abilities that make a type of move do nothing, or half. */
const SHRUGS = { 26: GROUND, 18: FIRE, 11: WATER, 10: ELECTRIC };
const THICK_FAT = 47;

/**
 * What bringing somebody up is worth a second, near enough, and how long the
 * three ways out of a battle take. Measured, at the far end of Victory Road:
 * something that gives less than the time it costs would earn elsewhere is
 * run from.
 */
const A_SECOND = 9;
const ALONE = 22, TOGETHER = 35, AWAY = 9;

/** Moves that cost a turn as well: they charge, or have to be got over. */
const SLOW = new Set(["HYPER BEAM", "BLAST BURN", "HYDRO CANNON", "FRENZY PLANT", "SOLAR BEAM", "SKULL BASH", "SKY ATTACK", "RAZOR WIND", "FLY", "DIG", "DIVE", "BOUNCE"]);
/** And ones that want something to be so first, or cost the user its life. */
const NOT_THESE = new Set(["DREAM EATER", "SNORE", "FUTURE SIGHT", "DOOM DESIRE", "FOCUS PUNCH", "FAKE OUT", "SELF DESTRUCT", "EXPLOSION", "SPIT UP", "COUNTER", "MIRROR COAT"]);
/** Moves that hit several times, by how many on average. */
const OFTEN = { "DOUBLE SLAP": 3, "COMET PUNCH": 3, "FURY ATTACK": 3, "PIN MISSILE": 3, "FURY SWIPES": 3, "BULLET SEED": 3, "ICICLE SPEAR": 3, "ROCK BLAST": 3, "DOUBLE KICK": 2, TWINEEDLE: 2, BONEMERANG: 2, "TRIPLE KICK": 3 };

/** Moves that do what they do whoever they hit, by how much; true is as much as
 *  the user's level. */
const FIXED = { "DRAGON RAGE": 40, "SONIC BOOM": 20, "NIGHT SHADE": true, "SEISMIC TOSS": true };

const raised = (value, stage) => (stage === undefined ? value : stage >= 6 ? value * (2 + stage - 6) / 2 : value * 2 / (2 + 6 - stage));

/** One of the party, as if it were out: its own numbers, nothing raised. */
export function asFighter(mon) {
  const [, attack, defense, speed, spAttack, spDefense] = mon.stats;
  return {
    species: mon.record.species, level: mon.level, hp: mon.hp, maxHp: mon.maxHp, attack, defense, speed, spAttack, spDefense,
    types: TYPES[mon.record.species] || [], moves: mon.record.moves.filter((m) => m.id && m.pp > 0).map((m) => m.id), status: 0,
  };
}

/** What a move does on average when it hits, by the game's own formula. */
export function blow(from, to, id) {
  const move = MOVES[id];
  if (!move || NOT_THESE.has(move.n)) return 0;
  const always = FIXED[move.n];
  if (always) return against(move.t, to.types) ? (always === true ? from.level : always) : 0;
  if (move.p < 2) return 0;
  if (SHRUGS[to.ability] === move.t) return 0;
  const special = move.t >= SPECIAL;
  const a = special ? raised(from.spAttack, from.stages && from.stages[4]) : raised(from.attack, from.stages && from.stages[1]);
  const d = special ? raised(to.spDefense, to.stages && to.stages[5]) : raised(to.defense, to.stages && to.stages[2]);
  let hit = (Math.floor((2 * from.level) / 5 + 2) * move.p * a / Math.max(1, d)) / 50;
  if (!special && from.status & BURNED) hit /= 2;
  hit = (hit + 2) * (from.types.includes(move.t) ? 1.5 : 1) * against(move.t, to.types) * 0.925 * (OFTEN[move.n] || 1);
  return to.ability === THICK_FAT && (move.t === FIRE || move.t === ICE) ? hit / 2 : hit;
}

const sure = (move) => (move.a ? move.a / 100 : 1);

/**
 * The move that wins soonest: `{ id, turns }`, or null if nothing it has does
 * anything. Missing counts, and so does a turn spent getting its breath back.
 */
export function quickest(from, to, moves = from.moves) {
  let best = null;
  for (const id of moves) {
    const hit = blow(from, to, id);
    if (hit <= 0) continue;
    const move = MOVES[id];
    const turns = Math.ceil(to.hp / hit) / sure(move) * (SLOW.has(move.n) ? 2 : 1);
    if (!best || turns < best.turns - 0.05 || (turns < best.turns + 0.05 && move.pp > MOVES[best.id].pp)) best = { id, turns };
  }
  return best;
}

/** The most somebody does in a turn, taking misses and rests into account. */
export function hurts(from, to) {
  let most = 0;
  for (const id of from.moves || []) {
    if (!MOVES[id]) continue;
    most = Math.max(most, blow(from, to, id) * sure(MOVES[id]) / (SLOW.has(MOVES[id].n) ? 2 : 1));
  }
  return most;
}

/** The most somebody could do in one turn, if it lands and rolls high. */
export const worstOf = (from, to) => Math.max(0, ...(from.moves || []).map((id) => blow(from, to, id) * 1.08));

/**
 * How it goes if these two have it out.
 *
 * `left` is the share of its HP `me` would have at the end, less than nothing
 * if it would lose, and counting the free hit the other side gets at somebody
 * who has just been sent in for somebody else. `turns` is how long to win,
 * and `holds` how many hits it could take from the best of health.
 */
export function outlook(me, foe, { entering = false } = {}) {
  const best = quickest(me, foe);
  const hit = hurts(foe, me);
  const lasts = me.hp / Math.max(1, hit);
  const holds = me.maxHp / Math.max(1, hit);
  if (!best) return { turns: Infinity, hit, left: -Infinity, lasts, holds };
  const first = me.speed > foe.speed;
  const taken = hit * (Math.max(0, best.turns - (first ? 1 : 0)) + (entering ? 1 : 0));
  return { turns: best.turns, hit, left: (me.hp - taken) / me.maxHp, lasts, holds, first };
}

/**
 * One number for an outlook. Above one is a win.
 *
 * Below it, what matters is what is in the bag. LAPRAS does not beat BLASTOISE
 * and takes a fifth of its HP a turn from it, so three potions later it has;
 * CHARIZARD goes down in one, and there is no potion for that.
 */
export function promise({ left, turns, lasts, holds = lasts }, healing = false) {
  if (left > 0) return 1 + left;
  if (healing && holds > 1.8 && turns < Infinity) return 1 / (1 + turns / (holds - 1));
  return Math.min(0.3, (0.3 * lasts) / turns);
}

/** Best first: whoever is standing and how each would do against `foe`. */
export function ranked(party, foe, { entering = false, healing = false } = {}) {
  return (party || []).filter((m) => m.record && m.stats && m.hp > 0)
    .map((mon) => { const o = outlook(asFighter(mon), foe, { entering }); return { mon, ...o, score: promise(o, healing) }; })
    .sort((a, b) => b.score - a.score);
}

/**
 * Who to send in when somebody has gone down.
 *
 * Whoever would win, or could be kept going with what is in the bag. If that
 * is nobody, and the ones it depends on are down or half dead, then the least
 * of the party goes in to buy the turn it takes to put one of them right:
 * a CHARIZARD got up to half its HP and sent straight in is a REVIVE wasted.
 */
export function nextUp(party, foe, bag, healing) {
  const able = ranked(party, foe, { healing });
  if (!able.length) return null;
  const [first] = able;
  if (!healing || first.score >= 0.3) return first.mon;
  const best = [...party].sort((a, b) => b.level - a.level).slice(0, 2);
  const least = able.map((a) => a.mon).filter((m) => !best.includes(m)).sort((a, b) => a.level - b.level)[0];
  return least && (fallen(party, bag) || resting(party, bag, least)) ? least : first.mon;
}

/**
 * Plays the parts of a battle that are not "press A": `keys` is the buttons
 * for a frame while it has something to do, and null when the rest of the
 * battle code should get on with it.
 *
 * `raising` is a party member being brought up. It is sent in first, for the
 * experience, and changes places at once unless it would win comfortably.
 */
export function captain({ raising = null, items = true, most = 20 } = {}) {
  const nurse = items ? medic({ most, below: 30 }) : null;
  let moving = null;
  let facing = null;
  let moved = 0;
  let leave = false;

  /** Whether there is a potion left worth the name, for a trainer's battle. */
  const healing = (state) => items && !!state.battle && state.battle.trainer === true && stocked(state.bag) > 0;
  const tidy = (state) => state.fight && state.fight.foe && state.fight.me && state.fight.foe.hp > 0;

  return {
    get used() { return nurse ? nurse.used : 0; },
    /** Whether this one is not worth the time it would take. */
    get leave() { return leave; },
    /** What `movePicker` should go by: the quickest of what it has not been
     *  refused, or whatever it would have used when none of it does harm. */
    choose(state) {
      return (mon, foe) => {
        const moves = mon.record.moves;
        const { fight = {}, battle } = state;
        const me = battle && battle.side === 2 ? fight.beside : fight.me;
        const found = me && foe && foe.attack !== undefined ? quickest(me, foe, moves.filter((m) => m.id && m.pp > 0).map((m) => m.id)) : null;
        if (!found) return bestMove(mon, foe);
        const index = moves.findIndex((m) => m.id === found.id);
        return { index, id: found.id, power: MOVES[found.id].p, pp: moves[index].pp };
      };
    },
    keys(state, frame) {
      const { battle, fight, party } = state;
      if (!battle || !party) return null;
      // Two against two is fought and not managed: whose turn it is, who is
      // hit and who is on the list all work differently, and it is only ever
      // a pair met on the road.
      if (battle.double) return null;
      const on = beat(frame);
      const reads = party.every((m) => m.record && m.stats);

      // Asked for somebody again after somebody was sent in: they went down on
      // the way, and this is a new question. The same goes for a potion that
      // whoever it was for did not live to be given.
      if (battle.menu === "party") {
        if (moving && moving.opened && moving.shut > 60) moving = null;
        if (nurse && nurse.busy) nurse.drop();
      } else if (moving && moving.opened) moving.shut = (moving.shut || 0) + 1;

      if (moving) {
        const late = frame - moving.since > 60 * 25;
        if (battle.menu === "party") {
          moving.opened = true;
          if (late) return on ? BTN.B : 0;
          const at = reads ? slotOfMon(party, moving.who, -1) : -1;
          if (at < 0 || !state.menu || !on) return 0;
          return state.menu.slot === at ? BTN.A : state.menu.slot < at ? BTN.DOWN : BTN.UP;
        }
        if (battle.menu === "action") {
          const out = party[battle.active];
          if (!reads) return 0;
          // Done, or turned down: some foes do not let anybody leave.
          if (sameKey(out, moving.who) || (moving.opened && frame - moving.since > 60 * 6) || late) { moving = null; return null; }
          return on && !moving.opened ? cursorStep(battle.action, POKEMON) || BTN.A : 0;
        }
        if (battle.menu === "move") return on ? BTN.B : 0;
        // Between menus. If they are taking their time it is text.
        return on && frame - moving.since > 60 * 8 ? BTN.B : 0;
      }
      if (nurse && nurse.busy) return nurse.keys(state, frame);

      // Somebody has gone down and the game is asking for another.
      if (battle.menu === "party") {
        if (!reads || !fight || !fight.foe) return null;
        const next = nextUp(party, fight.foe, state.bag, healing(state));
        if (!next) return null;
        const at = slotOfMon(party, next, -1);
        if (at < 0 || !state.menu || !on) return 0;
        return state.menu.slot === at ? BTN.A : state.menu.slot < at ? BTN.DOWN : BTN.UP;
      }
      if (battle.menu !== "action" || state.screen !== "battle" || !tidy(state) || !reads) return null;

      const key = `${fight.foe.species}/${fight.foe.level}/${fight.foe.maxHp}`;
      if (key !== facing) { facing = key; moved = 0; }
      const out = party[battle.active];
      if (!out || out.hp === 0) return null;
      const now = outlook({ ...fight.me, moves: out.record.moves.filter((m) => m.id && m.pp > 0).map((m) => m.id) }, fight.foe);
      const others = ranked(party.filter((m) => !sameKey(m, out)), fight.foe, { entering: true, healing: healing(state) });
      const better = others[0];
      const learning = raising && sameKey(out, raising);
      const leaves = learning ? now.left < 0.4 || now.turns > 3.5 : now.left <= 0;
      const worth = better && (learning ? better.left > 0.05 : better.score > promise(now, healing(state)) + 0.15);
      if (learning && !battle.trainer) {
        const gives = (EXP_YIELD[fight.foe.species] || 0) * fight.foe.level / 7;
        leave = leaves ? !worth || gives / 2 < (TOGETHER - AWAY) * A_SECOND : gives < (ALONE - AWAY) * A_SECOND;
        if (leave) return null;
      }
      if (leaves && worth && moved < (learning ? 2 : 1)) {
        moved += 1;
        moving = { who: better.mon, since: frame, opened: false };
        return 0;
      }
      if (!nurse) return null;
      // One more hit does it, and it lands first or can be lived through.
      const holding = now.turns < 1.35 && (now.first || now.lasts > 1.1);
      return nurse.keys(state, frame, { holding, losing: now.left <= 0 && !(now.turns < 1.35), expect: Math.min(now.hit, out.maxHp), worst: worstOf(fight.foe, fight.me) });
    },
  };
}
