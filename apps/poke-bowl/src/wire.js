// A recorded play packed small enough to send to the other phone (~5–10 KB):
// every other frame, positions as 16-bit integers, each ball object once.
// The same shape comes back out, so the other phone draws it with frameView.

import { BY_ID } from "./engine.js";

const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (str) => { const s = atob(str), u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); return u8; };

export function encodePlay(P, every = 2) {
  const balls = [];
  const bi = (b) => { if (!b) return -1; let i = balls.indexOf(b); if (i < 0) { balls.push(b); i = balls.length - 1; } return i; };
  const fr = P.frames.filter((_, i) => i % every === 0 || i === P.frames.length - 1);
  const n = P.agents.length, q = new Int16Array(fr.length * n * 4);
  fr.forEach((f, k) => { for (let j = 0; j < n * 4; j++) q[k * n * 4 + j] = Math.round(f.xs[j] * (j % 4 === 3 ? 100 : 20)); });
  return {
    a: P.agents.map((a) => [a.p.id, a.tm, a.role]),
    f: fr.map((f) => [Math.round(f.t * 100) / 100, f.ph, f.c, bi(f.b), Math.round(f.bt * 1000) / 1000]),
    q: b64(new Uint8Array(q.buffer)),
    b: balls.map(({ x0, y0, x1, y1, T, h, bounce, launch }) => ({ x0, y0, x1, y1, T, h, bounce: !!bounce, launch: launch || 0 })),
    kick: P.kick, ret: P.ret, los: P.los, dir: P.dir, o: P.o,
    ci: P.agents.indexOf(P.center), qi: P.agents.indexOf(P.qb),
  };
}

export function decodePlay(d) {
  const agents = d.a.map(([id, tm, role]) => ({ p: BY_ID.get(id), tm, role }));
  const n = agents.length, q = new Int16Array(unb64(d.q).buffer);
  const frames = d.f.map(([t, ph, c, b, bt], k) => {
    const xs = new Float32Array(n * 4);
    for (let j = 0; j < n * 4; j++) xs[j] = q[k * n * 4 + j] / (j % 4 === 3 ? 100 : 20);
    return { t, ph, c, b: b >= 0 ? d.b[b] : null, bt, xs };
  });
  return { agents, frames, kick: d.kick, ret: d.ret, los: d.los, dir: d.dir, o: d.o, center: agents[d.ci] || null, qb: agents[d.qi] || null };
}
