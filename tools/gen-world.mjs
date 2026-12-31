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
/** The water that can be surfed on and stays put: not the fast sort, not a
 *  waterfall, not a current. */
const SURF = new Set([0x10, 0x12, 0x15]);
/** What a PC sits on. */
const PC = 0x83;
/** Tall grass, where the wild Pokémon are. */
const GRASS = new Set([0x02, 0x03]);
/** Tiles that throw you across a room, by the way they throw, and the ones
 *  that catch you. Not open ground, but not walls either: where each one ends
 *  up is worked out by the search. */
const SPINNER = { 0x54: 3, 0x55: 2, 0x56: 1, 0x57: 0 };
const CATCHER = 0x58;

/** One-way ledges, by the direction you must be going. The tile itself is
 *  solid; pressing into it from the right side carries you over it. */
const LEDGE = { 0x3b: 0, 0x3a: 1, 0x39: 2, 0x38: 3 };

/** Open ground with a side that cannot be crossed, in or out: the lip of a
 *  drop. A bit a direction, in the order DOWN UP LEFT RIGHT. */
const SIDES = { 0x30: 8, 0x31: 4, 0x32: 2, 0x33: 1, 0x34: 10, 0x35: 6, 0x36: 9, 0x37: 5 };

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
  // As solid as a wall until it is picked up, and there is one in the Rocket
  // Hideout that a spinner shuts you in with.
  OBJ_EVENT_GFX_ITEM_BALL: "ball",
};

const read = (p) => readFileSync(`${PRET}/${p}`);
const readJson = (p) => JSON.parse(read(p).toString("utf8"));

/** A story flag's number, from the header that defines it. */
const flagOf = (() => {
  const text = read("include/constants/flags.h").toString("utf8");
  return (name) => {
    if (!name || name === "0") return 0;
    const found = text.match(new RegExp(`#define ${name}\\s+(0x[0-9A-Fa-f]+)`));
    if (!found) throw new Error(`no number for ${name}`);
    return Number(found[1]);
  };
})();

/** A story variable's number. They start at 0x4000, well clear of the flags, so
 *  one number says which of the two it is. */
const varOf = (() => {
  const text = read("include/constants/vars.h").toString("utf8");
  return (name) => {
    const found = text.match(new RegExp(`#define ${name}\\s+(0x[0-9A-Fa-f]+)`));
    if (!found) throw new Error(`no number for ${name}`);
    return Number(found[1]);
  };
})();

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
  const spins = [];
  const catches = [];
  const sides = [];
  for (let i = 0; i < count; i++) {
    const cell = blocks.readUInt16LE(i * 2);
    const behaviour = behaviourOf(cell & METATILE);
    seen[i] = behaviour;
    height4[i >> 1] |= (cell >> 12) << ((i & 1) * 4);
    if (behaviour in LEDGE) ledges.push([i, LEDGE[behaviour]]);
    if (behaviour in SPINNER) spins.push([i, SPINNER[behaviour]]);
    if (behaviour === CATCHER) catches.push(i);
    if (behaviour in SIDES && (cell & COLLISION) === 0) sides.push([i, SIDES[behaviour]]);
    const open = (cell & COLLISION) === 0 && !WATER.has(behaviour) && !(behaviour in SPINNER) && !(behaviour in LEDGE);
    const grass = GRASS.has(behaviour);
    // Two bits: 0 wall, 1 floor, 2 water, 3 grass.
    const water = SURF.has(behaviour) && (cell & COLLISION) === 0;
    packed[i >> 2] |= (open ? (grass ? 3 : 1) : water ? 2 : 0) << ((i & 3) * 2);
  }

  layoutIndex.set(layout.id, layouts.length);
  layouts.push({ id: layout.id, w: width, h: height, at: offset, j: ledges, s: spins, p: catches, b: sides });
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

/**
 * Doors a map shuts when it loads, until a flag says somebody opened them.
 *
 * `call_if_unset FLAG, Close…Door` in the map's own script, and the tiles in
 * the routine it calls. One that answers when A is pressed at it is a "lock";
 * the rest of the same door is only ever a wall that goes ("shut").
 */
const doorScripts = read("data/scripts/silphco_doors.inc").toString("utf8");
const doorsOf = (m) => {
  const script = read(`data/maps/${m.name}/scripts.inc`).toString("utf8");
  const out = [];
  for (const [, flag, label] of script.matchAll(/call_if_unset (FLAG_\w+), (EventScript_Close\w+)/g)) {
    const from = doorScripts.indexOf(`${label}::`);
    if (from < 0) throw new Error(`${m.name}: no ${label}`);
    const body = doorScripts.slice(from, doorScripts.indexOf("return", from));
    const l = layoutIndex.get(m.json.layout);
    let locks = 0;
    for (const [, x, y] of body.matchAll(/setmetatile (\d+), (\d+), \w+, 1/g)) {
      const i = Number(y) * layouts[l].w + Number(x);
      if (!((blobs[l][i >> 2] >> ((i & 3) * 2)) & 1)) continue; // a wall either way
      const lock = (m.json.bg_events || []).some((b) => b.x === Number(x) && b.y === Number(y) && /Door/.test(b.script || ""));
      if (lock) locks++;
      out.push([Number(x), Number(y), lock ? "lock" : "shut", flagOf(flag)]);
    }
    if (!locks) throw new Error(`${m.name}: ${label} has nothing to press A at`);
  }
  return out;
};

