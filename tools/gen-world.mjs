// gen-world.mjs — turn a pokefirered checkout into two files the app can carry.
//
// The app's player used to navigate by a route the player had walked for it
// and a four-tile leash, because a browser bundle had no idea where the walls
// were. The walls are not a secret: they are in the decompilation, as a grid
// of sixteen-bit cells per layout, and the whole of Kanto compresses to less
// than a tenth of the bundle already being shipped.
//
// Two outputs, deliberately not one. `world.bin` is the tile data, two bits
// per tile, which is a shape no JSON can hold cheaply. `world.json` is
// everything else -- which map is which, where the doors lead, which edges
// join -- and that stays legible so a wrong answer can be read rather than
// disassembled.
//
//   node tools/gen-world.mjs [path-to-pokefirered]
//
// The output is committed. Netlify does not have a pokefirered checkout and
// should not need one; this runs when the data needs regenerating, which is
// approximately never.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";

const PRET = process.argv[2] || process.env.PRET || "/home/user/pret/pokefirered";
const OUT = new URL("../apps/gba/assets/", import.meta.url);

const COLLISION = 0x0c00;
const METATILE = 0x03ff;
const BEHAVIOR = 0x1ff;
/** Metatiles below this id come from the layout's primary tileset. */
const PRIMARY_COUNT = 640;

/** Behaviours a walking trainer cannot cross. Collision alone is not enough:
 *  a pond has collision zero, because Surf is meant to work there, and the
 *  game refuses the step on the behaviour instead. */
const WATER = new Set([0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x22]);
/** Tall grass, where the wild Pokémon are. */
const GRASS = new Set([0x02, 0x03]);
/** Tiles that throw you across a room. Solving those is a puzzle, not a walk. */
const SPINNER = new Set([0x54, 0x55, 0x56, 0x57]);

/** One-way ledges, by the direction you must be going. The tile itself is
 *  solid; pressing into it from the right side carries you over it. */
const LEDGE = { 0x3b: 0, 0x3a: 1, 0x39: 2, 0x38: 3 };

/**
 * What it takes to use a warp, by the tile it sits on.
 *
 * "Every warp is a door you step on" was wrong in both directions. An exit is
 * three mats of which only the middle one is a warp tile, and an arrow mat
 * does nothing until you press the way it points. 0-3 are a direction to
 * press while standing there, 4 is "stepping on it is enough", 5 is a door
 * (solid, walked up into), and 9 is a warp event on ordinary floor: inert.
 */
const WARP = {
  0x65: 0, 0x64: 1, 0x63: 2, 0x62: 3, 0x6c: 3, 0x6d: 2, 0x6e: 3, 0x6f: 2,
  0x60: 4, 0x61: 4, 0x66: 4, 0x67: 4, 0x68: 4, 0x6a: 4, 0x6b: 4, 0x71: 4, 0x69: 5,
};

/** Things standing on the map that a walk cannot get past. */
const OBSTACLE = {
  OBJ_EVENT_GFX_CUT_TREE: "tree", OBJ_EVENT_GFX_ROCK_SMASH_ROCK: "rock",
  OBJ_EVENT_GFX_PUSHABLE_BOULDER: "boulder", OBJ_EVENT_GFX_SNORLAX: "snorlax",
};

const read = (p) => readFileSync(`${PRET}/${p}`);
const readJson = (p) => JSON.parse(read(p).toString("utf8"));

/**
 * A tileset's behaviours, by the path the decompilation itself compiles in.
 *
 * This used to turn `gTileset_GenericBuilding2` into a folder name and shrug
 * when the folder was not there, and a tileset with no behaviours reads as
 * ordinary floor. That is how the stairs into the Underground Path became a
 * patch of carpet, along with every other room drawn from a set whose name
 * ends in a digit. A miss is an error now.
 */
