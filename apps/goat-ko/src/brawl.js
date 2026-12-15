// BRAWL — the same legends, side-on, in a one-on-one fighting game.
//
// Easy to play on a phone: no motion inputs. Walk away from your opponent to
// block standing (stops mids and jump-ins); hold ▼ to block crouching (stops
// mids and sweeps). Punch, kick, a special, and a super when the meter is
// full. Size is real here too: reach scales with height, knockback with
// weight, so Konishiki barely moves and Biles flies.
//
// Bolt has a hand-made kit. Everyone else's is built from their boxing data:
// the signature move's kind picks a special (a charge becomes a dash, an
// overhead becomes a leaping slam), and the ball-sport legends throw the ball.

import { clamp, rng } from "./engine.js";
import { rig, pose, mixPose, drawSide, shadow, shade, lerp } from "./side.js";

export const BW = 400, BH = 300;
const FLOOR = 262, WALL_L = 14, WALL_R = 386, GRAV = 2000, ROUND_MS = 60000;

// ms; reach is a fraction of the attacker's height
const MOVES = {
  jab: { st: 60, act: 70, rec: 120, dmg: 5, reach: 0.5, h: "mid", hs: 260, kb: 80, pose: "punch", cancel: true },
  kick: { st: 120, act: 90, rec: 240, dmg: 9, reach: 0.66, h: "mid", hs: 330, kb: 140, pose: "kick" },
  lowp: { st: 60, act: 70, rec: 130, dmg: 4, reach: 0.48, h: "low", hs: 240, kb: 60, pose: "lowpunch", crouch: true, cancel: true },
  sweep: { st: 170, act: 90, rec: 340, dmg: 8, reach: 0.68, h: "low", hs: 0, kb: 60, kd: true, pose: "sweep", crouch: true },
  jkick: { st: 60, act: 420, rec: 0, dmg: 9, reach: 0.5, h: "high", hs: 320, kb: 110, pose: "jkick", air: true },
  jpunch: { st: 40, act: 420, rec: 0, dmg: 7, reach: 0.42, h: "high", hs: 300, kb: 90, pose: "jpunch", air: true },
};

const BY_KIND = { charge: "dash", overhead: "slam", hook: "swing", upper: "swing", combo: "flurry", jab: "flurry" };
const BALLS = {
  ruth: { ball: "baseball" }, brady: { ball: "football", lob: true }, tiger: { ball: "golf" },
  serena: { ball: "tennis" }, gretzky: { ball: "puck" },
};

export function kitFor(f) {
  if (f.id === "bolt") {
    return {
      special: { type: "dash", name: "Lightning Dash", through: true, speed: 780, dmg: 11, st: 110 },
      super: { type: "rush", name: "9.58" },
      win: "win-bolt", desc: "Lightning Dash blows straight through them and out the other side. Super: 9.58 — a blur of hands.",
    };
  }
  const sig = f.moves.find((m) => m.sig) || f.moves[0];
  const type = BALLS[f.id] ? "proj" : BY_KIND[sig.kind] || "swing";
  return { special: { type, name: sig.name, ...BALLS[f.id] }, super: { type, name: f.star, power: 1.7, ...BALLS[f.id] }, win: "win" };
}

function fighter(f, x, dir, cpu) {
  const R = rig(f, 130);
  const heavy = f.wt > 280 ? 0.85 : 1;
  return {
    f, R, kit: kitFor(f), cpu, x, y: 0, vx: 0, vy: 0, dir,
    hp: 100, meter: 0, wins: 0, st: "idle", t: 0, mv: null, hits: 0, airUsed: false,
    hold: {}, buf: null, combo: 0, aiT: 0, proj: null, flash: 0,
    dmgMul: 0.72 + f.pow * 0.055, take: 1.25 - f.chin * 0.05,
    walk: 60 + f.spd * 10, quick: 1.15 - f.spd * 0.025, jumpV: (600 + f.spd * 12) * heavy,
    kbMul: clamp(220 / f.wt, 0.4, 1.6),
  };
}

export class Brawl {
  constructor(me, foe, { rank = 4, diff = "pro", seed = 1 } = {}) {
    this.r = rng(seed);
    this.p = fighter(me, 120, 1, false);
    this.o = fighter(foe, 280, -1, true);
    this.lvl = clamp(0.3 + rank * 0.08 + (diff === "rookie" ? -0.15 : diff === "legend" ? 0.15 : 0), 0.12, 0.95);
    this.round = 1; this.phase = "intro"; this.pt = 0; this.clock = ROUND_MS;
    this.events = []; this.fx = []; this.balls = [];
    this.stop = 0; this.freeze = null; this.slow = 1; this.result = null; this.time = 0;
    this.emit("bell", { start: true });
  }

  emit(k, extra) { this.events.push({ k, ...extra }); }
  pop(text, x, y, color = "#fff", size = 18) { this.fx.push({ kind: "text", text, x, y, color, size, t: 0, life: 900 }); }
  spark(x, y, big, color = "#fff6a0") { this.fx.push({ kind: "spark", x, y, big, color, t: 0, life: 260 }); }

