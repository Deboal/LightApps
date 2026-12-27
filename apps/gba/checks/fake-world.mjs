// A stand-in for the atlas's route search, for checks that bring their own
// little grid. One map only: a target on another map is one exit away, off the
// south edge, which is all those checks ask of it.

import { pathToAny } from "../src/world.js";

export const fakeRoutes = (gridOf) => ({
  meta: { maps: [], centres: [] },
  mapAt: () => null,
  indexOf: () => -1,
  placesNear: () => [],
  travel(here, targets, { blocked = null } = {}) {
    const m = here.map;
    const mine = [].concat(targets).filter((t) => t.mapGroup === m.mapGroup && t.mapNum === m.mapNum);
    if (!mine.length) return { tiles: [], press: 0, to: targets[0] || targets, steps: 1, target: targets };
    const off = new Set([...(blocked || [])].map((k) => k.slice(k.indexOf(":") + 1)));
    const found = pathToAny(gridOf(), here, mine, { blocked: off });
    return found && { tiles: found.tiles, press: null, to: null, steps: found.tiles.length, target: found.target };
  },
});
