// situation.js — what the planner is told about the game.
//
// The model knows these games in general and this save not at all, and the two
// are easy to confuse: it will happily send somebody to a route they cannot
// reach for a Pokémon they have no ball to catch. So everything about *this*
// save that could change the plan is read off the cartridge and said.

import { closedTo } from "./journey.js";
import { ballsLeft } from "./catching.js";
import { moveName } from "./moves.js";
import { SPECIES } from "./wild.js";

export function situation(state, atlas) {
  const party = (state && state.party) || [];
  const here = state && state.position;
  const avoid = atlas && here ? closedTo(atlas, state) : null;
  const at = atlas && here ? atlas.mapAt(here.map.mapGroup, here.map.mapNum) : null;
  return {
    party: party.map((mon) => ({
      slot: mon.slot,
      name: mon.name,
      species: mon.record ? SPECIES[mon.record.species] || null : null,
      level: mon.level,
      hp: mon.hp,
      maxHp: mon.maxHp,
      moves: mon.record ? mon.record.moves.filter((m) => m.id).map((m) => moveName(m.id)) : [],
    })),
    at: at ? at.name : null,
    balls: state && state.bag ? ballsLeft(state.bag) : null,
    places: atlas && here
      ? atlas.placesNear(here, { code: state.code, avoid }).map((p) => ({
          name: p.name, steps: p.steps, centre: p.centre,
          wild: p.wild.map(([id, low, high, percent]) => `${SPECIES[id]} L${low}-${high} ${percent}%`),
        }))
      : [],
    maps: atlas && here ? atlas.mapsNear(here, { avoid }).map((m) => m.name) : [],
  };
}
