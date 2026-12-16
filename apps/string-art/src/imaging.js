// imaging.js — frame a picture into the circle and turn it into the gray
// grid the solver reads. The preview and the solver call the same function
// at different sizes, so what you framed is what gets threaded.

// tf: { zoom, ox, oy } — ox/oy are offsets as a fraction of the frame size.
// adj: { bright (-0.5..0.5), contrast (0.5..2.5) }
export function processImage(src, tf, adj, size) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.fillStyle = "#fff";
  x.fillRect(0, 0, size, size);
  const s0 = Math.max(size / src.w, size / src.h) * tf.zoom;
  x.save();
  x.translate(size / 2 + tf.ox * size, size / 2 + tf.oy * size);
  x.scale(s0, s0);
  x.imageSmoothingQuality = "high";
  x.drawImage(src.img, -src.w / 2, -src.h / 2);
  x.restore();

  const id = x.getImageData(0, 0, size, size);
  const d = id.data;
  const n = size * size;
  const L = new Float32Array(n);
  const inside = new Uint8Array(n);
  const hist = new Uint32Array(256);
  const cc = (size - 1) / 2;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const X = i % size, Y = (i / size) | 0;
    const v = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
    L[i] = v;
    if ((X - cc) * (X - cc) + (Y - cc) * (Y - cc) <= cc * cc) {
      inside[i] = 1;
      hist[v | 0]++;
      count++;
    }
  }
  // Stretch the 1st–99th percentile inside the circle to full range, so a dim
  // phone photo and a crisp preset start from the same footing.
  let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= count * 0.01) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= count * 0.01) { hi = v; break; } }
  if (hi - lo < 16) { lo = Math.max(0, lo - 8); hi = Math.min(255, hi + 8); }

  const gray = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) {
    let v = 255;
    if (inside[i]) {
      v = (L[i] - lo) / (hi - lo);
      v = (v - 0.5) * adj.contrast + 0.5 + adj.bright;
      v = Math.max(0, Math.min(1, v)) * 255;
    }
    gray[i] = v;
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
    d[i * 4 + 3] = 255;
  }
  x.putImageData(id, 0, 0);
  return { gray, canvas: c };
}

export async function loadFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    // Very large photos are slow to redraw on every pan; 1600px is plenty for
    // a 400px solver grid at 4x zoom.
    const max = 1600;
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return { img: c, w: c.width, h: c.height, name: (file.name || "Photo").replace(/\.[^.]+$/, "") };
  } finally {
    URL.revokeObjectURL(url);
  }
}
