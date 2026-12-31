// journey.js — getting somewhere and back, written as if nothing were async.
//
// These are the routines that levelled a Charmeleon into a Charizard, moved
// out of the headless harness and into the tab. They read as ordinary
// imperative code because `drive.js` makes that possible: every
// `const state = yield BUTTONS` is one frame pressed and the result observed.
//
// Every one of them obeys the same rule, which is the only thing here worth
// remembering:
//
//     press towards a state, look, and only move on once the game agrees.
//
// The comments below say which specific failure each defensive line exists to
// prevent, because every one of them cost a run.

import { BTN, cursorStep } from "./buttons.js";
import { hold, settle, tap, beat } from "./drive.js";
import { captain } from "./captain.js";
import { movePicker, spent } from "./policy.js";
import { MENU } from "./game.js";
import { sameMon, slotOfMon } from "./recovery.js";
import { learnKeys, sendOutKeys } from "./prompts.js";

/** Frames to keep pressing towards a tile before calling it blocked. A step is
 *  sixteen frames and a turn on the spot eight, so ninety is many steps' worth
 *  of patience -- this fires for walls and for people, not for slowness. */
const PATIENCE = 90;

const sameSpot = (a, b) =>
  a && b && a.x === b.x && a.y === b.y &&
  a.map.mapGroup === b.map.mapGroup && a.map.mapNum === b.map.mapNum;

const onMap = (here, m) =>
  here && here.map.mapGroup === m.mapGroup && here.map.mapNum === m.mapNum;

/** The direction that takes you from one tile to the one next to it. */
const towards = (from, to) =>
  to.x > from.x ? BTN.RIGHT : to.x < from.x ? BTN.LEFT : to.y > from.y ? BTN.DOWN : BTN.UP;

const whole = (party) =>
  party && party.length > 0 && party.every((mon) => mon.hp === mon.maxHp);

/** Frames of a battle standing still before it is given up on. */
const STILL = 60 * 60 * 2;

/**
 * Get through a battle, whatever kind it is.
 *
 * Running was the first attempt and it was not enough: the routes between
 * towns are lined with trainers, and a trainer battle cannot be fled. A
 * traveller that only knows how to run stops dead at the first one — which is
 * exactly what happened, reported as "could not get out of a battle" two tiles
 * from where it set off.
 *
 * So it fights by default and runs only when the Pokémon that is out is hurt
 * or has nothing left to hit with. Fighting is also the better trade on the
 * way somewhere: the trainers are worth more than the wild Pokémon walked past.
 */
export function* throughBattle({ runBelow = 0.3, prefer = "fight", limit = 60 * 60 * 10, potions = false, raising = null, learning = null } = {}) {
  // Running is free when it works and impossible when it does not. So "run"
  // is a preference, not a plan: try it, and once enough turns have gone by
  // with the battle still going, this is a trainer and the only way out is
  // through.
  let refusals = 0;
  let presses = 0;
  let triedToRun = false;
  let asking = false;
  let running = prefer === "run";
  let state = yield 0;

  let down = 0;
  let judged = false;
  let was = "";
  let same = 0;
  const picker = movePicker();
  // For a battle that matters, or one somebody is being brought up in.
  const lead = potions || raising ? captain({ raising, items: potions }) : null;
  // Forty-five turns with LORELEI is nothing being wrong.
  for (let frame = 0; frame < (potions ? limit * 5 : limit); frame++) {
    if (!state || !state.inBattle) return { ok: true, frames: frame };
    const on = beat(frame);
    // Everybody down, and for long enough to be sure of it. What happens next
    // is a black-out, half the money and a walk back, so the caller is told
    // now, while there is still something to be done about it.
    const all = state.party || [];
    down = all.length && all.every((m) => m.hp === 0) ? down + 1 : 0;
    if (down > 60) return { ok: false, lost: true, reason: "everybody was knocked out" };
    // Two minutes in which nobody was hurt, nothing was spent and no turn went
    // by. Whatever it is stuck in, more of the same is not the way out, and
    // where it was marked is. That is what `lost` asks for.
    if (all.length && all.every((m) => m.record)) {
      const now = [state.battle && state.battle.turn, state.fight && state.fight.foe && `${state.fight.foe.species}/${state.fight.foe.hp}`, ...all.map((m) => `${m.hp}/${m.record.experience}`)].join();
      same = now === was ? same + 1 : 0;
      was = now;
      if (same > STILL) return { ok: false, lost: true, reason: "the battle stopped getting anywhere" };
    }
    // Far beneath the one that is out, there is nothing in it but time.
    if (!judged && state.battle && state.battle.menu === "action" && state.fight && state.fight.foe) {
      judged = true;
      const out = all[state.battle.active];
      if (!state.battle.trainer && out && state.fight.foe.level + 12 < out.level) running = true;
    }
    // The Safari Zone has no fighting in it. RUN is always the answer and it
    // always works; A anywhere else throws a ball. B by turns with it, for the
    // text in front of the menu, since B does nothing to the menu itself.
    if (state.battle && state.battle.safari) {
      const turn = ((frame / 20) | 0) % 2;
      state = yield frame % 20 < 4 ? (turn ? cursorStep(state.battle.action, 3) || BTN.A : BTN.B) : 0;
      continue;
    }
    const answer = learnKeys(state, on, { decide: learning });
    if (answer !== null) { state = yield answer; continue; }
    const order = lead ? lead.keys(state, frame) : null;
    if (order !== null) { state = yield order; continue; }
    if (lead && lead.leave) running = true;
    const battle = state.battle;
    if (battle && battle.menu === "party") {
      const send = sendOutKeys(state, on);
      state = yield send === null ? 0 : send;
      continue;
    }
    const active = battle && Number.isInteger(battle.active) ? battle.active : 0;
    const party = state.party || [];
    const fighter = party[active] || party[0];
    const share = fighter && fighter.maxHp ? fighter.hp / fighter.maxHp : 1;
    // Out of PP is a reason to stop fighting; a record that did not decode
    // this frame is not. They look identical through `bestMove`, so the
    // difference has to be asked for.
    if (battle && battle.menu !== "action") asking = false;
    if (!battle || battle.menu !== "move") picker.away();
    // A ghost with no name cannot be hurt, and one the SILPH SCOPE has named
    // has to be: it is standing on the stairs.
    if (battle && battle.ghost === "hidden") running = true;
    const flee = refusals < 3 && !battle?.trainer && battle?.ghost !== "shown" && (running || share < runBelow || (fighter && spent(fighter)));

    // No menu read means this build's battle addresses are unknown, and the
    // only honest move is A -- which takes the first move rather than the
    // best one. That is a worse fight, not a broken one.
    if (!battle || !battle.menu) {
      state = yield on ? BTN.A : 0;
      continue;
    }
    // Which of two to hit. The one under the cursor is standing.
    if (battle.menu === "target") { state = yield on ? BTN.A : 0; continue; }
    if (battle.menu === "action") {
      // Counted by the game asking again, and it covers being hurt as well as
      // being in a hurry: what cannot be run from has to be fought.
      if (!asking) {
        asking = true;
        if (triedToRun) { refusals++; triedToRun = false; }
        if (refusals >= 3) running = false;
      }
      // FIGHT is 0 and RUN is 3 in a two-by-two grid, so the difference
      // between where the cursor is and where it should be says which bit to
      // flip: the low one is the column, the high one the row. Which *press*
      // flips it depends on where the cursor is, because the grid does not
      // wrap -- `cursorStep` owns that, and it is the only place that should.
      const step = cursorStep(battle.action, flee ? 3 : 0);
      if (flee && !step) {
        triedToRun = true;
        // And by the press, for a menu that never goes away to come back.
        if (on && ++presses > 24) refusals = 3;
      }
      state = yield on ? (step || BTN.A) : 0;
      continue;
    }
    if (battle.menu === "move") {
      if (flee) {
        state = yield on ? BTN.B : 0;
        continue;
      }
      const want = picker.pick(fighter, state.fight && state.fight.foe, battle.turn, lead ? lead.choose(state) : undefined);
      const step = want ? cursorStep(battle.cursor, want.index) : 0;
      if (on && !step && want) picker.took(want.index);
      state = yield on ? (step || BTN.A) : 0;
      continue;
    }
    state = yield on ? BTN.A : 0;
  }
  return { ok: false, lost: true, reason: "a battle would not end" };
}

