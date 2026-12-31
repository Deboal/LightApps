// atlas.js — what is in the world, and what is left of it on this save.
//
// `assets/atlas.json` is the same for everybody: every trainer, item, shop and
// gift, and the flag the game sets when each is finished with. This reads it
// against the flags of the game that is running. Together they are the thing a
// strategy guide cannot be: a guide that knows what you have done.

import { access, canPush, gatesShut } from "./journey.js";

export async function loadAtlas(url = "assets/atlas.json", { fetch: get = fetch } = {}) {
  const r = await get(url);
  if (!r.ok) throw new Error(`atlas.json: ${r.status}`);
  return atlas(await r.json());
}

const KINDS = {
  item: (r) => ({ item: r[4] }),
  hidden: (r) => ({ item: r[4], count: r[5], buried: !!r[6] }),
  trainer: (r) => ({ flags: r[4], kindName: r[5], name: r[6], party: r[7], double: !!r[8] }),
  shop: (r) => ({ sells: r[4] }),
  gift: (r) => ({ gives: r[4], got: r[5] }),
  pokemon: (r) => ({ species: r[4] }),
  person: () => ({}),
};

/** Badge names in order, and what each lets you do outside battle. */
export const BADGES = [
  { name: "Boulder", leader: "BROCK", from: "Brock, Pewter City", field: "FLASH" },
  { name: "Cascade", leader: "MISTY", from: "Misty, Cerulean City", field: "CUT" },
  { name: "Thunder", leader: "LT. SURGE", from: "Lt. Surge, Vermilion City", field: "FLY" },
  { name: "Rainbow", leader: "ERIKA", from: "Erika, Celadon City", field: "STRENGTH" },
  { name: "Soul", leader: "KOGA", from: "Koga, Fuchsia City", field: "SURF" },
  { name: "Marsh", leader: "SABRINA", from: "Sabrina, Saffron City", field: "ROCK SMASH" },
  { name: "Volcano", leader: "BLAINE", from: "Blaine, Cinnabar Island", field: "WATERFALL" },
  { name: "Earth", leader: "GIOVANNI", from: "Giovanni, Viridian City", field: null },
];

