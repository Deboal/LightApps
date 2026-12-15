// Everything on the canvas: the arena, the opponent facing you, you from
// behind, and the HUD. Nothing is downloaded — every fighter is drawn from
// their look and their measurements (a 7'1" center towers over a 4'8"
// gymnast because that is how tall they are).

import { clamp, STAR_MAX } from "./engine.js";

export const W = 360, H = 440;
const GROUND = 384;
const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const lerp = (a, b, t) => a + (b - a) * t;
const shade = (hex, amt) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => clamp(Math.round(c + amt * (amt < 0 ? c : 255 - c)), 0, 255);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

export function geom(f) {
  const Hb = 236 * Math.pow(f.ht / 78, 0.95);
  const bmi = (f.wt / (f.ht * f.ht)) * 703;
  const bulk = bmi > 40 ? clamp(1.35 + (bmi - 40) * 0.022, 1.35, 2.3) : clamp(0.8 + (bmi - 22) * 0.05, 0.75, 1.35);
  const r = 13 + Hb * 0.037;
  const sw = (24 + Hb * 0.065) * bulk;
  return { Hb, bmi, bulk, r, sw, ww: sw * (bmi > 28 ? 0.86 : 0.68), k: Hb / 236, gr: r * 0.8 };
}

// ----- the arena -------------------------------------------------------------
let crowd = null;
function crowdLayer() {
  if (crowd || typeof document === "undefined") return crowd;
  crowd = document.createElement("canvas");
  crowd.width = W; crowd.height = 210;
  const c = crowd.getContext("2d");
  const g = c.createLinearGradient(0, 0, 0, 210);
  g.addColorStop(0, "#07070d"); g.addColorStop(1, "#1a1630");
  c.fillStyle = g; c.fillRect(0, 0, W, 210);
  let s = 7; const r = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  const tones = ["#2a2438", "#3a3048", "#2c2a3c", "#433650", "#352a40", "#4a3a3a"];
  for (let row = 0; row < 7; row++) {
    const y = 40 + row * 24, size = 6 + row * 1.3;
    for (let x = -10; x < W + 10; x += size * 2.1) {
      c.fillStyle = tones[(r() * tones.length) | 0];
      const jx = x + r() * 6;
      c.beginPath(); c.arc(jx, y + r() * 4, size, 0, Math.PI * 2); c.fill();
      c.fillRect(jx - size * 1.1, y + size * 0.7, size * 2.2, size * 1.6);
    }
  }
  return crowd;
}

function arena(ctx, now, flashes) {
  const cl = crowdLayer();
  if (cl) ctx.drawImage(cl, 0, 0);
  else { ctx.fillStyle = "#101020"; ctx.fillRect(0, 0, W, 210); }
  // camera flashes
  for (const f of flashes) {
    const a = 1 - f.t / 220;
    if (a <= 0) continue;
    ctx.fillStyle = `rgba(255,255,240,${a})`;
    ctx.beginPath(); ctx.arc(f.x, f.y, 3 + 5 * a, 0, Math.PI * 2); ctx.fill();
  }
  // lights
  const lg = ctx.createRadialGradient(W / 2, 140, 10, W / 2, 140, 260);
  lg.addColorStop(0, "rgba(255,240,200,0.18)"); lg.addColorStop(1, "rgba(255,240,200,0)");
  ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
  // ring floor
  const fg = ctx.createLinearGradient(0, 200, 0, H);
  fg.addColorStop(0, "#3a5f8f"); fg.addColorStop(1, "#22385a");
  ctx.fillStyle = fg;
  ctx.beginPath(); ctx.moveTo(40, 205); ctx.lineTo(W - 40, 205); ctx.lineTo(W + 80, H); ctx.lineTo(-80, H); ctx.closePath(); ctx.fill();
  ctx.save();
  ctx.globalAlpha = 0.12; ctx.fillStyle = "#fff"; ctx.font = "900 40px system-ui, sans-serif"; ctx.textAlign = "center";
  ctx.translate(W / 2, 262); ctx.scale(1, 0.42); ctx.fillText("G.O.A.T.", 0, 0);
  ctx.restore();
  // back ropes and posts
  const post = (x) => { ctx.fillStyle = "#c9ccd6"; ctx.fillRect(x - 4, 120, 8, 92); ctx.fillStyle = "#e33"; ctx.fillRect(x - 6, 124, 12, 14); ctx.fillStyle = "#fff"; ctx.fillRect(x - 6, 148, 12, 14); ctx.fillStyle = "#36f"; ctx.fillRect(x - 6, 172, 12, 14); };
  post(40); post(W - 40);
  const ropes = ["#e33", "#f4f4f4", "#3a6bff"];
  ropes.forEach((c, i) => { ctx.strokeStyle = c; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(40, 131 + i * 24); ctx.quadraticCurveTo(W / 2, 135 + i * 24, W - 40, 131 + i * 24); ctx.stroke(); });
}

function frontRopes(ctx) {
  ctx.save();
  ctx.globalAlpha = 0.35;
  ["#e33", "#f4f4f4", "#3a6bff"].forEach((c, i) => { ctx.strokeStyle = c; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-10, 300 + i * 30); ctx.quadraticCurveTo(W / 2, 310 + i * 30, W + 10, 300 + i * 30); ctx.stroke(); });
  ctx.restore();
}

