// Every fighter in profile, for the two side-on modes (Brawl and Dash).
// Same rule as render.js: nothing here is drawn per fighter. A figure is built
// from the roster's look and measurements, so Shaq is a head taller than Bolt
// and Konishiki is twice as deep — and a fighter added to the roster appears
// in these modes with no new art.
//
// A pose names where the feet and hands go; knees and elbows are solved with
// two-bone IK, so a pose is a handful of numbers rather than a drawing.

import { geom } from "./render.js";
import { clamp } from "./engine.js";

export const shade = (hex, amt) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => clamp(Math.round(c + amt * (amt < 0 ? c : 255 - c)), 0, 255);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};
export const lerp = (a, b, t) => a + (b - a) * t;

// Proportions for one fighter at a given scale: px is how tall a 6'6" fighter is drawn.
export function rig(f, px = 130) {
  const G = geom(f);
  const h = px * Math.pow(f.ht / 78, 0.95);
  const bulk = Math.min(2.1, G.bulk);
  return {
    f, look: f.look, h, bulk, bmi: G.bmi,
    r: h * 0.085,
    hipH: h * 0.47, torso: h * 0.29, neck: h * 0.025,
    ul: h * 0.25, ll: h * 0.25, ua: h * 0.17, fa: h * 0.16,
    limb: h * 0.052 * clamp(0.7 + bulk * 0.32, 0.85, 1.55),
    depth: h * 0.075 * bulk, // half the torso, front to back
    half: h * 0.075 * bulk + h * 0.05, // half-width of the body for collisions
  };
}

// Two-bone IK. bend +1 puts the joint on the +x side of the line (knees),
// -1 on the other (elbows).
function ik(ax, ay, tx, ty, l1, l2, bend) {
  let dx = tx - ax, dy = ty - ay;
  let d = Math.hypot(dx, dy);
  const max = l1 + l2 - 0.01, min = Math.abs(l1 - l2) + 0.01;
  if (d > max) { tx = ax + (dx / d) * max; ty = ay + (dy / d) * max; dx = tx - ax; dy = ty - ay; d = max; }
  if (d < min) d = min;
  const a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const base = Math.atan2(dy, dx);
  const ang = base - bend * a;
  return { jx: ax + Math.cos(ang) * l1, jy: ay + Math.sin(ang) * l1, tx, ty };
}

function limb(ctx, ax, ay, j, w, color, outline) {
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.strokeStyle = outline; ctx.lineWidth = w + 3;
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(j.jx, j.jy); ctx.lineTo(j.tx, j.ty); ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(j.jx, j.jy); ctx.lineTo(j.tx, j.ty); ctx.stroke();
}

