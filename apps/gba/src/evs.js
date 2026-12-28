// evs.js — effort values and individual values: what they are worth, how far
// along each Pokémon is, and where to go to raise them.
//
// The rules are the game's own (`MonGainEVs`, `CalculateMonStats`), not a
// guide's summary of them: 510 in all, 255 in a stat, and a stat only moves
// when its effort passes a multiple of four, so 252 is a full stat and the
// last three are wasted. IVs are set when a Pokémon is made and nothing in
// this game changes them, so for those the only honest guide is which one to
// keep.

import { SPECIES, EV_YIELD, BASE, TYPES } from "./wild.js";
import { MOVES } from "./moves.js";

/** In the order the game stores them, which is also the order of a yield. */
export const STATS = [
  { key: "hp", label: "HP", vitamin: "HP UP" },
  { key: "atk", label: "Attack", vitamin: "PROTEIN" },
  { key: "def", label: "Defense", vitamin: "IRON" },
  { key: "spe", label: "Speed", vitamin: "CARBOS" },
  { key: "spa", label: "Sp. Atk", vitamin: "CALCIUM" },
  { key: "spd", label: "Sp. Def", vitamin: "ZINC" },
];
export const MAX_TOTAL = 510;
export const FULL = 252;
export const VITAMIN_LIMIT = 100;

/** A stat by key, label or however somebody wrote it; -1 if it is not one. */
export function statOf(name) {
  const plain = String(name || "").toLowerCase().replace(/[^a-z]/g, "").replace("special", "sp");
  const also = { attack: 1, defense: 2, defence: 2, speed: 3, spattack: 4, spdefense: 5, spdefence: 5, health: 0 };
  const at = STATS.findIndex((s) => s.key === plain || s.label.toLowerCase().replace(/[^a-z]/g, "") === plain);
  return at >= 0 ? at : also[plain] ?? -1;
}

export const yieldOf = (species, stat) => Number((EV_YIELD[species] || "000000")[stat]);
export const totalOf = (evs) => STATS.reduce((n, s) => n + ((evs && evs[s.key]) || 0), 0);

/** What a nature does, as [raised, lowered] stat indexes, or null. The
 *  twenty-five are a five by five grid over these five stats. */
const GRID = [1, 2, 3, 4, 5];
export function natureEffect(personality) {
  const n = personality % 25;
  const up = GRID[Math.floor(n / 5)];
  const down = GRID[n % 5];
  return up === down ? null : [up, down];
}

/** One stat, computed as the game computes it. */
export function statAt({ species, level, iv, ev, stat, personality }) {
  const base = (BASE[species] || [])[stat] || 0;
  const core = Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100);
  if (stat === 0) return species === 303 ? 1 : core + level + 10; // SHEDINJA has 1
  const effect = natureEffect(personality);
  const raw = core + 5;
  if (!effect) return raw;
  return effect[0] === stat ? Math.floor((raw * 110) / 100) : effect[1] === stat ? Math.floor((raw * 90) / 100) : raw;
}

/** Everything the panel shows about one Pokémon. */
export function profile(mon) {
  const r = mon && mon.record;
  if (!r) return null;
  const total = totalOf(r.evs);
  const effect = natureEffect(r.personality);
  return {
    total,
    left: Math.max(0, MAX_TOTAL - total),
    nature: r.nature,
    effect,
    ivTotal: STATS.reduce((n, s) => n + r.ivs[s.key], 0),
    stats: STATS.map((s, i) => {
      const at = (ev, level) => statAt({ species: r.species, level, iv: r.ivs[s.key], ev, stat: i, personality: r.personality });
      const ev = r.evs[s.key];
      return {
        ...s, ev, iv: r.ivs[s.key],
        now: at(ev, mon.level),
        // What effort has bought so far, and what a full stat would be worth.
        earned: at(ev, mon.level) - at(0, mon.level),
        toGain: at(FULL, mon.level) - at(ev, mon.level),
        toGain100: at(FULL, 100) - at(ev, 100),
        nature: effect ? (effect[0] === i ? 1 : effect[1] === i ? -1 : 0) : 0,
      };
    }),
  };
}

/** An IV in a word. 31 is the most there is. */
export const ivWord = (iv) => (iv === 31 ? "perfect" : iv >= 26 ? "excellent" : iv >= 16 ? "good" : iv >= 8 ? "fair" : "low");

/**
 * Where the points it has *left* should go. Not an ideal spread: nothing in
 * this game takes effort back, so the ones already spent are spent, and advice
 * that ignores them is advice for a different Pokémon.
 *
 * The stat it hits with first, then Speed, or HP if it is too slow for Speed
 * to change who goes first. What it hits with is judged by its best move of
 * each kind, since a high Sp. Atk is no use to something that only knows
 * TACKLE.
 */
export function suggest(mon) {
  const r = mon && mon.record;
  const base = r && BASE[r.species];
  if (!base) return null;
  const best = [0, 0];
  for (const { id } of r.moves) {
    const move = MOVES[id];
    if (!move || move.p < 2) continue;
    const kind = move.t >= 10 ? 1 : 0;
    best[kind] = Math.max(best[kind], move.p * ((TYPES[r.species] || []).includes(move.t) ? 1.5 : 1));
  }
  const hits = best[1] * base[4] > best[0] * base[1] ? 4 : 1;
  const second = base[3] >= 60 ? 3 : 0;
  const goal = STATS.map((s) => r.evs[s.key]);
  let left = Math.max(0, MAX_TOTAL - totalOf(r.evs));
  for (const stat of [hits, second, second === 0 ? 2 : 0]) {
    const more = Math.min(left, Math.max(0, FULL - goal[stat]));
    goal[stat] += more;
    left -= more;
  }
  return {
    goal,
    why: `${STATS[hits].label} first, because its best move uses it, then ` +
      (second === 3 ? "Speed." : "HP, because it is too slow for Speed to matter."),
  };
}