  // ----- input ---------------------------------------------------------------------
  hold(name, on) { this.p.hold[name] = on; }
  press(name) { this.p.buf = { name, t: 260 }; }

  // ----- the clock ---------------------------------------------------------------------
  step(dt) {
    this.time += dt;
    for (const e of this.fx) e.t += dt;
    this.fx = this.fx.filter((e) => e.t < e.life);
    if (this.freeze) { this.freeze.t += dt; if (this.freeze.t >= this.freeze.dur) { const go = this.freeze.go; this.freeze = null; go(); } return; }
    if (this.stop > 0) { this.stop -= dt; return; }
    dt *= this.slow;
    this.pt += dt;
    const P = this.p, O = this.o;
    switch (this.phase) {
      case "intro":
        if (this.pt > 1500) { this.phase = "fight"; this.pt = 0; this.emit("fight"); }
        break;
      case "fight":
        this.clock -= dt;
        if (this.clock <= 0) { this.clock = 0; this.endRound(null); }
        break;
      case "ko":
        if (this.pt > 700) this.slow = 1;
        if (this.pt > 2400) this.nextRound();
        break;
      case "time":
        if (this.pt > 2000) this.nextRound();
        break;
      default: break;
    }
    const live = this.phase === "fight";
    if (live) { this.ai(O, P, dt); this.control(P, O); this.control(O, P); }
    else for (const F of [P, O]) if (F.st === "walk" || F.st === "idle" || F.st === "crouch") { F.st = F.st === "walk" || F.st === "crouch" ? "idle" : F.st; F.vx = 0; }
    this.move(P, O, dt); this.move(O, P, dt);
    this.attack(P, O); this.attack(O, P);
    this.pushApart(P, O);
    this.stepBalls(dt);
    if (this.phase === "ko" || this.phase === "time") {
      const w = this.roundWinner;
      if (w && this.pt > 900 && (w.st === "idle" || w.st === "walk")) { w.st = "win"; w.t = 0; }
    }
  }

  endRound(loser) {
    const P = this.p, O = this.o;
    let w = loser ? (loser === P ? O : P) : P.hp === O.hp ? null : P.hp > O.hp ? P : O;
    this.roundWinner = w;
    if (w) w.wins++;
    if (loser) { this.phase = "ko"; this.slow = 0.3; this.emit("ko"); this.pop("K.O.", BW / 2, 120, "#ff5b4a", 48); }
    else { this.phase = "time"; this.emit("time"); this.pop("TIME", BW / 2, 120, "#ffd23f", 40); }
    if (w && w.hp >= 100) this.fx.push({ kind: "text", text: "PERFECT", x: BW / 2, y: 160, color: "#5ac8fa", size: 24, t: -300, life: 1800 });
    this.pt = 0;
  }

  nextRound() {
    const P = this.p, O = this.o;
    if (P.wins >= 2 || O.wins >= 2 || this.round >= 5) {
      if (this.phase === "over") return;
      this.phase = "over"; this.pt = 0;
      const win = P.wins > O.wins;
      this.result = { win, wins: P.wins, losses: O.wins };
      this.emit("over", { win });
      return;
    }
    this.round++;
    for (const [F, x, d] of [[P, 120, 1], [O, 280, -1]]) Object.assign(F, { x, y: 0, vx: 0, vy: 0, dir: d, hp: 100, st: "idle", t: 0, mv: null, hold: F.cpu ? {} : F.hold, buf: null, combo: 0, proj: null });
    this.balls = []; this.clock = ROUND_MS; this.phase = "intro"; this.pt = 0; this.slow = 1;
    this.emit("bell", { start: true });
  }

  actionable(F) { return F.st === "idle" || F.st === "walk" || F.st === "crouch"; }
  grounded(F) { return F.y <= 0 && F.vy >= 0; }

  start(F, st, mv) { F.st = st; F.t = 0; F.mv = mv; F.hits = 0; }

  // ----- turning input into a state ------------------------------------------------------
  control(F, O) {
    const b = F.buf;
    if (b) { b.t -= 1000 / 120; if (b.t <= 0) F.buf = null; }
    // cancel a jab or low punch that connected into anything
    if (F.st === "attack" && F.mv.cancel && F.hits > 0 && F.t > F.mv.st + F.mv.act * 0.5 && b && b.name !== "up") { F.st = "idle"; }
    if (F.st === "jump" && b && !F.airUsed && (b.name === "punch" || b.name === "kick")) {
      F.airUsed = true; F.buf = null; this.start(F, "air", MOVES[b.name === "kick" ? "jkick" : "jpunch"]); this.emit("swing");
      return;
    }
    if (!this.actionable(F)) return;
    F.dir = Math.sign(O.x - F.x) || F.dir;
    if (b) {
      F.buf = null;
      const crouch = F.hold.down;
      if (b.name === "punch") { this.start(F, "attack", MOVES[crouch ? "lowp" : "jab"]); this.emit("swing"); return; }
      if (b.name === "kick") { this.start(F, "attack", MOVES[crouch ? "sweep" : "kick"]); this.emit("swing"); return; }
      if (b.name === "special") { this.special(F, F.kit.special, false); return; }
      if (b.name === "super") { if (F.meter >= 100) { this.special(F, F.kit.super, true); return; } this.emit("nope"); }
      if (b.name === "up") {
        const d = F.hold.left ? -1 : F.hold.right ? 1 : 0;
        F.st = "jump"; F.t = 0; F.vy = -F.jumpV; F.vx = d * F.walk * 1.25; F.airUsed = false; this.emit("jump");
        return;
      }
    }
    if (F.hold.down) { F.st = "crouch"; F.vx = 0; return; }
    const d = F.hold.left ? -1 : F.hold.right ? 1 : 0;
    if (d) { if (F.st !== "walk") F.t = 0; F.st = "walk"; F.vx = d * F.walk * (d === F.dir ? 1 : 0.8); }
    else { if (F.st !== "idle") F.t = 0; F.st = "idle"; F.vx = 0; }
  }

