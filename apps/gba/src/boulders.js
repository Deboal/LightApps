// boulders.js — pushing a boulder to where it has to go.
//
// Victory Road is shut by four rock barriers, and each opens for as long as
// there is a boulder on its switch. A boulder can only be pushed, from the
// side opposite, one tile at a time, and one pushed into a corner stays there
// until the player leaves the floor and comes back. So the whole of it is
// worked out before the first push: a place is where the boulder is and which
// side of it the player can get to. After every push it is asked for again
// from where things really are, because a wild Pokémon or a trainer may have
// had something to say in between.

import { BTN } from "./buttons.js";
import { settle } from "./drive.js";
import { access, choose, face, goSafely, hearOut, pressUntil, throughBattle, worn } from "./journey.js";

const STEP = [[0, 1], [0, -1], [-1, 0], [1, 0]]; // DOWN, UP, LEFT, RIGHT
const PRESS = [BTN.DOWN, BTN.UP, BTN.LEFT, BTN.RIGHT];
/** Set while a Pokémon is using STRENGTH, and forgotten at every door. */
const USING = 0x805;
const HOLE = 4;

/** Where a boulder that started at `from` is now. */
export function whereIs(state, boulder) {
  const live = (state.objects || []).find((o) => o.boulder && o.mapGroup === boulder.mapGroup && o.mapNum === boulder.mapNum &&
    o.homeX === boulder.x && o.homeY === boulder.y);
  return live ? { x: live.x, y: live.y } : { x: boulder.x, y: boulder.y };
}

/**
 * The pushes that take a boulder to `to`, or null if there are none.
 *
 * Each is `{ x, y, dir }`: stand there and push that way. The fewest pushes,
 * and between two the same the one with less walking is not looked for.
 */
export function pushing(world, state, boulder, to) {
  const index = world.indexOf(boulder.mapGroup, boulder.mapNum);
  const start = whereIs(state, boulder);
  const pass = access(world, state);
  const name = (x, y) => `${boulder.mapGroup}/${boulder.mapNum}:${x},${y}`;
  // Free of everything but the boulder being pushed, which is thought about
  // separately: it is not where it was after the first push.
  const free = (x, y) => {
    const t = world.tile(index, x, y);
    if (!t || !t.open || t.ledge) return null;
    if (x === start.x && y === start.y) return t;
    if (pass.walls.has(name(x, y)) || (t.thing && !pass.moved.has(name(x, y)))) return null;
    return t;
  };
  const joins = (a, b) => a === 0 || b === 0 || a === 15 || b === 15 || a === b;
  /** Whether the step from one tile to the next crosses the lip of a drop. */
  const lip = (x, y, d) => {
    const from = world.tile(index, x, y);
    const into = world.tile(index, x + STEP[d][0], y + STEP[d][1]);
    return !from || !into || ((from.sides >> d) & 1) === 1 || ((into.sides >> (d ^ 1)) & 1) === 1;
  };
  const takes = (x, y) => {
    const t = world.tile(index, x, y);
    if (!t) return false;
    if (x === to.x && y === to.y && t.warp === HOLE) return true;
    return !!free(x, y) && t.warp < 0 && joins(t.height, 3);
  };
  /** Everywhere the player can walk to on this floor with the boulder at b. */
  const flood = (from, b) => {
    const seen = new Map([[`${from.x},${from.y}`, from.h]]);
    const queue = [from];
    for (let head = 0; head < queue.length; head++) {
      const { x, y, h } = queue[head];
      for (let d = 0; d < 4; d++) {
        const nx = x + STEP[d][0];
        const ny = y + STEP[d][1];
        const key = `${nx},${ny}`;
        if (seen.has(key) || (nx === b.x && ny === b.y)) continue;
        const t = free(nx, ny);
        // A mat only takes somebody who presses the way it points.
        if (!t || t.warp >= HOLE || !joins(h, t.height) || lip(x, y, d)) continue;
        const up = t.height === 15 ? h : t.height;
        seen.set(key, up);
        queue.push({ x: nx, y: ny, h: up });
      }
    }
    return seen;
  };

  const reached = world.reached(state.position, pass);
  if (!reached) return null;
  const queue = [];
  const been = new Set();
  const add = (b, side, path, h) => {
    const key = `${b.x},${b.y}/${side}`;
    if (been.has(key)) return;
    been.add(key);
    queue.push({ b, side, path, h });
  };
  /** The side to push from to send it `d`: the tile behind it. */
  const behind = (b, d) => ({ x: b.x - STEP[d][0], y: b.y - STEP[d][1] });
  for (let d = 0; d < 4; d++) {
    const at = behind(start, d);
    if (reached.steps(index, at.x, at.y) >= 0) add(start, d, [], world.tile(index, at.x, at.y).height);
  }
  for (let head = 0; head < queue.length; head++) {
    const { b, side, path, h } = queue[head];
    if (b.x === to.x && b.y === to.y) return path;
    const next = { x: b.x + STEP[side][0], y: b.y + STEP[side][1] };
    if (!takes(next.x, next.y) || lip(b.x, b.y, side)) continue;
    const stood = behind(b, side);
    const made = [...path, { ...stood, dir: side }];
    if (next.x === to.x && next.y === to.y) return made;
    const around = flood({ ...stood, h }, next);
    for (let d = 0; d < 4; d++) {
      const at = behind(next, d);
      const up = around.get(`${at.x},${at.y}`);
      if (up !== undefined) add(next, d, made, up);
    }
  }
  return null;
}