/**
 * Where to raise a stat, best first.
 *
 * `perFight` is effort from a fight worth taking and `keep` is how many
 * encounters in a hundred are one. The walk is counted too, lightly: a place
 * twice as good is worth crossing a city for. `hardness(p)`, if given, is how
 * many levels too strong a place is, and counts heavily: every loss is a walk
 * to a Centre and back, and a CLEFAIRY sent to the best cave for Speed spent
 * twelve minutes fainting in it for a single point.
 */
export function placesFor(places, stat, hardness = () => 0) {
  return (places || [])
    .map((p) => {
      let keep = 0;
      let sum = 0;
      const who = [];
      for (const [species, low, high, percent] of p.wild || []) {
        const n = yieldOf(species, stat);
        if (!n) continue;
        keep += percent;
        sum += percent * n;
        who.push({ species, name: SPECIES[species], n, percent, low, high });
      }
      return { ...p, hard: hardness(p), keep, perFight: keep ? sum / keep : 0, perMeeting: sum / 100, who };
    })
    .filter((p) => p.keep > 0)
    .sort((a, b) => worth(b) - worth(a));
}

const worth = (p) => p.perMeeting / (1 + p.steps / 600) / (1 + p.hard * p.hard);

/** What doubles or adds to it, with where to find each if the atlas knows. */
export function boosts(mon, atlas) {
  const find = (item) => (atlas ? atlas.whereIs(item) : []);
  const out = [];
  const brace = find("MACHO BRACE");
  out.push({
    name: "Macho Brace", what: "doubles every point earned while it is held (and halves Speed while it is on)",
    where: brace, done: !!mon && !!atlas && atlas.itemName(mon.record && mon.record.heldItem) === "MACHO BRACE",
  });
  out.push({ name: "Vitamins", what: `add 10 each, up to ${VITAMIN_LIMIT} in a stat, so use them before fighting`, where: find("PROTEIN") });
  out.push({ name: "Pokérus", what: "doubles it too, and stacks with the Brace, but is only ever caught by chance", where: [] });
  return out;
}

// -- keeping track -------------------------------------------------------------

const KEY = "gba:evs:v1";
const keyOf = (mon) => `${mon.record.personality >>> 0}/${mon.record.otId >>> 0}`;

/**
 * A log of effort gained, kept in this browser.
 *
 * `see(party)` is called as the game runs and writes only when a number has
 * moved. Effort never falls in this game, so a fall is a save being loaded
 * or a clone being mistaken for its twin, and is taken as a new baseline
 * rather than as history.
 */
export function evLog(storage = typeof localStorage === "undefined" ? null : localStorage) {
  let all = {};
  try { all = JSON.parse((storage && storage.getItem(KEY)) || "{}") || {}; } catch { all = {}; }
  // Two Pokémon can carry one identity, and this player has a pair. The one
  // with more experience keeps the plain name and its twin gets a mark, or
  // their histories would be written over each other twice a second.
  let around = [];
  const idOf = (mon) => {
    const twins = around.filter((m) => m.record && keyOf(m) === keyOf(mon) && m.record.experience > mon.record.experience);
    return keyOf(mon) + "~".repeat(new Set(twins.map((m) => m.slot)).size);
  };
  const save = () => { try { if (storage) storage.setItem(KEY, JSON.stringify(all)); } catch { /* full or blocked: keep it in memory */ } };
  return {
    see(party, now = Date.now()) {
      let moved = false;
      // All of them or none: with one unreadable, its twin would take its name.
      if (!party || party.some((m) => !m.record)) return false;
      around = party;
      for (const mon of party) {
        const evs = STATS.map((s) => mon.record.evs[s.key]);
        const was = all[idOf(mon)];
        if (!was) { all[idOf(mon)] = { name: mon.name, evs, log: [] }; moved = true; continue; }
        const gained = evs.map((n, i) => n - was.evs[i]);
        if (gained.every((n) => n === 0)) continue;
        moved = true;
        if (gained.every((n) => n >= 0)) {
          // Gains close together are one session, so the log reads as days
          // rather than as four hundred battles.
          const last = was.log[was.log.length - 1];
          if (last && now - last.to < 30 * 60 * 1000) { last.to = now; last.got = last.got.map((n, i) => n + gained[i]); }
          else was.log.push({ from: now, to: now, got: gained });
          was.log = was.log.slice(-40);
        }
        was.evs = evs;
        was.name = mon.name;
      }
      if (moved) save();
      return moved;
    },
    historyOf: (mon) => (mon && mon.record && all[idOf(mon)] ? all[idOf(mon)].log.slice().reverse() : []),
    goalOf: (mon) => (mon && mon.record && all[idOf(mon)] && all[idOf(mon)].goal) || null,
    setGoal(mon, goal) {
      if (!mon || !mon.record) return;
      const id = idOf(mon);
      all[id] = { name: mon.name, evs: STATS.map((s) => mon.record.evs[s.key]), log: [], ...all[id], goal };
      save();
    },
  };
}