  guarding(F, A, h) {
    if (!(this.actionable(F) || F.st === "blockstun") || F.y > 0) return false;
    if (Math.sign(A.x - F.x) !== F.dir && Math.abs(A.x - F.x) > 6) return false;
    const away = F.dir > 0 ? F.hold.left : F.hold.right;
    if (F.hold.down) return h !== "high";
    if (away) return h !== "low";
    return false;
  }

  special(F, sp, isSuper) {
    if (isSuper) {
      F.meter = 0;
      this.emit("super", { name: sp.name });
      this.freeze = { t: 0, dur: 650, who: F, name: sp.name, go: () => this.special(F, sp, false) };
      F.st = "special"; F.t = 0; F.mv = null; F.vx = 0;
      return;
    }
    const pow = sp.power || 1;
    F.dir = Math.sign(this.other(F).x - F.x) || F.dir;
    this.emit("special", { name: sp.name });
    if (F === this.p || this.r() < 0.5) this.pop(sp.name.toUpperCase(), F.x, FLOOR - F.R.h - 26, F.cpu ? "#ff9a8a" : "#ffd23f", 14);
    const q = F.quick;
    switch (sp.type) {
      case "dash": this.start(F, "special", { sp, type: "dash", st: (sp.st || 170) * q, act: 300, rec: 300 * q, dmg: (sp.dmg || 12) * pow, reach: 0.45, h: "mid", hs: 360, kb: 200, kd: pow > 1 || F.f.wt > 250, speed: sp.speed || 540, through: sp.through }); break;
      case "slam": this.start(F, "special", { sp, type: "slam", st: 160 * q, act: 9999, rec: 320 * q, dmg: 14 * pow, reach: 0.6, h: "high", hs: 400, kb: 160, kd: true }); break;
      case "swing": this.start(F, "special", { sp, type: "swing", st: 360 * q, act: 110, rec: 420 * q, dmg: 15 * pow, reach: 0.74, h: "mid", hs: 420, kb: 260, kd: true }); break;
      case "flurry": this.start(F, "special", { sp, type: "flurry", st: 110 * q, act: 5 * 90, rec: 300 * q, dmg: 3.2 * pow, reach: 0.54, h: "mid", hs: 220, kb: 40, every: 90, n: 5 }); break;
      case "proj":
        if (F.proj) { F.st = "idle"; this.emit("nope"); return; }
        this.start(F, "special", { sp, type: "proj", st: 260 * q, act: 1, rec: 320 * q, dmg: 9 * pow, pow }); break;
      case "rush": this.start(F, "special", { sp, type: "rush", st: 60, act: 420, rec: 380, dmg: 3.4, reach: 0.5, h: "mid", hs: 300, kb: 0, speed: 900, n: 8, every: 70 }); break;
      default: break;
    }
  }

  other(F) { return F === this.p ? this.o : this.p; }

  // ----- physics and timers ---------------------------------------------------------------
  move(F, O, dt) {
    F.t += dt;
    if (F.flash > 0) F.flash -= dt;
    const s = dt / 1000;
    const mv = F.mv;
    switch (F.st) {
      case "attack": {
        if (F.t >= mv.st + mv.act + mv.rec) { F.st = F.hold.down ? "crouch" : "idle"; F.t = 0; F.mv = null; }
        F.vx *= 0.8;
        break;
      }
      case "special": this.specialTick(F, O, dt); break;
      case "hitstun": case "blockstun":
        if (F.t >= F.stun) { F.st = "idle"; F.t = 0; F.combo = 0; }
        F.vx *= 0.88;
        break;
      case "down":
        if (F.y <= 0 && F.vy >= 0 && F.t > 220) F.vx *= 0.8;
        if (F.t > 900 && F.hp > 0) { F.st = "getup"; F.t = 0; }
        break;
      case "getup": if (F.t > 320) { F.st = "idle"; F.t = 0; } break;
      default: break;
    }
    // gravity
    if (F.y > 0 || F.vy < 0) {
      F.vy += GRAV * s; F.y -= F.vy * s;
      if (F.y <= 0) {
        F.y = 0;
        const land = F.vy; F.vy = 0;
        if (F.st === "jump" || F.st === "air") { F.st = "idle"; F.t = 0; F.mv = null; F.vx = 0; }
        if (F.st === "special" && F.mv?.type === "slam" && !F.mv.landed) { F.mv.landed = true; F.mv.landT = F.t; this.emit("thud"); this.shake = 8; }
        if (F.st === "down" && land > 300) { F.vy = -land * 0.25; F.y = 0.01; this.emit("thud"); }
      }
    }
    F.x += F.vx * s;
    F.x = clamp(F.x, WALL_L + F.R.half, WALL_R - F.R.half);
  }