/** From the shore onto the water in front. `tile` says which way it is. */
function* launch(tile) {
  yield* settle(8);
  yield* face(tile.launch);
  const asked = yield* pressUntil(["yesNo"], { limit: 300 });
  if (!asked.ok) { yield* hearOut(); return { ok: false }; }
  const yes = yield* choose(0);
  if (!yes.ok) return yes;
  let quiet = 0;
  for (let i = 0; i < 60 * 15; i++) {
    const state = yield beat(i, { on: 4, cycle: 24 }) ? BTN.B : 0;
    if (state.inBattle) return { ok: false, battle: true };
    const there = state.position && state.position.x === tile.x && state.position.y === tile.y && state.fieldLocked !== true;
    quiet = there ? quiet + 1 : 0;
    if (quiet > 12) return { ok: true };
  }
  return { ok: false };
}

/**
 * Walk a planned path, checking every step.
 *
 * The plan comes from the game's own collision data, which knows about walls
 * and knows nothing about ledges, people standing in doorways, or the wild
 * Pokémon that will interrupt halfway. So the plan is a proposal: press
 * towards the next tile, and only advance when the player is actually on it.
 */
export function* walkPath(tiles, { patience = PATIENCE, onStep = null, trees = [], careful = false, serious = false, raising = null } = {}) {
  let index = 0;
  let thrown = null; // where a spinner was stepped onto, and how long since it moved us
  let tries = 0;
  let held = 0;
  let cuts = 0;
  let state = yield 0;

  while (index < tiles.length) {
    if (!state) { state = yield 0; continue; }
    if (state.inBattle) {
      const out = yield* throughBattle({ potions: serious, ...raising });
      if (!out.ok) return out;
      tries = 0;
      state = yield 0;
      // Back to whoever planned this, who can decide to see a nurse.
      if (careful) return { ok: false, reason: "left the planned path", at: state && state.position, index };
      continue;
    }
    const here = state.position;
    if (!here) { state = yield 0; continue; }

    // Skip past tiles already stood on: running covers ground faster than one
    // tile per press, so the plan can be several ahead of the cursor.
    while (index < tiles.length && !thrown && here.x === tiles[index].x && here.y === tiles[index].y) {
      if (onStep) onStep(here);
      index++;
      tries = 0;
    }
    if (index >= tiles.length) break;

    const next = tiles[index];
    // Two tiles off in a straight line is a ledge: the plan names where the
    // jump lands, and the way to get there is to walk at it.
    const away = Math.abs(next.x - here.x) + Math.abs(next.y - here.y);
    const jump = away === 2 && (next.x === here.x || next.y === here.y);
    if (state.fieldLocked === true) {
      // Doors and jumps hold the controls for a moment too; a conversation
      // holds them for longer.
      if (++held > 40) {
        const free = yield* hearOut();
        if (!free.ok) return { ...free, at: here };
        held = 0;
        tries = 0;
      }
      state = yield 0;
      continue;
    }
    held = 0;
    // A tree that is really there has refused the step by now. One already
    // cut this visit has not, and is walked over like anything else.
    if (tries === 26 && cuts < 8 && trees.some((t) => t.x === next.x && t.y === next.y)) {
      cuts += 1;
      yield* cutDown(towards(here, next));
      tries = 0;
      state = yield 0;
      continue;
    }
    // Onto the water: face it, press A, and yes. The game does the hop.
    if (next.launch !== undefined && !(here.x === next.x && here.y === next.y)) {
      const off = yield* launch(next);
      if (off.battle) { state = yield 0; continue; }
      if (!off.ok) return { ok: false, reason: `blocked heading to ${next.x},${next.y}`, at: here, blocked: next };
      tries = 0;
      state = yield 0;
      continue;
    }
    // A spinner. One press gets on, and then nothing is pressed until it has
    // let go, which is the only time the tile underneath means anything.
    if (next.slide !== undefined) {
      if (!thrown) thrown = { from: here, last: here, still: 0 };
      const moved = !sameSpot(here, thrown.from);
      thrown.still = sameSpot(here, thrown.last) ? thrown.still + 1 : 0;
      thrown.last = here;
      if (moved && thrown.still > 24) {
        thrown = null;
        if (here.x !== next.x || here.y !== next.y) return { ok: false, reason: "left the planned path", at: here, index };
        continue;
      }
      state = yield moved ? 0 : PRESS[next.slide];
      if (!moved && ++tries > patience) return { ok: false, reason: `blocked heading to ${next.x},${next.y}`, at: here, blocked: next };
      continue;
    }
    if (away > 1 && !jump) {
      // Knocked off the plan — a warp, or a ledge that only goes one way.
      return { ok: false, reason: "left the planned path", at: here, index };
    }
    // B is the run latch. It is held only while a direction is, so it can
    // never leak into a menu, where a held B backs straight out.
    state = yield towards(here, next) | BTN.B;
    if (++tries > patience) {
      return { ok: false, reason: `blocked heading to ${next.x},${next.y}`, at: here, blocked: next };
    }
  }
  return { ok: true, at: (yield 0).position };
}

