// world.js — where the walls are, in the browser.
//
// The player used to navigate by a route someone had walked for it and a
// four-tile leash around the spot it started on. That is all it could do: a
// static page has no map, so "walk to the Pokémon Center" was not a thing it
// could be asked. `tools/gen-world.mjs` turns the decompilation's own layout
// data into two files small enough to ship (about 28 KB over the wire, against
// a bundle already four hundred), and this reads them.
//
// Walkability, elevation, tall grass, one-way ledges, spinners, trees and
// boulders, lifts, and how maps join are modelled. People are not, because they move. So every
// plan out of here is a proposal, and the thing walking it checks each step
// against the player's actual tile. That split is the whole design; it is why
// a wrong plan shows up as a step that did not happen rather than as a player
// wedged against a hedge for an hour.

import { wildOn } from "./wild.js";

/** Which way you leave a map to reach the one connected on that side. */
export const DIR = { DOWN: 0, UP: 1, LEFT: 2, RIGHT: 3 };

/** What the two bits a tile say. */
const FLOOR = 1;
const WATER = 2;
const GRASS = 3;

/**
 * Read the two files into something with methods.
 *
 * `fetch` is injected so this is testable without a browser — the checks run
 * it against the real generated files off disk.
 */
export async function loadWorld(base = "assets/world", { fetch: get = fetch } = {}) {
  const [meta, bin] = await Promise.all([
    get(`${base}.json`).then((r) => {
      if (!r.ok) throw new Error(`world.json: ${r.status}`);
      return r.json();
    }),
    get(`${base}.bin`).then((r) => {
      if (!r.ok) throw new Error(`world.bin: ${r.status}`);
      return r.arrayBuffer();
    }),
  ]);
  return world(meta, new Uint8Array(bin));
}

