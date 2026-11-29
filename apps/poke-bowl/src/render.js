// Drawing. Everything goes through a camera: `overhead` looks straight down with
// home attacking up the screen; `broadcast` sits low behind whoever has the ball
// and looks downfield, so near players are big and far ones small. Both expose
// the same pt/poly/line, so the field, the players and the ball are drawn once.
//
// What is drawn is a "view": a live Play, or a frame of a recorded one (replays,
// highlights, and the other phone in a two-player game).

import { W, MID, clamp } from "./engine.js";

export const C = {
  home: "#e5484d", away: "#3e8bff", accent: "#ffcb05", good: "#3ddc97", bad: "#ff6b5b",
};
export const TYPE_C = {
  normal: "#A8A77A", fire: "#EE8130", water: "#6390F0", electric: "#F7D02C", grass: "#7AC74C", ice: "#96D9D6",
  fighting: "#C22E28", poison: "#A33EA1", ground: "#E2BF65", flying: "#A98FF3", psychic: "#F95587", bug: "#A6B91A",
  rock: "#B6A136", ghost: "#735797", dragon: "#6F35FC", dark: "#705746", steel: "#B7B7CE", fairy: "#D685AD",
};

// ---------------------------------------------------------------------------
// artwork: borrowed from pokemon-guess-who on the same site; tokens if missing
// ---------------------------------------------------------------------------
export const ART = (id) => `../pokemon-guess-who/assets/art/${id}.webp`;
const imgCache = new Map();
function sprite(id) {
  let im = imgCache.get(id);
  if (!im) { im = new Image(); im.src = ART(id); imgCache.set(id, im); }
  return im.complete && im.naturalWidth > 0 ? im : null;
}

// Canon height decides how big a Pokémon is drawn, and nothing else. Heights run
// 0.2 m (Diglett) to 8.8 m (Onix), a 44× spread; drawn literally Diglett would be a
// pixel. h^0.45 keeps the order and squeezes the spread to about 5×.
const SIZE_CACHE = new Map();
export function drawSize(p) {
  let v = SIZE_CACHE.get(p.id);
  if (v === undefined) { v = Math.max(2, 2.8 * Math.pow(p.h || 1, 0.45)); SIZE_CACHE.set(p.id, v); }
  return v; // yards
}

export function ballPos(v) {
  const b = v.ball, bt = v.bt != null ? v.bt : b.t, k = clamp(bt / b.T, 0, 1);
  // a fumble skips along the ground in shrinking hops; a pass or kick is one arc
  const h = b.bounce ? b.h * Math.abs(Math.sin(k * Math.PI * 3)) * (1 - k) : 4 * b.h * k * (1 - k);
  return { x: b.x0 + (b.x1 - b.x0) * k, y: b.y0 + (b.y1 - b.y0) * k, h };
}

/** A recorded frame of a play, shaped like the play itself. `i` may be fractional: positions blend. */
export function frameView(P, i) {
  const N = P.frames.length;
  i = clamp(i, 0, N - 1);
  const i0 = Math.floor(i), i1 = Math.min(N - 1, i0 + 1), u = i - i0;
  const f = P.frames[i0], g = P.frames[i1];
  const mix = (j) => f.xs[j] + (g.xs[j] - f.xs[j]) * u;
  const agents = P.agents.map((a, j) => ({ p: a.p, tm: a.tm, role: a.role, x: mix(j * 4), y: mix(j * 4 + 1), vy: f.xs[j * 4 + 2], vx: 0, stun: f.xs[j * 4 + 3] }));
  const at = (a) => (a ? agents[P.agents.indexOf(a)] : null);
  const bt = g.b === f.b ? f.bt + (g.bt - f.bt) * u : f.bt;
  return {
    agents, carrier: f.c >= 0 ? agents[f.c] : null, ball: f.b, bt, phase: f.ph, t: f.t + (g.t - f.t) * u,
    kick: P.kick, ret: P.ret, los: P.los, dir: P.dir, o: P.o, center: at(P.center), qb: at(P.qb), done: false, replay: true, id: P,
  };
}