const PRESS = [BTN.DOWN, BTN.UP, BTN.LEFT, BTN.RIGHT];

/**
 * Doors the story keeps shut, which nothing in the map shows.
 *
 * Each is a map not to walk into until something has happened, what is
 * standing in the way, and what it wants. All of them are read from the
 * scripts that do the refusing. `open` is asked of the save.
 */
const FLAG_ROCKETS_GONE = 0x03e;
const FLAG_SECRET_KEY = 0x1a8;
const FLAG_HIDEOUT_OPEN = 0x26d;
const FLAG_LIFT = 0x2a5;
const SILPH_SCOPE = 359;
const CARD_KEY = 355;
const SURF = 57;
const STRENGTH = 70;
const flagged = (id) => (s) => !!s.flag && s.flag(id);

const TEA = { what: "a thirsty guard", story: "TEA", needs: ["TEA, from an old woman in Celadon City"], open: (s) => s.tea };
const GATES = {
  Route5_SouthEntrance: TEA, Route6_NorthEntrance: TEA, Route7_EastEntrance: TEA, Route8_WestEntrance: TEA,
  SSAnne_Exterior: { what: "an empty dock", needs: ["the S.S. Anne, which has sailed for good"], open: (s) => !s.sailed, gone: true },
  ViridianCity_Gym: { what: "a locked Gym", needs: ["the other seven badges"], open: (s) => (s.badges & 0x7e) === 0x7e },
  CinnabarIsland_Gym: { what: "a locked Gym", needs: ["the SECRET KEY, from the Pokémon Mansion"], open: flagged(FLAG_SECRET_KEY) },
  SaffronCity_Gym: { what: "Team Rocket", story: "SILPH CO.", needs: ["them driven out of Silph Co."], open: flagged(FLAG_ROCKETS_GONE) },
  SafariZone_Center: { what: "the Safari Zone's turnstile", needs: ["₽500 at the gate, for as long as a visit lasts"], story: "HM SURF", open: flagged(0x800) },
  SilphCo_1F: { what: "a security guard", needs: ["Mr. Fuji rescued, after which he nods off"], story: "MR. FUJI", open: flagged(0x23c) },
  RocketHideout_B1F: { what: "a hidden staircase", story: "ROCKET HIDEOUT", needs: ["the switch behind a poster in the Game Corner"], open: flagged(FLAG_HIDEOUT_OPEN) },
  // Not a wall: ghosts, from here up, that nothing can touch.
  PokemonTower_3F: { what: "ghosts nothing can hurt", story: "SILPH SCOPE", needs: ["the SILPH SCOPE, from the Rocket Hideout"], open: (s) => !!s.has && s.has(SILPH_SCOPE) },
  CeruleanCave_1F: { what: "somebody standing in the mouth of a cave", needs: ["the Champion beaten, and more besides on the islands to the south"], open: flagged(0x05c) },
  Route17: { what: "Cycling Road", needs: ["a BICYCLE, which it cannot ride yet"], open: () => false },
};

/** Barriers that go when somebody is beaten: the map, its tiles, the flags. */
const BARRIERS = [
  ["RocketHideout_B1F", [[20, 19], [21, 19], [20, 20], [21, 20]], [0x66a]],
  ["RocketHideout_B4F", [[17, 12], [18, 12], [17, 13], [18, 13]], [0x66e, 0x66f]],
];
/** Tiles somebody is waiting behind, once a story variable says they are, and
 *  the flags of which any one says they have been seen to. Walked onto on
 *  purpose or not at all: a trip across Route 22 to go and train for him used
 *  to be how he was met. */
const AMBUSHES = [["Route22", [[33, 4], [33, 5], [33, 6]], 0x4054, 3, [0x6b3, 0x6b4, 0x6b5]]];
/** Things asleep in the road, and the flag that says they have gone. */
const SLEEPERS = [["Route12", 14, 70, 0x054], ["Route16", 31, 13, 0x080]];
/** Lifts, and what makes them go. One not listed is not used. */
const LIFTS = { RocketHideout_Elevator: flagged(FLAG_LIFT) };

/** The gates still shut on this save, as `{ index, what, needs, gone }`. */
export function gatesShut(world, state) {
  const out = [];
  for (const [name, gate] of Object.entries(GATES)) {
    if (state && gate.open(state)) continue;
    // With no save to ask, the ship is assumed to be there: it is only ever
    // missing for a reason that has been read.
    if (!state && gate.gone) continue;
    const index = world.meta.maps.findIndex((m) => m.name === name);
    if (index >= 0) out.push({ index, what: gate.what, needs: gate.needs, gone: !!gate.gone, story: gate.story || null });
  }
  return out;
}

/** The same, as maps a route search is not to enter. */
export const closedTo = (world, state) => new Set(gatesShut(world, state).map((g) => g.index));

/** Whether a tree can be cut down: somebody knows CUT, and the second badge
 *  is what lets it be used outside a battle. */
export const canCut = (state) =>
  !!state && !!(state.badges & 2) &&
  (state.party || []).some((mon) => mon.record && mon.record.moves.some((m) => m.id === 15));

/** Whether there is somebody to surf on, and the fifth badge to be let. */
export const canSurf = (state) =>
  !!state && !!(state.badges & 16) && (!!state.surfs ||
  (state.party || []).some((mon) => mon.record && mon.record.moves.some((m) => m.id === SURF)));

