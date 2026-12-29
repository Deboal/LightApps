// story.js — the parts of the game that are done in order.
//
// A wall can be walked round and a trainer beaten, but a Snorlax wants a flute
// that an old man gives you once you have fetched him from a tower that is
// full of ghosts until you own a thing Giovanni has. None of that is on a map.
// So it is written down here, one row a milestone: what has to come first,
// the flag that says it has happened, and how to do it.
//
// Each is its own step in a plan. That is the point of cutting it up: a step
// is marked before it starts, so losing to Giovanni costs the walk back to
// Giovanni and not the LIFT KEY as well.

import { approach, fight, ready, seeThrough, speak, walkInto } from "./actions.js";
import { bringIn, surferFor, teach } from "./boxes.js";
import { access, canSurf, choose, goSafely, goTo, hearOut, pressUntil } from "./journey.js";
import { BTN } from "./buttons.js";
import { hold, settle } from "./drive.js";
import { pressing } from "./switches.js";

const LIFT_KEY = 356;
const SILPH_SCOPE = 359;
const CARD_KEY = 355;
const HM_SURF = 341;
const MOVE_SURF = 57;
const SAFARI = 0x800;
const SWITCH = 0x26c;
const SECRET_KEY = 0x1a8;

/** Somebody or something on a named map, as a row of the atlas if it is in
 *  there and as a bare position if it is not. */
function at(world, atlas, name, x, y) {
  const m = world.meta.maps.find((o) => o.name === name);
  const row = atlas.on(m.g, m.n).find((t) => t.x === x && t.y === y && t.kind !== "hidden");
  return { kind: "person", ...row, x, y, mapGroup: m.g, mapNum: m.n };
}

/** Beat these in order, leaving out whoever is beaten already. */
function* beat(world, foes, checkpoint) {
  for (const foe of foes) {
    const state = yield* settle(6);
    if (foe.flags.some((f) => state.flag(f))) continue;
    const out = yield* fight(world, foe, { checkpoint });
    if (!out.ok) return out;
  }
  return { ok: true };
}

const flag = (id) => (s) => !!s.flag && s.flag(id);

/** The nearest yes-or-no, answered. `row` is 0 for yes and 1 for no. */
function* reply(row) {
  const asked = yield* pressUntil(["yesNo"], { limit: 1200 });
  if (!asked.ok) { yield* hearOut(); return { ok: false, reason: "the question never came" }; }
  return yield* choose(row);
}

/** Out of the Safari Zone by the gate, which asks if you are sure, and where
 *  B would send you back in. */
function* leaveSafari(world, gate) {
  const inSafari = flag(SAFARI);
  for (let attempt = 0; attempt < 4 && inSafari(yield* settle(10)); attempt++) {
    const out = yield* goTo(world, { ...gate, x: 26, y: 29 });
    if (!out.ok) { yield* settle(60); continue; }
    yield* hold(BTN.DOWN, 40);
    const yes = yield* reply(0);
    if (!yes.ok) continue;
    const seen = yield* seeThrough();
    if (!seen.ok) return seen;
  }
  return inSafari(yield* settle(10)) ? { ok: false, reason: "could not get out of the Safari Zone" } : { ok: true };
}

/** Everything in Pokémon Mansion that works the switch. */
const STATUES = [["PokemonMansion_1F", 5, 5], ["PokemonMansion_2F", 2, 16], ["PokemonMansion_3F", 12, 5], ["PokemonMansion_B1F", 24, 29], ["PokemonMansion_B1F", 27, 5]];

