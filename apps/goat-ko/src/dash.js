// DASH — a side-scrolling sprint. Bolt runs on his own; you jump hurdles,
// slide under whatever the rest of the roster is throwing, punch through
// legends standing in your lane, and grab ⚡ to fill the Lightning meter.
//
// The scale is real: 40 px is a metre, Bolt is drawn 1.95 m tall, and the
// clock runs in real seconds. He starts below race pace and gets faster every
// 100 m, so a clean first 100 m is around 11.9 s. Breaking his own 9.58 takes
// Lightning (1.8× speed) at the right moments, not just a clean run.

import { BY_ID, ORDER } from "./roster.js";
import { clamp, rng } from "./engine.js";
import { rig, pose, drawSide, shadow, lerp } from "./side.js";

export const DW = 400, DH = 300;
const GROUND = 250, PX = 96, M = 40; // px per metre
const GRAV = 2300, JUMP_V = 640;
const WR = 9.58;
const BALLS = { tiger: "golf", serena: "tennis", ruth: "baseball", brady: "football", gretzky: "puck", jordan: "basketball", shaq: "basketball" };

export class Dash {
  constructor(me, { seed = 1, rivals = ORDER } = {}) {
    this.r = rng(seed);
    this.me = me; this.R = rig(me, 80);
    this.rivals = rivals.filter((id) => id !== me.id);
    this.phase = "ready"; this.pt = 0; this.time = 0; this.runT = 0;
    this.x = 0; this.v = 0; this.y = 0; this.vy = 0;
    this.st = "run"; this.t = 0; this.duck = false;
    this.hearts = 3; this.inv = 0; this.stumble = 0;
    this.meter = 0; this.bolt = 0;
    this.objs = []; this.fx = []; this.events = [];
    this.nextAt = 18 * M; this.segStart = 0; this.splits = []; this.kos = 0; this.best = null;
    this.result = null;
  }

  emit(k, extra) { this.events.push({ k, ...extra }); }
  pop(text, x, y, color = "#fff", size = 14, life = 1000) { this.fx.push({ kind: "text", text, x, y, color, size, t: 0, life }); }

  get metres() { return this.x / M; }
  pace() { return 8.4 + Math.min(3.4, 0.4 * Math.floor(this.metres / 100)); } // m/s

  // ----- input ---------------------------------------------------------------------
  press(a) {
    if (this.phase !== "run") return;
    if (a === "jump") { if (this.y <= 0 && this.st !== "stumble") { this.vy = JUMP_V; this.y = 0.01; this.st = "jump"; this.emit("jump"); } }
    else if (a === "punch") { if (this.st !== "punch" && this.st !== "stumble") { this.st = "punch"; this.t = 0; this.emit("swing"); } }
    else if (a === "bolt") {
      if (this.meter >= 100 && this.bolt <= 0) { this.meter = 0; this.bolt = 2600; this.emit("super"); this.pop("LIGHTNING!", PX + 60, 90, "#ffd23f", 22); }
      else this.emit("nope");
    }
  }
  hold(a, on) { if (a === "duck") this.duck = on; }

