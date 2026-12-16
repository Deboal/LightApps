// sound.js — every sound is synthesized, so nothing is downloaded and the app
// stays small. Three voices:
//   pluck  — a string landing on a pin. Pitch follows the string's length
//            (long = low, short = high) on a pentatonic scale, so a run of
//            strings in Flow mode sounds like a harp rather than random beeps.
//   rasp   — filtered noise while you drag thread, louder the faster you pull.
//   chime  — a rising arpeggio when the last string goes on.
// iOS mutes Web Audio when the ring/silent switch is on; nothing here can
// change that, so the settings panel says so.

let ctx = null, out = null, noise = null, rasp = null;
let vol = 0.7, lastPluck = 0;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    out = ctx.createGain();
    out.gain.value = vol;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    out.connect(comp);
    comp.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume();
}

export function setVolume(v) {
  vol = v;
  if (out) out.gain.value = v;
}

const SCALE = [0, 2, 4, 7, 9];
function freqFor(frac) {
  const steps = 15;
  const i = Math.max(0, Math.min(steps - 1, Math.round((1 - frac) * (steps - 1))));
  const semis = Math.floor(i / 5) * 12 + SCALE[i % 5];
  return 146.83 * Math.pow(2, semis / 12); // from D3 up three octaves
}

// frac = string length / board diameter.
export function pluck(frac, gain = 1) {
  if (!ctx || vol <= 0) return;
  const t = performance.now();
  const gap = t - lastPluck;
  if (gap < 35) return; // fast Flow: a wash of every string is just noise
  lastPluck = t;
  const now = ctx.currentTime;
  const g = Math.max(0.0002, 0.45 * gain * (gap < 120 ? 0.45 : 1));
  const f = freqFor(frac);
  const dec = 0.35 + frac * 1.1;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  env.gain.exponentialRampToValueAtTime(g, now + 0.004);
  env.gain.exponentialRampToValueAtTime(0.0001, now + dec);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(f * 8, now);
  lp.frequency.exponentialRampToValueAtTime(f * 2, now + dec);
  env.connect(lp);
  lp.connect(out);

  const o1 = ctx.createOscillator();
  o1.type = "triangle";
  o1.frequency.value = f;
  o1.connect(env);
  const o2 = ctx.createOscillator();
  o2.type = "sine";
  o2.frequency.value = f * 2.003;
  const g2 = ctx.createGain();
  g2.gain.value = 0.25;
  o2.connect(g2);
  g2.connect(env);
  o1.start(now); o2.start(now);
  o1.stop(now + dec + 0.05); o2.stop(now + dec + 0.05);

  // The tick of thread catching a metal pin.
  const ns = ctx.createBufferSource();
  ns.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 3400;
  bp.Q.value = 1.4;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(g * 0.6, now);
  ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
  ns.connect(bp); bp.connect(ng); ng.connect(out);
  ns.start(now, Math.random() * 0.5);
  ns.stop(now + 0.05);
}

export function tick() {
  if (!ctx || vol <= 0) return;
  const now = ctx.currentTime;
  const ns = ctx.createBufferSource();
  ns.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 1600;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.25, now);
  ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
  ns.connect(bp); bp.connect(ng); ng.connect(out);
  ns.start(now, Math.random() * 0.5);
  ns.stop(now + 0.08);
}

export function raspStart() {
  if (!ctx || rasp || vol <= 0) return;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 1500;
  bp.Q.value = 0.8;
  const g = ctx.createGain();
  g.gain.value = 0;
  src.connect(bp); bp.connect(g); g.connect(out);
  src.start();
  rasp = { src, g, bp };
}

// v: 0..1, how fast the thread is moving.
export function raspLevel(v) {
  if (!rasp) return;
  const now = ctx.currentTime;
  rasp.g.gain.setTargetAtTime(Math.min(0.22, v * 0.22), now, 0.03);
  rasp.bp.frequency.setTargetAtTime(1100 + v * 2600, now, 0.05);
}

export function raspStop() {
  if (!rasp) return;
  const r = rasp;
  rasp = null;
  r.g.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
  r.src.stop(ctx.currentTime + 0.3);
}

export function chime() {
  if (!ctx || vol <= 0) return;
  [0, 0.12, 0.24, 0.36, 0.52, 0.7].forEach((d, i) => {
    setTimeout(() => { lastPluck = 0; pluck(1 - i / 6, 1); }, d * 1000);
  });
}
