// policy.js — the part that presses the buttons.
//
// A policy is a plain object; this turns one into a thing that is handed the
// game's state each frame and answers with a button mask. It holds no timers,
// touches no DOM and reads no memory itself, which is what makes it testable:
// every branch below can be driven from a synthetic state in a few lines.
//
// The model never gets to run code here. It fills in parameters — which party
// member, what level to stop at, when to run away — and this is the whole
// vocabulary those parameters select from. A policy that could emit behaviour
// would be a policy that could do anything while nobody was watching.

import { BTN, cursorStep } from "./buttons.js";
import { sameTile } from "./game.js";
import { MOVES, moveName } from "./moves.js";
import { follower, usable, ROUTE_STUCK } from "./route.js";
// Circular, and deliberately: `journey.js` needs `bestMove` to fight its way
// to the Centre, and this needs `journey.js` to make the trip. Both uses are
// inside functions rather than at module scope, which is what makes it safe --
// by the time either is called, both modules have finished evaluating.
import { drive } from "./drive.js";
import { sameKey, slotOfMon } from "./recovery.js";
import { healTrip, goTo, leadWith, access } from "./journey.js";
import { STATS, MAX_TOTAL, placesFor, totalOf, yieldOf } from "./evs.js";
import { learnKeys, learnNote, sendOutKeys } from "./prompts.js";
import { catchKeys, ballsLeft } from "./catching.js";
import { SPECIES, TYPES, against } from "./wild.js";

/** Buttons have to be released to be pressed again: the game reads edges, so a
 *  held A advances one message and then nothing. Four frames down, eight up. */
const TAP_DOWN = 4;
const TAP_CYCLE = 12;

/** How long to walk one way before turning around. Six tiles at a run: long
 *  enough to cross a patch of grass, short enough not to leave it. */
const LEG = 48;

/** The four ways to walk, in the order they are tried when something is in
 *  the way. Turning is the whole repertoire: this does not know what an item
 *  ball is, only that it is not moving. */
const DIRS = [BTN.LEFT, BTN.DOWN, BTN.RIGHT, BTN.UP];

/** How far from where it started the walk may wander, in tiles.
 *
 *  Pacing four equal-length legs only returns to where it began if all four
 *  cover the same ground -- and they do not, because a blocked leg turns
 *  early. The drift is systematic, so it walks steadily out of the grass it
 *  was put in. Now that the tile is readable the answer is a leash rather
 *  than a pattern: wander freely inside this radius, and head back the moment
 *  it is exceeded. */
const LEASH = 4;

/** Past this many levels of mismatch, losing is the likely result. */
export const TOO_HARD = 4;

/**
 * How badly a place suits a level, in levels. Nought is a good match: the wild
 * ones around it or a little below. Above it they hit back harder than it
 * can, and that is counted by how often one turns up; far below it there is
 * no experience in it, which is slow rather than dangerous and counts less.
 */
export function mismatch(wild, level, mon = null) {
  let bad = 0;
  let share = 0;
  for (const [species, low, high, percent] of wild || []) {
    const typical = (low + high) / 2;
    bad += percent * (typical > level + 1 ? typical - level - 1 : Math.max(0, level - 8 - typical) / 20);
    // Nothing it knows can hurt this one. That is not a slower fight, it is no
    // fight at all.
    const best = mon && TYPES[species] ? bestMove(mon, { types: TYPES[species] }) : null;
    if (best && best.power < 20) bad += percent * 5;
    share += percent;
  }
  return share ? bad / share : 0;
}

/** Fights' worth of damage to keep in hand before setting off for a Centre.
 *
 *  Three rather than one, because the walk is not free: it has battles in it,
 *  and leaving at the point of actually needing a heal means arriving in worse
 *  shape than when the decision was made -- or not arriving. Three of the
 *  worst hits seen here is enough to survive the trip and a surprise on the
 *  way, and little enough that a Pokémon shrugging off everything on the route
 *  never goes at all. */
const FIGHTS_OF_MARGIN = 3;

/** Frames spent at the counter before giving up on being healed. The nurse
 *  takes a few seconds of text and animation; a minute means the route ended
 *  somewhere that is not a nurse. */
const HEAL_PATIENCE = 60 * 60;

/** A direction from a difference in tiles. Routes are recorded on every tile
 *  change, so consecutive waypoints are adjacent and this is arithmetic
 *  rather than pathfinding -- but it still works for a target several tiles
 *  off, which is what walking back to a route's start needs. */
/** The action menu is the same two-bit grid as the moves: FIGHT 0, BAG 1,
 *  POKéMON 2, RUN 3. */
const FIGHT = 0;
const RUN = 3;

const towards = (key) =>
  // A warp answers with the direction that worked when it was walked; a step
  // on the same map answers with the difference between two tiles.
  key.dir
    ? key.dir
    : key.dx > 0 ? BTN.RIGHT
    : key.dx < 0 ? BTN.LEFT
    : key.dy > 0 ? BTN.DOWN
    : key.dy < 0 ? BTN.UP
    : 0;

const everyoneWhole = (party) => party.every((mon) => mon.hp === mon.maxHp);

/** A recorded waypoint, shaped like a position read. */
const asPlace = (tile) => ({
  x: tile.x,
  y: tile.y,
  map: { mapGroup: tile.mapGroup, mapNum: tile.mapNum },
});

/** The move this will actually use.
 *
 *  It mashes A, and A picks the first move -- so the first move is the whole
 *  strategy until the move list can be navigated, which needs a battle-menu
 *  read this does not have yet. What it *can* do is know which move that is
 *  and refuse to pretend. A first move with no PP left is a battle the game
 *  will not let it start, and mashing A into "there's no PP left for this
 *  move" forever is the worst way to spend a night. */
const movesOf = (mon) => (mon && mon.record ? mon.record.moves : null);
const firstMove = (mon) => {
  const moves = movesOf(mon);
  return moves ? moves[0] : null;
};

/**
 * Choosing a move, and noticing when the game will not have it.
 *
 * A SLOWPOKE used DISABLE on WING ATTACK in the middle of Rock Tunnel. The
 * game said so and put the menu back, and the best move was still WING ATTACK,
 * and that went round until somebody turned it off. TAUNT, TORMENT and a
 * choice band do the same by other names, so what is watched is not the names
 * but the result: a move that was chosen and cost no PP did not happen, and
 * something else is tried until one does.
 *
 * No turn passes over a move that was turned down. One does over a turn spent
 * paralysed, asleep or flinching, which cost no PP either, and for a while
 * that sent a CHARIZARD to EMBER every time it was paralysed. `turn` is the
 * game's own count of them. When every move has been turned down the list is
 * forgotten and it starts again.
 */
export function movePicker() {
  const refused = new Set();
  let who = null;
  let paid = null;
  let chosen = null;
  let left = false;
  let at = null;
  return {
    /** The best move the game has not just turned down. `best` is whose
     *  opinion of best to go by. */
    pick(mon, foe = null, turn = null, best = bestMove) {
      const moves = movesOf(mon);
      if (!moves) return null;
      const pp = moves.map((m) => m.pp).join();
      if (mon.record.personality !== who || pp !== paid) {
        refused.clear();
        chosen = null;
        who = mon.record.personality;
        paid = pp;
      } else if (left && chosen !== null && turn === at) {
        refused.add(chosen);
        chosen = null;
      }
      if (turn !== at) refused.clear();
      at = turn;
      left = false;
      const open = { ...mon, record: { ...mon.record, moves: moves.map((m, i) => (refused.has(i) ? { ...m, pp: 0 } : m)) } };
      const found = best(open, foe);
      if (found) return found;
      refused.clear();
      return best(mon, foe);
    },
    /** A was pressed on this one. */
    took(index) { chosen = index; },
    /** Called whenever the move list is not up. */
    away() { if (chosen !== null) left = true; },
  };
}

