// actions.js — doing things to the world, as opposed to walking about in it.
//
// Picking things up, shopping, using what is in the bag, and going up to
// somebody for a fight. The rule is journey.js's rule -- press towards a
// state, look, move on only when the game agrees -- and one more, because
// these spend money and use things up: every one of them ends by asking the
// save whether it happened. The text on screen saying so is not evidence.

import { BTN } from "./buttons.js";
import { tap, settle, beat } from "./drive.js";
import { START } from "./game.js";
import { backToOverworld, cursorTo, face, goSafely, goTo, healInside, centresOf, hearOut, leadWith, throughBattle } from "./journey.js";
import { learnKeys } from "./prompts.js";
import { champion, strongest } from "./matchup.js";
import { WORTH_BUYING, potionFor, stocked } from "./medicine.js";
import { spent } from "./policy.js";

const STEP = [[0, 1], [0, -1], [-1, 0], [1, 0]];

const plain = (s) => String(s || "").toUpperCase().replace(/É/g, "E").replace(/[^A-Z0-9]/g, "");

/** An item id from however somebody wrote its name, plural or not; 0 if none. */
export function itemOf(atlas, name) {
  const want = plain(name);
  if (!want) return 0;
  const find = (w) => atlas.data.items.findIndex((i) => i && plain(i[0]) === w);
  for (const w of [want, want.replace(/S$/, ""), want.replace(/IES$/, "Y")]) {
    const id = find(w);
    if (id > 0) return id;
  }
  // "TM19 GIGA DRAIN", or either half of it.
  for (const [id, move] of Object.entries(atlas.data.tms)) {
    if (want === plain(move) || want === plain(atlas.itemName(id)) + plain(move)) return Number(id);
  }
  return 0;
}

/** How many of an item are in the bag, in the pockets that can be read. */
export function countOf(state, id) {
  if (!state || !state.bag) return null;
  const held = [...state.bag.items, ...state.bag.balls, ...(state.bag.keys || [])].find((i) => i.id === id);
  return held ? held.count : 0;
}

/** Look at the bag until it reads the same twice, a moment apart. */
function* steadyCount(id) {
  let last = null;
  for (let i = 0; i < 12; i++) {
    const now = countOf(yield* settle(6), id);
    if (now !== null && now === last) return now;
    last = now;
  }
  return last;
}

/** Where somebody or something can be spoken to from, and which way to look.
 *  People are looked for where they are now. */
function standsOf(world, state, thing) {
  const live = (state.objects || []).find((o) => !o.player && o.homeX === thing.x && o.homeY === thing.y &&
    o.mapGroup === thing.mapGroup && o.mapNum === thing.mapNum);
  const at = live || thing;
  const grid = world.gridOf(thing.mapGroup, thing.mapNum);
  const stands = [];
  STEP.forEach(([dx, dy], d) => {
    const back = d ^ 1; // standing on that side means facing the other way
    const near = { mapGroup: thing.mapGroup, mapNum: thing.mapNum, x: at.x + dx, y: at.y + dy, look: back };
    if (grid.at(near.x, near.y)) stands.push(near);
    else if (thing.kind === "shop" && grid.at(at.x + dx * 2, at.y + dy * 2)) stands.push({ ...near, x: at.x + dx * 2, y: at.y + dy * 2 });
  });
  return stands;
}

/**
 * Go and stand where something can be spoken to, face it, and press A.
 *
 * `thing` is a row from the survey. People are looked for where they are
 * standing now, since a trainer who has already walked up to somebody is not
 * where the map put them. Shopkeepers are talked to across the counter: two
 * tiles away with something solid between, which is the game's own rule.
 */
