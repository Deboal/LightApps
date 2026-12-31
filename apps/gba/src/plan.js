// plan.js — carrying out a list of steps, and proving each one happened.
//
// "Catch a Pikachu, then train it to 20" is not one behaviour with two
// settings. It is things done in order, where the second is about something
// that did not exist when the first began. So a plan is a list, and this walks
// it. The model writes the list; it never sees the game again unless a step
// has failed every way this knows of trying it.
//
// Three rules, each one a night somebody lost:
//
//  - A step is over when the cartridge says so, not when the code that did it
//    returns. `went` below asks the game's memory.
//  - The game is marked before each step, and if a step ends with something
//    gone that nobody agreed to lose -- a move, a held item, a Pokémon -- the
//    game is put back to the mark. Trying again on top of the damage is how
//    one wrong press became a missing move.
//  - Trying again means trying something different. The emulator is
//    deterministic: the same buttons from the same moment fail the same way.

import { BTN } from "./buttons.js";
import { drive } from "./drive.js";
import { goSafely, healTrip, leadWith, access } from "./journey.js";
import { buy, collect, fight, itemOf, restock, shoppingList, useItem, useOf } from "./actions.js";
import { STORY, canReach, chainTo, goalOf, whatOpens } from "./story.js";
import { STATS, FULL, MAX_TOTAL, statOf, totalOf } from "./evs.js";
import { strongest } from "./matchup.js";
import { learnKeys } from "./prompts.js";
import { runner } from "./policy.js";
import { sameKey, slotOfMon, TRIES } from "./recovery.js";
import { SPECIES, speciesOf } from "./wild.js";

/** "CeruleanCity_Mart" as somebody would say it. */
export const placeName = (name) =>
  String(name || "").replace(/_/g, " ").replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/Pokemon/g, "Pokémon");

const nameOf = (step, mon) =>
  (mon && mon.name) || (step.species ? SPECIES[speciesOf(step.species)] || step.species : "it");

const VERBS = ["go", "heal", "lead", "train", "evs", "catch", "pickup", "buy", "use", "fight", "story"];
/** The ones that need to know what is in the world as well as where. */
const WORLDLY = ["pickup", "buy", "use", "fight", "story"];
const many = (n) => (n > 1 ? `${n} × ` : "");
/** How often to go back for one battle that cannot be got ready for again. */
const SEALED_TRIES = 7;
const plainName = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** A step in words, for the list on screen. */
export function stepText(step, party) {
  const mon = Number.isInteger(step.slot) && party ? party[step.slot] : null;
  const at = step.place ? ` at ${placeName(step.place)}` : "";
  switch (step.do) {
    case "pickup": return step.item ? `Pick up ${many(step.count)}${step.item}${at}` : step.count === 1 ? `Pick up the nearest item${at}` : step.count ? `Pick up ${step.count} items${at}` : `Pick up what is left${at}`;
    case "buy": return `Buy ${many(step.count || 1)}${step.item}`;
    case "use": return `Use ${many(step.count || 1)}${step.item}${mon ? ` on ${mon.name}` : ""}`;
    case "fight": return `Fight ${step.trainer}${at}${mon ? ` with ${mon.name}` : ""}`;
    case "story": return goalOf(step.goal) ? goalOf(step.goal).text : `${step.goal}`;
    case "go": return `Go to ${placeName(step.place)}`;
    case "heal": return "Heal at the nearest Pokémon Center";
    case "lead": return `Put ${nameOf(step, mon)} first`;
    case "train": return `Train ${nameOf(step, mon)} to level ${step.level}${at}`;
    case "evs": return `Raise ${nameOf(step, mon)}'s ${STATS[statOf(step.stat)] ? STATS[statOf(step.stat)].label : "?"} effort to ${step.level}${at}`;
    case "catch": return `Catch a ${nameOf(step, null)}${at}`;
    default: return step.do;
  }
}