/** Seconds of play a recording covers, and frames per second, for playback timing. */
export const recLength = (P) => (P.frames.length ? P.frames[P.frames.length - 1].t : 0);
export function frameAt(P, t) {
  // frames are time-stamped; find the pair around t
  const F = P.frames;
  if (!F.length) return 0;
  let lo = 0, hi = F.length - 1;
  if (t <= F[0].t) return 0;
  if (t >= F[hi].t) return hi;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (F[m].t <= t) lo = m; else hi = m; }
  return lo + (t - F[lo].t) / Math.max(1e-6, F[hi].t - F[lo].t);
}

// ---------------------------------------------------------------------------
// cameras
// ---------------------------------------------------------------------------
function overheadCam(cw, ch, s) {
  const VW = 36, k = cw / VW;
  const camY = clamp(s.cy, VW / 2 - 3, W + 3 - VW / 2), camX = s.cx + s.ahead * 6;
  const X = (y) => cw / 2 + (y - camY) * k, Y = (x) => ch / 2 - (x - camX) * k;
  return {
    k0: k,
    pt: (x, y, z = 0) => ({ sx: X(y), sy: Y(x) - z * k * 0.6, k }),
    poly: (pts) => pts.map(([x, y]) => [X(y), Y(x)]),
    line: (x1, y1, x2, y2) => [[X(y1), Y(x1)], [X(y2), Y(x2)]],
    depth: (x) => -Y(x),
    lateral: (vx, vy) => vy,
    sky: 0,
  };
}

function broadcastCam(cw, ch, s) {
  const th = s.th, fx = Math.cos(th), fy = Math.sin(th), rx = -fy, ry = fx;
  // high and behind, like a TV end-zone camera: ~36 yards across at the ball,
  // the ball a little above mid-screen and the backfield below it
  const BACK = 15, H = 12, F = cw * 0.42, horizon = ch * 0.07, NEAR = 1;
  const camLat = MID + (s.cy - MID) * 0.6;
  const Cx = s.cx - fx * BACK, Cy = camLat - fy * BACK;
  const toCam = (x, y, z = 0) => { const dx = x - Cx, dy = y - Cy; return { d: dx * fx + dy * fy, l: dx * rx + dy * ry, z }; };
  const scr = (c) => [cw / 2 + (c.l * F) / c.d, horizon + ((H - c.z) * F) / c.d];
  const clipPoly = (cs) => {
    const out = [];
    for (let i = 0; i < cs.length; i++) {
      const a = cs[i], b = cs[(i + 1) % cs.length], ain = a.d >= NEAR, bin = b.d >= NEAR;
      if (ain) out.push(a);
      if (ain !== bin) { const t = (NEAR - a.d) / (b.d - a.d); out.push({ d: NEAR, l: a.l + (b.l - a.l) * t, z: a.z + (b.z - a.z) * t }); }
    }
    return out;
  };
  return {
    k0: F / BACK,
    pt: (x, y, z = 0) => { const c = toCam(x, y, z); if (c.d < NEAR) return null; const [sx, sy] = scr(c); return { sx, sy, k: F / c.d }; },
    poly: (pts) => clipPoly(pts.map(([x, y]) => toCam(x, y))).map(scr),
    line: (x1, y1, x2, y2) => {
      let a = toCam(x1, y1), b = toCam(x2, y2);
      if (a.d < NEAR && b.d < NEAR) return null;
      if (a.d < NEAR || b.d < NEAR) {
        const t = (NEAR - a.d) / (b.d - a.d), m = { d: NEAR, l: a.l + (b.l - a.l) * t, z: 0 };
        if (a.d < NEAR) a = m; else b = m;
      }
      return [scr(a), scr(b)];
    },
    depth: (x, y) => toCam(x, y).d,
    lateral: (vx, vy) => vx * rx + vy * ry,
    sky: horizon,
  };
}