  specialTick(F, O, dt) {
    const mv = F.mv;
    if (!mv) { return; } // waiting out a super freeze
    const t = F.t;
    const end = () => { F.st = "idle"; F.t = 0; F.mv = null; F.vx = 0; };
    switch (mv.type) {
      case "dash": case "rush": {
        if (t >= mv.st && t < mv.st + mv.act && !mv.done) F.vx = F.dir * mv.speed;
        else F.vx *= 0.75;
        if (mv.type === "rush" && mv.locked) {
          F.vx = 0;
          const k = Math.floor((t - mv.lockT) / mv.every);
          if (k > mv.hitN && mv.hitN < mv.n) { mv.hitN++; this.land(F, O, { ...mv, kd: mv.hitN === mv.n, kb: mv.hitN === mv.n ? 260 : 0, dmg: mv.hitN === mv.n ? 8 : mv.dmg, hs: 260 }, mv.hitN === mv.n); }
          if (mv.hitN >= mv.n && t > mv.lockT + mv.n * mv.every + 300) end();
          return;
        }
        if (t > mv.st + mv.act + mv.rec) end();
        break;
      }
      case "slam": {
        if (t >= mv.st && !mv.jumped) {
          mv.jumped = true; F.vy = -F.jumpV * 1.05; const air = (2 * F.jumpV * 1.05) / GRAV;
          F.vx = clamp((O.x - F.x) / air, -260, 260);
        }
        if (mv.landed) { F.vx = 0; if (t > mv.landT + mv.rec) end(); }
        break;
      }
      case "proj": {
        if (t >= mv.st && !mv.thrown) {
          mv.thrown = true;
          const sp = mv.sp, lob = sp.lob;
          const ball = { owner: F, kind: sp.ball || "orb", x: F.x + F.dir * F.R.h * 0.25, y: FLOOR - F.R.h * 0.62, vx: F.dir * (lob ? 230 : 340) * (mv.pow > 1 ? 1.25 : 1), vy: lob ? -480 : 0, dmg: mv.dmg, big: mv.pow > 1, spin: 0, t: 0 };
          this.balls.push(ball); F.proj = ball; this.emit("throw");
        }
        if (t > mv.st + mv.rec) end();
        break;
      }
      default:
        if (t > mv.st + mv.act + mv.rec) end();
        break;
    }
  }

  // ----- hitting -------------------------------------------------------------------------------
  attack(A, D) {
    const mv = A.mv;
    if (!mv || (A.st !== "attack" && A.st !== "air" && A.st !== "special")) return;
    if (D.st === "down" || D.st === "getup" || D.hp <= 0) return;
    const t = A.t;
    let active = t >= mv.st && t < mv.st + mv.act;
    if (mv.type === "slam") active = mv.landed && t - mv.landT < 90 && !mv.hit;
    if (mv.type === "proj" || !active) return;
    if (mv.type === "rush" && mv.locked) return;
    if (mv.every && mv.type === "flurry") { const k = Math.floor((t - mv.st) / mv.every); if (k < A.hits) return; }
    else if (A.hits > 0) return;
    // reach
    const front = (D.x - A.x) * A.dir;
    if (front < -D.R.half * 0.6) return;
    if (front - D.R.half > mv.reach * A.R.h) return;
    if (mv.air) { if (A.y > D.R.h * 0.95 || A.y < D.y - A.R.h * 0.5) return; }
    else if (mv.type !== "slam") { if (D.y > A.R.h * (mv.h === "low" ? 0.08 : 0.45)) return; }
    else if (D.y > 20) return;
    A.hits++;
    if (mv.type === "slam") mv.hit = true;
    if (mv.type === "rush") { mv.locked = true; mv.lockT = t; mv.hitN = 0; A.vx = 0; D.vx = 0; D.st = "hitstun"; D.stun = 2000; D.t = 0; this.spark(D.x, FLOOR - D.R.h * 0.6, true, "#ffd23f"); return; }
    if (mv.through && mv.type === "dash") mv.passed = true;
    if (this.guarding(D, A, mv.h)) {
      D.st = "blockstun"; D.t = 0; D.stun = Math.max(140, (mv.hs || 300) * 0.6); D.vx = A.dir * (mv.kb || 80) * 0.8 * D.kbMul;
      const chip = A.st === "special" ? mv.dmg * 0.12 * A.dmgMul : 0;
      D.hp = Math.max(1, D.hp - chip); D.meter = Math.min(100, D.meter + 3);
      if (mv.type === "dash" && !mv.through) { mv.done = true; A.vx = -A.dir * 120; }
      this.spark((A.x + D.x) / 2, FLOOR - D.R.h * (mv.h === "low" ? 0.2 : 0.62), false, "#9fd8ff");
      this.emit("block"); this.stop = 50;
      return;
    }
    this.land(A, D, mv, false);
    if (mv.type === "dash" && !mv.through) { mv.done = true; }
  }

