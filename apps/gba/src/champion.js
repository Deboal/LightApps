// champion.js — the Pokémon League: getting ready for it, and the five rooms.
//
// Each door locks behind the player and there is no nurse until the end, so
// this is the one place where what happened in the last battle is still there
// in the next. What there is instead is a shop outside, a bag, and a moment
// between one room and the next to see to everybody. The game is marked in
// every room before anybody is spoken to.

import { BTN } from "./buttons.js";
import { approach, countOf, provision, ready, seeThrough, useItem } from "./actions.js";
import { teach } from "./boxes.js";
import { asFighter, outlook, ranked } from "./captain.js";
import { hold, settle } from "./drive.js";
import { goSafely, goTo, leadWith, throughBattle } from "./journey.js";
import { CHAMPIONS, FOUR } from "./league.js";
import { bestLesson, likely, trade } from "./lessons.js";
import { potionFor } from "./medicine.js";
import { moveName } from "./moves.js";
import { raise } from "./raise.js";
import { slotOfMon } from "./recovery.js";

const FIRST_POKEMON = 0x4031;
const ROOMS = ["LoreleisRoom", "BrunosRoom", "AgathasRoom", "LancesRoom", "ChampionsRoom"].map((n) => `PokemonLeague_${n}`);
const NAMES = ["Lorelei", "Bruno", "Agatha", "Lance", "the Champion"];
const BEATEN = [0x4b8, 0x4b9, 0x4ba, 0x4bb, 0x4bc];
/** Where each of them stands, and the tile under the door beyond. */
const STANDS = [[6, 5], [6, 5], [6, 5], [6, 8]];
const DOORS = [[6, 3], [6, 3], [6, 3], [6, 6]];
const REVIVE = 24;
const FULL_RESTORE = 19;

/** How strong a team has to be before it is worth knocking on the door. */
const LEADER = 60;
const PARTNER = 44;

const foe = ([species, level, moves]) => ({ ...likely(species, level), moves });
/** The five teams, for this save. */
export const teams = (state) => [...FOUR, CHAMPIONS[state && state.var ? Math.min(2, state.var(FIRST_POKEMON)) : 2]].map((t) => t.map(foe));

const byLevel = (party) => [...(party || [])].filter((m) => m.record).sort((a, b) => b.level - a.level);

/** Whether the two who will do the fighting are up to it. */
export const readyForLeague = (state) => {
  const [first, second] = byLevel(state.party);
  return !!second && first.level >= LEADER && second.level >= PARTNER;
};

/**
 * Who to bring up beside the strongest: whoever, grown to match, would beat
 * most of what the strongest would not.
 */
export function partnerFor(party, foes) {
  const [first, ...rest] = byLevel(party);
  if (!first || !rest.length) return null;
  const strong = { ...asFighter(first), hp: first.maxHp };
  const hard = foes.filter((f) => outlook(strong, f).left < 0.35);
  let best = null;
  for (const mon of rest) {
    const grown = { ...likely(mon.record.species, Math.max(50, mon.level)), moves: mon.record.moves.map((m) => m.id).filter(Boolean) };
    const score = hard.reduce((n, f) => n + Math.max(-0.2, Math.min(1, outlook(grown, f).left)), 0) + mon.level / 200;
    if (!best || score > best.score) best = { mon, score };
  }
  return best.mon;
}

/** Teach the ones who will be fighting what is worth teaching them. */
function* study(atlas, foes, pupils, told) {
  for (let n = 0; n < 5; n++) {
    const state = yield* settle(10);
    const now = pupils.map((p) => state.party[slotOfMon(state.party, p, -1)]).filter(Boolean);
    const lesson = bestLesson({ ...state, party: now }, foes, { few: now.length });
    if (!lesson) return { ok: true };
    const done = yield* teach(atlas, lesson.item, lesson.move, lesson.mon, lesson.at);
    if (!done.ok) return done;
    told.push(`${lesson.mon.name} learned ${moveName(lesson.move)}${done.gave ? ` in place of ${done.gave}` : ""}.`);
  }
  return { ok: true };
}

/** Teach the two who will be doing the fighting from now on. */
export function* lessons(atlas) {
  const told = [];
  const state = yield* settle(10);
  const foes = teams(state);
  const pupils = [byLevel(state.party)[0], partnerFor(state.party, foes.flat())].filter(Boolean);
  const out = yield* study(atlas, foes, pupils, told);
  return out.ok ? { ok: true, reason: told.join(" ") } : out;
}

/** Get a team ready: machines, then levels. */
export function* prepareTeam(world, atlas, { leader = LEADER, partner = PARTNER } = {}) {
  const told = [];
  const state = yield* settle(10);
  const foes = teams(state);
  const [first] = byLevel(state.party);
  const second = partnerFor(state.party, foes.flat());
  if (!second) return { ok: false, final: true, reason: "one Pokémon is not a team" };
  const taught = yield* study(atlas, foes, [first, second], told);
  if (!taught.ok) return taught;
  const learning = (mon, move) => {
    const deal = trade(mon, move, foes);
    if (!deal || deal.gain < 1.1) return -1;
    const gave = mon.record.moves[deal.at];
    const line = `${mon.name} learned ${moveName(move)}${gave ? ` in place of ${moveName(gave.id)}` : ""}.`;
    if (!told.includes(line)) told.push(line);
    return deal.at;
  };
  for (const [mon, level] of [[second, partner], [first, leader]]) {
    const up = yield* raise(world, mon, level, { learning });
    if (!up.ok) return up;
    told.push(up.reason);
  }
  return { ok: true, reason: told.join(" ") };
}