// ----- opponent pose -----------------------------------------------------------
// Positions are offsets in px from (center, shoulder line). gl is the glove on
// the left of the screen.
export function poseFor(o, G, now, look) {
  const { sw, r, k } = G;
  const guard = {
    high: [{ x: -(sw * 0.42 + G.gr * 0.35), y: -r * 0.5, s: 1 }, { x: sw * 0.42 + G.gr * 0.35, y: -r * 0.5, s: 1 }],
    low: [{ x: -sw * 0.55, y: 44 * k, s: 1 }, { x: sw * 0.55, y: 44 * k, s: 1 }],
    full: [{ x: -sw * 0.24, y: -r * 1.05, s: 1.18 }, { x: sw * 0.24, y: -r * 1.05, s: 1.18 }],
  };
  const P = { gl: { ...guard.high[0] }, gr: { ...guard.high[1] }, lean: 0, crouch: 0, tilt: 0, lift: 0, rot: 0, scale: 1, face: "normal", flash: false, prop: null, shrug: 0 };
  const setG = (g) => { P.gl = { ...guard[g][0] }; P.gr = { ...guard[g][1] }; };
  setG(o.guard === "full" ? "full" : o.guard === "low" ? "low" : "high");
  const bob = Math.sin(now / 240) * 2.5;
  P.crouch = bob;
  const p = o.dur ? clamp(o.t / o.dur, 0, 1) : 0;
  const side = o.side === "L" ? -1 : o.side === "R" ? 1 : 0;
  const m = o.move;
  const G2 = (dir) => (dir < 0 ? "gl" : "gr");
  const mix = (key, to, t) => { const a = P[key]; P[key] = { x: lerp(a.x, to.x, t), y: lerp(a.y, to.y, t), s: lerp(a.s, to.s ?? 1, t) }; };

  switch (o.st) {
    case "tell": case "fakeout": {
      const e = o.st === "fakeout" ? 1 - ease(o.t / o.dur) : ease(p / 0.35);
      const tremble = p > 0.6 ? Math.sin(now / 22) * 1.5 : 0;
      P.face = "angry";
      P.flash = o.st === "tell" && p >= 0.62 && m.kind !== "taunt";
      if (look.tongue) P.face = "tongue";
      const pose = m.pose;
      if (m.kind === "jab" || m.kind === "feint") {
        mix(G2(side), { x: side * (sw + G.gr * 0.4), y: -r * 0.5 + tremble, s: 0.85 }, e);
        P.lean = -side * 5 * e;
      } else if (m.kind === "hook") {
        if (pose === "point") {
          // Called shot: point at the bleachers on that side, then wind up.
          const ph = clamp(p / 0.55, 0, 1);
          if (p < 0.55) { mix(G2(side), { x: side * (sw + 30 * k), y: -120 * k, s: 0.9 }, ease(ph * 3)); P.face = "grin"; }
          else mix(G2(side), { x: side * (sw + G.gr * 2), y: -r * 0.9 + tremble, s: 0.95 }, ease((p - 0.55) / 0.2));
        } else if (pose === "crouch") {
          // sink low, then spring up into the hook
          mix(G2(side), { x: side * (sw + G.gr * 1.4), y: r * 0.2 + tremble, s: 0.95 }, e);
          mix(G2(-side), { x: -side * sw * 0.2, y: -r * 0.6, s: 1.1 }, e);
          P.crouch += 34 * e; P.lean = -side * 12 * e;
        } else if (pose === "windup") {
          mix(G2(side), { x: side * (sw + 50 * k), y: -70 * k + tremble, s: 0.9 }, e);
          mix(G2(-side), { x: side * (sw * 0.6), y: -40 * k, s: 0.9 }, e);
          P.lean = -side * 10 * e;
        } else {
          mix(G2(side), { x: side * (sw + G.gr * 1.8), y: -r * 0.9 + tremble, s: 0.95 }, e);
          P.lean = -side * 9 * e;
        }
      } else if (m.kind === "upper") {
        if (pose === "golf") {
          mix("gl", { x: sw * 0.9, y: 70 * k, s: 0.9 }, e); mix("gr", { x: sw * 1.1, y: 60 * k, s: 0.9 }, e);
          P.prop = "club"; P.crouch += 10 * e; P.lean = -8 * e;
        } else {
          mix(G2(side), { x: side * sw * 0.75, y: 78 * k + tremble, s: 0.9 }, e);
          P.crouch += 12 * e; P.lean = side * 4 * e;
        }
      } else if (m.kind === "overhead") {
        if (pose === "serve") {
          mix("gl", { x: -sw * 0.2, y: -r * 3.8, s: 0.8 }, e); mix("gr", { x: sw * 1.1, y: -r * 2.6 + tremble, s: 0.9 }, e);
          P.prop = p > 0.3 ? "ball" : null; P.lean = 4 * e; P.crouch -= 6 * e;
        } else {
          mix("gl", { x: -sw * 0.45, y: -r * 3.6 + tremble, s: 0.9 }, e); mix("gr", { x: sw * 0.45, y: -r * 3.6 + tremble, s: 0.9 }, e);
          P.crouch -= 8 * e;
          if (pose === "flip") { P.rot = ease(clamp((p - 0.1) / 0.75, 0, 1)) * Math.PI * 2; P.lift = -Math.sin(clamp(p / 0.85, 0, 1) * Math.PI) * 70; }
          if (pose === "air" || pose === "dunk") P.lift = -ease(p / 0.8) * (pose === "air" ? 150 : 40);
          if (pose === "dunk") P.prop = "ball2";
          if (pose === "pan") P.prop = "pan";
          if (pose === "gavel") { P.prop = "gavel"; P.gl = { x: -sw * 0.6, y: -r * 0.4, s: 1 }; }
          if (pose === "elbow") {
            // run the ropes, both ways, then the arm goes up
            const run = clamp(p / 0.7, 0, 1);
            P.slide = Math.sin(run * Math.PI * 2) * 90 * (1 - ease((p - 0.6) / 0.15));
            if (p < 0.7) { P.gl = { x: -sw * 0.6, y: 20 * k, s: 1 }; P.gr = { x: sw * 0.6, y: 20 * k, s: 1 }; P.crouch += Math.abs(Math.sin(now / 70)) * 6; P.face = "grin"; }
            else { P.gl = { x: -sw * 0.5, y: 10 * k, s: 1 }; P.gr = { x: sw * 0.2, y: -r * 3.8 + tremble, s: 0.9 }; P.face = "eyebrow"; }
          }
        }
      } else if (m.kind === "charge") {
        mix("gl", { x: -sw * 0.35, y: r * 0.6, s: 1 }, e); mix("gr", { x: sw * 0.75, y: -r * 0.2, s: 1.1 }, e);
        P.crouch += 22 * e; P.lean = Math.sin(now / 40) * 2 * e; P.face = "angry";
      }
      break;
    }
    case "strike": {
      const e = ease(p / 0.5);
      P.face = look.tongue ? "tongue" : "angry";
      if (m.kind === "jab" || m.kind === "feint") mix(G2(side), { x: side * sw * 0.12, y: -r * 0.4, s: 2.4 }, e);
      else if (m.kind === "hook") { mix(G2(side), { x: -side * sw * 0.25, y: -r * 0.6, s: 2.1 }, e); P.lean = side * 8 * e; }
      else if (m.kind === "upper") { mix(G2(side || 1), { x: (side || 1) * sw * 0.1, y: -r * 1.9, s: 2.1 }, e); P.crouch -= 8; if (m.pose === "golf") P.prop = "club"; }
      else if (m.kind === "overhead") { mix("gl", { x: -sw * 0.22, y: r * 0.2, s: 2.4 }, e); mix("gr", { x: sw * 0.22, y: r * 0.2, s: 2.4 }, e); P.lift = m.pose === "air" ? -150 * (1 - e) : 0; }
      else if (m.kind === "charge") { P.scale = 1 + 0.35 * e; P.crouch += 40 * e; mix("gr", { x: sw * 0.2, y: 0, s: 2 }, e); }
      break;
    }
    case "whiff": {
      const s2 = side || 1;
      const e = 1 - ease((p - 0.6) / 0.4);
      P.face = "oops";
      mix(G2(s2), { x: -s2 * sw * 0.95, y: r * 0.2, s: 1.3 }, e);
      P.lean = -s2 * 14 * e; P.tilt = -s2 * 0.15 * e;
      if (m && (m.kind === "overhead" || m.kind === "charge")) { P.crouch += 26 * e; setG("low"); P.face = "oops"; }
      break;
    }
    case "stagger": {
      P.face = "hurt";
      const e = 1 - ease(p);
      P.tilt = (o.combo % 2 ? 0.28 : -0.28) * e;
      P.gl = { x: -sw - 6, y: -r * 0.2, s: 1 }; P.gr = { x: sw + 6, y: -r * 0.2, s: 1 };
      P.crouch += 6 * e;
      break;
    }
    case "dizzy":
      P.face = "dizzy";
      P.gl = { x: -sw * 0.8, y: 56 * k, s: 1 }; P.gr = { x: sw * 0.8, y: 56 * k, s: 1 };
      P.tilt = Math.sin(now / 160) * 0.2; P.lean = Math.sin(now / 230) * 8; P.crouch += 10;
      break;
    case "cover":
      setG("full"); P.gl.s = P.gr.s = 1.3; P.crouch += 8; P.face = "grit";
      break;
    case "sway":
      P.lean = (o.t % 2 ? 1 : -1) * 0; P.lean = Math.sin(p * Math.PI) * 26 * (o.combo % 2 ? 1 : -1); P.face = "grin";
      break;
    case "taunt": {
      const e = ease(p / 0.2);
      P.face = "grin";
      switch (m.pose) {
        case "eat": mix("gr", { x: 0, y: -r * 1.6, s: 1 }, e); P.prop = "hotdog"; P.face = Math.floor(now / 180) % 2 ? "chew" : "grin"; break;
        case "rings": mix("gr", { x: sw * 0.6, y: -r * 4, s: 1 }, e); P.prop = "ring"; break;
        case "vee": mix("gl", { x: -sw - 30 * k, y: -110 * k, s: 0.9 }, e); mix("gr", { x: sw + 30 * k, y: -110 * k, s: 0.9 }, e); P.crouch -= 6; break;
        case "fistpump": { const pump = Math.abs(Math.sin(now / 120)); mix("gr", { x: sw * 0.5, y: -60 * k - pump * 20, s: 1.1 }, e); P.face = "shout"; break; }
        case "bolt": mix("gl", { x: -sw - 50 * k, y: -105 * k, s: 0.9 }, e); mix("gr", { x: sw * 0.1, y: -10 * k, s: 0.9 }, e); P.lean = 10 * e; P.prop = "zap"; break;
        case "freethrow": {
          const shoot = clamp((p - 0.55) / 0.2, 0, 1);
          mix("gl", { x: -sw * 0.2, y: -r * (1.5 + shoot * 2.6), s: 1 }, e); mix("gr", { x: sw * 0.2, y: -r * (1.5 + shoot * 2.6), s: 1 }, e);
          P.crouch += 10 * (1 - shoot); P.prop = p < 0.85 ? "ftball" : "brick";
          P.face = "focus"; break;
        }
        case "snap": mix("gl", { x: -sw * 0.5, y: 30 * k, s: 1 }, e); mix("gr", { x: sw * 0.5, y: 30 * k, s: 1 }, e); P.prop = p < 0.6 ? "bat" : "batbroke"; P.face = "shout"; break;
        case "stare": setG("full"); P.face = "angry"; P.crouch += 6; break;
        case "paint": mix("gl", { x: -sw - 10 * k, y: -20 * k, s: 0.9 }, e); mix("gr", { x: sw * 0.9 + Math.sin(now / 90) * 8, y: -50 * k + Math.cos(now / 120) * 8, s: 0.9 }, e); P.prop = "easel"; P.face = "grin"; break;
        case "rant": P.gl = { x: -sw - 20 * k, y: -30 * k + Math.sin(now / 50) * 6, s: 1 }; P.gr = { x: sw + 20 * k, y: -30 * k + Math.cos(now / 50) * 6, s: 1 }; P.face = "shout"; P.lean = Math.sin(now / 60) * 4; break;
        case "sauce": mix("gr", { x: sw * 0.3, y: -r * 2.2, s: 1 }, e); P.prop = "bottle"; P.face = "shout"; break;
        case "lecture": mix("gr", { x: sw * 0.5 + Math.sin(now / 110) * 10, y: -r * 2.8, s: 0.9 }, e); P.face = "shout"; break;
        case "pity": mix("gr", { x: sw * 0.1, y: -r * 0.6, s: 1.6 }, e); P.face = "shout"; break;
        case "eyebrow": mix("gr", { x: sw * 0.15, y: -r * 0.2, s: 1 }, e); P.face = "eyebrow"; P.tilt = 0.08; break;
        case "clock": mix("gl", { x: -sw * 0.3, y: 18 * k, s: 0.9 }, e); mix("gr", { x: sw * 0.3, y: 18 * k, s: 0.9 }, e); P.face = "shout"; P.crouch += Math.abs(Math.sin(now / 90)) * 8; break;
        case "salt": { const toss = clamp((p - 0.3) / 0.3, 0, 1); mix("gr", { x: sw + 20 * k, y: lerp(20 * k, -110 * k, toss), s: 0.9 }, e); P.prop = toss > 0.2 ? "salt" : null; P.face = "focus"; break; }
        case "sing": { const sway = Math.sin(now / 260); mix("gr", { x: sw * 0.12, y: -r * 1.9, s: 0.9 }, e); mix("gl", { x: -sw - 30 * k, y: -40 * k + sway * 10, s: 0.9 }, e); P.prop = "mic"; P.face = "shout"; P.lean = sway * 6; P.tilt = sway * 0.08; break; }
        case "crikey": { const bob = Math.abs(Math.sin(now / 140)); mix("gl", { x: -sw * 0.4, y: 10 * k, s: 0.9 }, e); mix("gr", { x: sw + 34 * k, y: -50 * k - bob * 10, s: 0.9 }, e); P.crouch += 14 * e; P.face = "shout"; break; }
        case "shrug": P.gl = { x: -sw - 26 * k, y: 18 * k, s: 0.95 }; P.gr = { x: sw + 26 * k, y: 18 * k, s: 0.95 }; P.shrug = 8 * e; P.tilt = 0.1; break;
        default: break;
      }
      break;
    }
    default: break;
  }
  return P;
}