  // ----- the clock ---------------------------------------------------------------------
  step(dt) {
    this.time += dt; this.pt += dt;
    for (const e of this.fx) e.t += dt;
    this.fx = this.fx.filter((e) => e.t < e.life);
    if (this.phase === "ready") { if (this.pt > 1800) { this.phase = "run"; this.pt = 0; this.emit("go"); this.pop("GO!", DW / 2, 120, "#ffd23f", 44, 700); } return; }
    if (this.phase === "over") { this.stepObjs(dt, 0); return; }
    const s = dt / 1000;
    this.runT += dt; this.t += dt;
    if (this.inv > 0) this.inv -= dt;
    if (this.bolt > 0) { this.bolt -= dt; if (this.bolt <= 0) this.emit("boltEnd"); }
    if (this.stumble > 0) { this.stumble -= dt; if (this.stumble <= 0 && this.st === "stumble") this.st = "run"; }
    const target = this.pace() * M * (this.bolt > 0 ? 1.8 : 1) * (this.stumble > 0 ? 0.45 : 1);
    this.v = lerp(this.v, target, clamp(dt / (this.v < target ? 260 : 120), 0, 1));
    const before = this.metres;
    this.x += this.v * s;
    // jumping
    if (this.y > 0 || this.vy > 0) {
      this.vy -= GRAV * s * (this.duck ? 1.8 : 1); this.y += this.vy * s;
      if (this.y <= 0) { this.y = 0; this.vy = 0; if (this.st === "jump") this.st = "run"; this.emit("step"); }
    }
    if (this.st === "punch" && this.t > 230) this.st = this.y > 0 ? "jump" : "run";
    // the 100 m splits
    const seg = Math.floor(this.metres / 100);
    if (seg > Math.floor(before / 100)) {
      const split = (this.runT - this.segStart) / 1000;
      this.segStart = this.runT; this.splits.push(split);
      if (this.best == null || split < this.best) this.best = split;
      const wr = split < WR;
      this.pop(`${seg * 100} m · ${split.toFixed(2)} s`, DW / 2, 70, wr ? "#ffd23f" : "#fff", 18, 1800);
      if (wr) { this.pop("WORLD RECORD!", DW / 2, 96, "#ffd23f", 24, 1800); this.emit("record"); } else this.emit("split");
    }
    this.spawn();
    this.stepObjs(dt, this.v);
    this.collide();
  }

  spawn() {
    const r = this.r;
    while (this.nextAt < this.x + DW + 120) {
      const at = this.nextAt, d = this.metres;
      const roll = r();
      const level = Math.min(1, d / 600);
      if (roll < 0.3) this.objs.push({ type: "hurdle", x: at, h: 0.84 * M });
      else if (roll < 0.5 + level * 0.08) {
        const ids = Object.keys(BALLS), who = ids[Math.floor(r() * ids.length)];
        this.objs.push({ type: "ball", x: at + 260, y: GROUND - this.R.h * 0.78, vx: -(150 + r() * 120), kind: BALLS[who], who, spin: 0 });
      } else if (roll < 0.82) {
        const id = this.rivals[Math.floor(r() * this.rivals.length)], f = BY_ID[id];
        const R = rig(f, 80);
        this.objs.push({ type: "rival", x: at, f, R, hp: f.wt > 280 ? 3 : f.wt > 215 ? 2 : 1, t: 0, st: "stand" });
      } else {
        const high = r() < 0.5;
        for (let i = 0; i < 4; i++) this.objs.push({ type: "zap", x: at + i * 26, y: GROUND - (high ? 70 + Math.sin((i / 3) * Math.PI) * 30 : 22) });
      }
      if (this.hearts < 3 && r() < 0.06) this.objs.push({ type: "heart", x: at + 70, y: GROUND - 90 });
      const gapS = lerp(1.25, 0.72, level) + r() * lerp(0.9, 0.5, level);
      this.nextAt = at + gapS * this.pace() * M;
    }
  }

  stepObjs(dt, v) {
    const s = dt / 1000;
    for (const o of this.objs) {
      o.t = (o.t || 0) + dt;
      if (o.type === "ball") { o.x += o.vx * s; o.spin += dt * 0.02; }
      if (o.fly) { o.x += o.fly.vx * s; o.fly.vy += GRAV * 0.6 * s; o.yOff = (o.yOff || 0) + o.fly.vy * s; o.rot = (o.rot || 0) + o.fly.spin * s; }
    }
    this.objs = this.objs.filter((o) => o.x - this.x > -200 && !o.gone && (o.yOff || 0) < 400);
  }

  hurt(o) {
    if (this.inv > 0) return;
    this.hearts--; this.inv = 1300; this.stumble = 480; this.st = "stumble"; this.t = 0;
    this.emit("hurt");
    if (o?.f) this.pop(`“${o.f.win.length > 30 ? o.f.win.slice(0, 28) + "…" : o.f.win}”`, this.sx(o) + 10, GROUND - o.R.h - 18, "#ff9a8a", 11, 1400);
    if (this.hearts <= 0) {
      this.phase = "over"; this.st = "stumble"; this.v = 0;
      this.result = { metres: Math.floor(this.metres), best: this.best, kos: this.kos, splits: this.splits };
      this.emit("over");
    }
  }