/** Whether somebody can push a boulder, and the fourth badge to be let. */
export const canPush = (state) =>
  !!state && !!(state.badges & 8) && (!!state.pushes ||
  (state.party || []).some((mon) => mon.record && mon.record.moves.some((m) => m.id === STRENGTH)));

/** What this player can and cannot get past, as options for a route search. */
export function access(world, state) {
  const find = (name) => world.meta.maps.findIndex((m) => m.name === name);
  const key = (name, x, y) => { const m = world.meta.maps[find(name)]; return m ? `${m.g}/${m.n}:${x},${y}` : ""; };
  const has = (id) => !!state && !!state.flag && state.flag(id);
  const walls = new Set();
  for (const [name, tiles, flags] of BARRIERS) if (!flags.every(has)) for (const [x, y] of tiles) walls.add(key(name, x, y));
  for (const [name, tiles, id, at, beaten] of AMBUSHES) {
    if (state && state.var && state.var(id) === at && !beaten.some(has)) for (const [x, y] of tiles) walls.add(key(name, x, y));
  }
  const moved = new Set(SLEEPERS.filter((s) => has(s[3])).map(([name, x, y]) => key(name, x, y)));
  for (const m of world.meta.maps) for (const [x, y, what, gone] of m.o || []) if (gone && has(gone)) moved.add(`${m.g}/${m.n}:${x},${y}`);
  // A tile that turns with a flag: closed ones are walls once it is set, and
  // open ones are a way through.
  const floors = new Set();
  for (const m of world.meta.maps) for (const [x, y, turned, open] of m.v || []) {
    // A rock barrier is there until a boulder has been left on its switch.
    if (open === 2) { if (!(state && state.var && state.var(turned) === 100)) walls.add(`${m.g}/${m.n}:${x},${y}`); }
    else if (has(turned)) (open ? floors : walls).add(`${m.g}/${m.n}:${x},${y}`);
  }
  // A boulder that has been pushed is where it is and not where it started.
  // Only while it is near: the game forgets one that has gone out of sight.
  for (const o of (state && state.objects) || []) {
    if (!o.boulder || (o.x === o.homeX && o.y === o.homeY)) continue;
    moved.add(`${o.mapGroup}/${o.mapNum}:${o.homeX},${o.homeY}`);
    walls.add(`${o.mapGroup}/${o.mapNum}:${o.x},${o.y}`);
  }
  const rides = new Set(Object.entries(LIFTS).filter(([, runs]) => state && runs(state)).map(([name]) => find(name)));
  return { avoid: closedTo(world, state), cut: canCut(state), walls, moved, rides, floors, surf: canSurf(state), take: true, key: !!state && !!state.has && state.has(CARD_KEY) };
}

/** Turn to face a direction. A press shorter than a step turns on the spot. */
export function* face(dir) {
  for (let i = 0; i < 4; i++) {
    const state = yield* settle(6);
    const me = (state.objects || []).find((o) => o.player);
    if (!me || me.facing === dir) return;
    yield* tap(PRESS[dir], { press: 2, then: 14 });
  }
}

/** Press A until the game is waiting for one of these. Text on the way to a
 *  question is what A is for; the question itself is left to the caller. */
export function* pressUntil(names, { limit = 600 } = {}) {
  let state = null;
  for (let i = 0; i < limit; i++) {
    state = yield beat(i, { on: 4, cycle: 24 }) ? BTN.A : 0;
    if (state.waiting && names.includes(state.waiting.for)) return { ok: true, state: yield* settle(8) };
  }
  return { ok: false, reason: "the question never came" };
}

/** Take entry `row` of whatever is being asked, and press until it is taken. */
export function* choose(row) {
  const on = yield* cursorTo(row);
  if (!on.ok) return on;
  const asked = on.state.waiting && on.state.waiting.for;
  let state = on.state;
  for (let i = 0; i < 8 && state.waiting && state.waiting.for === asked; i++) state = yield* tap(BTN.A, { then: 24 });
  return state.waiting && state.waiting.for === asked ? { ok: false, reason: "the choice would not take" } : { ok: true };
}

/** Ask a lift for a floor. `lift` is its panel and the row on its menu. */
function* rideTo(world, map, lift) {
  const grid = world.gridOf(map.mapGroup, map.mapNum);
  const side = [[0, 1], [0, -1], [-1, 0], [1, 0]].findIndex(([dx, dy]) => grid.at(lift.x + dx, lift.y + dy));
  if (side < 0) return { ok: false, reason: "could not get to the lift's buttons" };
  const stand = [[0, 1], [0, -1], [-1, 0], [1, 0]][side];
  const walked = yield* goTo(world, { ...map, x: lift.x + stand[0], y: lift.y + stand[1] }, { hops: 6 });
  if (!walked.ok) return walked;
  yield* face(side ^ 1);
  const asked = yield* pressUntil(["choose"], { limit: 300 });
  if (!asked.ok) { yield* hearOut(); return { ok: false, reason: "the lift did not ask which floor" }; }
  const taken = yield* choose(lift.row);
  if (!taken.ok) { yield* hearOut(); return taken; }
  return yield* hearOut();
}

/**
 * Cut down the tree in front. `way` is towards it.
 *
 * The one place this walks up to something and says yes. The tree asks "would
 * you like to CUT it?" with YES under the cursor, and the caller has already
 * looked up that a tree is what is there, so A here is an answer and not a
 * guess.
 */
export function* cutDown(way) {
  yield* tap(way, { press: 4, then: 16 });
  let asked = false;
  let quiet = 0;
  for (let frame = 0; frame < 60 * 15; frame++) {
    const state = yield beat(frame, { on: 4, cycle: 24 }) && quiet === 0 ? BTN.A : 0;
    if (state && state.inBattle) return { ok: false, reason: "a battle started" };
    if (state && state.fieldLocked === true) { asked = true; quiet = 0; }
    else if (asked && ++quiet > 24) return { ok: true };
  }
  return { ok: false, reason: "the tree would not be cut" };
}

/**
 * Walk to a place, anywhere it is possible to walk to.
 *
 * One leg at a time: plan the whole trip over tiles, walk the part that is on
 * this map, take the exit, and plan again from wherever that really came out.
 * `target` may be a list, in which case the nearest by walking distance wins,
 * and a target with no `x` means anywhere on that map.
 *
 * Tiles that refuse the step -- people, mostly, who are in no map file -- are
 * remembered and routed around. If that leaves no way through they are
 * forgotten once, because people move. A map that cannot be got out of at all
 * is shut and the trip is planned around it, which covers the story gates
 * nobody has written down.
 */