export function* approach(world, thing) {
  // Twice before a spot is given up on. There is often only one -- nobody can
  // stand anywhere but in front of ERIKA -- and a press that landed a frame
  // early is not a reason to call off a Gym.
  const spurned = new Map();
  for (let attempt = 0; attempt < 8; attempt++) {
    let state = yield* settle(4);
    if (state.inBattle) return { ok: true, battle: true };
    const stands = standsOf(world, state, thing);
    const open = stands.filter((s) => (spurned.get(`${s.x},${s.y}`) || 0) < 2);
    if (!open.length) return { ok: false, reason: stands.length ? "nothing happened when it was spoken to" : "there is nowhere to stand to reach it" };
    const walked = yield* goSafely(world, open, { until: thing.done });
    if (walked.stopped) return { ok: true, already: true };
    if (!walked.ok) return walked;
    const here = walked.target || walked.at;
    const stand = open.find((s) => s.x === here.x && s.y === here.y);
    if (!stand) continue;
    yield* face(stand.look);
    yield* tap(BTN.A, { press: 4, then: 2 });
    for (let i = 0; i < 50; i++) {
      state = yield 0;
      if (state.inBattle) return { ok: true, battle: true };
      if (state.fieldLocked === true) return { ok: true };
    }
    const key = `${stand.x},${stand.y}`;
    spurned.set(key, (spurned.get(key) || 0) + 1);
    yield* settle(20);
  }
  return { ok: false, reason: "nothing happened when it was spoken to" };
}

/**
 * Whatever has been started, to the end of it: talk, a battle, more talk.
 *
 * Quiet for half a second is the end, not the first frame with the controls
 * back. A scripted battle has a gap before it, and the flag that says a
 * SNORLAX has gone is set before anybody has thrown a punch.
 */
export function* seeThrough() {
  for (let i = 0; i < 8; i++) {
    let state = yield* settle(4);
    if (state.inBattle) {
      const out = yield* throughBattle({ potions: true });
      if (!out.ok) return out;
    }
    const said = yield* hearOut();
    if (!said.ok) return said;
    let quiet = 0;
    for (; quiet < 30; quiet++) { state = yield 0; if (state.inBattle || state.fieldLocked === true) break; }
    if (quiet === 30) return { ok: true };
  }
  return { ok: false, reason: "it would not come to an end" };
}

/**
 * Go up to something, hear it out, and be sure it changed the save.
 *
 * Somebody else may speak first: a ROCKET who sees the player reach Mr. Fuji
 * locks the controls exactly as Mr. Fuji would. So a battle in the middle is
 * fought, and if the save has not changed the first press was not heard.
 */
export function* speak(world, thing, done) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const met = yield* approach(world, { ...thing, done });
    if (!met.ok) return met;
    const out = yield* seeThrough();
    if (!out.ok) return out;
    let sure = 0;
    for (let i = 0; i < 40 && sure < 3; i++) sure = done(yield* settle(3)) ? sure + 1 : 0;
    if (sure >= 3) return { ok: true };
  }
  return { ok: false, reason: "nothing came of it" };
}

/** Pick up one thing, off the ground or out from under it. */
export function* pickUp(world, thing) {
  const out = yield* speak(world, thing, (state) => !!state.flag && state.flag(thing.hide));
  return out.reason === "nothing came of it" ? { ok: false, reason: "it is still there. The bag may be full" } : out;
}

/**
 * Pick up things until there are `count`, or none left that fit.
 *
 * `choose(survey)` lists the candidates, nearest first, and is asked again
 * after each, since getting one can open the way to the next.
 */
export function* collect(world, atlas, choose, count) {
  const skipped = new Set();
  const got = [];
  let why = null;
  while (got.length < count) {
    const state = yield* settle(10);
    if (state.inBattle) { const out = yield* throughBattle(); if (!out.ok) return out; continue; }
    const survey = atlas.survey(state, world);
    const next = survey && choose(survey).find((t) => !skipped.has(t.hide));
    if (!next) break;
    const out = yield* pickUp(world, next);
    if (out.lost) return out;
    if (out.ok) got.push(atlas.describeItem(next.item) || "coins");
    else why = `could not pick up the ${atlas.describeItem(next.item)}: ${out.reason}`;
    skipped.add(next.hide);
  }
  if (!got.length) return { ok: false, reason: why || "there is nothing like that left to pick up where you can walk", unreachable: !why };
  return { ok: true, got, reason: `Picked up ${got.join(", ")}.` };
}

/** Hold until the game is waiting for one of these, pressing `key` meanwhile. */
function* awaitMenu(names, { key = 0, limit = 400 } = {}) {
  let state = null;
  for (let i = 0; i < limit; i++) {
    state = yield key && beat(i, { on: 4, cycle: 24 }) ? key : 0;
    if (state.waiting && names.includes(state.waiting.for)) return { ok: true, state: yield* settle(8) };
  }
  return { ok: false, reason: `the game never asked (${names.join(" or ")})` };
}

