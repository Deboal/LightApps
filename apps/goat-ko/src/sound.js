// Sound, synthesized in the browser: the bell, gloves landing, the crowd.
// Nothing is downloaded. Browsers allow audio only after a tap, so the
// context starts on the first one.

let ctx = null, master = null, muted = false;

export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.7; }
export const isMuted = () => muted;

export function unlock() {
  if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.7; master.connect(ctx.destination);
}

const ready = () => ctx && !muted && ctx.state === "running";

function tone(freq, dur, { type = "sine", vol = 0.3, slide = 0, delay = 0 } = {}) {
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

let noiseBuf = null;
function noise(dur, { vol = 0.3, freq = 1000, q = 0.7, attack = 0.004, delay = 0, type = "bandpass", sweep = 0 } = {}) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ctx.currentTime + delay, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf; f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(50, freq + sweep), t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(master); src.start(t, Math.random()); src.stop(t + dur + 0.05);
}

function bellHit(delay) {
  [1, 2.76, 5.4].forEach((m, i) => tone(820 * m, 1.1 - i * 0.3, { vol: 0.16 / (i + 1), delay }));
}

export const sfx = {
  bell(start) { if (!ready()) return; const n = start ? 1 : 3; for (let i = 0; i < n; i++) bellHit(i * 0.16); },
  punch(big) { if (!ready()) return; tone(big ? 75 : 110, big ? 0.22 : 0.12, { vol: big ? 0.7 : 0.45, slide: -50 }); noise(big ? 0.16 : 0.07, { vol: big ? 0.5 : 0.35, freq: big ? 500 : 900, q: 0.9 }); },
  star() { if (!ready()) return; tone(55, 0.5, { vol: 0.8, slide: -25 }); noise(0.35, { vol: 0.6, freq: 300, q: 0.6 }); tone(1320, 0.25, { type: "square", vol: 0.06, delay: 0.02 }); },
  charge() { if (!ready()) return; tone(300, 0.25, { type: "sawtooth", vol: 0.08, slide: 900 }); },
  block() { if (!ready()) return; noise(0.06, { vol: 0.3, freq: 2200, q: 2 }); tone(240, 0.06, { vol: 0.15 }); },
  hurt(big) { if (!ready()) return; tone(big ? 60 : 85, 0.25, { vol: 0.7, slide: -30 }); noise(0.18, { vol: 0.45, freq: 350, q: 0.7 }); },
  whoosh() { if (!ready()) return; noise(0.18, { vol: 0.22, freq: 600, q: 0.8, attack: 0.03, sweep: 1600 }); },
  miss() { if (!ready()) return; noise(0.12, { vol: 0.12, freq: 1500, q: 1.2, attack: 0.02, sweep: -900 }); },
  tell() { if (!ready()) return; tone(660, 0.05, { type: "triangle", vol: 0.05 }); },
  flash() { if (!ready()) return; tone(1760, 0.08, { type: "triangle", vol: 0.07 }); },
  starGain() { if (!ready()) return; tone(988, 0.08, { type: "square", vol: 0.07 }); tone(1480, 0.14, { type: "square", vol: 0.07, delay: 0.07 }); },
  count() { if (!ready()) return; tone(180, 0.12, { type: "square", vol: 0.12 }); noise(0.05, { vol: 0.2, freq: 1200 }); },
  crowd(big) { if (!ready()) return; noise(big ? 2.6 : 1.0, { vol: big ? 0.35 : 0.14, freq: 800, q: 0.35, attack: 0.2 }); },
  boo() { if (!ready()) return; noise(1.6, { vol: 0.2, freq: 260, q: 0.6, attack: 0.3 }); },
  grunt() { if (!ready()) return; noise(0.14, { vol: 0.25, freq: 700, q: 3 }); tone(190, 0.14, { type: "sawtooth", vol: 0.06, slide: -40 }); },
  mash() { if (!ready()) return; tone(400 + Math.random() * 200, 0.04, { type: "square", vol: 0.04 }); },
  nope() { if (!ready()) return; tone(160, 0.12, { type: "square", vol: 0.06 }); },
  fanfare() { if (!ready()) return; [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, { type: "square", vol: 0.07, delay: i * 0.12 })); tone(1047, 0.8, { type: "square", vol: 0.07, delay: 0.5 }); },
};
