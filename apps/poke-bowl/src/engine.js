// Poké Bowl engine — 7-on-7 American football where every number a player has
// comes from its base stats. Headless and seeded: the app draws it, and the
// "who wins?" odds and season mode run the same code with no canvas.
//
// Coordinates are yards. x runs the length of the field (0 and 100 are the goal
// lines, the end zones reach -10 and 110); y runs sideline to sideline, 0–53.3.
// Home always attacks +x and away always attacks -x.
//
// Stat → football mapping (shown in the app, so it is the rules, not a guess):
//   SPD = Speed        top speed and acceleration
//   PWR = Attack       tackling, breaking tackles, rushing the passer
//   TGH = (Def + HP)/2 blocking, absorbing hits
//   ARM = Sp. Atk      throw speed and accuracy, kicking
//   AWR = Sp. Def      coverage, catching, reading the play
//   STA = HP           how fast stamina drains
// Weight scales every collision. Type matchups multiply every collision too:
// a Water tackler on a Fire runner hits "super effectively".
//
// A roster is 7–10 Pokémon. Seven are on the field each snap; tired ones rotate
// to the bench and rest. A capped team may spend at most CAP in salary: each
// Pokémon's price is what its ratings are worth on the field (learned from
// simulated games), and a bench player costs half.

import { DEX, CHART } from "./dex.js";
import { moveFor, fits, LEVITATES } from "./moves.js";
import { VALUE, PRICE } from "./rolevalue.js";

export const BY_ID = new Map(DEX.map((p) => [p.id, p]));
export const W = 53.33;
export const MID = W / 2;
export const QLEN = 360; // seconds per quarter
export const CAP = 3500; // salary a capped roster may spend
export const ROSTER_MIN = 7, ROSTER_MAX = 10;
const MAX_PLAY = 14;
const BODY = 0.9; // yards between two players' centres at the closest; tackle reach is 1.05

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const hyp = Math.hypot;

export function rng(seed) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.gauss = () => {
    const u = r() || 1e-9, v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return r;
}

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------

export const bst = (p) => p.hp + p.atk + p.def + p.spa + p.spd + p.spe;
export const teamBST = (ids) => ids.reduce((s, id) => s + bst(BY_ID.get(id)), 0);
// Weight scales every collision, but within ×0.7–1.25: wider, and a line of
// Snorlax, Golem and Rhydon won nearly every snap on both sides of the ball.
export const massF = (p) => clamp(1 + 0.1 * Math.log2(p.w / 60), 0.7, 1.25);
export const ratings = (p) => ({
  SPD: p.spe, PWR: p.atk, TGH: Math.round((p.def + p.hp) / 2), ARM: p.spa, AWR: p.spd, STA: p.hp,
});

/** Best multiplier any of the attacker's types gets on the defender (like STAB picking a move). */
export function typeEff(att, def) {
  let best = 0;
  for (const a of att) {
    let m = 1;
    for (const d of def) { const f = CHART[a] && CHART[a][d]; if (f !== undefined) m *= f; }
    if (m > best) best = m;
  }
  return best;
}
// Softened so a 2× matchup is a real edge (×1.32), not an automatic win: it
// stacks with weight and stats in every collision. At full strength Rock beat
// Fire 40 games out of 40; at ×1.41 Electric still beat all-Water teams 25–5.
const effMult = (e) => Math.pow(Math.max(e, 0.33), 0.4);

export const WEATHER = {
  clear: { name: "Clear", note: "No effects." },
  sun: { name: "Harsh Sun", note: "Fire hits harder, Water weaker. Grass-types run faster." },
  rain: { name: "Rain", note: "Water hits harder, Fire weaker. Water-types run faster. Fumbles ×2, throws less accurate." },
  sand: { name: "Sandstorm", note: "Rock/Ground/Steel are immune; everyone else tires faster. Rock-types read the play 50% better. Ground-types run faster. Throws less accurate." },
  snow: { name: "Snow", note: "Ice-types are 50% tougher and run faster. Everyone else tires faster." },
};

/** A Pokémon's numbers for one play: stats × weather × stamina. */
function effStats(p, weather, sta) {
  const has = (t) => p.types.includes(t);
  let spe = p.spe, pow = 1, awr = p.spd, def = p.def;
  if (weather === "sun") { if (has("fire")) pow *= 1.2; if (has("water")) pow *= 0.85; if (has("grass")) spe *= 1.15; }
  if (weather === "rain") { if (has("water")) pow *= 1.2; if (has("fire")) pow *= 0.85; if (has("water")) spe *= 1.15; }
  if (weather === "sand") { if (has("rock")) awr *= 1.5; if (has("ground")) spe *= 1.15; }
  if (weather === "snow") { if (has("ice")) { def *= 1.5; spe *= 1.15; } }
  const fs = 0.85 + 0.15 * sta, fp = 0.72 + 0.28 * sta;
  return {
    spe, awr,
    // 15 Speed → 6.9 yd/s, 150 → 9.6 yd/s. Wider than this and speed decided
    // games, not footraces: at 6–10 yd/s nobody could catch Aerodactyl (Speed
    // 130), who ran for 300 yards a game and made Seven Stars unbeatable.
    vmax: (6.6 + spe * 0.02) * fs,
    acc: (6 + spe * 0.04) * fs,
    pwr: p.atk * pow * fp,
    tgh: ((def + p.hp) / 2) * pow * fp,
    arm: p.spa * pow,
    m: massF(p),
  };
}

export const weatherChip = (p, w) =>
  (w === "sand" && !p.types.some((t) => t === "rock" || t === "ground" || t === "steel")) ||
  (w === "snow" && !p.types.includes("ice"));

// ---------------------------------------------------------------------------
// Teams and lineups
// ---------------------------------------------------------------------------

export const OFF_ROLES = ["QB", "RB", "WR", "WR", "OL", "OL", "OL"];
export const DEF_ROLES = ["DL", "DL", "DL", "LB", "CB", "CB", "S"];
// Weight is in every collision, so anyone who tackles or carries pays for being
// light. (Without it Diglett, at 0.8 kg, rated as a fine linebacker.)
export const FIT = {
  QB: (r) => r.ARM * 0.6 + r.AWR * 0.25 + r.SPD * 0.15,
  RB: (r, p) => (r.SPD * 0.45 + r.PWR * 0.3 + r.TGH * 0.25) * (0.7 + 0.3 * massF(p)),
  WR: (r) => r.SPD * 0.6 + r.AWR * 0.4,
  OL: (r, p) => (r.TGH * 0.65 + r.PWR * 0.35) * massF(p),
  DL: (r, p) => (r.PWR * 0.55 + r.TGH * 0.25 + r.SPD * 0.2) * massF(p),
  LB: (r, p) => (r.PWR * 0.35 + r.SPD * 0.35 + r.AWR * 0.3) * (0.6 + 0.4 * massF(p)),
  CB: (r, p) => (r.SPD * 0.6 + r.AWR * 0.4) * (0.85 + 0.15 * massF(p)),
  S: (r, p) => (r.SPD * 0.4 + r.AWR * 0.4 + r.PWR * 0.2) * (0.75 + 0.25 * massF(p)),
};
const ROLE_W = { QB: 1.6, RB: 1.2, WR: 1.1, OL: 1, DL: 1.1, LB: 1, CB: 1.05, S: 1 };
export const ROLE_NAME = {
  QB: "Quarterback", RB: "Running back", WR: "Receiver", OL: "Lineman",
  DL: "D-line", LB: "Linebacker", CB: "Cornerback", S: "Safety",
};
export const fitFor = (role, p) => FIT[role](ratings(p), p);

// ---- salary
// Base-stat total was the first price and the wrong one: weight and type multiply
// every collision and neither is in it, so seven heavy Rock/Ground linemen under
// the cap beat the legendaries 97% of the time. A Pokémon's price now follows the
// points it adds to a game when it is on the field, measured over thousands of
// simulated games (tools/gen-pokebowl-prices.mjs, "adjusted plus-minus").
export const price = (p) => PRICE[p.id];
export const value = (p) => VALUE[p.id];

/** Hungarian assignment: rows (slots) to distinct columns (players), maximising the sum. */
function assign(val) {
  const n = val.length, m = val[0].length, INF = 1e18;
  const u = new Array(n + 1).fill(0), v = new Array(m + 1).fill(0), p = new Array(m + 1).fill(0), way = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i; let j0 = 0;
    const minv = new Array(m + 1).fill(INF), used = new Array(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0]; let delta = INF, j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = -val[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j++) { if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta; }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const res = new Array(n);
  for (let j = 1; j <= m; j++) if (p[j]) res[p[j] - 1] = j - 1;
  return res; // res[slot] = roster index
}

const baseAssign = (pks, roles) => assign(roles.map((role) => pks.map((p) => fitFor(role, p) * ROLE_W[role])));

export function makeTeam(name, ids, color) {
  const pks = ids.map((id) => BY_ID.get(id));
  const off = baseAssign(pks, OFF_ROLES);
  const def = baseAssign(pks, DEF_ROLES);
  let K = 0;
  pks.forEach((p, i) => { if (p.spa > pks[K].spa) K = i; });
  const offR = {}, defR = {};
  off.forEach((ri, s) => (offR[ri] = OFF_ROLES[s]));
  def.forEach((ri, s) => (defR[ri] = DEF_ROLES[s]));
  const t = { name, color, ids, pks, off, def, K, offR, defR, bst: teamBST(ids) };
  t.cost = rosterCost(t);
  return t;
}