const tilesetAttrs = (() => {
  const headers = read("src/data/tilesets/headers.h").toString("utf8");
  const files = read("src/data/tilesets/metatiles.h").toString("utf8");
  const cache = new Map();
  return (name) => {
    if (!name || name === "NULL") return null;
    if (cache.has(name)) return cache.get(name);
    const header = headers.match(new RegExp(`struct Tileset ${name}\\s*=\\s*\\{([^}]*)\\}`));
    const symbol = header && header[1].match(/\.metatileAttributes\s*=\s*(\w+)/);
    const file = symbol && files.match(new RegExp(`\\b${symbol[1]}\\[\\]\\s*=\\s*INCBIN_U(?:16|32)\\("([^"]+)"\\)`));
    if (!file) throw new Error(`no metatile attributes for ${name}`);
    const found = read(file[1]);
    cache.set(name, found);
    return found;
  };
})();

// ---- layouts: two bits a tile, walkable and grass -------------------------

const layoutsJson = readJson("data/layouts/layouts.json").layouts.filter(Boolean);
const layouts = [];
const layoutIndex = new Map();
const blobs = [];
const heights = [];
const behaviours = [];
let offset = 0;
const skipped = [];

for (const layout of layoutsJson) {
  let blocks;
  try {
    blocks = read(layout.blockdata_filepath);
  } catch {
    skipped.push([layout.id, "no blockdata"]);
    continue;
  }
  const primary = tilesetAttrs(layout.primary_tileset);
  const secondary = tilesetAttrs(layout.secondary_tileset);
  if (!primary) {
    // Without behaviours the water is invisible, and a grid that calls a lake
    // walkable is worse than no grid: it produces a confident plan into it.
    skipped.push([layout.id, `no tileset ${layout.primary_tileset}`]);
    continue;
  }
  const { width, height } = layout;
  const count = width * height;
  const packed = Buffer.alloc(Math.ceil(count / 4));

  const behaviourOf = (metatile) => {
    const from = metatile < PRIMARY_COUNT ? primary : secondary;
    const at = metatile < PRIMARY_COUNT ? metatile : metatile - PRIMARY_COUNT;
    if (!from || (at + 1) * 4 > from.length) return 0;
    return from.readUInt32LE(at * 4) & BEHAVIOR;
  };

  const height4 = Buffer.alloc(Math.ceil(count / 2));
  const seen = new Uint8Array(count);
  const ledges = [];
  for (let i = 0; i < count; i++) {
    const cell = blocks.readUInt16LE(i * 2);
    const behaviour = behaviourOf(cell & METATILE);
    seen[i] = behaviour;
    height4[i >> 1] |= (cell >> 12) << ((i & 1) * 4);
    if (behaviour in LEDGE) ledges.push([i, LEDGE[behaviour]]);
    const open = (cell & COLLISION) === 0 && !WATER.has(behaviour) && !SPINNER.has(behaviour) && !(behaviour in LEDGE);
    const grass = GRASS.has(behaviour);
    packed[i >> 2] |= ((open ? 1 : 0) | (grass ? 2 : 0)) << ((i & 3) * 2);
  }

  layoutIndex.set(layout.id, layouts.length);
  layouts.push({ id: layout.id, w: width, h: height, at: offset, j: ledges });
  heights.push(height4);
  behaviours.push(seen);
  blobs.push(packed);
  offset += packed.length;
}

// Elevation follows the walkability, four bits a tile. Two floors of a cave can
// be open side by side with no wall between them and no way across.
let heightAt = offset;
layouts.forEach((l, i) => { l.e = heightAt; heightAt += heights[i].length; });
const bin = Buffer.concat([...blobs, ...heights]);

/** The behaviour under a warp event, as a code from WARP. */
const warpKind = (m, w) => {
  const l = layoutIndex.get(m.json.layout);
  if (l === undefined) return 9;
  const code = WARP[behaviours[l][w.y * layouts[l].w + w.x]];
  return code === undefined ? 9 : code;
};

// ---- maps: who is where, which doors lead where, which edges join ---------

const groups = readJson("data/maps/map_groups.json");
const maps = [];
const mapIndex = new Map();

