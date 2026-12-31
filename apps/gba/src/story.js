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

import { FOR_A_CAVE, approach, fight, provision, ready, seeThrough, speak, tend, walkInto } from "./actions.js";
import { pushTo } from "./boulders.js";
import { league, lessons, prepareTeam, readyForLeague } from "./champion.js";
import { bringIn, pusherFor, surferFor, teach } from "./boxes.js";
import { access, canPush, canSurf, choose, goSafely, goTo, hearOut, pressUntil } from "./journey.js";
import { BTN } from "./buttons.js";
import { hold, settle } from "./drive.js";
import { pressing } from "./switches.js";

const LIFT_KEY = 356;
const SILPH_SCOPE = 359;
const CARD_KEY = 355;
const HM_SURF = 341;
const HM_STRENGTH = 342;
const MOVE_SURF = 57;
const MOVE_STRENGTH = 70;
const GOLD_TEETH = 0x189;
const AT_THE_LEAGUE = 0x899;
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

/**
 * Fetch something from inside the Safari Zone: pay, walk to it, and come out.
 *
 * Six hundred steps a visit, and being called back early is another visit and
 * not a failure.
 */
function* safari(world, atlas, thing, done, extra = null) {
  const centre = at(world, atlas, "SafariZone_Center", 26, 29);
  const gate = at(world, atlas, "FuchsiaCity_SafariZone_Entrance", 4, 4);
  for (let visit = 0; visit < 3 && !done(yield* settle(10)); visit++) {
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
    const got = yield* speak(world, thing, done);
    if (got.lost) return got;
    // Something else worth having on the way out. Not getting it is no harm.
    if (got.ok && extra && !extra.done(yield* settle(10))) yield* speak(world, extra.thing, extra.done);
  }
  if (!done(yield* settle(10))) return { ok: false, reason: "did not get that far before the Safari Zone called time" };
  return yield* leaveSafari(world, { mapGroup: centre.mapGroup, mapNum: centre.mapNum });
}

/** One of the Leaders, as a thing to be done: the badge is what the story wants. */
const badge = (id, gym, x, y, bit, needs, text, why) => ({
  id, text, why, needs, sets: [], badge: bit, done: (s) => !!(s.badges & bit),
  *run(world, atlas, checkpoint) { return yield* fight(world, at(world, atlas, gym, x, y), { checkpoint }); },
});

/**
 * Victory Road's boulders, in the order they have to be done: which, where it
 * goes, and what says it has gone there. How to push them is worked out. The
 * fourth is pushed down a hole, and is the fifth when it lands.
 */
const pressed = (id) => (s) => !!s.var && s.var(id) === 100;
const BOULDERS = [
  ["VictoryRoad_1F", 7, 18, 20, 16, pressed(0x4064)],
  ["VictoryRoad_2F", 6, 17, 2, 19, pressed(0x4065)],
  ["VictoryRoad_3F", 32, 5, 7, 7, pressed(0x4067)],
  ["VictoryRoad_3F", 33, 18, 34, 18, (s) => flag(0x59)(s) && !flag(0x58)(s)],
  ["VictoryRoad_2F", 33, 19, 14, 19, pressed(0x4066)],
];
const RIVAL = [435, 436, 437].map((n) => 0x500 + n);

/** Everything in Pokémon Mansion that works the switch. */
const STATUES = [["PokemonMansion_1F", 5, 5], ["PokemonMansion_2F", 2, 16], ["PokemonMansion_3F", 12, 5], ["PokemonMansion_B1F", 24, 29], ["PokemonMansion_B1F", 27, 5]];