/** Salary: starters (on the field on either side) full price, the bench half. */
function rosterCost(t) {
  const starts = new Set([...t.off, ...t.def]);
  return t.pks.reduce((s, p, i) => s + (starts.has(i) ? price(p) : Math.round(price(p) / 2)), 0);
}
export const teamCost = (ids) => (ids.length >= 7 ? makeTeam("", ids).cost : ids.reduce((s, id) => s + price(BY_ID.get(id)), 0));

/**
 * Who is on the field this snap. Starters keep their spots; a tired one is
 * replaced by whichever bench player is worth more at that spot right now.
 * With seven on the roster there is no bench and this is just the starters.
 */
function lineupFor(team, sta, side) {
  const base = side === "off" ? team.off : team.def, roles = side === "off" ? OFF_ROLES : DEF_ROLES;
  if (team.pks.length === base.length) return base.slice();
  const onField = new Set(base), bench = team.pks.map((_, i) => i).filter((i) => !onField.has(i));
  const worth = (slot, ri) => fitFor(roles[slot], team.pks[ri]) * (0.55 + 0.45 * sta[ri]);
  const out = base.slice();
  // most important spots choose first
  const order = [...out.keys()].sort((a, b) => ROLE_W[roles[b]] - ROLE_W[roles[a]]);
  for (const slot of order) {
    const starter = out[slot];
    if (sta[starter] > 0.7) continue;
    let best = -1, bv = worth(slot, starter) * 1.08; // a starter keeps the job unless clearly beaten
    for (const ri of bench) { const v = worth(slot, ri); if (v > bv) { bv = v; best = ri; } }
    if (best >= 0) { out[slot] = best; bench.splice(bench.indexOf(best), 1, starter); }
  }
  return out;
}

/** Team strength per unit, for the setup screen. */
export function teamGrades(t) {
  const f = (role, ri) => fitFor(role, t.pks[ri]);
  const avg = (slots, roles) => slots.reduce((s, ri, i) => s + f(roles[i], ri), 0) / slots.length;
  return {
    pass: Math.round(f("QB", t.off[0]) * 0.5 + (f("WR", t.off[2]) + f("WR", t.off[3])) * 0.25),
    run: Math.round(f("RB", t.off[1]) * 0.6 + avg(t.off.slice(4), ["OL", "OL", "OL"]) * 0.4),
    def: Math.round(avg(t.def, DEF_ROLES)),
    depth: t.pks.length - 7,
  };
}

// ---------------------------------------------------------------------------
// Contact
// ---------------------------------------------------------------------------

const tackPow = (d) => (0.65 * d.e.pwr + 0.2 * d.e.tgh + 0.15 * d.e.spe) * d.e.m;
const breakPow = (c) => (0.45 * c.e.tgh + 0.35 * c.e.pwr + 0.2 * c.e.spe) * c.e.m;
const blockPow = (b) => (0.65 * b.e.tgh + 0.35 * b.e.pwr) * b.e.m * (b.blockMul || 1);
const rushPow = (r) => (0.55 * r.e.pwr + 0.25 * r.e.tgh + 0.2 * r.e.spe) * r.e.m;
const sig = (x) => 1 / (1 + Math.exp(-x));

function effNote(e, target) {
  if (e === 0) return `It doesn't affect ${target}…`;
  if (e >= 2) return "It's super effective!";
  if (e <= 0.5) return "It's not very effective…";
  return null;
}

// ---------------------------------------------------------------------------
// One play
// ---------------------------------------------------------------------------

const ROUTES = {
  // [forward, lateral-toward-middle] waypoints; the last leg continues.
  slant: [[3, 0], [9, 7], [16, 13]],
  out: [[6, 0], [6, -12]],
  curl: [[9, 0], [7, 1]],
  go: [[40, 0]],
  post: [[11, 0], [30, 12]],
  corner: [[10, 0], [24, -10]],
  flat: [[1, 0], [3, -12]],
  swing: [[-1, 0], [2, -10], [6, -14]],
};

const RETURNS = new Set(["kickoff", "onside", "punt"]);

export class Play {
  /**
   * offCall: inside | outside | short | deep | punt | fg | pat | kickoff | onside
   * defCall: base | blitz | prevent
   * moves: { off: ri, def: ri } — roster index of a Pokémon using its move this play
   */
  constructor(g, offCall, defCall, moves = {}) {
    this.g = g; this.r = g.r; this.t = 0; this.done = false; this.result = null;
    this.offCall = offCall; this.defCall = defCall;
    this.o = g.poss; this.dir = g.dir(); this.los = g.ballX;
    this.notes = []; this.ball = null; this.agents = []; this.engs = [];
    this.frames = g.record ? [] : null;
    this.kick = offCall === "punt" || offCall === "fg" || offCall === "pat" || offCall === "kickoff" || offCall === "onside";
    this.ret = RETURNS.has(offCall);
    this.used = [];
    if (this.ret) this.buildReturn();
    else this.build();
    if (offCall === "fg" || offCall === "pat") this.setupFG();
    this.applyMoves(moves);
    this.snap();
  }

  fx(fwd) { return this.los + this.dir * fwd; }

  agent(tm, ri, role, x, y) {
    const g = this.g, p = g.teams[tm].pks[ri];
    const a = { tm, ri, p, types: p.types, role, x, y, vx: 0, vy: 0, stun: 0, eng: null, dist: 0, engT: 0,
      e: effStats(p, g.weather, g.sta[tm][ri]), read: Infinity, tried: 0, slowT: 0 };
    this.agents.push(a);
    return a;
  }

  build() {
    const g = this.g, o = this.o, d = 1 - o;
    const add = (tm, ri, role, fwd, y) => this.agent(tm, ri, role, this.fx(fwd), y);
    const ys = { WR: [5, W - 5], OL: [MID - 2, MID, MID + 2], DL: [MID - 2.6, MID, MID + 2.6], CB: [5, W - 5] };
    let wr = 0, ol = 0, dl = 0, cb = 0;
    g.lu.off.forEach((ri, s) => {
      const role = OFF_ROLES[s];
      if (role === "QB") this.qb = add(o, ri, role, -4.5, MID);
      if (role === "RB") this.rb = add(o, ri, role, -7, MID);
      if (role === "WR") (wr === 0 ? (this.wr1 = add(o, ri, role, -1, ys.WR[0])) : (this.wr2 = add(o, ri, role, -1, ys.WR[1])), wr++);
      if (role === "OL") { const a = add(o, ri, role, -0.9, ys.OL[ol]); a.slot = ol++; }
    });
    const prevent = this.defCall === "prevent";
    g.lu.def.forEach((ri, s) => {
      const role = DEF_ROLES[s];
      if (role === "DL") { const a = add(d, ri, role, 1, ys.DL[dl]); a.slot = dl++; }
      if (role === "LB") this.lb = add(d, ri, role, prevent ? 7 : 4.5, MID);
      if (role === "CB") { const a = add(d, ri, role, prevent ? 9 : 6, ys.CB[cb]); a.man = cb === 0 ? this.wr1 : this.wr2; cb++; }
      if (role === "S") this.s = add(d, ri, role, Math.min(prevent ? 20 : 13, this.goalDist() + 6), MID);
    });
    this.ol = this.agents.filter((a) => a.role === "OL");
    this.center = this.ol[1]; // snaps the ball
    this.dl = this.agents.filter((a) => a.role === "DL");
    this.ol.forEach((a, i) => (a.assign = this.dl[i]));
    this.offs = this.agents.filter((a) => a.tm === o);
    this.defs = this.agents.filter((a) => a.tm === d);
    this.carrier = this.qb;
    this.blitz = this.defCall === "blitz";
    this.pass = this.offCall === "short" || this.offCall === "deep";
    if (this.kick) { this.phase = "kick"; return; }
    if (this.pass) {
      const r = this.r;
      const pick = (opts) => opts[Math.floor(r() * opts.length)];
      if (this.offCall === "short") { this.wr1.route = pick(["slant", "out", "curl"]); this.wr2.route = pick(["slant", "out", "curl"]); }
      else { this.wr1.route = pick(["go", "post", "corner"]); this.wr2.route = pick(["go", "post", "corner"]); }
      this.rb.route = this.blitz ? null : this.offCall === "short" ? "swing" : "flat";
      for (const w of [this.wr1, this.wr2, this.rb]) { w.wp = 0; w.x0 = w.x; w.y0 = w.y; }
      this.phase = "drop";
      // a real QB holds it ~2.5 s; throwing at the first glance left no time for a pass rush
      this.readT = this.offCall === "short" ? 1.4 : 2.0;
    } else {
      this.phase = "handoff";
      this.side = this.r() < 0.5 ? -1 : 1;
    }
    this.lb.man = this.pass && !this.blitz && this.rb.route ? this.rb : null;
  }