// ----- drawing a fighter, front-on ------------------------------------------------
function glove(ctx, x, y, rad, color) {
  ctx.fillStyle = color;
  ctx.strokeStyle = shade(color, -0.45); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(x, y, rad, rad * 1.08, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.beginPath(); ctx.ellipse(x - rad * 0.35, y - rad * 0.4, rad * 0.32, rad * 0.22, -0.5, 0, Math.PI * 2); ctx.fill();
}

function face(ctx, x, y, r, kind, look, flash, now) {
  const ex = r * 0.36, ey = y - r * 0.08;
  ctx.lineCap = "round";
  const eyes = () => {
    ctx.fillStyle = "#fff";
    [-1, 1].forEach((s) => { ctx.beginPath(); ctx.ellipse(x + s * ex, ey, r * 0.17, r * 0.13, 0, 0, Math.PI * 2); ctx.fill(); });
    ctx.fillStyle = "#1a1a1a";
    [-1, 1].forEach((s) => { ctx.beginPath(); ctx.arc(x + s * ex, ey + 0.5, r * 0.085, 0, Math.PI * 2); ctx.fill(); });
  };
  const brows = (angry) => {
    ctx.strokeStyle = shade(look.hairC === "#111111" ? "#222222" : look.hairC, -0.2); ctx.lineWidth = Math.max(2, r * 0.1);
    [-1, 1].forEach((s) => { ctx.beginPath(); ctx.moveTo(x + s * ex * 1.5, ey - r * (angry ? 0.3 : 0.26)); ctx.lineTo(x + s * ex * 0.45, ey - r * (angry ? 0.14 : 0.27)); ctx.stroke(); });
  };
  const mouth = (shape) => {
    ctx.strokeStyle = "#3a1a14"; ctx.fillStyle = "#3a1a14"; ctx.lineWidth = Math.max(2, r * 0.08);
    const my = y + r * 0.45;
    if (shape === "line") { ctx.beginPath(); ctx.moveTo(x - r * 0.25, my); ctx.lineTo(x + r * 0.25, my); ctx.stroke(); }
    if (shape === "grin") { ctx.beginPath(); ctx.arc(x, my - r * 0.15, r * 0.3, 0.2, Math.PI - 0.2); ctx.stroke(); }
    if (shape === "o") { ctx.beginPath(); ctx.ellipse(x, my, r * 0.14, r * 0.18, 0, 0, Math.PI * 2); ctx.fill(); }
    if (shape === "teeth") { ctx.fillStyle = "#fff"; ctx.fillRect(x - r * 0.28, my - r * 0.1, r * 0.56, r * 0.18); ctx.strokeRect(x - r * 0.28, my - r * 0.1, r * 0.56, r * 0.18); }
    if (shape === "shout") { ctx.beginPath(); ctx.ellipse(x, my, r * 0.24, r * 0.2, 0, 0, Math.PI * 2); ctx.fill(); }
    if (shape === "tongue") {
      ctx.beginPath(); ctx.ellipse(x, my, r * 0.24, r * 0.12, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#e86a7a"; ctx.beginPath(); ctx.ellipse(x + r * 0.05, my + r * 0.14, r * 0.13, r * 0.16, 0, 0, Math.PI * 2); ctx.fill();
    }
  };
  switch (kind) {
    case "hurt":
      ctx.strokeStyle = "#1a1a1a"; ctx.lineWidth = 2.5;
      [-1, 1].forEach((s) => { ctx.beginPath(); ctx.moveTo(x + s * ex - r * 0.12, ey - r * 0.08); ctx.lineTo(x + s * ex + s * r * 0.08, ey); ctx.lineTo(x + s * ex - r * 0.12, ey + r * 0.08); ctx.stroke(); });
      mouth("o"); break;
    case "dizzy":
      ctx.strokeStyle = "#1a1a1a"; ctx.lineWidth = 2;
      [-1, 1].forEach((s) => { ctx.beginPath(); for (let a = 0; a < 12; a += 0.5) { const rr = a * r * 0.015; ctx.lineTo(x + s * ex + Math.cos(a + now / 90) * rr, ey + Math.sin(a + now / 90) * rr); } ctx.stroke(); });
      mouth("o"); break;
    case "ko":
      ctx.strokeStyle = "#1a1a1a"; ctx.lineWidth = 2.5;
      [-1, 1].forEach((s) => { const cx = x + s * ex, d = r * 0.12; ctx.beginPath(); ctx.moveTo(cx - d, ey - d); ctx.lineTo(cx + d, ey + d); ctx.moveTo(cx + d, ey - d); ctx.lineTo(cx - d, ey + d); ctx.stroke(); });
      mouth("o"); break;
    default:
      eyes();
      if (kind === "eyebrow") {
        ctx.strokeStyle = "#2a1a10"; ctx.lineWidth = Math.max(2, r * 0.1);
        ctx.beginPath(); ctx.moveTo(x - ex * 1.5, ey - r * 0.2); ctx.lineTo(x - ex * 0.45, ey - r * 0.22); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x + ex * 0.45, ey - r * 0.32); ctx.quadraticCurveTo(x + ex, ey - r * 0.62, x + ex * 1.55, ey - r * 0.38); ctx.stroke();
      } else brows(kind === "angry" || kind === "tongue" || kind === "grit" || kind === "shout" || kind === "focus");
      mouth(kind === "grin" || kind === "chew" || kind === "eyebrow" ? "grin" : kind === "oops" ? "o" : kind === "grit" ? "teeth" : kind === "shout" ? "shout" : kind === "tongue" ? "tongue" : "line");
  }
  if (look.beard) {
    ctx.fillStyle = look.hairC;
    ctx.beginPath(); ctx.moveTo(x - r * 0.98, y); ctx.quadraticCurveTo(x - r * 0.95, y + r * 1.25, x, y + r * 1.35); ctx.quadraticCurveTo(x + r * 0.95, y + r * 1.25, x + r * 0.98, y);
    ctx.lineTo(x + r * 0.7, y + r * 0.2); ctx.quadraticCurveTo(x, y + r * 0.95, x - r * 0.7, y + r * 0.2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#3a1a14"; ctx.beginPath(); ctx.ellipse(x, y + r * 0.5, r * 0.22, r * 0.09, 0, 0, Math.PI * 2); ctx.fill();
  }
  if (look.stubble) { ctx.fillStyle = "rgba(60,40,25,0.28)"; ctx.beginPath(); ctx.ellipse(x, y + r * 0.6, r * 0.7, r * 0.42, 0, 0, Math.PI); ctx.fill(); }
  if (look.mustache) { ctx.fillStyle = look.mustacheC || "#151515"; ctx.beginPath(); ctx.ellipse(x - r * 0.18, y + r * 0.32, r * 0.22, r * 0.08, 0.2, 0, Math.PI * 2); ctx.ellipse(x + r * 0.18, y + r * 0.32, r * 0.22, r * 0.08, -0.2, 0, Math.PI * 2); ctx.fill(); }
  if (look.shades) {
    ctx.fillStyle = "#0d0d0d";
    [-1, 1].forEach((s) => { ctx.beginPath(); ctx.ellipse(x + s * ex, ey, r * 0.26, r * 0.2, 0, 0, Math.PI * 2); ctx.fill(); });
    ctx.fillRect(x - ex, ey - r * 0.05, ex * 2, r * 0.07);
    ctx.fillStyle = "rgba(255,255,255,0.35)"; [-1, 1].forEach((s) => ctx.fillRect(x + s * ex - r * 0.12, ey - r * 0.1, r * 0.08, r * 0.05));
  }
  if (look.earring) { ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x - r * 0.98, y + r * 0.3, r * 0.09, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.arc(x + r * 0.98, y + r * 0.3, r * 0.09, 0, Math.PI * 2); ctx.stroke(); }
  if (look.nosering) { ctx.strokeStyle = "#d9d9d9"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x + r * 0.1, y + r * 0.22, r * 0.07, 0, Math.PI * 2); ctx.stroke(); }
  if (look.eyeblack) { ctx.fillStyle = "#111"; [-1, 1].forEach((s) => ctx.fillRect(x + s * ex - r * 0.17, ey + r * 0.2, r * 0.34, r * 0.1)); }
  if (flash) {
    // the tell flash: a glint in the eye, the moment to counter
    ctx.fillStyle = "#fff";
    const gx = x + ex, gy = ey, a = now / 60;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * 0.08 : r * 0.42; ctx.lineTo(gx + Math.cos(a + i * Math.PI / 4) * rr, gy + Math.sin(a + i * Math.PI / 4) * rr); }
    ctx.fill();
  }
}

