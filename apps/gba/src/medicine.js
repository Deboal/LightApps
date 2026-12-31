// medicine.js — a potion or a cure in the middle of a battle that matters.
//
// Koga was lost with his last Pokémon on 18 HP and a HYPER POTION in the bag.
// Only for somebody it set out to beat: a trainer met on the road is not worth
// the potion, since there is a nurse at the end of the road.

import { BTN, cursorStep } from "./buttons.js";
import { beat } from "./drive.js";
import { TYPES, against } from "./wild.js";
import { slotOfMon } from "./recovery.js";

/** What each gives back, by item id. */
const GIVES = new Map([[13, 20], [22, 50], [26, 50], [27, 60], [28, 80], [29, 100], [21, 200], [20, 999], [19, 999]]);
const BAG = 1;

/** What cures what, by the game's status bits. FULL HEAL does for any. */
const FULL_HEAL = 23;
const CURES = [
  { bits: 0x80, item: 14, bad: true }, // TOXIC: worse every turn
  { bits: 0x07, item: 17, bad: true }, // asleep
  { bits: 0x20, item: 16, bad: true }, // frozen
  { bits: 0x40, item: 18, bad: true }, // paralysed: a turn in four, and last to move
  { bits: 0x08, item: 14 },
  { bits: 0x10, item: 15 },
];

/**
 * Which potion to give, or 0.
 *
 * `hit` is the most this foe has done in a turn. One that gives back less than
 * that only makes the battle longer, and one for somebody who would lose
 * anyway is thrown away. The least that brings them most of the way back.
 */
export function potionFor(bag, mon, hit) {
  if (!bag || !mon || mon.fainted) return 0;
  const have = bag.items.filter((i) => i.count > 0 && GIVES.has(i.id)).sort((a, b) => GIVES.get(a.id) - GIVES.get(b.id));
  const after = (i) => Math.min(mon.maxHp, mon.hp + GIVES.get(i.id));
  const enough = have.filter((i) => after(i) - mon.hp > hit * 1.2 && after(i) > hit * 1.5);
  if (!enough.length) return 0;
  return (enough.find((i) => after(i) >= mon.maxHp * 0.7) || enough[enough.length - 1]).id;
}

/**
 * What to give for a status, or 0.
 *
 * Koga again: two ANTIDOTES in the bag and a CHARIZARD losing 9, then 18, then
 * 27 a turn. What gets worse, or stops a turn being taken at all, is always
 * worth one. The rest are only while there is plenty of fight left in them,
 * and not in front of somebody with the better of the types: a CHARIZARD who
 * stopped to cure a little poison in front of a RHYHORN had no next turn.
 */
export function cureFor(bag, mon, status, threatened = false) {
  if (!bag || !mon || mon.fainted) return 0;
  const has = (id) => bag.items.some((i) => i.id === id && i.count > 0);
  const what = CURES.find((c) => status & c.bits);
  if (!what || (!what.bad && (threatened || mon.hp < mon.maxHp * 0.5))) return 0;
  return has(what.item) ? what.item : has(FULL_HEAL) ? FULL_HEAL : 0;
}

/** How many potions worth having in a hard battle are in the bag. */
export const stocked = (bag) => (bag ? bag.items.filter((i) => GIVES.has(i.id) && GIVES.get(i.id) >= 50).reduce((n, i) => n + i.count, 0) : 0);
/** REVIVE and MAX REVIVE, the ordinary one first. */
const REVIVES = [24, 25];

/**
 * Whoever is worth bringing round, or null: one of the two strongest, down,
 * with something in the bag to do it.
 */
export function fallen(party, bag) {
  const id = bag && REVIVES.find((r) => bag.items.some((i) => i.id === r && i.count > 0));
  if (!id) return null;
  const best = [...party].sort((a, b) => b.level - a.level).slice(0, 2);
  const mon = best.find((m) => m.hp === 0);
  return mon ? { id, mon } : null;
}

/**
 * One of the two strongest on the bench and badly hurt, with something in the
 * bag for it: `{ id, mon }`, or null. `out` is who is out, and it has to be
 * somebody else, whose turn is well spent on this and on nothing better.
 */
export function resting(party, bag, out) {
  const best = [...party].sort((a, b) => b.level - a.level).slice(0, 2);
  if (best.includes(out)) return null;
  for (const mon of best) {
    const id = mon.hp > 0 && mon.hp < mon.maxHp * 0.65 ? potionFor(bag, mon, 1) : 0;
    if (id) return { id, mon };
  }
  return null;
}

