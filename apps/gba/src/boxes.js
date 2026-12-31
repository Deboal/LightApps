// boxes.js — the PC, and teaching somebody a move out of the TM CASE.
//
// Two screens where the wrong button costs something for good: RELEASE is
// three down from STORE, and a move taught is a move forgotten. So the cursor
// is read before every press of A, what is on the menu is known by whose menu
// it is, and each ends by asking the save who is in the party and what they
// know.

import { BTN } from "./buttons.js";
import { settle, tap, beat } from "./drive.js";
import { START } from "./game.js";
import { backToOverworld, centresOf, choose, cursorTo, face, goSafely, goTo, hearOut, pressUntil } from "./journey.js";
import { learnKeys, moveToSpare } from "./prompts.js";
import { MOVES, moveName } from "./moves.js";
import { slotOfMon } from "./recovery.js";
import { SPECIES, canLearn } from "./wild.js";

const WITHDRAW = 0;
const DEPOSIT = 1;
const IN_BOX = 0;
const IN_PARTY = 1;
const TITLE = 2;
const COLUMNS = 6;
const BOXES = 14;
const HM_SURF = 341;
const HM_STRENGTH = 342;
const STRENGTH = MOVES.findIndex((m) => m.n === "STRENGTH");

const knows = (mon, id) => !!mon.record && mon.record.moves.some((m) => m.id === id);
const FIELD = ["CUT", "FLY", "SURF", "STRENGTH", "FLASH", "ROCK SMASH", "WATERFALL"].map((n) => MOVES.findIndex((m) => m.n === n));

/** Walk to the nearest PC, turn it on, and get as far as its first menu. */
function* turnOn(world) {
  const there = yield* goSafely(world, centresOf(world));
  if (!there.ok) return { ...there, reason: `could not get to a PC: ${there.reason}` };
  const { map } = (yield* settle(60)).position;
  const centre = world.centreInside(map.mapGroup, map.mapNum);
  if (!centre || !centre.pc) return { ok: false, reason: "there is no PC here" };
  const [x, y] = centre.pc;
  const stood = yield* goTo(world, { mapGroup: map.mapGroup, mapNum: map.mapNum, x, y: y + 1 }, { hops: 6 });
  if (!stood.ok) return stood;
  yield* face(1);
  // Whose PC, and the first is the one with Pokémon in it.
  const which = yield* pressUntil(["choose"]);
  if (!which.ok) return { ok: false, reason: "the PC did not come on" };
  const first = yield* choose(0);
  if (!first.ok) return first;
  return yield* pressUntil(["pcMenu"]);
}

/** B out of whatever part of the PC is up. It asks whether to carry on, and B
 *  is no to that as well. */
function* turnOff() {
  for (let i = 0; i < 60 * 40; i++) {
    const state = yield beat(i, { on: 4, cycle: 30 }) ? BTN.B : 0;
    if (state.screen === "overworld" && state.fieldLocked === false && !(state.waiting && state.waiting.for)) return { ok: true };
  }
  return { ok: false, reason: "could not get out of the PC" };
}

/** Into WITHDRAW or DEPOSIT, and wait for the screen to be listening. */
function* enter(row) {
  const on = yield* cursorTo(row);
  if (!on.ok) return on;
  let state = on.state;
  for (let i = 0; i < 8 && state.waiting && state.waiting.for === "pcMenu"; i++) state = yield* tap(BTN.A, { then: 40 });
  for (let i = 0; i < 600; i++) {
    state = yield 0;
    if (state.waiting && state.waiting.for === "box") return { ok: true, state: yield* settle(50) };
  }
  return { ok: false, reason: "the boxes did not open" };
}

/** Pick whoever is under the cursor, and take the first thing on their menu,
 *  which is STORE for the party and WITHDRAW for a box. */
function* take() {
  let state = yield* settle(4);
  for (let i = 0; i < 6 && state.waiting && state.waiting.for === "box"; i++) state = yield* tap(BTN.A, { then: 40 });
  if (!state.waiting || state.waiting.for !== "boxMon") return { ok: false, reason: "nobody was picked up in the PC" };
  state = yield* settle(30);
  const first = yield* cursorTo(0);
  if (!first.ok) return first;
  for (let i = 0; i < 6 && state.waiting && state.waiting.for === "boxMon"; i++) state = yield* tap(BTN.A, { then: 40 });
  return { ok: true };
}

/**
 * Put a party member in the PC.
 *
 * Judged by the boxes. While the PC is open the game leaves its count of the
 * party alone, so with one gone the party does not read at all -- and asking
 * it "has it worked yet?" once put three of them away, one after another.
 */
