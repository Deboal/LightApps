// The fight itself: pure state, no DOM. app.jsx feeds it inputs and frames,
// render.js draws whatever state it is in, and `events` is how it tells both
// of them something happened (a sound to play, a word to flash).
//
// Time is real milliseconds. The round clock runs at CLOCK_RATE game-ms per
// real ms, so a "3:00" round takes 90 real seconds.

import { KIND } from "./roster.js";

export const ROUND_MS = 180000;
export const CLOCK_RATE = 2;
export const STAR_MAX = 3;
export const COUNTER_AT = 0.62; // fraction of a tell after which a punch counters it

export const DIFF = {
  rookie: { label: "Rookie", tell: 1.25, hurt: 0.75, hints: true },
  pro: { label: "Pro", tell: 1.0, hurt: 1.0, hints: false },
  legend: { label: "Legend", tell: 0.86, hurt: 1.2, hints: false },
};

export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// What your fighter's ratings mean for your hands and feet.
export function playerParams(f) {
  return {
    dmg: 1.7 + f.pow * 0.23,          // 2.6 (pow 4) … 4.0 (pow 10)
    starDmg: 5 + f.pow * 0.75,        // per star
    wind: 150 - f.spd * 9,            // ms from button to glove landing: 123 … 60
    rec: 330 - f.spd * 16,            // ms before you can act again: 282 … 170
    dodgeI: 300 + f.spd * 6,          // ms you are safe once a dodge starts
    dodgeT: (520 - f.spd * 14) * (f.perk.id === "lightning" ? 0.7 : f.perk.id === "sumo" ? 1.3 : 1),
    stun: f.perk.id === "worm" ? 230 : 380, // ms you are rocked after taking a punch
    take: (1.35 - f.chin * 0.05) * (f.perk.id === "sumo" ? 0.7 : 1), // damage taken: 1.15 … 0.85
    gasMax: 12 + f.gas * 2,
    tiny: f.ht < 62,
  };
}

// What the opponent's ratings mean, at a given rung of the ladder (0 … 9).
export function foeParams(f, rank) {
  const ladder = 1.22 - rank * 0.04;
  return {
    tell: (1.3 - f.spd * 0.05) * ladder,   // tell-length multiplier
    hit: 0.55 + f.pow * 0.08,               // damage multiplier: 0.87 … 1.35
    take: (1.3 - f.chin * 0.05) * (1.15 - rank * 0.04), // damage taken: chin, and how far up the ladder
    pace: 1.4 - f.gas * 0.02 - rank * 0.045,
    whiff: (1.25 - f.spd * 0.04) * (f.whiffMul || 1), // how long they stay open after missing
    comboLimit: 1 + (f.iq <= 7 ? 1 : 0) + (f.iq <= 5 ? 1 : 0), // hits off their guard before they cover
    guardSwitch: 2700 - f.iq * 170,
    fullGuard: 0.05 + f.iq * 0.022 + rank * 0.012,
    counter: 0.08 + f.iq * 0.04 + rank * 0.02,
    sway: f.spd >= 9 ? (f.spd - 7) * 0.05 : 0,
  };
}

const moveOf = (m) => ({ ...KIND[m.kind], ...m });

export class Fight {
  constructor(me, foe, { rank = 5, seed = 1, rounds = 3, diff = "pro" } = {}) {
    this.me = me; this.foe = foe; this.rank = rank; this.rounds = rounds;
    this.diff = DIFF[diff] || DIFF.pro;
    this.r = rng(seed);
    this.pp = playerParams(me);
    this.fp = foeParams(foe, rank);
    this.moves = Object.fromEntries(foe.moves.map((m) => [m.id, moveOf(m)]));
    this.round = 1; this.clock = ROUND_MS; this.time = 0;
    this.phase = "intro"; this.phaseT = 0;
    this.p = { hp: 100, gas: this.pp.gasMax, stars: 0, crikey: 0, st: "idle", t: 0, side: 0, downs: 0, downsR: 0, gassed: false, blockHeld: false, buf: null, n: 0, done: false, gasT: 0 };
    this.o = { hp: 100, st: "idle", t: 0, dur: 0, guard: "high", guardT: 1500, atkT: 1700, move: null, side: "C", downs: 0, downsR: 0, combo: 0, starAvail: false, chain: [], fakes: 0, buff: 1, cd: {}, last: [], flashed: false, switched: false, quick: false, landedRecent: false, fallFrom: 0 };
    this.count = null;
    this.events = [];
    this.result = null;
    this.stats = { pLanded: 0, pThrown: 0, oLanded: 0, oThrown: 0, counters: 0, starsUsed: 0, dodges: 0, pDealt: 0, oDealt: 0, bestCombo: 0 };
    this.startRoundPerks();
  }

