// Poké Bowl engine — 7-on-7 American football where every number a player has
// comes from its base stats. Headless and seeded: the app draws it, and the
// "who wins?" odds run the same code a few hundred times with no canvas.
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
//   STA = HP           how fast stamina drains (everyone plays both ways)
// Weight scales every collision. Type matchups multiply every collision too:
// a Water tackler on a Fire runner hits "super effectively".

import { DEX, CHART } from "./dex.js";

export const BY_ID = new Map(DEX.map((p) => [p.id, p]));
export const W = 53.33;
export const MID = W / 2;
export const QLEN = 360; // seconds per quarter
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

export const massF = (p) => clamp(1 + 0.12 * Math.log2(p.w / 60), 0.6, 1.35);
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
// Softened so a 2× matchup is a real edge (×1.41), not an automatic win: it
// stacks with weight and stats in every collision, and at full strength Rock
// beat Fire 40 games out of 40.
const effMult = (e) => Math.pow(Math.max(e, 0.33), 0.5);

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
    // 15 Speed → 6 yd/s, 150 → 10 yd/s: about the gap between a lineman and a
    // track-star receiver, so speed decides footraces without deciding games.
    vmax: (5.6 + spe * 0.03) * fs,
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
// Teams: seven Pokémon, each with an offensive and a defensive position, picked
// by trying every assignment (7! = 5040) and keeping the best total fit.
// ---------------------------------------------------------------------------

export const OFF_ROLES = ["QB", "RB", "WR", "WR", "OL", "OL", "OL"];
export const DEF_ROLES = ["DL", "DL", "DL", "LB", "CB", "CB", "S"];
export const FIT = {
  QB: (r) => r.ARM * 0.6 + r.AWR * 0.25 + r.SPD * 0.15,
  RB: (r) => r.SPD * 0.45 + r.PWR * 0.3 + r.TGH * 0.25,
  WR: (r) => r.SPD * 0.6 + r.AWR * 0.4,
  OL: (r, p) => (r.TGH * 0.65 + r.PWR * 0.35) * massF(p),
  DL: (r, p) => (r.PWR * 0.55 + r.TGH * 0.25 + r.SPD * 0.2) * massF(p),
  LB: (r) => r.PWR * 0.35 + r.SPD * 0.35 + r.AWR * 0.3,
  CB: (r) => r.SPD * 0.6 + r.AWR * 0.4,
  S: (r) => r.SPD * 0.4 + r.AWR * 0.4 + r.PWR * 0.2,
};
const ROLE_W = { QB: 1.6, RB: 1.2, WR: 1.1, OL: 1, DL: 1.1, LB: 1, CB: 1.05, S: 1 };
export const ROLE_NAME = {
  QB: "Quarterback", RB: "Running back", WR: "Receiver", OL: "Lineman",
  DL: "D-line", LB: "Linebacker", CB: "Cornerback", S: "Safety",
};

function perms(n) {
  const out = [], a = [...Array(n).keys()];
  const go = (k) => {
    if (k === n) { out.push(a.slice()); return; }
    for (let i = k; i < n; i++) { [a[k], a[i]] = [a[i], a[k]]; go(k + 1); [a[k], a[i]] = [a[i], a[k]]; }
  };
  go(0);
  return out;
}
const PERMS7 = perms(7);

function bestAssign(pks, roles) {
  const fit = roles.map((role) => pks.map((p) => FIT[role](ratings(p), p) * ROLE_W[role]));
  let best = -1, arg = null;
  for (const perm of PERMS7) {
    let s = 0;
    for (let i = 0; i < 7; i++) s += fit[i][perm[i]];
    if (s > best) { best = s; arg = perm; }
  }
  return arg; // arg[slot] = roster index
}

export function makeTeam(name, ids, color) {
  const pks = ids.map((id) => BY_ID.get(id));
  const off = bestAssign(pks, OFF_ROLES);
  const def = bestAssign(pks, DEF_ROLES);
  let K = 0;
  pks.forEach((p, i) => { if (p.spa > pks[K].spa) K = i; });
  const offR = {}, defR = {};
  off.forEach((ri, s) => (offR[ri] = OFF_ROLES[s]));
  def.forEach((ri, s) => (defR[ri] = DEF_ROLES[s]));
  return { name, color, ids, pks, off, def, K, offR, defR };
}

