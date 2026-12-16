// engine.js — the board you thread. Plain canvas and pointer events, outside
// React, because it redraws every frame and React has nothing to add there.
//
// Four stacked canvases, each redrawn only when it changes:
//   bg      board face, numbering, the optional ghost of the picture
//   threads every string placed so far (drawn once each, as it lands)
//   pins    the nails, over the strings, as on a real board
//   overlay the live layer: target pulse, the thread under your finger,
//           the string being laid, the glow on the last few strings
//
// Three ways to place a string, all the same act:
//   pull  — touch anywhere and drag; thread runs from the current pin to your
//           finger and catches when you reach the glowing target. Keep going
//           without lifting and you wrap pin after pin.
//   tap   — a quick tap lays the next string for you.
//   flow  — strings lay themselves at a set pace; touch to pause.

import { geom, pinLabel, drawStatic, drawPins, drawThreads, threadStyle, threadColor, BOARDS } from "./board.js";
import * as Snd from "./sound.js";

export function createEngine({ layers, meta, seq, ghost, prefs: initialPrefs, onStep, onDone, onFlow }) {
  const [bg, th, pn, ov] = layers;
  const bctx = bg.getContext("2d"), tctx = th.getContext("2d"), pctx = pn.getContext("2d"), octx = ov.getContext("2d");
  const N = meta.pins, total = seq.length - 1;
  const B = BOARDS[meta.board] || BOARDS.light;
  const color = threadColor(meta);
  let prefs = initialPrefs;
  let step = Math.min(meta.step || 0, total);
  let timeMs = meta.timeMs || 0, lastAct = 0;
  let S = 0, dpr = 1, g = null, style = null;
  let flow = false, acc = 0, lastT = 0, raf = 0, alive = true;
  let anim = null, drag = null, retract = null;
  const glows = [];
  let wakeLock = null;

  function resize(size) {
    if (!size) return;
    S = size;
    dpr = Math.min(3, window.devicePixelRatio || 1);
    for (const c of layers) {
      c.width = Math.round(S * dpr);
      c.height = Math.round(S * dpr);
      c.style.width = S + "px";
      c.style.height = S + "px";
    }
    g = geom(S, N, prefs.labels);
    style = threadStyle(g);
    redrawStatic();
    redrawThreads();
  }

  function redrawStatic() {
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawStatic(bctx, g, meta.board, { ghost: prefs.ghost ? ghost : null });
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPins(pctx, g, meta.board);
  }

  function redrawThreads() {
    tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tctx.clearRect(0, 0, S, S);
    drawThreads(tctx, g, seq, 0, step, color, style);
  }

  function chord(k) {
    const a = seq[k], b = seq[k + 1];
    return Math.hypot(g.px[b] - g.px[a], g.py[b] - g.py[a]) / (2 * g.r);
  }

  function speak(text) {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 0.9; u.pitch = 0.9; u.volume = 0.8;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch (e) { /* no speech */ }
  }

  // Lay string #step for real.
  function commit() {
    if (step >= total) return;
    drawThreads(tctx, g, seq, step, step + 1, color, style);
    const k = step;
    step++;
    const now = performance.now();
    if (lastAct && now - lastAct < 30000) timeMs += now - lastAct;
    lastAct = now;
    glows.push({ k, t0: now });
    if (glows.length > 8) glows.shift();
    const fast = flow && prefs.speed > 10;
    if (prefs.sound) Snd.pluck(chord(k), fast ? 0.5 : 1);
    if (prefs.haptics && !fast && navigator.vibrate) navigator.vibrate(8);
    if (prefs.voice && (!flow || prefs.speed <= 1) && step < total) speak(pinLabel(seq[step + 1], N).replace(" ", ", "));
    onStep(step, timeMs);
    if (step >= total) {
      setFlow(false);
      onDone();
    }
  }

  function finishAnim() {
    const k = anim.k;
    anim = null;
    if (k === step) commit();
  }

  function place(dur) {
    if (step >= total) return;
    if (anim) finishAnim();
    if (step >= total) return;
    if (dur > 0) anim = { k: step, t0: performance.now(), dur };
    else commit();
  }

  function undo() {
    anim = null;
    if (step <= 0) return;
    step--;
    glows.length = 0;
    redrawThreads();
    if (prefs.sound) Snd.tick();
    onStep(step, timeMs);
  }

  async function setFlow(on) {
    if (on && step >= total) on = false;
    if (flow === on) return;
    flow = on;
    acc = 0;
    onFlow(on);
    try {
      if (on && navigator.wakeLock) wakeLock = await navigator.wakeLock.request("screen");
      else if (!on && wakeLock) { wakeLock.release(); wakeLock = null; }
    } catch (e) { /* not granted; the screen may sleep */ }
  }

  function snapR() {
    return prefs.easy ? Math.max(48, g.spacing * 7) : Math.max(24, g.spacing * 3);
  }

  // Distance from point P to segment AB, so a fast swipe that skips over the
  // target between two pointer events still catches it.
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const L = dx * dx + dy * dy;
    let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function pt(e) {
    const r = ov.getBoundingClientRect();
    return [((e.clientX - r.left) * S) / r.width, ((e.clientY - r.top) * S) / r.height];
  }

  function down(e) {
    if (drag) return;
    e.preventDefault();
    Snd.unlock();
    try { ov.setPointerCapture(e.pointerId); } catch (err) { /* synthetic */ }
    if (flow) setFlow(false);
    if (anim) finishAnim();
    retract = null;
    const [x, y] = pt(e);
    const now = performance.now();
    drag = { id: e.pointerId, x, y, x0: x, y0: y, lx: x, ly: y, lt: now, t0: now, moved: 0, placed: 0 };
    if (prefs.sound) Snd.raspStart();
  }

  function move(e) {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const ev of evs.length ? evs : [e]) {
      const [x, y] = pt(ev);
      const now = performance.now();
      const d = Math.hypot(x - drag.lx, y - drag.ly);
      drag.moved += d;
      Snd.raspLevel(Math.min(1, d / Math.max(4, now - drag.lt) / 1.2));
      if (step < total && drag.moved > 6) {
        const b = seq[step + 1];
        if (segDist(g.px[b], g.py[b], drag.lx, drag.ly, x, y) < snapR()) {
          commit();
          drag.placed++;
        }
      }
      drag.lx = x; drag.ly = y; drag.lt = now;
      drag.x = x; drag.y = y;
    }
  }

  function up(e) {
    if (!drag || e.pointerId !== drag.id) return;
    Snd.raspStop();
    const now = performance.now();
    if (!drag.placed) {
      if (drag.moved < 12 && now - drag.t0 < 400) place(140);
      else if (step < total) retract = { x: drag.x, y: drag.y, t0: now };
    }
    drag = null;
  }

  ov.addEventListener("pointerdown", down);
  ov.addEventListener("pointermove", move);
  ov.addEventListener("pointerup", up);
  ov.addEventListener("pointercancel", up);

  const ease = (p) => 1 - Math.pow(1 - p, 3);

  function line(x0, y0, x1, y1, w, col, a) {
    octx.globalAlpha = a;
    octx.strokeStyle = col;
    octx.lineWidth = w;
    octx.beginPath();
    octx.moveTo(x0, y0);
    octx.lineTo(x1, y1);
    octx.stroke();
  }

  function drawOverlay(t) {
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, S, S);
    octx.lineCap = "round";
    const pr = Math.max(3, g.spacing * 0.6);

    for (let i = glows.length - 1; i >= 0; i--) {
      const age = t - glows[i].t0;
      if (age > 900 || glows[i].k >= step) { glows.splice(i, 1); continue; }
      const a = seq[glows[i].k], b = seq[glows[i].k + 1];
      line(g.px[a], g.py[a], g.px[b], g.py[b], 1.6, B.accent, 0.55 * (1 - age / 900));
    }

    if (step < total) {
      const a = seq[step], b = seq[step + 1];
      const ax = g.px[a], ay = g.py[a], bx = g.px[b], by = g.py[b];
      if (prefs.guide && !flow && !anim) {
        octx.setLineDash([3, 5]);
        line(ax, ay, bx, by, 1, B.accent, 0.4);
        octx.setLineDash([]);
      }
      const pulse = 0.5 + 0.5 * Math.sin(t / 230);
      octx.globalAlpha = 0.22 + 0.18 * pulse;
      octx.fillStyle = B.accent;
      octx.beginPath();
      octx.arc(bx, by, pr * (1.8 + 0.8 * pulse), 0, Math.PI * 2);
      octx.fill();
      octx.globalAlpha = 1;
      octx.lineWidth = 1.5;
      octx.strokeStyle = B.accent;
      octx.beginPath();
      octx.arc(bx, by, pr * 1.2, 0, Math.PI * 2);
      octx.stroke();
      octx.fillStyle = B.accent2;
      octx.beginPath();
      octx.arc(ax, ay, pr * 0.9, 0, Math.PI * 2);
      octx.fill();

      // Name the target pin just inside the ring.
      if (!flow || prefs.speed <= 3) {
        const lab = pinLabel(b, N);
        const ix = g.c + (bx - g.c) * 0.86, iy = g.c + (by - g.c) * 0.86;
        const fs = Math.max(11, Math.min(15, S * 0.024));
        octx.font = `600 ${fs}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
        const w = octx.measureText(lab).width + 12;
        octx.globalAlpha = 0.92;
        octx.fillStyle = B.accent;
        octx.beginPath();
        if (octx.roundRect) octx.roundRect(ix - w / 2, iy - fs * 0.8, w, fs * 1.6, fs * 0.8);
        else octx.rect(ix - w / 2, iy - fs * 0.8, w, fs * 1.6);
        octx.fill();
        octx.globalAlpha = 1;
        octx.fillStyle = meta.board === "dark" ? "#1a1206" : "#fff";
        octx.textAlign = "center";
        octx.textBaseline = "middle";
        octx.fillText(lab, ix, iy + 0.5);
      }
    }

    if (anim) {
      const p = ease(Math.min(1, (t - anim.t0) / anim.dur));
      const a = seq[anim.k], b = seq[anim.k + 1];
      const x = g.px[a] + (g.px[b] - g.px[a]) * p, y = g.py[a] + (g.py[b] - g.py[a]) * p;
      line(g.px[a], g.py[a], x, y, 1.4, color, 0.9);
    }

    if (drag && step <= total) {
      const a = seq[step];
      line(g.px[a], g.py[a], drag.x, drag.y, 1.4, color, 0.9);
      octx.globalAlpha = 0.25;
      octx.fillStyle = B.accent2;
      octx.beginPath();
      octx.arc(drag.x, drag.y, 14, 0, Math.PI * 2);
      octx.fill();
    } else if (retract) {
      const p = (t - retract.t0) / 180;
      if (p >= 1 || step >= total) retract = null;
      else {
        const a = seq[step], q = ease(p);
        const x = retract.x + (g.px[a] - retract.x) * q, y = retract.y + (g.py[a] - retract.y) * q;
        line(g.px[a], g.py[a], x, y, 1.4, color, 0.9 * (1 - p));
      }
    }
    octx.globalAlpha = 1;
  }

  function frame(t) {
    if (!alive) return;
    const dt = lastT ? Math.min(100, t - lastT) : 0;
    lastT = t;
    if (flow && step < total && !drag) {
      acc += (dt * prefs.speed) / 1000;
      let n = 0;
      while (acc >= 1 && step < total && n < 300) {
        acc -= 1;
        n++;
        if (prefs.speed <= 8) place(Math.min(500, 800 / prefs.speed));
        else commit();
      }
    }
    if (anim && t - anim.t0 >= anim.dur) finishAnim();
    if (g) drawOverlay(t);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  return {
    resize,
    place: () => { Snd.unlock(); if (flow) setFlow(false); place(140); },
    undo: () => { if (flow) setFlow(false); undo(); },
    setFlow: (on) => { Snd.unlock(); setFlow(on); },
    setPrefs(p) {
      const relayout = p.labels !== prefs.labels;
      const restatic = p.ghost !== prefs.ghost;
      prefs = p;
      Snd.setVolume(p.sound ? p.volume : 0);
      if (relayout) resize(S);
      else if (restatic) redrawStatic();
    },
    get step() { return step; },
    get timeMs() { return timeMs; },
    destroy() {
      alive = false;
      cancelAnimationFrame(raf);
      Snd.raspStop();
      if (wakeLock) { try { wakeLock.release(); } catch (e) { /* ignore */ } }
      ov.removeEventListener("pointerdown", down);
      ov.removeEventListener("pointermove", move);
      ov.removeEventListener("pointerup", up);
      ov.removeEventListener("pointercancel", up);
    },
  };
}