/** Get to one of `targets`, pressing whatever has to be pressed on the way. */
function* byTheSwitches(world, atlas, targets) {
  const statues = STATUES.map(([name, x, y]) => { const t = at(world, atlas, name, x, y); return { mapGroup: t.mapGroup, mapNum: t.mapNum, x, y }; });
  let last = null;
  for (let turn = 0; turn < 16; turn++) {
    const state = yield* settle(10);
    const way = pressing(world, state, targets, statues, SWITCH);
    if (!way) return last || { ok: false, reason: "there is no way through the Mansion from here" };
    // A walk can break off to a nurse, and to come back in by the front door is
    // to be on the wrong side of the doors again. So it is worked out afresh.
    if (!way.press.length) {
      last = yield* goSafely(world, targets);
      if (last.ok || last.lost) return last;
      continue;
    }
    const was = state.flag(SWITCH);
    const met = yield* approach(world, { ...way.press[0], kind: "person" });
    if (met.lost) return met;
    if (!met.ok) { last = met; continue; }
    if (!met.battle) { const yes = yield* reply(0); if (!yes.ok) continue; }
    const seen = yield* seeThrough();
    if (!seen.ok) return seen;
    if ((yield* settle(10)).flag(SWITCH) === was) yield* settle(30);
  }
  return last || { ok: false, reason: "the switches went round in circles" };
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
      return yield* safari(world, atlas, at(world, atlas, "SafariZone_SecretHouse", 6, 5), flag(0x239),
        { thing: at(world, atlas, "SafariZone_West", 28, 14), done: flag(GOLD_TEETH) });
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
  badge("ERIKA", "CeladonCity_Gym", 6, 4, 8, [], "Beat Erika, whose badge lets Pokémon use STRENGTH", "lets a Pokémon use STRENGTH outside a battle"),
  badge("SABRINA", "SaffronCity_Gym", 14, 11, 32, ["SILPH CO."], "Beat Sabrina in Saffron City", "is one of the eight badges the League asks for"),
  badge("BLAINE", "CinnabarIsland_Gym", 5, 4, 64, ["BLAINE'S QUIZ"], "Beat Blaine on Cinnabar Island", "is one of the eight badges the League asks for"),
  badge("GIOVANNI", "ViridianCity_Gym", 2, 2, 128, ["ERIKA", "KOGA", "SABRINA", "BLAINE"], "Beat Giovanni in Viridian City", "is the last badge, and opens the road to the League"),
  {
    id: "HM STRENGTH", text: "Get the STRENGTH machine from the Safari Warden", why: "is what teaches a Pokémon to push boulders",
    needs: ["SNORLAX"], sets: [0x23a], done: (s) => flag(0x23a)(s) && !flag(SAFARI)(s),
    *run(world, atlas) {
      if (!flag(GOLD_TEETH)(yield* settle(10)) || flag(SAFARI)(yield* settle(10))) {
        const got = yield* safari(world, atlas, at(world, atlas, "SafariZone_West", 28, 14), flag(GOLD_TEETH));
        if (!got.ok) return got;
      }
      return yield* speak(world, at(world, atlas, "FuchsiaCity_WardensHouse", 3, 5), flag(0x23a));
    },
  },
  {
    id: "STRENGTH", text: "Teach somebody STRENGTH", why: "moves the boulders in Victory Road",
    needs: ["ERIKA", "HM STRENGTH"], sets: [], pushes: true, swaps: true, done: canPush,
    *run(world, atlas) {
      let who = pusherFor(yield* settle(10));
      if (!who) return { ok: false, final: true, reason: "nobody in the party or the PC can learn STRENGTH" };
      let left = null;
      if (!who.mon) {
        const out = yield* bringIn(world, who.species);
        if (!out.ok) return out;
        left = out.left;
        who = pusherFor(yield* settle(10));
        if (!who || !who.mon) return { ok: false, reason: "they did not come out of the PC" };
      }
      const taught = who.ready ? { ok: true } : yield* teach(atlas, HM_STRENGTH, MOVE_STRENGTH, who.mon);
      if (!taught.ok) return taught;
      return { ok: true, reason: `${left ? `${left} went to the PC to make room. ` : ""}${who.mon.name} learned STRENGTH${taught.gave ? ` in place of ${taught.gave}` : ""}.` };
    },
  },
  {
    id: "RIVAL", text: "Beat your rival on Route 22", why: "is waiting on the only road to the League",
    needs: ["GIOVANNI"], sets: [RIVAL[0]], lessons: true, done: (s) => RIVAL.some((f) => flag(f)(s)),
    *run(world, atlas, checkpoint) {
      // From here on everybody is as strong as the player is. The machines the
      // Leaders gave away have been in the bag since they did.
      const taught = yield* lessons(atlas);
      if (!taught.ok) return taught;
      const { mapGroup, mapNum } = at(world, atlas, "Route22", 33, 5);
      const row = (x) => [4, 5, 6].map((y) => ({ mapGroup, mapNum, x, y })).filter((t) => world.gridOf(mapGroup, mapNum).at(t.x, t.y));
      const won = yield* walkInto(world, row(34), row(33), this.done, { checkpoint, foe: "your rival" });
      return won.ok && taught.reason ? { ...won, reason: `${taught.reason} Beat your rival.` } : won;
    },
  },
  {
    id: "VICTORY ROAD", text: "Get through Victory Road to the Pokémon League", why: "is the only way to the Elite Four",
    needs: ["RIVAL", "SURF", "STRENGTH"], sets: [AT_THE_LEAGUE, 0x59], vars: [0x4064, 0x4065, 0x4066, 0x4067], done: flag(AT_THE_LEAGUE),
    *run(world, atlas, checkpoint) {
      // Eight trainers and no nurse, and going back for one undoes the boulders.
      if (!pressed(0x4064)(yield* settle(10))) {
        const stocked = yield* provision(world, atlas, FOR_A_CAVE, 0.25);
        if (!stocked.ok) return stocked;
      }
      const well = yield* ready(world);
      if (!well.ok) return well;
      const place = (name) => { const { mapGroup, mapNum } = at(world, atlas, name, 0, 0); return { mapGroup, mapNum }; };
      const mend = () => tend(atlas);
      const league = place("IndigoPlateau_Exterior");
      const inside = ["VictoryRoad_1F", "VictoryRoad_2F", "VictoryRoad_3F"].map(place);
      const isIn = (s) => !!s.position && inside.some((m) => m.mapNum === s.position.map.mapNum && m.mapGroup === s.position.map.mapGroup);
      for (let lap = 0; lap < 12; lap++) {
        let state = yield* settle(20);
        if (this.done(state)) return { ok: true };
        if (!isIn(state)) {
          const cave = yield* goSafely(world, inside[0], { until: this.done });
          if (!cave.ok) return cave;
          state = yield* settle(30);
        }
        // Each boulder home is worth coming back to.
        if (checkpoint) checkpoint(state);
        const next = BOULDERS.find((b) => !b[5](state));
        if (!next) {
          const out = yield* goSafely(world, league, { until: this.done, mend });
          if (!out.ok) return out;
          continue;
        }
        const [name, x, y, tx, ty, home] = next;
        const pushed = yield* pushTo(world, { ...place(name), x, y }, { x: tx, y: ty }, home, { mend });
        if (pushed.lost) return pushed;
        if (!pushed.ok) {
          if (!pushed.stuck) return pushed;
          // In a corner. It goes back where it was when the floor is left.
          const away = yield* goSafely(world, inside.filter((m) => m.mapNum !== place(name).mapNum), { mend });
          if (!away.ok) return pushed;
        }
      }
      return { ok: false, reason: "the boulders in Victory Road would not go where they have to" };
    },
  },
  {
    id: "TEAM", text: "Get a team ready for the Elite Four", why: "teaches the machines worth using and brings a second Pokémon up beside the strongest",
    // After Victory Road rather than before: what lives by the far end of it is
    // worth the most, and there is a nurse next door.
    needs: ["VICTORY ROAD"], sets: [], lessons: true, done: readyForLeague,
    *run(world, atlas) { return yield* prepareTeam(world, atlas); },
  },
  {
    id: "CHAMPION", text: "Beat the Elite Four and the Champion", why: "is what all of it has been for",
    also: ["LORELEI", "BRUNO", "AGATHA", "LANCE", "ELITE FOUR", "THE ELITE FOUR", "THE CHAMPION", "POKEMON LEAGUE"],
    needs: ["TEAM"], sets: [0x4bc], sealed: true, done: flag(0x4bc),
    *run(world, atlas, checkpoint) { return yield* league(world, atlas, checkpoint); },
    /** What to do about having lost there too often: stronger, both of them. */
    *toughen(world, atlas, times) { return yield* prepareTeam(world, atlas, { leader: 62 + times * 2, partner: 45 + times * 3 }); },
  },
];

