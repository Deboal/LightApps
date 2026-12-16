// presets.js — starter pictures drawn in code, so the app ships no image
// files and nobody's photo is needed to try it. Each returns a square canvas,
// which drawImage accepts exactly like a photo.

function sheet(S) {
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const x = c.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, S, S);
  return [c, x];
}

function moon(S) {
  const [c, x] = sheet(S);
  x.fillStyle = "#f4f4f4";
  x.fillRect(0, 0, S, S);
  const R = S * 0.36, cx = S * 0.5, cy = S * 0.5;
  const g = x.createRadialGradient(cx - R * 0.45, cy - R * 0.4, R * 0.05, cx, cy, R * 1.05);
  g.addColorStop(0, "#d8d8d8");
  g.addColorStop(0.55, "#7a7a7a");
  g.addColorStop(1, "#151515");
  x.fillStyle = g;
  x.beginPath(); x.arc(cx, cy, R, 0, Math.PI * 2); x.fill();
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  x.save();
  x.beginPath(); x.arc(cx, cy, R, 0, Math.PI * 2); x.clip();
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * R * 0.9, cr = R * (0.04 + rnd() * 0.13);
    x.fillStyle = `rgba(0,0,0,${0.12 + rnd() * 0.18})`;
    x.beginPath(); x.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, cr, 0, Math.PI * 2); x.fill();
  }
  x.restore();
  return c;
}

function heart(S) {
  const [c, x] = sheet(S);
  const cx = S / 2, cy = S * 0.54, k = S * 0.021;
  x.beginPath();
  for (let i = 0; i <= 200; i++) {
    const t = (i / 200) * Math.PI * 2;
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    const X = cx + hx * k, Y = cy - hy * k;
    i ? x.lineTo(X, Y) : x.moveTo(X, Y);
  }
  const g = x.createRadialGradient(cx - S * 0.12, cy - S * 0.14, S * 0.02, cx, cy, S * 0.4);
  g.addColorStop(0, "#888");
  g.addColorStop(1, "#0a0a0a");
  x.fillStyle = g;
  x.fill();
  return c;
}

function peaks(S) {
  const [c, x] = sheet(S);
  const sky = x.createLinearGradient(0, 0, 0, S);
  sky.addColorStop(0, "#9a9a9a");
  sky.addColorStop(0.55, "#fbfbfb");
  x.fillStyle = sky;
  x.fillRect(0, 0, S, S);
  x.fillStyle = "#fff";
  x.beginPath(); x.arc(S * 0.68, S * 0.3, S * 0.08, 0, Math.PI * 2); x.fill();
  const layers = [
    { y: 0.52, amp: 0.2, tone: "#b5b5b5", f: 2.1, ph: 0.4 },
    { y: 0.64, amp: 0.16, tone: "#6d6d6d", f: 3.3, ph: 1.9 },
    { y: 0.78, amp: 0.1, tone: "#202020", f: 4.7, ph: 3.1 },
  ];
  for (const L of layers) {
    x.beginPath();
    x.moveTo(0, S);
    for (let i = 0; i <= 120; i++) {
      const u = i / 120;
      const h = Math.abs(Math.sin(u * L.f + L.ph)) * 0.7 + Math.abs(Math.sin(u * L.f * 2.3 + L.ph * 2)) * 0.3;
      x.lineTo(u * S, S * (L.y - L.amp * h));
    }
    x.lineTo(S, S);
    x.closePath();
    x.fillStyle = L.tone;
    x.fill();
  }
  return c;
}

function ripple(S) {
  const [c, x] = sheet(S);
  const img = x.getImageData(0, 0, S, S);
  const d = img.data;
  for (let y = 0; y < S; y++) {
    for (let X = 0; X < S; X++) {
      const dx = (X - S * 0.42) / S, dy = (y - S * 0.46) / S;
      const r = Math.sqrt(dx * dx + dy * dy);
      const v = 0.5 + 0.5 * Math.cos(r * 46 - Math.atan2(dy, dx) * 0.0) * Math.exp(-r * 2.2);
      const i = (y * S + X) * 4;
      d[i] = d[i + 1] = d[i + 2] = Math.round(255 * (1 - (1 - v) * 1.1));
      d[i + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return c;
}

function eye(S) {
  const [c, x] = sheet(S);
  const cx = S / 2, cy = S / 2;
  x.save();
  x.beginPath();
  x.moveTo(S * 0.08, cy);
  x.quadraticCurveTo(cx, cy - S * 0.42, S * 0.92, cy);
  x.quadraticCurveTo(cx, cy + S * 0.42, S * 0.08, cy);
  x.closePath();
  x.fillStyle = "#e8e8e8";
  x.fill();
  x.clip();
  const g = x.createRadialGradient(cx, cy, S * 0.04, cx, cy, S * 0.2);
  g.addColorStop(0, "#202020");
  g.addColorStop(0.35, "#555");
  g.addColorStop(1, "#1a1a1a");
  x.fillStyle = g;
  x.beginPath(); x.arc(cx, cy, S * 0.2, 0, Math.PI * 2); x.fill();
  x.fillStyle = "#000";
  x.beginPath(); x.arc(cx, cy, S * 0.075, 0, Math.PI * 2); x.fill();
  x.fillStyle = "#fff";
  x.beginPath(); x.arc(cx - S * 0.06, cy - S * 0.07, S * 0.035, 0, Math.PI * 2); x.fill();
  x.restore();
  x.lineWidth = S * 0.025;
  x.strokeStyle = "#111";
  x.beginPath();
  x.moveTo(S * 0.08, cy);
  x.quadraticCurveTo(cx, cy - S * 0.42, S * 0.92, cy);
  x.stroke();
  return c;
}

export const PRESETS = [
  { id: "moon", name: "Moon", make: moon },
  { id: "heart", name: "Heart", make: heart },
  { id: "eye", name: "Eye", make: eye },
  { id: "peaks", name: "Peaks", make: peaks },
  { id: "ripple", name: "Ripple", make: ripple },
];

export function textCanvas(text, S = 600) {
  const [c, x] = sheet(S);
  const t = (text || "").trim().slice(0, 3) || "A";
  let fs = S * (t.length === 1 ? 0.72 : t.length === 2 ? 0.5 : 0.36);
  x.font = `900 ${fs}px Georgia, "Times New Roman", serif`;
  const w = x.measureText(t).width;
  if (w > S * 0.78) { fs *= (S * 0.78) / w; x.font = `900 ${fs}px Georgia, "Times New Roman", serif`; }
  x.fillStyle = "#000";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(t, S / 2, S * 0.53);
  return c;
}