/** Get to one of `targets`, pressing whatever has to be pressed on the way. */
function* byTheSwitches(world, atlas, targets) {
  const statues = STATUES.map(([name, x, y]) => { const t = at(world, atlas, name, x, y); return { mapGroup: t.mapGroup, mapNum: t.mapNum, x, y }; });
  for (let turn = 0; turn < 12; turn++) {
    const state = yield* settle(10);
    const way = pressing(world, state, targets, statues, SWITCH);
    if (!way) return { ok: false, reason: "there is no way through the Mansion from here" };
    if (!way.press.length) return yield* goSafely(world, targets);
    const was = state.flag(SWITCH);
    const met = yield* approach(world, { ...way.press[0], kind: "person" });
    if (!met.ok) return met;
    if (!met.battle) { const yes = yield* reply(0); if (!yes.ok) continue; }
    const seen = yield* seeThrough();
    if (!seen.ok) return seen;
    if ((yield* settle(10)).flag(SWITCH) === was) yield* settle(30);
  }
  return { ok: false, reason: "the switches went round in circles" };
}

/** Blaine's six machines: where each is, its flag, and the row of the answer. */
const QUIZ = [[22, 10, 0x265, 0], [15, 2, 0x267, 1], [13, 10, 0x268, 1], [13, 17, 0x269, 1], [1, 18, 0x26a, 0], [1, 10, 0x26b, 1]];