/** The same thing, from data already in hand. */
export function world(meta, tiles) {
  const byLocation = new Map();
  meta.maps.forEach((m, i) => byLocation.set(m.g * 1000 + m.n, i));

  /** Whether these maps describe the cartridge that is running. */
  const covers = (code) => meta.games.includes(code);

  const indexOf = (mapGroup, mapNum) => {
    const found = byLocation.get(mapGroup * 1000 + mapNum);
    return found === undefined ? -1 : found;
  };

  const grids = new Map();
  /**
   * One map's walkability, unpacked on first use.
   *
   * Two bits a tile in the file; a byte a tile here. Unpacking every layout up
   * front would cost a quarter of a megabyte for the ninety-nine per cent of
   * Kanto a given run never visits, so this does it per map and keeps it.
   */
  const gridOf = (mapGroup, mapNum) => {
    const index = indexOf(mapGroup, mapNum);
    if (index < 0) return null;
    if (grids.has(index)) return grids.get(index);
    const map = meta.maps[index];
    const layout = meta.layouts[map.l];
    if (!layout) {
      grids.set(index, null);
      return null;
    }
    const { w: width, h: height, at } = layout;
    const open = new Uint8Array(width * height);
    const grass = new Uint8Array(width * height);
    for (let i = 0; i < width * height; i++) {
      const packed = (tiles[at + (i >> 2)] >> ((i & 3) * 2)) & 3;
      open[i] = packed === FLOOR || packed === GRASS ? 1 : 0;
      grass[i] = packed === GRASS ? 1 : 0;
    }
    const inside = (x, y) => x >= 0 && y >= 0 && x < width && y < height;
    const made = {
      index,
      name: map.name,
      width,
      height,
      indoor: !!map.in,
      at: (x, y) => (inside(x, y) ? open[y * width + x] === 1 : false),
      isGrass: (x, y) => (inside(x, y) ? grass[y * width + x] === 1 : false),
    };
    grids.set(index, made);
    return made;
  };

  // -- walking across the whole world ---------------------------------------
  //
  // This used to ask which maps touch. That is a different question from
  // which can be walked between, and the difference was most of Kanto: from
  // Route 6 it sent every trip north through Saffron, whose guards turn you
  // back, and from any map split in two by a hedge it named an exit on the far
  // side. Six of nine destinations failed before taking a step. So trips are
  // searched over tiles instead, every map at once, through the doors.

  const STEP = [[0, 1], [0, -1], [-1, 0], [1, 0]]; // DOWN, UP, LEFT, RIGHT
  const bases = [];
  let total = 0;
  meta.maps.forEach((m) => {
    const l = meta.layouts[m.l];
    bases.push(total);
    total += l ? l.w * l.h : 0;
  });
  const cells = new Map();
  /** One map as the search needs it: open, height, ledges, exits, obstacles. */
  const cellsOf = (index) => {
    if (cells.has(index)) return cells.get(index);
    const m = meta.maps[index];
    const l = m && meta.layouts[m.l];
    if (!l) { cells.set(index, null); return null; }
    const ledge = new Map(l.j || []);
    const warps = new Map();
    // A lift's door leads nowhere on paper: its floors are in `r`.
    m.w.forEach((w) => { if ((w[2] >= 0 || m.r) && w[4] !== 9) warps.set(w[1] * l.w + w[0], w); });
    const things = new Map((m.o || []).map(([x, y, what]) => [y * l.w + x, what]));
    const made = {
      m, w: l.w, h: l.h, ledge, warps, things, spin: new Map(l.s || []), stop: new Set(l.p || []), sides: new Map(l.b || []),
      open: (i) => ((tiles[l.at + (i >> 2)] >> ((i & 3) * 2)) & FLOOR) !== 0,
      water: (i) => ((tiles[l.at + (i >> 2)] >> ((i & 3) * 2)) & 3) === WATER,
      height: (i) => (l.e === undefined ? 0 : (tiles[l.e + (i >> 1)] >> ((i & 1) * 4)) & 15),
    };
    cells.set(index, made);
    return made;
  };
  // Having been put down on a pad is not the same as having walked onto it:
  // the one stands there and can step off any side, the other is taken away.
  // So a pad is two places, and the second set comes after all the tiles.
  // There is a ROCKET on Silph Co. 5F who can only be got past by using both.
  const landed = new Map();
  const pads = [];
  meta.maps.forEach((m, index) => {
    const l = meta.layouts[m.l];
    if (l) for (const [x, y, to, , kind] of m.w) {
      if (kind !== 4 || to < 0) continue;
      const node = bases[index] + y * l.w + x;
      landed.set(node, total + pads.length);
      pads.push(node);
    }
  });
  const tileOf = (node) => (node < total ? node : pads[node - total]);
  const mapOfNode = (id) => {
    const node = tileOf(id);
    let lo = 0, hi = bases.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (bases[mid] <= node) lo = mid; else hi = mid - 1;
    }
    return lo;
  };

  /**
   * Search outwards from a tile, across every map that can be walked to.
   *
   * `done(index, x, y)` ends it. `blocked` is tiles a walk has been refused
   * ("group/num:x,y"), `avoid` is whole maps not to enter. `walls` is tiles
   * behind a door that has not opened, `moved` is things in the way that have
   * gone, and `rides` is the lifts that will run, by map index. `cut` goes
   * through trees and `take` through items on the ground, which are as solid as
   * walls until somebody picks them up. `key` opens locked doors, `floors` is
   * walls that have turned into a way through, and `surf` is over water. Returns the search itself, for `travel` to read a path out of or `reach` distances.
   */
  const search = (here, { blocked = null, avoid = null, done = null, cut = false, walls = null, moved = null, rides = null, take = false, key = false, floors = null, surf = false } = {}) => {
    const start = indexOf(here.map.mapGroup, here.map.mapNum);
    const first = start < 0 ? null : cellsOf(start);
    if (!first) return null;
    const size = total + pads.length;
    const came = new Int32Array(size).fill(-1);
    const how = new Uint8Array(size); // direction + 1, or 8 + direction through an exit
    const far = new Uint16Array(size);
    const height = new Uint8Array(size);
    const under = bases[start] + here.y * first.w + here.x;
    const from = landed.has(under) ? landed.get(under) : under;
    came[from] = from;
    height[from] = first.height(here.y * first.w + here.x);
    const queue = [from];
    let hit = -1;
    const barred = (t, j, tx, ty) => {
      const at = `${t.m.g}/${t.m.n}:${tx},${ty}`;
      if (walls && walls.has(at)) return true;
      const what = t.things.get(j);
      return !!what && !(cut && what === "tree") && !(take && what === "ball") && !(key && what === "lock") && !(moved && moved.has(at));
    };
    /**
     * Where a spinner leaves you. It throws you its way until something
     * catches you, another one turns you, or there is a wall.
     */
    const thrown = (c, x, y) => {
      let way = c.spin.get(y * c.w + x);
      for (let n = 0; n < 200; n++) {
        const i = y * c.w + x;
        if (c.stop.has(i)) return [x, y];
        if (c.spin.has(i)) way = c.spin.get(i);
        const nx = x + STEP[way][0];
        const ny = y + STEP[way][1];
        const j = ny * c.w + nx;
        if (nx < 0 || ny < 0 || nx >= c.w || ny >= c.h || barred(c, j, nx, ny) || !(c.open(j) || c.spin.has(j))) return [x, y];
        x = nx;
        y = ny;
      }
      return null; // round and round
    };

    for (let head = 0; head < queue.length; head++) {
      const node = queue[head];
      const index = mapOfNode(node);
      const c = cellsOf(index);
      const i = tileOf(node) - bases[index];
      const x = i % c.w;
      const y = (i / c.w) | 0;
      if (done && done(index, x, y)) { hit = node; break; }

      const visit = (toIndex, tx, ty, code, forced) => {
        const t = cellsOf(toIndex);
        if (!t || tx < 0 || ty < 0 || tx >= t.w || ty >= t.h) return false;
        const j = ty * t.w + tx;
        const tile = bases[toIndex] + j;
        const next = code >= 8 && landed.has(tile) ? landed.get(tile) : tile;
        if (came[next] !== -1) return false;
        if (toIndex !== index && avoid && avoid.has(toIndex)) return false;
        const wet = t.water(j);
        const turned = !!floors && floors.has(`${t.m.g}/${t.m.n}:${tx},${ty}`);
        if (!forced && !t.open(j) && !turned && !(wet && surf)) return false;
        if (barred(t, j, tx, ty)) return false;
        // The lip of a drop, from either side of it.
        if (!forced) {
          const way = code >= 8 ? code - 8 : code - 1;
          if ((c.sides.get(i) >> way) & 1 || (t.sides.get(j) >> (way ^ 1)) & 1) return false;
        }
        if (blocked && blocked.has(`${t.m.g}/${t.m.n}:${tx},${ty}`)) return false;
        // The game's rule: 0 joins anything, 15 is a bridge that keeps
        // whatever height you came at, and otherwise heights must agree.
        const up = t.height(j);
        // Getting on and off the water is its own rule: from the ground floor,
        // which is 3, and back onto it, and heights have nothing to say.
        const swimming = c.water(i);
        if (wet !== swimming && !forced) {
          if (wet ? height[node] !== 3 : up !== 3) return false;
        } else if (!forced && up !== 0 && up !== 15 && height[node] !== 0 && up !== height[node]) return false;
        came[next] = node;
        how[next] = code;
        far[next] = far[node] + 1;
        height[next] = up === 15 ? height[node] : up;
        queue.push(next);
        return true;
      };

      const warp = c.warps.get(i);
      const through = (w) => {
        const code = 8 + (w[4] < 4 ? w[4] : 1);
        if (w[2] < 0) {
          if (!rides || !rides.has(index)) return;
          for (const [to, fx, fy] of c.m.r.f) {
            const t = cellsOf(to);
            const door = t && t.warps.get(fy * t.w + fx);
            visit(to, fx, fy + (door && door[4] === 5 ? 1 : 0), 8 + w[4], true);
          }
          return;
        }
        const t = cellsOf(w[2]);
        const out = t && t.m.w[w[3]];
        if (!out) return;
        // Coming out of a door puts you on the step below it.
        visit(w[2], out[0], out[1] + (out[4] === 5 ? 1 : 0), code, true);
      };
      // Landing on a ladder is not taking it: only a step onto one is, or every
      // cave mouth sends the search straight back out of the cave.
      if (warp && node < total && warp[4] === 4) { through(warp); continue; }
      // A mat already stood on and pressed at to no effect is crossed off, and
      // that has to hold while still standing on it.
      if (warp && warp[4] < 4 && !(blocked && blocked.has(`${c.m.g}/${c.m.n}:${x},${y}`))) through(warp);

      for (let d = 0; d < 4; d++) {
        const nx = x + STEP[d][0];
        const ny = y + STEP[d][1];
        if (nx < 0 || ny < 0 || nx >= c.w || ny >= c.h) {
          for (const [dir, shift, to] of c.m.c) {
            if (dir !== d) continue;
            const t = cellsOf(to);
            if (!t) continue;
            if (d === DIR.DOWN) visit(to, x - shift, 0, 8 + d, false);
            else if (d === DIR.UP) visit(to, x - shift, t.h - 1, 8 + d, false);
            else if (d === DIR.LEFT) visit(to, t.w - 1, y - shift, 8 + d, false);
            else visit(to, 0, y - shift, 8 + d, false);
          }
          continue;
        }
        const j = ny * c.w + nx;
        const door = c.warps.get(j);
        if (door && door[4] === 5) {
          if (d === DIR.UP && !(blocked && blocked.has(`${c.m.g}/${c.m.n}:${nx},${ny}`))) through(door);
          continue;
        }
        if (c.spin.has(j)) {
          if (barred(c, j, nx, ny)) continue;
          const end = thrown(c, nx, ny);
          if (end) visit(index, end[0], end[1], 1 + d, true);
          continue;
        }
        if (c.ledge.get(j) === d) { visit(index, nx + STEP[d][0], ny + STEP[d][1], 1 + d, false); continue; }
        visit(index, nx, ny, 1 + d, false);
      }
    }
    return { came, how, far, from, hit };
  };

  /**
   * The next leg of a trip: tiles to walk on this map, then how to leave it.
   *
   * One leg rather than the whole trip because the honest starting point for
   * the next one is wherever this one really ends. `targets` are positions; one
   * with no `x` means anywhere on that map. `press` is the direction that
   * takes the exit, `steps` is how far the whole trip is.
   */
  const travel = (here, targets, options = {}) => {
    const wanted = new Map();
    for (const t of [].concat(targets)) {
      const index = indexOf(t.mapGroup, t.mapNum);
      if (index >= 0) wanted.set(t.x === undefined ? `${index}` : `${index}:${t.x},${t.y}`, t);
    }
    const look = (extra) => search(here, {
      ...options, cut: false, take: false, ...extra,
      done: (index, x, y) => wanted.has(`${index}:${x},${y}`) || wanted.has(`${index}`),
    });
    // Round a tree rather than through it wherever there is a way round.
    let found = look({});
    if (options.take && (!found || found.hit < 0)) found = look({ take: true });
    if (options.cut && (!found || found.hit < 0)) found = look({ take: options.take, cut: true });
    if (!found || found.hit < 0) return null;
    const start = indexOf(here.map.mapGroup, here.map.mapNum);
    const end = mapOfNode(found.hit);
    const w = cellsOf(end).w;
    const at = tileOf(found.hit) - bases[end];
    const target = wanted.get(`${end}:${at % w},${(at / w) | 0}`) || wanted.get(`${end}`);
    const nodes = [];
    for (let n = found.hit; n !== found.from; n = found.came[n]) nodes.push(n);
    nodes.reverse();
    const legs = [];
    let press = null;
    let to = null;
    let ride = null;
    const mine = cellsOf(start);
    let was = here;
    for (const n of nodes) {
      if (found.how[n] >= 8) {
        press = found.how[n] - 8;
        const index = mapOfNode(n);
        to = place(index);
        if (mine.m.r) ride = { x: mine.m.r.p[0], y: mine.m.r.p[1], row: mine.m.r.f.findIndex((f) => f[0] === index) };
        break;
      }
      const i = tileOf(n) - bases[start];
      const leg = { x: i % mine.w, y: (i / mine.w) | 0 };
      // Onto a spinner: which way to step, since where it ends says nothing.
      const d = found.how[n] - 1;
      if (mine.water(i) && !mine.water(was.y * mine.w + was.x)) leg.launch = d;
      if (mine.spin.has((was.y + STEP[d][1]) * mine.w + was.x + STEP[d][0])) leg.slide = d;
      legs.push(leg);
      was = leg;
    }
    // The exit, if it is a pad or a ladder, which takes whoever walks onto it.
    let pad = null;
    if (press !== null) {
      const kind = (t) => { const w = mine.warps.get(t.y * mine.w + t.x); return w ? w[4] : -1; };
      if (legs.length && kind(was) === 4) pad = { x: was.x, y: was.y };
    }
    // All of these come out of the way when A is pressed at them.
    const gone = (t) => !!options.moved && options.moved.has(`${mine.m.g}/${mine.m.n}:${t.x},${t.y}`);
    const trees = legs.filter((t) => ["tree", "ball", "lock"].includes(mine.things.get(t.y * mine.w + t.x)) && !gone(t));
    return { tiles: legs, press, to, ride, pad, steps: nodes.length, target, trees };
  };

  /** The whole search, to ask about any tile: `steps(index, x, y)` is how far
   *  it is or -1, and `any(index)` is whether that map is entered at all. */
  const reached = (here, options = {}) => {
    const found = search(here, options);
    if (!found) return null;
    const steps = (index, x, y) => {
      const c = cellsOf(index);
      if (!c || x < 0 || y < 0 || x >= c.w || y >= c.h) return -1;
      const n = bases[index] + y * c.w + x;
      const l = landed.get(n);
      const by = [n, l].filter((k) => k !== undefined && found.came[k] !== -1).map((k) => found.far[k]);
      return by.length ? Math.min(...by) : -1;
    };
    const entered = new Map();
    const any = (index) => {
      if (!entered.has(index)) {
        const c = cellsOf(index);
        let yes = false;
        for (let i = 0; c && i < c.w * c.h && !yes; i++) yes = found.came[bases[index] + i] !== -1;
        entered.set(index, yes);
      }
      return entered.get(index);
    };
    return { steps, any };
  };

  /** One tile, for whoever has to think about it a tile at a time. */
  const tile = (index, x, y) => {
    const c = cellsOf(index);
    if (!c || x < 0 || y < 0 || x >= c.w || y >= c.h) return null;
    const i = y * c.w + x;
    const warp = c.warps.get(i);
    return { open: c.open(i), height: c.height(i), warp: warp ? warp[4] : -1, ledge: c.ledge.has(i), sides: c.sides.get(i) || 0, thing: c.things.get(i) || null };
  };

  /** One map for drawing: its size, and what kind of ground each tile is. */
  const ground = (index) => {
    const c = cellsOf(index);
    if (!c) return null;
    const grid = gridOf(c.m.g, c.m.n);
    return {
      width: c.w, height: c.h,
      at: (x, y) => {
        const i = y * c.w + x;
        if (c.things.has(i) && c.things.get(i) !== "ball") return c.things.get(i);
        if (c.warps.has(i)) return "door";
        if (c.ledge.has(i)) return "ledge";
        return grid.isGrass(x, y) ? "grass" : c.open(i) ? "open" : c.water(i) ? "water" : "wall";
      },
    };
  };

  /** Steps from a position to every map that can be walked to, by map index,
   *  and to that map's nearest grass. */
  const reach = (here, options = {}) => {
    const found = search(here, options);
    const out = new Map();
    if (!found) return out;
    meta.maps.forEach((m, index) => {
      const c = cellsOf(index);
      if (!c) return;
      const grid = gridOf(m.g, m.n);
      let steps = -1;
      let grass = -1;
      let count = 0;
      for (let i = 0; i < c.w * c.h; i++) {
        const n = bases[index] + i;
        if (found.came[n] === -1) continue;
        const d = found.far[n];
        if (steps < 0 || d < steps) steps = d;
        if (grid.isGrass(i % c.w, (i / c.w) | 0)) { count++; if (grass < 0 || d < grass) grass = d; }
      }
      if (steps >= 0) out.set(index, { steps, grass, tiles: count });
    });
    return out;
  };

  const mapAt = (mapGroup, mapNum) => {
    const index = indexOf(mapGroup, mapNum);
    return index < 0 ? null : meta.maps[index];
  };
  const place = (index) => {
    const m = meta.maps[index];
    return m ? { mapGroup: m.g, mapNum: m.n, name: m.name } : null;
  };

  /**
   * The patch of tall grass a tile belongs to, as a set of "x,y".
   *
   * This is what a grind should be confined to, and the reason the leash it
   * replaces was never right: a leash is a square box around one anchor tile,
   * and grass is not square. Four tiles in every direction from the middle of
   * Route 6 includes the path, the ledge and the trainer standing on it, so a
   * walk that respects the leash perfectly still wanders steadily out of the
   * grass -- which is exactly what it did.
   *
   * Flood-filled over walkable grass, so it is the reachable patch rather
   * than every grass tile on the map: the grass across a river is not
   * somewhere this walk can get to, and including it would make "am I still
   * in my patch" answer yes from the wrong side of the water.
   */
  const grassPatch = (mapGroup, mapNum, from, { limit = 4000 } = {}) => {
    const grid = gridOf(mapGroup, mapNum);
    if (!grid) return null;
    const isPatch = (x, y) => grid.at(x, y) && grid.isGrass(x, y);

    // Start from `from` if it is grass, otherwise the nearest grass tile that
    // is: a run set going from the path beside the grass should still get the
    // patch it is plainly meant to work.
    let seed = isPatch(from.x, from.y) ? { x: from.x, y: from.y } : null;
    if (!seed) {
      const near = pathToAny(grid, from, grassOn(mapGroup, mapNum));
      if (!near) return null;
      seed = near.target;
    }

    const patch = new Set([`${seed.x},${seed.y}`]);
    const queue = [seed];
    for (let head = 0; head < queue.length && patch.size < limit; head++) {
      const { x, y } = queue[head];
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const nx = x + dx;
        const ny = y + dy;
        const key = `${nx},${ny}`;
        if (patch.has(key) || !isPatch(nx, ny)) continue;
        patch.add(key);
        queue.push({ x: nx, y: ny });
      }
    }
    return { seed, tiles: patch, has: (x, y) => patch.has(`${x},${y}`) };
  };

  /** The Pokémon Center whose inside this map is, if it is one. */
  const centreInside = (mapGroup, mapNum) => {
    const index = indexOf(mapGroup, mapNum);
    if (index < 0) return null;
    return meta.centres.find((c) => c.map === index) || null;
  };

  /** Grass on this map, as tiles — where a grind can actually happen. */
  const grassOn = (mapGroup, mapNum) => {
    const grid = gridOf(mapGroup, mapNum);
    if (!grid) return [];
    const out = [];
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) if (grid.isGrass(x, y)) out.push({ x, y });
    }
    return out;
  };

  /**
   * Places with wild Pokémon the player can really walk to, nearest first.
   *
   * Every one carries a tile to stand on that the walk can reach. The middle
   * of a map's biggest patch is no use if that patch is across a river, and on
   * Route 4 it is: the good grass is past a ledge that only goes one way.
   *
   * `centre` is the walk from there to the nearest Pokémon Center, which is
   * the other half of whether somewhere is worth training. Somewhere with no
   * way to one is somewhere a run cannot recover from, so it is left out.
   */
  const placesNear = (here, { code = null, limit = 40, ...pass } = {}) => {
    const found = search(here, pass);
    if (!found) return [];
    const inCentre = new Set(meta.centres.map((c) => c.map));
    const out = [];
    meta.maps.forEach((m, index) => {
      const c = cellsOf(index);
      if (!c || m.in) return;
      const grid = gridOf(m.g, m.n);
      const wild = code ? wildOn(code, m.g, m.n) : [];
      const got = [];
      const any = [];
      for (let i = 0; i < c.w * c.h; i++) {
        if (found.came[bases[index] + i] === -1) continue;
        const x = i % c.w;
        const y = (i / c.w) | 0;
        if (grid.isGrass(x, y)) got.push([x, y, found.far[bases[index] + i]]);
        else if (wild.length && !c.warps.has(i)) any.push([x, y, found.far[bases[index] + i]]);
      }
      // A cave has no grass and wild Pokémon on every floor tile, but a town
      // with Surf encounters does not count, hence "no grass on it at all".
      const cave = !got.length && wild.length > 0 && grassOn(m.g, m.n).length === 0;
      const tiles = cave ? any : got;
      if (tiles.length < 8) return;
      const near = Math.min(...tiles.map((t) => t[2]));
      const has = new Set(tiles.map((t) => `${t[0]},${t[1]}`));
      let best = null;
      for (const [x, y, d] of tiles) {
        // Room to walk, and not the far end of the route to get it.
        let room = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (has.has(`${x + dx},${y + dy}`)) room++;
        const score = room - (d - near) / 8;
        if (!best || score > best.score) best = { x, y, score };
      }
      out.push({
        name: m.name, mapGroup: m.g, mapNum: m.n, steps: near, tiles: tiles.length, cave, wild,
        spot: { mapGroup: m.g, mapNum: m.n, x: best.x, y: best.y },
      });
    });
    return out
      .sort((a, b) => a.steps - b.steps)
      .slice(0, limit)
      .map((p) => {
        const from = { x: p.spot.x, y: p.spot.y, map: p.spot };
        const to = search(from, { ...pass, done: (index) => inCentre.has(index) });
        return { ...p, centre: to && to.hit >= 0 ? to.far[to.hit] : null };
      })
      .filter((p) => p.centre !== null);
  };

  /** Names of every map that can be walked to, with how far each is. */
  const mapsNear = (here, options = {}) =>
    [...reach(here, options)]
      .map(([index, r]) => ({ ...place(index), steps: r.steps }))
      .sort((a, b) => a.steps - b.steps);

  /** Where to stop when somebody says a place: a town means outside its
   *  Pokémon Center, and anywhere else means anywhere on it. */
  const standAt = (name) => {
    const plain = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const index = meta.maps.findIndex((m) => plain(m.name) === plain(name));
    if (index < 0) return null;
    const centre = meta.centres.find((c) => c.outside === index);
    return centre ? { ...place(index), x: centre.door[0], y: centre.door[1] + 1 } : place(index);
  };

  /** The tile to stand on to grind a named map: the middle of its largest
   *  patch of grass, so the leash has grass on every side of it. */
  const grindSpot = (mapGroup, mapNum) => {
    const grass = grassOn(mapGroup, mapNum);
    if (grass.length === 0) return null;
    // The tile with the most grass around it, which is the middle of the
    // biggest patch without having to find the patches.
    const has = new Set(grass.map((t) => `${t.x},${t.y}`));
    let best = null;
    for (const t of grass) {
      let near = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) if (has.has(`${t.x + dx},${t.y + dy}`)) near++;
      }
      if (!best || near > best.near) best = { ...t, near };
    }
    return best ? { mapGroup, mapNum, x: best.x, y: best.y } : null;
  };

  return {
    meta, covers, mapAt, gridOf, travel, reach, reached, ground, tile, mapsNear, standAt,
    grassOn, place, indexOf, placesNear, grindSpot, grassPatch, centreInside,
  };
}