// ----- poses ------------------------------------------------------------------
// Feet are relative to the ground under the hip (y up is negative); hands are
// relative to the shoulder. All lengths are fractions of height, u.
export function pose(name, R, t = 0, e = 1) {
  const u = R.h;
  const P = (o) => ({ hy: 0, hx: 0, lean: 0, rot: 0, face: "normal", ...o });
  const guardF = [0.15 * u, -0.03 * u], guardB = [0.1 * u, 0.01 * u];
  const bob = Math.sin(t / 170) * 0.008 * u;
  switch (name) {
    case "stand":
      return P({ hy: 0.015 * u + bob, ff: [0.12 * u, 0], bf: [-0.1 * u, 0], fh: guardF, bh: guardB, lean: 0.05 });
    case "walk": {
      const ph = t / 120;
      return P({ hy: 0.03 * u + Math.abs(Math.sin(ph)) * 0.01 * u, ff: [0.1 * u + Math.sin(ph) * 0.07 * u, -Math.max(0, Math.cos(ph)) * 0.04 * u], bf: [-0.08 * u - Math.sin(ph) * 0.07 * u, -Math.max(0, -Math.cos(ph)) * 0.04 * u], fh: guardF, bh: guardB, lean: 0.06 });
    }
    case "crouch":
      return P({ hy: 0.17 * u, ff: [0.16 * u, 0], bf: [-0.13 * u, 0], fh: [0.15 * u, 0.0], bh: [0.1 * u, 0.04 * u], lean: 0.25 });
    case "block":
      return P({ hy: 0.04 * u, ff: [0.1 * u, 0], bf: [-0.13 * u, 0], fh: [0.1 * u, -0.08 * u], bh: [0.13 * u, -0.03 * u], lean: -0.08, face: "grit" });
    case "cblock":
      return P({ hy: 0.17 * u, ff: [0.14 * u, 0], bf: [-0.14 * u, 0], fh: [0.12 * u, -0.05 * u], bh: [0.14 * u, 0.0], lean: 0.1, face: "grit" });
    case "jump":
      return P({ ff: [0.12 * u, -0.17 * u], bf: [-0.06 * u, -0.12 * u], fh: [0.14 * u, -0.06 * u], bh: [0.06 * u, -0.1 * u], lean: 0.1 });
    case "punch": { // e: 0 wound, 1 extended
      const ext = R.ua + R.fa;
      return P({ hy: 0.03 * u, hx: 0.02 * u * e, ff: [0.14 * u, 0], bf: [-0.11 * u, 0], fh: [lerp(guardF[0], ext * 0.97, e), lerp(guardF[1], 0.0, e)], bh: guardB, lean: 0.05 + 0.12 * e, face: e > 0.5 ? "shout" : "normal" });
    }
    case "lowpunch": {
      const ext = R.ua + R.fa;
      return P({ hy: 0.17 * u, ff: [0.16 * u, 0], bf: [-0.13 * u, 0], fh: [lerp(0.15 * u, ext * 0.95, e), lerp(0, 0.1 * u, e)], bh: [0.1 * u, 0.04 * u], lean: 0.3 });
    }
    case "kick":
      return P({ hy: 0.01 * u, ff: [lerp(0.12 * u, 0.5 * u, e), lerp(0, -0.36 * u, e)], bf: [-0.05 * u, 0], fh: [0.05 * u, -0.02 * u], bh: [-0.1 * u, 0.05 * u], lean: -0.2 * e, face: e > 0.5 ? "shout" : "normal" });
    case "sweep":
      return P({ hy: 0.2 * u, ff: [lerp(0.15 * u, 0.55 * u, e), -0.02 * u], bf: [-0.12 * u, 0], fh: [-0.02 * u, 0.2 * u], bh: [0.12 * u, 0.05 * u], lean: 0.35 });
    case "jkick":
      return P({ ff: [lerp(0.1 * u, 0.42 * u, e), lerp(-0.15 * u, -0.08 * u, e)], bf: [-0.06 * u, -0.2 * u], fh: [0.06 * u, -0.06 * u], bh: [-0.06 * u, -0.04 * u], lean: -0.15 * e, face: "shout" });
    case "jpunch":
      return P({ ff: [0.1 * u, -0.17 * u], bf: [-0.06 * u, -0.12 * u], fh: [lerp(0.12 * u, 0.3 * u, e), lerp(-0.06 * u, 0.12 * u, e)], bh: [0.04 * u, -0.08 * u], lean: 0.2 * e, face: "shout" });
    case "hit":
      return P({ hy: 0.03 * u, hx: -0.03 * u, ff: [0.1 * u, 0], bf: [-0.12 * u, 0], fh: [0.02 * u, -0.12 * u], bh: [-0.08 * u, -0.06 * u], lean: -0.35, face: "hurt" });
    case "air-hit":
      return P({ ff: [0.16 * u, -0.1 * u], bf: [0.06 * u, -0.05 * u], fh: [-0.06 * u, -0.16 * u], bh: [-0.12 * u, -0.08 * u], lean: -0.6, face: "hurt" });
    case "down": // lying on the back; drawSide rotates the figure
      return P({ ff: [0.12 * u, 0], bf: [-0.06 * u, -0.03 * u], fh: [-0.05 * u, 0.14 * u], bh: [0.08 * u, 0.12 * u], rot: -Math.PI / 2 * e, face: e > 0.8 ? "ko" : "hurt" });
    case "dash": { // lunging sprint, front fist leading
      const ph = t / 55;
      return P({ hy: 0.05 * u, ff: [0.2 * u + Math.sin(ph) * 0.1 * u, -Math.max(0, Math.cos(ph)) * 0.08 * u], bf: [-0.22 * u - Math.sin(ph) * 0.1 * u, -0.05 * u], fh: [R.ua + R.fa - 0.01 * u, 0.0], bh: [-0.12 * u, 0.12 * u], lean: 0.55, face: "shout" });
    }
    case "windup":
      return P({ hy: 0.06 * u, ff: [0.14 * u, 0], bf: [-0.14 * u, 0], fh: [-0.12 * u, -0.14 * u], bh: [-0.06 * u, 0.04 * u], lean: -0.25, face: "grit" });
    case "swing":
      return P({ hy: 0.04 * u, hx: 0.04 * u, ff: [0.18 * u, 0], bf: [-0.12 * u, 0], fh: [R.ua + R.fa - 0.02 * u, -0.06 * u], bh: [-0.04 * u, 0.08 * u], lean: 0.3, face: "shout" });
    case "slam": // both fists overhead, coming down as e rises
      return P({ ff: [0.12 * u, -0.12 * u], bf: [-0.06 * u, -0.08 * u], fh: [lerp(0.02 * u, 0.32 * u, e), lerp(-0.3 * u, 0.12 * u, e)], bh: [lerp(-0.02 * u, 0.26 * u, e), lerp(-0.3 * u, 0.14 * u, e)], lean: lerp(-0.3, 0.4, e), face: "shout" });
    case "throw": // overhand: from cocked behind the head to released in front
      return P({ hy: 0.03 * u, ff: [0.16 * u, 0], bf: [-0.12 * u, 0], fh: [0.12 * u, 0.04 * u], bh: [lerp(-0.18 * u, 0.3 * u, e), lerp(-0.2 * u, 0.02 * u, e)], lean: lerp(-0.2, 0.3, e), face: e > 0.4 ? "shout" : "grit", backArmFront: true });
    case "flurry": {
      const k = Math.sin(t / 30) > 0;
      const ext = R.ua + R.fa;
      return P({ hy: 0.04 * u, ff: [0.16 * u, 0], bf: [-0.12 * u, 0], fh: k ? [ext * 0.95, -0.02 * u] : guardF, bh: k ? [0.1 * u, 0.02 * u] : [ext * 0.9, 0.02 * u], lean: 0.18, face: "shout", backArmFront: !k });
    }
    case "taunt":
      return P({ ff: [0.1 * u, 0], bf: [-0.1 * u, 0], fh: [0.1 * u, -0.28 * u], bh: [-0.06 * u, 0.06 * u], lean: -0.05, face: "grin" });
    case "win-bolt": // the archer: one arm drawn back, the other aimed at the sky
      return P({ ff: [0.16 * u, 0], bf: [-0.14 * u, 0], fh: [0.24 * u, -0.25 * u], bh: [0.02 * u, -0.1 * u], lean: -0.12, face: "grin" });
    case "win":
      return P({ ff: [0.1 * u, 0], bf: [-0.1 * u, 0], fh: [0.08 * u, -0.32 * u], bh: [0.05 * u, 0.04 * u], lean: -0.05, face: "grin" });
    case "run": { // the sprint cycle; t in ms, cadence from the caller via e (strides per second)
      const ph = (t / 1000) * Math.PI * 2 * (e || 2.2);
      const s = Math.sin(ph), c = Math.cos(ph);
      return P({
        hy: 0.02 * u - Math.abs(c) * 0.025 * u,
        ff: [s * 0.24 * u, -Math.max(0, c) * 0.16 * u], bf: [-s * 0.24 * u, -Math.max(0, -c) * 0.16 * u],
        fh: [-s * 0.2 * u, 0.2 * u - Math.max(0, -s) * 0.1 * u], bh: [s * 0.2 * u, 0.2 * u - Math.max(0, s) * 0.1 * u],
        lean: 0.22, face: "grit",
      });
    }
    case "rjump":
      return P({ ff: [0.2 * u, -0.12 * u], bf: [-0.2 * u, -0.04 * u], fh: [0.12 * u, -0.1 * u], bh: [-0.16 * u, 0.12 * u], lean: 0.25, face: "shout" });
    case "slide":
      return P({ hy: 0.2 * u, ff: [0.45 * u, 0], bf: [0.2 * u, 0], fh: [-0.16 * u, 0.1 * u], bh: [0.08 * u, 0.12 * u], lean: -0.95, face: "grit" });
    case "rpunch": {
      const ext = R.ua + R.fa;
      return P({ hy: 0.02 * u, ff: [0.18 * u, -0.03 * u], bf: [-0.2 * u, -0.06 * u], fh: [ext * 0.97, -0.01 * u], bh: [-0.14 * u, 0.12 * u], lean: 0.3, face: "shout" });
    }
    case "stumble":
      return P({ hy: 0.06 * u, ff: [0.2 * u, 0], bf: [-0.1 * u, -0.08 * u], fh: [0.2 * u, 0.16 * u], bh: [0.14 * u, 0.18 * u], lean: 0.75, face: "hurt" });
    default:
      return pose("stand", R, t, e);
  }
}