  sx(o) { return PX + (o.x - this.x); }

  collide() {
    const R = this.R, ducking = this.duck && this.y <= 0;
    const top = GROUND - this.y - (ducking ? R.h * 0.42 : R.h * 0.92), bot = GROUND - this.y;
    const left = PX - 12, right = PX + 14;
    const punching = this.st === "punch" && this.t > 40 && this.t < 200;
    const reach = PX + R.h * 0.6;
    const blazing = this.bolt > 0;
    for (const o of this.objs) {
      if (o.dead) continue;
      const x = this.sx(o);
      if (o.type === "zap" || o.type === "heart") {
        if (Math.abs(x - PX) < 16 && o.y > top - 8 && o.y < bot + 4) {
          o.gone = true;
          if (o.type === "zap") { this.meter = Math.min(100, this.meter + 9); this.emit("zap"); if (this.meter >= 100) this.pop("⚡ READY", PX, top - 14, "#ffd23f", 13); }
          else { this.hearts = Math.min(3, this.hearts + 1); this.emit("heart"); this.pop("+♥", PX, top - 14, "#ff5b8a", 14); }
        }
        continue;
      }
      if (o.type === "hurdle") {
        if (x + 5 > left && x - 5 < right && bot > GROUND - o.h) {
          o.dead = true; o.fall = 1;
          if (blazing) { this.emit("smash"); continue; }
          this.hurt();
        }
        continue;
      }
      if (o.type === "ball") {
        const by = o.y;
        if ((punching || blazing) && x > PX && x < reach + 6 && by > top - 10 && by < bot) {
          o.dead = true; o.fly = { vx: 420, vy: -380, spin: 12 }; this.meter = Math.min(100, this.meter + 10);
          this.pop("DEFLECTED!", x, by - 16, "#5ac8fa", 12); this.emit("deflect");
          continue;
        }
        if (x > left - 4 && x < right + 4 && by > top && by < bot) {
          o.dead = true;
          if (blazing) { this.emit("smash"); continue; }
          this.hurt();
        }
        continue;
      }
      if (o.type === "rival") {
        const half = o.R.half, rtop = GROUND - o.R.h;
        if ((punching && !o.hitT || blazing) && x - half < reach && x + half > PX) {
          o.hp -= blazing ? 9 : 1; o.hitT = 1;
          this.emit("hit", { big: o.hp <= 0 });
          if (o.hp <= 0) {
            o.dead = true; o.fly = { vx: 260 + this.v * 0.5, vy: -520, spin: 9 }; this.kos++; this.meter = Math.min(100, this.meter + 15);
            this.pop(`${o.f.short} K.O.!`, x, rtop - 16, "#ffd23f", 13);
          } else { o.x += 60 + this.v * 0.36; o.st = "hit"; o.t = 0; this.pop(o.hp > 1 ? "TOUGH!" : "ONE MORE!", x, rtop - 16, "#fff", 11); }
          continue;
        }
        if (this.st !== "punch") o.hitT = 0;
        if (x - half < right && x + half > left && bot > rtop + 4) {
          if (blazing) { o.dead = true; o.fly = { vx: 300 + this.v * 0.5, vy: -560, spin: 10 }; this.kos++; this.emit("hit", { big: true }); continue; }
          if (this.inv <= 0) { this.hurt(o); o.st = "taunt"; o.t = 0; }
        }
      }
    }
  }
}