  emit(k, extra) { this.events.push({ k, ...extra }); }
  rand(a, b) { return a + (b - a) * this.r(); }

  // ----- modifiers from perks, fatigue and the clock -------------------------
  lateInRound() { return this.clock <= 30000; }
  tired() { return this.foe.gas <= 4 && this.round >= 3; }
  sundayFoe() { return this.foe.perk.id === "sunday" && this.round >= 3; }
  foeTellMult() {
    let m = this.fp.tell * this.diff.tell;
    if (this.sundayFoe()) m *= 0.9;
    if (this.tired()) m *= 1.12;
    if (this.foe.perk.id === "clutch" && this.lateInRound()) m *= 0.88;
    return m;
  }
  foePaceMult() {
    let m = this.fp.pace - (this.round - 1) * 0.08;
    if (this.tired()) m *= 1.3;
    if (this.foe.perk.id === "comeback" && this.o.hp < this.p.hp) m *= 0.8;
    if (this.foe.perk.id === "clutch" && this.lateInRound()) m *= 0.75;
    return Math.max(0.45, m);
  }
  foeHitMult() {
    let m = this.fp.hit * this.diff.hurt * this.o.buff;
    if (this.sundayFoe()) m *= 1.3;
    if (this.foe.perk.id === "clutch" && this.lateInRound()) m *= 1.15;
    return m;
  }
  myDmgMult() {
    const id = this.me.perk.id;
    let m = 1;
    if (id === "comeback" && this.p.hp < this.o.hp) m *= 1.3;
    if (id === "clutch" && this.lateInRound()) m *= 1.5;
    if (id === "sunday" && this.round >= 3) m *= 1.35;
    return m;
  }
  // A taller opponent's head is further away; their body is closer.
  heightMod(high) {
    const d = this.foe.ht - this.me.ht;
    return high ? clamp(1 - d * 0.014, 0.6, 1.15) : clamp(1 + d * 0.006, 0.88, 1.15);
  }

  startRoundPerks() {
    const id = this.me.perk.id;
    this.p.overruled = id === "overruled";
    if (id === "boknows" || (id === "sunday" && this.round >= 3)) this.gainStar(1, true);
  }

  gainStar(n, quiet) {
    const before = this.p.stars;
    this.p.stars = Math.min(STAR_MAX, this.p.stars + n);
    if (this.p.stars > before && !quiet) {
      this.emit("star", { n: this.p.stars });
      if (this.me.perk.id === "yeahboy") { this.p.gas = Math.min(this.pp.gasMax, this.p.gas + 4); if (this.p.gassed && this.p.gas >= 6) { this.p.gassed = false; this.emit("recovered"); } }
    }
  }

  // ----- input ---------------------------------------------------------------
  input(a) {
    const p = this.p;
    if (a === "blockOff") p.blockHeld = false;
    if (a === "blockOn") p.blockHeld = true;
    if (this.phase !== "fight") return;
    if (this.count) {
      if (this.count.who === "p" && !this.count.tko && a !== "blockOff") this.mash();
      return;
    }
    if (a === "blockOff") { if (p.st === "block" && p.t >= 120) this.toIdle(); return; }
    if (p.st === "idle") this.start(a);
    else if ((p.st === "punch" && p.t >= this.pp.wind) || (p.st === "dodge" && p.t >= this.pp.dodgeT * 0.6)) p.buf = { a, at: this.time };
  }

  start(a) {
    const p = this.p;
    p.t = 0; p.done = false;
    if (a === "dodgeL" || a === "dodgeR") { p.st = "dodge"; p.side = a === "dodgeL" ? -1 : 1; this.emit("dodge"); return; }
    if (a === "blockOn") { p.st = "block"; return; }
    if (a === "star") {
      if (p.stars <= 0 || p.gassed) { this.emit("nope"); return; }
      p.st = "star"; p.n = p.stars; p.stars = 0; this.stats.starsUsed++; this.emit("starPunch", { n: p.n }); return;
    }
    const m = /^(head|body)([LR])$/.exec(a);
    if (!m) return;
    if (p.gassed) { this.emit("tired"); return; }
    p.st = "punch"; p.high = m[1] === "head"; p.hand = m[2]; this.stats.pThrown++;
    this.emit("throw");
  }