// ---------------------------------------------------------------------------
// the scene
// ---------------------------------------------------------------------------
/**
 * info: { teams: [{name}], weather, toGo, lines (draw LOS/first-down), mode: "overhead"|"broadcast",
 *         preview (true for a frozen pre-snap formation), banner, label }
 */
export function drawScene(cv, V, info, s, dt) {
  if (!cv) return;
  const dpr = window.devicePixelRatio || 1;
  const cw = cv.clientWidth, ch = cv.clientHeight;
  if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) { cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); }
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";

  // ----- where the camera looks
  let fx = 50, fy = MID, heading = 1;
  if (V) {
    heading = V.dir;
    const flying = V.ball && (V.phase === "air" || V.phase === "loose" || V.phase === "kick");
    if (flying) { const b = ballPos(V); fx = b.x; fy = b.y; }
    else if (V.carrier && !info.preview) { fx = V.carrier.x; fy = V.carrier.y; }
    else { fx = V.los; fy = MID; }
    // after a turnover or on a return, follow whoever is running the other way
    if (V.carrier && V.phase === "run" && V.carrier.tm !== V.o) heading = -V.dir;
    if (V.ret && V.phase === "kick") heading = V.dir;
  }
  const mode = info.mode || "overhead";
  if (s.cx == null || s.camMode !== mode) { s.cx = fx; s.cy = fy; s.th = heading > 0 ? 0 : Math.PI; s.ahead = heading; s.camMode = mode; }
  s.cx += (fx - s.cx) * Math.min(1, dt * 4);
  s.cy += (fy - s.cy) * Math.min(1, dt * 3);
  s.ahead += (heading - s.ahead) * Math.min(1, dt * 3);
  let dTh = (heading > 0 ? 0 : Math.PI) - s.th;
  while (dTh > Math.PI) dTh -= 2 * Math.PI;
  while (dTh < -Math.PI) dTh += 2 * Math.PI;
  if (Math.abs(dTh) > 3.1) dTh = 3.1; // swing round one consistent way on a change of possession
  s.th += dTh * Math.min(1, dt * 2.2);
  const cam = mode === "broadcast" ? broadcastCam(cw, ch, s) : overheadCam(cw, ch, s);

  drawField(ctx, cam, cw, ch, info, V);
  if (V) {
    drawPlayers(ctx, cam, V, info);
    drawBall(ctx, cam, V, info, s, dt);
  }
  drawWeather(ctx, info.weather, cw, ch, s, dt);
  if (info.label) {
    ctx.save(); ctx.font = "800 12px system-ui"; ctx.textAlign = "left";
    const tw = ctx.measureText(info.label).width + 14;
    ctx.fillStyle = "#c0262dcc"; ctx.fillRect(8, ch - 30, tw, 22);
    ctx.fillStyle = "#fff"; ctx.fillText(info.label, 15, ch - 19); ctx.restore();
  }
  if (info.banner) {
    const { text, color, alpha } = info.banner;
    ctx.save(); ctx.globalAlpha = clamp(alpha, 0, 1);
    let fs = Math.round(Math.min(cw / 9, 44));
    ctx.font = `900 ${fs}px system-ui`;
    const tw = ctx.measureText(text).width;
    if (tw > cw * 0.92) { fs = Math.floor(fs * cw * 0.92 / tw); ctx.font = `900 ${fs}px system-ui`; }
    ctx.lineWidth = 6; ctx.strokeStyle = "#000"; ctx.strokeText(text, cw / 2, ch * 0.3);
    ctx.fillStyle = color; ctx.fillText(text, cw / 2, ch * 0.3);
    ctx.restore();
  }
}

function fillPoly(ctx, pts, color) {
  if (!pts || pts.length < 3) return;
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath(); ctx.fill();
}
function strokeLine(ctx, seg, color, w) {
  if (!seg) return;
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(seg[0][0], seg[0][1]); ctx.lineTo(seg[1][0], seg[1][1]); ctx.stroke();
}