  land(A, D, mv, last) {
    const chain = D.st === "hitstun" || (D.st === "down" && D.y > 0);
    A.combo = chain ? A.combo + 1 : 1;
    const scale = Math.pow(0.88, Math.max(0, A.combo - 1));
    const dmg = mv.dmg * A.dmgMul * D.take * scale;
    D.hp = Math.max(0, D.hp - dmg);
    A.meter = Math.min(100, A.meter + 6 + dmg * 0.6); D.meter = Math.min(100, D.meter + 4);
    D.flash = 90;
    const air = D.y > 0;
    if (mv.kd || air || D.hp <= 0) {
      D.st = "down"; D.t = 0; D.vx = A.dir * Math.max(140, mv.kb || 0) * D.kbMul; D.vy = -(air ? 380 : 300) * Math.min(1.2, D.kbMul + 0.3); D.y = Math.max(D.y, 0.01);
    } else {
      D.st = "hitstun"; D.t = 0; D.stun = mv.hs; D.vx = A.dir * (mv.kb || 0) * D.kbMul;
    }
    D.mv = null;
    // pushed into the wall: the attacker is the one who slides back
    if ((D.x <= WALL_L + D.R.half + 2 || D.x >= WALL_R - D.R.half - 2) && !mv.through) A.vx = -A.dir * (mv.kb || 60) * 0.6;
    const big = dmg >= 9 || mv.kd;
    this.spark(D.x - A.dir * D.R.half * 0.3, FLOOR - D.y - D.R.h * (mv.h === "low" ? 0.18 : mv.h === "high" ? 0.8 : 0.62), big);
    this.stop = big ? 90 : 55;
    this.emit("hit", { big, mine: A === this.p, dmg });
    if (A.combo >= 3) this.pop(`${A.combo} HIT`, A === this.p ? 70 : BW - 70, 92, A === this.p ? "#ffd23f" : "#ff9a8a", 16);
    if (D.hp <= 0 && this.phase === "fight") this.endRound(D);
  }

  stepBalls(dt) {
    const s = dt / 1000;
    for (const b of this.balls) {
      b.t += dt; b.spin += dt * 0.02;
      b.x += b.vx * s; if (b.vy || b.kind === "football") { b.vy += GRAV * 0.45 * s; b.y += b.vy * s; }
      const D = this.other(b.owner);
      const dx = Math.abs(b.x - D.x), top = FLOOR - D.y - (D.st === "crouch" ? D.R.h * 0.72 : D.R.h);
      if (!b.dead && dx < D.R.half && b.y > top && b.y < FLOOR - D.y && D.st !== "down" && D.st !== "getup") {
        b.dead = true;
        if (this.guarding(D, b.owner, b.vy > 50 ? "high" : "mid")) { D.st = "blockstun"; D.t = 0; D.stun = 200; D.vx = Math.sign(b.vx) * 60; D.hp = Math.max(1, D.hp - b.dmg * 0.12); this.spark(b.x, b.y, false, "#9fd8ff"); this.emit("block"); }
        else this.land(b.owner, D, { dmg: b.dmg, hs: 380, kb: 140, kd: b.big, h: "mid" }, false);
      }
      if (b.x < -20 || b.x > BW + 20 || b.y > FLOOR + 4) b.dead = true;
    }
    for (const b of this.balls) if (b.dead && b.owner.proj === b) b.owner.proj = null;
    this.balls = this.balls.filter((b) => !b.dead);
  }

  pushApart(A, B) {
    const through = (F) => F.mv && F.mv.through && F.st === "special";
    if (through(A) || through(B)) return;
    if (Math.abs(A.y - B.y) > Math.min(A.R.h, B.R.h) * 0.6) return;
    const gap = A.R.half + B.R.half, d = B.x - A.x;
    if (Math.abs(d) >= gap) return;
    const over = (gap - Math.abs(d)) / 2, sgn = Math.sign(d) || 1;
    A.x -= sgn * over; B.x += sgn * over;
    for (const F of [A, B]) F.x = clamp(F.x, WALL_L + F.R.half, WALL_R - F.R.half);
    if (Math.abs(B.x - A.x) < gap - 1) { // pinned on a wall: the other one gives
      if (A.x <= WALL_L + A.R.half + 1 || A.x >= WALL_R - A.R.half - 1) B.x = A.x + sgn * gap;
      else A.x = B.x - sgn * gap;
    }
  }

