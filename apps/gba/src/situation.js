// situation.js — what the planner is told about the game.
//
// The model knows these games in general and this save not at all, and the two
// are easy to confuse: it will happily send somebody to a route they cannot
// reach for a Pokémon they have no ball to catch. So everything about *this*
// save that could change the plan is read off the cartridge and said.

import { access } from "./journey.js";
import { STATS, totalOf } from "./evs.js";
import { ballsLeft } from "./catching.js";
import { moveName } from "./moves.js";
import { SPECIES } from "./wild.js";
import { BADGES } from "./atlas.js";
import { useOf } from "./actions.js";
import { STORY, openings } from "./story.js";

const team = (t) => t.party.map(([s, l]) => `${SPECIES[s]} L${l}`).join(", ");

/** What is in the world and what is left of it, nearest first and cut short:
 *  the far end of the region does not bear on what to do next. */
function surroundings(state, world, guide) {
  const survey = guide && world ? guide.survey(state, world) : null;
  if (!survey) return {};
  const near = survey.found.filter((t) => t.status === "open" && t.steps >= 0).sort((a, b) => a.steps - b.steps);
  const opens = openings(world, state);
  const price = (i) => guide.data.items[i][1];
  return {
    money: state.bag ? state.bag.money : null,
    bag: state.bag ? state.bag.items.map((i) => ({ name: guide.itemName(i.id), count: i.count, usable: !!useOf(guide.itemName(i.id)) })) : [],
    pickups: near.filter((t) => (t.kind === "item" || t.kind === "hidden") && !t.buried).slice(0, 25)
      .map((t) => ({ name: guide.itemName(t.item) || "coins", place: t.map, steps: t.steps })),
    shops: near.filter((t) => t.kind === "shop").slice(0, 8)
      .map((t) => ({ place: t.map, steps: t.steps, sells: t.sells.map((i) => `${guide.itemName(i)} ${price(i)}`) })),
    trainers: near.filter((t) => t.kind === "trainer").slice(0, 25)
      .map((t) => ({ name: `${t.kindName} ${t.name}`, place: t.map, steps: t.steps, team: team(t) })),
    badges: BADGES.map((b, i) => {
      const t = survey.found.find((f) => f.kind === "trainer" && f.name === b.leader && /_Gym$/.test(f.map));
      const can = !!t && t.status === "open" && t.steps >= 0;
      const have = !!(state.badges & (1 << i));
      const first = have || can || !t ? [] : opens(t.index);
      return { name: b.name, leader: b.leader, from: b.from, have, reachable: can, after: first ? first.map((g) => g.text) : null, team: t ? team(t) : "" };
    }),
    story: STORY.map((g) => ({ goal: g.id, what: g.text, why: g.why, done: g.done(state) })),
    blocks: [...new Set(survey.blocks.map((b) => `${b.what} at ${b.map} needs ${b.needs.join(" and ")}`))].slice(0, 12),
  };
}

export function situation(state, atlas, guide = null) {
  const party = (state && state.party) || [];
  const here = state && state.position;
  const pass = atlas && here ? access(atlas, state) : null;
  const at = atlas && here ? atlas.mapAt(here.map.mapGroup, here.map.mapNum) : null;
  return {
    party: party.map((mon) => ({
      slot: mon.slot,
      name: mon.name,
      species: mon.record ? SPECIES[mon.record.species] || null : null,
      level: mon.level,
      hp: mon.hp,
      maxHp: mon.maxHp,
      evs: mon.record ? { ...Object.fromEntries(STATS.map((s) => [s.label, mon.record.evs[s.key]])), total: totalOf(mon.record.evs) } : null,
      moves: mon.record ? mon.record.moves.filter((m) => m.id).map((m) => moveName(m.id)) : [],
    })),
    at: at ? at.name : null,
    balls: state && state.bag ? ballsLeft(state.bag) : null,
    places: atlas && here
      ? atlas.placesNear(here, { code: state.code, ...pass }).map((p) => ({
          name: p.name, steps: p.steps, centre: p.centre,
          wild: p.wild.map(([id, low, high, percent]) => `${SPECIES[id]} L${low}-${high} ${percent}%`),
        }))
      : [],
    ...(here ? surroundings(state, atlas, guide) : {}),
    maps: atlas && here ? atlas.mapsNear(here, pass).map((m) => m.name) : [],
  };
}