function drawField(ctx, cam, cw, ch, info, V) {
  if (cam.sky) {
    // a stadium: dark sky, a band of crowd, then grass to the horizon
    const g = ctx.createLinearGradient(0, 0, 0, cam.sky);
    g.addColorStop(0, "#0b1020"); g.addColorStop(1, "#1d2a3f");
    ctx.fillStyle = g; ctx.fillRect(0, 0, cw, cam.sky);
    ctx.fillStyle = "#2a3446"; ctx.fillRect(0, cam.sky - 14, cw, 14);
    for (let x = 0; x < cw; x += 5) { ctx.fillStyle = ["#c9b28a", "#8c6d5a", "#e3d6c4", "#5b4a44"][(x * 7) % 4]; ctx.fillRect(x, cam.sky - 12 + ((x * 13) % 7), 3, 3); }
    ctx.fillStyle = "#24502c"; ctx.fillRect(0, cam.sky, cw, ch - cam.sky);
  } else {
    ctx.fillStyle = "#2f6b3a"; ctx.fillRect(0, 0, cw, ch);
  }
  // grass stripes
  for (let x = -10; x < 110; x += 5) {
    fillPoly(ctx, cam.poly([[x, 0], [x, W], [x + 5, W], [x + 5, 0]]), ((x + 10) / 5) % 2 ? "#2a6234" : "#2f6b3a");
  }
  // end zones (each team defends its own; home's is at x<0)
  const ez = (x0, x1, color, name) => {
    fillPoly(ctx, cam.poly([[x0, 0], [x0, W], [x1, W], [x1, 0]]), color + "cc");
    const p = cam.pt((x0 + x1) / 2, MID);
    if (!p) return;
    ctx.save(); ctx.fillStyle = "#fff"; ctx.globalAlpha = 0.85;
    const label = name.toUpperCase().slice(0, 18);
    let fs = Math.round(p.k * 4); ctx.font = `900 ${fs}px system-ui`;
    const tw = ctx.measureText(label).width, maxW = Math.min(cw * 0.86, p.k * W * 0.9);
    if (tw > maxW) { fs = Math.floor(fs * maxW / tw); ctx.font = `900 ${fs}px system-ui`; }
    ctx.fillText(label, p.sx, p.sy); ctx.restore();
  };
  ez(100, 110, C.away, info.teams[1].name);
  ez(-10, 0, C.home, info.teams[0].name);
  // lines
  for (let x = 0; x <= 100; x += 5) strokeLine(ctx, cam.line(x, 0, x, W), "#ffffffcc", x % 50 === 0 ? 2 : 1.5);
  strokeLine(ctx, cam.line(-10, 0, 110, 0), "#fff", 2); strokeLine(ctx, cam.line(-10, W, 110, W), "#fff", 2);
  strokeLine(ctx, cam.line(-10, 0, -10, W), "#fff", 2); strokeLine(ctx, cam.line(110, 0, 110, W), "#fff", 2);
  for (let x = 1; x < 100; x++) {
    if (x % 5 === 0) continue;
    for (const hy of [1, 20, W - 20, W - 1]) strokeLine(ctx, cam.line(x, hy - 0.5, x, hy + 0.5), "#ffffffaa", 1);
  }
  ctx.fillStyle = "#ffffffaa";
  for (let x = 10; x <= 90; x += 10) {
    const n = x <= 50 ? x : 100 - x;
    for (const yy of [6, W - 6]) {
      const p = cam.pt(x, yy);
      if (!p || p.k < 2) continue;
      ctx.font = `700 ${Math.round(p.k * 2.4)}px system-ui`; ctx.fillText(String(n), p.sx, p.sy);
    }
  }
  // line of scrimmage and line to gain
  if (V && !V.kick && info.lines) {
    strokeLine(ctx, cam.line(V.los, 0, V.los, W), "#4da3ff", 3);
    const gain = V.los + V.dir * info.toGo;
    if (info.toGo && gain > 0 && gain < 100) strokeLine(ctx, cam.line(gain, 0, gain, W), "#ffd60a", 3);
  }
}

