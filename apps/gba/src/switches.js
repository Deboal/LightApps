// switches.js — getting about somewhere that one switch turns inside out.
//
// Every statue in Pokémon Mansion presses the same switch, and pressing it
// opens half the doors on four floors and shuts the other half. So where the
// player can go depends on how the switch lies, and how it lies depends on
// where they have been. That is a small map of its own: a place is a statue
// and a way up, and this finds the shortest walk through it. Nothing about
// which statue to press is written down.

import { access } from "./journey.js";

const STEP = [[0, 1], [0, -1], [-1, 0], [1, 0]];

/** The same save with the switch lying the other way. */
const lying = (state, flag, on) => ({ ...state, flag: (id) => (id === flag ? on : state.flag(id)) });

/**
 * Which statues to press, in order, to be able to walk to one of `targets`.
 *
 * `statues` are `{ mapGroup, mapNum, x, y }`. Answers `{ press, steps }`, with
 * nothing to press if the way is already open, or null if no pressing helps.
 */
export function pressing(world, state, targets, statues, flag) {
  const at = (t) => world.indexOf(t.mapGroup, t.mapNum);
  const beside = (t) => STEP.map(([dx, dy]) => ({ ...t, x: t.x + dx, y: t.y + dy })).filter((n) => {
    const grid = world.gridOf(n.mapGroup, n.mapNum);
    return !!grid && grid.at(n.x, n.y);
  });
  const open = [{ here: state.position, on: state.flag(flag), steps: 0, press: [], key: "start" }];
  const seen = new Set();
  let best = null;
  while (open.length) {
    open.sort((a, b) => a.steps - b.steps);
    const now = open.shift();
    if (best && now.steps >= best.steps) break;
    if (seen.has(now.key)) continue;
    seen.add(now.key);
    const reached = world.reached(now.here, access(world, lying(state, flag, now.on)));
    if (!reached) continue;
    const far = (t) => (t.x === undefined ? (reached.any(at(t)) ? 1 : -1) : reached.steps(at(t), t.x, t.y));
    for (const t of targets) {
      const d = far(t);
      if (d >= 0 && (!best || now.steps + d < best.steps)) best = { press: now.press, steps: now.steps + d };
    }
    statues.forEach((s, i) => {
      const near = beside(s).map((t) => [far(t), t]).filter(([d]) => d >= 0).sort((a, b) => a[0] - b[0])[0];
      if (!near) return;
      const [d, t] = near;
      open.push({
        here: { x: t.x, y: t.y, map: { mapGroup: t.mapGroup, mapNum: t.mapNum } }, on: !now.on,
        steps: now.steps + d + 1, press: [...now.press, s], key: `${i}/${!now.on}`,
      });
    });
  }
  return best;
}