/** Team strength 0–100-ish per unit, for the setup screen. */
export function teamGrades(t) {
  const avg = (slots, roles) => slots.reduce((s, ri, i) => s + FIT[roles[i]](ratings(t.pks[ri]), t.pks[ri]), 0) / slots.length;
  return {
    pass: Math.round(FIT.QB(ratings(t.pks[t.off[0]])) * 0.5 + (FIT.WR(ratings(t.pks[t.off[2]])) + FIT.WR(ratings(t.pks[t.off[3]]))) * 0.25),
    run: Math.round(FIT.RB(ratings(t.pks[t.off[1]])) * 0.6 + avg(t.off.slice(4), ["OL", "OL", "OL"]) * 0.4),
    def: Math.round(avg(t.def, DEF_ROLES)),
  };
}

// ---------------------------------------------------------------------------
// Contact
// ---------------------------------------------------------------------------

const tackPow = (d, c) => (0.65 * d.e.pwr + 0.2 * d.e.tgh + 0.15 * d.e.spe) * d.e.m;
const breakPow = (c) => (0.45 * c.e.tgh + 0.35 * c.e.pwr + 0.2 * c.e.spe) * c.e.m;
const blockPow = (b) => (0.65 * b.e.tgh + 0.35 * b.e.pwr) * b.e.m;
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

export class Play {
  constructor(g, offCall, defCall) {
    this.g = g; this.r = g.r; this.t = 0; this.done = false; this.result = null;
    this.offCall = offCall; this.defCall = defCall;
    this.o = g.poss; this.dir = g.dir(); this.los = g.ballX;
    this.notes = []; this.ball = null; this.agents = []; this.engs = [];
    this.kick = offCall === "punt" || offCall === "fg";
    this.build();
    if (this.kick) this.setupKick();
  }

  fx(fwd) { return this.los + this.dir * fwd; }

