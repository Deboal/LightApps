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
import { goTo, healTrip, leadWith, access } from "./journey.js";
import { STATS, FULL, MAX_TOTAL, statOf, totalOf } from "./evs.js";
import { learnKeys } from "./prompts.js";
import { runner } from "./policy.js";
import { sameKey, slotOfMon, TRIES } from "./recovery.js";
import { SPECIES, speciesOf } from "./wild.js";

/** "CeruleanCity_Mart" as somebody would say it. */
export const placeName = (name) =>
  String(name || "").replace(/_/g, " ").replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/Pokemon/g, "Pokémon");

const nameOf = (step, mon) =>
  (mon && mon.name) || (step.species ? SPECIES[speciesOf(step.species)] || step.species : "it");

/** A step in words, for the list on screen. */
export function stepText(step, party) {
  const mon = Number.isInteger(step.slot) && party ? party[step.slot] : null;
  const at = step.place ? ` at ${placeName(step.place)}` : "";
  switch (step.do) {
    case "go": return `Go to ${placeName(step.place)}`;
    case "heal": return "Heal at the nearest Pokémon Center";
    case "lead": return `Put ${nameOf(step, mon)} first`;
    case "train": return `Train ${nameOf(step, mon)} to level ${step.level}${at}`;
    case "evs": return `Raise ${nameOf(step, mon)}'s ${STATS[statOf(step.stat)] ? STATS[statOf(step.stat)].label : "?"} effort to ${step.level}${at}`;
    case "catch": return `Catch a ${nameOf(step, null)}${at}`;
    default: return step.do;
  }
}

/**
 * What is wrong with a plan, before anything moves. Empty means it can run.
 *
 * The schema makes a plan well-formed. It cannot make "Route 99" exist.
 */
export function problemsWith(plan, { party, world }) {
  const out = [];
  const steps = plan && plan.steps;
  if (!Array.isArray(steps) || steps.length === 0) return ["there is nothing in this plan to do"];
  let caughtOne = false;
  for (const step of steps) {
    if (!["go", "heal", "lead", "train", "evs", "catch"].includes(step.do)) { out.push(`"${step.do}" is not something it can do`); continue; }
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
export function damage(before, party, notes = []) {
  if (!party || party.some((m) => !m.record)) return null;
  for (const was of before) {
    // Clones share a key, so the nearest by experience is asked for.
    const now = party[slotOfMon(party, was.mon, -1)];
    if (!now) return `${was.mon.name} is not in the party any more`;
    const moves = now.record.moves.map((v) => v.id);
    const lost = was.moves.filter((id) => id && !moves.includes(id));
    if (lost.length && !notes.some((n) => n.startsWith(was.mon.name) && n.includes("in place of"))) {
      return `${was.mon.name} lost a move`;
    }
    if (now.record.heldItem && now.record.heldItem !== was.item) return `${was.mon.name} is holding something it was not given`;
  }
  return null;
}

/**
 * Run a plan. The interface is the runner's -- `step(state)` answers with
 * `{ keys, done, reason }` -- so it stands wherever a runner stood.
 *
 * `io.mark()` takes a save state and `io.rewind()` goes back to it. Without
 * them a step is still retried, just never undone.
 */
export function planRunner(plan, { world = null, route = null, io = null, tries = TRIES } = {}) {
  const steps = plan.steps;
  const originals = [];
  const stops = [];
  const notes = [];
  const finishedSteps = [];
  let at = 0;
  let attempt = 0;
  let current = null; // { run } or { trip }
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
    if (step.do === "go") current = { trip: drive(() => goTo(world, world.standAt(step.place))) };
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
      case "catch": return !!(out && out.ok);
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
      const good = went(step, state, result);
      bank();
      const broken = damage(before, party, notes);
      current = null;

      if (good && !broken) {
        finishedSteps.push(step);
        attempt = 0;
        at += 1;
        want = null;
        if (at >= steps.length) {
          return over({ ok: true, final: true, reason: result.reason || (steps.length > 1 ? "Every step is done." : `Done: ${stepText(step, null)}.`) });
        }
        return { keys: 0 };
      }

      const why = broken ? `${broken}, so the game was put back` : result.reason || "it did not work";
      if (broken && io) io.rewind();
      // Some answers do not improve with asking: no balls, no such Pokémon
      // here, nobody left standing, no way to walk there.
      if (!broken && (result.final || result.unreachable)) {
        return over({ reason: why, failed: at });
      }
      if (attempt >= tries) return over({ reason: why, failed: at, exhausted: true });
      attempt += 1;
      stops.push(why);
      closing = broken ? 0 : 120;
      // A different moment, so the same press does not land the same way.
      idle = attempt * 37;
      return { keys: 0 };
    },
  };
  return api;
}