  // ----- the computer ------------------------------------------------------------------------
  ai(me, op, dt) {
    me.aiT -= dt;
    if (me.aiT > 0) return;
    const L = this.lvl, r = this.r;
    me.aiT = lerp(330, 120, L) * (0.7 + r() * 0.6);
    const H = me.hold; H.left = H.right = H.down = false;
    const toward = Math.sign(op.x - me.x) || 1, fwd = toward > 0 ? "right" : "left", back = toward > 0 ? "left" : "right";
    const gap = Math.abs(op.x - me.x) - me.R.half - op.R.half;
    const reach = (m) => MOVES[m].reach * me.R.h - me.R.half * 0.6;
    const threat = (op.st === "attack" || op.st === "air" || op.st === "special") && op.mv && op.t < (op.mv.st || 0) + (op.mv.act || 0);
    const ball = this.balls.find((b) => b.owner === op && Math.abs(b.x - me.x) < 150);
    if (!this.actionable(me) && me.st !== "blockstun") return;
    if ((threat || ball) && r() < L * 0.9) {
      const h = ball ? (ball.vy > 50 ? "high" : "mid") : op.mv.h || "mid";
      if (ball && r() < 0.35) { me.buf = { name: "up", t: 200 }; H[fwd] = true; return; }
      if (h === "low") H.down = true; else if (h === "high") H[back] = true; else if (r() < 0.5) H.down = true; else H[back] = true;
      me.aiT = 180;
      return;
    }
    const recovering = op.mv && (op.st === "attack" || op.st === "special") && op.t > (op.mv.st || 0) + (op.mv.act || 0);
    if (recovering && gap < reach("kick") + 10 && r() < L) { me.buf = { name: r() < 0.5 ? "kick" : "punch", t: 200 }; return; }
    if (op.y > 30 && gap < 90 && op.vy >= 0 && r() < L * 0.6) { me.buf = { name: "kick", t: 150 }; return; }
    const sp = me.kit.special.type;
    if (me.meter >= 100 && gap < (sp === "proj" ? 400 : sp === "dash" || sp === "rush" ? 220 : 70) && r() < 0.55) { me.buf = { name: "super", t: 200 }; return; }
    if (gap < reach("kick")) {
      const roll = r();
      if (op.st === "crouch" && roll < 0.35) { if (r() < 0.5 && sp === "slam") me.buf = { name: "special", t: 200 }; else { me.buf = { name: "up", t: 200 }; H[fwd] = true; } return; }
      if (roll < 0.3) me.buf = { name: "punch", t: 200 };
      else if (roll < 0.55) me.buf = { name: "kick", t: 200 };
      else if (roll < 0.68) { H.down = true; me.buf = { name: r() < 0.6 ? "kick" : "punch", t: 200 }; }
      else if (roll < 0.78 && sp !== "proj") me.buf = { name: "special", t: 200 };
      else if (roll < 0.88) H[back] = true;
      else H.down = true;
      return;
    }
    if (sp === "proj" && !me.proj && gap > 90 && r() < 0.3 + L * 0.2) { me.buf = { name: "special", t: 200 }; return; }
    if ((sp === "dash" || sp === "slam") && gap < 170 && gap > 40 && r() < 0.12 + L * 0.12) { me.buf = { name: "special", t: 200 }; return; }
    if (gap < 150 && r() < 0.1 + L * 0.08) { me.buf = { name: "up", t: 200 }; H[fwd] = true; return; }
    if (r() < 0.85) H[fwd] = true;
  }
}

// ----- drawing ---------------------------------------------------------------------------------
let stage = null;
function stageLayer() {
  if (stage || typeof document === "undefined") return stage;
  stage = document.createElement("canvas"); stage.width = BW * 2; stage.height = BH * 2;
  const c = stage.getContext("2d"); c.scale(2, 2);
  const g = c.createLinearGradient(0, 0, 0, FLOOR);
  g.addColorStop(0, "#1b1540"); g.addColorStop(0.55, "#6b2f7a"); g.addColorStop(1, "#ff8a5c");
  c.fillStyle = g; c.fillRect(0, 0, BW, FLOOR);
  c.fillStyle = "#ffd27a"; c.beginPath(); c.arc(300, FLOOR - 60, 34, 0, Math.PI * 2); c.fill();
  let s = 11; const r = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  for (const [base, col, win] of [[110, "#3a2258", "#ffcf6a55"], [70, "#22143a", "#ffdf8a88"]]) {
    let x = -10;
    while (x < BW) {
      const w = 22 + r() * 40, h = base + r() * 70;
      c.fillStyle = col; c.fillRect(x, FLOOR - h, w, h);
      c.fillStyle = win;
      for (let wy = FLOOR - h + 8; wy < FLOOR - 14; wy += 10) for (let wx = x + 4; wx < x + w - 5; wx += 8) if (r() < 0.35) c.fillRect(wx, wy, 3, 4);
      x += w + 2;
    }
  }
  // fence, then the court
  c.strokeStyle = "#ffffff22"; c.lineWidth = 1;
  for (let x = -40; x < BW + 40; x += 12) { c.beginPath(); c.moveTo(x, FLOOR - 70); c.lineTo(x + 40, FLOOR); c.moveTo(x + 40, FLOOR - 70); c.lineTo(x, FLOOR); c.stroke(); }
  c.fillStyle = "#5a5d6e"; c.fillRect(0, FLOOR - 72, BW, 3);
  const fg = c.createLinearGradient(0, FLOOR, 0, BH);
  fg.addColorStop(0, "#3d4152"); fg.addColorStop(1, "#1d1f29");
  c.fillStyle = fg; c.fillRect(0, FLOOR, BW, BH - FLOOR);
  c.strokeStyle = "#e8e8e8aa"; c.lineWidth = 2;
  c.beginPath(); c.moveTo(0, FLOOR + 14); c.lineTo(BW, FLOOR + 14); c.stroke();
  c.beginPath(); c.ellipse(BW / 2, FLOOR + 22, 60, 12, 0, 0, Math.PI * 2); c.stroke();
  return stage;
}