export function* goTo(world, target, { hops = 24, patience = PATIENCE, careful = false, until = null, serious = false, raising = null } = {}) {
  const targets = [].concat(target);
  const refused = new Set();
  let shut = null;
  let story = null;
  let able = null;
  let rode = null;
  let lost = 0;
  let forgiven = 0;
  let wasted = 0;
  let before = null;
  const stuckOn = new Map();
  // Maps shut on a hunch, as opposed to by the story.
  const guessed = new Set();
  let nearest = Infinity;

  for (let hop = 0; hop < 400 && wasted < hops; hop++) {
    let state = yield 0;
    if (state && state.inBattle) {
      const out = yield* throughBattle({ potions: serious, ...raising });
      if (!out.ok) return out;
      continue;
    }
    const here = state && state.position;
    if (!here) { yield* settle(10); continue; }
    if (state.fieldLocked === true) {
      const free = yield* hearOut();
      if (!free.ok) return { ...free, at: here };
      continue;
    }
    // Being able to is only ever learned, never unlearned: a frame in which
    // the save cannot be read says "no badges, nobody knows CUT", and a whole
    // trip should not be planned on one.
    const pass = access(world, state);
    if (!shut) { shut = new Set(pass.avoid); story = pass.avoid; able = pass; }
    // Somewhere named to the tile is somewhere that is meant.
    for (const t of targets) if (t.x !== undefined) { pass.walls.delete(`${t.mapGroup}/${t.mapNum}:${t.x},${t.y}`); able.walls.delete(`${t.mapGroup}/${t.mapNum}:${t.x},${t.y}`); }
    for (const at of story) if (!pass.avoid.has(at)) shut.delete(at);
    able.cut = able.cut || pass.cut;
    able.key = able.key || pass.key;
    able.surf = able.surf || pass.surf;
    // These come and go, so they are as they are now -- in a frame that reads.
    if (state.badges || !able.floors) able.floors = pass.floors;
    for (const at of able.walls) if (!pass.walls.has(at)) able.walls.delete(at);
    for (const at of pass.moved) able.moved.add(at);
    for (const at of pass.rides) able.rides.add(at);

    if (before && sameSpot(here, before)) wasted += 1;
    else wasted = 0;
    before = here;

    if (until && until(state)) return { ok: true, stopped: true, at: here };
    if (careful && worn(state)) return { ok: false, tired: true, reason: "too hurt to go on", at: here };

    const plan = world.travel(here, targets, { ...able, blocked: refused, avoid: shut });
    if (!plan) {
      // Once more a moment later: "no way" may be one frame's opinion.
      if (lost++ < 2) { yield* settle(30); before = null; continue; }
      // A hunch that leaves no way at all was wrong.
      if (guessed.size) { for (const at of guessed) shut.delete(at); guessed.clear(); stuckOn.clear(); lost = 0; continue; }
      if (refused.size && forgiven < 3) { refused.clear(); forgiven += 1; yield* settle(60); continue; }
      const name = targets[0].name || (world.mapAt(targets[0].mapGroup, targets[0].mapNum) || {}).name;
      // There was a way when this set out, so something is in it. That is
      // worth trying again; there never having been one is not.
      if (nearest < Infinity) return { ok: false, reason: `something is in the way to ${name || "there"}`, at: here };
      return { ok: false, reason: `there is no way to walk to ${name || "there"} from here`, unreachable: true, at: here };
    }
    lost = 0;
    // Getting nearer is not being turned back. Route 13 has ten people along
    // it, and bumping into eight of them used to shut Route 14. Patience
    // starts again too: it is for one place, not for the whole of a trip.
    if (plan.steps < nearest) { nearest = plan.steps; stuckOn.clear(); forgiven = 0; }
    if (plan.steps === 0) return { ok: true, at: here, target: plan.target };

    // In a lift. Which floor is outside the door is up to its buttons, so
    // they are seen to before the door is.
    const floor = plan.ride && `${here.map.mapGroup}/${here.map.mapNum}:${plan.ride.row}`;
    if (plan.ride && rode !== floor) {
      const went = yield* rideTo(world, { mapGroup: here.map.mapGroup, mapNum: here.map.mapNum }, plan.ride);
      if (!went.ok) return went;
      rode = floor;
      continue;
    }
    if (!plan.ride) rode = null;

    if (plan.tiles.length) {
      const walked = yield* walkPath(plan.tiles, { patience, trees: plan.trees, careful, serious, raising });
      if (!walked.ok) {
        if (walked.blocked) {
          const map = `${here.map.mapGroup}/${here.map.mapNum}`;
          refused.add(`${map}:${walked.blocked.x},${walked.blocked.y}`);
          const times = (stuckOn.get(map) || 0) + 1;
          stuckOn.set(map, times);
          // Refused all over one small map on the way to another: a guard or
          // a scripted turn-back rather than somebody in the way.
          if (times >= 8 && plan.to && here.map && !targets.some((t) => onMap(here, t))) {
            const at = world.indexOf(plan.to.mapGroup, plan.to.mapNum);
            if (at >= 0 && !shut.has(at)) { shut.add(at); guessed.add(at); refused.clear(); stuckOn.delete(map); }
          }
          continue;
        }
        if (walked.reason !== "left the planned path") return walked;
        continue;
      }
    }
    if (plan.press === null) { yield* settle(4); continue; }

    // A pad or a ladder takes whoever is standing on it, in its own time, and
    // a pad may put them down on the same map. So nothing is pressed once on
    // it, and being somewhere else is what says it worked.
    if (plan.pad) {
      const still = (s) => !!s && (!s.position || (onMap(s.position, here.map) && s.position.x === plan.pad.x && s.position.y === plan.pad.y));
      let s = yield 0;
      for (let i = 0; i < 300 && still(s) && !s.inBattle; i++) s = yield 0;
      s = yield* settle(40);
      if (still(s) && !s.inBattle && s.fieldLocked !== true) refused.add(`${here.map.mapGroup}/${here.map.mapNum}:${plan.pad.x},${plan.pad.y}`);
      continue;
    }

    // The exit. A door or a ladder has already gone by now -- the last step
    // was the exit -- and an arrow mat or a map edge wants the press.
    let after = yield* settle(4);
    for (let i = 0; i < 90 && after && after.position && onMap(after.position, here.map); i++) {
      if (after.inBattle || after.fieldLocked === true) break;
      after = yield PRESS[plan.press];
    }
    // Long enough for a fade, whose frames read as either map.
    after = yield* settle(40);
    if (after && after.position && onMap(after.position, here.map) && !after.inBattle && after.fieldLocked !== true) {
      const last = plan.tiles.length ? plan.tiles[plan.tiles.length - 1] : here;
      refused.add(`${here.map.mapGroup}/${here.map.mapNum}:${last.x},${last.y}`);
    }
  }
  return { ok: false, reason: "too many attempts" };
}