/** What to look for in a shop, best value for a strong Pokémon first. */
export const WORTH_BUYING = [21, 28, 27, 22, 20];

const countIn = (bag, id) => { const i = bag && bag.items.find((t) => t.id === id); return i ? i.count : 0; };

/**
 * Keeps an eye on who is out, and gives them something when they need it.
 *
 * `keys(state, frame)` is the buttons for this frame while it is busy, and
 * null whenever the battle is somebody else's to play.
 */
export function medic({ most = 8, below = 10 } = {}) {
  let giving = null;
  let used = 0;
  let hit = 0;
  let last = null;
  let spoilt = false;

  return {
    get used() { return used; },
    get busy() { return !!giving; },
    drop() { giving = null; last = null; },
    /** `holding` is a turn better spent hitting; `losing` is one that is not;
     *  `expect` is what the foe ought to do in a turn and
     *  `worst` the most it could. */
    keys(state, frame, { holding = false, losing = false, expect = 0, worst = 0 } = {}) {
      const { battle, bag, fight, screen, waiting } = state;
      const on = beat(frame);
      if (giving) {
        const done = countIn(bag, giving.id) < giving.had;
        if (done && battle && battle.menu) { giving = null; used += 1; last = null; return null; }
        // Something is not as it should be. Back out, and fight instead.
        if (frame - giving.since > 60 * 40) {
          if (battle && battle.menu) { giving = null; spoilt = true; return null; }
          return on ? BTN.B : 0;
        }
        if (done) return on ? BTN.B : 0;
        if (waiting && waiting.for === "chooseMon") {
          // In a battle the game lists whoever is out first, and hands the
          // party over in the order it is showing.
          const at = giving.who ? slotOfMon(state.party || [], giving.who, -1) : 0;
          const now = state.menu ? state.menu.slot : 0;
          if (at < 0 || !on) return 0;
          return now === at ? BTN.A : now > at ? BTN.UP : BTN.DOWN;
        }
        if (screen === "bag") {
          const row = bag ? bag.items.findIndex((i) => i.id === giving.id) : -1;
          if (!on || row < 0) return 0;
          if (bag.pocket !== 0) return BTN.LEFT;
          return bag.row < row ? BTN.DOWN : bag.row > row ? BTN.UP : BTN.A;
        }
        if (battle && battle.menu === "action") return on ? cursorStep(battle.action, BAG) || BTN.A : 0;
        if (battle && battle.menu === "move") return on ? BTN.B : 0;
        return 0;
      }
      if (!battle || battle.menu !== "action" || screen !== "battle") return null;
      const party = state.party || [];
      const mon = party[battle.active];
      const foe = fight && fight.foe;
      if (!mon || !foe) return null;
      const now = { slot: battle.active, species: foe.species, hp: mon.hp };
      if (last && last.slot === now.slot && last.species === now.species) hit = Math.max(hit, last.hp - now.hp);
      else if (!last || last.species !== now.species) hit = Math.max(1, Math.round(mon.maxHp * 0.2));
      last = now;
      hit = Math.max(hit, expect);
      if (spoilt || used >= most || !battle.trainer || holding) return null;
      // Whoever is out is not going to win this. Before they go down is the
      // time to get up somebody who might.
      const down = losing ? fallen(party, bag) || resting(party, bag, mon) : null;
      if (down) {
        giving = { id: down.id, who: down.mon, had: countIn(bag, down.id), since: frame };
        return 0;
      }
      // Not for one that was only sent in because nobody else could stand.
      if (mon.level < Math.max(...party.map((m) => m.level)) - below) return null;
      // One more like the worst of them and it is down, and it would not be
      // after a potion.
      const low = mon.hp <= Math.max(hit * 1.15, mon.maxHp * 0.3, worst < mon.maxHp ? worst : 0);
      const status = (fight.me && fight.me.status) || 0;
      const mine = mon.record ? TYPES[mon.record.species] || [] : [];
      const threatened = (TYPES[foe.species] || []).some((t) => against(t, mine) > 1);
      const id = (low && potionFor(bag, mon, hit)) || cureFor(bag, mon, status, threatened);
      if (!id) return null;
      giving = { id, had: countIn(bag, id), since: frame };
      return 0;
    },
  };
}