  // Kickoffs and punts are live: the kicking team (this.o) covers, the other team
  // blocks for its returner, and the return is run with the same logic as any run.
  buildReturn() {
    const g = this.g, o = this.o, d = 1 - o, r = this.r;
    const T = g.teams[o];
    const K = T.K;
    // the kicking team covers with its defense, the receiving team blocks with its offense
    const cover = lineupFor(T, g.sta[o], "def").filter((ri) => ri !== K).slice(0, 6);
    const recv = lineupFor(g.teams[d], g.sta[d], "off");
    // the returner is the fastest of the receiving team's lineup
    let retRi = recv[0];
    for (const ri of recv) if (g.teams[d].pks[ri].spe > g.teams[d].pks[retRi].spe) retRi = ri;
    const arm = effStats(T.pks[K], g.weather, 1).arm, wet = g.weather === "rain" || g.weather === "snow";
    const call = this.offCall;
    let kx, dist, T0, h;
    if (call === "punt") {
      this.kicker = this.agent(o, K, "K", this.fx(-13), MID);
      cover.forEach((ri, i) => this.agent(o, ri, "COV", this.fx(-1), MID + (i - 2.5) * 4));
      dist = Math.max(15, 30 + arm * 0.12 + r.gauss() * 5 - (wet ? 3 : 0));
      kx = this.kicker.x; T0 = 0.9; h = 16;
    } else {
      this.kicker = this.agent(o, K, "K", this.fx(-1), MID);
      cover.forEach((ri, i) => this.agent(o, ri, "COV", this.fx(-0.5), MID + (i < 3 ? -1 : 1) * (6 + (i % 3) * 7)));
      dist = call === "onside" ? 11 + r() * 3 : Math.max(40, 52 + arm * 0.1 + r.gauss() * 5 - (wet ? 3 : 0));
      kx = this.kicker.x; T0 = 0.4; h = call === "onside" ? 2 : 18;
    }
    const lx = kx + this.dir * dist, ly = clamp(MID + r.gauss() * (call === "onside" ? 9 : 6), 3, W - 3);
    this.returner = this.agent(d, retRi, "RET", call === "onside" ? this.fx(13) : clamp(lx, -9, 109), call === "onside" ? MID : ly);
    let i = 0;
    for (const ri of recv) {
      if (ri === retRi) continue;
      const depth = call === "punt" ? 1 + (i % 2) * 14 : call === "onside" ? 12 : 28;
      // three block; the rest trail the returner (six blockers in open field made every return a lane)
      this.agent(d, ri, i < 3 ? "BLK" : "TRAIL", this.fx(depth), MID + (i - 2.5) * 6);
      i++;
    }
    this.offs = this.agents.filter((a) => a.tm === o);
    this.defs = this.agents.filter((a) => a.tm === d);
    // Real hang times (~4 s) are what give the coverage time to get downfield.
    this.ball = { x0: kx, y0: MID, x1: lx, y1: ly, T: call === "onside" ? 1.0 : call === "punt" ? 3.8 : 3.5, t: 0, h, launch: T0, bounce: call === "onside" };
    this.carrier = this.returner;
    this.kickDist = Math.round(dist);
    this.phase = "kick";
  }

  goalDist() { return this.dir > 0 ? 100 - this.los : this.los; }

  // ---- field goals and extra points are a ball flight over the line; decided up front
  setupFG() {
    const g = this.g, r = this.r, K = g.teams[this.o].pks[g.teams[this.o].K];
    const arm = effStats(K, g.weather, 1).arm;
    const dist = Math.round(this.goalDist() + 17);
    const p = this.offCall === "pat" ? 0.93 + K.spa * 0.0004 - (g.weather === "rain" || g.weather === "snow" ? 0.03 : 0) : fgProb(arm, dist, g.weather);
    const good = r() < p;
    this.kickRes = { kind: this.offCall, good, dist, kicker: K };
    const endX = this.dir > 0 ? 110 : -10;
    this.ball = { x0: this.fx(-7), y0: MID, x1: endX, y1: MID + (good ? 0 : (r() < 0.5 ? -6 : 6)), T: 1.6, t: 0, h: 9, launch: 0.5 };
    this.phase = "kick";
  }

  // ---- signature moves
  applyMoves(moves) {
    const g = this.g;
    const use = (tm, ri) => {
      if (ri == null) return;
      const a = this.agents.find((x) => x.tm === tm && x.ri === ri);
      if (!a || g.used[tm].has(ri)) return;
      const m = moveFor(a.p);
      g.used[tm].add(ri);
      this.used.push({ tm, ri, move: m });
      this.notes.push(`${a.p.name} used ${m.name}!`);
      const opps = this.oppsOf(a);
      switch (m.eff) {
        case "burst": a.e.vmax *= 1.4; a.e.acc *= 1.3; break;
        case "escape": a.escape = 1; break;
        case "aerial": a.aerial = true; break;
        case "wall": for (const b of this.matesOf(a)) b.blockMul = 1.5; break;
        case "paralyze": this.paralyze = a; break;
        case "heavy": a.heavy = 1.6; break;
        case "lowkick": a.heavy = "low"; break;
        case "quake":
          for (const o of opps) if (!o.p.types.includes("flying") && !LEVITATES.has(o.p.id)) o.stun = 0.7;
          break;
        case "slow": for (const o of opps) { o.e.vmax *= 0.8; o.e.acc *= 0.8; } break;
        case "flinch": for (const o of opps) if (o.role === "WR" || o.role === "RB" || o.role === "RET") o.stun = 0.9; break;
        case "toxic": this.toxic = true; break;
        case "splash": this.notes.push("But nothing happened!"); break;
        case "transform": {
          let best = opps[0];
          for (const o of opps) if (bst(o.p) > bst(best.p)) best = o;
          a.e = effStats(best.p, g.weather, g.sta[a.tm][a.ri]);
          a.types = best.p.types;
          this.notes.push(`${a.p.name} transformed into ${best.p.name}!`);
          break;
        }
      }
    };
    use(this.o, moves.off);
    use(1 - this.o, moves.def);
  }

  oppsOf(a) { return a.tm === this.o ? this.defs : this.offs; }
  matesOf(a) { return a.tm === this.o ? this.offs : this.defs; }
  goalDirOf(a) { return a.tm === this.o ? this.dir : -this.dir; }

  snap() { if (this.frames) this.record(); }

  record() {
    const A = this.agents, xs = new Float32Array(A.length * 4);
    A.forEach((a, i) => { xs[i * 4] = a.x; xs[i * 4 + 1] = a.y; xs[i * 4 + 2] = a.vy; xs[i * 4 + 3] = a.stun; });
    this.frames.push({ t: this.t, ph: this.phase, c: A.indexOf(this.carrier), b: this.ball, bt: this.ball ? this.ball.t : 0, xs });
  }

  step(dt) {
    if (this.done) return;
    this.t += dt;
    if (this.kick && !this.ret) {
      if (this.t >= this.ball.launch) this.ball.t += dt;
      if (this.ball.t >= this.ball.T) this.finish({ kind: "kick" });
      if (this.frames) this.record();
      return;
    }
    const c = this.carrier;

    // ----- phase transitions
    if (this.phase === "kick") {
      if (this.t >= this.ball.launch) this.ball.t += dt;
      if (this.ball.t >= this.ball.T) { this.landed(); if (this.done) { if (this.frames) this.record(); return; } }
    } else if (this.phase === "handoff") {
      if (this.t >= 0.45 && hyp(this.rb.x - this.qb.x, this.rb.y - this.qb.y) < 1.8) this.handoff();
      else if (this.t > 0.9) this.handoff();
    } else if (this.phase === "drop") this.qbDecide();
    else if (this.phase === "air") {
      this.ball.t += dt;
      if (this.ball.t >= this.ball.T) this.arrive();
      if (this.done) { if (this.frames) this.record(); return; }
    } else if (this.phase === "loose") {
      this.ball.t += dt;
      if (this.ball.t >= this.ball.T) { this.recover(); if (this.frames) this.record(); return; }
    }

    // ----- targets
    for (const a of this.agents) {
      a.stun = Math.max(0, a.stun - dt);
      a.slowT = Math.max(0, a.slowT - dt);
      if (a.eng || a.stun > 0) { a.tx = a.x; a.ty = a.y; continue; }
      this.think(a, this.carrier);
    }
    // ----- movement
    for (const a of this.agents) {
      if (a.eng) continue;
      let dx = a.tx - a.x, dy = a.ty - a.y;
      const dd = hyp(dx, dy);
      let vmax = a.e.vmax * (a.slow || 1) * (a.slowT > 0 ? 0.55 : 1);
      if (a.stun > 0) vmax = 0;
      const want = dd < 0.05 ? 0 : Math.min(vmax, dd * 4);
      const dvx = (dd ? (dx / dd) * want : 0) - a.vx, dvy = (dd ? (dy / dd) * want : 0) - a.vy;
      const dv = hyp(dvx, dvy), mx = a.e.acc * dt;
      const k = dv > mx ? mx / dv : 1;
      a.vx += dvx * k; a.vy += dvy * k;
      a.x += a.vx * dt; a.y += a.vy * dt;
      a.dist += hyp(a.vx, a.vy) * dt;
      a.slow = 1;
    }
    this.separate();
    this.engage(dt);
    this.contacts();
    if (!this.done) this.bounds();
    if (!this.done && this.t > MAX_PLAY) this.finish({ kind: "down", x: this.carrier.x });
    if (this.frames) this.record();
  }