/** Whether the one in front is in no state to carry on walking into fights. */
export const worn = (state) => {
  const lead = state && state.party && state.party[0];
  return !!lead && !!lead.record && (lead.hp < lead.maxHp * 0.35 || spent(lead));
};

/** Every Pokémon Center, as places to walk to. */
export const centresOf = (world) => world.meta.centres.map((c) => ({ ...world.place(c.map) }));

/**
 * Walk somewhere and look after the party on the way.
 *
 * Between here and Celadon is a tunnel and four routes of trainers, and a
 * walk that only walks arrives with nobody standing. So when the lead is
 * worn down the trip breaks off to the nearest Centre and picks up again.
 * If there is no Centre to be had it presses on: hurt and walking beats
 * standing still.
 */
export function* goSafely(world, target, { mend = null, ...options } = {}) {
  let careful = true;
  for (let leg = 0; leg < 14; leg++) {
    const out = yield* goTo(world, target, { ...options, careful });
    if (!out.tired) return out;
    // Out of the bag, where walking to a nurse would undo the way here.
    if (mend) {
      const better = yield* mend();
      if (better.lost) return better;
      if (!better.ok) careful = false;
      continue;
    }
    const there = yield* goTo(world, centresOf(world), { raising: options.raising });
    if (there.lost) return there;
    if (!there.ok) { careful = false; continue; }
    yield* settle(60);
    const healed = yield* healInside(world);
    if (!healed.ok) return healed;
  }
  return { ok: false, reason: "it keeps being worn down on the way" };
}

/**
 * Let a conversation finish without agreeing to anything.
 *
 * A trainer who spots you, a guard, a sign: the game takes the controls and
 * prints text. B advances text and answers "no" to a question, where A would
 * answer "yes" -- so it is B, and A only if B has got nowhere for a while.
 */
export function* hearOut({ limit = 60 * 40 } = {}) {
  let state = null;
  let quiet = 0;
  for (let frame = 0; frame < limit; frame++) {
    const key = frame < 60 * 12 || frame % 48 >= 24 ? BTN.B : BTN.A;
    state = yield frame % 24 < 4 ? key : 0;
    if (state && state.inBattle) return { ok: true };
    quiet = state && state.fieldLocked !== true ? quiet + 1 : 0;
    if (quiet > 20) return { ok: true };
  }
  return { ok: false, reason: "a conversation would not end" };
}

/**
 * Heal at a Pokémon Center: in through the door, talk to the nurse, back out.
 *
 * The counter at (7,3) is solid — you stand at (7,4) and talk across it, which
 * the collision grid says plainly and a guess does not.
 *
 * Getting out again is the part that cost the most. The party reads full while
 * the nurse still has three boxes of text to go, so stopping there leaves the
 * game sitting on a "▼" forever; but mashing A past the last box talks to her
 * again — the player is standing at the counter facing her — and starts the
 * whole conversation over. Both mistakes look exactly like a frozen emulator,
 * and I diagnosed one as exactly that.
 *
 * The way out is to try leaving *before* pressing anything. A step that works
 * means the dialogue is over; a step that does not means a box is up, and only
 * then is A the right answer. So A is never pressed at a nurse who has
 * finished talking.
 */
export function* healInside(world, { limit = 60 * 60 * 4 } = {}) {
  let state = yield 0;
  const inside = state && state.position;
  if (!inside) return { ok: false, reason: "lost the player at the door" };

  // Where she is, from the map's own object events. This was the tile (7,4)
  // for a long time and that is right in sixteen of the nineteen Centres --
  // Indigo Plateau and One Island have different layouts and put her
  // somewhere else entirely, so a constant would walk into a wall there and
  // report never being healed.
  const where = counterOf(world, inside.map);
  if (!where) return { ok: false, reason: "no nurse on this map" };

  const walked = yield* goTo(world, {
    mapGroup: inside.map.mapGroup,
    mapNum: inside.map.mapNum,
    x: where.x,
    y: where.y,
  }, { hops: 6 });
  if (!walked.ok) return { ok: false, reason: `could not reach the counter: ${walked.reason}` };

  // Face her and talk. The whole exchange is A presses; what matters is the
  // party, so that is what is watched.
  yield* hold(BTN.UP, 20);
  let healed = false;
  for (let frame = 0; frame < limit && !healed; frame++) {
    state = yield beat(frame, { on: 5, cycle: 14 }) ? BTN.A : 0;
    healed = state && whole(state.party);
  }
  if (!healed) return { ok: false, reason: "stood at the counter and was never healed" };

  // Healed. Getting out of the building is not this function's job.
  //
  // It used to be, and it did it by holding DOWN and hoping: straight south
  // out of the door, up to sixty times. That works in a Centre whose counter
  // happens to sit above the one mat that opens, and reports "healed, but
  // could not get back out" in the others -- which is what a real run did,
  // eight minutes into a grind, standing on a doormat that is not a door.
  //
  // `goTo` knows the rule now (aim at every warp, press into the one you
  // reach, cross it off if nothing happens) and the caller runs it two lines
  // later to walk back to the grass. So all that is needed here is proof the
  // conversation is over and the player can move -- which is exactly what
  // `backToOverworld` establishes, by taking a step rather than by counting
  // presses.
  // A, not B: what is on screen is the nurse finishing her sentence, and B
  // does not advance a message box. The proof is still a step that lands.
  const free = yield* backToOverworld({ clear: BTN.A });
  if (!free.ok) return { ok: false, reason: `healed, but ${free.reason}` };
  return { ok: true, at: free.at || (yield 0).position };
}