/** Leave a shop, from any depth of it. B is "back" at every one. */
function* leaveShop() {
  for (let i = 0; i < 60 * 20; i++) {
    const state = yield beat(i, { on: 4, cycle: 24 }) ? BTN.B : 0;
    if (state.screen === "overworld" && state.fieldLocked === false && !(state.waiting && state.waiting.for)) return { ok: true };
  }
  return { ok: false, reason: "could not get back out of the shop" };
}

/**
 * Buy something from the nearest shop that sells it.
 *
 * The number is walked to and read back before it is agreed to, and the
 * purchase is judged by the bag.
 */
export function* buy(world, atlas, id, count) {
  const name = atlas.itemName(id);
  const price = atlas.data.items[id][1];
  let state = yield* settle(6);
  const survey = atlas.survey(state, world);
  const shops = survey.found.filter((t) => t.kind === "shop" && t.status === "open" && t.steps >= 0 && t.sells.includes(id)).sort((a, b) => a.steps - b.steps);
  if (!shops.length) return { ok: false, unreachable: true, reason: `no shop you can walk to sells ${name}` };
  const money = state.bag ? state.bag.money : 0;
  if (money < price * count) {
    return { ok: false, final: true, reason: `${count} × ${name} costs ₽${(price * count).toLocaleString()} and there is only ₽${money.toLocaleString()}` };
  }
  const had = yield* steadyCount(id);

  const met = yield* approach(world, shops[0]);
  if (!met.ok) return met;
  // B hurries the greeting. It would also leave the menu, so it stops being
  // pressed the moment the menu is there.
  const greeted = yield* awaitMenu(["shopMenu"], { key: BTN.B });
  if (!greeted.ok) { yield* hearOut(); return { ok: false, reason: `the shopkeeper did not offer to sell: ${greeted.reason}` }; }

  let left = count;
  const onBuy = yield* cursorTo(0);
  if (!onBuy.ok) { yield* leaveShop(); return onBuy; }
  yield* tap(BTN.A, { then: 20 });
  while (left > 0) {
    const list = yield* awaitMenu(["shopList"]);
    if (!list.ok) { yield* leaveShop(); return list; }
    const row = shops[0].sells.indexOf(id);
    state = yield* settle(20);
    for (let i = 0; i < 60 && state.shopRow !== row; i++) state = yield* tap(state.shopRow < row ? BTN.DOWN : BTN.UP, { then: 14 });
    if (state.shopRow !== row) { yield* leaveShop(); return { ok: false, reason: `could not find ${name} on the shelf` }; }
    // As with choosing a Pokémon: pressed until the list stops listening,
    // because it drops whatever arrives while it is fading in.
    for (let i = 0; i < 6 && state.waiting && state.waiting.for === "shopList"; i++) state = yield* tap(BTN.A, { then: 20 });
    // Text first, then the number.
    const asked = yield* awaitMenu(["howMany"]);
    if (!asked.ok) { yield* leaveShop(); return asked; }
    const now = Math.min(left, 99);
    state = asked.state;
    for (let i = 0; i < 40 && state.waiting.count !== now; i++) {
      const off = now - state.waiting.count;
      state = yield* tap(off >= 10 ? BTN.RIGHT : off > 0 ? BTN.UP : off <= -10 ? BTN.LEFT : BTN.DOWN, { press: 3, then: 10 });
    }
    if (!state.waiting || state.waiting.count !== now) { yield* leaveShop(); return { ok: false, reason: `could not set the number to ${now}` }; }
    yield* tap(BTN.A, { then: 60 });
    // "That will be ₽600." YES is under the cursor, and the item and the
    // number have both just been read, so this is an informed yes.
    for (let i = 0; i < 60 * 8; i++) {
      state = yield beat(i, { on: 4, cycle: 30 }) ? BTN.A : 0;
      if (state.waiting && state.waiting.for === "shopList") break;
    }
    left -= now;
  }
  const out = yield* leaveShop();
  if (!out.ok) return out;
  yield* hearOut();
  const have = yield* steadyCount(id);
  if (have - had !== count) return { ok: false, reason: `meant to buy ${count} ${name} and the bag has ${have - had} more` };
  return { ok: true, reason: `Bought ${count} × ${name} for ₽${(price * count).toLocaleString()}.` };
}

const REVIVE = 24;
const HYPER_POTION = 21;

/**
 * Fill the bag for somewhere with no nurse in it: `list` is `[item, how many
 * to have]`, in order of how much each is wanted, and `share` is how much of
 * the money may go. What cannot be had is gone without.
 */