  build() {
    const g = this.g, o = this.o, d = 1 - o;
    const add = (tm, ri, role, fwd, y) => {
      const p = g.teams[tm].pks[ri];
      const a = { tm, ri, p, role, x: this.fx(fwd), y, vx: 0, vy: 0, stun: 0, eng: null, dist: 0, engT: 0,
        e: effStats(p, g.weather, g.sta[tm][ri]), read: Infinity, tried: 0 };
      this.agents.push(a);
      return a;
    };
    const T = g.teams[o], D = g.teams[d];
    const ys = { WR: [5, W - 5], OL: [MID - 2, MID, MID + 2], DL: [MID - 2.6, MID, MID + 2.6], CB: [5, W - 5] };
    let wr = 0, ol = 0, dl = 0, cb = 0;
    T.off.forEach((ri, s) => {
      const role = OFF_ROLES[s];
      if (role === "QB") this.qb = add(o, ri, role, -4.5, MID);
      if (role === "RB") this.rb = add(o, ri, role, -7, MID);
      if (role === "WR") (wr === 0 ? (this.wr1 = add(o, ri, role, -1, ys.WR[0])) : (this.wr2 = add(o, ri, role, -1, ys.WR[1])), wr++);
      if (role === "OL") { const a = add(o, ri, role, -0.9, ys.OL[ol]); a.slot = ol++; }
    });
    const prevent = this.defCall === "prevent";
    D.def.forEach((ri, s) => {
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
    if (this.pass) {
      const r = this.r;
      const pick = (opts) => opts[Math.floor(r() * opts.length)];
      if (this.offCall === "short") { this.wr1.route = pick(["slant", "out", "curl"]); this.wr2.route = pick(["slant", "out", "curl"]); }
      else { this.wr1.route = pick(["go", "post", "corner"]); this.wr2.route = pick(["go", "post", "corner"]); }
      this.rb.route = this.blitz ? null : this.offCall === "short" ? "swing" : "flat";
      for (const w of [this.wr1, this.wr2, this.rb]) { w.wp = 0; w.x0 = w.x; w.y0 = w.y; }
      this.phase = "drop";
      this.readT = this.offCall === "short" ? 0.9 : 1.6;
    } else {
      this.phase = "handoff";
      this.side = this.r() < 0.5 ? -1 : 1;
    }
    this.lb.man = this.pass && !this.blitz && this.rb.route ? this.rb : null;
  }

  goalDist() { return this.dir > 0 ? 100 - this.los : this.los; }

  // ---- kicks are a ball flight over a frozen formation; the outcome is decided up front
  setupKick() {
    const g = this.g, r = this.r, K = g.teams[this.o].pks[g.teams[this.o].K];
    const arm = effStats(K, g.weather, 1).arm, wet = g.weather === "rain" || g.weather === "snow";
    this.phase = "kick";
    if (this.offCall === "fg") {
      const dist = Math.round(this.goalDist() + 17);
      const p = fgProb(arm, dist, g.weather);
      const good = r() < p;
      this.kickRes = { kind: "fg", good, dist, kicker: K };
      const endX = this.dir > 0 ? 110 : -10;
      this.ball = { x0: this.fx(-7), y0: MID, x1: endX, y1: MID + (good ? 0 : (r() < 0.5 ? -6 : 6)), T: 1.6, t: 0, h: 9 };
    } else {
      let dist = 30 + arm * 0.12 + r.gauss() * 5 - (wet ? 3 : 0);
      dist = Math.max(15, dist);
      const land = this.fx(-10 + dist + 10);
      const recv = 1 - this.o, ret = this.g.fastest(recv);
      const rp = ret.p;
      let spot, kind = "punt", td = false;
      const beyond = this.dir > 0 ? land >= 100 : land <= 0;
      let retYds = 0;
      if (beyond) spot = this.dir > 0 ? 80 : 20;
      else {
        retYds = Math.max(-2, 3 + rp.spe * 0.05 + r.gauss() * 5);
        if (r() < 0.006 * rp.spe / 100) { td = true; retYds = 0; }
        spot = land - this.dir * retYds;
      }
      this.kickRes = { kind, dist: Math.round(dist), spot, touchback: beyond, retYds: Math.round(retYds), td, returner: rp, recv, retRi: ret.ri };
      this.ball = { x0: this.fx(-10), y0: MID, x1: clamp(land, -8, 108), y1: MID + r.gauss() * 6, T: 2.4, t: 0, h: 16 };
    }
  }

  oppsOf(a) { return a.tm === this.o ? this.defs : this.offs; }
  matesOf(a) { return a.tm === this.o ? this.offs : this.defs; }
  goalDirOf(a) { return a.tm === this.o ? this.dir : -this.dir; }

  step(dt) {
    if (this.done) return;
    this.t += dt;
    if (this.kick) {
      this.ball.t += dt;
      if (this.ball.t >= this.ball.T) this.finish({ kind: "kick" });
      return;
    }
    const c = this.carrier;

    // ----- phase transitions
    if (this.phase === "handoff") {
      if (this.t >= 0.45 && hyp(this.rb.x - this.qb.x, this.rb.y - this.qb.y) < 1.8) this.handoff();
      else if (this.t > 0.9) this.handoff();
    } else if (this.phase === "drop") this.qbDecide();
    else if (this.phase === "air") {
      this.ball.t += dt;
      if (this.ball.t >= this.ball.T) this.arrive();
      if (this.done) return;
    } else if (this.phase === "loose") {
      this.ball.t += dt;
      if (this.ball.t >= this.ball.T) return this.recover();
    }

    // ----- targets
    for (const a of this.agents) {
      a.stun = Math.max(0, a.stun - dt);
      if (a.eng || a.stun > 0) { a.tx = a.x; a.ty = a.y; continue; }
      this.think(a, c);
    }
    // ----- movement
    for (const a of this.agents) {
      if (a.eng) continue;
      let dx = a.tx - a.x, dy = a.ty - a.y;
      const dd = hyp(dx, dy);
      let vmax = a.e.vmax * (a.slow || 1);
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
    if (this.done) return;
    this.bounds();
    if (!this.done && this.t > MAX_PLAY) this.finish({ kind: "down", x: this.carrier.x });
  }

  // ----- what each player is trying to reach this tick
  think(a, c) {
    if (this.phase === "loose") { a.tx = this.ball.x1; a.ty = this.ball.y1; return; }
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
        a.tx = this.fx(4.5) ; a.ty = clamp(c.y, MID - 8, MID + 8); return;
      case "CB":
        return this.cover(a, a.man, this.defCall === "prevent" ? 5 : 1.6);
      case "S": {
        const deep = [this.wr1, this.wr2].reduce((m, w) => ((w.x - this.los) * this.dir > (m.x - this.los) * this.dir ? w : m));
        const depth = Math.max(this.defCall === "prevent" ? 18 : 11, (deep.x - this.los) * this.dir + 4);
        a.tx = this.fx(Math.min(depth, this.goalDist() + 8)); a.ty = (deep.y + MID * 2) / 3; return;
      }
    }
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
        for (const o of opps) {
          const dseg = segDist(o.x, o.y, a.x, a.y, px, py);
          s -= Math.max(0, 4.5 - dseg) * (1 + a.tried * 0);
        }
        if (s > bs) { bs = s; best = [px, py]; }
      }
      a.lane = best;
    }
    a.tx = a.lane[0] + gd * 3; a.ty = a.lane[1];
  }