export function atlas(data) {
  const rows = new Map();
  for (const [key, list] of Object.entries(data.maps)) {
    rows.set(key, list.map((r) => ({ kind: r[0], x: r[1], y: r[2], hide: r[3], ...KINDS[r[0]](r) })));
  }
  const itemName = (id) => (id && data.items[id] ? data.items[id][0] : "");

  /** What an item is, for a person: a TM says what it teaches. */
  const describeItem = (id) => (data.tms[id] ? `${itemName(id)} ${data.tms[id]}` : itemName(id));

  const on = (mapGroup, mapNum) => rows.get(`${mapGroup}/${mapNum}`) || [];

  /**
   * Whether a thing is finished with: "done", "open", or "away" for somebody
   * the story has not put there yet or has taken away.
   */
  const statusOf = (thing, flag) => {
    if (!flag) return "open";
    if (thing.kind === "item" || thing.kind === "hidden") return thing.hide && flag(thing.hide) ? "done" : "open";
    if (thing.kind === "trainer") {
      if (thing.flags.some((f) => flag(f))) return "done";
      return thing.hide && flag(thing.hide) ? "away" : "open";
    }
    if (thing.kind === "gift" && thing.got && flag(thing.got)) return "done";
    return thing.hide && flag(thing.hide) ? "away" : "open";
  };

  /** Places an item can be had, by its name: `{ mapGroup, mapNum, kind }`. */
  const whereIs = (name) => {
    const id = data.items.findIndex((i) => i && i[0] === name);
    if (id < 0) return [];
    const out = [];
    for (const [key, list] of rows) {
      const [mapGroup, mapNum] = key.split("/").map(Number);
      for (const t of list) {
        const has = t.item === id || (t.sells && t.sells.includes(id)) || (t.gives && t.gives.includes(id));
        if (has) out.push({ mapGroup, mapNum, kind: t.kind, thing: t, price: t.kind === "shop" ? data.items[id][1] : 0 });
      }
    }
    return out;
  };

  /**
   * Everything about where the player stands that a person would want on a
   * map: what is left on each map they can walk to, nearest first, and what is
   * stopping them going further.
   */
  const survey = (state, world) => {
    if (!state || !state.position || !world) return null;
    const { flag } = state;
    const pass = access(world, state);
    const reached = world.reached(state.position, pass);
    if (!reached) return null;
    const near = (index, t) => {
      const far = t.kind === "shop" ? 2 : 1;
      let best = -1;
      for (let dy = -far; dy <= far; dy++) for (let dx = -far; dx <= far; dx++) {
        if (Math.abs(dx) + Math.abs(dy) > far) continue;
        const d = reached.steps(index, t.x + dx, t.y + dy);
        if (d >= 0 && (best < 0 || d < best)) best = d;
      }
      return best;
    };
    const found = [];
    for (const [key, list] of rows) {
      const [mapGroup, mapNum] = key.split("/").map(Number);
      const index = world.indexOf(mapGroup, mapNum);
      if (index < 0) continue;
      for (const t of list) {
        if (t.kind === "person") continue;
        found.push({ ...t, mapGroup, mapNum, index, map: world.meta.maps[index].name, status: statusOf(t, flag), steps: near(index, t) });
      }
    }
    return { found, reached, blocks: blocksOf(state, world, reached, pass), pass };
  };

  /**
   * What is in the way, and what would move it. Only things at the edge of
   * where the player can already get to: a tree on the far side of the sea is
   * not what is stopping anybody.
   */
  const blocksOf = (state, world, reached, pass) => {
    const out = [];
    const touch = (index, x, y) => [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => reached.steps(index, x + dx, y + dy) >= 0);
    world.meta.maps.forEach((m, index) => {
      for (const [x, y, what] of m.o || []) {
        if (!touch(index, x, y)) continue;
        if (what === "tree") {
          if (pass.cut) continue;
          const knows = (state.party || []).some((p) => p.record && p.record.moves.some((v) => v.id === CUT));
          out.push({ what: "tree", map: m.name, index, x, y, needs: [knows ? null : "a Pokémon that knows CUT", state.badges & 2 ? null : "the Cascade Badge"].filter(Boolean) });
        } else if (what === "lock") {
          if (!pass.key && !pass.moved.has(`${m.g}/${m.n}:${x},${y}`)) out.push({ what: "a locked door", map: m.name, index, x, y, needs: ["the CARD KEY, from Silph Co. 5F"], story: "CARD KEY" });
        } else if (what === "snorlax") {
          if (!pass.moved.has(`${m.g}/${m.n}:${x},${y}`)) out.push({ what: "a sleeping SNORLAX", map: m.name, index, x, y, needs: ["the POKé FLUTE"], story: m.name === "Route12" ? "SNORLAX" : null });
        }
        else if (what === "rock") out.push({ what: "a cracked rock", map: m.name, index, x, y, needs: ["ROCK SMASH and the Marsh Badge"] });
        else if (what === "boulder" && !canPush(state) && !pass.moved.has(`${m.g}/${m.n}:${x},${y}`)) out.push({ what: "a boulder", map: m.name, index, x, y, needs: ["STRENGTH and the Rainbow Badge"], story: /^VictoryRoad/.test(m.name) ? "VICTORY ROAD" : null });
      }
    });
    for (const gate of gatesShut(world, state)) {
      if (gate.gone) continue; // nothing brings it back, so nothing to say
      const m = world.meta.maps[gate.index];
      // Shut is only in the way if the player can get to the outside of it.
      const near = world.meta.maps.some((o, i) => reached.any(i) && o.w.some(([x, y, to]) => to === gate.index && touch(i, x, y)));
      if (near) out.push({ what: gate.what, map: m.name, index: gate.index, needs: gate.needs, story: gate.story });
    }
    return out;
  };

  return { data, on, statusOf, itemName, describeItem, whereIs, survey, region: data.region, badgeFlag: data.badges };
}

const CUT = 15;
