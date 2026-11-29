// Sound, made in the browser: a whistle, hits, a kick, a crowd. Nothing is
// downloaded (and no official Pokémon cries, which are someone else's audio).
// Browsers only allow audio after a tap, so the context starts on the first one.

let ctx = null, master = null, muted = false;

export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.6; }

export function unlock() {
  if (ctx) { if (ctx.state === "suspended") ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.6; master.connect(ctx.destination);
}

const ready = () => ctx && !muted && ctx.state === "running";

function tone(freq, dur, { type = "sine", vol = 0.3, slide = 0, delay = 0 } = {}) {
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

let noiseBuf = null;
function noise(dur, { vol = 0.3, freq = 1000, q = 0.7, attack = 0.005, delay = 0 } = {}) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = ctx.currentTime + delay, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf; f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(master); src.start(t); src.stop(t + dur + 0.05);
}

export const sfx = {
  whistle() { if (!ready()) return; tone(2600, 0.12, { type: "square", vol: 0.08 }); tone(2900, 0.18, { type: "square", vol: 0.08, delay: 0.13 }); },
  hit(big) { if (!ready()) return; tone(big ? 70 : 95, 0.18, { vol: big ? 0.6 : 0.4, slide: -40 }); noise(0.12, { vol: big ? 0.35 : 0.2, freq: 400 }); },
  kick() { if (!ready()) return; tone(140, 0.12, { vol: 0.5, slide: -80 }); noise(0.06, { vol: 0.3, freq: 1800 }); },
  catch() { if (!ready()) return; noise(0.05, { vol: 0.25, freq: 2500, q: 2 }); },
  move() { if (!ready()) return; tone(300, 0.35, { type: "sawtooth", vol: 0.12, slide: 900 }); tone(600, 0.25, { type: "triangle", vol: 0.1, slide: 1200, delay: 0.08 }); },
  super() { if (!ready()) return; tone(880, 0.12, { type: "square", vol: 0.1 }); tone(1320, 0.18, { type: "square", vol: 0.1, delay: 0.1 }); },
  crowd(big) { if (!ready()) return; noise(big ? 2.4 : 1.1, { vol: big ? 0.35 : 0.15, freq: 700, q: 0.4, attack: 0.25 }); },
  groan() { if (!ready()) return; noise(1.2, { vol: 0.15, freq: 300, q: 0.5, attack: 0.2 }); },
};