/** The trainers a step could mean, by name or by what they are and a name. */
const called = (survey, step, world) => {
  const name = plainName(step.trainer);
  const map = step.place ? world.standAt(step.place) : null;
  return survey.found.filter((t) => t.kind === "trainer" &&
    (!map || (t.mapGroup === map.mapGroup && t.mapNum === map.mapNum)) &&
    (step.x === undefined || (t.x === step.x && t.y === step.y)) &&
    [t.name, `${t.kindName} ${t.name}`].some((n) => plainName(n) === name));
};

/**
 * Put in what the story wants first.
 *
 * "Beat Koga" is one step and seven things to do, and which seven is not a
 * matter of opinion, so it is worked out here and not left to the model: if
 * where a step goes cannot be walked to, this looks for the shortest piece of
 * the story after which it can. Safe to run twice on the same plan.
 */
export function prepare(plan, { state, world, atlas }) {
  if (!plan || !Array.isArray(plan.steps) || !world || !atlas || !state || !state.position) return plan;
  const steps = [];
  const doing = [];
  const first = (goals) => {
    for (const goal of goals) if (!doing.includes(goal)) {
      doing.push(goal);
      // "Beat Koga" is a fight and a badge the sea wants. Once is enough.
      if (steps.some((s) => s.do === "fight" && plainName(s.trainer) === plainName(goal.id))) continue;
       steps.push({ do: "story", goal: goal.id }); }
  };
  for (const step of plan.steps) {
    if (step.do === "story" && goalOf(step.goal)) { first(chainTo(goalOf(step.goal), state)); continue; }
    let test = null;
    // Four rooms and a Champion, one after another, and no way to one but
    // through the others: whichever was asked for, it is the League.
    const league = step.do === "fight" && goalOf(step.trainer);
    if (league && league.also) { first(chainTo(league, state)); continue; }
    if (step.do === "fight" && plainName(step.trainer)) {
      test = (s) => called(atlas.survey(s, world), step, world).some((t) => t.status === "open" && t.steps >= 0);
      // Nobody of that name, or beaten: nothing in the story is the answer.
      if (!called(atlas.survey(state, world), step, world).some((t) => t.status !== "done")) test = null;
    } else if (["go", "train", "evs", "catch", "pickup"].includes(step.do) && step.place && world.standAt(step.place)) {
      test = (s) => canReach(world, s, world.standAt(step.place));
    }
    if (test) first(whatOpens(state, test) || []);
    steps.push(step);
  }
  // Asked for something already done: leave it in, to be told so.
  return steps.length ? { ...plan, steps } : plan;
}

/**
 * What is wrong with a plan, before anything moves. Empty means it can run.
 *
 * The schema makes a plan well-formed. It cannot make "Route 99" exist.
 */