  // ----- what each player is trying to reach this tick
  think(a, c) {
    if (this.phase === "loose") { a.tx = this.ball.x1; a.ty = this.ball.y1; return; }
    if (this.phase === "kick") return this.thinkKick(a);
    const live = this.phase === "run";
    const off = a.tm === this.o;
    if (a === c && (live || this.phase === "handoff" && a !== this.qb)) return this.runLane(a);
    if (live) {
      if (a.tm === c.tm) return this.escort(a, c);
      if (this.t >= a.read) return this.pursue(a, c);
    }
    if (this.phase === "air" && !off && this.t >= a.read) {
      const b = this.ball;
      if (hyp(a.x - b.x1, a.y - b.y1) < 14) { a.tx = b.x1; a.ty = b.y1; return; }
    }
    if (this.phase === "air" && a === this.ball.target) { a.tx = this.ball.x1; a.ty = this.ball.y1; return; }

    switch (a.role) {
      case "QB":
        if (this.phase === "drop") { a.tx = this.fx(this.offCall === "short" ? -5.5 : -6.5); a.ty = MID; }
        else { a.tx = a.x; a.ty = a.y; }
        return;
      case "RB":
        if (this.phase === "handoff") { a.tx = this.qb.x - this.dir * 0.5; a.ty = MID + this.side * (this.offCall === "outside" ? 1.5 : 0.3); return; }
        if (a.route) return this.runRoute(a);
        return this.protect(a, this.lb);
      case "WR":
        if (a.route && !live) return this.runRoute(a);
        return this.blockDown(a);
      case "OL":
        return this.protect(a, a.assign);
      case "DL":
        return this.chase(a, c);
      case "LB":
        if (this.blitz) return this.chase(a, c);
        if (a.man) return this.cover(a, a.man, 1.5);
        a.tx = this.fx(4.5); a.ty = clamp(c.y, MID - 8, MID + 8); return;
      case "CB":
        return this.cover(a, a.man, this.defCall === "prevent" ? 5 : 1.6);
      case "S": {
        const deep = [this.wr1, this.wr2].reduce((m, w) => ((w.x - this.los) * this.dir > (m.x - this.los) * this.dir ? w : m));
        const depth = Math.max(this.defCall === "prevent" ? 18 : 11, (deep.x - this.los) * this.dir + 4);
        a.tx = this.fx(Math.min(depth, this.goalDist() + 8)); a.ty = (deep.y + MID * 2) / 3; return;
      }
      default:
        a.tx = a.x; a.ty = a.y;
    }
  }

  thinkKick(a) {
    const b = this.ball;
    if (this.kick && !this.ret) { a.tx = a.x; a.ty = a.y; return; } // field goal: everyone holds
    if (a === this.returner) { a.tx = b.x1; a.ty = b.y1; return; }
    if (a.role === "K") { a.tx = a.x; a.ty = a.y; return; }
    if (a.role === "COV") {
      // coverage is already running when the ball is kicked
      // run down in lanes, converging as the ball comes down
      a.lane = a.lane ?? a.y;
      const k = clamp(b.t / b.T, 0, 1);
      a.tx = b.x1 - this.dir * 2; a.ty = a.lane + (b.y1 - a.lane) * k * 0.8;
      return;
    }
    // blockers set up between the coverage and the returner
    if (this.offCall === "onside") { a.tx = b.x1; a.ty = b.y1; return; }
    return this.escort(a, this.returner);
  }

  landed() {
    const b = this.ball, rt = this.returner;
    const behind = (x) => (this.dir > 0 ? x >= 100 : x <= 0); // in or past the receiving team's goal line
    if (this.offCall === "onside") {
      // a live ball: whoever gets there first
      this.ball = { ...b, x0: b.x1, y0: b.y1, x1: b.x1 + this.dir * (1 + this.r() * 2), y1: b.y1, T: 0.5, t: 0, h: 0.6, bounce: true };
      this.fumble = { carrier: rt, onside: true };
      this.phase = "loose";
      return;
    }
    if (behind(b.x1)) return this.finish({ kind: "touchback", x: b.x1 });
    // a punt returner with coverage in his face waves for a fair catch
    if (this.offCall === "punt") {
      let near = Infinity;
      for (const a of this.offs) near = Math.min(near, hyp(a.x - b.x1, a.y - b.y1));
      if (near < 5) { rt.x = b.x1; rt.y = b.y1; return this.finish({ kind: "fair", x: b.x1 }); }
    }
    // the returner catches it where it comes down
    rt.x = b.x1; rt.y = b.y1;
    this.phase = "run"; this.runT0 = this.t;
    for (const a of this.offs) a.read = this.t + 0.1;
    this.caughtKick = true;
  }

  chase(a, c) { a.tx = c.x; a.ty = c.y; }

  // Aim for the point where we can meet the carrier, not where it is now. AWR
  // decides how much of that angle a defender takes: a low-AWR one chases tail.
  pursue(a, c) {
    const rx = c.x - a.x, ry = c.y - a.y, s = a.e.vmax;
    const A = c.vx * c.vx + c.vy * c.vy - s * s, B = 2 * (rx * c.vx + ry * c.vy), C = rx * rx + ry * ry;
    let t = -1;
    if (Math.abs(A) < 1e-6) t = B < 0 ? -C / B : -1;
    else {
      const disc = B * B - 4 * A * C;
      if (disc >= 0) {
        const q = Math.sqrt(disc), t1 = (-B - q) / (2 * A), t2 = (-B + q) / (2 * A);
        t = Math.min(t1 > 0 ? t1 : Infinity, t2 > 0 ? t2 : Infinity);
      }
    }
    let ix, iy;
    if (t > 0 && isFinite(t)) { t = Math.min(t, 3.5); ix = c.x + c.vx * t; iy = c.y + c.vy * t; }
    else { ix = c.x + this.goalDirOf(c) * 10; iy = c.y + c.vy * 0.8; } // can't catch it: race to the spot ahead
    const k = clamp(0.4 + a.e.awr / 180, 0.4, 1);
    a.tx = c.x + (ix - c.x) * k; a.ty = c.y + (iy - c.y) * k;
  }

  // Keep the cushion you have (never step up into the receiver), down to `min`.
  cover(a, m, min) {
    const lead = 0.1 + a.e.awr / 400;
    const ahead = (a.x - m.x) * this.dir;
    const want = clamp(ahead, min, min + 6);
    a.tx = m.x + m.vx * lead + this.dir * want; a.ty = m.y + m.vy * lead;
  }

  protect(a, rusher) {
    if (!rusher || rusher.eng || rusher.stun > 0) {
      // help on whoever is free and closest to the ball
      const free = this.defs.filter((d) => !d.eng && d.stun <= 0 && (d.role === "DL" || (this.blitz && d.role === "LB")));
      rusher = free.sort((u, v) => hyp(u.x - a.x, u.y - a.y) - hyp(v.x - a.x, v.y - a.y))[0];
      if (!rusher) { a.tx = a.x; a.ty = a.y; return; }
    }
    const c = this.carrier, dx = c.x - rusher.x, dy = c.y - rusher.y, d = hyp(dx, dy) || 1;
    a.tx = rusher.x + (dx / d) * 0.9; a.ty = rusher.y + (dy / d) * 0.9;
    a.want = rusher;
  }

  blockDown(a) {
    const m = this.defs.find((d) => d.man === a) || this.s;
    this.protect(a, m);
  }

  escort(a, c) {
    if (a.role === "TRAIL") { a.tx = c.x - this.goalDirOf(c) * 4; a.ty = c.y + (a.y < c.y ? -3 : 3); return; }
    if (a === this.qb && this.phase === "run" && this.carrier !== this.qb && this.t - this.runT0 < 1) { a.tx = a.x; a.ty = a.y; return; }
    const opps = this.oppsOf(a).filter((o) => !o.eng && o.stun <= 0);
    let best = null, bs = Infinity;
    for (const o of opps) {
      if (o.claimed === this.tick) continue;
      const s = hyp(o.x - a.x, o.y - a.y) + hyp(o.x - c.x, o.y - c.y) * 0.6;
      if (s < bs) { bs = s; best = o; }
    }
    if (!best) { a.tx = c.x + this.goalDirOf(c) * 3; a.ty = c.y; return; }
    best.claimed = this.tick;
    const dx = c.x - best.x, dy = c.y - best.y, d = hyp(dx, dy) || 1;
    a.tx = best.x + (dx / d) * 0.9; a.ty = best.y + (dy / d) * 0.9;
    a.want = best;
  }

  runRoute(a) {
    const R = ROUTES[a.route];
    const inward = a.y0 < MID ? 1 : -1;
    const pt = (i) => [a.x0 + this.dir * R[i][0], clamp(a.y0 + inward * R[i][1], 1, W - 1)];
    let [tx, ty] = pt(a.wp);
    if (hyp(tx - a.x, ty - a.y) < 1 && a.wp < R.length - 1) { a.wp++; [tx, ty] = pt(a.wp); }
    if (a.wp === R.length - 1 && hyp(tx - a.x, ty - a.y) < 1) {
      // past the last waypoint: keep going the same way (or sit down on a curl)
      if (a.route === "curl") { a.tx = a.x; a.ty = a.y; return; }
      const [px, py] = R.length > 1 ? pt(R.length - 2) : [a.x0, a.y0];
      tx += tx - px; ty = clamp(ty + (ty - py), 1, W - 1);
    }
    a.tx = tx; a.ty = ty;
  }

  runLane(a) {
    const gd = this.goalDirOf(a);
    const since = this.t - (this.runT0 || 0);
    if (a === this.rb && this.offCall && !this.pass && a === this.carrier) {
      if (this.offCall === "outside" && since < 0.9) { a.tx = a.x + gd * 1.5; a.ty = this.side > 0 ? W - 4 : 4; return; }
      if (this.offCall === "inside" && since < 0.35) { a.tx = this.los + gd * 2; a.ty = MID + this.side * 1.5; return; }
    }
    if (!a.laneT || this.t - a.laneT > 0.2) {
      a.laneT = this.t;
      const opps = this.oppsOf(a).filter((o) => !o.eng && o.stun <= 0);
      let best = null, bs = -Infinity;
      for (const off of [-9, -5, -2.5, 0, 2.5, 5, 9]) {
        const px = a.x + gd * 5, py = clamp(a.y + off, 1.5, W - 1.5);
        let s = -Math.abs(off) * 0.06;
        for (const o of opps) s -= Math.max(0, 4.5 - segDist(o.x, o.y, a.x, a.y, px, py));
        if (s > bs) { bs = s; best = [px, py]; }
      }
      a.lane = best;
    }
    a.tx = a.lane[0] + gd * 3; a.ty = a.lane[1];
  }