export function* provision(world, atlas, list, share) {
  let { bag } = yield* settle(10);
  let purse = bag ? bag.money * share : 0;
  const got = [];
  for (const [id, want] of list) {
    const price = atlas.data.items[id][1];
    const count = Math.min(want - countOf({ bag }, id), Math.floor(purse / price));
    if (count < 1) continue;
    const bought = yield* buy(world, atlas, id, count);
    if (bought.lost) return bought;
    if (!bought.ok) continue;
    got.push(`${count} × ${atlas.itemName(id)}`);
    purse -= count * price;
    ({ bag } = yield* settle(10));
  }
  return { ok: true, got };
}
/** What gets a party through a long cave. */
export const FOR_A_CAVE = [[REVIVE, 3], [HYPER_POTION, 10]];

/** Potions to have in the bag before going back to somebody who won. */
const SHELF = 6;

/** What `restock` would buy: `{ id, count, cost }`, or null if nothing. Never
 *  more than a quarter of the money, because it was not asked to spend any. */
export function shoppingList(state, atlas, world) {
  if (!state.bag) return null;
  const want = SHELF - stocked(state.bag);
  if (want < 2) return null;
  const open = atlas.survey(state, world).found.filter((t) => t.kind === "shop" && t.status === "open" && t.steps >= 0);
  for (const id of WORTH_BUYING) {
    if (!open.some((t) => t.sells.includes(id))) continue;
    const price = atlas.data.items[id][1];
    const count = Math.min(want, Math.floor(state.bag.money / 4 / price));
    if (count >= 2) return { id, count, cost: count * price };
  }
  return null;
}

/** Buy what `shoppingList` says. */
export function* restock(world, atlas) {
  const list = shoppingList(yield* settle(6), atlas, world);
  return list ? yield* buy(world, atlas, list.id, list.count) : { ok: false, reason: "there is nothing to stock up on" };
}

/** What can be used from the bag here, by the item's own name. */
const HEALING = /^(POTION|SUPER POTION|HYPER POTION|MAX POTION|FULL RESTORE|FULL HEAL|ANTIDOTE|BURN HEAL|ICE HEAL|AWAKENING|PARLYZ HEAL|REVIVE|MAX REVIVE|FRESH WATER|SODA POP|LEMONADE|MOOMOO MILK|ENERGYPOWDER|ENERGY ROOT|HEAL POWDER|REVIVAL HERB|LAVA COOKIE)$/;
const VITAMIN = /^(HP UP|PROTEIN|IRON|CARBOS|CALCIUM|ZINC)$/;
const STONE = /^(MOON STONE|SUN STONE|FIRE STONE|WATER STONE|THUNDERSTONE|LEAF STONE)$/;
const REPEL = /^(REPEL|SUPER REPEL|MAX REPEL)$/;

/** Whether an item is one this knows how to use, and whether it needs a
 *  Pokémon to use it on. Null if not. */
export function useOf(name) {
  if (HEALING.test(name) || VITAMIN.test(name) || STONE.test(name) || name === "RARE CANDY") return { onMon: true };
  return REPEL.test(name) ? { onMon: false } : null;
}

/**
 * Use one item out of the bag.
 *
 * BAG is found in the START menu by name, the item by its row, the Pokémon by
 * its slot, and USE is the first thing on the little menu for everything
 * `useOf` allows. After that the game may have more to say -- a level, a move
 * to learn, an evolution -- and each is answered as what it is, because the B
 * that closes a message cancels an evolution.
 */