function poseOf(F, now, phase) {
  const R = F.R, mv = F.mv, t = F.t;
  const e3 = (st, act, rec) => (t < st ? t / st : t < st + act ? 1 : Math.max(0, 1 - (t - st - act) / Math.max(1, rec)));
  switch (F.st) {
    case "walk": return pose("walk", R, now);
    case "crouch": return pose("crouch", R, now);
    case "jump": return pose("jump", R, now);
    case "air": return pose(mv.pose, R, now, clamp(t / mv.st, 0, 1));
    case "attack": return pose(mv.pose, R, now, e3(mv.st, mv.act, mv.rec));
    case "blockstun": return pose(F.hold.down ? "cblock" : "block", R, now);
    case "hitstun": return pose(F.y > 0 ? "air-hit" : "hit", R, now);
    case "down": return pose("down", R, now, clamp(t / 250, 0, 1));
    case "getup": return mixPose(pose("down", R, now, 1), pose("crouch", R, now), clamp(t / 320, 0, 1));
    case "win": return pose(F.kit.win || "win", R, now);
    case "special": {
      if (!mv) return pose("windup", R, now);
      switch (mv.type) {
        case "dash": case "rush":
          if (mv.locked) return pose("flurry", R, now);
          return t < mv.st ? pose("crouch", R, now) : t < mv.st + mv.act ? pose("dash", R, now) : pose("stand", R, now);
        case "slam":
          if (!mv.jumped) return pose("crouch", R, now);
          if (mv.landed) return pose("slam", R, now, 1);
          return pose("slam", R, now, clamp(F.vy / 600 + 0.3, 0, 1));
        case "swing": return t < mv.st ? pose("windup", R, now) : t < mv.st + mv.act ? pose("swing", R, now) : mixPose(pose("swing", R, now), pose("stand", R, now), clamp((t - mv.st - mv.act) / mv.rec, 0, 1));
        case "flurry": return t < mv.st ? pose("windup", R, now) : t < mv.st + mv.act ? pose("flurry", R, now) : pose("stand", R, now);
        case "proj": return pose("throw", R, now, clamp((t - mv.st * 0.5) / (mv.st * 0.5), 0, 1));
        default: return pose("stand", R, now);
      }
    }
    default:
      if (phase === "intro") return pose("stand", R, now);
      return pose("stand", R, now);
  }
}