  gotBall(a) {
    // Thunder Wave and friends hit whoever ends up with the ball
    if (this.paralyze && !this.paralyzed) { this.paralyzed = a; a.slowT = 2.5; this.notes.push(`${a.p.name} is paralyzed! It may be unable to move!`); }
  }

  handoff() {
    this.carrier = this.rb; this.phase = "run"; this.runT0 = this.t;
    for (const d of this.defs) d.read = this.t + 0.3 + (1 - clamp(d.e.awr, 0, 160) / 160) * 0.7;
    this.gotBall(this.rb);
  }

  // ----- quarterback
  qbDecide() {
    const q = this.qb, r = this.r;
    if (this.t < this.readT || (this.lastLook && this.t - this.lastLook < 0.1)) return;
    this.lastLook = this.t;
    // a QB only reacts to the rush it notices; a low-AWR one keeps staring downfield
    const rushing = this.defs.some((d) => !d.eng && d.stun <= 0 && hyp(d.x - q.x, d.y - q.y) < 2.4);
    const pressure = rushing && r() < 0.35 + q.e.awr / 300;
    const cands = [this.wr1, this.wr2, ...(this.rb.route ? [this.rb] : [])].map((w) => this.openness(w));
    cands.sort((u, v) => v.score - u.score);
    const best = cands[0];
    const thresh = Math.max(0.6, 4.4 - (this.t - this.readT) * 1.2);
    // Fly makes a receiver look open to the QB: it will be up there first
    if (best.open + (best.w.aerial ? 3 : 0) > thresh) return this.throwTo(best, pressure);
    if (pressure) {
      if (q.p.spe >= 85 && r() < 0.5) return this.scramble();
      if (best.open > 1.5) return this.throwTo(best, pressure);
      if (r() < q.e.awr / 1600) return this.finish({ kind: "inc", away: true });
    }
    if (this.t > 4.4) {
      if (best.open > -1) return this.throwTo(best, pressure);
      return this.finish({ kind: "inc", away: true });
    }
  }

  ballSpeed() { return 14 + this.qb.e.arm * 0.09; }

  openness(w) {
    const q = this.qb, bs = this.ballSpeed();
    let x = w.x, y = w.y, T = 0;
    for (let i = 0; i < 2; i++) { T = hyp(x - q.x, y - q.y) / bs; x = w.x + w.vx * T; y = w.y + w.vy * T; }
    let open = Infinity;
    for (const d of this.defs) {
      if (d.eng) continue;
      const reach = d.e.vmax * Math.max(0, T - 0.25) * 0.55;
      open = Math.min(open, hyp(d.x - x, d.y - y) - reach);
    }
    const gain = (x - this.los) * this.dir;
    const want = this.offCall === "deep" ? 0.12 : 0.04;
    return { w, x, y, T, open, score: open + gain * want + (w.aerial ? 3 : 0) + (w.escape ? 1.5 : 0), gain };
  }

  throwTo(c, pressure) {
    const q = this.qb, r = this.r, g = this.g;
    const d = hyp(c.x - q.x, c.y - q.y);
    let sigma = Math.max(0.3, (d / 17) * (2.4 - q.e.arm * 0.011));
    if (g.weather === "rain") sigma *= 1.35;
    if (g.weather === "sand") sigma *= 1.2;
    if (pressure) sigma *= 1.3;
    if (q.aerial) sigma = 0.15;
    const x1 = c.x + r.gauss() * sigma, y1 = clamp(c.y + r.gauss() * sigma, -1, W + 1);
    this.ball = { x0: q.x, y0: q.y, x1, y1, T: c.T, t: 0, h: 1 + d * 0.09, target: c.w };
    this.phase = "air";
    for (const dd of this.defs) dd.read = this.t + 0.15 + (1 - clamp(dd.e.awr, 0, 160) / 160) * 0.5;
    g.stat(this.o, q.ri).pAtt++;
    this.passer = q;
  }

  scramble() {
    this.carrier = this.qb; this.phase = "run"; this.runT0 = this.t; this.scram = true;
    for (const d of this.defs) d.read = this.t + 0.2;
    this.notes.push(`${this.qb.p.name} scrambles!`);
    this.gotBall(this.qb);
  }

  hands(a) { return (a.e.awr * 0.55 + a.e.spe * 0.2 + a.e.pwr * 0.25) * (a.types.includes("flying") ? 1.12 : 1); }

  arrive() {
    const b = this.ball, r = this.r, g = this.g, wet = g.weather === "rain";
    const near = (list) => list
      .filter((a) => !a.eng && a.stun <= 0 && a !== this.qb)
      .map((a) => ({ a, d: hyp(a.x - b.x1, a.y - b.y1) }))
      .filter((o) => o.d < 1.7)
      .sort((u, v) => u.d - v.d)[0];
    const rr = near(this.offs), dd = near(this.defs);
    const inbounds = b.y1 > 0 && b.y1 < W;
    const catchIt = (who) => {
      this.carrier = who; this.phase = "run"; this.runT0 = this.t;
      who.x = b.x1; who.y = b.y1;
    };
    if (!inbounds || (!rr && !dd)) return this.finish({ kind: "inc" });
    if (rr && rr.a.aerial) return this.caught(rr.a, catchIt); // Fly: it's up there first
    if (rr && !dd) {
      const p = clamp(0.74 + rr.a.e.awr * 0.001 - rr.d * 0.14, 0.3, 0.95) * (wet ? 0.93 : 1);
      if (r() < p) return this.caught(rr.a, catchIt);
      return this.finish({ kind: "inc", drop: rr.a });
    }
    if (dd && !rr) {
      const p = clamp(0.16 + dd.a.e.awr * 0.0015 - dd.d * 0.1, 0.04, 0.45);
      if (r() < p) return this.picked(dd.a, catchIt);
      return this.finish({ kind: "inc", pbu: dd.a });
    }
    const hr = this.hands(rr.a) * (1 - rr.d / 3.4), hd = this.hands(dd.a) * (1 - dd.d / 3.4);
    const pr = hr / (hr + hd * 1.05);
    if (r() < pr * 0.82) return this.caught(rr.a, catchIt);
    if (r() < 0.42 * (hd / (hr + hd)) * (wet ? 1.2 : 1)) return this.picked(dd.a, catchIt);
    this.finish({ kind: "inc", pbu: dd.a });
  }

  caught(w, catchIt) {
    catchIt(w);
    this.receiver = w;
    for (const d of this.defs) d.read = Math.min(d.read, this.t + 0.15);
    this.g.stat(this.o, this.passer.ri).pCmp++;
    this.gotBall(w);
  }

  picked(d, catchIt) {
    catchIt(d);
    this.intBy = d;
    for (const o of this.offs) o.read = this.t + 0.3;
    for (const o of this.defs) o.read = Infinity;
    this.notes.push(`INTERCEPTED by ${d.p.name}!`);
  }

  // ----- blocks
  engage(dt) {
    this.tick = (this.tick || 0) + 1;
    const r = this.r;
    for (const a of this.agents) {
      if (this.phase === "loose") break;
      if (a.eng || a.stun > 0 || !a.want || a.want.eng || a.want.stun > 0 || a.want === this.carrier) continue;
      if (a.want.beat > this.t) continue; // it just won its block: nobody gets hands on it for a moment
      if (hyp(a.x - a.want.x, a.y - a.want.y) < 1.15) {
        a.eng = a.want; a.want.eng = a;
        this.engs.push([a, a.want]);
      }
    }
    for (let i = this.engs.length - 1; i >= 0; i--) {
      const [b, d] = this.engs[i];
      if (b.eng !== d) { this.engs.splice(i, 1); continue; }
      b.engT += dt; d.engT += dt;
      const eb = typeEff(b.types, d.types), ed = typeEff(d.types, b.types);
      const ratio = (rushPow(d) / blockPow(b)) * Math.pow(Math.max(ed, 0.33) / Math.max(eb, 0.33), 0.25);
      const c = this.carrier;
      let ux = c.x - d.x, uy = c.y - d.y; const un = hyp(ux, uy) || 1; ux /= un; uy /= un;
      const sp = 1.6 * (ratio / (1 + ratio)) - 0.45;
      d.x += ux * sp * dt; d.y += uy * sp * dt;
      b.x = d.x + ux * 0.9; b.y = d.y + uy * 0.9;
      b.vx = d.vx = ux * sp; b.vy = d.vy = uy * sp;
      const release = (stunned, t) => { b.eng = d.eng = null; b.want = null; stunned.stun = t; this.engs.splice(i, 1); };
      // a blocker whose type cannot touch the rusher (Normal on Ghost, Electric on Ground) can't hold it
      if (eb === 0 && r() < dt * 3) { release(b, 0.5); if (!this.immuneNote) { this.immuneNote = 1; this.notes.push(`${d.p.name} slips ${b.p.name}'s block — it doesn't affect ${d.p.name}!`); } continue; }
      // a line block at the snap holds longer than a block in space
      const line = b.role === "OL" && this.t < 2.5;
      // and a return team's block in open field barely holds at all
      const shed = line ? (this.pass ? 0.85 : 0.55) : this.ret ? 1.2 : 0.8;
      // ratio^1.4, not ratio²: a squared edge made a stronger line win almost every snap
      const edge = Math.pow(ratio, 1.4);
      if (r() < dt * shed * edge) { release(b, 0.45); if (this.phase === "drop") d.beat = this.t + 1.2; continue; }
      if (r() < dt * 0.05 / edge) { release(d, 0.9); continue; }
      if (c !== this.qb && (b.engT > 1.6 || !line) && r() < dt * (this.ret ? 1.1 : 0.7)) release(b, 0.2);
    }
  }