function drawPlayers(ctx, cam, V, info) {
  const list = V.agents.map((a) => ({ a, p: cam.pt(a.x, a.y), d: cam.depth(a.x, a.y) })).filter((o) => o.p);
  list.sort((u, v) => v.d - u.d); // far first, so near ones cover them
  for (const { a, p } of list) {
    const k = p.k, px = p.sx, py = p.sy;
    const S = drawSize(a.p) * k;
    const col = a.tm === 0 ? C.home : C.away;
    const rr = Math.max(S * 0.3, k * 0.85);
    const has = a === V.carrier && !(V.kick && !V.ret) && V.phase !== "air" && V.phase !== "loose" && V.phase !== "kick";
    ctx.fillStyle = "#0005"; ctx.beginPath(); ctx.ellipse(px, py, rr * 1.1, rr * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = has ? 3 : 2;
    ctx.beginPath(); ctx.ellipse(px, py, rr, rr * 0.38, 0, 0, Math.PI * 2); ctx.stroke();
    const im = sprite(a.p.id);
    ctx.globalAlpha = a.stun > 0 ? 0.6 : 1;
    if (im) {
      const flip = cam.lateral(a.vx || 0, a.vy || 0) < -0.3; // face where it is going
      ctx.save(); ctx.translate(px, py); if (flip) ctx.scale(-1, 1);
      ctx.drawImage(im, -S / 2, -S * 0.95, S, S); ctx.restore();
    } else {
      const R = S * 0.42;
      ctx.fillStyle = TYPE_C[a.p.types[0]]; ctx.beginPath(); ctx.arc(px, py - R, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = "#111"; ctx.font = `800 ${Math.max(8, Math.round(R * 0.7))}px system-ui`; ctx.fillText(a.p.name.slice(0, 3), px, py - R);
    }
    ctx.globalAlpha = 1;
    a._sx = px; a._top = py - S * 0.95; a._S = S; a._sy = py;
    if (has || (a.role === "QB" && info.preview)) {
      ctx.font = `700 ${Math.max(10, Math.round(Math.min(k, 16) * 1.5))}px system-ui`; ctx.fillStyle = "#000a";
      const label = a.p.name, tw = ctx.measureText(label).width + 8, lh = Math.max(14, Math.min(k, 16) * 1.9);
      ctx.fillRect(px - tw / 2, py + rr * 0.5, tw, lh); ctx.fillStyle = "#fff"; ctx.fillText(label, px, py + rr * 0.5 + lh / 2);
    }
  }
}

// The ball is always on screen: on the ground before the snap, flying to the QB on
// the snap, tucked under the carrier's arm, in the air on a pass or kick, bouncing
// on a fumble. Between those it glides rather than jumps, so a handoff is visible.
function drawBall(ctx, cam, V, info, s, dt) {
  let tx, ty, lift = 0, exact = false, shadow = null, k = cam.k0;
  const fly = V.ball && (V.phase === "air" || V.phase === "loose" || V.phase === "kick");
  if (fly) {
    const b = ballPos(V), p = cam.pt(b.x, b.y, b.h), g = cam.pt(b.x, b.y, 0);
    if (!p) return;
    tx = p.sx; ty = p.sy; k = p.k; exact = true; shadow = g;
  } else if (!V.kick && V.center && (info.preview || V.t === 0)) {
    const p = cam.pt(V.los, MID); if (!p) return;
    tx = p.sx; ty = p.sy; k = p.k; exact = true;
  } else if (!V.kick && V.center && V.t < 0.3 && V.carrier === V.qb) {
    const f = V.t / 0.3, c = V.center, q = V.qb;
    const p = cam.pt(c.x + (q.x - c.x) * f, c.y + (q.y - c.y) * f, Math.sin(f * Math.PI) * 1.2); if (!p) return;
    tx = p.sx; ty = p.sy; k = p.k; exact = true;
  } else if (V.carrier && V.carrier._sx != null) {
    const c = V.carrier, S = c._S;
    const side = cam.lateral(c.vx || 0, c.vy || 0) < -0.3 ? -1 : 1;
    tx = c._sx + side * S * 0.22; ty = c._sy - S * 0.38; k = S / drawSize(c.p);
  } else return;
  const key = V.id || V;
  if (s.ballFor !== key || exact || s.bx == null) { s.bx = tx; s.by = ty; s.ballFor = key; }
  else { const f = Math.min(1, dt * 18); s.bx += (tx - s.bx) * f; s.by += (ty - s.by) * f; }
  const L = Math.max(9, k * 1.3), Wd = Math.max(6, k * 0.8);
  if (shadow && Math.abs(shadow.sy - ty) > 2) { ctx.fillStyle = "#0005"; ctx.beginPath(); ctx.ellipse(shadow.sx, shadow.sy, L * 0.45, Wd * 0.3, 0, 0, 7); ctx.fill(); }
  ctx.save(); ctx.translate(s.bx, s.by); ctx.rotate(-0.5);
  ctx.fillStyle = "#8b4513"; ctx.strokeStyle = "#3b1d08"; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.ellipse(0, 0, L / 2, Wd / 2, 0, 0, 7); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-L * 0.18, 0); ctx.lineTo(L * 0.18, 0); ctx.stroke();
  for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * L * 0.09, -Wd * 0.2); ctx.lineTo(i * L * 0.09, Wd * 0.2); ctx.stroke(); }
  ctx.restore();
  // and a marker over whoever has it, visible from anywhere on the field
  const c = V.carrier;
  if (c && !fly && !info.preview && !(V.kick && !V.ret) && c._top != null) {
    const mx = c._sx, my = c._top - 6;
    ctx.fillStyle = C.accent; ctx.strokeStyle = "#000"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(mx - 6, my - 9); ctx.lineTo(mx + 6, my - 9); ctx.lineTo(mx, my); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
}

