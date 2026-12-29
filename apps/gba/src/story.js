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
import { access, choose, hearOut, pressUntil } from "./journey.js";
import { settle } from "./drive.js";

const LIFT_KEY = 356;
const SILPH_SCOPE = 359;
const CARD_KEY = 355;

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
];

const plain = (s) => String(s || "").toUpperCase().replace(/É/g, "E").replace(/[^A-Z0-9]/g, "");

/** The milestone somebody means, or null. */
export const goalOf = (name) => STORY.find((g) => plain(g.id) === plain(name)) || null;

/** A milestone and everything before it that is still to be done, in order. */
export function chainTo(goal, state) {
  const out = [];
  const visit = (g) => {
    if (out.includes(g) || g.done(state)) return;
    g.needs.forEach((n) => visit(goalOf(n)));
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