// ----- drawing ---------------------------------------------------------------------------------
let layers = null;
function makeLayers() {
  if (layers || typeof document === "undefined") return layers;
  const mk = (w, h, fn) => { const c = document.createElement("canvas"); c.width = w * 2; c.height = h * 2; const x = c.getContext("2d"); x.scale(2, 2); fn(x); return c; };
  let s = 5; const r = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  const sky = mk(DW, 200, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 200); g.addColorStop(0, "#0a0f26"); g.addColorStop(1, "#28305a");
    c.fillStyle = g; c.fillRect(0, 0, DW, 200);
    for (const lx of [40, 360]) { c.fillStyle = "#cfd6ff"; for (let i = 0; i < 6; i++) c.fillRect(lx - 15 + (i % 3) * 11, 14 + Math.floor(i / 3) * 8, 8, 5); c.fillStyle = "#555a78"; c.fillRect(lx - 2, 30, 4, 80); }
    const gl = c.createRadialGradient(DW / 2, 0, 10, DW / 2, 0, 260); gl.addColorStop(0, "#ffffff22"); gl.addColorStop(1, "#ffffff00"); c.fillStyle = gl; c.fillRect(0, 0, DW, 200);
  });
  const stands = mk(DW, 120, (c) => {
    c.fillStyle = "#1a1d33"; c.fillRect(0, 0, DW, 120);
    const tones = ["#3a3f66", "#4a4f7a", "#5b3f5a", "#2f3d5e", "#6a5a48", "#7a3a3a", "#3a6a5a"];
    for (let row = 0; row < 8; row++) for (let x = 0; x < DW; x += 7 + (row % 2)) {
      c.fillStyle = tones[Math.floor(r() * tones.length)];
      const y = 10 + row * 13 + r() * 2;
      c.beginPath(); c.arc(x + 3, y, 3, 0, Math.PI * 2); c.fill(); c.fillRect(x, y + 2, 7, 7);
    }
  });
  layers = { sky, stands };
  return layers;
}

function drawBall(ctx, kind, x, y, spin) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(spin);
  switch (kind) {
    case "golf": ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI * 2); ctx.fill(); break;
    case "tennis": ctx.fillStyle = "#d7f032"; ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(-3, 0, 3, -1, 1); ctx.stroke(); break;
    case "baseball": ctx.fillStyle = "#f6f3ea"; ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = "#c8102e"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(-4, 0, 3.5, -0.9, 0.9); ctx.stroke(); break;
    case "football": ctx.fillStyle = "#7a4a26"; ctx.beginPath(); ctx.ellipse(0, 0, 8, 4.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(3, 0); ctx.stroke(); break;
    case "puck": ctx.rotate(-spin); ctx.fillStyle = "#111"; ctx.beginPath(); ctx.ellipse(0, 0, 7, 3, 0, 0, Math.PI * 2); ctx.fill(); break;
    case "basketball": ctx.fillStyle = "#e8742c"; ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = "#3a1a0a"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(7, 0); ctx.moveTo(0, -7); ctx.lineTo(0, 7); ctx.stroke(); break;
    default: break;
  }
  ctx.restore();
}

function text(ctx, s, x, y, size, color, align = "center") {
  ctx.font = `900 ${size}px system-ui, sans-serif`; ctx.textAlign = align; ctx.textBaseline = "middle";
  ctx.lineWidth = Math.max(3, size / 6); ctx.strokeStyle = "#000"; ctx.strokeText(s, x, y);
  ctx.fillStyle = color; ctx.fillText(s, x, y);
}

function zap(ctx, x, y, k = 1) {
  ctx.fillStyle = "#ffd23f"; ctx.strokeStyle = "#7a5a00"; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(x + 2 * k, y - 8 * k); ctx.lineTo(x - 4 * k, y + 1 * k); ctx.lineTo(x, y + 1 * k); ctx.lineTo(x - 2 * k, y + 8 * k); ctx.lineTo(x + 4 * k, y - 1 * k); ctx.lineTo(x, y - 1 * k); ctx.closePath(); ctx.fill(); ctx.stroke();
}