  toIdle() {
    const p = this.p;
    p.st = "idle"; p.t = 0;
    const b = p.buf; p.buf = null;
    if (b && this.time - b.at < 260) this.start(b.a);
    else if (p.blockHeld) p.st = "block";
  }

  mash() {
    const c = this.count;
    c.meter += 0.8 + this.me.chin * 0.04;
    this.emit("mash");
  }

  // ----- main step -----------------------------------------------------------
  step(dt) {
    this.time += dt;
    this.phaseT += dt;
    if (this.phase === "intro") {
      if (this.phaseT >= 1700) { this.phase = "fight"; this.phaseT = 0; this.emit("bell", { start: true }); }
      return;
    }
    if (this.phase !== "fight") return;
    if (this.count) { this.stepCount(dt); return; }

    this.clock -= dt * CLOCK_RATE;
    if (this.clock <= 0) { this.clock = 0; this.endRound(); return; }
    this.stepPlayer(dt);
    if (this.phase === "fight" && !this.count) this.stepFoe(dt);
  }

  stepPlayer(dt) {
    const p = this.p, pp = this.pp;
    p.t += dt;
    if (p.gassed) {
      p.gasT += dt;
      if (p.gasT >= 600) { p.gasT = 0; p.gas += 1; }
      if (p.gas >= Math.min(8, Math.round(pp.gasMax * 0.35))) { p.gassed = false; this.emit("recovered"); }
    }
    switch (p.st) {
      case "punch":
        if (!p.done && p.t >= pp.wind) { p.done = true; this.resolvePunch(false); }
        if (p.t >= pp.wind + pp.rec) this.toIdle();
        break;
      case "star": {
        const wind = this.me.perk.id === "boknows" ? 200 : 280;
        if (!p.done && p.t >= wind) { p.done = true; this.resolvePunch(true); }
        if (p.t >= wind + 420) this.toIdle();
        break;
      }
      case "dodge": if (p.t >= pp.dodgeT) this.toIdle(); break;
      case "block": if (!p.blockHeld && p.t >= 120) this.toIdle(); break;
      case "hit": if (p.t >= pp.stun) this.toIdle(); break;
      default: break;
    }
  }