/**
 * Get back out to the overworld, proven rather than assumed.
 *
 * Every menu here ends the same way and the temptation is always the same:
 * press B a few times and declare it done, because the thing you went in for
 * has visibly happened. It is the nurse all over again -- the party reads
 * healed while she is still talking; the party reads reordered while the
 * screen is still open -- and the failure looks identical from outside. The
 * run carries on pressing directions at a menu that swallows them, which on
 * screen is a frozen game.
 *
 * So the test is not how many times B was pressed. It is whether a step
 * lands. All four directions, because a player standing against a wall would
 * otherwise fail the test while standing in the overworld.
 *
 * `clear` is the button pressed between attempts, and it is B because a menu
 * is what usually has to be closed. A *message box* is the other case and it
 * wants A -- B does not advance the nurse, and a run that comes out of a heal
 * pressing B at her is a run standing still in front of a talking nurse. The
 * caller knows which it is looking at; this does not.
 */
export function* backToOverworld({ tries = 14, clear = BTN.B } = {}) {
  for (let attempt = 0; attempt < tries; attempt++) {
    const state = yield 0;
    // A battle starting is also a way out of a menu, and a fine one.
    if (state && state.inBattle) return { ok: true, note: "a battle started" };
    const before = state && state.position;
    if (before) {
      for (const way of [BTN.LEFT, BTN.RIGHT, BTN.UP, BTN.DOWN]) {
        // B alongside the direction is the run latch; it is never pressed on
        // its own here, so it cannot back out of anything by accident.
        const after = yield* hold(way | BTN.B, 26);
        if (after && after.inBattle) return { ok: true, note: "a battle started" };
        const now = (yield* settle(6)).position;
        if (now && !sameSpot(before, now)) return { ok: true, at: now };
      }
    }
    yield* tap(clear, { then: 40 });
  }
  return { ok: false, reason: "could not get back out of the menus" };
}

/**
 * Whether two party reads are the same Pokémon.
 *
 * Not by name, and not by personality either. This player's party contains a
 * CHARIZARD and a CHARMELEON sharing the personality value 2003283047 --
 * almost certainly a clone from trading -- and two Pokémon of the same species
 * share a name. Neither field is the unique identifier it looks like, so this
 * compares the whole tuple, which is unique enough for the only question being
 * asked: did the one we meant end up at the front?
 */
/**
 * Move a party member into the lead.
 *
 * Only the Pokémon that fights earns experience, so training the third member
 * of a party means putting it first. Without this the run fights with whoever
 * happens to lead, the intended Pokémon gains nothing, and the mismatch reads
 * as a reason to leave every battle -- which books a trip to a Pokémon Center
 * after each one, forever.
 *
 * The fiddly part is that the party submenu is not a fixed list: it grows an
 * entry for every field move the selected Pokémon knows, so SWITCH is second
 * for a Charmeleon and third for a Beedrill that knows Cut.
 *
 * This used to deal with that by *searching*: press A on entry one, look at
 * the party, press A on entry two, and so on up to five. It is hard to
 * overstate how bad that was. Entry three is ITEM. Pressing A there opens
 * GIVE, and the next A in the sequence walks into the bag and hands over
 * whatever is at the top of it -- which is how a player's Charizard ended up
 * holding a Moon Stone, from a run that had been asked to do nothing but
 * gain two levels. Every blind press in a menu is a press on whatever
 * happens to be under the cursor, and in this menu some of those cost
 * something that cannot be got back.
 *
 * So the submenu is read (`partyMenuOf` -> `actions`, straight out of the
 * game's own scratch struct) and A is pressed only once the cursor is
 * verifiably on SWITCH. If the entries cannot be read, or SWITCH is not among
 * them, or the cursor will not go where it is sent, this backs out with B and
 * says so. Doing nothing is always available and always safe; guessing is
 * neither.
 */
export function* leadWith(want, { tries = 3 } = {}) {
  let state = yield 0;
  const partyNow = () => (state && state.party) || [];
  // `slotOfMon` rather than a bare search, because a search answers "not
  // here" for a frame whose record did not decode -- and the party is read
  // out of memory the game is writing to, so torn reads are ordinary. One of
  // them should not abort a switch with "it is not in the party any more".
  const at = slotOfMon(partyNow(), want, -1);
  if (at < 0) return { ok: false, reason: `${want.name} is not in the party any more` };
  if (at === 0) return { ok: true, note: "already leading", slot: 0 };

  /** Back out of whatever is open, then say why. Never leave a menu up: the
   *  walk that follows would press directions into it forever. */
  function* giveUp(reason) {
    const out = yield* backToOverworld();
    return { ok: false, reason: out.ok ? reason : `${reason} (and ${out.reason})` };
  }

  for (let attempt = 0; attempt < tries; attempt++) {
    // Into the party screen. The field menu is sticky, so the entry is found
    // by walking the cursor to it rather than by counting from the top --
    // `menu.cursor` is the game's own, and `lastIndex` is where the list ends.
    // Settle first. Pressing START while the player is still finishing a step
    // does nothing at all -- measured: zero idle frames and the menu never
    // opens, sixty and it always does -- and a run that presses on regardless
    // then counts cursor moves in a menu that is not there.
    yield* settle(60);
    yield* tap(BTN.START, { then: 50 });
    const opened = yield* toPartySlot(at);
    if (!opened.ok) { const bail = yield* giveUp(opened.reason); return bail; }
    state = opened.state;

    // The submenu. This is the part that used to cost items.
    state = yield* tap(BTN.A, { then: 80 });
    const menu = state && state.menu;
    if (!menu || !menu.actions) {
      return yield* giveUp("could not read what the party menu is offering, so nothing was pressed");
    }
    const wantSwitchAt = menu.actions.indexOf(MENU.SWITCH);
    if (wantSwitchAt < 0) {
      return yield* giveUp(`this party menu has no SWITCH entry (it offers ${menu.actions.join(", ")})`);
    }

    const onIt = yield* cursorTo(wantSwitchAt);
    if (!onIt.ok) return yield* giveUp(onIt.reason);
    state = onIt.state;

    // Only now.
    state = yield* tap(BTN.A, { then: 80 });
    if (!state || !state.menu || !state.menu.switching) {
      return yield* giveUp("SWITCH was taken but the game is not asking where to move to");
    }

    // "Move to where?" -- and the destination is a cursor we can read too.
    const home = yield* moveCursorTo(0);
    if (!home.ok) return yield* giveUp(home.reason);

    state = yield* tap(BTN.A, { then: 180 });
    if (sameMon(partyNow()[0], want)) {
      // The swap happened. That is not the same as being able to play again:
      // the party screen is still up, and a run that returns here walks into
      // a menu that eats every press.
      const out = yield* backToOverworld();
      if (!out.ok) return { ok: false, reason: `${want.name} is leading, but ${out.reason}` };
      return { ok: true, slot: 0 };
    }
    // It did not take. Close everything and start the whole thing over rather
    // than pressing on from a screen whose state is now a guess.
    const out = yield* backToOverworld();
    if (!out.ok) return { ok: false, reason: `the swap did not take, and ${out.reason}` };
  }
  return { ok: false, reason: `could not move ${want.name} to the front of the party` };
}