export function problemsWith(plan, { party, world, atlas = null }) {
  const out = [];
  const steps = plan && plan.steps;
  if (!Array.isArray(steps) || steps.length === 0) return ["there is nothing in this plan to do"];
  let caughtOne = false;
  for (const step of steps) {
    if (!VERBS.includes(step.do)) { out.push(`"${step.do}" is not something it can do`); continue; }
    if (WORLDLY.includes(step.do) && !atlas) { out.push("what is in this game's world has not loaded, so it cannot do that yet"); continue; }
    if (step.do === "buy" || step.do === "use" || (step.do === "pickup" && step.item)) {
      const id = itemOf(atlas, step.item);
      if (!id) out.push(`there is no item called ${step.item}`);
      else if (step.do === "use") {
        const how = useOf(atlas.itemName(id));
        if (!how) out.push(`it does not know how to use ${atlas.itemName(id)}`);
        else if (how.onMon && !(Number.isInteger(step.slot) && party && party[step.slot])) out.push(`it does not say who to use ${atlas.itemName(id)} on`);
      }
    }
    if (step.do === "story" && !goalOf(step.goal)) out.push(`"${step.goal}" is not a part of the story it can do (it can do ${STORY.map((g) => g.id).join(", ")})`);
    if (step.do === "fight" && !plainName(step.trainer)) out.push("it does not say who to fight");
    if (step.count !== undefined && step.count !== null && !(step.count >= 1 && step.count <= 99)) out.push("a number of things has to be from 1 to 99");
    if (step.place && (!world || !world.standAt(step.place))) out.push(`there is no place called ${step.place}`);
    if (step.do === "go" && !step.place) out.push("a trip needs somewhere to go");
    if (step.species && !speciesOf(step.species)) out.push(`there is no Pokémon called ${step.species}`);
    if (step.do === "catch" && !step.species) out.push("it was not told what to catch");
    if (step.do === "train" && !(step.level >= 2 && step.level <= 100)) out.push("training needs a level to stop at");
    if (step.do === "evs") {
      if (statOf(step.stat) < 0) out.push(`"${step.stat}" is not a stat`);
      if (!(step.level >= 1 && step.level <= 255)) out.push("effort needs an amount to stop at, up to 252");
      const mon = Number.isInteger(step.slot) && party && party[step.slot];
      if (mon && mon.record && totalOf(mon.record.evs) >= MAX_TOTAL) out.push(`${mon.name} already has all ${MAX_TOTAL} effort points it can hold`);
    }
    if (["train", "lead", "evs"].includes(step.do)) {
      const bySlot = Number.isInteger(step.slot) && party && party[step.slot];
      if (!bySlot && !step.species) out.push("it does not say which Pokémon");
      if (!bySlot && step.species && !caughtOne && party && !party.some((m) => m.record && m.record.species === speciesOf(step.species))) {
        out.push(`there is no ${step.species} in the party`);
      }
    }
    if (!world && !["lead", "train", "evs"].includes(step.do)) out.push("this cartridge's maps are not known, so it cannot travel");
    if (step.do === "catch") caughtOne = true;
  }
  return [...new Set(out)];
}

/** What a step could have broken: every Pokémon's moves and held item. */
const inventory = (party) =>
  (party || []).filter((m) => m.record).map((m) => ({ mon: m, moves: m.record.moves.map((v) => v.id), item: m.record.heldItem }));

/**
 * What has gone since `before`, in words, or null.
 *
 * A move swapped on purpose is in `notes`. A held item that is simply gone was
 * a berry being eaten; one that has *become something else*, or appeared, was
 * a menu being pressed at.
 */
export function damage(before, party, notes = [], { lessons = false } = {}) {
  if (!party || party.some((m) => !m.record)) return null;
  for (const was of before) {
    // Clones share a key, so the nearest by experience is asked for.
    const now = party[slotOfMon(party, was.mon, -1)];
    if (!now) return `${was.mon.name} is not in the party any more`;
    const moves = now.record.moves.map((v) => v.id);
    const lost = was.moves.filter((id) => id && !moves.includes(id));
    if (lost.length && !lessons && !notes.some((n) => n.startsWith(was.mon.name) && n.includes("in place of"))) {
      return `${was.mon.name} lost a move`;
    }
    if (now.record.heldItem && now.record.heldItem !== was.item) return `${was.mon.name} is holding something it was not given`;
  }
  return null;
}

/**
 * The same for a step that was asked to make room and teach somebody: what it
 * did beyond putting one in the PC and giving up one move, in words, or null.
 */
export function overswapped(before, state) {
  const { party, storage } = state;
  if (!party || party.some((m) => !m.record)) return null;
  const gone = before.filter((was) => slotOfMon(party, was.mon, -1) < 0);
  if (gone.length > 1) return `${gone.map((g) => g.mon.name).join(" and ")} are not in the party any more`;
  if (party.length < before.length) return "the party is one short";
  if (gone.length && storage && !storage.mons.some((m) => m.species === gone[0].mon.record.species)) return `${gone[0].mon.name} is not in the PC either`;
  let forgotten = 0;
  for (const was of before) {
    const now = party[slotOfMon(party, was.mon, -1)];
    if (!now) continue;
    const moves = now.record.moves.map((v) => v.id);
    forgotten += was.moves.filter((id) => id && !moves.includes(id)).length;
    if (now.record.heldItem && now.record.heldItem !== was.item) return `${was.mon.name} is holding something it was not given`;
  }
  return forgotten > 1 ? "more than one move was lost" : null;
}