function hairFront(ctx, x, y, r, look) {
  const c = look.hairC;
  ctx.fillStyle = c;
  switch (look.hair) {
    case "bald":
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.beginPath(); ctx.ellipse(x - r * 0.35, y - r * 0.6, r * 0.28, r * 0.14, -0.6, 0, Math.PI * 2); ctx.fill();
      break;
    case "short":
      ctx.beginPath(); ctx.arc(x, y, r * 1.02, Math.PI * 1.08, Math.PI * 1.92); ctx.quadraticCurveTo(x, y - r * 0.62, x - r * 0.98, y - r * 0.3); ctx.fill();
      break;
    case "part":
      ctx.beginPath(); ctx.arc(x, y, r * 1.04, Math.PI * 1.05, Math.PI * 1.95); ctx.quadraticCurveTo(x + r * 0.5, y - r * 0.45, x, y - r * 0.7); ctx.quadraticCurveTo(x - r * 0.5, y - r * 0.45, x - r * 1, y - r * 0.25); ctx.fill();
      ctx.strokeStyle = shade(c, 0.3); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, y - r * 1.02); ctx.lineTo(x, y - r * 0.72); ctx.stroke();
      break;
    case "side":
      ctx.beginPath(); ctx.arc(x, y, r * 1.05, Math.PI * 1.05, Math.PI * 1.98); ctx.quadraticCurveTo(x + r * 0.2, y - r * 0.8, x - r * 0.4, y - r * 0.55); ctx.quadraticCurveTo(x - r * 0.8, y - r * 0.45, x - r * 1.02, y - r * 0.15); ctx.fill();
      break;
    case "flow":
      ctx.beginPath(); ctx.ellipse(x - r * 0.98, y + r * 0.35, r * 0.22, r * 0.55, 0.1, 0, Math.PI * 2); ctx.ellipse(x + r * 0.98, y + r * 0.35, r * 0.22, r * 0.55, -0.1, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, r * 1.06, Math.PI * 1.02, Math.PI * 1.98); ctx.quadraticCurveTo(x + r * 0.3, y - r * 0.5, x - r * 0.2, y - r * 0.62); ctx.quadraticCurveTo(x - r * 0.7, y - r * 0.5, x - r * 1.04, y - r * 0.05); ctx.fill();
      break;
    case "mullet":
      ctx.beginPath(); ctx.moveTo(x - r * 0.95, y + r * 0.1); ctx.quadraticCurveTo(x - r * 1.35, y + r * 0.8, x - r * 1.05, y + r * 1.35); ctx.lineTo(x - r * 0.7, y + r * 0.9); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x + r * 0.95, y + r * 0.1); ctx.quadraticCurveTo(x + r * 1.35, y + r * 0.8, x + r * 1.05, y + r * 1.35); ctx.lineTo(x + r * 0.7, y + r * 0.9); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, r * 1.05, Math.PI * 1.02, Math.PI * 1.98); ctx.quadraticCurveTo(x + r * 0.3, y - r * 0.75, x - r * 0.3, y - r * 0.62); ctx.quadraticCurveTo(x - r * 0.8, y - r * 0.5, x - r * 1.04, y - r * 0.05); ctx.fill();
      break;
    case "puff":
      ctx.beginPath(); ctx.arc(x, y - r * 1.15, r * 0.6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, r * 1.04, Math.PI * 1.02, Math.PI * 1.98); ctx.quadraticCurveTo(x, y - r * 0.55, x - r * 1.04, y - r * 0.1); ctx.fill();
      break;
    case "pony":
      ctx.beginPath(); ctx.ellipse(x + r * 1.05, y + r * 0.1, r * 0.3, r * 0.8, -0.35, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, r * 1.04, Math.PI * 1.02, Math.PI * 1.98); ctx.quadraticCurveTo(x, y - r * 0.6, x - r * 1.04, y - r * 0.1); ctx.fill();
      ctx.fillStyle = "#ff3b6b"; ctx.beginPath(); ctx.arc(x + r * 0.9, y - r * 0.55, r * 0.16, 0, Math.PI * 2); ctx.fill();
      break;
    case "afro":
      ctx.beginPath();
      for (let i = 0; i <= 14; i++) { const a = Math.PI * (0.92 + (i / 14) * 1.16); const rr = r * (1.55 + (i % 2) * 0.1); ctx.lineTo(x + Math.cos(a) * rr, y - r * 0.15 + Math.sin(a) * rr); }
      ctx.lineTo(x + r * 0.95, y + r * 0.25); ctx.quadraticCurveTo(x + r * 0.8, y - r * 0.55, x, y - r * 0.6); ctx.quadraticCurveTo(x - r * 0.8, y - r * 0.55, x - r * 0.95, y + r * 0.25); ctx.closePath(); ctx.fill();
      break;
    case "spiky":
      ctx.beginPath(); ctx.moveTo(x - r * 1.02, y - r * 0.1);
      for (let i = 0; i <= 7; i++) { const t = i / 7, a = Math.PI * (1.05 + t * 0.9); ctx.lineTo(x + Math.cos(a) * r * 1.0, y + Math.sin(a) * r * 1.0); const a2 = Math.PI * (1.05 + (t + 0.07) * 0.9); if (i < 7) ctx.lineTo(x + Math.cos(a2) * r * 1.65, y + Math.sin(a2) * r * 1.65 - r * 0.1); }
      ctx.lineTo(x + r * 1.02, y - r * 0.1); ctx.quadraticCurveTo(x, y - r * 0.6, x - r * 1.02, y - r * 0.1); ctx.fill();
      break;
    case "bob":
      ctx.beginPath(); ctx.arc(x, y - r * 0.05, r * 1.12, Math.PI * 0.95, Math.PI * 2.05);
      ctx.lineTo(x + r * 1.15, y + r * 0.55); ctx.lineTo(x + r * 0.85, y + r * 0.55); ctx.quadraticCurveTo(x + r * 0.7, y - r * 0.5, x - r * 0.1, y - r * 0.55);
      ctx.quadraticCurveTo(x - r * 0.75, y - r * 0.45, x - r * 0.85, y + r * 0.55); ctx.lineTo(x - r * 1.15, y + r * 0.55); ctx.closePath(); ctx.fill();
      break;
    case "mohawk":
      ctx.beginPath(); ctx.moveTo(x - r * 0.2, y - r * 0.85); ctx.lineTo(x - r * 0.25, y - r * 1.55); ctx.lineTo(x + r * 0.25, y - r * 1.55); ctx.lineTo(x + r * 0.2, y - r * 0.85); ctx.closePath(); ctx.fill();
      break;
    case "topknot":
      ctx.beginPath(); ctx.arc(x, y, r * 1.03, Math.PI * 1.02, Math.PI * 1.98); ctx.quadraticCurveTo(x, y - r * 0.62, x - r * 1.03, y - r * 0.1); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x, y - r * 1.12, r * 0.42, r * 0.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(x - r * 0.08, y - r * 1.05, r * 0.16, r * 0.25);
      break;
    case "cap": {
      const cc = look.cap || "#111";
      ctx.fillStyle = cc;
      ctx.beginPath(); ctx.arc(x, y - r * 0.05, r * 1.06, Math.PI * 1.03, Math.PI * 1.97); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x, y - r * 0.32, r * 1.2, r * 0.22, 0, 0, Math.PI); ctx.fill();
      break;
    }
    default: break;
  }
}

function props(ctx, P, G, cx, shY, headY, now) {
  const { r, sw } = G;
  const gr = P.gr, gl = P.gl;
  switch (P.prop) {
    case "hotdog": {
      const x = cx + gr.x - r * 0.4, y = shY + gr.y - r * 0.3;
      ctx.fillStyle = "#e8b25a"; ctx.beginPath(); ctx.ellipse(x, y, r * 0.75, r * 0.26, -0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#b5462e"; ctx.beginPath(); ctx.ellipse(x, y - 2, r * 0.82, r * 0.13, -0.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - r * 0.5, y - 2); for (let i = 0; i < 5; i++) ctx.lineTo(x - r * 0.5 + i * r * 0.25, y - 2 + (i % 2 ? 3 : -3)); ctx.stroke();
      break;
    }
    case "ring": {
      const x = cx + gr.x, y = shY + gr.y - G.gr * 1.3;
      ctx.fillStyle = "#ffd23f"; ctx.strokeStyle = "#a57d00"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, r * 0.42, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#cfe9ff"; ctx.beginPath(); ctx.arc(x, y - r * 0.05, r * 0.16, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case "club": {
      const x = cx + gr.x, y = shY + gr.y;
      ctx.strokeStyle = "#ccc"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - sw * 1.2, y + r * 2.3); ctx.stroke();
      ctx.fillStyle = "#222"; ctx.fillRect(x - sw * 1.2 - 10, y + r * 2.3 - 4, 14, 8);
      break;
    }
    case "ball": { ctx.fillStyle = "#d7f032"; ctx.beginPath(); ctx.arc(cx + gl.x, shY + gl.y - G.gr * 1.6, r * 0.32, 0, Math.PI * 2); ctx.fill(); break; }
    case "ball2": case "ftball": {
      const x = (cx + gl.x + cx + gr.x) / 2, y = Math.min(shY + gl.y, shY + gr.y) - G.gr * 1.3;
      ctx.fillStyle = "#e5702a"; ctx.strokeStyle = "#5a2a0a"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, r * 0.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - r * 0.6, y); ctx.lineTo(x + r * 0.6, y); ctx.moveTo(x, y - r * 0.6); ctx.lineTo(x, y + r * 0.6); ctx.stroke();
      break;
    }
    case "brick": {
      const x = cx + sw * 1.6, y = headY - r * 2.4 + Math.sin(now / 50) * 3;
      ctx.fillStyle = "#e5702a"; ctx.beginPath(); ctx.arc(x, y, r * 0.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = `900 ${r * 0.7}px system-ui`; ctx.textAlign = "center"; ctx.fillText("CLANK", x - r * 0.2, y - r);
      break;
    }
    case "bat": case "batbroke": {
      const y = shY + gl.y;
      ctx.fillStyle = "#c8995a";
      if (P.prop === "bat") ctx.fillRect(cx + gl.x - 10, y - 4, gr.x - gl.x + 20, 8);
      else {
        ctx.save(); ctx.translate(cx + gl.x, y); ctx.rotate(-0.6); ctx.fillRect(-10, -4, (gr.x - gl.x) / 2 + 6, 8); ctx.restore();
        ctx.save(); ctx.translate(cx + gr.x, y); ctx.rotate(0.6); ctx.fillRect(-(gr.x - gl.x) / 2 - 6, -4, (gr.x - gl.x) / 2 + 16, 8); ctx.restore();
      }
      break;
    }
    case "easel": {
      // a canvas on an easel, with a tree that grows as he paints
      const x = cx + sw + 34, y = shY - r * 0.5, w2 = r * 2.2, h2 = r * 2.6;
      ctx.strokeStyle = "#7a5230"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y + h2); ctx.lineTo(x + w2 / 2, y - 6); ctx.lineTo(x + w2, y + h2); ctx.stroke();
      ctx.fillStyle = "#fbf7ea"; ctx.fillRect(x, y, w2, h2 * 0.8); ctx.strokeRect(x, y, w2, h2 * 0.8);
      const grow = (now % 1700) / 1700;
      ctx.fillStyle = "#9fd0ff"; ctx.fillRect(x + 2, y + 2, w2 - 4, h2 * 0.4);
      ctx.fillStyle = "#2f6b3a"; ctx.beginPath(); ctx.moveTo(x + w2 * 0.5, y + h2 * (0.75 - 0.55 * grow)); ctx.lineTo(x + w2 * 0.8, y + h2 * 0.72); ctx.lineTo(x + w2 * 0.2, y + h2 * 0.72); ctx.closePath(); ctx.fill();
      break;
    }
    case "pan": {
      const x = cx + gr.x, y = shY + gr.y - G.gr * 1.6;
      ctx.fillStyle = "#2b2b2b"; ctx.beginPath(); ctx.ellipse(x, y - r * 0.6, r * 0.95, r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#555"; ctx.beginPath(); ctx.ellipse(x, y - r * 0.65, r * 0.75, r * 0.42, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#2b2b2b"; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + r * 0.6); ctx.stroke();
      break;
    }
    case "gavel": {
      const x = cx + gr.x, y = shY + gr.y - G.gr;
      ctx.strokeStyle = "#6b4423"; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x, y + r * 0.4); ctx.lineTo(x, y - r * 1.2); ctx.stroke();
      ctx.fillStyle = "#5a3418"; ctx.fillRect(x - r * 0.7, y - r * 1.6, r * 1.4, r * 0.6);
      ctx.fillStyle = "#c9a227"; ctx.fillRect(x - r * 0.5, y - r * 1.6, r * 0.12, r * 0.6); ctx.fillRect(x + r * 0.38, y - r * 1.6, r * 0.12, r * 0.6);
      break;
    }
    case "bottle": {
      const x = cx + gr.x, y = shY + gr.y - G.gr * 1.4;
      ctx.fillStyle = "#f4f1e1"; ctx.fillRect(x - r * 0.2, y - r * 0.9, r * 0.4, r * 0.9);
      ctx.fillStyle = "#e8b000"; ctx.fillRect(x - r * 0.06, y - r * 1.2, r * 0.12, r * 0.3);
      ctx.fillStyle = "#f4f1e1"; for (let i = 0; i < 4; i++) { const d = ((now / 300 + i / 4) % 1); ctx.beginPath(); ctx.arc(x - d * 20, y - r * 1.2 - d * 10 + d * d * 30, 3, 0, Math.PI * 2); ctx.fill(); }
      break;
    }
    case "salt": {
      ctx.fillStyle = "#ffffff";
      for (let i = 0; i < 30; i++) { const a = i * 2.39, d = ((now / 600 + i / 30) % 1); ctx.fillRect(cx + gr.x + Math.cos(a) * d * 60, shY + gr.y - G.gr + Math.sin(a) * d * 40 - 20 + d * d * 50, 2, 2); }
      break;
    }
    case "mic": {
      const x = cx + gr.x - G.gr * 0.2, y = shY + gr.y - G.gr * 2.1;
      ctx.fillStyle = "#222"; ctx.fillRect(x - 2.5, y, 5, r * 0.7);
      ctx.fillStyle = "#9aa3ad"; ctx.beginPath(); ctx.arc(x, y - 2, r * 0.22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffd23f"; ctx.font = `900 ${Math.round(r * 0.55)}px system-ui`;
      for (let i = 0; i < 2; i++) { const d = (now / 900 + i / 2) % 1; ctx.globalAlpha = 1 - d; ctx.fillText("♪", x - r * 0.6 - d * 18 + i * r, y - r * 0.4 - d * 30); }
      ctx.globalAlpha = 1;
      break;
    }
    case "zap": {
      ctx.strokeStyle = "#ffd100"; ctx.lineWidth = 4; ctx.lineJoin = "round";
      const x = cx + gl.x - G.gr, y = shY + gl.y - G.gr;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 16, y - 14); ctx.lineTo(x - 8, y - 16); ctx.lineTo(x - 22, y - 34); ctx.stroke();
      break;
    }
    default: break;
  }
}