function drawBall(ctx, b, now) {
  const x = b.x, y = b.y, k = b.big ? 1.5 : 1;
  ctx.save(); ctx.translate(x, y);
  ctx.globalAlpha = 0.25; ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.ellipse(-Math.sign(b.vx) * 10, 0, 10 * k, 3 * k, 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
  ctx.rotate(b.spin);
  switch (b.kind) {
    case "baseball": ctx.fillStyle = "#f6f3ea"; ctx.beginPath(); ctx.arc(0, 0, 5 * k, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = "#c8102e"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(-4 * k, 0, 3.5 * k, -0.9, 0.9); ctx.stroke(); ctx.beginPath(); ctx.arc(4 * k, 0, 3.5 * k, Math.PI - 0.9, Math.PI + 0.9); ctx.stroke(); break;
    case "football": ctx.rotate(-b.spin + Math.atan2(b.vy, b.vx)); ctx.fillStyle = "#7a4a26"; ctx.beginPath(); ctx.ellipse(0, 0, 8 * k, 4.5 * k, 0, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(3, 0); ctx.stroke(); break;
    case "golf": ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(0, 0, 3.2 * k, 0, Math.PI * 2); ctx.fill(); break;
    case "tennis": ctx.fillStyle = "#d7f032"; ctx.beginPath(); ctx.arc(0, 0, 4.5 * k, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(-3 * k, 0, 3 * k, -1, 1); ctx.stroke(); break;
    case "puck": ctx.rotate(-b.spin); ctx.fillStyle = "#111"; ctx.beginPath(); ctx.ellipse(0, 0, 7 * k, 3 * k, 0, 0, Math.PI * 2); ctx.fill(); break;
    default: ctx.fillStyle = "#ffd23f"; ctx.beginPath(); ctx.arc(0, 0, 6 * k, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function text(ctx, s, x, y, size, color, align = "center") {
  ctx.font = `900 ${size}px system-ui, sans-serif`; ctx.textAlign = align; ctx.textBaseline = "middle";
  ctx.lineWidth = Math.max(3, size / 6); ctx.strokeStyle = "#000"; ctx.strokeText(s, x, y);
  ctx.fillStyle = color; ctx.fillText(s, x, y);
}

function hud(ctx, g) {
  const P = g.p, O = g.o;
  const bar = (x, w, frac, right, color) => {
    ctx.fillStyle = "#000a"; ctx.fillRect(x - 1, 9, w + 2, 12);
    ctx.fillStyle = "#552"; ctx.fillRect(x, 10, w, 10);
    ctx.fillStyle = color;
    const fw = w * clamp(frac, 0, 1);
    ctx.fillRect(right ? x + w - fw : x, 10, fw, 10);
  };
  const hc = (v) => (v > 50 ? "#3ddc97" : v > 25 ? "#ffcb05" : "#ff5b4a");
  bar(10, 160, P.hp / 100, true, hc(P.hp));
  bar(BW - 170, 160, O.hp / 100, false, hc(O.hp));
  text(ctx, P.f.short, 12, 30, 11, "#fff", "left");
  text(ctx, O.f.short, BW - 12, 30, 11, "#fff", "right");
  for (let i = 0; i < 2; i++) {
    ctx.fillStyle = P.wins > i ? "#ffd23f" : "#0008"; ctx.beginPath(); ctx.arc(160 - i * 12, 30, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = O.wins > i ? "#ffd23f" : "#0008"; ctx.beginPath(); ctx.arc(BW - 160 + i * 12, 30, 4, 0, Math.PI * 2); ctx.fill();
  }
  text(ctx, String(Math.ceil(g.clock / 1000)), BW / 2, 17, 20, g.clock < 10000 ? "#ff5b4a" : "#fff");
  const meter = (x, F, right) => {
    const full = F.meter >= 100;
    ctx.fillStyle = "#000a"; ctx.fillRect(x - 1, BH - 15, 122, 9);
    ctx.fillStyle = full ? (Math.floor(g.time / 120) % 2 ? "#ffd23f" : "#fff6a0") : "#3a7bff";
    const fw = 120 * F.meter / 100;
    ctx.fillRect(right ? x + 120 - fw : x, BH - 14, fw, 7);
    text(ctx, full ? "★ SUPER" : "SUPER", right ? x + 120 : x, BH - 24, 9, full ? "#ffd23f" : "#ffffff88", right ? "right" : "left");
  };
  meter(10, P, false); meter(BW - 130, O, true);
}

export function drawBrawl(ctx, g, now) {
  ctx.save();
  if (g.shake > 0) { ctx.translate((Math.random() - 0.5) * g.shake, (Math.random() - 0.5) * g.shake); g.shake *= 0.85; if (g.shake < 0.5) g.shake = 0; }
  const bg = stageLayer();
  if (bg) ctx.drawImage(bg, 0, 0, BW, BH);
  const P = g.p, O = g.o;
  for (const F of [P, O]) shadow(ctx, F.x, FLOOR + 2, F.R, F.y / 200);
  const order = (P.st === "attack" || P.st === "special" || P.st === "air") ? [O, P] : [P, O];
  for (const F of order) {
    const pz = poseOf(F, now, g.phase);
    const hot = F.st === "special" && F.mv && (F.mv.type === "dash" || F.mv.type === "rush") && F.t >= F.mv.st;
    if (hot && F.f.id === "bolt") for (let i = 1; i <= 3; i++) drawSide(ctx, F.R, F.x - F.dir * i * 16, FLOOR - F.y, F.dir, pz, now, { alpha: 0.18 * (4 - i) / 3, glow: "#ffd23f" });
    drawSide(ctx, F.R, F.x, FLOOR - F.y, F.dir, pz, now, { flash: F.flash > 0, glow: g.freeze?.who === F || (F.st === "special" && F.mv?.sp?.power) ? "#ffd23f" : null });
  }
  for (const b of g.balls) drawBall(ctx, b, now);
  for (const e of g.fx) {
    const k = clamp(e.t / e.life, 0, 1);
    if (e.t < 0) continue;
    if (e.kind === "spark") {
      ctx.strokeStyle = e.color; ctx.lineWidth = e.big ? 3 : 2; const rr = (e.big ? 22 : 13) * (0.4 + k);
      ctx.globalAlpha = 1 - k;
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + 0.3; ctx.beginPath(); ctx.moveTo(e.x + Math.cos(a) * rr * 0.4, e.y + Math.sin(a) * rr * 0.4); ctx.lineTo(e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr); ctx.stroke(); }
      ctx.globalAlpha = 1;
    } else if (e.kind === "text") {
      ctx.globalAlpha = 1 - k * k; text(ctx, e.text, e.x, e.y - k * 18, e.size, e.color); ctx.globalAlpha = 1;
    }
  }
  if (g.freeze) {
    const k = clamp(g.freeze.t / 150, 0, 1);
    ctx.fillStyle = `rgba(0,0,0,${0.55 * k})`; ctx.fillRect(0, 0, BW, BH);
    const F = g.freeze.who;
    drawSide(ctx, F.R, F.x, FLOOR - F.y, F.dir, pose("windup", F.R, now), now, { glow: "#ffd23f" });
    text(ctx, g.freeze.name.toUpperCase(), BW / 2, 110, 30, "#ffd23f");
    text(ctx, "★ SUPER ★", BW / 2, 82, 12, "#fff");
  }
  ctx.restore();
  hud(ctx, g);
  if (g.phase === "intro") text(ctx, g.pt < 900 ? (g.round >= 3 && g.p.wins === 1 && g.o.wins === 1 ? "FINAL ROUND" : `ROUND ${g.round}`) : "FIGHT!", BW / 2, 120, g.pt < 900 ? 34 : 44, g.pt < 900 ? "#fff" : "#ffd23f");
}