  resolvePunch(star) {
    const p = this.p, o = this.o, pp = this.pp;
    if (o.st === "down") return;
    const high = star ? true : p.high;
    const boStar = star && this.me.perk.id === "boknows";
    let res;
    switch (o.st) {
      case "strike": res = "beaten"; break;
      case "tell": case "fakeout": {
        // The counter window is the flash at the end of a jab, hook or feint.
        // Punch earlier and they are braced; punch into a big swing and you
        // are the one who gets hit.
        const m = o.move, light = m.kind === "jab" || m.kind === "hook" || m.kind === "feint";
        if (o.st === "fakeout" || (light && o.t >= o.dur * COUNTER_AT)) res = "counter";
        else res = boStar ? "land" : light ? "block" : "beaten";
        break;
      }
      case "taunt": res = "counter"; break;
      case "whiff": case "dizzy": case "gap": res = "land"; break;
      case "stagger": res = o.combo < this.fp.comboLimit || star ? "land" : "cover"; break;
      case "cover": res = boStar ? "land" : "block"; break;
      case "sway": res = "miss"; break;
      default: // idle, recover
        if (star) res = o.guard === "full" && !boStar ? "block" : "land";
        else if (o.guard === "full" || (o.guard === "high" && high) || (o.guard === "low" && !high)) res = "block";
        else if (this.fp.sway && this.r() < this.fp.sway) res = "sway";
        else res = "land";
    }

    const base = (star ? pp.starDmg * p.n : pp.dmg) * this.fp.take * this.heightMod(high) * this.myDmgMult();
    const where = high ? "head" : "body";
    if (res === "land" || res === "counter") {
      let dmg = base * this.rand(0.9, 1.1);
      let bonus = 1;
      if (res === "counter") {
        bonus = o.st === "taunt" ? (this.me.perk.id === "pity" ? 2.6 : 1.3) : 1.6;
        let n = 1;
        if (this.me.perk.id === "ace") n = 2;
        if (this.me.perk.id === "clutch" && this.lateInRound()) n += 1;
        if (!star) this.gainStar(n);
        this.stats.counters++;
        o.chain = []; o.fakes = 0;
        this.emit("counter", { where });
      } else if (o.st === "whiff") {
        bonus = 1.25;
        if (o.starAvail) {
          o.starAvail = false;
          if (!star) this.gainStar(1);
          if (this.me.perk.id === "called") bonus = 2;
        }
      } else if (o.st === "dizzy") bonus = 1.15;
      else if (!star && (o.st === "idle" || o.st === "recover" || o.st === "stagger")) {
        // Off their guard rather than in an opening: it scores, but it glances,
        // and a smart fighter answers it.
        bonus = 0.7;
        if (this.r() < this.fp.counter * 0.7) { o.quick = true; o.atkT = Math.min(o.atkT, 200); }
      }
      dmg *= bonus;
      if (star && p.n >= 3 && this.me.perk.id === "electric") dmg *= 1.5;
      if (star && this.me.perk.id === "tigerking") { dmg *= 1.35; this.emit("roar"); }
      if (star && this.me.perk.id === "flavortown") { p.hp = Math.min(100, p.hp + 10); this.emit("heal", { mine: true }); }
      this.hurtFoe(dmg);
      this.stats.pLanded++;
      o.combo++;
      this.stats.bestCombo = Math.max(this.stats.bestCombo, o.combo);
      this.emit("land", { where, dmg, star, n: star ? p.n : 0, hand: p.hand });
      if (o.st === "down") return;
      if (star || res === "counter") {
        const chef = res === "counter" && this.me.perk.id === "yeschef" ? 2 : 1;
        const cat = star && this.me.perk.id === "tigerking" ? 1.4 : 1;
        this.setFoe("dizzy", (star ? 500 + p.n * 220 : 600) * chef * cat); o.combo = 0;
      }
      else if (o.st === "whiff" || o.st === "dizzy" || o.st === "gap") { /* window keeps running */ }
      else { this.setFoe("stagger", 270); }
      return;
    }
    if (res === "sway") { this.setFoe("sway", 320); this.emit("sway"); return; }
    if (res === "miss" || res === "beaten") { this.emit("miss"); return; }
    // blocked
    if (res === "cover") this.setFoe("cover", 650 + this.foe.iq * 25);
    if (star) { this.emit("blocked", { star: true, where }); return; }
    p.gas -= 1;
    this.emit("blocked", { where });
    this.checkGas();
    if (o.st !== "tell" && this.r() < this.fp.counter * 0.6) { o.quick = true; o.atkT = Math.min(o.atkT, 120); }
  }

  hurtFoe(dmg) {
    const o = this.o;
    o.hp -= dmg;
    this.stats.pDealt += dmg;
    if (o.hp <= 0) this.knockdown("o");
  }

  setFoe(st, dur) { const o = this.o; o.st = st; o.t = 0; o.dur = dur; }

  checkGas() {
    const p = this.p;
    if (this.me.perk.id === "bottomless") { p.gas = Math.max(1, p.gas); return; }
    if (p.gas <= 0 && !p.gassed) { p.gas = 0; p.gassed = true; p.gasT = 0; this.emit("gassed"); }
  }