  // ----- tackles
  contacts() {
    const c = this.carrier, r = this.r, g = this.g;
    if (this.phase === "air" || this.phase === "loose" || this.phase === "kick") return;
    for (const d of this.oppsOf(c)) {
      if (d.stun > 0) continue;
      const dist = hyp(d.x - c.x, d.y - c.y);
      if (dist > (d.eng ? 0.8 : 1.05)) continue;
      if (d.eng && (this.r() > 0.5 || c === this.qb && this.phase === "drop")) continue;
      if (c.escape > 0) {
        // Dig, Fly, Teleport, Phantom Force: not there to be hit
        c.escape--; d.stun = 0.8;
        this.notes.push(`${d.p.name}'s tackle missed — ${c.p.name} was out of reach!`);
        continue;
      }
      // The hitter's type against the ball carrier's, once. (Counting the carrier's
      // type against the hitter as well squared every matchup.)
      const e1 = typeEff(d.types, c.types);
      let hit = 1;
      if (d.heavy === "low") hit = clamp(0.8 + 0.25 * Math.log2(c.p.w / 10), 0.8, 2.2); // Low Kick: the heavier they are
      else if (d.heavy) hit = d.heavy;
      const tp = tackPow(d) * effMult(e1) * hit, bp = breakPow(c) * (1 + 0.12 * clamp(hyp(c.vx, c.vy) / c.e.vmax, 0, 1));
      const p = sig(1.8 * Math.log(tp / bp) + 1.2);
      if (r() < p) {
        const note = effNote(e1, c.p.name);
        if (note) this.notes.push(note);
        if (this.toxic) this.poisoned = c;
        // fumble?
        let fp = 0.011 * (g.weather === "rain" ? 2 : 1) * (e1 >= 2 ? 1.8 : 1) * clamp(tp / bp, 0.5, 2) * (d.heavy ? 3 : 1);
        if (c.tm !== this.o || this.ret) fp = 0;
        if (r() < fp) {
          g.stat(d.tm, d.ri).ff++;
          return this.loose(c, d);
        }
        return this.finish({ kind: "tackle", x: c.x + this.goalDirOf(c) * 0.4, y: c.y, by: d });
      }
      d.stun = 0.75; c.slow = 0.7; c.tried++;
      g.stat(c.tm, c.ri).brk++;
      const note = e1 <= 0.5 ? effNote(e1, c.p.name) : null;
      this.notes.push(`${c.p.name} breaks ${d.p.name}'s tackle!${note ? " " + note : ""}`);
    }
  }

  // Every body is the same size: height is drawn, not simulated. Without this
  // a runner could slide straight through anyone who failed a tackle roll.
  separate() {
    const A = this.agents, R = BODY;
    for (let i = 0; i < A.length; i++) {
      for (let j = i + 1; j < A.length; j++) {
        const a = A[i], b = A[j];
        if (a.eng === b) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = hyp(dx, dy);
        if (d >= R) continue;
        // a block anchors both players in it; the free one gives way
        const fa = a.eng ? 0 : 1, fb = b.eng ? 0 : 1, tot = fa + fb;
        if (!tot) continue;
        const ux = d ? dx / d : 1, uy = d ? dy / d : 0, o = R - d;
        a.x -= (ux * o * fa) / tot; a.y -= (uy * o * fa) / tot;
        b.x += (ux * o * fb) / tot; b.y += (uy * o * fb) / tot;
      }
    }
  }

  // The ball squirts out and bounces; whoever reaches it first has it.
  loose(c, by) {
    const r = this.r, ang = r() * Math.PI * 2, dist = 2 + r() * 4;
    this.fumble = { carrier: c, by };
    this.ball = { x0: c.x, y0: c.y, x1: c.x + Math.cos(ang) * dist, y1: clamp(c.y + Math.sin(ang) * dist, 0.5, W - 0.5), T: 0.9, t: 0, h: 1.2, bounce: true };
    this.phase = "loose";
    for (const [b, d] of this.engs) { b.eng = d.eng = null; }
    this.engs = [];
    for (const a of this.agents) a.want = null; // nobody is blocking any more
    c.stun = 0.5;
  }

  recover() {
    const b = this.ball;
    let best = null, bd = Infinity;
    for (const a of this.agents) {
      const d = hyp(a.x - b.x1, a.y - b.y1) + (a.stun > 0 ? 2 : 0);
      if (d < bd) { bd = d; best = a; }
    }
    this.carrier = this.fumble.carrier;
    this.finish({ kind: this.fumble.onside ? "onside" : "fumble", x: b.x1, y: b.y1, by: this.fumble.by, lost: best.tm !== this.o, rec: best });
  }

  bounds() {
    const c = this.carrier, gd = this.goalDirOf(c);
    if (this.phase === "drop" || this.phase === "handoff" || this.phase === "run") {
      if ((gd > 0 && c.x >= 100) || (gd < 0 && c.x <= 0)) return this.finish({ kind: "td", x: c.x });
      if (c.y < 0 || c.y > W) return this.finish({ kind: "oob", x: c.x, y: clamp(c.y, 0, W) });
    }
  }

  finish(res) {
    this.done = true;
    this.result = { ...res, carrier: this.carrier };
  }
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return hyp(px - ax - t * dx, py - ay - t * dy);
}

export function fgProb(arm, dist, weather) {
  const k = 0.022 - arm * 0.0001;
  const wet = weather === "rain" || weather === "snow" ? 0.07 : 0;
  if (dist > 32 + arm * 0.25) return 0.02;
  return clamp(0.99 - Math.max(0, dist - 20) * Math.max(0.006, k) - wet, 0.02, 0.99);
}

// ---------------------------------------------------------------------------
// The game
// ---------------------------------------------------------------------------

export const blankStat = () => ({ pAtt: 0, pCmp: 0, pYds: 0, pTD: 0, int: 0, rAtt: 0, rYds: 0, rTD: 0, rec: 0, recYds: 0, recTD: 0, tkl: 0, sack: 0, defInt: 0, ff: 0, brk: 0, kr: 0, krYds: 0, krTD: 0, snaps: 0, moves: 0 });

export class Game {
  constructor(home, away, { weather = "clear", seed = Date.now(), record = false } = {}) {
    this.teams = [home, away];
    this.weather = weather;
    this.seed = seed;
    this.r = rng(seed);
    this.record = record;
    this.score = [0, 0];
    this.qtr = 1; this.clock = QLEN;
    this.sta = [home.pks.map(() => 1), away.pks.map(() => 1)];
    this.stats = [home.pks.map(blankStat), away.pks.map(blankStat)];
    this.used = [new Set(), new Set()]; // whose signature move is spent
    this.log = [];
    this.play = null;
    this.phase = "snap";
    this.ot = 0; this.otPoss = 0;
    this.kickoffSetup(1, "Opening kickoff");
  }

  stat(tm, ri) { return this.stats[tm][ri]; }
  dir(poss = this.poss) { return poss === 0 ? 1 : -1; }
  ytg() { return this.dir() > 0 ? 100 - this.ballX : this.ballX; }
  spotOwn(poss, yd) { return poss === 0 ? yd : 100 - yd; }

  say(text, big = false, team = this.poss) {
    this.log.push({ q: this.qtr, clock: Math.max(0, Math.round(this.clock)), text, big, team });
  }

  /** What the next snap is: a kickoff, a try after a touchdown, or a down. */
  special() { return this.kickPending ? "kickoff" : this.conv ? "conv" : null; }

  newSeries(poss, ballX) {
    if (poss !== this.poss) for (const s of this.sta) for (let i = 0; i < s.length; i++) s[i] = Math.min(1, s[i] + 0.05);
    this.poss = poss; this.ballX = clamp(ballX, 1, 99); this.down = 1;
    this.toGo = Math.min(10, this.ytg());
    this.kickPending = false; this.conv = null;
  }

  /** The kicking team lines up at its own 35 (its 20 after a safety); the kick itself is a live play. */
  kickoffSetup(recv, why, fromOwn = 35) {
    if (this.ot) return this.otStart(recv);
    const kicker = 1 - recv;
    this.poss = kicker; this.ballX = this.spotOwn(kicker, fromOwn);
    this.kickPending = true; this.kickWhy = why; this.conv = null;
    this.phase = "snap";
  }

  /** Seven on the field for this snap, per side. */
  lineups() {
    const o = this.poss, d = 1 - o;
    return { off: lineupFor(this.teams[o], this.sta[o], "off"), def: lineupFor(this.teams[d], this.sta[d], "def") };
  }

  /** Moves the team can still use this snap with this call (Pokémon on the field, move unspent). */
  movesFor(tm, side, call) {
    const lu = this.lu || this.lineups();
    const team = this.teams[tm], out = [];
    // a kickoff, punt or field goal is no time for a move
    if (["punt", "fg", "pat", "kickoff", "onside"].includes(call) || this.kickPending) return out;
    const field = tm === this.poss ? lu.off : lu.def;
    for (const ri of field) {
      if (this.used[tm].has(ri)) continue;
      const m = moveFor(team.pks[ri]);
      if (fits(m, side, call)) out.push({ ri, p: team.pks[ri], move: m });
    }
    return out;
  }

  begin(offCall, defCall, moves = {}) {
    this.lu = this.lineups();
    this.play = new Play(this, offCall, defCall, moves);
    this.phase = "play";
    return this.play;
  }

  step(dt) {
    if (this.phase !== "play") return;
    this.play.step(dt);
    if (this.play.done) this.resolve();
  }

  /** Play a whole game with no one watching. */
  simToEnd() {
    let guard = 0;
    while (this.phase !== "final" && guard++ < 500) {
      if (this.phase === "snap") {
        const off = aiOffense(this), def = aiDefense(this);
        this.begin(off, def, aiMoves(this, off, def));
      }
      while (this.phase === "play") this.step(1 / 20);
    }
    return this;
  }