/**
 * Tiles that are one thing until a flag is set and another after: the doors
 * of Pokémon Mansion, which one switch turns over, and of Blaine's quiz.
 *
 * `[x, y, flag, open]`, where `open` is what the tile is once the flag is
 * set. Only the ones that differ from the map as drawn.
 *
 * And the rock barriers of Victory Road, which come the other way round: drawn
 * open, and shut when the map loads unless a variable says a boulder is on the
 * switch. Those have the variable for a flag and 2 for `open`: a wall until.
 */
const mansionScripts = read("data/scripts/pokemon_mansion.inc").toString("utf8");
const turningOf = (m) => {
  const own = read(`data/maps/${m.name}/scripts.inc`).toString("utf8");
  const l = layoutIndex.get(m.json.layout);
  const out = [];
  const tiles = (label, flag, depth = 0) => {
    const text = own.includes(`${label}::`) ? own : mansionScripts;
    const from = text.indexOf(`${label}::`);
    if (from < 0 || depth > 3) throw new Error(`${m.name}: no ${label}`);
    const body = text.slice(from, text.slice(from).search(/\n\s(return|end)\b/) + from);
    for (const [, next] of body.matchAll(/\n\s+call (\w+)/g)) tiles(next, flag, depth + 1);
    for (const [, x, y, solid] of body.matchAll(/setmetatile\s+(\d+),\s*(\d+),\s*\w+,\s*([01])/g)) {
      const i = Number(y) * layouts[l].w + Number(x);
      const floor = ((blobs[l][i >> 2] >> ((i & 3) * 2)) & 1) === 1;
      const open = solid === "0";
      // A statue changes its eyes, not whether it can be walked through.
      if (open !== floor && !(open && /Statue/.test(body.split("\n").find((r) => r.includes(`${x},`) && r.includes(`${y},`)) || ""))) out.push([Number(x), Number(y), flagOf(flag), open ? 1 : 0]);
    }
  };
  if (/^(PokemonMansion_|CinnabarIsland_Gym$)/.test(m.name)) {
    for (const [, flag, label] of own.matchAll(/call_if_set (FLAG_\w+), (\w+)/g)) {
      if (/SWITCH_STATE|GYM_QUIZ/.test(flag) && !/Trainer/.test(label)) tiles(label, flag);
    }
    if (!out.length) throw new Error(`${m.name}: nothing turns`);
  }
  if (/^VictoryRoad_/.test(m.name)) {
    for (const [, name, label] of own.matchAll(/call_if_ne (VAR_\w+), 100, (\w+)/g)) {
      const from = own.indexOf(`${label}::`);
      const body = own.slice(from, own.indexOf("return", from));
      for (const [, x, y] of body.matchAll(/setmetatile\s+(\d+),\s*(\d+),\s*\w+,\s*1/g)) out.push([Number(x), Number(y), varOf(name), 2]);
    }
    if (!out.length) throw new Error(`${m.name}: no barriers`);
  }
  return out;
};

const DIRS = { down: 0, up: 1, left: 2, right: 3 };

/**
 * The floors an elevator offers, in the order its menu lists them.
 *
 * Its doors lead to MAP_DYNAMIC: wherever the script last said. So the script
 * is where the floors are, one `setdynamicwarp` each, and the panel is the
 * sign that runs it. Only the plain menus; Silph Co.'s is a scrolling list.
 */
const elevatorOf = (m) => {
  if (!/_Elevator$/.test(m.name)) return null;
  const script = read(`data/maps/${m.name}/scripts.inc`).toString("utf8");
  if (!script.includes("multichoicedefault")) return null;
  const floors = [];
  for (const [, row, label] of script.matchAll(/case (\d+), (\w+_To\w+)\n/g)) {
    const body = script.slice(script.indexOf(`${label}::`));
    const warp = body.match(/setdynamicwarp (\w+), 255, (\d+), (\d+)/);
    if (!warp || !mapIndex.has(warp[1])) throw new Error(`${m.name}: no floor for ${label}`);
    floors[Number(row)] = [mapIndex.get(warp[1]), Number(warp[2]), Number(warp[3])];
  }
  const panel = (m.json.bg_events || []).find((b) => /FloorSelect$/.test(b.script || ""));
  return floors.length && panel ? { p: [panel.x, panel.y], f: floors } : null;
};

const out = {
  version: 2,
  // Which cartridges these maps describe. FireRed and LeafGreen share them;
  // nothing else does, and a policy that walks Emerald with Kanto's walls
  // would be confidently, invisibly wrong.
  games: ["BPRE", "BPRG"],
  bin: { tiles: bin.length },
  layouts: layouts.map((l) => ({ id: l.id, w: l.w, h: l.h, at: l.at, e: l.e, ...(l.j.length ? { j: l.j } : {}), ...(l.s.length ? { s: l.s, p: l.p } : {}), ...(l.b.length ? { b: l.b } : {}) })),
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
    ...((r) => (r ? { r } : {}))(elevatorOf(m)),
    ...((v) => (v.length ? { v } : {}))(turningOf(m)),
    ...((o) => (o.length ? { o } : {}))((m.json.object_events || [])
      .filter((e) => OBSTACLE[e.graphics_id])
      .map((e) => {
        const what = OBSTACLE[e.graphics_id];
        // Two of Victory Road's are the one boulder, before and after it falls.
        const gone = what === "ball" || what === "boulder" ? flagOf(e.flag) : 0;
        return gone || what === "ball" ? [e.x, e.y, what, gone] : [e.x, e.y, what];
      })
      .concat(doorsOf(m))),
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
        pc: (() => {
          const l = layoutIndex.get(maps[i].json.layout);
          const at = behaviours[l].indexOf(PC);
          return at < 0 ? null : [at % layouts[l].w, (at / layouts[l].w) | 0];
        })(),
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