  // ----- opponent ------------------------------------------------------------
  stepFoe(dt) {
    const o = this.o, fp = this.fp;
    o.t += dt;
    switch (o.st) {
      case "idle":
      case "recover":
        if (o.st === "recover" && o.t >= o.dur) { o.st = "idle"; o.t = 0; }
        o.guardT -= dt;
        if (o.guardT <= 0) this.switchGuard();
        o.atkT -= dt;
        if (o.atkT <= 0 && o.st === "idle") this.chooseMove();
        break;
      case "tell": {
        const m = o.move;
        if (m.switchAt && !o.switched && o.t >= o.dur * m.switchAt) { o.switched = true; o.side = o.side === "L" ? "R" : "L"; this.emit("switch"); }
        if (!o.flashed && o.t >= o.dur * COUNTER_AT) { o.flashed = true; this.emit("flash"); }
        if (o.t >= o.dur) {
          if (o.fakes > 0) { o.fakes--; this.setFoe("fakeout", 280); this.emit("fake"); }
          else if (m.kind === "feint") { this.emit("fake"); this.toGuard(this.rand(200, 380)); o.quick = true; }
          else { this.setFoe("strike", m.strike); o.hitDone = false; }
        }
        break;
      }
      case "fakeout":
        if (o.t >= o.dur) { o.st = "tell"; o.t = 0; o.flashed = false; o.dur = o.move.tell * this.foeTellMult() * this.rand(0.85, 1.05); }
        break;
      case "strike":
        if (!o.hitDone && o.t >= o.dur * 0.5) { o.hitDone = true; this.resolveAttack(); }
        break;
      case "gap":
        if (o.t >= o.dur) this.startMove(o.next, 0.55);
        break;
      case "taunt":
        if (o.t >= o.dur) this.finishTaunt();
        break;
      case "whiff": case "dizzy":
        if (o.t >= o.dur) this.toGuard();
        break;
      case "stagger": case "sway":
        // Being hit off guard does not reset their clock: they still throw on time.
        if (o.t >= o.dur) this.toGuard(Math.max(o.quick ? 80 : 250, o.atkT));
        break;
      case "cover":
        if (o.t >= o.dur) {
          const counter = this.r() < fp.counter;
          this.toGuard(counter ? 80 : Math.max(300, o.atkT));
          if (counter) o.quick = true;
        }
        break;
      default: break;
    }
  }

  switchGuard() {
    const o = this.o, fp = this.fp;
    const x = this.r();
    o.guard = x < fp.fullGuard ? "full" : o.guard === "high" ? (x < 0.8 ? "low" : "high") : (x < 0.8 ? "high" : "low");
    o.guardT = fp.guardSwitch * this.rand(0.6, 1.4);
  }

  toGuard(atk) {
    const o = this.o;
    o.st = "idle"; o.t = 0; o.combo = 0; o.starAvail = false;
    o.guard = this.r() < 0.5 ? "high" : "low";
    o.guardT = this.fp.guardSwitch * this.rand(0.4, 1);
    o.atkT = atk != null ? atk : this.rand(700, 1900) * this.foePaceMult();
  }

  chooseMove() {
    const o = this.o;
    if (o.quick) {
      o.quick = false;
      const jab = Object.values(this.moves).find((m) => m.kind === "jab");
      if (jab) { this.startMove(jab, 0.65); return; }
    }
    const ok = Object.values(this.moves).filter((m) => (!m.cond || m.cond(this)) && !((o.cd[m.id] || 0) > this.time)
      && !(o.last.length >= 2 && o.last[0] === m.id && o.last[1] === m.id));
    let total = ok.reduce((s, m) => s + m.w * (m.sig && this.round >= 2 ? 1.4 : 1), 0);
    let x = this.r() * total, pick = ok[0];
    for (const m of ok) { x -= m.w * (m.sig && this.round >= 2 ? 1.4 : 1); if (x <= 0) { pick = m; break; } }
    o.last.unshift(pick.id); o.last.length = Math.min(o.last.length, 3);
    o.landedRecent = false; // "just hit you" only counts for the very next decision
    if (pick.cd) o.cd[pick.id] = this.time + pick.cd;
    if (pick.kind === "combo") {
      if (pick.bubble) this.emit("bubble", { text: pick.bubble });
      o.chain = pick.chain.map((id) => this.moves[id]);
      this.startMove(o.chain.shift(), 0.8, !!pick.bubble);
      return;
    }
    o.chain = [];
    this.startMove(pick, 1);
  }

  startMove(m, mult = 1, quiet) {
    const o = this.o;
    o.move = m; o.t = 0; o.flashed = false; o.switched = false;
    o.side = m.side === "LR" ? (this.r() < 0.5 ? "L" : "R") : (m.side || "C");
    o.fakes = m.fakes || 0;
    if (m.kind === "taunt") { o.st = "taunt"; o.dur = m.tell; }
    else {
      o.st = "tell";
      // Combos alternate sides so they have a rhythm you can learn, and no
      // tell is ever shorter than a fast human can see and answer.
      if (mult < 1 && m.side === "LR" && o.prevSide) o.side = o.prevSide === "L" ? "R" : "L";
      o.dur = Math.max(mult < 1 ? 340 : 380, m.tell * this.foeTellMult() * mult * this.rand(0.9, 1.08));
    }
    o.prevSide = o.side;
    if (m.bubble && !quiet) this.emit("bubble", { text: m.bubble });
    this.emit("tell", { kind: m.kind, sig: !!m.sig });
  }