// Draw a fighter facing the camera with feet at (cx, gy).
export function drawFighter(ctx, f, G, P, cx, gy, now, { sunday = false, alpha = 1, round = 1 } = {}) {
  const look0 = f.look;
  const look = look0.hairCycle ? { ...look0, hairC: look0.hairCycle[(round - 1) % look0.hairCycle.length] } : look0;
  const { Hb, r, sw, ww, k } = G;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (P.rot || P.scale !== 1) {
    const pivotY = gy - Hb * 0.5 + P.lift;
    ctx.translate(cx, pivotY); ctx.rotate(P.rot); ctx.scale(P.scale, P.scale); ctx.translate(-cx, -pivotY);
  }
  const lift = P.lift, crouch = P.crouch;
  if (P.slide) cx += P.slide;
  const headCy = gy - Hb + r + crouch + lift;
  const shY = headCy + r * 1.45 - P.shrug;
  const waistY = shY + Hb * 0.27 + crouch * 0.3;
  const trunkB = waistY + Hb * 0.15;
  const bx = cx + P.lean * 0.5, hx = cx + P.lean;
  const skin = look.skin, skinD = shade(skin, -0.3);
  const trunks = sunday ? "#d40000" : look.trunks;

  // shadow
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.beginPath(); ctx.ellipse(cx, gy + 2, sw * 1.2 * (1 + lift / 300), 9, 0, 0, Math.PI * 2); ctx.fill();

  // legs
  const legW = ww * 0.62;
  ctx.fillStyle = skin; ctx.strokeStyle = skinD; ctx.lineWidth = 2;
  [-1, 1].forEach((s) => {
    const lx = bx + s * ww * 0.5;
    ctx.beginPath(); ctx.moveTo(lx - legW / 2, trunkB - 4); ctx.lineTo(lx + legW / 2, trunkB - 4);
    ctx.lineTo(lx + s * 6 + legW * 0.35, gy + lift - 12); ctx.lineTo(lx + s * 6 - legW * 0.35, gy + lift - 12); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#1b1b1f"; ctx.fillRect(lx + s * 6 - legW * 0.45, gy + lift - 16, legW * 0.9, 16);
    if (!look.nosocks) { ctx.fillStyle = "#fff"; ctx.fillRect(lx + s * 6 - legW * 0.45, gy + lift - 16, legW * 0.9, 3); }
    ctx.fillStyle = skin;
  });

  // torso
  const top = look.top;
  ctx.fillStyle = skin; ctx.strokeStyle = skinD;
  ctx.beginPath();
  ctx.moveTo(bx - sw, shY); ctx.quadraticCurveTo(bx, shY - r * 0.4, bx + sw, shY);
  ctx.lineTo(bx + ww, waistY); ctx.lineTo(bx - ww, waistY); ctx.closePath(); ctx.fill(); ctx.stroke();
  if (G.bmi > 40) {
    // the belly, which is most of the point
    ctx.fillStyle = skin; ctx.strokeStyle = skinD;
    ctx.beginPath(); ctx.ellipse(bx, waistY - Hb * 0.06, ww * 1.18, Hb * 0.17, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = shade(skin, -0.2); ctx.beginPath(); ctx.arc(bx, waistY - Hb * 0.03, 3, 0, Math.PI * 2); ctx.stroke();
  }
  if (top && (look.shirt || look.robe)) {
    // a shirt, a chef's jacket or a robe: shoulders down to the waist
    ctx.fillStyle = top; ctx.strokeStyle = shade(top, -0.35);
    ctx.beginPath(); ctx.moveTo(bx - sw, shY); ctx.quadraticCurveTo(bx, shY - r * 0.4, bx + sw, shY); ctx.lineTo(bx + ww + (look.robe ? 6 : 0), waistY + (look.robe ? Hb * 0.1 : 0)); ctx.lineTo(bx - ww - (look.robe ? 6 : 0), waistY + (look.robe ? Hb * 0.1 : 0)); ctx.closePath(); ctx.fill(); ctx.stroke();
    if (look.flames) {
      ctx.fillStyle = "#ff7a00";
      ctx.beginPath(); ctx.moveTo(bx - ww, waistY);
      for (let i = 0; i <= 8; i++) { const fx = bx - ww + (i / 8) * ww * 2; ctx.lineTo(fx, waistY - Hb * (i % 2 ? 0.06 : 0.13)); }
      ctx.lineTo(bx + ww, waistY); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#ffd23f";
      ctx.beginPath(); ctx.moveTo(bx - ww, waistY);
      for (let i = 0; i <= 8; i++) { const fx = bx - ww + (i / 8) * ww * 2; ctx.lineTo(fx, waistY - Hb * (i % 2 ? 0.02 : 0.07)); }
      ctx.lineTo(bx + ww, waistY); ctx.closePath(); ctx.fill();
    }
    if (look.tiger) {
      ctx.strokeStyle = "#1a1a1a"; ctx.lineWidth = 3; ctx.lineCap = "round";
      for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) {
        const yy = shY + Hb * (0.05 + i * 0.075), x0 = bx + sx * ww * 0.95, x1 = bx + sx * ww * 0.35;
        ctx.beginPath(); ctx.moveTo(x0, yy); ctx.quadraticCurveTo((x0 + x1) / 2, yy + 5, x1, yy + 2 + (i % 2) * 4); ctx.stroke();
      }
      ctx.lineCap = "butt";
    }
    if (look.khaki) { ctx.strokeStyle = shade(top, -0.35); ctx.lineWidth = 1.5; for (const sx of [-1, 1]) ctx.strokeRect(bx + sx * sw * 0.42 - r * 0.28, shY + Hb * 0.06, r * 0.56, r * 0.5); }
    if (look.chef) { ctx.fillStyle = "#222"; for (let i = 0; i < 2; i++) for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(bx + sx * sw * 0.3, shY + Hb * (0.06 + i * 0.07), 2.5, 0, Math.PI * 2); ctx.fill(); } }
    if (look.robe) {
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.moveTo(bx - r * 0.7, shY - 2); ctx.lineTo(bx, shY + r * 0.9); ctx.lineTo(bx + r * 0.7, shY - 2); ctx.lineTo(bx + r * 0.4, shY - 2); ctx.lineTo(bx, shY + r * 0.45); ctx.lineTo(bx - r * 0.4, shY - 2); ctx.closePath(); ctx.fill();
    }
    if (look.shirt && !look.chef && !look.flames && !look.tiger) { ctx.strokeStyle = shade(top, -0.3); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(bx, shY + 4); ctx.lineTo(bx, waistY); ctx.stroke(); }
  } else if (top) {
    ctx.fillStyle = top;
    ctx.beginPath();
    if (look.sparkle) { ctx.moveTo(bx - sw * 0.75, shY + 2); ctx.lineTo(bx + sw * 0.75, shY + 2); ctx.lineTo(bx + ww, waistY); ctx.lineTo(bx - ww, waistY); }
    else { ctx.moveTo(bx - sw * 0.7, shY + Hb * 0.05); ctx.lineTo(bx + sw * 0.7, shY + Hb * 0.05); ctx.lineTo(bx + ww * 0.95, shY + Hb * 0.15); ctx.lineTo(bx - ww * 0.95, shY + Hb * 0.15); }
    ctx.closePath(); ctx.fill();
    if (look.sparkle) {
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      for (let i = 0; i < 9; i++) { const sx = bx + Math.sin(i * 2.3) * ww * 0.8, sy = shY + 8 + ((i * 37) % (Hb * 0.25)); ctx.fillRect(sx, sy, 2, 2); }
    }
  } else {
    ctx.strokeStyle = shade(skin, -0.18); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(bx - sw * 0.5, shY + Hb * 0.08); ctx.quadraticCurveTo(bx - sw * 0.25, shY + Hb * 0.11, bx, shY + Hb * 0.075); ctx.quadraticCurveTo(bx + sw * 0.25, shY + Hb * 0.11, bx + sw * 0.5, shY + Hb * 0.08); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(bx, shY + Hb * 0.11); ctx.lineTo(bx, waistY - 6); ctx.stroke();
  }

  if (look.chains) {
    ctx.strokeStyle = "#e8c547"; ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(hx, shY - r * 0.6, r * (0.9 + i * 0.32), Math.PI * 0.2, Math.PI * 0.8); ctx.stroke(); }
    ctx.fillStyle = "#e8c547"; ctx.beginPath(); ctx.arc(hx, shY - r * 0.6 + r * 1.55, r * 0.2, 0, Math.PI * 2); ctx.fill();
  }
  if (look.clock) {
    const cy = shY + Hb * 0.11, cr = r * 0.75;
    ctx.strokeStyle = "#e8c547"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(hx - r * 0.5, shY - r * 0.2); ctx.lineTo(hx, cy - cr); ctx.lineTo(hx + r * 0.5, shY - r * 0.2); ctx.stroke();
    ctx.fillStyle = "#f6f2e0"; ctx.strokeStyle = "#e8c547"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(hx, cy, cr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "#111"; ctx.lineWidth = 2; const a = now / 400;
    ctx.beginPath(); ctx.moveTo(hx, cy); ctx.lineTo(hx + Math.cos(a) * cr * 0.7, cy + Math.sin(a) * cr * 0.7); ctx.moveTo(hx, cy); ctx.lineTo(hx + Math.cos(a / 12) * cr * 0.45, cy + Math.sin(a / 12) * cr * 0.45); ctx.stroke();
  }

  // trunks
  if (look.mawashi) {
    // a sumo belt: a thick band and a front flap, no trunks
    ctx.fillStyle = trunks; ctx.strokeStyle = shade(trunks, -0.4); ctx.lineWidth = 2;
    ctx.fillRect(bx - ww * 1.05, waistY - 2, ww * 2.1, Hb * 0.06); ctx.strokeRect(bx - ww * 1.05, waistY - 2, ww * 2.1, Hb * 0.06);
    ctx.beginPath(); ctx.moveTo(bx - ww * 0.35, waistY + Hb * 0.05); ctx.lineTo(bx + ww * 0.35, waistY + Hb * 0.05); ctx.lineTo(bx + ww * 0.2, trunkB + 4); ctx.lineTo(bx - ww * 0.2, trunkB + 4); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else {
  ctx.fillStyle = trunks; ctx.strokeStyle = shade(trunks, -0.4); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(bx - ww - 2, waistY); ctx.lineTo(bx + ww + 2, waistY); ctx.lineTo(bx + ww + 6, trunkB); ctx.lineTo(bx + 3, trunkB); ctx.lineTo(bx, trunkB - 8); ctx.lineTo(bx - 3, trunkB); ctx.lineTo(bx - ww - 6, trunkB); ctx.closePath(); ctx.fill(); ctx.stroke();
  if (look.pin) {
    ctx.save(); ctx.clip(); ctx.strokeStyle = look.pin; ctx.lineWidth = 1;
    for (let x = bx - ww - 6; x < bx + ww + 8; x += 6) { ctx.beginPath(); ctx.moveTo(x, waistY); ctx.lineTo(x, trunkB); ctx.stroke(); }
    ctx.restore();
  }
  ctx.fillStyle = look.trim; ctx.fillRect(bx - ww - 2, waistY, ww * 2 + 4, Math.max(5, Hb * 0.025));
  if (look.num) { ctx.fillStyle = look.trim; ctx.font = `900 ${Math.round(r * 0.75)}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.fillText(look.num, bx - ww * 0.5, trunkB - 6); }
  }
  if (look.bolt) { ctx.strokeStyle = look.trim; ctx.lineWidth = 3; const x = bx - ww * 0.5, y = waistY + 12; ctx.beginPath(); ctx.moveTo(x + 4, y); ctx.lineTo(x - 3, y + 8); ctx.lineTo(x + 3, y + 8); ctx.lineTo(x - 4, y + 16); ctx.stroke(); }

  // neck and head
  ctx.fillStyle = skin; ctx.strokeStyle = skinD; ctx.lineWidth = 2;
  ctx.fillRect(hx - r * 0.45, headCy + r * 0.6, r * 0.9, r * 0.9);
  ctx.save();
  ctx.translate(hx, headCy); ctx.rotate(P.tilt); ctx.translate(-hx, -headCy);
  ctx.beginPath(); ctx.ellipse(hx, headCy, r * (look.wide ? 1.12 : 1), r * 1.06, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  // ears
  ctx.beginPath(); ctx.ellipse(hx - r * (look.wide ? 1.12 : 1), headCy + r * 0.05, r * 0.16, r * 0.24, 0, 0, Math.PI * 2); ctx.ellipse(hx + r * (look.wide ? 1.12 : 1), headCy + r * 0.05, r * 0.16, r * 0.24, 0, 0, Math.PI * 2); ctx.fill();
  if (look.goatee) { ctx.fillStyle = "#1a1a1a"; ctx.beginPath(); ctx.ellipse(hx, headCy + r * 0.82, r * 0.22, r * 0.18, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(hx - r * 0.3, headCy + r * 0.32, r * 0.6, r * 0.06); }
  if (look.chin) { ctx.strokeStyle = skinD; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(hx, headCy + r * 0.85); ctx.lineTo(hx, headCy + r * 0.98); ctx.stroke(); }
  face(ctx, hx, headCy, r, P.face, look, P.flash, now);
  hairFront(ctx, hx, headCy, r, look);
  ctx.restore();

  // arms and gloves: gloves coming at the camera are drawn last
  const sides = [["gl", -1], ["gr", 1]].sort((a, b) => P[a[0]].s - P[b[0]].s);
  for (const [key, s] of sides) {
    const g = P[key];
    const sx = bx + s * (sw - 4), sy = shY + 6;
    const gx = bx + g.x, gyy = shY + g.y;
    const ex = (sx + gx) / 2 + s * (10 + sw * 0.18) * (g.s > 1.5 ? 0.3 : 1), ey = (sy + gyy) / 2 + 14 * k;
    ctx.strokeStyle = skinD; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.lineWidth = sw * 0.36 + 3; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(gx, gyy); ctx.stroke();
    ctx.strokeStyle = skin; ctx.lineWidth = sw * 0.36;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.lineTo(gx, gyy); ctx.stroke();
    if (look.tattoo && s < 0) {
      ctx.strokeStyle = "rgba(20,12,8,0.75)"; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(sx + (ex - sx) * 0.35, sy + (ey - sy) * 0.35, sw * 0.12 + i * 3, 0, Math.PI); ctx.stroke(); }
    }
    glove(ctx, gx, gyy, G.gr * g.s, look.glove);
  }
  props(ctx, P, G, bx, shY, headCy, now);
  ctx.restore();
  return { headX: hx, headY: headCy, bodyX: bx, bodyY: waistY - Hb * 0.06, top: headCy - r };
}

// ----- the opponent on the canvas, plus falling down ----------------------------
function drawOpponent(ctx, fight, now, state) {
  const o = fight.o, foe = fight.foe;
  const G = state.G || (state.G = geom(foe));
  const P = poseFor(o, G, now, foe.look);
  const cx = W / 2 + state.ox;
  const sunday = foe.perk.id === "sunday" && fight.round >= 3;
  if (o.st === "down") {
    const c = fight.count;
    const lying = fight.phase === "over" && !fight.result.win ? 0 : 1;
    const fall = c ? ease((c.t + c.n * 1000 + 900) / 700) : lying;
    const dir = state.fallDir || 1;
    P.face = fight.phase === "over" ? "ko" : "dizzy";
    P.gl = { x: -G.sw - 10, y: 10, s: 1 }; P.gr = { x: G.sw + 10, y: 10, s: 1 };
    ctx.save();
    ctx.translate(cx, GROUND); ctx.rotate(dir * fall * 1.45); ctx.translate(-cx, -GROUND);
    const m = drawFighter(ctx, foe, G, P, cx, GROUND - fall * 20, now, { sunday, round: fight.round });
    ctx.restore();
    return m;
  }
  state.fallDir = state.lastHitDir || 1;
  return drawFighter(ctx, foe, G, P, cx, GROUND, now, { sunday, round: fight.round });
}

// ----- you, from behind -----------------------------------------------------------
function hairBack(ctx, x, y, r, look) {
  ctx.fillStyle = look.hairC;
  switch (look.hair) {
    case "bald": ctx.fillStyle = "rgba(255,255,255,0.2)"; ctx.beginPath(); ctx.ellipse(x + r * 0.3, y - r * 0.5, r * 0.3, r * 0.15, 0.5, 0, Math.PI * 2); ctx.fill(); break;
    case "cap":
      ctx.fillStyle = look.cap || "#111"; ctx.beginPath(); ctx.arc(x, y, r * 1.04, Math.PI, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#ddd"; ctx.fillRect(x - r * 0.3, y - r * 0.05, r * 0.6, r * 0.1); break;
    case "puff": ctx.beginPath(); ctx.arc(x, y - r * 1.05, r * 0.55, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(x, y, r * 1.03, Math.PI * 0.95, Math.PI * 2.05); ctx.fill(); break;
    case "pony": ctx.beginPath(); ctx.arc(x, y, r * 1.03, Math.PI * 0.9, Math.PI * 2.1); ctx.fill(); ctx.beginPath(); ctx.ellipse(x, y + r * 0.9, r * 0.28, r * 0.7, 0, 0, Math.PI * 2); ctx.fill(); break;
    case "afro": ctx.beginPath(); ctx.arc(x, y - r * 0.15, r * 1.6, 0, Math.PI * 2); ctx.fill(); break;
    case "spiky": ctx.beginPath(); for (let i = 0; i <= 12; i++) { const a = Math.PI * (0.9 + (i / 12) * 1.2); const rr = r * (i % 2 ? 1.05 : 1.5); ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); break;
    case "bob": ctx.beginPath(); ctx.arc(x, y, r * 1.12, Math.PI * 0.9, Math.PI * 2.1); ctx.lineTo(x + r * 1.1, y + r * 0.6); ctx.lineTo(x - r * 1.1, y + r * 0.6); ctx.closePath(); ctx.fill(); break;
    case "mohawk": ctx.fillRect(x - r * 0.22, y - r * 1.5, r * 0.44, r * 1.6); break;
    case "mullet": ctx.beginPath(); ctx.arc(x, y, r * 1.05, Math.PI * 0.85, Math.PI * 2.15); ctx.lineTo(x + r * 0.75, y + r * 1.45); ctx.quadraticCurveTo(x, y + r * 1.7, x - r * 0.75, y + r * 1.45); ctx.closePath(); ctx.fill(); break;
    case "topknot": ctx.beginPath(); ctx.arc(x, y, r * 1.03, Math.PI * 0.95, Math.PI * 2.05); ctx.fill(); ctx.beginPath(); ctx.ellipse(x, y - r * 1.1, r * 0.42, r * 0.2, 0, 0, Math.PI * 2); ctx.fill(); break;
    case "flow": ctx.beginPath(); ctx.arc(x, y, r * 1.05, Math.PI * 0.85, Math.PI * 2.15); ctx.lineTo(x + r * 0.9, y + r * 0.9); ctx.lineTo(x - r * 0.9, y + r * 0.9); ctx.closePath(); ctx.fill(); break;
    default: ctx.beginPath(); ctx.arc(x, y, r * 1.03, Math.PI * 0.92, Math.PI * 2.08); ctx.fill(); break;
  }
}

function drawPlayer(ctx, fight, now, target, state) {
  const p = fight.p, me = fight.me, look = me.look, pp = fight.pp;
  const size = 0.82 + (me.ht - 56) / 29 * 0.32;
  const bulk = Math.min(1.6, geom(me).bulk);
  const r = 25 * size;
  let x = W / 2, y = 0, rot = 0;
  const t = p.t;
  if (p.st === "dodge") {
    const ph = t / pp.dodgeT, out = ph < 0.25 ? ease(ph / 0.25) : ph < 0.7 ? 1 : 1 - ease((ph - 0.7) / 0.3);
    x += p.side * 78 * out; rot = p.side * 0.22 * out; y += 10 * out;
  }
  if (p.st === "block") y += 12;
  if (p.st === "hit") { x += Math.sin(t / 18) * 6 * (1 - t / 380); y += 6; }
  if (p.st === "down") y += Math.min(150, (fight.count ? fight.count.t + 900 + fight.count.n * 1000 : 900) / 6);
  const headY = 338 + y - (size - 1) * 30, shY = headY + r * 1.25;
  const sw = 58 * size * bulk;
  ctx.save();
  ctx.translate(x, H); ctx.rotate(rot); ctx.translate(-x, -H);
  ctx.globalAlpha = 0.74;
  const skin = p.gassed ? shade(look.skin, 0.25) : look.skin;
  const skinD = shade(look.skin, -0.35);
  // back
  ctx.fillStyle = skin; ctx.strokeStyle = skinD; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(x - sw, shY); ctx.quadraticCurveTo(x, shY - r * 0.5, x + sw, shY); ctx.lineTo(x + sw * 0.78, H + 10); ctx.lineTo(x - sw * 0.78, H + 10); ctx.closePath(); ctx.fill(); ctx.stroke();
  if (look.top) { ctx.fillStyle = look.top; ctx.fillRect(x - sw * 0.75, shY + 26 * size, sw * 1.5, 30 * size); }
  ctx.strokeStyle = shade(look.skin, -0.15); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, shY + 10); ctx.lineTo(x, H); ctx.stroke();
  // trunks waistband with the name
  const tY = Math.min(H - 14, shY + 96 * size);
  ctx.fillStyle = look.trunks; ctx.fillRect(x - sw * 0.8, tY, sw * 1.6, 40);
  ctx.fillStyle = look.trim; ctx.fillRect(x - sw * 0.8, tY, sw * 1.6, 5);
  ctx.font = `900 ${11 * size}px system-ui`; ctx.textAlign = "center"; ctx.fillText(me.short, x, tY + 18);
  // head
  ctx.fillStyle = skin; ctx.strokeStyle = skinD;
  ctx.fillRect(x - r * 0.45, headY + r * 0.6, r * 0.9, r * 0.7);
  ctx.beginPath(); ctx.arc(x, headY, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  [-1, 1].forEach((s) => { ctx.beginPath(); ctx.ellipse(x + s * r, headY + r * 0.1, r * 0.15, r * 0.25, 0, 0, Math.PI * 2); ctx.fill(); });
  hairBack(ctx, x, headY, r, look);
  // arms and gloves
  const gR = 19 * size;
  const guardL = { x: x - r * 1.25, y: headY + r * 0.35 }, guardR = { x: x + r * 1.25, y: headY + r * 0.35 };
  let gl = { ...guardL, s: 1 }, gr = { ...guardR, s: 1 };
  if (p.st === "block") { gl = { x: x - r * 0.55, y: headY - r * 0.2, s: 1.15 }; gr = { x: x + r * 0.55, y: headY - r * 0.2, s: 1.15 }; }
  if (p.st === "punch" || p.st === "star") {
    const wind = p.st === "star" ? (me.perk.id === "boknows" ? 200 : 280) : pp.wind;
    const rec = p.st === "star" ? 420 : pp.rec;
    const ext = t < wind ? ease(t / wind) : 1 - ease((t - wind) / rec);
    const hand = p.st === "star" ? "R" : p.hand;
    const tg = p.st === "star" ? { x: target.headX, y: target.headY + 6 } : p.high ? { x: target.headX + (hand === "L" ? -6 : 6), y: target.headY + 4 } : { x: target.bodyX + (hand === "L" ? -10 : 10), y: target.bodyY };
    const from = hand === "L" ? guardL : guardR;
    let pos = { x: lerp(from.x, tg.x, ext), y: lerp(from.y, tg.y, ext), s: lerp(1, 0.62, ext) };
    if (p.st === "star" && t < wind) pos = { x: from.x + 10, y: from.y + 50 * ease(t / wind), s: 1.1 };
    if (hand === "L") gl = pos; else gr = pos;
  }
  if (p.st === "down") { gl = { x: x - r * 1.6, y: headY + r * 2, s: 1 }; gr = { x: x + r * 1.6, y: headY + r * 2, s: 1 }; }
  [[gl, -1], [gr, 1]].forEach(([g, s]) => {
    const sx = x + s * (sw - 8), sy = shY + 8;
    ctx.strokeStyle = skinD; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.lineWidth = 26 * size;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(g.x, g.y + gR * 0.6); ctx.stroke();
    ctx.strokeStyle = skin; ctx.lineWidth = 22 * size;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(g.x, g.y + gR * 0.6); ctx.stroke();
    glove(ctx, g.x, g.y, gR * g.s, look.glove);
  });
  if (p.st === "star" && t < 300) {
    ctx.globalAlpha = 0.6; ctx.fillStyle = "#ffd23f";
    ctx.beginPath(); ctx.arc(gr.x, gr.y, gR * 1.8 + Math.sin(now / 30) * 4, 0, Math.PI * 2); ctx.fill();
  }
  if (p.gassed) {
    ctx.globalAlpha = 0.9; ctx.fillStyle = "#9fd8ff";
    for (let i = 0; i < 3; i++) { const a = ((now / 400 + i / 3) % 1); ctx.beginPath(); ctx.ellipse(x + (i - 1) * r * 0.9, headY - r * 0.5 + a * 40, 3, 5, 0, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.restore();
}

// ----- HUD ---------------------------------------------------------------------------
function bar(ctx, x, y, w, h, frac, color, right) {
  ctx.fillStyle = "#000a"; ctx.fillRect(x, y, w, h);
  const f = clamp(frac, 0, 1);
  ctx.fillStyle = color;
  if (right) ctx.fillRect(x + w * (1 - f), y, w * f, h); else ctx.fillRect(x, y, w * f, h);
  ctx.strokeStyle = "#fff8"; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}
const hpColor = (v) => (v > 50 ? "#3ddc97" : v > 25 ? "#ffcb05" : "#ff5b4a");

function star(ctx, x, y, r, fill) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const rr = i % 2 ? r * 0.45 : r; const a = -Math.PI / 2 + i * Math.PI / 5; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  ctx.closePath();
  ctx.fillStyle = fill ? "#ffd23f" : "#ffffff22"; ctx.fill();
  ctx.strokeStyle = fill ? "#a57d00" : "#ffffff55"; ctx.lineWidth = 1; ctx.stroke();
}

function hud(ctx, fight, state) {
  const p = fight.p, o = fight.o;
  ctx.fillStyle = "#0b0b12ee"; ctx.fillRect(0, 0, W, 58);
  ctx.font = "800 11px system-ui, sans-serif"; ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#fff"; ctx.textAlign = "left"; ctx.fillText(fight.me.short, 8, 14);
  ctx.textAlign = "right"; ctx.fillText(fight.foe.short, W - 8, 14);
  const dispP = state.dispP = lerp(state.dispP ?? p.hp, p.hp, 0.2), dispO = state.dispO = lerp(state.dispO ?? o.hp, o.hp, 0.2);
  bar(ctx, 8, 19, 130, 11, dispP / 100, hpColor(p.hp));
  bar(ctx, W - 138, 19, 130, 11, dispO / 100, hpColor(o.hp), true);
  // gas
  const gf = p.gas / fight.pp.gasMax;
  bar(ctx, 8, 34, 80, 5, gf, p.gassed ? "#ff7ac0" : "#5ac8fa");
  ctx.fillStyle = p.gassed ? "#ff7ac0" : "#8fb6c9"; ctx.font = "700 8px system-ui"; ctx.textAlign = "left"; ctx.fillText(p.gassed ? "GASSED — DODGE!" : "GAS", 92, 40);
  for (let i = 0; i < STAR_MAX; i++) star(ctx, 16 + i * 20, 50, 7, i < p.stars);
  // knockdowns
  ctx.fillStyle = "#ff5b4a";
  for (let i = 0; i < p.downsR; i++) ctx.fillRect(130 - i * 8, 46, 5, 5);
  for (let i = 0; i < o.downsR; i++) ctx.fillRect(W - 135 + i * 8, 46, 5, 5);
  // clock
  const secs = Math.ceil(fight.clock / 1000), mm = Math.floor(secs / 60), ss = String(secs % 60).padStart(2, "0");
  ctx.textAlign = "center"; ctx.fillStyle = fight.clock <= 30000 ? "#ffcb05" : "#fff";
  ctx.font = "900 16px ui-monospace, Menlo, monospace"; ctx.fillText(`${mm}:${ss}`, W / 2, 28);
  ctx.font = "800 9px system-ui"; ctx.fillStyle = "#aab"; ctx.fillText(`ROUND ${fight.round}`, W / 2, 41);
  if (fight.foe.perk.id === "sunday" && fight.round >= 3) { ctx.fillStyle = "#ff4d4d"; ctx.fillText("SUNDAY RED", W - 60, 53); }
  if (fight.me.perk.id === "clutch" && fight.clock <= 30000 && fight.phase === "fight") { ctx.fillStyle = "#ffcb05"; ctx.fillText("CLUTCH", 100, 53); }
}

function outlinedText(ctx, text, x, y, size, color, stroke = "#000") {
  ctx.font = `900 ${size}px system-ui, -apple-system, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.lineWidth = Math.max(3, size / 7); ctx.strokeStyle = stroke; ctx.lineJoin = "round";
  ctx.strokeText(text, x, y); ctx.fillStyle = color; ctx.fillText(text, x, y);
  ctx.textBaseline = "alphabetic";
}

function hintArrows(ctx, fight, now) {
  const o = fight.o;
  if (o.st !== "tell" || !o.move || o.move.kind === "feint") return;
  const m = o.move;
  if (m.switchAt && !o.switched) { outlinedText(ctx, "WAIT…", W / 2, 268, 16, "#ffcb05"); return; }
  const away = m.kind === "hook" || m.away;
  const unblock = m.kind === "upper" || m.kind === "overhead" || m.kind === "charge";
  const left = !(away && o.side === "L"), right = !(away && o.side === "R");
  const a = 0.6 + Math.sin(now / 80) * 0.4;
  ctx.globalAlpha = a;
  if (left) outlinedText(ctx, "◀", 70, 262, 30, "#3ddc97");
  if (right) outlinedText(ctx, "▶", W - 70, 262, 30, "#3ddc97");
  outlinedText(ctx, unblock ? "NO BLOCK" : "▼ BLOCK OK", W / 2, 280, 11, unblock ? "#ff7a6a" : "#9fd8ff");
  ctx.globalAlpha = 1;
}

// ----- one frame -----------------------------------------------------------------------
export function makeView() {
  return { ox: 0, shake: 0, flash: 0, popups: [], bubbles: [], flashes: [], sparks: [], G: null, dispP: null, dispO: null, lastHitDir: 1 };
}

export function viewEvent(view, e, fight) {
  const pop = (text, color, size = 22, y = 170) => view.popups.push({ text, color, size, x: W / 2 + (Math.random() - 0.5) * 40, y, t: 0 });
  switch (e.k) {
    case "land": {
      view.shake = e.star ? 14 : e.dmg > 6 ? 6 : 3;
      view.lastHitDir = e.hand === "L" ? 1 : -1;
      view.sparks.push({ x: W / 2 + (Math.random() - 0.5) * 30, y: e.where === "head" ? view.headY || 150 : view.bodyY || 230, t: 0, big: !!e.star });
      if (e.star) { view.flash = 1; pop(e.n >= 3 ? "MEGA STAR!" : "STAR PUNCH!", "#ffd23f", 30, 150); }
      for (let i = 0; i < (e.star ? 8 : 2); i++) view.flashes.push({ x: Math.random() * W, y: 40 + Math.random() * 150, t: -Math.random() * 300 });
      break;
    }
    case "counter": pop("COUNTER!", "#ffd23f", 26, 140); break;
    case "star": pop("★ +1", "#ffd23f", 20, 120); break;
    case "starLost": pop("★ lost", "#aaa", 14, 330); break;
    case "blocked": pop(e.star ? "BLOCKED!" : "blocked", "#9fd8ff", e.star ? 22 : 13, 200); break;
    case "hit": view.shake = e.big ? 12 : 7; view.flash = Math.max(view.flash, e.big ? 0.5 : 0.25); view.redFlash = 1; if (e.into) pop("WRONG WAY!", "#ff7a6a", 16, 300); else if (e.gb) pop("CAN'T BLOCK THAT", "#ff7a6a", 14, 300); break;
    case "blockHit": view.shake = 3; pop(e.dmg === 0 ? "NO SELL" : "guard", "#9fd8ff", 12, 300); break;
    case "whiff": pop(e.ducked ? "DUCKED!" : "MISS!", "#3ddc97", 18, 220); break;
    case "sway": pop("slipped", "#ccc", 14, 200); break;
    case "bubble": view.bubbles.push({ text: e.text, t: 0 }); break;
    case "heal": pop("+HP", "#3ddc97", 18, e.mine ? 320 : 110); break;
    case "shaken": pop("SHAKEN! −★ −GAS", "#ff7a6a", 16, 320); break;
    case "clock": pop("+0:20 ON THE CLOCK", "#ffcb05", 16, 90); break;
    case "overruled": pop("OVERRULED!", "#9fd8ff", 20, 300); break;
    case "accident": pop("happy little accident", "#3ddc97", 13, 320); break;
    case "roar": pop("ROAAAR!", "#e8892c", 22, 240); break;
    case "crikey": pop("CRIKEY!", "#ffd23f", 20, 300); break;
    case "buff": pop("POWERED UP", "#ff7a6a", 14, 110); break;
    case "gassed": pop("GASSED!", "#ff7ac0", 22, 330); break;
    case "recovered": pop("second wind", "#5ac8fa", 14, 330); break;
    case "tired": pop("too tired", "#ff7ac0", 12, 340); break;
    case "nope": pop("no stars", "#aaa", 12, 340); break;
    case "fake": pop("fake!", "#ffcb05", 14, 200); break;
    case "down": view.shake = 16; for (let i = 0; i < 14; i++) view.flashes.push({ x: Math.random() * W, y: 40 + Math.random() * 150, t: -Math.random() * 600 }); break;
    default: break;
  }
}

export function draw(ctx, fight, view, now, dt, opts = {}) {
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  if (view.shake > 0.3) { ctx.translate((Math.random() - 0.5) * view.shake, (Math.random() - 0.5) * view.shake); view.shake *= 0.86; }
  for (const f of view.flashes) f.t += dt;
  view.flashes = view.flashes.filter((f) => f.t < 220);
  if (Math.random() < 0.03) view.flashes.push({ x: Math.random() * W, y: 40 + Math.random() * 150, t: 0 });
  arena(ctx, now, view.flashes);

  // the opponent drifts a little, and leans into hooks from their side
  const o = fight.o;
  const want = o.st === "tell" && o.move && o.move.kind === "hook" ? (o.side === "L" ? 10 : -10) : o.st === "sway" ? 0 : Math.sin(now / 900) * 6;
  view.ox = lerp(view.ox, want, 0.1);
  const target = drawOpponent(ctx, fight, now, view);
  view.headY = target.headY; view.bodyY = target.bodyY;

  // speech bubbles over their head
  for (const b of view.bubbles) b.t += dt;
  view.bubbles = view.bubbles.filter((b) => b.t < 1600);
  const b = view.bubbles[view.bubbles.length - 1];
  if (b) {
    const by = Math.max(78, target.top - 22);
    ctx.font = "900 15px system-ui"; const w = ctx.measureText(b.text).width + 18;
    ctx.fillStyle = "#fff"; ctx.strokeStyle = "#000"; ctx.lineWidth = 2;
    const bx = clamp(target.headX + 30, w / 2 + 4, W - w / 2 - 4);
    ctx.beginPath(); ctx.roundRect(bx - w / 2, by - 14, w, 26, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#111"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(b.text, bx, by); ctx.textBaseline = "alphabetic";
  }

  // hit sparks
  for (const s of view.sparks) s.t += dt;
  view.sparks = view.sparks.filter((s) => s.t < 260);
  for (const s of view.sparks) {
    const a = 1 - s.t / 260, R = (s.big ? 46 : 22) * (0.5 + s.t / 260);
    ctx.strokeStyle = `rgba(255,230,120,${a})`; ctx.lineWidth = s.big ? 5 : 3;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) { const ang = i * Math.PI / 4 + 0.3; ctx.moveTo(s.x + Math.cos(ang) * R * 0.4, s.y + Math.sin(ang) * R * 0.4); ctx.lineTo(s.x + Math.cos(ang) * R, s.y + Math.sin(ang) * R); }
    ctx.stroke();
  }

  frontRopes(ctx);
  drawPlayer(ctx, fight, now, target, view);
  if (opts.hints && fight.phase === "fight" && !fight.count) hintArrows(ctx, fight, now);

  // full-screen flashes
  if (view.flash > 0.02) { ctx.fillStyle = `rgba(255,255,255,${view.flash * 0.6})`; ctx.fillRect(-20, -20, W + 40, H + 40); view.flash *= 0.85; }
  if (view.redFlash > 0.02) { ctx.fillStyle = `rgba(255,30,30,${view.redFlash * 0.25})`; ctx.fillRect(-20, -20, W + 40, H + 40); view.redFlash *= 0.85; }

  // pop-up words
  for (const pu of view.popups) pu.t += dt;
  view.popups = view.popups.filter((pu) => pu.t < 900);
  for (const pu of view.popups) {
    ctx.globalAlpha = 1 - clamp((pu.t - 600) / 300, 0, 1);
    outlinedText(ctx, pu.text, pu.x, pu.y - pu.t * 0.03, pu.size * (pu.t < 90 ? 0.7 + pu.t / 300 : 1), pu.color);
  }
  ctx.globalAlpha = 1;

  // big centre messages
  if (fight.phase === "intro") {
    const t = fight.phaseT;
    if (t < 1000) outlinedText(ctx, `ROUND ${fight.round}`, W / 2, 190, 40, "#fff");
    else outlinedText(ctx, "FIGHT!", W / 2, 190, 52 + (t - 1000) / 40, "#ffcb05");
  }
  const c = fight.count;
  if (c) {
    if (c.tko) outlinedText(ctx, "T.K.O.!", W / 2, 180, 56, "#ff5b4a");
    else {
      if (c.n > 0) outlinedText(ctx, String(c.n), W / 2, 170, 70 + (1 - c.t / 1000) * 20, "#fff");
      else outlinedText(ctx, "DOWN!", W / 2, 170, 48, "#ff5b4a");
      if (c.who === "p") {
        outlinedText(ctx, "TAP ANY BUTTON TO GET UP!", W / 2, 240, 15, "#ffcb05");
        bar(ctx, W / 2 - 80, 256, 160, 12, c.meter / c.need, "#ffcb05");
      }
    }
  }
  if (fight.phase === "over" && fight.result) {
    const r = fight.result;
    const txt = r.how === "DEC" ? "DECISION" : r.how === "TKO" ? "T.K.O.!" : "K.O.!";
    outlinedText(ctx, txt, W / 2, 170, 54, r.win ? "#ffd23f" : "#ff5b4a");
  }
  if (fight.phase === "break") outlinedText(ctx, "TIME!", W / 2, 180, 54, "#fff");
  hud(ctx, fight, view);
  ctx.restore();
}

// A head-and-shoulders portrait for menus.
export function drawPortrait(ctx, f, w, h, now = 0, mood = "normal") {
  const G = geom(f);
  ctx.clearRect(0, 0, w, h);
  const s = (h * 1.35) / (G.r * 2 + G.Hb * 0.42);
  ctx.save();
  ctx.scale(s, s);
  const vw = w / s, vh = h / s;
  const P = { gl: { x: -G.sw * 0.6, y: G.r * 0.7, s: 1 }, gr: { x: G.sw * 0.6, y: G.r * 0.7, s: 1 }, lean: 0, crouch: Math.sin(now / 300) * 1.2, tilt: 0, lift: 0, rot: 0, scale: 1, face: mood, flash: false, prop: null, shrug: 0 };
  // place the head near the top of the box
  const gy = G.Hb - G.r + G.r * 1.25 + 2;
  drawFighter(ctx, f, G, P, vw / 2, gy, now);
  ctx.restore();
  void vh;
  if (mood === "secret") {
    ctx.save(); ctx.globalCompositeOperation = "source-atop"; ctx.fillStyle = "#07060c"; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over"; ctx.fillStyle = "#ffd23f"; ctx.font = `900 ${h * 0.4}px system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("?", w / 2, h * 0.45);
    ctx.restore();
  }
}