export const STORY = [
  {
    id: "TEA", text: "Get TEA for the thirsty guards", why: "lets you through Saffron City",
    needs: [], sets: [0x2a6], done: flag(0x2a6),
    *run(world, atlas) { return yield* speak(world, at(world, atlas, "CeladonCity_Condominiums_1F", 2, 9), this.done); },
  },
  {
    id: "ROCKET HIDEOUT", text: "Find the way into the Rocket Hideout", why: "is under the Celadon Game Corner",
    needs: [], sets: [0x26d], done: flag(0x26d),
    *run(world, atlas, checkpoint) {
      const won = yield* beat(world, [at(world, atlas, "CeladonCity_GameCorner", 11, 2)], checkpoint);
      if (!won.ok) return won;
      return yield* speak(world, at(world, atlas, "CeladonCity_GameCorner", 11, 1), this.done);
    },
  },
  {
    id: "LIFT KEY", text: "Get the LIFT KEY", why: "works the lift in the Rocket Hideout",
    needs: ["ROCKET HIDEOUT"], sets: [0x2a5], has: [LIFT_KEY], done: flag(0x2a5),
    *run(world, atlas, checkpoint) {
      const won = yield* beat(world, [at(world, atlas, "RocketHideout_B4F", 4, 2)], checkpoint);
      if (!won.ok) return won;
      return yield* speak(world, at(world, atlas, "RocketHideout_B4F", 3, 2), this.done);
    },
  },
  {
    id: "SILPH SCOPE", text: "Beat Giovanni and take the SILPH SCOPE", why: "shows the ghosts in the Pokémon Tower for what they are",
    needs: ["LIFT KEY"], sets: [0x66e, 0x66f, 0x65c], has: [SILPH_SCOPE], done: (s) => !!s.has && s.has(SILPH_SCOPE),
    *run(world, atlas, checkpoint) {
      const won = yield* beat(world, [[19, 14], [16, 14], [19, 4]].map(([x, y]) => at(world, atlas, "RocketHideout_B4F", x, y)), checkpoint);
      if (!won.ok) return won;
      return yield* speak(world, at(world, atlas, "RocketHideout_B4F", 20, 5), this.done);
    },
  },
  {
    id: "MR. FUJI", text: "Rescue Mr. Fuji from the Pokémon Tower", why: "has to happen before he will give anybody anything",
    needs: ["SILPH SCOPE"], sets: [0x23c], done: flag(0x23c),
    *run(world, atlas) {
      // Seven floors, your rival, a ghost and three Rockets, and the way up is
      // the only way: everybody met on it is met by walking.
      const well = yield* ready(world);
      if (!well.ok) return well;
      return yield* speak(world, at(world, atlas, "PokemonTower_7F", 11, 4), this.done);
    },
  },
  {
    id: "POKé FLUTE", text: "Get the POKé FLUTE from Mr. Fuji", why: "wakes a sleeping SNORLAX",
    needs: ["MR. FUJI"], sets: [0x23d], done: flag(0x23d),
    *run(world, atlas) { return yield* speak(world, at(world, atlas, "LavenderTown_VolunteerPokemonHouse", 3, 3), this.done); },
  },
  {
    id: "SNORLAX", text: "Wake the SNORLAX on Route 12", why: "opens the road to Fuchsia City",
    needs: ["POKé FLUTE"], sets: [0x054], done: flag(0x054),
    *run(world, atlas) {
      const well = yield* ready(world);
      if (!well.ok) return well;
      const met = yield* approach(world, { ...at(world, atlas, "Route12", 14, 70), done: this.done });
      if (!met.ok) return met;
      if (!met.already) {
        // "Want to use the POKé FLUTE?" One of the few questions here that
        // wants a yes, so it is waited for by name and answered by its row.
        const asked = yield* pressUntil(["yesNo"]);
        if (!asked.ok) { yield* hearOut(); return { ok: false, reason: "the SNORLAX did not stir" }; }
        const yes = yield* choose(0);
        if (!yes.ok) return yes;
        const out = yield* seeThrough();
        if (!out.ok) return { ...out, reason: out.lost ? "the SNORLAX won" : out.reason };
      }
      return { ok: this.done(yield* settle(20)), reason: "Woke the SNORLAX." };
    },
  },
  {
    id: "CARD KEY", text: "Get the CARD KEY from Silph Co.", why: "opens the locked doors in Silph Co.",
    needs: ["TEA", "MR. FUJI"], sets: [0x192], has: [CARD_KEY], done: (s) => !!s.has && s.has(CARD_KEY),
    *run(world, atlas) {
      const well = yield* ready(world);
      if (!well.ok) return well;
      return yield* speak(world, at(world, atlas, "SilphCo_5F", 22, 21), this.done);
    },
  },
  {
    id: "SILPH CO.", text: "Drive Team Rocket out of Silph Co.", why: "opens Sabrina's Gym, and has your rival and Giovanni in it",
    needs: ["CARD KEY"], sets: [0x03e, 0x04e, 0x053], done: flag(0x03e),
    *run(world, atlas, checkpoint) {
      const tile = (name, x, y) => { const { mapGroup, mapNum } = at(world, atlas, name, x, y); return { mapGroup, mapNum, x, y }; };
      const rivalGone = flag(0x04e);
      if (!rivalGone(yield* settle(6))) {
        const won = yield* walkInto(world, tile("SilphCo_7F", 4, 5), [tile("SilphCo_7F", 2, 4), tile("SilphCo_7F", 2, 5)], rivalGone, { checkpoint, foe: "your rival" });
        if (!won.ok) return won;
      }
      return yield* walkInto(world, [tile("SilphCo_11F", 5, 18), tile("SilphCo_11F", 6, 18)], [tile("SilphCo_11F", 5, 15), tile("SilphCo_11F", 6, 15)], this.done, { checkpoint, foe: "Giovanni" });
    },
  },
  {
    id: "MASTER BALL", text: "Collect the MASTER BALL from Silph Co.'s president", why: "catches anything without fail, once",
    needs: ["SILPH CO."], sets: [0x250], done: flag(0x250),
    *run(world, atlas) { return yield* speak(world, at(world, atlas, "SilphCo_11F", 9, 9), this.done); },
  },
  {
    id: "LAPRAS", text: "Collect the LAPRAS from Silph Co.", why: "is a gift from one of the staff, and can learn SURF",
    needs: ["SILPH CO."], sets: [0x246], done: flag(0x246),
    // It asks about a nickname, and B is no.
    *run(world, atlas) { return yield* speak(world, at(world, atlas, "SilphCo_7F", 0, 7), this.done); },
  },
  {
    id: "KOGA", text: "Beat Koga, whose badge lets Pokémon SURF", why: "lets a Pokémon SURF outside a battle",
    needs: ["SNORLAX"], sets: [0x824], badge: 16, done: (s) => !!(s.badges & 16),
    *run(world, atlas, checkpoint) { return yield* fight(world, at(world, atlas, "FuchsiaCity_Gym", 7, 13), { checkpoint }); },
  },
  {
    id: "HM SURF", text: "Get the SURF machine from the Safari Zone", why: "is what teaches a Pokémon to SURF",
    needs: ["SNORLAX"], sets: [0x239], done: (s) => flag(0x239)(s) && !flag(SAFARI)(s),
    *run(world, atlas) {
      const centre = at(world, atlas, "SafariZone_Center", 26, 29);
      const gate = at(world, atlas, "FuchsiaCity_SafariZone_Entrance", 4, 4);
      for (let visit = 0; visit < 3 && !flag(0x239)(yield* settle(10)); visit++) {
        const state = yield* settle(10);
        if (!flag(SAFARI)(state)) {
          if (state.bag && state.bag.money < 500) return { ok: false, final: true, reason: "the Safari Zone costs ₽500 and there is not that much" };
          const well = yield* ready(world);
          if (!well.ok) return well;
          const there = yield* goSafely(world, { mapGroup: gate.mapGroup, mapNum: gate.mapNum, x: 4, y: 4 });
          if (!there.ok) return there;
          // The turnstile stops whoever walks up to it and asks for the money.
          yield* hold(BTN.UP, 30);
          const yes = yield* reply(0);
          if (!yes.ok) return yes;
          const seen = yield* seeThrough();
          if (!seen.ok) return seen;
          yield* settle(60);
        }
        // Three hundred steps of the six hundred a visit is good for. Being
        // called back early is another visit and not a failure.
        const got = yield* speak(world, at(world, atlas, "SafariZone_SecretHouse", 6, 5), flag(0x239));
        if (got.lost) return got;
      }
      if (!flag(0x239)(yield* settle(10))) return { ok: false, reason: "did not get as far as the Secret House" };
      return yield* leaveSafari(world, { mapGroup: centre.mapGroup, mapNum: centre.mapNum });
    },
  },
  {
    id: "SURF", text: "Teach somebody SURF", why: "opens the sea, and with it Cinnabar Island",
    needs: (s) => (surferFor(s) ? ["KOGA", "HM SURF"] : ["KOGA", "HM SURF", "LAPRAS"]),
    sets: [], surfs: true, swaps: true, done: canSurf,
    *run(world, atlas) {
      let who = surferFor(yield* settle(10));
      if (!who) return { ok: false, final: true, reason: "nobody in the party or the PC can learn SURF" };
      let left = null;
      if (!who.mon) {
        const out = yield* bringIn(world, who.species);
        if (!out.ok) return out;
        left = out.left;
        who = surferFor(yield* settle(10));
        if (!who || !who.mon) return { ok: false, reason: "they did not come out of the PC" };
      }
      const taught = who.ready ? { ok: true } : yield* teach(atlas, HM_SURF, MOVE_SURF, who.mon);
      if (!taught.ok) return taught;
      return { ok: true, reason: `${left ? `${left} went to the PC to make room. ` : ""}${who.mon.name} learned SURF${taught.gave ? ` in place of ${taught.gave}` : ""}.` };
    },
  },
  {
    id: "SECRET KEY", text: "Get the SECRET KEY from Pokémon Mansion", why: "unlocks Blaine's Gym",
    needs: ["SURF"], sets: [SECRET_KEY], done: flag(SECRET_KEY),
    *run(world, atlas) {
      const well = yield* ready(world);
      if (!well.ok) return well;
      const key = at(world, atlas, "PokemonMansion_B1F", 5, 7);
      const door = yield* goSafely(world, { mapGroup: at(world, atlas, "PokemonMansion_1F", 8, 31).mapGroup, mapNum: at(world, atlas, "PokemonMansion_1F", 8, 31).mapNum });
      if (!door.ok) return door;
      const beside = [[5, 8], [4, 7], [6, 7], [5, 6]].filter(([x, y]) => world.gridOf(key.mapGroup, key.mapNum).at(x, y)).map(([x, y]) => ({ mapGroup: key.mapGroup, mapNum: key.mapNum, x, y }));
      if (!this.done(yield* settle(10))) {
        const there = yield* byTheSwitches(world, atlas, beside);
        if (!there.ok) return there;
        const got = yield* speak(world, key, this.done);
        if (!got.ok) return got;
      }
      // And out again, which the doors have opinions about too.
      const island = at(world, atlas, "CinnabarIsland", 8, 4);
      return yield* byTheSwitches(world, atlas, [{ mapGroup: island.mapGroup, mapNum: island.mapNum }]);
    },
  },
  {
    id: "BLAINE'S QUIZ", text: "Answer the quizzes in Blaine's Gym", why: "opens the way to Blaine",
    needs: ["SECRET KEY"], sets: QUIZ.map((q) => q[2]), done: (s) => QUIZ.every((q) => flag(q[2])(s)),
    *run(world, atlas) {
      const well = yield* ready(world);
      if (!well.ok) return well;
      for (const [x, y, answered, answer] of QUIZ) {
        for (let attempt = 0; attempt < 4 && !flag(answered)(yield* settle(10)); attempt++) {
          const met = yield* approach(world, { ...at(world, atlas, "CinnabarIsland_Gym", x, y), kind: "person", done: flag(answered) });
          if (!met.ok) return met;
          if (!met.already && !met.battle) yield* reply(answer);
          const seen = yield* seeThrough();
          if (!seen.ok) return seen;
        }
        if (!flag(answered)(yield* settle(10))) return { ok: false, reason: "one of the quiz machines would not have it" };
      }
      return { ok: true };
    },
  },
];