export function drawDash(ctx, g, now) {
  const L = makeLayers();
  const cam = g.x;
  if (L) {
    ctx.drawImage(L.sky, 0, 0, DW, 200);
    const sx = -((cam * 0.2) % DW);
    ctx.drawImage(L.stands, sx, 80, DW, 120); ctx.drawImage(L.stands, sx + DW, 80, DW, 120);
  }
  // advertising boards
  const bx = -((cam * 0.6) % 200);
  for (let i = -1; i < 4; i++) {
    const x = bx + i * 200;
    ctx.fillStyle = i % 2 ? "#14306b" : "#7a1426"; ctx.fillRect(x, 190, 200, 16);
    ctx.fillStyle = "#fff"; ctx.font = "900 10px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(i % 2 ? "G.O.A.T. K.O." : "⚡ 9.58 ⚡", x + 100, 198);
  }
  // the track
  ctx.fillStyle = "#3f7a3a"; ctx.fillRect(0, 206, DW, 6);
  ctx.fillStyle = "#c4532f"; ctx.fillRect(0, 212, DW, DH - 212);
  ctx.strokeStyle = "#ffffffcc"; ctx.lineWidth = 1.5;
  for (const y of [222, 238, GROUND + 6, 272, 290]) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(DW, y); ctx.stroke(); }
  // metre marks every 10 m, a finish line every 100 m
  const first = Math.floor((cam - PX) / (10 * M)) * 10;
  for (let m = first; m < first + 20; m += 10) {
    const x = PX + (m * M - cam);
    if (x < -40 || x > DW + 40) continue;
    if (m % 100 === 0 && m > 0) {
      ctx.fillStyle = "#fff"; ctx.fillRect(x - 2, 212, 4, DH - 212);
      ctx.fillStyle = "#111"; for (let y = 212; y < DH; y += 8) ctx.fillRect(x - 2, y, 4, 4);
      text(ctx, `${m} m`, x, 180, 13, "#ffd23f");
    } else { ctx.fillStyle = "#ffffffaa"; ctx.fillRect(x - 1, 207, 2, 5); ctx.font = "700 8px system-ui"; ctx.fillStyle = "#ffffffaa"; ctx.textAlign = "center"; ctx.fillText(String(m), x, 202); }
  }
  // speed lines
  if (g.bolt > 0) {
    ctx.strokeStyle = "#ffd23f55"; ctx.lineWidth = 2;
    for (let i = 0; i < 10; i++) { const y = 40 + ((i * 53 + now * 0.05) % 200); const x = (DW - ((now * 1.6 + i * 97) % (DW + 80))); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 50, y); ctx.stroke(); }
  }
  // the obstacles
  for (const o of g.objs) {
    const x = g.sx(o);
    if (o.type === "ball" && !o.dead && x > DW + 4 && x < DW + 300 && Math.floor(now / 110) % 2) { text(ctx, "!", DW - 10, o.y, 18, "#ff5b4a"); text(ctx, "▼ duck", DW - 34, o.y + 14, 8, "#ffffffbb"); }
    if (x < -80 || x > DW + 80) continue;
    if (o.type === "hurdle") {
      ctx.save(); ctx.translate(x, GROUND + 4);
      if (o.fall) ctx.rotate(0.9);
      ctx.strokeStyle = "#ddd"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-6, -o.h); ctx.moveTo(6, 0); ctx.lineTo(6, -o.h); ctx.stroke();
      ctx.fillStyle = "#fff"; ctx.fillRect(-8, -o.h - 2, 16, 6); ctx.fillStyle = "#111"; ctx.fillRect(-3, -o.h - 2, 6, 6);
      ctx.restore();
    } else if (o.type === "ball") drawBall(ctx, o.kind, x, o.y + (o.yOff || 0), o.spin);
    else if (o.type === "zap") zap(ctx, x, o.y + Math.sin(now / 200 + o.x) * 2);
    else if (o.type === "heart") { text(ctx, "♥", x, o.y + Math.sin(now / 200) * 3, 18, "#ff5b8a"); }
    else if (o.type === "rival") {
      const P = o.fly ? pose("air-hit", o.R, now) : o.st === "hit" && o.t < 300 ? pose("hit", o.R, now) : o.st === "taunt" && o.t < 900 ? pose("taunt", o.R, now) : pose("stand", o.R, now + o.x);
      if (!o.fly) shadow(ctx, x, GROUND + 2, o.R);
      ctx.save();
      if (o.fly) { ctx.translate(x, GROUND + (o.yOff || 0) - o.R.h * 0.5); ctx.rotate(o.rot || 0); ctx.translate(-x, -(GROUND - o.R.h * 0.5)); }
      drawSide(ctx, o.R, x, GROUND, -1, P, now);
      ctx.restore();
      if (!o.fly && o.hp > 1) { for (let i = 0; i < o.hp; i++) { ctx.fillStyle = "#ff5b4a"; ctx.fillRect(x - o.hp * 4 + i * 8, GROUND - o.R.h - 10, 6, 3); } }
    }
  }
  // Bolt
  const R = g.R;
  const air = g.y > 0;
  let P;
  if (g.phase === "ready") P = g.pt < 1600 ? pose("crouch", R, now) : pose("run", R, now, 0.5);
  else if (g.phase === "over") P = pose("down", R, now, 1);
  else if (g.st === "stumble") P = pose("stumble", R, now);
  else if (g.st === "punch") P = pose("rpunch", R, now);
  else if (air) P = pose("rjump", R, now);
  else if (g.duck) P = pose("slide", R, now);
  else P = pose("run", R, now, 1.6 + g.v / (M * 5));
  shadow(ctx, PX, GROUND + 2, R, g.y / 150);
  const blink = g.inv > 0 && Math.floor(now / 80) % 2 === 0;
  if (g.bolt > 0) for (let i = 1; i <= 3; i++) drawSide(ctx, R, PX - i * 14, GROUND - g.y, 1, P, now, { alpha: 0.16 * (4 - i) / 3, glow: "#ffd23f" });
  if (!blink) drawSide(ctx, R, PX, GROUND - g.y, 1, P, now, { glow: g.bolt > 0 ? "#ffd23f" : null });
  // popups
  for (const e of g.fx) { const k = e.t / e.life; ctx.globalAlpha = 1 - k * k; text(ctx, e.text, e.x, e.y - k * 14, e.size, e.color); ctx.globalAlpha = 1; }
  // HUD
  for (let i = 0; i < 3; i++) text(ctx, "♥", 14 + i * 16, 16, 15, i < g.hearts ? "#ff5b8a" : "#ffffff33");
  text(ctx, `${Math.floor(g.metres)} m`, DW / 2, 16, 18, "#fff");
  const seg = (g.runT - g.segStart) / 1000;
  if (g.phase === "run") text(ctx, `this 100 m: ${seg.toFixed(1)} s`, DW / 2, 34, 10, seg > WR ? "#ffffffaa" : "#ffd23f");
  if (g.best != null) text(ctx, `best 100 m ${g.best.toFixed(2)}`, DW - 8, 16, 10, g.best < WR ? "#ffd23f" : "#fff", "right");
  if (g.kos) text(ctx, `K.O. ×${g.kos}`, DW - 8, 30, 10, "#fff", "right");
  // Lightning meter
  const full = g.meter >= 100;
  ctx.fillStyle = "#000a"; ctx.fillRect(9, DH - 15, 122, 9);
  ctx.fillStyle = g.bolt > 0 ? "#fff" : full ? (Math.floor(now / 120) % 2 ? "#ffd23f" : "#fff6a0") : "#ffb000";
  ctx.fillRect(10, DH - 14, 120 * (g.bolt > 0 ? g.bolt / 2600 : g.meter / 100), 7);
  text(ctx, g.bolt > 0 ? "⚡ LIGHTNING" : full ? "⚡ READY — TAP ⚡" : "⚡ LIGHTNING", 10, DH - 24, 9, full || g.bolt > 0 ? "#ffd23f" : "#ffffff88", "left");
  if (g.phase === "ready") {
    const k = g.pt;
    text(ctx, k < 900 ? "ON YOUR MARKS" : k < 1700 ? "SET" : "GO!", DW / 2, 120, k < 1700 ? 26 : 44, k < 1700 ? "#fff" : "#ffd23f");
    if (k < 1700) text(ctx, "Beat 9.58 over 100 m", DW / 2, 150, 12, "#ffd23f");
  }
}