  resolve() {
    const P = this.play, res = P.result, o = P.o, d = 1 - o, dir = P.dir;
    this.phase = "snap";
    const name = (a) => a.p.name;
    const S = (a) => this.stat(a.tm, a.ri);

    // stamina: whoever played pays for it; the bench rests
    const played = [new Set(), new Set()];
    for (const a of P.agents) {
      played[a.tm].add(a.ri);
      S(a).snaps++;
      const hpF = 0.55 + a.p.hp / 140;
      let drain = (a.dist * 0.0016 + a.engT * 0.01) / hpF;
      if (weatherChip(a.p, this.weather)) drain += 0.012;
      this.sta[a.tm][a.ri] = clamp(this.sta[a.tm][a.ri] - drain + 0.015, 0.2, 1);
    }
    for (let tm = 0; tm < 2; tm++) this.sta[tm].forEach((v, ri) => { if (!played[tm].has(ri)) this.sta[tm][ri] = Math.min(1, v + 0.04); });
    if (P.poisoned) {
      const c = P.poisoned;
      this.sta[c.tm][c.ri] = Math.max(0.2, this.sta[c.tm][c.ri] - 0.33);
    }
    for (const u of P.used) this.stat(u.tm, u.ri).moves++;

    const notes = P.notes.slice();
    const withNotes = (text) => { for (const n of notes) if (!text.includes(n)) text += " " + n; return text; };

    if (P.ret) return this.resolveReturn(P, res, withNotes);
    if (P.offCall === "fg" || P.offCall === "pat") return this.resolveKick(P);

    let clockRuns = false, text = "", big = false;
    let nextPoss = o, nextX = this.ballX, scored = false, changed = false, firstDown = false;
    const c = res.carrier;
    const gain = Math.round(((res.x !== undefined ? res.x : this.ballX) - P.los) * dir);
    const caught = !!P.receiver;
    const qb = P.qb;
    const conv = this.conv;

    if (res.kind === "inc") {
      if (res.away) text = `${name(qb)} throws it away.`;
      else if (res.pbu) text = `${name(qb)}'s pass to ${name(P.ball.target)} is broken up by ${name(res.pbu)}.`;
      else if (res.drop) text = `${name(res.drop)} drops it!`;
      else text = `${name(qb)}'s pass for ${name(P.ball.target)} falls incomplete.`;
      if (res.away && !P.passer) S(qb).pAtt++;
      this.down++;
    } else if (P.intBy) {
      const t = P.intBy;
      S(qb).int++; S(t).defInt++;
      if (conv) { text = `INTERCEPTED! ${name(t)} picks off the two-point try.`; return this.endConv(withNotes(text), false); }
      if (res.kind === "td") {
        this.score[d] += 6;
        text = `PICK SIX! ${name(t)} intercepts ${name(qb)} and takes it to the house!`; big = true;
        this.clock -= P.t; this.say(withNotes(text), big, d);
        return this.touchdown(d);
      }
      let x = res.x;
      const own = (d === 0 ? x : 100 - x);
      if (own <= 0) x = this.spotOwn(d, 20);
      text = `INTERCEPTED! ${name(t)} picks off ${name(qb)}${res.by ? ` and is brought down by ${name(res.by)}` : ""}.`; big = true;
      nextPoss = d; nextX = x; changed = true;
    } else {
      // the ball carrier finished the play
      const sack = c === qb && !P.scram && P.phase === "drop" && gain <= 0;
      if (sack) {
        text = `SACK! ${name(res.by)} drops ${name(qb)}${gain < 0 ? ` for a loss of ${-gain}` : ""}.`; big = true;
        S(res.by).sack++; S(res.by).tkl++;
      } else {
        if (caught) {
          S(qb).pYds += gain; S(c).rec++; S(c).recYds += gain;
          text = `${name(qb)} to ${name(c)}, ${gain === 0 ? "no gain" : `${gain > 0 ? "" : "loss of "}${Math.abs(gain)}${Math.abs(gain) === 1 ? " yard" : " yards"}`}`;
        } else {
          S(c).rAtt++; S(c).rYds += gain;
          const how = P.scram ? "scrambles" : P.offCall === "outside" ? "runs outside" : "runs up the middle";
          text = `${name(c)} ${how} for ${gain === 0 ? "no gain" : gain > 0 ? gain + (gain === 1 ? " yard" : " yards") : "a loss of " + -gain}`;
        }
        if (res.kind === "tackle" || res.kind === "fumble") { S(res.by).tkl++; text += ` (${name(res.by)})`; }
        if (res.kind === "oob") text += ", out of bounds";
        text += ".";
        clockRuns = res.kind === "tackle";
      }
      const spot = res.x;
      if (res.kind === "td") {
        if (caught) { S(qb).pTD++; S(c).recTD++; } else S(c).rTD++;
        if (conv) { this.score[o] += 2; return this.endConv(withNotes(text.replace(/\.$/, "") + " — the two-point try is GOOD!"), true); }
        this.score[o] += 6; scored = true; big = true;
        text = text.replace(/\.$/, "") + " — TOUCHDOWN!";
      } else if (conv) {
        return this.endConv(withNotes(text + " The two-point try fails."), false);
      } else if ((dir > 0 && spot <= 0) || (dir < 0 && spot >= 100)) {
        this.score[d] += 2;
        text += " SAFETY!";
        this.clock -= P.t; this.say(withNotes(text), true, o);
        this.kickoffSetup(d, "Free kick after the safety", 20);
        return this.checkClock();
      } else if (res.kind === "fumble") {
        text += ` FUMBLE! ${res.lost ? `${name(res.rec)} recovers for ${this.teams[d].name}!` : `${res.rec === c ? name(c) : name(res.rec)} falls on it.`}`; big = true;
        if (res.lost) { nextPoss = d; nextX = spot; changed = true; }
      }
      if (!scored && !changed) {
        this.ballX = clamp(spot, 0.5, 99.5);
        if (gain >= this.toGo) { firstDown = true; this.down = 1; this.toGo = Math.min(10, this.ytg()); }
        else { this.down++; this.toGo -= gain; }
      }
    }

    text = withNotes(text);
    if (!conv) this.clock -= Math.max(3, Math.round(P.t)) + (clockRuns ? 18 : 0);
    if (conv) return this.endConv(text + " The two-point try fails.", false);
    if (scored) { this.say(text, true, o); return this.touchdown(o); }
    if (changed) { this.say(text, big, o); return this.endPossession(nextPoss, nextX, "turnover"); }
    if (this.down > 4) {
      this.say(text + ` Turnover on downs.`, true, o);
      return this.endPossession(d, this.ballX, "downs");
    }
    if (firstDown && res.kind !== "inc") text += " First down!";
    this.say(text, big, o);
    this.checkClock();
  }

  /** After six points: the scoring team tries for one or two from the 2-yard line. */
  touchdown(tm) {
    this.poss = tm;
    this.ballX = this.spotOwn(tm, 98);
    this.down = 1; this.toGo = 2;
    this.conv = { tm };
    this.kickPending = false;
    this.phase = "snap";
  }

  endConv(text, good) {
    const tm = this.conv.tm;
    this.say(text, good, tm);
    this.conv = null;
    this.endPossession(1 - tm, null, "score");
  }

  resolveKick(P) {
    const k = P.kickRes, o = P.o, d = 1 - o;
    if (k.kind === "pat") {
      if (k.good) this.score[o] += 1;
      return this.endConv(`${k.kicker.name} ${k.good ? "makes" : "misses"} the extra point${k.good ? "." : "!"}`, k.good);
    }
    this.clock -= 5;
    if (k.good) {
      this.score[o] += 3;
      this.say(`${k.kicker.name}'s ${k.dist}-yard field goal is GOOD.`, true, o);
      return this.endPossession(d, null, "score");
    }
    this.say(`${k.kicker.name}'s ${k.dist}-yard field goal is no good.`, false, o);
    return this.endPossession(d, this.ballX, "turnover");
  }

  resolveReturn(P, res, withNotes) {
    const o = P.o, d = 1 - o, rt = P.returner, what = P.offCall === "punt" ? `${P.kickDist}-yard punt` : `${this.kickWhy || "Kickoff"}`;
    const S = (a) => this.stat(a.tm, a.ri);
    this.clock -= P.offCall === "punt" ? Math.max(5, Math.round(P.t)) : 0;
    if (res.kind === "onside") {
      const ours = !res.lost;
      this.say(withNotes(`ONSIDE KICK! ${res.rec.p.name} recovers for ${this.teams[ours ? o : d].name}!`), true, ours ? o : d);
      this.newSeries(ours ? o : d, res.x);
      return this.checkClock();
    }
    if (res.kind === "fair") {
      this.say(`${what} — fair catch by ${rt.p.name} at the ${Math.round(d === 0 ? res.x : 100 - res.x)}.`, false, d);
      this.newSeries(d, res.x);
      return this.checkClock();
    }
    if (res.kind === "touchback") {
      this.say(`${what} — touchback.`, false, d);
      this.newSeries(d, this.spotOwn(d, P.offCall === "punt" ? 20 : 25));
      return this.checkClock();
    }
    const yds = Math.round((res.x - P.ball.x1) * -P.dir);
    S(rt).kr++; S(rt).krYds += yds;
    if (res.kind === "td") {
      this.score[d] += 6; S(rt).krTD++;
      this.say(withNotes(`${what}… ${rt.p.name} takes it ALL THE WAY BACK! TOUCHDOWN!`), true, d);
      return this.touchdown(d);
    }
    const own = Math.round(d === 0 ? res.x : 100 - res.x);
    const by = res.by ? ` (${res.by.p.name})` : res.kind === "oob" ? ", out of bounds" : "";
    if (res.by) S(res.by).tkl++;
    this.say(withNotes(`${what} — ${rt.p.name} returns it ${yds} to the ${own <= 50 ? own : 100 - own}${by}.`), yds >= 30, d);
    if (own <= 0) { this.newSeries(d, this.spotOwn(d, 20)); return this.checkClock(); }
    this.newSeries(d, res.x);
    this.checkClock();
  }