function* store(slot) {
  const many = (yield* settle(4)).storage.mons.length;
  const open = yield* enter(DEPOSIT);
  if (!open.ok) return open;
  let { state } = open;
  for (let i = 0; i < 12 && !(state.storage.area === IN_PARTY && state.storage.position === slot); i++) {
    state = yield* tap(state.storage.position < slot ? BTN.DOWN : BTN.UP, { then: 24 });
  }
  if (state.storage.area !== IN_PARTY || state.storage.position !== slot) return { ok: false, reason: "could not point at who to put away" };
  const taken = yield* take();
  if (!taken.ok) return taken;
  // Which box: whichever it suggests, and along one each time it is full.
  for (let box = 0; box < BOXES; box++) {
    state = yield* settle(30);
    // Only ever pressed at the question it answers.
    if (!state.waiting || state.waiting.for !== "whichBox") break;
    yield* tap(BTN.A, { then: 20 });
    for (let i = 0; i < 180; i++) {
      state = yield 0;
      if (state.storage.mons.length === many + 1) return { ok: true };
    }
    if (!state.waiting || state.waiting.for !== "whichBox") break;
    yield* tap(BTN.B, { then: 30 }); // "the box is full"
    yield* tap(BTN.RIGHT, { then: 30 });
  }
  if ((yield* settle(10)).storage.mons.length === many + 1) return { ok: true };
  return { ok: false, reason: "every box is full" };
}

/** Take somebody out of a box. */
function* fetch({ box, slot }) {
  const many = (yield* settle(4)).storage.mons.length;
  const open = yield* enter(WITHDRAW);
  if (!open.ok) return open;
  let { state } = open;
  for (let i = 0; i < 80; i++) {
    const { area, position, box: at } = state.storage;
    if (at === box && area === IN_BOX && position === slot) break;
    let key;
    if (at !== box) key = area !== TITLE ? BTN.UP : (box - at + BOXES) % BOXES <= BOXES / 2 ? BTN.RIGHT : BTN.LEFT;
    else if (area === TITLE) key = BTN.DOWN;
    else if (area !== IN_BOX) key = BTN.UP;
    else if (((position / COLUMNS) | 0) !== ((slot / COLUMNS) | 0)) key = position < slot ? BTN.DOWN : BTN.UP;
    else key = position < slot ? BTN.RIGHT : BTN.LEFT;
    // Another box slides in, which takes longer than a step does.
    state = yield* tap(key, { then: at !== box && area === TITLE ? 70 : 24 });
  }
  if (state.storage.box !== box || state.storage.area !== IN_BOX || state.storage.position !== slot) return { ok: false, reason: "could not point at who to take out" };
  const taken = yield* take();
  if (!taken.ok) return taken;
  for (let i = 0; i < 600; i++) {
    state = yield 0;
    if (state.storage.mons.length === many - 1) return { ok: true };
  }
  return { ok: false, reason: "nobody came out of the PC" };
}

/** Who to leave behind to make room: the lowest level that knows no field
 *  move, since one of those may be the only way home. */
export function spare(party) {
  let best = -1;
  party.forEach((mon, i) => {
    if (!mon.record || FIELD.some((id) => knows(mon, id))) return;
    if (best < 0 || mon.level < party[best].level) best = i;
  });
  return best;
}

/** Bring somebody out of the PC into the party, and say who made way. */
export function* bringIn(world, species) {
  const start = yield* settle(6);
  const who = start.storage && start.storage.mons.find((m) => m.species === species);
  if (!who) return { ok: false, reason: `there is no ${SPECIES[species]} in the PC` };
  const on = yield* turnOn(world);
  if (!on.ok) { yield* turnOff(); return on; }
  let left = null;
  const { party } = yield* settle(6);
  if (party.length === 6) {
    const slot = spare(party);
    if (slot < 0) { yield* turnOff(); return { ok: false, final: true, reason: "everybody in the party knows a field move, so nobody was put away" }; }
    left = party[slot].name;
    const away = yield* store(slot);
    if (!away.ok) { yield* turnOff(); return away; }
    // Back to the first menu: B, and no to carrying on.
    for (let i = 0; i < 60 * 20; i++) {
      const state = yield beat(i, { on: 4, cycle: 30 }) ? BTN.B : 0;
      if (state.waiting && state.waiting.for === "pcMenu") break;
    }
    yield* settle(40);
  }
  // Where they are may have moved: whoever was put away took a place.
  const now = (yield* settle(6)).storage.mons.find((m) => m.species === species);
  const out = now ? yield* fetch(now) : { ok: false, reason: "they were not in the PC after all" };
  const off = yield* turnOff();
  if (!out.ok) return out;
  if (!off.ok) return off;
  return { ok: true, left };
}

/**
 * Teach a move from the TM CASE, giving up whatever is least use in a fight.
 *
 * Judged by the record: the move is in it or it is not.
 */
