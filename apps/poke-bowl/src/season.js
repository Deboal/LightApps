// Season mode: eight teams under the cap, a round robin, a four-team playoff and
// the Poké Bowl. Pokémon earn experience from what they do on the field and
// evolve between games; evolving can take a team over the cap, which is the
// reward for developing players rather than signing them.

import { DEX } from "./dex.js";
import { BY_ID, Game, makeTeam, bst, price, value as pval, teamCost, CAP, rng, pickWeather, blankStat, fitFor, OFF_ROLES, DEF_ROLES } from "./engine.js";

const THEMES = [
  { name: "Cinnabar Blaze", types: ["fire"] },
  { name: "Cerulean Tide", types: ["water"] },
  { name: "Vermilion Volts", types: ["electric"] },
  { name: "Celadon Bloom", types: ["grass", "bug"] },
  { name: "Pewter Rockslide", types: ["rock", "ground"] },
  { name: "Saffron Minds", types: ["psychic"] },
  { name: "Fuchsia Toxins", types: ["poison"] },
  { name: "Kanto Brawlers", types: ["fighting", "normal"] },
  { name: "Lavender Haunt", types: ["ghost", "poison", "fairy"] },
  { name: "Seafoam Freeze", types: ["ice", "water"] },
  { name: "Viridian Wings", types: ["flying"] },
];

/**
 * A team's worth, to the drafter: every position filled well (the same ratings
 * that pick lineups, weighted by how much each position matters) plus the points
 * its starters were measured to add. Measured value alone is noisy for any one
 * Pokémon and blind to structure, and drafted rosters of Kakuna and Metapod with
 * no quarterback; ratings alone missed what makes a star.
 */
function value(ids) {
  const t = makeTeam("", ids), starts = new Set([...t.off, ...t.def]);
  let fit = 0;
  t.off.forEach((ri, s) => (fit += fitFor(OFF_ROLES[s], t.pks[ri]) * ROLE_W[OFF_ROLES[s]]));
  t.def.forEach((ri, s) => (fit += fitFor(DEF_ROLES[s], t.pks[ri]) * ROLE_W[DEF_ROLES[s]]));
  const measured = t.pks.reduce((s, p, i) => s + pval(p) * (starts.has(i) ? 1 : 0.25), 0);
  return fit + measured * 12 + (ids.length - 7) * 20;
}
const ROLE_W = { QB: 1.6, RB: 1.2, WR: 1.1, OL: 1, DL: 1.1, LB: 1, CB: 1.05, S: 1 };

/**
 * Build a roster under the cap by local search: start random, try swaps, keep
 * the ones that make the team better. Themed teams get a bonus for their types
 * so Cerulean Tide is mostly water rather than whatever is most efficient.
 */
export function autoDraft({ types = [], size = 8, cap = CAP, seed = 1, iters = 260 }) {
  const r = rng(seed);
  const pool = DEX.filter((p) => ![144, 145, 146, 150, 151].includes(p.id)); // no legendaries on a computer roster
  const themed = (p) => p.types.some((t) => types.includes(t));
  const score = (ids) => value(ids) + ids.filter((id) => themed(BY_ID.get(id))).length * 15;
  const total = (ids) => teamCost(ids);
  // a cheap, legal start
  let ids = [];
  const cheap = pool.slice().sort((a, b) => price(a) - price(b));
  while (ids.length < size) {
    const p = cheap[Math.floor(r() * 60)];
    if (!ids.includes(p.id)) ids.push(p.id);
  }
  let best = score(ids);
  for (let i = 0; i < iters; i++) {
    const cand = ids.slice();
    const pick = r() < 0.6 && types.length ? pool.filter(themed) : pool;
    const p = pick[Math.floor(r() * pick.length)];
    if (cand.includes(p.id)) continue;
    cand[Math.floor(r() * cand.length)] = p.id;
    if (total(cand) > cap) continue;
    const s = score(cand);
    if (s > best) { best = s; ids = cand; }
  }
  return ids;
}

// ---- evolution
const PARENT = {};
for (const p of DEX) for (const e of p.evo || []) PARENT[e] = p.id;
export const stage = (id) => (PARENT[id] ? 1 + stage(PARENT[id]) : 0);
export const xpToEvolve = (id) => (stage(id) === 0 ? 22 : 36);
export const canEvolve = (id) => !!(BY_ID.get(id).evo && BY_ID.get(id).evo.length);

function evolveInto(id, teamIds, r) {
  const opts = BY_ID.get(id).evo;
  if (opts.length === 1) return opts[0];
  // Eevee: into whatever type the rest of the team leans toward, else by chance
  const count = {};
  for (const t of teamIds) for (const ty of BY_ID.get(t).types) count[ty] = (count[ty] || 0) + 1;
  const scored = opts.map((o) => ({ o, s: (count[BY_ID.get(o).types[0]] || 0) + r() * 0.5 }));
  return scored.sort((a, b) => b.s - a.s)[0].o;
}

// ---- schedule: the circle method, seven weeks for eight teams
function roundRobin(n) {
  const ids = [...Array(n).keys()], weeks = [];
  for (let w = 0; w < n - 1; w++) {
    const games = [];
    for (let i = 0; i < n / 2; i++) {
      const a = ids[i], b = ids[n - 1 - i];
      games.push(w % 2 ? [b, a] : [a, b]);
    }
    weeks.push(games);
    ids.splice(1, 0, ids.pop());
  }
  return weeks;
}