const plain = (s) => String(s || "").toUpperCase().replace(/É/g, "E").replace(/[^A-Z0-9]/g, "");

/** The milestone somebody means, or null. */
export const goalOf = (name) => STORY.find((g) => plain(g.id) === plain(name)) || null;

/** A milestone and everything before it that is still to be done, in order. */
export function chainTo(goal, state) {
  const out = [];
  const visit = (g) => {
    if (out.includes(g) || g.done(state)) return;
    (typeof g.needs === "function" ? g.needs(state) : g.needs).forEach((n) => visit(goalOf(n)));
    out.push(g);
  };
  visit(goal);
  return out;
}

/** This save as it would be with some of the story done. */
export function supposing(state, goals) {
  const sets = new Set(goals.flatMap((g) => g.sets));
  const things = new Set(goals.flatMap((g) => g.has || []));
  return {
    ...state,
    badges: goals.reduce((b, g) => b | (g.badge || 0), state.badges),
    surfs: state.surfs || goals.some((g) => g.surfs),
    tea: state.tea || sets.has(0x2a6),
    flag: (id) => sets.has(id) || (!!state.flag && state.flag(id)),
    has: (id) => things.has(id) || (!!state.has && state.has(id)),
  };
}

/**
 * What has to be done in the story before `test(state)` holds: a list, empty
 * if it holds already, or null if nothing written down here would do it.
 */
export function whatOpens(state, test) {
  if (test(state)) return [];
  let best = null;
  for (const goal of STORY) {
    const chain = chainTo(goal, state);
    if (!chain.length || (best && chain.length >= best.length)) continue;
    if (test(supposing(state, chain))) best = chain;
  }
  return best;
}

/** Whether a place can be walked to, on a save that may be a supposition. */
export const canReach = (world, state, target) => !!target && !!world.travel(state.position, target, access(world, state));

/**
 * The same question as `whatOpens`, for many maps at once: one search of the
 * world a milestone, however many places are asked about.
 */
export function openings(world, state) {
  let made = null;
  return (index) => {
    if (!made) {
      made = STORY.map((goal) => chainTo(goal, state)).filter((c) => c.length).sort((a, b) => a.length - b.length)
        .map((chain) => ({ chain, reached: world.reached(state.position, access(world, supposing(state, chain))) }));
    }
    const found = made.find((m) => m.reached && m.reached.any(index));
    return found ? found.chain : null;
  };
}