export function* teach(atlas, machine, move, mon, spareAt = -1) {
  const bail = function* (reason) { yield* backToOverworld(); return { ok: false, reason }; };
  yield* settle(60);
  let state = yield* tap(BTN.START, { then: 50 });
  const entry = (state.startMenu || []).indexOf(START.BAG);
  if (entry < 0) return yield* bail("the START menu has no BAG in it");
  const on = yield* cursorTo(entry);
  if (!on.ok) return yield* bail(on.reason);
  yield* tap(BTN.A, { then: 60 });
  for (let i = 0; i < 240 && state.screen !== "bag"; i++) state = yield 0;
  state = yield* settle(30);
  for (let i = 0; i < 4 && state.bag.pocket !== 1; i++) state = yield* tap(state.bag.pocket < 1 ? BTN.RIGHT : BTN.LEFT, { then: 40 });
  const row = state.bag.keys.findIndex((i) => atlas.itemName(i.id) === "TM CASE");
  if (row < 0) return yield* bail("there is no TM CASE");
  for (let i = 0; i < 40 && state.bag.row !== row; i++) state = yield* tap(state.bag.row < row ? BTN.DOWN : BTN.UP, { then: 12 });
  if (state.bag.pocket !== 1 || state.bag.row !== row) return yield* bail("could not find the TM CASE");
  yield* tap(BTN.A, { then: 40 });
  const use = yield* cursorTo(0);
  if (!use.ok) return yield* bail(use.reason);
  yield* tap(BTN.A, { then: 40 });
  for (let i = 0; i < 400 && !(state.waiting && state.waiting.for === "machines"); i++) state = yield 0;
  state = yield* settle(40);
  const at = state.bag.machines.findIndex((i) => i.id === machine);
  if (at < 0) return yield* bail(`there is no ${atlas.itemName(machine)}`);
  for (let i = 0; i < 80 && state.machineRow !== at; i++) state = yield* tap(state.machineRow < at ? BTN.DOWN : BTN.UP, { then: 14 });
  if (state.machineRow !== at) return yield* bail("could not find it in the TM CASE");
  for (let i = 0; i < 6 && state.waiting && state.waiting.for === "machines"; i++) state = yield* tap(BTN.A, { then: 30 });
  const first = yield* cursorTo(0);
  if (!first.ok) return yield* bail(first.reason);
  // USE, "it contained SURF", "teach it?" -- and then who.
  const asked = yield* pressUntil(["chooseMon"], { limit: 1200 });
  if (!asked.ok) return yield* bail("it never asked who to teach");
  state = asked.state;
  const slot = slotOfMon(state.party, mon, -1);
  if (slot < 0) return yield* bail(`${mon.name} is not in the party`);
  const old = state.party[slot].record.moves;
  const full = old.filter((m) => m.id).length === 4;
  for (let i = 0; i < 10 && state.menu.slot !== slot; i++) state = yield* tap(state.menu.slot < slot ? BTN.DOWN : BTN.UP, { then: 20 });
  if (state.menu.slot !== slot) return yield* bail("could not choose the Pokémon");
  for (let i = 0; i < 6 && state.waiting && state.waiting.for === "chooseMon"; i++) state = yield* tap(BTN.A, { then: 24 });
  let quiet = 0;
  for (let i = 0; i < 60 * 60 && quiet < 30; i++) {
    const down = beat(i, { on: 4, cycle: 24 });
    const answer = learnKeys(state, down, { must: true, spare: spareAt });
    state = yield answer !== null ? answer : down ? BTN.B : 0;
    quiet = state.screen === "overworld" && state.fieldLocked === false ? quiet + 1 : 0;
  }
  if (quiet < 30) return yield* bail("the TM CASE would not close");
  yield* hearOut();
  state = yield* settle(10);
  const now = state.party[slotOfMon(state.party, mon, slot)];
  if (!now || !knows(now, move)) return { ok: false, reason: `${mon.name} did not learn ${moveName(move)}` };
  return { ok: true, gave: full ? moveName(old[spareAt >= 0 ? spareAt : moveToSpare(old)].id) : null };
}

/**
 * Who could push a boulder. Somebody who already can, then whoever has least
 * to lose by it, which is the lowest level that can be taught.
 */
export function pusherFor(state) {
  const party = (state.party || []).filter((m) => m.record);
  const able = party.find((m) => knows(m, STRENGTH));
  if (able) return { mon: able, ready: true };
  const low = (all) => all.slice().sort((a, b) => a.level - b.level)[0];
  const mine = low(party.filter((m) => canLearn(m.record.species, HM_STRENGTH)));
  if (mine) return { mon: mine };
  const stored = ((state.storage && state.storage.mons) || []).find((m) => canLearn(m.species, HM_STRENGTH));
  return stored ? { species: stored.species } : null;
}

/**
 * Who could carry the player over water, and what it would take.
 *
 * Somebody who already can, then somebody in the party who could be taught,
 * then the same in the PC. LAPRAS for preference: it is the one the game
 * gives away for this, and teaching a fighter costs it a move.
 */
export function surferFor(state) {
  const party = (state.party || []).filter((m) => m.record);
  const surf = MOVES.findIndex((m) => m.n === "SURF");
  const lapras = SPECIES.indexOf("LAPRAS");
  const first = (all) => all.find((m) => (m.record ? m.record.species : m.species) === lapras) || all[0] || null;
  const able = party.find((m) => knows(m, surf));
  if (able) return { mon: able, ready: true };
  const strongest = Math.max(0, ...party.map((m) => m.level));
  const mine = first(party.filter((m) => canLearn(m.record.species, HM_SURF) && (m.record.species === lapras || m.level < strongest)));
  if (mine) return { mon: mine };
  const stored = first(((state.storage && state.storage.mons) || []).filter((m) => canLearn(m.species, HM_SURF)));
  return stored ? { species: stored.species } : null;
}