/** What five battles with no nurse between them want, and how much of the
 *  money may go on it. There is nothing after this to have saved it for. */
const FOR_THE_LEAGUE = [[REVIVE, 10], [FULL_RESTORE, 28]];
const PURSE = 0.9;

/** Between one room and the next: up with whoever is down, and then the rest. */
function* patchUp(atlas) {
  for (let n = 0; n < 10; n++) {
    const { party, bag } = yield* settle(10);
    if (!party || party.some((m) => !m.record) || !bag) continue;
    const best = byLevel(party).slice(0, 2);
    const down = best.find((m) => m.hp === 0);
    if (down && countOf({ bag }, REVIVE)) {
      const up = yield* useItem(atlas, REVIVE, slotOfMon(party, down, 0));
      if (!up.ok) return up;
      continue;
    }
    const hurt = best.find((m) => m.hp > 0 && m.hp < m.maxHp * 0.7);
    const potion = hurt && potionFor(bag, hurt, 1);
    if (!potion) return { ok: true };
    const given = yield* useItem(atlas, potion, slotOfMon(party, hurt, 0));
    if (!given.ok) return given;
  }
  return { ok: true };
}

/** Everybody seen to, the right one in front, and the game marked. */
function* brace(atlas, team, stage, checkpoint) {
  const well = yield* patchUp(atlas);
  if (!well.ok) return well;
  const state = yield* settle(10);
  const [first] = ranked(state.party, team[0]);
  if (first) { const led = yield* leadWith(first.mon); if (!led.ok) return led; }
  if (checkpoint) checkpoint(yield* settle(30), { stage });
  return { ok: true };
}

/** Wait out a door closing or a walk the game does by itself. */
function* free() {
  let quiet = 0;
  for (let i = 0; i < 60 * 25 && quiet < 30; i++) {
    const state = yield 0;
    if (state.inBattle) return state;
    quiet = state.position && state.fieldLocked === false && state.screen === "overworld" ? quiet + 1 : 0;
  }
  return yield* settle(4);
}

const LOST = (who) => (out) => ({ ...out, reason: out.lost ? `${who} won` : out.reason });

/**
 * The five of them, from wherever in it the player is standing.
 *
 * It ends the moment the Champion is beaten, with the Champion still talking.
 * What comes after is the ending, and the game writes the save by itself on
 * the way: whoever is playing should be there for the one and asked about the
 * other.
 */
export function* league(world, atlas, checkpoint) {
  const place = (name) => { const m = world.meta.maps.find((o) => o.name === name); return { mapGroup: m.g, mapNum: m.n }; };
  const rooms = ROOMS.map(place);
  const within = (s) => (s.position ? rooms.findIndex((r) => r.mapNum === s.position.map.mapNum && r.mapGroup === s.position.map.mapGroup) : -1);
  let state = yield* settle(10);
  const five = teams(state);
  let room = within(state);
  if (room < 0) {
    const stocked = yield* provision(world, atlas, FOR_THE_LEAGUE, PURSE);
    if (!stocked.ok) return stocked;
    const well = yield* ready(world);
    if (!well.ok) return well;
    if (checkpoint) checkpoint(yield* settle(30), { stage: "outside", outer: true });
    const gone = yield* goSafely(world, rooms[0]);
    if (!gone.ok) return gone;
    room = 0;
  }
  for (; room < 4; room++) {
    const beaten = (s) => s.flag(BEATEN[room]);
    state = yield* free();
    for (let attempt = 0; attempt < 3 && !beaten(yield* settle(6)); attempt++) {
      const set = yield* brace(atlas, five[room], room, checkpoint);
      if (!set.ok) return set;
      const [x, y] = STANDS[room];
      const met = yield* approach(world, { ...rooms[room], x, y, kind: "person", done: beaten });
      if (!met.ok) return met;
      const out = yield* seeThrough();
      if (!out.ok) return LOST(NAMES[room])(out);
    }
    if (!beaten(yield* settle(10))) return { ok: false, reason: `${NAMES[room]} did not want to fight` };
    // The last of them starts as soon as the door is gone through.
    if (room === 3) { const set = yield* brace(atlas, five[4], 4, checkpoint); if (!set.ok) return set; }
    const [dx, dy] = DOORS[room];
    const door = yield* goTo(world, { ...rooms[room], x: dx, y: dy }, { hops: 8 });
    if (!door.ok) return door;
    for (let i = 0; i < 20 && within(state) !== room + 1; i++) { yield* hold(BTN.UP, 30); state = yield* settle(30); }
    if (within(state) !== room + 1) return { ok: false, reason: `the door behind ${NAMES[room]} did not open` };
  }
  // The words, the battle, and not a button more.
  const out = yield* lastWords();
  if (!out.ok) return LOST(NAMES[4])(out);
  return (yield* settle(10)).flag(BEATEN[4])
    ? { ok: true, reason: "Beat the Elite Four and the Champion! The Hall of Fame is yours to walk into: press A. The game saves itself there." }
    : { ok: false, reason: "the Champion did not want to fight" };
}

/** The Champion's room: hear them out, fight, and stop. */
function* lastWords() {
  for (let i = 0; i < 60 * 60 * 3; i++) {
    const state = yield i % 24 < 4 ? BTN.B : 0;
    if (state.flag(BEATEN[4])) return { ok: true };
    if (state.inBattle) {
      const out = yield* throughBattle({ potions: true });
      if (!out.ok) return out;
      // The flag comes a moment after the battle does, and nothing is
      // pressed until it has.
      for (let n = 0; n < 240; n++) if ((yield 0).flag(BEATEN[4])) return { ok: true };
    }
  }
  return { ok: true };
}