export function* useItem(atlas, id, slot) {
  const name = atlas.itemName(id);
  const how = useOf(name);
  if (!how) return { ok: false, final: true, reason: `it does not know how to use ${name}` };
  const had = yield* steadyCount(id);
  if (!had) return { ok: false, final: true, reason: `there is no ${name} in the bag` };
  const bail = function* (reason) { yield* backToOverworld(); return { ok: false, reason }; };

  yield* settle(60);
  let state = yield* tap(BTN.START, { then: 50 });
  const entry = (state.startMenu || []).indexOf(START.BAG);
  if (entry < 0) return yield* bail("the START menu has no BAG in it");
  const on = yield* cursorTo(entry);
  if (!on.ok) return yield* bail(on.reason);
  yield* tap(BTN.A, { then: 60 });
  for (let i = 0; i < 240 && state.screen !== "bag"; i++) state = yield 0;
  if (state.screen !== "bag") return yield* bail("the bag did not open");
  state = yield* settle(30);
  for (let i = 0; i < 4 && state.bag.pocket !== 0; i++) state = yield* tap(BTN.LEFT, { then: 40 });
  const row = state.bag.items.findIndex((i) => i.id === id);
  for (let i = 0; i < 60 && state.bag.pocket === 0 && state.bag.row !== row; i++) state = yield* tap(state.bag.row < row ? BTN.DOWN : BTN.UP, { then: 12 });
  if (row < 0 || state.bag.pocket !== 0 || state.bag.row !== row) return yield* bail(`could not find ${name} in the bag`);
  yield* tap(BTN.A, { then: 40 });
  const use = yield* cursorTo(0);
  if (!use.ok) return yield* bail(use.reason);
  yield* tap(BTN.A, { then: 40 });

  if (how.onMon) {
    const asked = yield* awaitMenu(["chooseMon"]);
    if (!asked.ok) return yield* bail(asked.reason);
    state = asked.state;
    for (let i = 0; i < 10 && state.menu.slot !== slot; i++) state = yield* tap(state.menu.slot < slot ? BTN.DOWN : BTN.UP, { then: 20 });
    if (state.menu.slot !== slot) return yield* bail("could not choose the Pokémon");
    // The screen is already "waiting" while it is still fading in, and drops
    // what is pressed at it. So A is pressed until the waiting stops.
    for (let i = 0; i < 6 && state.waiting && state.waiting.for === "chooseMon"; i++) state = yield* tap(BTN.A, { then: 24 });
  }

  // Everything that can follow.
  let quiet = 0;
  for (let i = 0; i < 60 * 60 && quiet < 30; i++) {
    const down = beat(i, { on: 4, cycle: 24 });
    const answer = learnKeys(state, down);
    const key = answer !== null ? answer
      : state.screen === "evolution" ? (down ? BTN.A : 0)
      : down ? BTN.B : 0;
    state = yield key;
    quiet = state.screen === "overworld" && state.fieldLocked === false ? quiet + 1 : 0;
  }
  if (quiet < 30) return yield* bail("the bag would not close");
  const have = yield* steadyCount(id);
  return have === had - 1 ? { ok: true, reason: `Used ${name}.` } : { ok: false, final: true, reason: `${name} would have had no effect, so it was not used up` };
}

/** Whether the party ought to see a nurse before picking a fight. */
const unready = (party) => (party || []).some((m) => m.fainted || m.hp < m.maxHp * 0.7 || spent(m));

/** See a nurse, if anybody needs one. */
export function* ready(world) {
  if (!unready((yield* settle(6)).party)) return { ok: true };
  const there = yield* goSafely(world, centresOf(world));
  if (!there.ok) return { ...there, reason: `could not get to a Pokémon Center first: ${there.reason}` };
  yield* settle(60);
  return yield* healInside(world);
}

/**
 * See to the party out of the bag, wherever it is standing.
 *
 * Whoever leads is brought back up while there is something to do it with, and
 * when there is not, or they have nothing left to hit with, somebody else goes
 * in front.
 */
export function* tend(atlas, { below = 0.6 } = {}) {
  for (let i = 0; i < 6; i++) {
    const { party, bag } = yield* settle(10);
    if (!party || party.some((m) => !m.record)) continue;
    // Getting the best of them back up comes before walking on without them.
    const best = party.reduce((top, m, i) => (m.level > party[top].level ? i : top), 0);
    if (party[best].hp === 0 && countOf({ bag }, REVIVE)) {
      const up = yield* useItem(atlas, REVIVE, best);
      if (!up.ok) return up;
      continue;
    }
    const at = strongest(party.map((m) => (spent(m) ? { ...m, fainted: true } : m)));
    const mon = party[at];
    if (mon.fainted || spent(mon)) return { ok: false, reason: "nobody is left who can fight" };
    if (at > 0 && mon.level > party[0].level - 5 || party[0].fainted || spent(party[0])) {
      const led = yield* leadWith(mon);
      if (!led.ok) return led;
      continue;
    }
    if (party[0].hp >= party[0].maxHp * below) return { ok: true };
    const potion = potionFor(bag, party[0], 1);
    if (!potion) return { ok: false, reason: "there are no potions left" };
    const given = yield* useItem(atlas, potion, 0);
    if (!given.ok) return given;
  }
  return { ok: true };
}