  finishTaunt() {
    const o = this.o, m = o.move;
    if (m.effect === "heal") { o.hp = Math.min(100, o.hp + (m.heal || 10)); this.emit("heal"); }
    if (m.effect === "shake") {
      // a dressing-down: it costs you a star and your wind
      const p = this.p;
      if (p.stars > 0) { p.stars--; this.emit("starLost"); }
      p.gas = Math.max(0, p.gas - 4); this.checkGas();
      this.emit("shaken");
    }
    if (m.effect === "clock") { this.clock = Math.min(ROUND_MS, this.clock + 20000); this.emit("clock"); }
    if (m.effect === "buff") { o.buff = 1.35; this.emit("buff"); }
    if (m.effect === "pace") { o.buff = 1.15; this.toGuard(250); return; }
    if (m.effect === "brick") this.emit("brick");
    this.toGuard(m.effect === "buff" ? 400 : undefined);
  }

  // Where the opponent's punch meets you.
  resolveAttack() {
    const o = this.o, p = this.p, pp = this.pp, m = o.move;
    this.stats.oThrown++;
    let dmg = m.dmg * this.foeHitMult();
    o.buff = 1;
    let res = null;
    const away = m.kind === "hook" || m.away;
    if (p.st === "dodge" && p.t <= pp.dodgeI) {
      const into = away && ((p.side < 0 && o.side === "L") || (p.side > 0 && o.side === "R"));
      res = into ? "into" : "dodged";
    }
    const unblockable = (m.kind === "upper" && this.me.perk.id !== "peekaboo") || m.kind === "overhead" || m.kind === "charge";
    if (!res && p.st === "block") {
      if (unblockable) res = "guardbreak";
      else if (pp.tiny) res = "ducked";
      else res = "blocked";
    }
    if (!res) res = "hit";
    const more = o.chain.length > 0;

    if (res === "dodged" || res === "ducked") {
      this.stats.dodges++;
      if (p.gassed) p.gas += 2;
      if (this.me.perk.id === "crikey" && ++p.crikey % 3 === 0) { this.gainStar(1); this.emit("crikey"); }
      this.emit("whiff", { ducked: res === "ducked" });
      if (more) this.queueChain();
      else { this.setFoe("whiff", m.whiff * this.fp.whiff * (o.move.sig ? 1.1 : 1)); o.starAvail = true; o.combo = 0; }
      return;
    }
    if (res === "blocked") {
      const shaq = this.me.perk.id === "diesel";
      const d = shaq ? 0 : dmg * 0.15 * pp.take;
      p.hp -= d; this.stats.oDealt += d;
      if (!shaq) { p.gas -= 1; this.checkGas(); }
      this.emit("blockHit", { dmg: d });
      if (p.hp <= 0) { this.knockdown("p"); return; }
      if (more) this.queueChain(); else this.setFoe("recover", 380);
      return;
    }
    // hit, guard broken, or dodged straight into a hook
    if (p.overruled) {
      p.overruled = false;
      this.emit("overruled");
      if (more) this.queueChain(); else this.setFoe("recover", 380);
      return;
    }
    const caught = (p.st === "punch" || p.st === "star") && !p.done;
    const accident = this.me.perk.id === "accident" && this.r() < 0.25;
    if (accident) { dmg *= 0.5; this.emit("accident"); }
    dmg *= (res === "guardbreak" ? 0.7 : 1) * (caught ? 1.25 : 1) * pp.take * this.rand(0.92, 1.08);
    p.hp -= dmg; this.stats.oDealt += dmg; this.stats.oLanded++;
    p.gas -= 3; this.checkGas();
    if (p.stars > 0) { p.stars--; this.emit("starLost"); }
    p.st = "hit"; p.t = 0; p.buf = null;
    o.landedRecent = true;
    this.emit("hit", { dmg, big: dmg >= 14, into: res === "into", gb: res === "guardbreak", caught });
    if (p.hp <= 0) { this.knockdown("p"); return; }
    if (more) this.queueChain();
    else this.setFoe("recover", 320);
  }

  queueChain() {
    const o = this.o;
    o.next = o.chain.shift();
    this.setFoe("gap", 130);
  }