export function mixPose(a, b, k) {
  const m = (x, y) => [lerp(x[0], y[0], k), lerp(x[1], y[1], k)];
  return { ...b, hy: lerp(a.hy, b.hy, k), hx: lerp(a.hx, b.hx, k), lean: lerp(a.lean, b.lean, k), rot: lerp(a.rot, b.rot, k), ff: m(a.ff, b.ff), bf: m(a.bf, b.bf), fh: m(a.fh, b.fh), bh: m(a.bh, b.bh) };
}

// ----- drawing ------------------------------------------------------------------
function hairBehind(ctx, x, y, r, look) {
  ctx.fillStyle = look.hairC;
  switch (look.hair) {
    case "afro": ctx.beginPath(); ctx.arc(x - r * 0.25, y - r * 0.25, r * 1.5, 0, Math.PI * 2); ctx.fill(); break;
    case "puff": ctx.beginPath(); ctx.arc(x - r * 0.25, y - r * 1.05, r * 0.6, 0, Math.PI * 2); ctx.fill(); break;
    case "flow": ctx.beginPath(); ctx.ellipse(x - r * 0.7, y + r * 0.5, r * 0.45, r * 0.85, 0.2, 0, Math.PI * 2); ctx.fill(); break;
    case "mullet": ctx.beginPath(); ctx.ellipse(x - r * 0.75, y + r * 0.75, r * 0.4, r * 0.95, 0.15, 0, Math.PI * 2); ctx.fill(); break;
    case "bob": ctx.beginPath(); ctx.ellipse(x - r * 0.35, y + r * 0.2, r * 1.15, r * 1.05, 0, 0, Math.PI * 2); ctx.fill(); break;
    case "pony":
      ctx.beginPath(); ctx.ellipse(x - r * 1.25, y + r * 0.2, r * 0.32, r * 0.85, 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ff3b6b"; ctx.beginPath(); ctx.arc(x - r * 1.0, y - r * 0.45, r * 0.18, 0, Math.PI * 2); ctx.fill(); break;
    default: break;
  }
}

function hairTop(ctx, x, y, r, look, now = 0) {
  const c = look.hairCycle ? look.hairCycle[Math.floor(now / 2000) % look.hairCycle.length] : look.hairC;
  ctx.fillStyle = c;
  const cap = (front = 0.15) => {
    ctx.beginPath(); ctx.arc(x, y, r * 1.05, Math.PI * 0.75, Math.PI * (1.75 + front));
    ctx.quadraticCurveTo(x + r * 0.1, y - r * 0.55, x - r * 0.55, y + r * 0.05); ctx.closePath(); ctx.fill();
  };
  switch (look.hair) {
    case "bald": ctx.fillStyle = "rgba(255,255,255,0.22)"; ctx.beginPath(); ctx.ellipse(x - r * 0.1, y - r * 0.62, r * 0.32, r * 0.13, -0.3, 0, Math.PI * 2); ctx.fill(); break;
    case "afro": break;
    case "spiky":
      ctx.beginPath(); ctx.moveTo(x - r * 0.95, y + r * 0.1);
      for (let i = 0; i <= 6; i++) { const a = Math.PI * (0.85 + (i / 6) * 1.05); const rr = r * (i % 2 ? 1.0 : 1.6); ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      ctx.lineTo(x + r * 0.6, y - r * 0.5); ctx.quadraticCurveTo(x, y - r * 0.5, x - r * 0.6, y + r * 0.1); ctx.closePath(); ctx.fill(); break;
    case "mohawk":
      ctx.beginPath(); ctx.arc(x - r * 0.05, y, r * 1.45, Math.PI * 1.15, Math.PI * 1.8); ctx.arc(x - r * 0.05, y, r * 0.95, Math.PI * 1.8, Math.PI * 1.15, true); ctx.closePath(); ctx.fill(); break;
    case "topknot":
      cap(0.05); ctx.beginPath(); ctx.ellipse(x - r * 0.3, y - r * 1.15, r * 0.36, r * 0.2, -0.3, 0, Math.PI * 2); ctx.fill(); break;
    case "cap":
      ctx.fillStyle = look.cap || "#111";
      ctx.beginPath(); ctx.arc(x, y - r * 0.05, r * 1.06, Math.PI, Math.PI * 2); ctx.closePath(); ctx.fill();
      ctx.fillRect(x + r * 0.5, y - r * 0.2, r * 0.9, r * 0.18); break;
    case "puff": cap(0.1); break;
    case "bob": cap(0.2); break;
    default: cap(); break;
  }
}

function headSide(ctx, R, x, y, faceKind, now) {
  const look = R.look, r = R.r, skin = look.skin, out = shade(skin, -0.45);
  hairBehind(ctx, x, y, r, look);
  // neck stub is drawn with the torso; ear, skull, nose
  ctx.fillStyle = skin; ctx.strokeStyle = out; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + r * 0.9, y - r * 0.15); ctx.lineTo(x + r * 1.22, y + r * 0.2); ctx.lineTo(x + r * 0.9, y + r * 0.3); ctx.fill(); ctx.stroke();
  ctx.fillStyle = shade(skin, -0.12); ctx.beginPath(); ctx.ellipse(x - r * 0.15, y + r * 0.08, r * 0.17, r * 0.24, 0, 0, Math.PI * 2); ctx.fill();
  if (look.beard) { ctx.fillStyle = look.hairC; ctx.beginPath(); ctx.arc(x + r * 0.1, y + r * 0.15, r * 0.95, Math.PI * 0.05, Math.PI * 0.75); ctx.lineTo(x - r * 0.3, y + r * 0.2); ctx.closePath(); ctx.fill(); }
  if (look.stubble) { ctx.fillStyle = "rgba(60,40,30,0.3)"; ctx.beginPath(); ctx.arc(x + r * 0.1, y + r * 0.15, r * 0.9, Math.PI * 0.05, Math.PI * 0.7); ctx.lineTo(x - r * 0.2, y + r * 0.2); ctx.closePath(); ctx.fill(); }
  if (look.goatee) { ctx.fillStyle = look.goateeC || look.hairC; ctx.beginPath(); ctx.ellipse(x + r * 0.62, y + r * 0.78, r * 0.18, r * 0.22, 0.3, 0, Math.PI * 2); ctx.fill(); }
  // eye, brow, mouth
  const ex = x + r * 0.5, ey = y - r * 0.12;
  ctx.fillStyle = "#111";
  if (faceKind === "ko") { ctx.font = `900 ${Math.round(r * 0.7)}px system-ui`; ctx.textAlign = "center"; ctx.fillText("×", ex, ey + r * 0.22); }
  else if (faceKind === "hurt") { ctx.strokeStyle = "#111"; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(ex - r * 0.14, ey - r * 0.1); ctx.lineTo(ex + r * 0.12, ey); ctx.lineTo(ex - r * 0.14, ey + r * 0.1); ctx.stroke(); }
  else { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.ellipse(ex, ey, r * 0.16, r * 0.14, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "#111"; ctx.beginPath(); ctx.arc(ex + r * 0.06, ey, r * 0.08, 0, Math.PI * 2); ctx.fill(); }
  if (look.shades) { ctx.fillStyle = "#111"; ctx.fillRect(ex - r * 0.25, ey - r * 0.14, r * 0.62, r * 0.26); ctx.fillRect(x - r * 0.2, ey - r * 0.06, r * 0.5, r * 0.06); }
  ctx.strokeStyle = shade(look.hairC === "#f6e7a3" ? "#8a6a3a" : look.hairC, -0.1); ctx.lineWidth = 2.2;
  ctx.beginPath();
  if (faceKind === "grit" || faceKind === "shout") { ctx.moveTo(ex - r * 0.2, ey - r * 0.3); ctx.lineTo(ex + r * 0.22, ey - r * 0.18); }
  else { ctx.moveTo(ex - r * 0.2, ey - r * 0.28); ctx.quadraticCurveTo(ex, ey - r * 0.36, ex + r * 0.22, ey - r * 0.26); }
  ctx.stroke();
  const mx = x + r * 0.62, my = y + r * 0.5;
  if (look.mustache) { ctx.fillStyle = look.mustacheC || "#151515"; ctx.beginPath(); ctx.ellipse(mx + r * 0.12, my - r * 0.14, r * 0.24, r * 0.08, 0.1, 0, Math.PI * 2); ctx.fill(); }
  ctx.strokeStyle = "#3a1a14"; ctx.fillStyle = "#3a1a14"; ctx.lineWidth = 2;
  if (faceKind === "shout") { ctx.beginPath(); ctx.ellipse(mx + r * 0.1, my, r * 0.14, r * 0.17, 0, 0, Math.PI * 2); ctx.fill(); }
  else if (faceKind === "grin" || (look.tongue && faceKind !== "hurt")) { ctx.beginPath(); ctx.arc(mx, my - r * 0.12, r * 0.28, Math.PI * 0.2, Math.PI * 0.7); ctx.stroke(); if (look.tongue) { ctx.fillStyle = "#e0566b"; ctx.beginPath(); ctx.ellipse(mx + r * 0.25, my + r * 0.1, r * 0.12, r * 0.08, 0.4, 0, Math.PI * 2); ctx.fill(); } }
  else { ctx.beginPath(); ctx.moveTo(mx - r * 0.12, my); ctx.lineTo(mx + r * 0.25, my - r * 0.03); ctx.stroke(); }
  if (look.earring) { ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x - r * 0.15, y + r * 0.42, r * 0.09, 0, Math.PI * 2); ctx.stroke(); }
  if (look.eyeblack) { ctx.fillStyle = "#111"; ctx.fillRect(ex - r * 0.18, ey + r * 0.2, r * 0.34, r * 0.08); }
  hairTop(ctx, x, y, r, look, now);
}

// Draw a fighter standing on (x, gy) facing dir (+1 right, -1 left).
export function drawSide(ctx, R, x, gy, dir, P, now = 0, { alpha = 1, glow = null, flash = false } = {}) {
  const look = R.look, u = R.h;
  const skin = flash ? "#ffffff" : look.skin, out = shade(look.skin, -0.45), skinBack = shade(look.skin, -0.18);
  const trunks = look.trunks, top = look.top || null;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, gy);
  ctx.scale(dir, 1);
  if (P.rot) { ctx.rotate(P.rot); ctx.translate(0, -R.depth * 0.9 * Math.min(1, Math.abs(P.rot))); }
  if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 16; }

  const hipX = P.hx, hipY = -R.hipH + P.hy;
  const sx = hipX + Math.sin(P.lean) * R.torso, sy = hipY - Math.cos(P.lean) * R.torso;
  const hd = R.neck + R.r * 0.85;
  const hx = sx + Math.sin(P.lean * 0.6) * hd + R.r * 0.05, hy = sy - Math.cos(P.lean * 0.6) * hd;
  const shoe = "#1c1c22";
  const leg = (foot, front) => {
    const j = ik(hipX, hipY, hipX + foot[0], foot[1], R.ul, R.ll, 1);
    const sk = front ? skin : skinBack;
    limb(ctx, hipX, hipY, j, R.limb * 1.1, sk, out);
    // trunks over the thigh
    const tx = lerp(hipX, j.jx, 0.5), ty = lerp(hipY, j.jy, 0.5);
    ctx.strokeStyle = front ? trunks : shade(trunks, -0.2); ctx.lineWidth = R.limb * 1.1 + (look.mawashi ? 2 : 5);
    ctx.lineCap = "butt"; ctx.beginPath(); ctx.moveTo(hipX, hipY); ctx.lineTo(tx, ty); ctx.stroke(); ctx.lineCap = "round";
    ctx.fillStyle = shoe; ctx.beginPath(); ctx.ellipse(j.tx + u * 0.03, j.ty - u * 0.012, u * 0.05, u * 0.022, 0, 0, Math.PI * 2); ctx.fill();
    if (!look.nosocks) { ctx.strokeStyle = "#f2f2f2"; ctx.lineWidth = R.limb * 0.9; ctx.lineCap = "butt"; const k = 0.82; ctx.beginPath(); ctx.moveTo(lerp(j.jx, j.tx, k), lerp(j.jy, j.ty, k)); ctx.lineTo(lerp(j.jx, j.tx, 0.92), lerp(j.jy, j.ty, 0.92)); ctx.stroke(); ctx.lineCap = "round"; }
  };
  const arm = (hand, front) => {
    const ax = sx - (front ? 0 : R.depth * 0.3), ay = sy + u * 0.02;
    const j = ik(ax, ay, sx + hand[0], sy + hand[1], R.ua, R.fa, -1);
    limb(ctx, ax, ay, j, R.limb * 0.95, front ? skin : skinBack, out);
    if ((look.shirt || look.robe) && top) { ctx.strokeStyle = front ? top : shade(top, -0.2); ctx.lineWidth = R.limb * 0.95 + 3; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(lerp(ax, j.jx, 0.75), lerp(ay, j.jy, 0.75)); ctx.stroke(); }
    const g = flash ? "#ffffff" : look.glove;
    ctx.fillStyle = front ? g : shade(g, -0.2); ctx.strokeStyle = shade(g, -0.45); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(j.tx, j.ty, u * 0.042, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    return j;
  };

  // back limbs
  if (!P.backArmFront) arm(P.bh, false);
  leg(P.bf, false);
  // torso
  const d = R.depth, belly = R.bmi > 30 ? d * clamp((R.bmi - 30) * 0.06, 0, 1.1) : 0;
  const nx = Math.cos(P.lean), ny = Math.sin(P.lean); // unit normal pointing forward
  ctx.fillStyle = top && (look.shirt || look.robe || look.top) ? top : skin;
  ctx.strokeStyle = shade(top || look.skin, -0.45); ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(sx - nx * d * 0.85, sy - ny * d * 0.85);
  ctx.quadraticCurveTo(sx + nx * d * 1.1, sy + ny * d * 1.1 - u * 0.02, sx + nx * d * 0.95, sy + ny * d * 0.95 + u * 0.05);
  ctx.quadraticCurveTo(lerp(sx, hipX, 0.6) + nx * (d + belly * 1.6), lerp(sy, hipY, 0.6) + ny * (d + belly), hipX + nx * d * 0.95, hipY + ny * d * 0.95);
  ctx.lineTo(hipX - nx * d * 0.9, hipY - ny * d * 0.9);
  ctx.quadraticCurveTo(lerp(sx, hipX, 0.5) - nx * d * 1.15, lerp(sy, hipY, 0.5) - ny * d, sx - nx * d * 0.85, sy - ny * d * 0.85);
  ctx.fill(); ctx.stroke();
  if (look.bolt) { ctx.strokeStyle = "#009b3a"; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(sx + nx * d * 0.4, sy + u * 0.03); ctx.lineTo(sx + nx * d * 0.1, sy + u * 0.09); ctx.lineTo(sx + nx * d * 0.5, sy + u * 0.09); ctx.lineTo(sx + nx * d * 0.2, sy + u * 0.15); ctx.stroke(); }
  if (look.tiger && top) { ctx.strokeStyle = "#1a1a1a"; ctx.lineWidth = 2.5; for (let i = 0; i < 3; i++) { const k = 0.2 + i * 0.25; ctx.beginPath(); ctx.moveTo(lerp(sx, hipX, k) + nx * d * 0.9, lerp(sy, hipY, k)); ctx.lineTo(lerp(sx, hipX, k + 0.05) + nx * d * 0.1, lerp(sy, hipY, k + 0.06)); ctx.stroke(); } }
  if (look.flames) { ctx.fillStyle = "#ff7a00"; ctx.beginPath(); ctx.moveTo(hipX - d, hipY - u * 0.01); for (let i = 0; i <= 4; i++) ctx.lineTo(hipX - d + (i / 4) * d * 2, hipY - u * (i % 2 ? 0.03 : 0.07)); ctx.lineTo(hipX + d, hipY); ctx.closePath(); ctx.fill(); }
  if (look.chains) { ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(sx - nx * d * 0.5, sy); ctx.quadraticCurveTo(sx + nx * d * 0.9, sy + u * 0.12, sx + nx * d * 0.9, sy + u * 0.02); ctx.stroke(); }
  // trunks band, or the robe hanging past the hips
  ctx.fillStyle = look.robe ? top : trunks;
  ctx.beginPath(); ctx.ellipse(hipX, hipY - u * 0.01, d * 1.02, u * (look.robe ? 0.07 : 0.05), P.lean, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = look.trim; ctx.fillRect(hipX - d, hipY - u * 0.055, d * 2, u * 0.018);
  if (look.robe) { ctx.fillStyle = top; ctx.beginPath(); ctx.moveTo(hipX - d, hipY); ctx.lineTo(hipX + d * 1.1, hipY); ctx.lineTo(hipX + d * 1.4, hipY + u * 0.2); ctx.lineTo(hipX - d * 1.3, hipY + u * 0.2); ctx.closePath(); ctx.fill(); }
  // neck and head
  ctx.strokeStyle = skin; ctx.lineWidth = R.r * 0.7; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(hx - R.r * 0.15, hy + R.r * 0.5); ctx.stroke();
  // front limbs
  leg(P.ff, true);
  headSide(ctx, R, hx, hy, P.face, now);
  if (P.backArmFront) arm(P.bh, true);
  const fj = arm(P.fh, true);
  ctx.restore();
  return { hx: x + dir * hx, hy: gy + hy, fist: { x: x + dir * fj.tx, y: gy + fj.ty } };
}

export function shadow(ctx, x, gy, R, airborne = 0) {
  ctx.fillStyle = `rgba(0,0,0,${0.35 * (1 - Math.min(0.7, airborne))})`;
  ctx.beginPath(); ctx.ellipse(x, gy, R.half * 1.6 * (1 - airborne * 0.3), R.h * 0.03, 0, 0, Math.PI * 2); ctx.fill();
}