/**
 * Step on a tile somebody is waiting behind, ready for them.
 *
 * Your rival and Giovanni in Silph Co. are not spoken to: they start when a
 * certain tile is trodden on. So it walks to the tile before, sees to
 * everybody, marks the game, and only then takes the step. `foe` is what to
 * call them.
 */
export function* walkInto(world, before, onto, done, { checkpoint = null, foe = "they" } = {}) {
  let state = yield* settle(6);
  const first = yield* leadWith(state.party[strongest(state.party)]);
  if (!first.ok) return first;
  for (let lap = 0; lap < 4; lap++) {
    const came = yield* goSafely(world, before, { until: done });
    if (!came.ok) return came;
    if (came.stopped) return { ok: true };
    state = yield* settle(6);
    if (!unready(state.party)) break;
    const well = yield* ready(world);
    if (!well.ok) return well;
  }
  if (checkpoint) checkpoint(yield* settle(30));
  for (let attempt = 0; attempt < 3; attempt++) {
    const on = yield* goTo(world, onto, { until: done, serious: true });
    if (on.lost) return { ...on, reason: `${foe} won` };
    const out = yield* seeThrough();
    if (!out.ok) return { ...out, reason: out.lost ? `${foe} won` : out.reason };
    let sure = 0;
    for (let i = 0; i < 40 && sure < 3; i++) sure = done(yield* settle(3)) ? sure + 1 : 0;
    if (sure >= 3) return { ok: true };
  }
  return { ok: false, reason: `${foe} did not turn up` };
}

/**
 * Find a trainer, be ready for them, and win.
 *
 * Ready means healed, and led by whoever does best against the team they are
 * known to have, unless `lead` says otherwise. Losing is reported as losing,
 * which is for whoever is running this to undo.
 *
 * `checkpoint` is called once everything is ready and nobody has been spoken
 * to. Losing to Koga used to cost the walk to Fuchsia as well as the battle.
 */
export function* fight(world, thing, { lead = null, checkpoint = null } = {}) {
  const done = (state) => !!state.flag && thing.flags.some((f) => state.flag(f));
  const well = yield* ready(world);
  if (!well.ok) return well;
  let state = yield* settle(6);
  // Whoever suits them may not be who should walk past a dozen others to get
  // there, so the strongest does the walking and they change over on arrival.
  const away = () => !(state.position && state.position.map.mapGroup === thing.mapGroup && state.position.map.mapNum === thing.mapNum);
  if (away()) {
    const walker = yield* leadWith(state.party[strongest(state.party)]);
    if (!walker.ok) return walker;
    const came = yield* goSafely(world, { mapGroup: thing.mapGroup, mapNum: thing.mapNum }, { until: done });
    if (!came.ok) return came;
    if (checkpoint) checkpoint(yield* settle(30));
  }
  // Right up to them, past whoever is in between, and not a word yet. If that
  // took it out of anybody there is a nurse, and the way back is clear now.
  for (let lap = 0; lap < 4; lap++) {
    state = yield* settle(6);
    const beside = yield* goSafely(world, standsOf(world, state, thing), { until: done });
    if (beside.lost) return { ...beside, reason: `it lost on the way to ${thing.name || "them"}` };
    if (!beside.ok || beside.stopped) break;
    state = yield* settle(6);
    if (!unready(state.party)) break;
    const still = yield* ready(world);
    if (!still.ok) return still;
  }
  state = yield* settle(6);
  const who = lead || state.party[champion(state.party, thing.party)];
  const led = yield* leadWith(who);
  if (!led.ok) return led;
  if (checkpoint) checkpoint(yield* settle(30));

  for (let attempt = 0; attempt < 3; attempt++) {
    const met = yield* approach(world, { ...thing, done });
    if (!met.ok) return met;
    // The words before it, the battle, and the words after.
    const out = yield* seeThrough();
    if (!out.ok) return { ...out, reason: out.lost ? `${thing.name || "they"} won` : out.reason };
    let sure = 0;
    for (let i = 0; i < 40 && sure < 3; i++) sure = done(yield* settle(3)) ? sure + 1 : 0;
    if (sure >= 3) return { ok: true, reason: `Beat ${[thing.kindName, thing.name].filter(Boolean).join(" ")}.` };
  }
  return { ok: false, reason: `${thing.name} did not want to fight` };
}