/**
 * Whether this Pokémon has genuinely run out of moves to use.
 *
 * This exists because `bestMove` returns null for two unrelated reasons and
 * the caller cannot tell them apart: every move is out of PP, or the party
 * record did not decode on this frame. The second is not a fact about the
 * Pokémon at all -- the record is checksummed and read out of memory the
 * cartridge is writing to during a battle, so a torn read is ordinary and
 * transient.
 *
 * Conflating the two sent a Charizard at full HP and full PP to a Pokémon
 * Center every few battles: one frame in which the record failed its checksum
 * read as "nothing to fight with", which is a reason to leave. Measured at 49
 * such frames in six minutes, and four trips it explains exactly.
 *
 * A record that decoded has a valid checksum, so its PP figures are true.
 * Asking for the moves first is the whole guard.
 */
export const spent = (mon) => !!movesOf(mon) && !bestMove(mon);

/** Which of the four to use: the hardest-hitting one that still has PP.
 *
 *  Ties break towards the move with more PP left, so a long run leans on the
 *  one it can keep using. A party where every move is a status move picks the
 *  one with PP anyway -- there is nothing better to do, and stopping on that
 *  alone would be wrong when Sing can still be the thing that ends a fight. */
export function bestMove(mon, foe = null) {
  const moves = movesOf(mon);
  if (!moves) return null;
  // Against somebody in particular, power is only half of it: a THUNDERBOLT
  // does nothing to a DIGLETT, and will go on doing nothing until its PP is
  // gone. Its own type counts for half as much again.
  const own = mon.record.species ? TYPES[mon.record.species] : null;
  const worth = (id) => {
    const move = MOVES[id];
    if (!move || !foe || !foe.types) return move ? move.p : 0;
    return move.p * against(move.t, foe.types) * (own && own.includes(move.t) ? 1.5 : 1);
  };
  let best = null;
  moves.forEach((move, index) => {
    if (!move.id || move.pp === 0) return;
    const power = worth(move.id);
    if (!best || power > best.power || (power === best.power && move.pp > best.pp)) {
      best = { index, id: move.id, power, pp: move.pp };
    }
  });
  return best;
}

/** Frames of holding a direction on the same tile before calling it blocked.
 *
 *  The slowest honest case is a turn on the spot (eight frames) followed by a
 *  walking step (sixteen), so twenty-four frames is the most a real step can
 *  take; twenty-eight leaves margin. It has to be comfortably *below* LEG or
 *  it never fires -- both were forty at first, which made this dead code that
 *  read as a feature. */
const STUCK = 28;

/** Frames of a battle spent pressing A before concluding the menu is not where
 *  we think it is. A battle that will not advance is a stuck run, and a stuck
 *  run left alone all night is worse than one that stopped. */
const BATTLE_PATIENCE = 60 * 60;

/** Frames of walking with nothing happening before giving up on finding a
 *  fight. Standing in the wrong place is the most likely way this fails. */
const SEEK_PATIENCE = 90 * 60;

/** Frames the party may be unreadable before this gives up on it. Not zero:
 *  the party is read out of live memory while the game is writing to it, so a
 *  single frame that fails the shape test is a torn write, not a lost game.
 *  A second of them is something else. */
const BLIND_PATIENCE = 60;

const tapping = (frame) => (frame % TAP_CYCLE < TAP_DOWN);

/**
 * Build a runner for a policy.
 *
 * `step(state)` takes `{ party, inBattle, frame }` and returns
 * `{ keys, done, reason }`. It is a pure function of the state it is
 * given plus its own counters — no clock, no randomness — so a run is
 * reproducible and a test can drive it anywhere in seconds.
 */
/**
 * What a policy will actually do with a given party, in one line, before
 * anything runs. The move matters more than the thresholds: four of a typical
 * party's six have a status move in the first slot, and that is the move this
 * will use every turn.
 */
export function previewOf(policy, party) {
  const slot = (policy && policy.slot) || 0;
  const mon = party && party[slot];
  if (!mon) return null;
  const want = bestMove(mon);
  if (!want) {
    const first = firstMove(mon);
    return { name: mon.name, move: first && first.id ? moveName(first.id) : null, power: 0, pp: 0 };
  }
  return { name: mon.name, move: moveName(want.id), power: want.power, pp: want.pp };
}

/**
 * `final` on a stop means *do not pick this up again*.
 *
 * Most stops are the run losing its footing: boxed in, lost the route, a
 * battle that stopped answering. Starting over from where it stands is a
 * reasonable answer to all of those, and is what a person would do.
 *
 * A few are not. The goal being reached is not a failure to recover from.
 * A fainted lead with nowhere to heal, or no PP anywhere, means the next
 * attempt walks into the same wall with less to fight it with -- and the run
 * after that is how an unattended grind turns into a white-out. Those say
 * `final` and the caller is expected to honour it.
 */