export function newSeason(user, seed = (Math.random() * 2 ** 31) | 0) {
  const r = rng(seed);
  const themes = THEMES.filter((t) => t.name !== user.name).sort(() => r() - 0.5).slice(0, 7);
  const teams = [{ name: user.name, ids: user.ids.slice(), user: true }];
  themes.forEach((t, i) => teams.push({ name: t.name, ids: autoDraft({ types: t.types, size: 8 + (i % 2), seed: seed + i * 101 }) }));
  for (const t of teams) { t.xp = t.ids.map(() => 0); t.stats = t.ids.map(blankStat); }
  // the user's team plays week 1 at home; shuffle who is slot 0 in the schedule
  const order = [0, ...[1, 2, 3, 4, 5, 6, 7].sort(() => r() - 0.5)];
  const sched = roundRobin(8).map((wk) => wk.map(([a, b]) => [order[a], order[b]]));
  return { seed, teams, sched, week: 0, results: [], playoffs: null, champion: null, news: [] };
}

export function standings(S) {
  const rows = S.teams.map((t, i) => ({ i, name: t.name, w: 0, l: 0, t: 0, pf: 0, pa: 0 }));
  for (const wk of S.results) for (const g of wk) {
    const [h, a] = [rows[g.h], rows[g.a]];
    h.pf += g.sh; h.pa += g.sa; a.pf += g.sa; a.pa += g.sh;
    if (g.sh > g.sa) { h.w++; a.l++; } else if (g.sh < g.sa) { a.w++; h.l++; } else { h.t++; a.t++; }
  }
  return rows.sort((x, y) => (y.w + y.t / 2) - (x.w + x.t / 2) || (y.pf - y.pa) - (x.pf - x.pa) || y.pf - x.pf);
}

/** The games still to be played this week (regular season or playoffs). */
export function currentGames(S) {
  if (S.champion != null) return [];
  if (S.week < S.sched.length) return S.sched[S.week];
  if (!S.playoffs) {
    const st = standings(S);
    S.playoffs = { round: 0, games: [[st[0].i, st[3].i], [st[1].i, st[2].i]], seeds: st.slice(0, 4).map((x) => x.i), results: [] };
  }
  return S.playoffs.games;
}

export const teamOf = (S, i) => makeTeam(S.teams[i].name, S.teams[i].ids);

export function simGame(S, h, a) {
  const r = rng(S.seed + S.week * 977 + h * 31 + a);
  return new Game(teamOf(S, h), teamOf(S, a), { weather: pickWeather(r), seed: (r() * 2 ** 31) | 0 }).simToEnd();
}

/** Fold a finished game into the season: score, stats, experience, evolutions. */
export function recordGame(S, h, a, g) {
  const r = rng(S.seed + S.week * 13 + h);
  const playoff = S.week >= S.sched.length;
  let [sh, sa] = g.score;
  // a playoff game cannot end level: the higher seed goes through
  if (playoff && sh === sa) { const sd = S.playoffs.seeds; if (sd.indexOf(h) < sd.indexOf(a)) sh++; else sa++; }
  const res = { h, a, sh, sa };
  [h, a].forEach((ti, side) => {
    const T = S.teams[ti];
    g.stats[side].forEach((st, slot) => {
      for (const k in st) T.stats[slot][k] = (T.stats[slot][k] || 0) + st[k];
      if (!st.snaps) return;
      T.xp[slot] += Math.max(0, g.impact(side, slot)) + 3;
      const id = T.ids[slot];
      if (canEvolve(id) && T.xp[slot] >= xpToEvolve(id)) {
        const into = evolveInto(id, T.ids, r);
        T.ids[slot] = into; T.xp[slot] = 0;
        S.news.unshift({ week: S.week, team: ti, text: `${BY_ID.get(id).name} evolved into ${BY_ID.get(into).name}!`, from: id, to: into, user: !!T.user });
      }
    });
  });
  return res;
}

/** Close out the week once every game in it has a result. */
export function finishWeek(S, results) {
  if (S.week < S.sched.length) { S.results.push(results); S.week++; return; }
  const P = S.playoffs;
  P.results.push(results);
  const winners = results.map((x) => (x.sh > x.sa ? x.h : x.a));
  if (P.round === 0) { P.round = 1; P.games = [[winners[0], winners[1]]]; S.week++; }
  else { S.champion = winners[0]; S.news.unshift({ week: S.week, team: winners[0], text: `${S.teams[winners[0]].name} win the Poké Bowl!`, user: !!S.teams[winners[0]].user }); S.week++; }
}

export function weekName(S) {
  if (S.champion != null) return "Season over";
  if (S.week < S.sched.length) return `Week ${S.week + 1} of ${S.sched.length}`;
  return S.playoffs && S.playoffs.round === 1 ? "The Poké Bowl" : "Playoff semifinals";
}

/** League leaders across every team, from season totals. */
export function leaders(S, key, n = 5) {
  const rows = [];
  S.teams.forEach((t, ti) => t.stats.forEach((st, slot) => rows.push({ ti, slot, id: t.ids[slot], v: st[key] || 0 })));
  return rows.filter((x) => x.v > 0).sort((a, b) => b.v - a.v).slice(0, n);
}