  handoff() {
    this.carrier = this.rb; this.phase = "run"; this.runT0 = this.t;
    for (const d of this.defs) d.read = this.t + 0.3 + (1 - clamp(d.e.awr, 0, 160) / 160) * 0.7;
    this.rush = true;
  }

  // ----- quarterback
  qbDecide() {
    const q = this.qb, r = this.r;
    if (this.t < this.readT || (this.lastLook && this.t - this.lastLook < 0.1)) return;
    this.lastLook = this.t;
    const pressure = this.defs.some((d) => !d.eng && d.stun <= 0 && hyp(d.x - q.x, d.y - q.y) < 2.4);
    const cands = [this.wr1, this.wr2, ...(this.rb.route ? [this.rb] : [])].map((w) => this.openness(w));
    cands.sort((u, v) => v.score - u.score);
    const best = cands[0];
    const thresh = Math.max(0.5, 3.6 - (this.t - this.readT) * 1.2);
    if (best.open > thresh) return this.throwTo(best, pressure);
    if (pressure) {
      if (q.p.spe >= 85 && r() < 0.5) return this.scramble();
      if (best.open > 1.2) return this.throwTo(best, pressure);
      if (r() < q.e.awr / 1400) return this.finish({ kind: "inc", away: true });
    }
    if (this.t > 4.2) {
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
    return { w, x, y, T, open, score: open + gain * want, gain };
  }

  throwTo(c, pressure) {
    const q = this.qb, r = this.r, g = this.g;
    const d = hyp(c.x - q.x, c.y - q.y);
    let sigma = Math.max(0.3, (d / 18) * (2.3 - q.e.arm * 0.011));
    if (g.weather === "rain") sigma *= 1.35;
    if (g.weather === "sand") sigma *= 1.2;
    if (pressure) sigma *= 1.3;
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
  }

  hands(a) { return (a.e.awr * 0.55 + a.e.spe * 0.2 + a.e.pwr * 0.25) * (a.p.types.includes("flying") ? 1.12 : 1); }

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
    if (rr && !dd) {
      const p = clamp(0.8 + rr.a.e.awr * 0.0012 - rr.d * 0.12, 0.3, 0.97) * (wet ? 0.93 : 1);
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
    if (r() < pr * 0.88) return this.caught(rr.a, catchIt);
    if (r() < 0.42 * (hd / (hr + hd)) * (wet ? 1.2 : 1)) return this.picked(dd.a, catchIt);
    this.finish({ kind: "inc", pbu: dd.a });
  }

  caught(w, catchIt) {
    catchIt(w);
    this.receiver = w;
    for (const d of this.defs) d.read = Math.min(d.read, this.t + 0.15);
    this.g.stat(this.o, this.passer.ri).pCmp++;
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
      if (hyp(a.x - a.want.x, a.y - a.want.y) < 1.15) {
        a.eng = a.want; a.want.eng = a;
        this.engs.push([a, a.want]);
      }
    }
    for (let i = this.engs.length - 1; i >= 0; i--) {
      const [b, d] = this.engs[i];
      if (b.eng !== d) { this.engs.splice(i, 1); continue; }
      b.engT += dt; d.engT += dt;
      const eb = typeEff(b.p.types, d.p.types), ed = typeEff(d.p.types, b.p.types);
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
      if (r() < dt * (line ? 0.5 : 0.8) * ratio * ratio) { release(b, 0.45); continue; }
      if (r() < dt * 0.05 / (ratio * ratio)) { release(d, 0.9); continue; }
      if (c !== this.qb && (b.engT > 1.6 || !line) && r() < dt * 0.7) release(b, 0.2);
    }
  }