/** Ask whoever knows it to use STRENGTH, facing a boulder. */
function* braced() {
  const asked = yield* pressUntil(["yesNo"], { limit: 300 });
  if (!asked.ok) { yield* hearOut(); return { ok: false, reason: "nobody offered to use STRENGTH" }; }
  const yes = yield* choose(0);
  if (!yes.ok) return yes;
  yield* hearOut();
  const state = yield* settle(20);
  return state.flag(USING) ? { ok: true } : { ok: false, reason: "STRENGTH did not take" };
}

/**
 * Push a boulder home. `done(state)` is asked of the save, since a boulder on
 * a switch and a switch that has been pressed are two different things.
 */
export function* pushTo(world, boulder, to, done, { mend = null } = {}) {
  let failed = 0;
  for (let turn = 0; turn < 160 && failed < 6; turn++) {
    let state = yield* settle(6);
    if (state.inBattle) { const out = yield* throughBattle({ potions: true }); if (!out.ok) return out; continue; }
    if (done(state)) return { ok: true };
    if (mend && worn(state)) { const better = yield* mend(); if (better.lost) return better; }
    const way = pushing(world, state, boulder, to);
    if (!way || !way.length) return { ok: false, stuck: true, reason: "the boulder cannot be got to where it has to go from here" };
    const [first] = way;
    const spot = { mapGroup: boulder.mapGroup, mapNum: boulder.mapNum, x: first.x, y: first.y };
    const there = yield* goSafely(world, spot, { until: done, ...(mend ? { mend } : {}) });
    if (!there.ok) { if (there.lost || there.unreachable) return there; failed += 1; yield* settle(30); continue; }
    yield* face(first.dir);
    state = yield* settle(4);
    if (state.inBattle) continue;
    if (!state.flag(USING)) {
      const ready = yield* braced();
      if (!ready.ok) { failed += 1; continue; }
    }
    const was = whereIs(yield* settle(4), boulder);
    let moved = false;
    for (let i = 0; i < 120 && !moved; i++) {
      // The game takes the controls for as long as a push lasts, which is not
      // being refused. It is watched and nothing more is pressed.
      state = yield state.fieldLocked === true ? 0 : PRESS[first.dir];
      if (state.inBattle) break;
      const now = whereIs(state, boulder);
      moved = now.x !== was.x || now.y !== was.y || done(state);
    }
    state = yield* settle(24);
    if (state.fieldLocked === true) yield* hearOut();
    failed = moved ? 0 : failed + 1;
  }
  return { ok: false, reason: "the boulder would not move" };
}