/**
 * The shortest walk to whichever of several tiles is closest — and, more to
 * the point, to one that can actually be reached.
 *
 * Picking the nearest candidate by straight-line distance is wrong in a way
 * that looks right: Route 6's bottom-left corner is open ground two tiles from
 * where the player stands and walled off from it entirely, and the way out is
 * a corridor nine tiles east. Only a search knows that.
 */
export function pathToAny(map, from, targets, { blocked = null, enterGoal = false } = {}) {
  // Two different kinds of "cannot go there", and conflating them plans a
  // path into a tree. The grid's own answer is terrain and is final. The
  // `blocked` overlay is doors and people -- things that are impassable on
  // the way past and are exactly where you are going when they are the goal.
  // So a goal may override the overlay and may never override the terrain.
  const terrain = (x, y) => map.at(x, y);
  const overlay = (x, y) => !(blocked && blocked.has(`${x},${y}`));
  const start = from.y * map.width + from.x;
  const goals = new Map();
  for (const t of targets) {
    if (t.x < 0 || t.y < 0 || t.x >= map.width || t.y >= map.height) continue;
    // A wall is not a destination -- but a door is, and every Pokémon Center
    // door in the game is a solid tile. The game warps you as you walk into
    // it; the collision bit never permits the step. So terrain rules out a
    // goal unless the caller says this goal is a warp.
    if (!enterGoal && !terrain(t.x, t.y)) continue;
    goals.set(t.y * map.width + t.x, t);
  }
  if (goals.size === 0) return null;

  const came = new Int32Array(map.width * map.height).fill(-1);
  const queue = [start];
  came[start] = start;
  let goal = -1;
  for (let head = 0; head < queue.length && goal === -1; head++) {
    const at = queue[head];
    if (goals.has(at)) { goal = at; break; }
    const x = at % map.width;
    const y = (at / map.width) | 0;
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const nx = x + dx;
      const ny = y + dy;
      const next = ny * map.width + nx;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      if (!terrain(nx, ny) && !(enterGoal && goals.has(next))) continue;
      // Past the overlay only if this is where we are going: a door is a wall
      // to walk around and the destination to step onto, and which one it is
      // depends only on whether it is being aimed at.
      if (!overlay(nx, ny) && !goals.has(next)) continue;
      if (came[next] !== -1) continue;
      came[next] = at;
      queue.push(next);
    }
  }
  if (goal === -1) return null;
  const tiles = [];
  for (let at = goal; at !== start; at = came[at]) {
    tiles.push({ x: at % map.width, y: (at / map.width) | 0 });
  }
  return { tiles: tiles.reverse(), target: goals.get(goal) };
}

/** A shortest walk from one tile to another. */
export function path(map, from, to, options) {
  const found = pathToAny(map, from, [to], options);
  return found ? found.tiles : null;
}

/** Every open tile along the side of a map you would walk off to reach the
 *  map connected there. */
export function edgeTiles(map, dir) {
  const out = [];
  if (dir === DIR.DOWN || dir === DIR.UP) {
    const y = dir === DIR.DOWN ? map.height - 1 : 0;
    for (let x = 0; x < map.width; x++) out.push({ x, y });
  } else {
    const x = dir === DIR.RIGHT ? map.width - 1 : 0;
    for (let y = 0; y < map.height; y++) out.push({ x, y });
  }
  return out;
}