  // ----- tackles
  contacts() {
    const c = this.carrier, r = this.r, g = this.g;
    if (this.phase === "air" || this.phase === "loose") return;
    for (const d of this.oppsOf(c)) {
      if (d.stun > 0) continue;
      const dist = hyp(d.x - c.x, d.y - c.y);
      if (dist > (d.eng ? 0.8 : 1.05)) continue;
      if (d.eng && (this.r() > 0.5 || c === this.qb && this.phase === "drop")) continue;
      // The hitter's type against the ball carrier's, once. (Counting the carrier's
      // type against the hitter as well squared every matchup.)
      const e1 = typeEff(d.p.types, c.p.types);
      const tp = tackPow(d, c) * effMult(e1), bp = breakPow(c) * (1 + 0.12 * clamp(hyp(c.vx, c.vy) / c.e.vmax, 0, 1));
      const p = sig(2.2 * Math.log(tp / bp) + 1.2);
      if (r() < p) {
        const note = effNote(e1, c.p.name);
        if (note) this.notes.push(note);
        // fumble?
        let fp = 0.011 * (g.weather === "rain" ? 2 : 1) * (e1 >= 2 ? 1.8 : 1) * clamp(tp / bp, 0.5, 2);
        if (c.tm !== this.o) fp = 0;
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
    this.finish({ kind: "fumble", x: b.x1, y: b.y1, by: this.fumble.by, lost: best.tm !== this.o, rec: best });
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

const blankStat = () => ({ pAtt: 0, pCmp: 0, pYds: 0, pTD: 0, int: 0, rAtt: 0, rYds: 0, rTD: 0, rec: 0, recYds: 0, recTD: 0, tkl: 0, sack: 0, defInt: 0, ff: 0, brk: 0 });

export class Game {
  constructor(home, away, { weather = "clear", seed = Date.now() } = {}) {
    this.teams = [home, away];
    this.weather = weather;
    this.r = rng(seed);
    this.score = [0, 0];
    this.qtr = 1; this.clock = QLEN;
    this.sta = [home.pks.map(() => 1), away.pks.map(() => 1)];
    this.stats = [home.pks.map(blankStat), away.pks.map(blankStat)];
    this.log = [];
    this.play = null;
    this.phase = "snap";
    this.ot = 0; this.otPoss = 0;
    this.drives = [0, 0];
    this.kickoff(1, "Opening kickoff");
  }

  stat(tm, ri) { return this.stats[tm][ri]; }
  dir(poss = this.poss) { return poss === 0 ? 1 : -1; }
  ytg() { return this.dir() > 0 ? 100 - this.ballX : this.ballX; }
  spotOwn(poss, yd) { return poss === 0 ? yd : 100 - yd; }
  fastest(tm) {
    let ri = 0; this.teams[tm].pks.forEach((p, i) => { if (p.spe > this.teams[tm].pks[ri].spe) ri = i; });
    return { ri, p: this.teams[tm].pks[ri] };
  }

  say(text, big = false, team = this.poss) {
    this.log.push({ q: this.qtr, clock: Math.max(0, Math.round(this.clock)), text, big, team });
  }

  newSeries(poss, ballX) {
    if (poss !== this.poss) { this.drives[poss]++; for (const s of this.sta) for (let i = 0; i < s.length; i++) s[i] = Math.min(1, s[i] + 0.05); }
    this.poss = poss; this.ballX = clamp(ballX, 1, 99); this.down = 1;
    this.toGo = Math.min(10, this.ytg());
  }

  kickoff(recv, why) {
    if (this.ot) return this.otStart();
    const r = this.r, { ri, p } = this.fastest(recv);
    let own, text;
    if (r() < 0.3) { own = 25; text = "Touchback."; }
    else if (r() < 0.008 * p.spe / 100) {
      this.score[recv] += 6;
      this.stat(recv, ri).rTD++;
      this.poss = recv;
      this.say(`${why}: ${p.name} takes it ALL THE WAY BACK! Touchdown!`, true, recv);
      this.pat(recv);
      return this.kickoff(1 - recv, "Kickoff");
    } else {
      own = clamp(Math.round(17 + p.spe * 0.08 + r.gauss() * 6), 5, 50);
      text = `${p.name} returns it to the ${own}.`;
    }
    this.newSeries(recv, this.spotOwn(recv, own));
    this.say(`${why} — ${text}`, false, recv);
  }

  pat(tm) {
    const t = this.teams[tm], K = t.pks[t.K];
    if (this.r() < 0.93 + K.spa * 0.0004) { this.score[tm] += 1; this.say(`${K.name} makes the extra point.`, false, tm); }
    else this.say(`${K.name} misses the extra point!`, false, tm);
  }

  begin(offCall, defCall) {
    this.play = new Play(this, offCall, defCall);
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
    while (this.phase !== "final" && guard++ < 400) {
      if (this.phase === "snap") this.begin(aiOffense(this), aiDefense(this));
      while (this.phase === "play") this.step(1 / 20);
    }
    return this;
  }

  resolve() {
    const P = this.play, res = P.result, o = P.o, d = 1 - o, dir = P.dir;
    this.phase = "snap";
    const name = (a) => a.p.name;
    const S = (a) => this.stat(a.tm, a.ri);
    let clockRuns = false, text = "", big = false;
    let nextPoss = o, nextX = this.ballX, scored = false, changed = false, firstDown = false;

    // stamina
    for (const a of P.agents) {
      const hpF = 0.55 + a.p.hp / 140;
      let drain = (a.dist * 0.0016 + a.engT * 0.01) / hpF;
      if (weatherChip(a.p, this.weather)) drain += 0.012;
      this.sta[a.tm][a.ri] = clamp(this.sta[a.tm][a.ri] - drain + 0.015, 0.2, 1);
    }

    if (P.kick) {
      const k = P.kickRes;
      if (k.kind === "fg") {
        if (k.good) { this.score[o] += 3; text = `${k.kicker.name}'s ${k.dist}-yard field goal is GOOD.`; big = true; scored = true; }
        else { text = `${k.kicker.name}'s ${k.dist}-yard field goal is no good.`; nextPoss = d; nextX = this.ballX; changed = true; }
      } else {
        if (k.td) {
          this.score[k.recv] += 6; this.stat(k.recv, k.retRi).rTD++;
          text = `${k.dist}-yard punt… ${k.returner.name} returns it for a TOUCHDOWN!`; big = true;
          this.clock -= 8; this.say(text, big, k.recv); this.pat(k.recv);
          this.poss = k.recv;
          return this.endPossession(o, null, "score");
        }
        text = k.touchback ? `${k.dist}-yard punt into the end zone. Touchback.` : `${k.dist}-yard punt, ${k.returner.name} returns it ${k.retYds}.`;
        nextPoss = d; nextX = k.spot; changed = true;
      }
      this.clock -= 6;
      this.say(text, big, o);
      return this.endPossession(nextPoss, nextX, scored ? "score" : "kick");
    }

    const c = res.carrier;
    const gain = Math.round(((res.x !== undefined ? res.x : this.ballX) - this.los()) * dir);
    const isPass = P.pass && !P.scram;
    const caught = !!P.receiver;
    const notes = P.notes.slice();
    const qb = P.qb;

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
      if (res.kind === "td") {
        this.score[d] += 6;
        text = `PICK SIX! ${name(t)} intercepts ${name(qb)} and takes it to the house!`; big = true;
        this.clock -= P.t; this.say(text, big, d); this.pat(d);
        this.poss = d;
        return this.endPossession(o, null, "score");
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
        this.score[o] += 6; scored = true; big = true;
        if (caught) { S(qb).pTD++; S(c).recTD++; } else S(c).rTD++;
        text = text.replace(/\.$/, "") + " — TOUCHDOWN!";
      } else if ((dir > 0 && spot <= 0) || (dir < 0 && spot >= 100)) {
        this.score[d] += 2; big = true;
        text += " SAFETY!";
        this.clock -= P.t; this.say(text, big, o);
        // free kick from the 20: the receiving team starts around midfield
        this.newSeries(d, this.spotOwn(d, 40 + Math.round(this.r.gauss() * 6)));
        this.say(`Free kick after the safety.`, false, d);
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

    for (const n of notes) if (!text.includes(n)) text += " " + n;
    this.clock -= Math.max(3, Math.round(P.t)) + (clockRuns ? 18 : 0);
    if (scored) {
      this.say(text, true, o);
      this.pat(o);
      return this.endPossession(d, null, "score");
    }
    if (changed) { this.say(text, big, o); return this.endPossession(nextPoss, nextX, "turnover"); }
    if (this.down > 4) {
      this.say(text + ` Turnover on downs.`, true, o);
      return this.endPossession(d, this.ballX, "downs");
    }
    if (firstDown && res.kind !== "inc") text += " First down!";
    this.say(text, big, o);
    this.checkClock();
  }

  los() { return this.play ? this.play.los : this.ballX; }

  endPossession(nextPoss, nextX, why) {
    if (this.ot) {
      this.otPoss++;
      if (this.otPoss % 2 === 0 && this.score[0] !== this.score[1]) return this.final();
      if (this.otPoss >= 8) return this.final();
      if (this.otPoss % 2 === 0) { this.ot++; this.say(`Overtime period ${this.ot}.`, true); }
      return this.otStart(1 - this.poss);
    }
    if (why === "score") { this.phase = "snap"; if (!this.checkClock(true)) this.kickoff(nextPoss, "Kickoff"); return; }
    let x = nextX;
    if (nextPoss === 0 ? x <= 0 : x >= 100) x = this.spotOwn(nextPoss, 20);
    this.newSeries(nextPoss, x);
    this.checkClock();
  }

  otStart(poss = 0) {
    this.poss = poss;
    this.newSeries(poss, this.spotOwn(poss, 75));
    this.phase = "snap";
    this.say(`${this.teams[poss].name} ball at the 25.`, false, poss);
  }

  /** Returns true when the clock change handled the next state itself. */
  checkClock(afterScore = false) {
    this.phase = "snap";
    if (this.ot || this.clock > 0) return false;
    if (this.qtr === 2) {
      this.qtr = 3; this.clock = QLEN;
      for (const s of this.sta) for (let i = 0; i < s.length; i++) s[i] = Math.min(1, s[i] + 0.35);
      this.say("Halftime.", true);
      this.kickoff(0, "Second-half kickoff");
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
    const [h, a] = this.score;
    this.say(h === a ? `Final: tied ${h}–${a}.` : `Final: ${this.teams[h > a ? 0 : 1].name} win ${Math.max(h, a)}–${Math.min(h, a)}.`, true);
  }

  mvp() {
    let best = null, bs = -Infinity;
    this.stats.forEach((list, tm) => list.forEach((s, ri) => {
      const v = s.pYds * 0.04 + s.pTD * 4 - s.int * 3 + s.rYds * 0.1 + s.rTD * 6 + s.recYds * 0.1 + s.recTD * 6 +
        s.tkl + s.sack * 3 + s.defInt * 5 + s.ff * 3 + s.brk * 0.5 + (this.score[tm] > this.score[1 - tm] ? 2 : 0);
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

export function aiOffense(g) {
  const r = g.r, t = g.teams[g.poss], lead = g.score[g.poss] - g.score[1 - g.poss];
  const late = g.qtr >= 4 && g.clock < 150 && !g.ot;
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
  let pPass = 0.45 + (g.toGo - 6) * 0.035 + (FIT.QB(qb) - FIT.RB(rb)) / 300;
  if (late && lead < 0) pPass += 0.3;
  if (late && lead > 0) pPass -= 0.3;
  if (r() < clamp(pPass, 0.15, 0.88)) return g.toGo > 12 || r() < 0.3 ? "deep" : "short";
  return r() < (rb.SPD > rb.PWR + 10 ? 0.6 : 0.35) ? "outside" : "inside";
}

export function aiDefense(g) {
  const r = g.r, lead = g.score[1 - g.poss] - g.score[g.poss];
  if ((g.qtr >= 4 && g.clock < 120 && lead > 0 && lead <= 8) || g.toGo >= 15) return r() < 0.6 ? "prevent" : "base";
  if (g.down === 3 && g.toGo >= 6) return r() < 0.3 ? "blitz" : "base";
  return r() < 0.15 ? "blitz" : "base";
}

/** Head-to-head odds. Calls back between chunks so a page stays responsive. */
export function simSeries(home, away, n, weather, onProgress) {
  return new Promise((resolve) => {
    const out = { w: 0, l: 0, t: 0, pf: 0, pa: 0, n: 0 };
    let i = 0;
    const chunk = () => {
      const end = Math.min(n, i + 10);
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