/** Walk the party screen's cursor onto `slot`, checking it each time. */
function* toPartySlot(slot) {
  // POKéMON in the field menu. The list is short and the cursor is readable,
  // so this walks to the entry rather than assuming where the menu opened.
  const FIELD_POKEMON = 1;
  const onEntry = yield* cursorTo(FIELD_POKEMON);
  if (!onEntry.ok) return { ok: false, reason: `could not reach POKéMON in the menu: ${onEntry.reason}` };
  let state = yield* tap(BTN.A, { then: 140 });

  // Wait for the screen itself, not for a cursor value. `open` is the party
  // menu's scratch struct existing, which is the game allocating it.
  for (let frame = 0; frame < 120; frame++) {
    if (state && state.menu && state.menu.open) break;
    state = yield 0;
  }
  if (!state || !state.menu || !state.menu.open) {
    return { ok: false, reason: "the party screen did not open" };
  }

  for (let press = 0; press <= 8; press++) {
    const now = state && state.menu;
    if (now && now.slot === slot) return { ok: true, state };
    state = yield* tap(BTN.DOWN, { then: 40 });
  }
  return { ok: false, reason: `the party cursor would not go to slot ${slot + 1}` };
}

/**
 * Walk a list menu's cursor to `index`, one press at a time, checking.
 *
 * Waits for the menu to exist first. `lastIndex` is the game's own "how far
 * this list goes", and it reads zero when no list is up -- so a menu that has
 * not finished opening is indistinguishable from a one-entry menu until it
 * does. Counting presses at that is how a run walks a cursor that is not on
 * screen and then reports that the cursor would not move.
 */
export function* cursorTo(index, { wait = 90 } = {}) {
  let state = yield 0;
  for (let frame = 0; frame < wait; frame++) {
    const menu = state && state.menu;
    if (menu && menu.lastIndex >= index) break;
    state = yield 0;
  }
  const ready = state && state.menu;
  if (!ready || ready.lastIndex < index) {
    return { ok: false, reason: `no menu with an entry ${index} in it opened` };
  }

  for (let press = 0; press <= 12; press++) {
    const menu = state && state.menu;
    if (!menu) return { ok: false, reason: "the menu closed while its cursor was being moved" };
    if (menu.cursor === index) return { ok: true, state };
    state = yield* tap(menu.cursor < index ? BTN.DOWN : BTN.UP, { then: 40 });
  }
  return { ok: false, reason: `the cursor would not settle on entry ${index}` };
}

/** The same, for the second cursor the game uses while holding a Pokémon. */
function* moveCursorTo(slot) {
  let state = yield 0;
  for (let press = 0; press <= 8; press++) {
    const menu = state && state.menu;
    if (!menu) return { ok: false, reason: "lost the party menu mid-switch" };
    if (menu.moveTo === slot) return { ok: true, state };
    state = yield* tap(menu.moveTo < slot ? BTN.DOWN : BTN.UP, { then: 40 });
  }
  return { ok: false, reason: `could not aim the switch at slot ${slot + 1}` };
}

/**
 * The tile to stand on to talk to the nurse.
 *
 * You do not stand next to her: the counter between you is solid, so the spot
 * is the nearest walkable tile straight below her, and the conversation
 * happens across it. Searching downwards rather than assuming two tiles is
 * what makes this work in the Centres whose counters are a different depth.
 */
function counterOf(world, map) {
  const centre = world.centreInside(map.mapGroup, map.mapNum);
  if (!centre || !centre.nurse) return null;
  const grid = world.gridOf(map.mapGroup, map.mapNum);
  if (!grid) return null;
  const [nx, ny] = centre.nurse;
  for (let down = 1; down <= 4; down++) {
    if (grid.at(nx, ny + down)) return { x: nx, y: ny + down, nurse: { x: nx, y: ny } };
  }
  return null;
}

/**
 * The whole round trip: from wherever the player is standing to the nearest
 * Pokémon Center and back to the tile they left.
 *
 * This is what the recorded route used to buy, and it no longer has to be
 * bought: with the warp graph the app can work out which Center is nearest
 * and how to get inside one it has never been shown.
 */
export function* healTrip(world, { from = null, back: comeBack = true } = {}) {
  let state = yield 0;
  const start = from || (state && state.position);
  if (!start) return { ok: false, reason: "no position to come back to" };

  // Every Centre is a target and the nearest by walking wins. Aiming at the
  // tile inside the door saves knowing how to open it.
  const out = yield* goTo(world, centresOf(world));
  if (!out.ok) return { ...out, reason: `could not reach a Pokémon Center: ${out.reason}`, leg: "there" };

  yield* settle(60);
  const healed = yield* healInside(world);
  if (!healed.ok) return { ...healed, leg: "heal" };

  if (!comeBack) return { ok: true, at: healed.at };

  // Back to the exact tile the grind was interrupted on. Coming back to "the
  // town" is not coming back: the grass is a specific set of tiles and
  // standing next to it finds nothing all night.
  const back = yield* goTo(world, { ...start.map, x: start.x, y: start.y });
  if (!back.ok) return { ok: false, reason: `healed, but could not get back: ${back.reason}`, leg: "back" };
  return { ok: true, at: back.at };
}