const plain = (s) => String(s || "").toUpperCase().replace(/É/g, "E").replace(/[^A-Z0-9]/g, "");

/** The milestone somebody means, or null. */
export const goalOf = (name) => STORY.find((g) => plain(g.id) === plain(name) || (g.also || []).some((a) => plain(a) === plain(name))) || null;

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
  const pressed = new Set(goals.flatMap((g) => g.vars || []));
  return {
    ...state,
    badges: goals.reduce((b, g) => b | (g.badge || 0), state.badges),
    surfs: state.surfs || goals.some((g) => g.surfs),
    pushes: state.pushes || goals.some((g) => g.pushes),
    tea: state.tea || sets.has(0x2a6),
    flag: (id) => sets.has(id) || (!!state.flag && state.flag(id)),
    var: (id) => (pressed.has(id) ? 100 : state.var ? state.var(id) : 0),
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
    if (!made) made = STORY.map((goal) => chainTo(goal, state)).filter((c) => c.length).sort((a, b) => a.length - b.length).map((chain) => ({ chain }));
    // Shortest first, and no further than it takes: each is a search of the
    // whole world.
    const found = made.find((m) => {
      if (m.reached === undefined) m.reached = world.reached(state.position, access(world, supposing(state, m.chain)));
      return m.reached && m.reached.any(index);
    });
    return found ? found.chain : null;
  };
}