/**
 * Run a plan. The interface is the runner's -- `step(state)` answers with
 * `{ keys, done, reason }` -- so it stands wherever a runner stood.
 *
 * `io.mark()` takes a save state and `io.rewind()` goes back to it, and each
 * takes a name for a second one to be kept beside the first. Without them a
 * step is still retried, just never undone.
 */
export function planRunner(plan, { world = null, atlas = null, route = null, io = null, tries = TRIES } = {}) {
  const steps = plan.steps;
  const originals = [];
  const stops = [];
  const notes = [];
  const finishedSteps = [];
  const told = [];
  let at = 0;
  let attempt = 0;
  let current = null; // { run } or { trip }
  let losses = 0;
  // Somewhere that locks behind the player: how far in, and how often the
  // battle there has been lost.
  let stage = null;
  let again = 0;
  let outside = null;
  let returns = 0;
  let toughen = false;
  let shopped = false;
  let shop = null;
  let toughened = 0;
  let want = null;
  let before = [];
  let closing = 0;
  let idle = 0;
  let steady = 0;
  let last = null;
  let battles = 0;
  let heals = 0;

  const run = () => (current && current.run) || null;
  const bank = () => {
    if (!run()) return;
    battles += run().battles;
    heals += run().heals;
    for (const n of run().notes) if (!notes.includes(n)) notes.push(n);
  };

  /**
   * Bring the mark forward, part of the way through a step.
   *
   * Only from somewhere worth coming back to: in the open, with nothing gone
   * that was there when the step began.
   */
  const checkpoint = (state, { stage: at = null, outer = false } = {}) => {
    if (!io || !state.party || state.party.some((m) => !m.record) || state.inBattle || state.fieldLocked === true) return;
    if (damage(before, state.party, [...notes, ...(run() ? run().notes : [])])) return;
    before = inventory(state.party);
    io.mark();
    if (outer) { io.mark("outer"); outside = before; }
    if (at !== stage) { stage = at; again = 0; }
  };

  /** Which Pokémon a step is about, in the party as it is now. */
  const subject = (step, party) => {
    const original = Number.isInteger(step.slot) ? originals[step.slot] : null;
    if (original) {
      const slot = slotOfMon(party, original, -1);
      return slot < 0 ? null : party[slot];
    }
    // Named by species: one caught along the way, for preference, since a
    // plan that meant one already here would have given its slot.
    const id = speciesOf(step.species);
    const all = party.filter((m) => m.record && m.record.species === id);
    return all.find((m) => !originals.some((o) => o && sameKey(o, m))) || all[0] || null;
  };

  const spotFor = (step, state) => {
    if (!step.place || !world) return null;
    const near = world.placesNear(state.position, { code: state.code, ...access(world, state) });
    const map = world.standAt(step.place);
    const found = map && near.find((p) => p.mapGroup === map.mapGroup && p.mapNum === map.mapNum);
    return found ? found.spot : null;
  };

  /** Begin the current step. Returns a reason if it cannot even start. */
  const begin = (step, state) => {
    const party = state.party;
    if (["train", "lead", "evs"].includes(step.do)) {
      want = subject(step, party);
      if (!want) {
        const caught = step.species && finishedSteps.some((s) => s.do === "catch");
        return caught
          ? `The ${step.species} went to the PC, because the party was full`
          : `${step.species || "That Pokémon"} is not in the party`;
      }
    }
    if (WORLDLY.includes(step.do)) {
      const doing = beginWorldly(step, state);
      if (typeof doing === "string") return doing;
      current = { trip: drive(doing, { budget: 60 * 60 * 60 * (step.do === "story" ? 8 : 1.5) }) };
    } else if (step.do === "go") current = { trip: drive(() => goSafely(world, world.standAt(step.place)), { budget: 60 * 60 * 90 }) };
    else if (step.do === "heal") current = { trip: drive(() => healTrip(world, { back: false })) };
    else if (step.do === "lead") current = { trip: drive(() => leadWith(want)) };
    else {
      const named = spotFor(step, state);
      const common = { fleeBelowHp: 0.3, stopBelowHp: 0.12, attempt: named && attempt > 0 ? attempt - 1 : attempt };
      // The named place first, then wherever else will do.
      const spot = attempt === 0 ? named : null;
      if (step.do === "train") {
        current = { run: runner({ ...common, slot: slotOfMon(party, want, 0), stopAtLevel: step.level, ...(spot ? { spot, attempt: 0 } : {}) }, route, world) };
      } else if (step.do === "evs") {
        current = { run: runner({ ...common, slot: slotOfMon(party, want, 0), evs: { stat: statOf(step.stat), target: Math.min(step.level, FULL) }, ...(spot ? { spot, attempt: 0 } : {}) }, route, world) };
      } else {
        current = { run: runner({ ...common, slot: 0, catch: speciesOf(step.species), ...(spot ? { spot, attempt: 0 } : {}) }, route, world) };
      }
    }
    return null;
  };

  const inPlace = (step) => {
    const map = step.place ? world.standAt(step.place) : null;
    return (t) => !map || (t.mapGroup === map.mapGroup && t.mapNum === map.mapNum);
  };

  /** The journey for a step that does something to the world, or in words why
   *  there is not one. */
  const beginWorldly = (step, state) => {
    if (step.do === "pickup") {
      const id = step.item ? itemOf(atlas, step.item) : 0;
      const here = inPlace(step);
      // One if it was named and no number given; everything there otherwise.
      const count = step.count || (step.item || !step.place ? 1 : 99);
      const choose = (survey) => survey.found
        .filter((t) => (t.kind === "item" || t.kind === "hidden") && !t.buried && t.status === "open" && t.steps >= 0)
        .filter((t) => (!id || t.item === id) && here(t) && (step.x === undefined || (t.x === step.x && t.y === step.y)))
        .sort((a, b) => a.steps - b.steps);
      return () => collect(world, atlas, choose, count);
    }
    if (step.do === "story") {
      const goal = goalOf(step.goal);
      if (goal.done(state)) return function* () { return { ok: true, reason: `${goal.text}: already done.` }; };
      return () => goal.run(world, atlas, checkpoint);
    }
    if (step.do === "buy") return () => buy(world, atlas, itemOf(atlas, step.item), step.count || 1);
    if (step.do === "use") {
      const id = itemOf(atlas, step.item);
      want = Number.isInteger(step.slot) ? subject(step, state.party) : null;
      const target = want;
      return function* () {
        let last = null;
        for (let i = 0; i < (step.count || 1); i++) {
          const now = yield 0;
          last = yield* useItem(atlas, id, target ? slotOfMon(now.party, target, step.slot) : 0);
          if (!last.ok) return i > 0 ? { ...last, reason: `used ${i}, then ${last.reason}` } : last;
        }
        return last;
      };
    }
    // Somebody to fight. Called by name, or by what they are and a name, and
    // the nearest if there are several of them.
    const all = called(atlas.survey(state, world), step, world);
    if (!all.length) return `There is no trainer called ${step.trainer}`;
    const left = all.filter((t) => t.status === "open");
    if (!left.length) return all.some((t) => t.status === "done") ? `${step.trainer} has already been beaten` : `${step.trainer} is not there at the moment`;
    const near = left.filter((t) => t.steps >= 0).sort((a, b) => a.steps - b.steps);
    if (!near.length) return `There is no way to walk to ${step.trainer} yet`;
    want = Number.isInteger(step.slot) ? subject(step, state.party) : null;
    const lead = want;
    return () => fight(world, near[0], { lead, checkpoint });
  };

  /** Did it happen? Asked of the game rather than of whoever did it. */
  const went = (step, state, out) => {
    const party = state.party || [];
    switch (step.do) {
      case "go": {
        const to = world.standAt(step.place);
        const here = state.position;
        return !!here && here.map.mapGroup === to.mapGroup && here.map.mapNum === to.mapNum;
      }
      case "heal": return party.length > 0 && party.every((m) => m.hp === m.maxHp);
      case "lead": return sameKey(party[0], want);
      case "train": { const m = party[slotOfMon(party, want, -1)]; return !!m && m.level >= step.level; }
      case "evs": {
        const m = party[slotOfMon(party, want, -1)];
        if (!m || !m.record) return false;
        return m.record.evs[STATS[statOf(step.stat)].key] >= Math.min(step.level, FULL) || totalOf(m.record.evs) >= MAX_TOTAL;
      }
      // These finish by asking the save themselves -- a flag, or a count in
      // the bag -- so their word is the game's.
      case "catch": case "pickup": case "buy": case "use": case "fight": return !!(out && out.ok);
      case "story": return goalOf(step.goal).done(state) && !state.inBattle && !!(out && out.ok);
      default: return false;
    }
  };

  const over = (extra) => ({ keys: 0, done: true, ...extra });

  const api = {
    get steps() { return steps; },
    get index() { return at; },
    get stops() { return stops.slice(); },
    get finished() { return finishedSteps.slice(); },
    get notes() { return run() ? [...new Set([...notes, ...run().notes])] : notes.slice(); },
    get battles() { return battles + (run() ? run().battles : 0); },
    get heals() { return heals + (run() ? run().heals : 0); },
    get phase() { return run() ? run().phase : "seek"; },
    get mode() { return run() ? run().mode : current ? "journey" : "grind"; },
    get trip() { return run() ? run().trip : steps[at] ? steps[at].do : null; },
    get healBecause() { return run() ? run().healBecause : null; },
    get worstHit() { return run() ? run().worstHit : 0; },
    get confined() { return run() ? run().confined : null; },
    get menuBlind() { return run() ? run().menuBlind : false; },
    get strangeFn() { return run() ? run().strangeFn : 0; },
    /** Which Pokémon this is about right now, for the readout. */
    subjectOf(party) {
      if (!party) return null;
      return want ? party[slotOfMon(party, want, 0)] : party[0];
    },

    step(state) {
      const party = state && state.party;

      // Everyone who was here at the start, by identity, once all of them can
      // be read. Slots in the plan mean these, however the party moves after.
      if (!originals.length) {
        if (!party || party.some((m) => !m.record)) {
          return ++idle > 600 ? over({ reason: "The party could not be read." }) : { keys: 0 };
        }
        originals.push(...party);
        idle = 0;
      }

      if (closing > 0) {
        // B closes whatever a failed attempt left open. Not on a question
        // about moves, where B is an answer.
        closing -= 1;
        const answer = learnKeys(state, closing % 20 < 6);
        return { keys: answer !== null ? answer : closing % 20 < 6 && state.screen !== "evolution" ? BTN.B : 0 };
      }
      if (idle > 0) { idle -= 1; return { keys: 0 }; }

      const step = steps[at];
      if (!current) {
        if (!party || party.some((m) => !m.record)) return { keys: 0 };
        if (shop) {
          shop = null;
          const list = shoppingList(state, atlas, world);
          if (list) {
            notes.push(`It lost, so it bought ${list.count} × ${atlas.itemName(list.id)} for ₽${list.cost.toLocaleString()}`);
            current = { toughening: true, trip: drive(() => restock(world, atlas), { budget: 60 * 60 * 30 }) };
            return { keys: 0 };
          }
        }
        if (toughen) {
          toughen = false;
          const slot = strongest(party);
          const level = Math.min(100, party[slot].level + 2);
          notes.push(`It kept losing, so ${party[slot].name} trained to level ${level} first`);
          current = { toughening: true, run: runner({ slot, stopAtLevel: level, fleeBelowHp: 0.3, stopBelowHp: 0.12, attempt: 0 }, route, world) };
          return { keys: 0 };
        }
        // Start from the overworld with the controls free, so that the mark
        // is a place worth coming back to.
        if (!state.inBattle && (state.fieldLocked === true || (state.screen !== undefined && state.screen !== "overworld")) && steady < 900) {
          steady += 1;
          return { keys: steady % 24 < 4 ? BTN.B : 0 };
        }
        steady = 0;
        if (attempt === 0) {
          before = inventory(party);
          if (io) io.mark();
        }
        const no = begin(step, state);
        if (no) return over({ reason: `${no}.`, final: true, failed: at });
      }

      const out = current.trip ? current.trip.step(state) : current.run.step(state);
      if (!out.done) { last = out; return { keys: out.keys }; }

      const result = current.trip ? out.result || {} : out;
      if (current.toughening) {
        // Whatever came of the training, back to the one who won. Unless what
        // came of it was losing to somebody else, which did not happen either.
        if (result.lost && io) io.rewind();
        bank();
        current = null;
        attempt = 0;
        losses = 0;
        idle = 37;
        return { keys: 0 };
      }
      const good = went(step, state, result);
      bank();
      // One step puts somebody in the PC and gives up a move, and says so. One
      // of each is what was agreed to, and no more.
      const goal = step.do === "story" ? goalOf(step.goal) : null;
      const broken = goal && goal.swaps ? overswapped(before, state) : damage(before, party, notes, { lessons: !!(goal && goal.lessons) });
      // Losing costs half the money and wakes up somewhere else. The game was
      // marked before the step began, so it never has to have happened.
      const lost = !!result.lost;
      current = null;

      if (good && !broken) {
        finishedSteps.push(step);
        if (result.reason) told.push(result.reason);
        attempt = 0;
        losses = 0;
        toughened = 0;
        shopped = false;
        stage = null;
        again = 0;
        outside = null;
        returns = 0;
        at += 1;
        want = null;
        if (at >= steps.length) {
          return over({ ok: true, final: true, reason: told.length ? told.join(" ") : steps.length > 1 ? "Every step is done." : `Done: ${stepText(step, null)}.` });
        }
        return { keys: 0 };
      }

      const why = broken ? `${broken}, so the game was put back`
        : lost ? `${result.reason || "it lost"}${io ? ", so the game was put back to before it" : ""}`
        : result.reason || "it did not work";
      // Behind a locked door there is no shop and nowhere to train. The same
      // battle again, a different moment, is worth a good few tries, because
      // so much of one is luck. After that it is back outside to do better.
      if (goal && goal.sealed && lost && outside && io) {
        stops.push(why);
        again += 1;
        if (again <= SEALED_TRIES) { io.rewind(); idle = again * 37; return { keys: 0 }; }
        if (returns < 4) {
          returns += 1;
          io.rewind("outer");
          before = outside;
          stage = null;
          again = 0;
          current = { toughening: true, trip: drive(() => goal.toughen(world, atlas, returns), { budget: 60 * 60 * 60 * 6 }) };
          notes.push(`It kept losing, so the team trained some more first`);
          return { keys: 0 };
        }
        return over({ reason: why, failed: at, exhausted: true });
      }
      if ((broken || lost) && io) io.rewind();
      // Some answers do not improve with asking: no balls, no such Pokémon
      // here, nobody left standing, no way to walk there.
      if (!broken && !lost && (result.final || result.unreachable)) {
        return over({ reason: why, failed: at });
      }
      // Twice is not bad luck. Going again as they are is what anybody would
      // stop doing, so a couple of levels first -- and only so often, because
      // some people cannot be beaten this week.
      if (lost) losses += 1;
      // First the shop. It is quicker than training, and a bag with one
      // potion in it and ₽65,000 is how Giovanni won twice.
      if (lost && !shopped && world && atlas) {
        shopped = true;
        shop = true;
        stops.push(why);
        idle = 37;
        return { keys: 0 };
      }
      if (losses >= 2 && toughened < 3 && party && party.length) {
        toughened += 1;
        toughen = true;
        stops.push(why);
        idle = 37;
        return { keys: 0 };
      }
      if (attempt >= tries) return over({ reason: why, failed: at, exhausted: true });
      attempt += 1;
      stops.push(why);
      closing = (broken || lost) && io ? 0 : 120;
      // A different moment, so the same press does not land the same way.
      idle = attempt * 37;
      return { keys: 0 };
    },
  };
  return api;
}