  // ----- knockdowns ----------------------------------------------------------
  knockdown(who) {
    const x = who === "p" ? this.p : this.o;
    x.hp = 0; x.downs++; x.downsR++;
    x.st = "down"; x.t = 0;
    if (who === "o") { this.o.chain = []; this.o.fallFrom = this.p.st === "star" ? this.p.n : 0; }
    this.emit("down", { who });
    if (x.downsR >= 3) { this.count = { who, n: 0, t: -900, tko: true }; return; }
    const c = { who, n: 0, t: -900, meter: 0 };
    if (who === "o") {
      const f = this.foe;
      let chance = 0.3 + f.chin * 0.075 - (this.o.downs - 1) * 0.27 + this.rank * 0.02 - (this.o.fallFrom >= 3 ? 0.12 : 0);
      c.getUpAt = this.r() < clamp(chance, 0.04, 0.96) ? 2 + Math.floor(this.r() * (this.o.downs === 1 ? 5 : 8)) : 99;
      c.restore = clamp((28 + f.chin * 4) * (1 - 0.22 * (this.o.downs - 1)), 14, 75);
    } else {
      c.need = 9 + 7 * (this.p.downs - 1) + (this.round - 1) * 2;
      c.restore = clamp((24 + this.me.chin * 4) * (1 - 0.2 * (this.p.downs - 1)), 14, 70);
    }
    this.count = c;
  }

  stepCount(dt) {
    const c = this.count;
    c.t += dt;
    if (c.who === "p" && c.meter != null) c.meter = Math.max(0, c.meter - dt * 0.0011);
    if (c.tko) {
      if (c.t >= 900) this.finish(c.who === "o", "TKO");
      return;
    }
    if (c.who === "p" && c.n >= 1 && c.meter >= c.need) { this.getUp("p"); return; }
    if (c.t >= 1000) {
      c.t -= 1000; c.n++;
      this.emit("count", { n: c.n, who: c.who });
      if (c.who === "o" && c.n === c.getUpAt) { this.getUp("o"); return; }
      if (c.n >= 10) this.finish(c.who === "o", "KO");
    }
  }

  getUp(who) {
    const c = this.count;
    if (who === "o") {
      const o = this.o;
      o.hp = c.restore; o.combo = 0; o.chain = [];
      this.toGuard(1100);
      o.guard = "full"; o.guardT = 900;
    } else {
      const p = this.p;
      p.hp = c.restore; p.st = "idle"; p.t = 0; p.gas = Math.max(p.gas, Math.round(this.pp.gasMax * 0.5)); p.gassed = false;
      this.o.atkT = Math.max(this.o.atkT, 1200);
      if (this.o.st !== "idle") this.toGuard(1200);
    }
    this.count = null;
    this.emit("up", { who });
  }

  // ----- rounds ----------------------------------------------------------------
  endRound() {
    this.emit("bell", { start: false });
    if (this.round >= this.rounds) { this.decide(); return; }
    this.phase = "break"; this.phaseT = 0;
  }

  // Called by the corner screen.
  nextRound() {
    const p = this.p, o = this.o;
    this.round++; this.clock = ROUND_MS;
    p.hp = Math.min(100, p.hp + (100 - p.hp) * (0.28 + this.me.chin * 0.02));
    o.hp = Math.min(100, o.hp + (100 - o.hp) * (0.22 + this.foe.chin * 0.015));
    p.gas = this.pp.gasMax; p.gassed = false; p.st = "idle"; p.t = 0; p.buf = null;
    p.downsR = 0; o.downsR = 0;
    this.toGuard(1600);
    this.startRoundPerks();
    this.phase = "intro"; this.phaseT = 0;
  }

  decide() {
    const s = this.stats;
    // Three judges, each scoring damage done plus a heavy weight on knockdowns,
    // each a little different. A tie goes to the opponent: it is their arena.
    const mine = s.pDealt + this.o.downs * 25, theirs = s.oDealt + this.p.downs * 25;
    const cards = [0, 1, 2].map(() => {
      const a = mine * this.rand(0.93, 1.07), b = theirs * this.rand(0.93, 1.07);
      return a > b;
    });
    const wins = cards.filter(Boolean).length;
    this.cards = cards;
    this.finish(wins >= 2, "DEC");
  }

  finish(win, how) {
    this.phase = "over";
    this.count = null;
    if (win) this.o.st = this.o.st === "down" ? "down" : "idle";
    this.result = { win, how, round: this.round, clock: this.clock, cards: this.cards };
    this.emit("over", this.result);
  }
}