for (const [group, name] of groups.group_order.entries()) {
  for (const [num, mapName] of groups[name].entries()) {
    let json;
    try {
      json = readJson(`data/maps/${mapName}/map.json`);
    } catch {
      continue;
    }
    mapIndex.set(json.id, maps.length);
    maps.push({ g: group, n: num, name: mapName, id: json.id, json });
  }
}

const DIRS = { down: 0, up: 1, left: 2, right: 3 };

const out = {
  version: 2,
  // Which cartridges these maps describe. FireRed and LeafGreen share them;
  // nothing else does, and a policy that walks Emerald with Kanto's walls
  // would be confidently, invisibly wrong.
  games: ["BPRE", "BPRG"],
  bin: { tiles: bin.length },
  layouts: layouts.map((l) => ({ id: l.id, w: l.w, h: l.h, at: l.at, e: l.e, ...(l.j.length ? { j: l.j } : {}) })),
  maps: maps.map((m) => ({
    g: m.g,
    n: m.n,
    name: m.name,
    l: layoutIndex.has(m.json.layout) ? layoutIndex.get(m.json.layout) : -1,
    // Indoor maps have no connections and their own rules; worth knowing.
    in: m.json.map_type === "MAP_TYPE_INDOOR" ? 1 : 0,
    w: (m.json.warp_events || []).map((w) => [
      w.x,
      w.y,
      mapIndex.has(w.dest_map) ? mapIndex.get(w.dest_map) : -1,
      Number(w.dest_warp_id) || 0,
      warpKind(m, w),
    ]),
    ...((o) => (o.length ? { o } : {}))((m.json.object_events || [])
      .filter((e) => OBSTACLE[e.graphics_id])
      .map((e) => [e.x, e.y, OBSTACLE[e.graphics_id]])),
    c: (m.json.connections || [])
      .filter((c) => DIRS[c.direction] !== undefined && mapIndex.has(c.map))
      .map((c) => [DIRS[c.direction], c.offset, mapIndex.get(c.map)]),
  })),
};

// Pokémon Centers, and the tile outside each one's door.
//
// This is the piece that retires the recorded route. A heal used to require
// the player to walk the trip once so it could be replayed; with the warp
// graph the app can work out where the nearest Center is and how to get in.
out.centres = out.maps
  .map((m, i) => ({ m, i }))
  .filter(({ m }) => /PokemonCenter_1F$/.test(m.name))
  .map(({ m, i }) => {
    // The way out is the warp that leads somewhere outdoors. Its destination
    // warp on that map is the door as seen from the street, which is the tile
    // to walk to and step onto.
    for (const [, , dest, id] of m.w) {
      if (dest < 0) continue;
      const outside = out.maps[dest];
      if (outside.in) continue; // the 2F stairs
      const door = outside.w[id];
      if (!door) continue;
      // The nurse, from the map's own object events rather than from a
      // constant. Every Centre in the game puts her at (7,2), which is
      // exactly the kind of fact that is true until it isn't -- and reading
      // it costs nothing when the file is already open.
      const nurse = (maps[i].json.object_events || []).find(
        (o) => o.graphics_id === "OBJ_EVENT_GFX_NURSE"
      );
      return {
        map: i,
        outside: dest,
        door: [door[0], door[1]],
        nurse: nurse ? [nurse.x, nurse.y] : null,
      };
    }
    return null;
  })
  .filter(Boolean);

mkdirSync(OUT, { recursive: true });
writeFileSync(new URL("world.bin", OUT), bin);
const json = JSON.stringify(out);
writeFileSync(new URL("world.json", OUT), json);

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(`layouts ${layouts.length} (${skipped.length} skipped), maps ${maps.length}, centres ${out.centres.length}`);
console.log(`world.bin  ${kb(bin.length)} raw, ${kb(gzipSync(bin, { level: 9 }).length)} gzipped`);
console.log(`world.json ${kb(json.length)} raw, ${kb(gzipSync(Buffer.from(json), { level: 9 }).length)} gzipped`);
if (skipped.length) console.log("skipped:", skipped.slice(0, 6).map((s) => s.join(" — ")).join("; "));