export function runner(policy, route = null, world = null) {
  const { slot = 0, stopAtLevel = 100, fleeBelowHp = 0.34, stopBelowHp = 0.15 } = policy || {};
  // Where the Pokémon being trained actually is, which changes the moment the
  // party is reordered. The policy names a slot; after the swap that slot is
  // zero, and everything downstream has to follow it rather than the original.
  let targetSlot = slot;
  // Reordering does not need the map -- it is menus, not walking -- so this is
  // on offer whatever cartridge is running.
  let ordered = slot === 0;
  // The one it was asked to train, remembered as a whole record so it can be
  // found again after the party moves under it.
  let want = null;
  // Two ways to reach a Pokémon Center, and they are not equal.
  //
  // With the world data loaded, the trip is planned: the nearest Centre is
  // searched for over the map graph, the walk there is pathfound from the
  // game's own collision data, and the way back is to the exact tile the
  // grind was interrupted on. Nothing has to have been shown to it first.
  //
  // Without it -- an Emerald cartridge, or the asset failing to load -- the
  // fallback is the recorded route: a trip the player walked once, replayed
  // with the tile read as feedback. That is what this could do before, and it
  // still can, because a cartridge these maps do not describe is a cartridge
  // where a planned route would be confidently and invisibly wrong.
  const canPlan = !!world;
  const canHeal = canPlan || usable(route);
  const healBelowHp = canHeal ? (policy && policy.healBelowHp) || 0.4 : 0;

  let phase = "seek";
  let inPhase = 0;
  let ticks = 0;
  let battles = 0;
  let fleeing = 0;

  // The self-check. `inBattle` comes from an address found by its shape, and
  // the field's meaning from the game's own source -- but it has never been
  // watched turning on. So rather than trust it, watch for the thing it is
  // supposed to predict: HP falling is a fight. If that happens repeatedly
  // while the flag says otherwise, the flag is wrong and this stops instead of
  // pressing buttons into a game it is misreading. One battle seen resets
  // the count, so this cannot accumulate a stop out of the one-frame race
  // between a battle ending and the damage that ended it.
  let lastHp = null;
  /** Who `lastHp` belongs to. Comparing HP across two Pokémon is nonsense. */
  let lastMon = null;
  let damageUnseen = 0;
  let blind = 0;
  let unsure = 0;
  /** What was pressed last frame, for a frame that cannot be judged. */
  let held = 0;

  // Walking, now that the game will say where the player is standing. Holding
  // LEFT into an item ball and walking left are the same buttons and the same
  // screen; the only thing that tells them apart is the tile not changing.
  let dir = 0;
  let sinceTurn = 0;
  let stuckFor = 0;
  let lastTile = null;
  let everMoved = false;
  let home = null;

  // The trip to the Pokemon Center. `mode` is what the walking is *for*;
  // `phase` above stays the question of whether a battle is happening.
  let mode = "grind";
  // The journey currently being driven, when there is one, and what it is for.
  let trip = null;
  let tripKind = null;
  let heals = 0;
  // Somewhere better to do this than where Start was pressed. The model picks
  // it from the places the app offers; getting there is the first thing that
  // happens, before a single blade of grass is walked into.
  let spot = (canPlan && policy && policy.spot) || null;
  let travelled = !spot;
  // With no place named, one is picked from the map when the run first sees
  // where it is standing. `attempt` moves the choice along on a retry, since
  // the emulator is deterministic and the same plan fails the same way.
  const attempt = (policy && policy.attempt) || 0;
  let placed = !canPlan || (!!spot && attempt === 0);
  // The patch of grass this grind belongs in, worked out from the map once
  // the anchor is known. `patchAt` is the anchor it was computed for, so a
  // heal trip that comes back to a different tile recomputes rather than
  // keeping a patch from somewhere else.
  let patch = null;
  let patchAt = null;
  // The leg currently being walked inside the patch, and which tiles this
  // sweep has already aimed at. Cycling through four directions and turning
  // whenever the next step would leave the grass produces a walk that paces
  // one row of it forever -- measured on Route 6 as twenty-seven frames per
  // step against a walking step's sixteen, so nearly half the time was spent
  // turning on the spot inside a patch of fifty-one tiles it never saw most
  // of. Walking a planned leg to a chosen tile instead is smooth, covers the
  // patch, and takes more steps per minute, which is the only thing an
  // encounter rate depends on.
  let leg = null;
  let legAt = 0;
  let swept = new Set();
  let strays = 0;
  // Frames in a row with nobody left standing; see the party prompt below.
  let nobody = 0;
  // Times the one being trained has been knocked out since this run began.
  let knockouts = 0;
  let wasUp = true;
  // A species to catch rather than a level to reach. Everything else about the
  // run is the same -- the grass, the healing, the walking -- except that the
  // battles it wants are the ones with this in them.
  const seeking = (policy && policy.catch) || 0;
  // Effort to raise instead of a level: `{ stat, target }`. The battles worth
  // having are the ones against something that gives that stat.
  const effort = (policy && policy.evs) || null;
  let softened = 0;
  let lastFoeHp = null;
  let caught = false;
  // Frames in a row the bag has held nothing to throw. The game moves its save
  // block about in memory between maps, and for a frame of that the bag reads
  // empty with two dozen balls in it.
  let ballless = 0;
  const picker = movePicker();
  // Turns this battle has refused to be run from.
  let refusals = 0;
  let triedToRun = false;
  let wasAsking = false;
  // Set once the level is reached. The run is over then, but the game is
  // usually mid-battle, so it finishes the battle before letting go.
  let finished = null;
  let settled = 0;
  // Decisions made on the player's behalf that cannot be undone, in words.
  const notes = [];
  // Set when a battle is left because something is wrong with the Pokémon
  // that is out -- hurt, spent, or knocked out. Acted on once the battle is
  // over and there is somewhere to walk to.
  let needsHeal = false;
  // Why the next trip to a Centre was booked. Reported, because "it keeps
  // going back to the Pokemon Center" is a complaint nobody can act on: the
  // reasons are several, they look identical from outside, and the one that
  // mattered turned out twice to be something other than the obvious one.
  let healBecause = null;
  // The worst damage seen in a single battle, which is what "can I take
  // another fight" actually depends on. A fixed fraction of max HP cannot
  // know it: 80% is barely a scratch to something losing three HP a battle
  // and not nearly enough for something losing thirty.
  let worstHit = 0;
  let hpEnteringBattle = null;
  // Frames spent in a battle the target is healthy for and somebody else is
  // fighting. See the check on it below -- one frame means nothing.
  let wrongFighter = 0;
  // Frames since the player last stood somewhere new, and how many times a
  // box has been advanced to get them moving again. Distinct from `stuckFor`,
  // which the turning logic resets every twenty-eight frames and so can never
  // notice something that lasts longer.
  let sinceMoved = 0;
  let lockedFor = 0;
  // The battle as a string, and how long it has read exactly the same. A
  // battle that is not changing is stuck; one that is merely long is not.
  let lastBeat = null;
  let stillFor = 0;
  let nudges = 0;
  // Frames spent in a battle with a controller pointer this build does not
  // recognise. Without the menus the runner can only mash A, and A takes the
  // first move -- which looks exactly like the move picker choosing badly.
  // Counting it means it can say so instead.
  let menuBlind = 0;
  let strangeFn = 0;
  let walk = null;
  let healTicks = 0;
  let walkStuck = 0;

  /**
   * A leg to walk inside the patch: a path to the furthest tile this sweep
   * has not aimed at yet.
   *
   * Furthest rather than nearest on purpose. Nearest gives a one-tile hop,
   * and a hop means a turn, and a turn costs eight frames in which no step is
   * taken; furthest gives a long straight-ish walk across the grass. Once
   * every tile has been a target the sweep starts over, so the whole patch
   * gets covered rather than one row of it.
   */
  const planLeg = (from) => {
    if (!patch) return null;
    const key = (x, y) => `${x},${y}`;
    const came = new Map([[key(from.x, from.y), null]]);
    const order = [{ x: from.x, y: from.y }];
    // Bounded by the patch's own size. The patch is a finite set of tiles, so
    // this is belt and braces -- but a flood fill that trusts someone else's
    // `has` is a flood fill that hangs the tab if that someone is ever wrong,
    // and a grind loop is not a place to find that out.
    const limit = (patch.tiles ? patch.tiles.size : 0) + 1;
    for (let head = 0; head < order.length && order.length <= limit; head++) {
      const at = order[head];
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const nx = at.x + dx;
        const ny = at.y + dy;
        const k = key(nx, ny);
        if (came.has(k) || !patch.has(nx, ny)) continue;
        came.set(k, at);
        order.push({ x: nx, y: ny });
      }
    }
    // `order` is breadth-first, so the last reachable tile is the furthest.
    let target = null;
    for (let i = order.length - 1; i > 0 && !target; i--) {
      if (!swept.has(key(order[i].x, order[i].y))) target = order[i];
    }
    if (!target) {
      // Every tile has been a target; go round again.
      swept = new Set();
      target = order[order.length - 1];
    }
    if (!target || (target.x === from.x && target.y === from.y)) return null;
    swept.add(key(target.x, target.y));
    const tiles = [];
    for (let at = target; at && !(at.x === from.x && at.y === from.y); at = came.get(key(at.x, at.y))) {
      tiles.push(at);
    }
    return tiles.reverse();
  };

  return {
    get phase() {
      return phase;
    },
    get battles() {
      return battles;
    },
    /** What the walking is for right now: grinding, or somewhere in the trip
     *  to be healed. The panel says this out loud so a run that has wandered
     *  off to a Centre does not look like one that has wandered off. */
    get mode() {
      return mode;
    },
    /** Trips to a Centre completed. Worth showing: a long run that has healed
     *  four times is working, and one that has healed forty is not. */
    get heals() {
      return heals;
    },
    /** Why the last trip to a Pokémon Center was made. "It keeps going back"
     *  is a complaint nobody can act on without this. */
    get healBecause() {
      return healBecause;
    },
    /** Drops in HP with no battle to explain them. The run stops at three, so
     *  being able to watch it climb is the difference between finding the
     *  cause and guessing at it. */
    get unexplained() {
      return damageUnseen;
    },
    /** The hardest hit seen in a single battle here, which is what the
     *  decision to leave is actually measured against. */
    get worstHit() {
      return worstHit;
    },
    /**
     * The patch of grass this grind is confined to, or null if it is walking
     * on the leash instead.
     *
     * Worth saying out loud rather than only in a log. The two produce very
     * different behaviour -- one stays in the grass, the other wanders out of
     * it -- and from the outside they are the same character walking around.
     * A screenshot of the wrong one is indistinguishable from a stale tab, and
     * that cost a round trip of "I cannot reproduce this".
     */
    get confined() {
      return patch ? { tiles: patch.tiles.size, x: patch.seed.x, y: patch.seed.y } : null;
    },
    /** What the journey under way is for, when `mode` is "journey": "heal" on
     *  the round trip to a Centre, "travel" on the way to the grinding spot.
     *  The readout says which, because a player watching their character walk
     *  across a town deserves to know why. */
    get trip() {
      return tripKind;
    },
    /** True once a battle has spent long enough in menus this build cannot
     *  read that the moves are certainly not being chosen. A minute of it is
     *  well past any animation. */
    get menuBlind() {
      return menuBlind > 60 * 60;
    },
    /** The pointer that was not recognised, for saying which build this is. */
    get strangeFn() {
      return strangeFn;
    },
    /** Permanent choices made along the way, such as a move declined. */
    get notes() {
      return notes.slice();
    },
    get ticks() {
      return ticks;
    },

    step(state) {
      const out = decide(state);
      held = out.keys;
      return out;
    },
  };

  function decide(state) {
      const party = state && state.party;

      // Who this is about, found rather than indexed.
      //
      // `targetSlot` is a number and the party is a list that reorders: the
      // first thing a run does is put its target in front, and from that
      // moment the slot it was given belongs to somebody else. Reading the
      // level out of that slot is how a run asked to train a CLEFAIRY to 20
      // stopped six seconds in, having noticed that the PIKACHU which
      // inherited slot six was already 22, and called it done.
      //
      // So the slot is re-derived every frame from the Pokémon itself. `want`
      // is captured on the first frame whose record decodes, because an
      // identity taken from a torn read is an identity that matches nothing.
      if (!want && party && party[targetSlot] && party[targetSlot].record) {
        want = party[targetSlot];
      }
      if (want && party) targetSlot = slotOfMon(party, want, targetSlot);
      // Not provably the right animal this frame: its record is mid-write, and
      // the slot number is all that is left. That number is a guess, and every
      // decision below -- the level above all -- would be made about whoever
      // is standing there. A CLEFAIRY sent to 17 "arrived" the instant the
      // swap put a level 36 CHARIZARD in the slot it had just left, and the
      // run ended with the party menu still open.
      //
      // The buttons are held rather than released, because letting go for one
      // frame in the middle of a press makes it two presses.
      if (want && sameKey(want, want) && !sameKey(party && party[targetSlot], want) && party && party[targetSlot]) {
        if (++unsure < BLIND_PATIENCE) return { keys: held };
        return { keys: 0, done: true, reason: `Lost track of ${want.name} in the party.` };
      }
      unsure = 0;
      // Kept current, so what is being matched is how it looked a frame ago
      // rather than how it looked before it gained ten levels and evolved.
      if (want && party && sameKey(party[targetSlot], want)) want = party[targetSlot];

      if (!party || !party[targetSlot]) {
        // Hold still rather than act on a read that failed, and only give up
        // once it has failed for long enough to mean something.
        if (++blind < BLIND_PATIENCE) return { keys: held };
        return { keys: 0, done: true, reason: "Lost sight of the party." };
      }
      blind = 0;
      const mon = party[targetSlot];

      // The Pokémon being trained has to be the one that fights, because only
      // the one that fights earns experience.
      //
      // Someone else being out is usually a faint -- the game sends out the
      // next one by itself -- and that is an errand, not a misconfiguration:
      // it books a trip to a Centre and carries on. What is a
      // misconfiguration is the target standing there perfectly healthy while
      // something else does the fighting, because nothing here can reorder a
      // party. Left alone that books a trip after every battle, forever, and
      // the target never gains a level.
      //
      // Two seconds of it before saying so. One frame is a torn read, and
      // ending a run on one of those is the mistake this file has already
      // made once.
      const out = state.inBattle && state.battle && Number.isInteger(state.battle.active)
        ? state.battle.active : null;
      if (out !== null && out !== targetSlot && party[out] && mon.hp > 0 && !mon.fainted) {
        if (++wrongFighter > 120) {
          return {
            keys: 0,
            done: true,
            reason:
              `${mon.name} is in slot ${targetSlot + 1}, but ${party[out].name} is the one ` +
              `fighting — and only the one that fights earns experience. Put ` +
              `${mon.name} first in your party and start again.`,
          };
        }
      } else {
        wrongFighter = 0;
      }
      const share = mon.maxHp ? mon.hp / mon.maxHp : 0;
      if (mon.record) {
        if (wasUp && mon.hp === 0) knockouts++;
        wasUp = mon.hp > 0;
      }
      ticks++;
      ballless = seeking && state.bag && ballsLeft(state.bag) === 0 ? ballless + 1 : 0;

      // How hard the fights here actually hit, which is what "can I take
      // another one" depends on. Watched rather than assumed: HP on entering
      // a battle against HP on leaving it.
      if (state.inBattle) {
        if (hpEnteringBattle === null) hpEnteringBattle = mon.hp;
      } else if (hpEnteringBattle !== null) {
        worstHit = Math.max(worstHit, hpEnteringBattle - mon.hp);
        hpEnteringBattle = null;
      }

      // -- the flag against reality ---------------------------------------
      //
      // A faint is not a mystery. The HP bar drains as the battle ends, and
      // the battle flag has already gone false by then, so a Pokémon going
      // down reads as several frames of damage nobody can account for -- three
      // of them is the whole budget, and the run stopped on the one thing it
      // was best equipped to handle. Reported as a freeze on "CLEFAIRY
      // fainted...", which is exactly what it looks like from outside.
      //
      // So a drop is only unexplained while there is something left to lose.
      // All of this compares one frame's HP against the last one's, which is
      // only meaningful while they are the same Pokémon. Reordering the party
      // moves somebody else under the slot for a frame, and a Charizard's 102
      // becoming a Clefairy's 50 reads as fifty-two points of damage nobody
      // can account for. Three of those is the whole budget, and the run
      // ended on the very thing it had just done successfully.
      const who = `${mon.name}/${mon.level}/${mon.maxHp}/${mon.record ? mon.record.personality : 0}`;
      if (who !== lastMon) {
        lastMon = who;
        lastHp = null;
        damageUnseen = 0;
      }
      const fainting = mon.hp === 0 || mon.fainted;
      // Poison is not a mystery either, and it is the commonest thing that
      // looks like one: a point of HP every few steps, out of battle, for as
      // long as it takes to reach a Centre. Three of those and the run stopped
      // -- while it was walking to the Centre to cure them. Measured here at
      // 11, 10, 9 HP over eighty frames of a heal trip.
      //
      // So a single point is never evidence. The flag this guards against
      // being wrong would mean something is *attacking*, and an attack takes
      // more than one. And a trip already under way is a response in progress:
      // stopping it to announce the problem it is solving helps nobody.
      const drip = lastHp !== null && lastHp - mon.hp <= 1;
      const responding = mode === "journey" && tripKind === "heal";
      if (
        lastHp !== null && mon.hp < lastHp && !state.inBattle &&
        !fainting && !drip && !responding
      ) {
        damageUnseen++;
      }
      lastHp = mon.hp;
      if (damageUnseen >= 3) {
        return {
          keys: 0,
          done: true,
          reason:
            "Something is fighting back but the game does not report a battle. " +
            "Stopping rather than pressing buttons into a state I am misreading.",
        };
      }

      // -- the reasons to stop --------------------------------------------
      // The move it is about to use, checked before it is used rather than
      // after a minute of mashing A into a refusal.
      if (spent(mon)) {
        // A Centre restores PP as well as HP, which is the whole reason
        // running dry does not have to end a run.
        if (!canHeal) {
          return {
            keys: 0,
            done: true,
            final: true,
            reason: `${mon.name} has no PP left in any move. Nothing to fight with.`,
          };
        }
        needsHeal = true;
      }
      if (mon.fainted) {
        // With a route this is an errand, not an ending: the game sends out
        // the next Pokémon, this runs from the fight and walks to a Centre.
        if (!canHeal) return { keys: 0, done: true, final: true, reason: `${mon.name} fainted.` };
        needsHeal = true;
      }
      if (effort && mon.record) {
        const has = mon.record.evs[STATS[effort.stat].key];
        if (has >= effort.target) finished = `${mon.name} has ${has} ${STATS[effort.stat].label} effort.`;
        else if (totalOf(mon.record.evs) >= MAX_TOTAL) {
          finished = `${mon.name} has all ${MAX_TOTAL} effort points it can hold, ${has} of them in ${STATS[effort.stat].label}.`;
        }
      }
      if (!seeking && !effort && mon.level >= stopAtLevel) {
        finished = `${mon.name} reached level ${mon.level}.`;
      }
      if (finished && !state.inBattle) {
        // Levels arrive mid-battle, with a move offer and an evolution still to
        // come. Stopping there handed back a game in the middle of a question.
        // A second of open, unlocked overworld is what "done" looks like.
        const free = state.fieldLocked !== true && (state.screen === undefined || state.screen === "overworld");
        settled = free ? settled + 1 : 0;
        if (settled > 30 || state.screen === undefined) {
          return { keys: 0, done: true, final: true, ok: true, reason: finished };
        }
        // A for a message in the overworld, B for a menu, nothing for a screen
        // with no name.
        const press = state.screen === "overworld" ? (state.fieldLocked === true ? BTN.A : 0)
          : state.screen ? BTN.B : 0;
        return { keys: tapping(ticks) ? press : 0 };
      }
      // With a route this is an errand rather than an ending, so the floor
      // only applies when there is nowhere to go.
      if (share < stopBelowHp && !canHeal) {
        return {
          keys: 0,
          done: true,
          final: true,
          reason: `${mon.name} is down to ${mon.hp}/${mon.maxHp} and there is no way to heal from here.`,
        };
      }

      // -- phases -----------------------------------------------------------
      const was = phase;
      phase = state.inBattle ? "battle" : "seek";
      if (phase !== was) {
        inPhase = 0;
        if (phase === "battle") {
          battles++;
          // A battle actually observed is the flag working. Whatever the
          // self-check below had counted was the one-frame race at the end of
          // the last one, not evidence against the flag.
          damageUnseen = 0;
          lastBeat = null;
          stillFor = 0;
          softened = 0;
          lastFoeHp = null;
          refusals = 0;
          triedToRun = false;
          wasAsking = false;
        }
        if (phase === "seek") {
          fleeing = 0;
          // A battle moves nothing, but it does end with the player facing a
          // different way. Start the leg over rather than counting frames
          // spent fighting as frames spent walking.
          sinceTurn = 0;
          stuckFor = 0;
          lastTile = null;
        }
      }
      const elapsed = inPhase++;

      if (phase === "battle") {
        const battle = state.battle;

        // A move offer comes before everything: it is the one place in a
        // battle where the wrong button costs something permanent.
        if (state.learn) {
          const note = learnNote(state.learn, party);
          if (state.learn.prompt === "forget" && note && !notes.includes(note)) notes.push(note);
        }
        const answer = learnKeys(state, tapping(elapsed));
        if (answer !== null) return { keys: answer };

        const fight = state.fight;
        const wanted = seeking && !(battle && battle.trainer) && fight && fight.foe && fight.foe.species === seeking;
        if (wanted && fight.caught) caught = true;
        if (caught) {
          // B from here to the end. The Pokédex page and the text take either
          // button, and the question at the end -- give it a nickname? -- opens
          // a keyboard on A.
          finished = `Caught a ${SPECIES[seeking]}.`;
          return { keys: tapping(elapsed) ? BTN.B : 0 };
        }
        // A screen nobody here opened. Out of it, before anything else is
        // pressed at it.
        if ((state.screen === "bag" && !wanted) || state.screen === "summary") {
          return { keys: tapping(elapsed) ? BTN.B : 0 };
        }

        // Whether the battle is *responding*, rather than how long it has
        // lasted.
        //
        // This used to be a minute in `inBattle` and then stop. That is not
        // the same question, and the Nugget Bridge is where the difference
        // shows: five trainers challenge you back to back with no walk in
        // between, so the flag never falls, so a run that was fighting and
        // winning was stopped for taking too long to do it. Thirty battles in
        // and levelling nicely, reported as "a battle stopped responding".
        //
        // What a real stall looks like is nothing changing at all: the same
        // controller pointer, the same menu, the same cursor, the same HP,
        // frame after frame. That is what is measured now. A battle can take
        // all afternoon as long as something in it keeps moving.
        const beat = battle
          ? `${battle.fn}/${battle.menu}/${battle.cursor}/${battle.action}/${battle.active}/${mon ? mon.hp : "?"}`
          : `blind/${party.map((p) => p.hp).join(",")}`;
        if (beat !== lastBeat) { lastBeat = beat; stillFor = 0; }
        else if (++stillFor > BATTLE_PATIENCE) {
          return {
            keys: 0,
            done: true,
            reason:
              "A battle stopped responding -- a full minute with nothing on " +
              "screen changing at all. Stopping before this goes anywhere strange.",
          };
        }

        // Who is actually out. Without this a faint leaves the runner judging
        // the HP of a Pokémon that stopped fighting a minute ago -- it reads
        // zero, and every decision after that is about the wrong animal.
        // Defensive about a partial read: a menu state without a cursor must
        // not become a direction press into a menu.
        const activeSlot = battle && Number.isInteger(battle.active) ? battle.active : targetSlot;
        const actionAt = battle && Number.isInteger(battle.action) ? battle.action : FIGHT;
        const fighter = party[activeSlot] || mon;
        const fighterShare = fighter.maxHp ? fighter.hp / fighter.maxHp : 0;

        // "Choose a POKéMON" -- which the game opens by itself the moment the
        // one that was out faints. Two A presses send out the next: the first
        // takes the highlighted party member, the second takes SHIFT, which is
        // already under the cursor. Learned by opening it and looking at it.
        if (battle && battle.menu === "party") {
          if (canHeal) needsHeal = true;
          // Who comes in is chosen, never confirmed blindly: see `sendOutKeys`.
          const send = sendOutKeys(state, tapping(elapsed));
          if (send !== null) { nobody = 0; return { keys: send }; }
          // Nobody left. Believed only once it has held for a second, because
          // "everyone has fainted" ends the run for good and a single frame of
          // it has been wrong before.
          if (++nobody < 60) return { keys: 0 };
          return {
            keys: 0,
            done: true,
            final: true,
            lost: true,
            reason: "Every Pokémon has fainted, so there is nobody left to send out.",
          };
        }

        // Why to be somewhere else, as a reason rather than a boolean. Being
        // hurt is not among them: that is a reason to go to a Centre, not to
        // stop, and a Centre restores PP as well as HP so running dry has the
        // same remedy as running low.
        //
        // A trainer cannot be fled, and the game says so directly --
        // `gBattleTypeFlags`, read through `battle.trainer`. Without it the
        // only evidence was the cursor snapping back off RUN, which nothing
        // was watching, so an interrupted walk pressed RUN at the Nugget
        // Bridge until the patience ran out and then reported that the battle
        // had stopped responding. The battle was responding perfectly.
        //
        // Undefined rather than false on a cartridge this cannot read, and the
        // fallback is the old behaviour: try to run. Guessing "trainer" for
        // every wild encounter would turn every interrupted walk into a fight.
        //
        // Some wild ones cannot be fled either -- a DIGLETT's ability holds
        // you there -- and that is not in any flag. Being asked again after
        // choosing RUN is the evidence, and three times is enough of it.
        const asking = !!battle && battle.menu === "action";
        if (asking && !wasAsking && triedToRun) { refusals++; triedToRun = false; }
        wasAsking = asking;
        const canFlee = !(battle && battle.trainer === true) && refusals < 3;

        if (wanted && activeSlot === targetSlot && fighterShare >= stopBelowHp && !spent(fighter)) {
          if (lastFoeHp !== null && fight.foe.hp < lastFoeHp) softened++;
          lastFoeHp = fight.foe.hp;
          const keys = catchKeys(state, movesOf(fighter), { on: tapping(elapsed), softened });
          if (keys !== null) return { keys };
          if (ballless <= 60) return { keys: 0 };
          return { keys: 0, done: true, final: true, reason: `Out of Poké Balls, with a ${SPECIES[seeking]} right there.` };
        }
        // Not the one. Leaving costs a turn and fighting costs several, and
        // nothing about it is a reason to go and be healed.
        const useless = effort && !(battle && battle.trainer) && fight && fight.foe && yieldOf(fight.foe.species, effort.stat) === 0;
        const passing = ((seeking && !wanted) || useless) && canFlee && mode === "grind";

        const why =
          !canFlee ? null
          : mode !== "grind" ? "the walk was interrupted"
            // `spent`, not `!bestMove`: an unreadable record is not an empty
            // one, and treating it as one is a trip to a Centre for nothing.
            : spent(fighter) ? "out of PP"
              : fighterShare < fleeBelowHp ? "too hurt to keep fighting"
                : activeSlot !== targetSlot && canHeal
                  ? `${party[targetSlot] ? party[targetSlot].name : "it"} is not the one fighting`
                  : null;

        if (why || passing) {
          if (why && canHeal) { needsHeal = true; healBecause = healBecause || why; }
          // RUN is the fourth option, and the cursor reaches it the way the
          // move cursor does -- one axis per press, checked rather than
          // counted, and with the direction chosen from where the cursor is
          // because the menu does not wrap. This replaces a blind
          // B/DOWN/RIGHT/A sequence that only worked from a cursor position
          // nobody was reading.
          if (battle && battle.menu === "action") {
            const step = cursorStep(actionAt, RUN);
            if (step) {
              return { keys: tapping(elapsed) ? step : 0 };
            }
            triedToRun = true;
            return { keys: tapping(elapsed) ? BTN.A : 0 };
          }
          // Backing out of the move list to where RUN lives.
          if (battle && battle.menu === "move") {
            return { keys: tapping(elapsed) ? BTN.B : 0 };
          }
          // Text or an animation: A advances it.
          return { keys: tapping(elapsed) ? BTN.A : 0 };
        }

        // Choosing a move, now that the game will say which menu is up.
        if (battle && battle.menu === "move") {
          const want = picker.pick(fighter, fight && fight.foe, battle.turn);
          if (want) {
            const step = cursorStep(battle.cursor, want.index);
            if (step) {
              return { keys: tapping(elapsed) ? step : 0 };
            }
            if (tapping(elapsed)) picker.took(want.index);
          }
        } else picker.away();
        // Put the action cursor back on FIGHT before confirming it. It starts
        // there and nothing here moves it -- except a battle this ran from,
        // which leaves it on RUN.
        if (battle && battle.menu === "action" && actionAt !== FIGHT) {
          return { keys: tapping(elapsed) ? cursorStep(actionAt, FIGHT) : 0 };
        }
        // The action menu on FIGHT, battle text, an animation: A for all.
        return { keys: tapping(elapsed) ? BTN.A : 0 };
      }

      // Blocked, or just walking? The tile answers it. Without a position
      // read this falls back to turning on the clock alone, which is what it
      // did before and is still better than nothing.
      const here = state.position;
      if (here) {
        if (lastTile && sameTile(here, lastTile)) { stuckFor++; sinceMoved++; }
        else {
          if (lastTile) everMoved = true;
          stuckFor = 0;
          sinceMoved = 0;
          nudges = 0;
        }
        lastTile = here;
        // Where this is anchored. With a route, that is the route's first
        // tile rather than wherever Start happened to be pressed: the leash
        // then guarantees the walk to the Centre never begins more than a few
        // tiles off the recorded path, which is the only path known to be
        // walkable. Without one it is simply where it was set going.
        if (!home) home = usable(route) ? asPlace(route.tiles[0]) : here;
      }

      // Off the map it started on, while grinding rather than travelling.
      // Wandering into a town is not something a grind should be able to do,
      // and it means the leash has failed -- so this stops either way. What
      // differs is what can be said about it.
      if (
        mode === "grind" &&
        here && home &&
        (here.map.mapGroup !== home.map.mapGroup || here.map.mapNum !== home.map.mapNum)
      ) {
        // With a map, walking back is just a walk -- the same one the trip to
        // a Pokémon Center makes, in the other direction. Stopping here used
        // to be the answer and it was indefensible once the map was loaded:
        // the reason it printed said, in as many words, that it could find its
        // way back and was not going to.
        //
        // A ledge is the usual culprit. They are one-way and are not modelled,
        // so the grass patch does not know that one of its tiles drops onto
        // the route below.
        if (canPlan) {
          if (++strays > 6) {
            return {
              keys: 0,
              done: true,
              reason:
                "Kept ending up off the map it was grinding on, six times over. " +
                "Something here puts the player somewhere else -- most likely a " +
                "ledge inside the patch -- and walking back into it would be a loop.",
            };
          }
          mode = "journey";
          tripKind = "travel";
          leg = null;
          trip = drive(() =>
            goTo(world, { ...home.map, x: home.x, y: home.y }, { hops: 8 })
          );
          return { keys: 0 };
        }
        return {
          keys: 0,
          done: true,
          reason: "Walked off the map it started on, and it has no way back yet.",
        };
      }

      if (elapsed > SEEK_PATIENCE) {
        return {
          keys: 0,
          done: true,
          reason: here && !everMoved
            ? "Tried all four directions and never moved a single tile. " +
              "Something is in the way, or this is not somewhere it can walk."
            : "Walked for a minute and a half without a single encounter. " +
              "This wants to be standing in tall grass.",
        };
      }

      // -- the planned trip to the Centre ---------------------------------
      //
      // A journey generator, driven one frame at a time. Everything hard about
      // it -- pathfinding, doors, map edges, the nurse who keeps talking after
      // the party is whole -- lives in `journey.js`, written as straight-line
      // code. All this has to do is feed it frames and notice when it is done.
      if (mode === "journey") {
        const out = trip.step(state);
        if (!out.done) return { keys: out.keys };
        const was = tripKind;
        if (was === "order" && out.result && out.result.ok) {
          // The party moved under us. Everything downstream keys off the slot,
          // so it has to follow the Pokémon rather than the number it used to
          // be at.
          targetSlot = 0;
          ordered = true;
          mode = "grind";
          trip = null;
          tripKind = null;
          leg = null;
          return { keys: 0 };
        }
        if (out.result && out.result.ok) {
          // Arrived. Re-anchor: the leash is measured from here, and "here"
          // is the tile it is actually standing on now.
          mode = "grind";
          needsHeal = false;
          trip = null;
          tripKind = null;
          home = here || home;
          if (was === "heal") { heals++; healBecause = null; }
          else travelled = true;
          return { keys: 0 };
        }
        return {
          keys: 0,
          done: true,
          reason:
            was === "heal"
              ? `The trip to the Pokémon Center did not work out: ${
                  (out.result && out.result.reason) || "unknown"
                }.`
              : was === "order"
                ? `${(out.result && out.result.reason) || "Could not reorder the party"}. ` +
                  `Only the Pokémon that fights earns experience, so put it first yourself ` +
                  `and start again.`
                : `Could not get to where this was meant to happen: ${
                    (out.result && out.result.reason) || "unknown"
                  }.`,
        };
      }

      // A box on screen, which the walking cannot see.
      //
      // "CLEFAIRY fainted..." is printed in the overworld with a "▼" waiting
      // on A, and the walk never presses A on purpose -- an A press in the
      // overworld talks to whoever is standing nearby. So the game sits there
      // and every direction is swallowed, which looks exactly like a freeze
      // and was reported as one.
      //
      // The nurse taught the rule and this is the same one: try to walk
      // first, and only when walking is refused for longer than any real step
      // could take is a press the right answer. That ordering is what keeps A
      // away from a game that is merely slow.
      // `everMoved` is the guard that keeps the two apart: a player who has
      // never taken a step is walled in or standing somewhere they cannot
      // walk, and that has its own answer further down. This is for a walk
      // that was working and stopped.
      // There is a better answer than the clock, and it is the game's own
      // `sLockFieldControls`: the byte the overworld sets whenever a script, a
      // cutscene or a message box has the controls, and clears when the
      // player can walk again. `state.fieldLocked` is that byte. It is null on
      // a cartridge whose layout is not known, and null is not false -- the
      // clock is still the fallback there, because guessing "no box" and
      // walking into one is the freeze this whole block exists to end.
      //
      // Knowing it changes the answer in both directions:
      //   locked   -- a box really is up, so stop waiting out two seconds of
      //               swallowed directions and press A after half of one.
      //   unlocked -- the player *can* walk and simply is not moving, which
      //               means a wall, not a box. Pressing A at a wall talks to
      //               whoever is standing behind it. Don't.
      const locked = state.fieldLocked === true ? true : state.fieldLocked === false ? false : null;
      if (locked === true) lockedFor++;
      else lockedFor = 0;
      const boxIsUp = locked === true ? lockedFor > 30 : locked === false ? false : sinceMoved > 120;

      if (here && everMoved && boxIsUp && !state.inBattle && mode === "grind") {
        if (++nudges > 20) {
          return {
            keys: 0,
            done: true,
            reason:
              "Something is on screen that will not clear -- twenty presses and " +
              "the player still has not moved a tile. Stopping rather than " +
              "pressing buttons at it all night.",
          };
        }
        sinceMoved = 0;
        lockedFor = 0;
        return { keys: tapping(ticks) ? BTN.A : 0 };
      }

      if (ballless > 60) {
        return { keys: 0, done: true, final: true, reason: "No Poké Balls left to throw." };
      }

      // The party order comes first, before walking anywhere or fighting
      // anything. Only the Pokémon that fights earns experience, so a run that
      // starts grinding with the wrong one in front is a run that cannot
      // succeed no matter how well everything after this works.
      if (!ordered && here && !state.inBattle) {
        mode = "journey";
        tripKind = "order";
        trip = drive(() => leadWith(want));
        return { keys: 0 };
      }

      // Nowhere was named, or the last attempt at the named place failed.
      // Standing in a building waiting for grass to appear is how a run with
      // no place in its plan spent six minutes and four attempts.
      if (!placed && here && world.placesNear) {
        placed = true;
        const lives = (p) => !seeking || p.wild.some(([species]) => species === seeking);
        // The nearest is the best of those that suit. Training is a matter of
        // winning, so somewhere full of things ten levels up is passed over
        // however close it is; catching goes where the species is.
        const suits = (p) => (seeking ? 0 : mismatch(p.wild, mon.level, mon));
        const near = world.placesNear(here, { code: state.code, ...access(world, state) })
          .filter(lives)
          .map((p) => ({ ...p, cost: suits(p) * 100 + p.steps }))
          .sort((a, b) => a.cost - b.cost);
        if (effort) {
          // Ranked by effort instead, though still not somewhere it would lose.
          const good = placesFor(near, effort.stat, suits).filter((p) => p.hard < TOO_HARD);
          near.splice(0, near.length, ...good);
        }
        const at = near.findIndex((p) => p.mapGroup === here.map.mapGroup && p.mapNum === here.map.mapNum);
        if (seeking && !near.length) {
          return { keys: 0, done: true, final: true, reason: `No ${SPECIES[seeking]} lives anywhere you can walk to from here.` };
        }
        if (effort && !near.length) {
          return { keys: 0, done: true, final: true, reason: `Nothing you can walk to from here gives ${STATS[effort.stat].label} effort at a level ${mon.name} can manage.` };
        }
        // Standing in the right grass already is the best answer there is.
        const patchHere = at === 0 && world.grassPatch(here.map.mapGroup, here.map.mapNum, here);
        const pick = near.length ? near[attempt % near.length] : null;
        if (pick && (attempt > 0 || !patchHere)) {
          spot = pick.spot;
          travelled = false;
        }
      }

      // Not there yet. Walk to the spot before doing anything else -- there
      // is no point grinding in the wrong place efficiently.
      if (!travelled && here) {
        mode = "journey";
        tripKind = "travel";
        trip = drive(() => goTo(world, spot));
        return { keys: 0 };
      }

      // -- the recorded trip to the Centre --------------------------------
      //
      // A recorded route, walked with the tile read as feedback rather than
      // replayed blind: a wild encounter on the way is fought and the walk
      // resumes, because the next press is derived from where the player
      // actually is and not from a script.
      // Standing at the counter is not being stuck, so the walking modes are
      // the only ones this applies to.
      if (mode === "toNurse" || mode === "back") {
        if (!here) return { keys: 0 };
        walkStuck = stuckFor;
        if (walkStuck > ROUTE_STUCK) {
          return {
            keys: 0,
            done: true,
            reason: `Stuck on the way to the Pokémon Center, at tile (${here.x}, ${here.y}). Something is in the way that was not there when the route was walked.`,
          };
        }
      }

      if (mode === "toNurse") {
        const out = walk.step(here);
        if (out.lost) {
          return {
            keys: 0,
            done: true,
            reason: "Lost the route to the Pokémon Center — this is not a map it was walked through.",
          };
        }
        // Strictly past, not merely at: the follower advances the index off
        // every tile it has stood on, so `> healAt` is "we were there" while
        // `>= healAt` is "it is the next one along" -- which would stand at
        // the counter from one tile short of it.
        if (out.index > route.healAt) {
          mode = "atNurse";
          healTicks = 0;
        } else {
          return { keys: towards(out.key) | BTN.B };
        }
      }

      if (mode === "atNurse") {
        if (everyoneWhole(party)) {
          // Healed, and watched being healed -- the same edge the recording
          // used to find this tile in the first place.
          mode = "back";
          walk = follower(route, route.healAt);
          healTicks = 0;
        } else if (++healTicks > HEAL_PATIENCE) {
          return {
            keys: 0,
            done: true,
            reason: "Stood at the counter for a minute without being healed. The route ends somewhere that is not a nurse.",
          };
        } else {
          return { keys: tapping(elapsed) ? BTN.A : 0 };
        }
      }

      if (mode === "back") {
        const out = walk.step(here);
        if (out.lost) {
          return { keys: 0, done: true, reason: "Lost the route back from the Pokémon Center." };
        }
        if (out.arrived) {
          mode = "grind";
          needsHeal = false;
          // Did the errand work? Walking to a counter and back without being
          // fixed would otherwise loop all night, so the same reads that sent
          // it are checked on the way back.
          const back = party[targetSlot];
          if (back && (back.fainted || spent(back))) {
            return {
              keys: 0,
              done: true,
              reason:
                `Came back from the Pokémon Center and ${back.name} is still ` +
                `${back.fainted ? "fainted" : "out of PP"}. Whatever the route ends at, it is not healing anything.`,
            };
          }
          // Back to the anchor, not to wherever the recording happened to
          // stop -- so the next trip starts from the same place this one did.
          home = asPlace(route.tiles[0]);
        } else {
          return { keys: towards(out.key) | BTN.B };
        }
      }

      // Knocked out here twice. Healing and going back is the plan that lost
      // both times, so this gives the place up and lets whoever is running it
      // pick another. Not for a catch: that has to be where the species is.
      if (canPlan && !seeking && knockouts >= 2) {
        return { keys: 0, done: true, reason: `${mon.name} keeps being knocked out here, so this is not the place for it.` };
      }

      // Hurt enough to be worth the trip, and there is a way to make it.
      // Hurt, spent, or knocked out. `needsHeal` on its own is enough: a
      // party at full HP with no PP left has nothing wrong that HP can show,
      // and a Centre fixes it all the same.
      // Enough left to fight, or not.
      //
      // A fraction of max HP cannot answer that on its own: 80% is barely a
      // scratch to something losing three HP a battle, and nowhere near enough
      // for something losing thirty. So the test is whether what is left
      // covers a few more of the fights this place has actually been giving,
      // plus the walk, which has fights in it too. `healBelowHp` stays as the
      // floor underneath it, for the case where nothing has hit hard enough
      // yet to have been measured.
      //
      // Two guards, and both exist because without them this rule sends a
      // Pokémon to a Pokémon Center at full health, forever.
      //
      // The first: a margin that full health cannot cover is not a margin, it
      // is a verdict about the place. A CLEFAIRY with 36 max HP being hit for
      // 12 needs 36 to clear three fights' worth, so `cannotTakeMore` is true
      // at 36 out of 36 -- it walks to the Centre, is healed to full, walks
      // back, and decides on arrival that it needs healing again. Measured:
      // two round trips in ninety seconds and not one battle fought. Where
      // the margin is unreachable the plain fraction is used instead, which
      // is the rule this had before any of it and is merely conservative
      // rather than impossible.
      //
      // The second: healing is only ever a reason to move when there is
      // something to heal. Full is full.
      const marginPossible = mon.maxHp > worstHit * FIGHTS_OF_MARGIN;
      const cannotTakeMore =
        worstHit > 0 && marginPossible && mon.hp < mon.maxHp && mon.hp <= worstHit * FIGHTS_OF_MARGIN;
      if (cannotTakeMore && !healBecause) healBecause = "not enough left for another fight";
      if (share < healBelowHp && !everyoneWhole(party) && !healBecause) healBecause = "hurt";
      // A trip to be healed has to be able to change something. Setting off at
      // full health is the loop above, and it is worth the extra clause here
      // as well as the one that computes `cannotTakeMore`: `needsHeal` is set
      // in several places and only some of them are about HP.
      const worthGoing = mon.hp < mon.maxHp || spent(mon) || mon.fainted || !everyoneWhole(party);
      if (canHeal && here && worthGoing &&
          (needsHeal || cannotTakeMore || (share < healBelowHp && !everyoneWhole(party)))) {
        needsHeal = false;
        walkStuck = 0;
        if (canPlan) {
          mode = "journey";
          tripKind = "heal";
          trip = drive(() => healTrip(world, { from: here }));
          return { keys: 0 };
        }
        mode = "toNurse";
        walk = follower(route, 0);
        return { keys: 0 };
      }

      // Stay in the grass, which is not the same thing as staying near where
      // it started.
      //
      // The leash below is a square box around one anchor tile, and grass is
      // not square: four tiles in every direction from the middle of Route 6
      // is only about a third tall grass, and the rest is path, ledge and
      // trees. A walk that respected the leash perfectly still drifted
      // steadily out of the grass, because two thirds of what the leash
      // permitted was never grass at all. With the map loaded the patch
      // itself is knowable, so it is used instead of a radius.
      if (here && canPlan && home) {
        const anchor = `${home.map.mapGroup}/${home.map.mapNum}:${home.x},${home.y}`;
        if (patchAt !== anchor) {
          patchAt = anchor;
          patch = world.grassPatch(home.map.mapGroup, home.map.mapNum, home);
        }
        if (patch && !patch.has(here.x, here.y)) {
          // Already out of it. Walking back is a path, not a direction --
          // pressing one way hopefully is how it ended up here.
          mode = "journey";
          tripKind = "travel";
          trip = drive(() =>
            goTo(world, { ...home.map, x: patch.seed.x, y: patch.seed.y }, { hops: 4 })
          );
          return { keys: 0 };
        }
      }

      // Without a map, the leash is still the best available answer: head
      // back the moment the anchor is more than a few tiles away.
      if (here && home && !patch) {
        const dx = here.x - home.x;
        const dy = here.y - home.y;
        if (Math.abs(dx) > LEASH || Math.abs(dy) > LEASH) {
          const back =
            Math.abs(dx) >= Math.abs(dy)
              ? dx > 0 ? BTN.LEFT : BTN.RIGHT
              : dy > 0 ? BTN.UP : BTN.DOWN;
          // Still turn if that direction is blocked, or it would lean into a
          // wall forever trying to get home.
          if (stuckFor < STUCK) {
            sinceTurn = 0;
            return { keys: back | BTN.B };
          }
        }
      }

      // Walk a leg of the patch. Every tile of the path is inside the grass by
      // construction, so there is no "would this step leave" test to fail and
      // no turning on the spot when it does -- the walk simply goes somewhere.
      if (patch && here) {
        // Something in the way. Drop the plan and make another; the tile that
        // stopped it stays marked as visited, so the next leg aims elsewhere.
        if (stuckFor >= STUCK) {
          leg = null;
          stuckFor = 0;
        }
        while (leg && legAt < leg.length && leg[legAt].x === here.x && leg[legAt].y === here.y) {
          legAt++;
        }
        if (!leg || legAt >= leg.length) {
          leg = planLeg(here);
          legAt = 0;
        }
        if (leg && legAt < leg.length) {
          const next = leg[legAt];
          // A battle can end with the player a tile off the plan. Re-planning
          // is cheaper than reasoning about where they went.
          if (Math.abs(next.x - here.x) + Math.abs(next.y - here.y) !== 1) {
            leg = null;
            return { keys: 0 };
          }
          const going =
            next.x > here.x ? BTN.RIGHT
              : next.x < here.x ? BTN.LEFT
                : next.y > here.y ? BTN.DOWN
                  : BTN.UP;
          // B is held the whole time: B is running, encounters are counted per
          // step, so this is close to twice the fights per minute for nothing --
          // and on a save without the Running Shoes it simply does nothing.
          return { keys: going | BTN.B };
        }
      }

      // Without a map there is no patch to walk, so this is the old answer:
      // pick a direction and hold it, turning at the end of a leg or the
      // moment the tile stops changing.
      if (sinceTurn >= LEG || stuckFor >= STUCK) {
        dir = (dir + 1) % DIRS.length;
        sinceTurn = 0;
        stuckFor = 0;
      }
      sinceTurn++;
      // What is deliberately absent is A: an A press in the overworld talks to
      // whoever is standing nearby, and this is meant to be left alone.
      return { keys: DIRS[dir] | BTN.B };
  }
}
