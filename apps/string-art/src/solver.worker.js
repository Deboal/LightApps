// solver.worker.js — turns a grayscale image into a thread order.
//
// The greedy method every string-art kit uses: stand on a pin, try a string to
// every other pin, take the one that covers the most remaining "ink", subtract
// that string from the image, move to the far pin, repeat. The residual is
// allowed to go negative, so a region that is already dark enough starts to
// push strings away rather than soaking up more.
//
// Lines are traced on the fly rather than precomputed: caching every chord
// at this resolution costs ~30 MB, which a tablet tab does not have to spare,
// and tracing is fast enough (a 3,000-string pattern takes a second or two).
//
// Two adjustments to the textbook version, both chosen by rendering a face,
// a moon and a heart side by side (see the PR for the comparison):
//  - bias: every pixel starts slightly "over-inked", so a string has to earn
//    its way across a white region. Without it the background hazes over.
//  - stopMean: stop when the best string's average remaining ink falls below
//    this. Set loose (well below zero): stopping at zero left a face with no
//    eyes, because the features arrive late, after the big tonal areas.
//
// In:  { img: Uint8ClampedArray R*R gray (0 black .. 255 white), R, pins,
//        lines, minGap, weight, dark, lenPow, stopMean, bias }
// Out: { type:"progress", done, seq } every few dozen strings, then
//      { type:"done", seq } — seq is pins visited, so seq.length = lines + 1.

self.onmessage = (e) => {
  const { img, R, pins: N, lines, minGap, weight, dark, lenPow, stopMean, bias = 0 } = e.data;
  const err = new Float32Array(R * R);
  const c = (R - 1) / 2;
  for (let y = 0; y < R; y++) {
    for (let x = 0; x < R; x++) {
      const dx = x - c, dy = y - c;
      if (dx * dx + dy * dy <= c * c) {
        const g = img[y * R + x];
        err[y * R + x] = (dark ? g : 255 - g) - bias;
      }
    }
  }

  const px = new Float32Array(N), py = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const a = Math.PI + (2 * Math.PI * k) / N; // pin 0 at 9 o'clock, clockwise
    px[k] = c + c * Math.cos(a);
    py[k] = c + c * Math.sin(a);
  }

  const used = new Uint8Array(N * N);
  const seq = new Uint16Array(lines + 1);
  let cur = 0;
  seq[0] = 0;
  let sent = 0;

  for (let i = 1; i <= lines; i++) {
    let best = -1, bestScore = -Infinity, bestMean = 0;
    const x0 = px[cur], y0 = py[cur];
    for (let b = 0; b < N; b++) {
      let gap = Math.abs(b - cur);
      if (gap > N - gap) gap = N - gap;
      if (gap < minGap || used[cur * N + b]) continue;
      const dx = px[b] - x0, dy = py[b] - y0;
      const n = (Math.max(Math.abs(dx), Math.abs(dy)) | 0) + 1;
      const sx = dx / n, sy = dy / n;
      let x = x0 + 0.5, y = y0 + 0.5, sum = 0;
      for (let t = 0; t <= n; t++) {
        sum += err[(y | 0) * R + (x | 0)];
        x += sx; y += sy;
      }
      const score = lenPow ? sum / Math.pow(n, lenPow) : sum;
      if (score > bestScore) { bestScore = score; best = b; bestMean = sum / (n + 1); }
    }
    // Past this point strings only add haze, so "lines" is a ceiling rather
    // than a quota. Never before 40% in, while the big tones are still landing.
    if (best < 0 || (i > lines * 0.4 && bestMean < (stopMean ?? -Infinity))) {
      self.postMessage({ type: "progress", done: i - 1, seq: seq.slice(0, i) });
      self.postMessage({ type: "done", seq: seq.slice(0, i) });
      return;
    }
    {
      const dx = px[best] - x0, dy = py[best] - y0;
      const n = (Math.max(Math.abs(dx), Math.abs(dy)) | 0) + 1;
      const sx = dx / n, sy = dy / n;
      let x = x0 + 0.5, y = y0 + 0.5;
      for (let t = 0; t <= n; t++) {
        err[(y | 0) * R + (x | 0)] -= weight;
        x += sx; y += sy;
      }
    }
    used[cur * N + best] = used[best * N + cur] = 1;
    seq[i] = best;
    cur = best;
    if (i - sent >= 40 || i === lines) {
      self.postMessage({ type: "progress", done: i, seq: seq.slice(0, i + 1) });
      sent = i;
    }
  }
  self.postMessage({ type: "done", seq }, [seq.buffer]);
};