function drawWeather(ctx, w, cw, ch, s, dt) {
  if (!w || w === "clear") return;
  if (w === "sun") { ctx.fillStyle = "rgba(255,200,80,0.12)"; ctx.fillRect(0, 0, cw, ch); return; }
  if (!s.particles || s.particlesFor !== w) {
    s.particlesFor = w;
    s.particles = [...Array(w === "rain" ? 90 : w === "snow" ? 70 : 60)].map(() => ({ x: Math.random() * cw, y: Math.random() * ch, v: 0.6 + Math.random() * 0.8 }));
  }
  if (w === "sand") { ctx.fillStyle = "rgba(214,180,110,0.28)"; ctx.fillRect(0, 0, cw, ch); }
  if (w === "rain") { ctx.fillStyle = "rgba(40,60,90,0.18)"; ctx.fillRect(0, 0, cw, ch); }
  for (const p of s.particles) {
    if (w === "rain") { p.y += dt * 600 * p.v; p.x -= dt * 80; ctx.strokeStyle = "rgba(190,210,255,0.5)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - 3, p.y + 12); ctx.stroke(); }
    if (w === "snow") { p.y += dt * 40 * p.v; p.x += Math.sin(p.y / 30) * 0.3; ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.beginPath(); ctx.arc(p.x, p.y, 1.6 * p.v, 0, 7); ctx.fill(); }
    if (w === "sand") { p.x += dt * 260 * p.v; p.y += dt * 20; ctx.strokeStyle = "rgba(240,215,160,0.55)"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - 16 * p.v, p.y); ctx.stroke(); }
    if (p.y > ch) { p.y = -10; p.x = Math.random() * cw; }
    if (p.x > cw + 20) { p.x = -20; p.y = Math.random() * ch; }
    if (p.x < -20) { p.x = cw + 10; }
  }
}