  endPossession(nextPoss, nextX, why) {
    if (this.ot) {
      this.otPoss++;
      if (this.otPoss % 2 === 0 && this.score[0] !== this.score[1]) return this.final();
      if (this.otPoss >= 8) return this.final();
      if (this.otPoss % 2 === 0) { this.ot++; this.say(`Overtime period ${this.ot}.`, true); }
      return this.otStart(nextPoss);
    }
    if (why === "score") { this.phase = "snap"; if (!this.checkClock(true)) this.kickoffSetup(nextPoss, "Kickoff"); return; }
    let x = nextX;
    if (nextPoss === 0 ? x <= 0 : x >= 100) x = this.spotOwn(nextPoss, 20);
    this.newSeries(nextPoss, x);
    this.checkClock();
  }

  otStart(poss = 0) {
    this.newSeries(poss, this.spotOwn(poss, 75));
    this.poss = poss;
    this.phase = "snap";
    this.say(`${this.teams[poss].name} ball at the 25.`, false, poss);
  }

  /** Returns true when the clock change handled the next state itself. */
  checkClock() {
    this.phase = "snap";
    if (this.ot || this.clock > 0 || this.conv) return false;
    if (this.qtr === 2) {
      this.qtr = 3; this.clock = QLEN;
      for (const s of this.sta) for (let i = 0; i < s.length; i++) s[i] = Math.min(1, s[i] + 0.35);
      this.say("Halftime.", true);
      this.kickoffSetup(0, "Second-half kickoff");
      return true;
    }
    if (this.qtr === 4) {
      if (this.score[0] !== this.score[1]) { this.final(); return true; }
      this.ot = 1; this.otPoss = 0; this.clock = 0;
      this.say("Tied at the end of regulation — OVERTIME. Each team gets the ball at the 25.", true);
      this.otStart(this.r() < 0.5 ? 0 : 1);
      return true;
    }
    this.qtr++; this.clock = QLEN;
    this.say(`End of quarter ${this.qtr - 1}.`);
    return false;
  }

  final() {
    this.phase = "final";
    this.kickPending = false; this.conv = null;
    const [h, a] = this.score;
    this.say(h === a ? `Final: tied ${h}–${a}.` : `Final: ${this.teams[h > a ? 0 : 1].name} win ${Math.max(h, a)}–${Math.min(h, a)}.`, true);
  }

  /** How much each Pokémon did, the same yardstick the MVP and season XP use. */
  impact(tm, ri) {
    const s = this.stats[tm][ri];
    return s.pYds * 0.04 + s.pTD * 4 - s.int * 3 + s.rYds * 0.1 + s.rTD * 6 + s.recYds * 0.1 + s.recTD * 6 +
      s.tkl + s.sack * 3 + s.defInt * 5 + s.ff * 3 + s.brk * 0.5 + s.krYds * 0.05 + s.krTD * 6;
  }

  mvp() {
    let best = null, bs = -Infinity;
    this.stats.forEach((list, tm) => list.forEach((s, ri) => {
      const v = this.impact(tm, ri) + (this.score[tm] > this.score[1 - tm] ? 2 : 0);
      if (v > bs) { bs = v; best = { tm, ri, p: this.teams[tm].pks[ri] }; }
    }));
    return best;
  }

  situation() {
    return { poss: this.poss, down: this.down, toGo: this.toGo, ytg: this.ytg(), qtr: this.qtr, clock: this.clock, ot: this.ot };
  }
}

// ---------------------------------------------------------------------------
// Coaches
// ---------------------------------------------------------------------------

export function fgChance(g) {
  const t = g.teams[g.poss], K = t.pks[t.K];
  return fgProb(effStats(K, g.weather, 1).arm, Math.round(g.ytg() + 17), g.weather);
}

/** After a touchdown, with the 6 already on the board: go for two? (a short chart) */
export function goForTwo(g) {
  const diff = g.score[g.poss] - g.score[1 - g.poss];
  const late = g.qtr >= 4 || g.ot;
  return late && [-10, -9, -5, -2, 1, 5].includes(diff);
}

export function aiOffense(g) {
  const r = g.r, t = g.teams[g.poss], lead = g.score[g.poss] - g.score[1 - g.poss];
  const late = g.qtr >= 4 && g.clock < 150 && !g.ot;
  if (g.kickPending) return late && lead < 0 && lead >= -8 && g.clock < 120 ? "onside" : "kickoff";
  if (g.conv) return goForTwo(g) ? (r() < 0.5 ? "short" : "inside") : "pat";
  const pFG = fgChance(g);
  if (!g.ot && (g.qtr === 2 || g.qtr === 4) && g.clock <= 12 && pFG >= 0.3 && (g.qtr === 2 || (lead >= -3 && lead <= 0))) return "fg";
  if (g.down === 4) {
    if (g.ot) return pFG >= 0.35 && !(g.otPoss % 2 === 1 && lead < -3) ? "fg" : g.toGo <= 2 ? "inside" : "short";
    if (late && lead < 0 && !(lead >= -3 && pFG >= 0.45)) return g.toGo > 8 ? "deep" : "short";
    if (pFG >= 0.45) return "fg";
    if (g.toGo <= 1 && g.ytg() <= 60) return "inside";
    return "punt";
  }
  const qb = ratings(t.pks[t.off[0]]), rb = ratings(t.pks[t.off[1]]);
  let pPass = 0.45 + (g.toGo - 6) * 0.035 + (fitFor("QB", t.pks[t.off[0]]) - fitFor("RB", t.pks[t.off[1]])) / 300;
  if (late && lead < 0) pPass += 0.3;
  if (late && lead > 0) pPass -= 0.3;
  if (r() < clamp(pPass, 0.15, 0.88)) return g.toGo > 12 || r() < 0.3 ? "deep" : "short";
  return r() < (rb.SPD > rb.PWR + 10 ? 0.6 : 0.35) ? "outside" : "inside";
}

export function aiDefense(g) {
  const r = g.r, lead = g.score[1 - g.poss] - g.score[g.poss];
  if (g.special()) return "base";
  if ((g.qtr >= 4 && g.clock < 120 && lead > 0 && lead <= 8) || g.toGo >= 15) return r() < 0.6 ? "prevent" : "base";
  if (g.down === 3 && g.toGo >= 6) return r() < 0.3 ? "blitz" : "base";
  return r() < 0.15 ? "blitz" : "base";
}

/** When a computer coach spends a move: big downs, the red zone, a close fourth quarter. */
export function aiMove(g, tm, side, call) {
  const opts = g.movesFor(tm, side, call);
  if (!opts.length) return null;
  const close = Math.abs(g.score[0] - g.score[1]) <= 8 && (g.qtr >= 4 || g.ot);
  let p = 0.07;
  if (g.down >= 3) p += 0.15;
  if (g.ytg() <= 20) p += 0.12;
  if (close) p += 0.15;
  if (g.conv) p += 0.3;
  if (g.r() >= p) return null;
  // the one that suits the call: a burst or an escape is wasted on someone who won't touch the ball
  const role = (ri) => (side === "off" ? g.teams[tm].offR : g.teams[tm].defR)[ri] || "";
  const pass = call === "short" || call === "deep";
  const carries = (ri) => (pass ? ["WR", "RB", "QB"] : ["RB"]).includes(OFF_ROLES[g.lu.off.indexOf(ri)] || role(ri));
  const score = (o) => {
    const e = o.move.eff;
    if (e === "splash") return -10;
    if (side === "off" && (e === "escape" || e === "burst") && !carries(o.ri)) return -5;
    return (e === "aerial" || e === "wall" ? 2 : 0) + g.r();
  };
  const best = opts.sort((a, b) => score(b) - score(a))[0];
  return score(best) < 0 ? null : best.ri;
}

export function aiMoves(g, off, def) {
  const o = g.poss;
  g.lu = g.lineups();
  return { off: aiMove(g, o, "off", off), def: aiMove(g, 1 - o, "def", off) };
}

/** Head-to-head odds. Calls back between chunks so a page stays responsive. */
export function simSeries(home, away, n, weather, onProgress) {
  return new Promise((resolve) => {
    const out = { w: 0, l: 0, t: 0, pf: 0, pa: 0, n: 0 };
    let i = 0;
    const chunk = () => {
      const end = Math.min(n, i + 8);
      for (; i < end; i++) {
        const w = weather === "random" ? pickWeather(Math.random) : weather;
        const g = new Game(home, away, { weather: w, seed: (Math.random() * 2 ** 31) | 0 }).simToEnd();
        const [a, b] = g.score;
        out.pf += a; out.pa += b; out.n++;
        if (a > b) out.w++; else if (a < b) out.l++; else out.t++;
      }
      onProgress && onProgress({ ...out });
      if (i < n) setTimeout(chunk, 0); else resolve(out);
    };
    chunk();
  });
}

export function pickWeather(r) {
  const x = r();
  return x < 0.4 ? "clear" : x < 0.55 ? "sun" : x < 0.72 ? "rain" : x < 0.87 ? "sand" : "snow";
}
