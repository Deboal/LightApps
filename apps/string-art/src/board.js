// board.js — geometry and drawing shared by the gallery, the generator
// preview, the play board and the exported picture, so all four agree on
// where pin "C 47" is and how dark one string is.

// The solver works on a WORK_R x WORK_R grid and subtracts WEIGHT per string.
// threadStyle() derives the on-screen alpha from the same two numbers, so a
// finished board looks like what the solver aimed for at any display size.
export const WORK_R = 400;
export const WEIGHT = 20;

export const BOARDS = {
  light: { bg: "#ece6da", face: "#faf8f3", rim: "#d6cdbb", pin: "#8f8a82", pinHi: "#e9e6e0", label: "#8d8473", letter: "#2c2924", accent: "#e0663a", accent2: "#3a7bd5" },
  dark:  { bg: "#0c0c0d", face: "#151517", rim: "#2c2c30", pin: "#7d7d84", pinHi: "#c9c9cf", label: "#6f6b66", letter: "#ebe5d8", accent: "#ffb347", accent2: "#6fb8ff" },
};

export const THREADS = {
  light: [
    { id: "graphite", c: "#18181c", name: "Graphite" },
    { id: "ink", c: "#14275e", name: "Ink" },
    { id: "crimson", c: "#7d0f22", name: "Crimson" },
  ],
  dark: [
    { id: "white", c: "#f6f3ec", name: "White" },
    { id: "gold", c: "#e7bb5e", name: "Gold" },
    { id: "ice", c: "#a8d8ff", name: "Ice" },
  ],
};

export function threadColor(meta) {
  const list = THREADS[meta.board] || THREADS.light;
  return (list.find((t) => t.id === meta.thread) || list[0]).c;
}

export function geom(S, N, labels = true) {
  const m = labels ? Math.max(18, S * 0.055) : Math.max(8, S * 0.025);
  const c = S / 2, r = S / 2 - m;
  const px = new Float32Array(N), py = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const a = Math.PI + (2 * Math.PI * k) / N;
    px[k] = c + r * Math.cos(a);
    py[k] = c + r * Math.sin(a);
  }
  return { S, N, c, r, m, px, py, labels, spacing: (2 * Math.PI * r) / N };
}

// Kit-style naming: four quadrants A–D clockwise from 9 o'clock, 1..N/4 each.
export function pinLabel(k, N) {
  const q = N / 4;
  return "ABCD"[Math.floor(k / q)] + " " + ((k % q) + 1);
}

export function threadStyle(g) {
  const lw = Math.min(2.6, Math.max(0.45, (2 * g.r) / 900));
  const alpha = Math.min(0.9, Math.max(0.03, (WEIGHT / 255) * (2 * g.r) / (WORK_R * lw)));
  return { lw, alpha };
}

export function drawStatic(ctx, g, boardId, { ghost = null } = {}) {
  const B = BOARDS[boardId] || BOARDS.light;
  const { S, c, r, m, N } = g;
  ctx.clearRect(0, 0, S, S);
  ctx.fillStyle = B.bg;
  ctx.fillRect(0, 0, S, S);
  ctx.beginPath();
  ctx.arc(c, c, r + m * 0.18, 0, Math.PI * 2);
  ctx.fillStyle = B.face;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = B.rim;
  ctx.stroke();

  if (ghost) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.globalAlpha = boardId === "dark" ? 0.22 : 0.2;
    ctx.drawImage(ghost, c - r, c - r, 2 * r, 2 * r);
    ctx.restore();
  }

  if (!g.labels) return;
  const q = N / 4;
  const fs = Math.max(6, Math.min(11, m * 0.36));
  ctx.font = `${fs}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let k = 0; k < N; k++) {
    const a = Math.PI + (2 * Math.PI * k) / N;
    const cos = Math.cos(a), sin = Math.sin(a);
    const n = (k % q) + 1;
    const major = n === 1 || n % 5 === 0;
    const t0 = r + m * 0.16, t1 = r + m * (major ? 0.34 : 0.26);
    ctx.beginPath();
    ctx.moveTo(c + t0 * cos, c + t0 * sin);
    ctx.lineTo(c + t1 * cos, c + t1 * sin);
    ctx.strokeStyle = n === 1 ? B.accent : B.label;
    ctx.globalAlpha = major ? 0.9 : 0.45;
    ctx.lineWidth = n === 1 ? 1.5 : 0.75;
    ctx.stroke();
    // "1" would collide with the previous quadrant's last number; the accent
    // tick marks the seam instead, as the corner letters name the quadrant.
    if (major && n !== 1) {
      const tr = r + m * 0.62;
      ctx.fillStyle = B.label;
      ctx.fillText(String(n), c + tr * cos, c + tr * sin);
    }
  }
  ctx.globalAlpha = 1;
  // Quadrant letters sit in the board's corners, as on a physical kit.
  ctx.fillStyle = B.letter;
  ctx.font = `${Math.max(12, S * 0.05)}px Georgia, "Times New Roman", serif`;
  const d = S * 0.065;
  ctx.fillText("A", d, d);
  ctx.fillText("B", S - d, d);
  ctx.fillText("C", S - d, S - d);
  ctx.fillText("D", d, S - d);
}

export function drawPins(ctx, g, boardId) {
  const B = BOARDS[boardId] || BOARDS.light;
  const pr = Math.min(2.8, Math.max(0.8, g.spacing * 0.22));
  ctx.clearRect(0, 0, g.S, g.S);
  ctx.fillStyle = B.pin;
  ctx.beginPath();
  for (let k = 0; k < g.N; k++) {
    ctx.moveTo(g.px[k] + pr, g.py[k]);
    ctx.arc(g.px[k], g.py[k], pr, 0, Math.PI * 2);
  }
  ctx.fill();
  if (pr >= 1.4) {
    ctx.fillStyle = B.pinHi;
    ctx.beginPath();
    const h = pr * 0.4;
    for (let k = 0; k < g.N; k++) {
      ctx.moveTo(g.px[k] - pr * 0.3 + h, g.py[k] - pr * 0.3);
      ctx.arc(g.px[k] - pr * 0.3, g.py[k] - pr * 0.3, h, 0, Math.PI * 2);
    }
    ctx.fill();
  }
}

// Each string is its own stroke: one path holding many lines paints their
// union once, and overlap darkening is the whole medium.
export function drawThreads(ctx, g, seq, from, to, color, style = threadStyle(g)) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = style.alpha;
  ctx.lineWidth = style.lw;
  ctx.lineCap = "butt";
  for (let i = from; i < to; i++) {
    const a = seq[i], b = seq[i + 1];
    ctx.beginPath();
    ctx.moveTo(g.px[a], g.py[a]);
    ctx.lineTo(g.px[b], g.py[b]);
    ctx.stroke();
  }
  ctx.restore();
}

// A whole board as one canvas: gallery cards, the export, the generator.
export function renderBoard(canvas, size, meta, seq, step, { labels = false, dpr = 1 } = {}) {
  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const g = geom(size, meta.pins, labels);
  drawStatic(ctx, g, meta.board);
  if (seq) drawThreads(ctx, g, seq, 0, Math.min(step, seq.length - 1), threadColor(meta));
  const pins = document.createElement("canvas");
  pins.width = canvas.width; pins.height = canvas.height;
  const pctx = pins.getContext("2d");
  pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawPins(pctx, g, meta.board);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(pins, 0, 0);
  return g;
}
