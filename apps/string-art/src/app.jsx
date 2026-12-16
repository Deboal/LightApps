import React, { useState, useEffect, useRef, useCallback } from "react";
import { createRoot } from "react-dom/client";
import * as P from "./persist.js";
import * as Snd from "./sound.js";
import { PRESETS, textCanvas } from "./presets.js";
import { processImage, loadFile } from "./imaging.js";
import { renderBoard, drawThreads, pinLabel, threadColor, THREADS, BOARDS, WORK_R, WEIGHT } from "./board.js";
import { createEngine } from "./engine.js";

// String Art — thread a picture onto a ring of pins, one string at a time.
//
// No sign-in: a piece is saved on this device as you go, and its link
// (#c=<id>.<key>) opens it on any other device. persist.js explains why the
// cloud copy is encrypted and what that does and does not protect.

const C = {
  bg: "#101012", panel: "#18181b", panel2: "#212125", line: "#2e2e33", text: "#f2efe8",
  dim: "#9d988e", accent: "#e8794a", accent2: "#5b9bf0", good: "#6fcf97",
};
const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const btn = {
  border: `1px solid ${C.line}`, background: C.panel2, color: C.text, borderRadius: 12,
  padding: "12px 14px", fontSize: 15, fontWeight: 600, cursor: "pointer", fontFamily: font,
  minHeight: 46, touchAction: "manipulation",
};
const primary = { ...btn, background: C.accent, borderColor: C.accent, color: "#1b0f08", fontWeight: 800 };

const STRING_OPTS = [
  { n: 2500, label: "Quick", sub: "2,500" },
  { n: 3500, label: "Classic", sub: "3,500" },
  { n: 5000, label: "Fine", sub: "5,000" },
];
const PIN_OPTS = [180, 240, 300];

const fmtTime = (ms) => {
  const m = Math.floor(ms / 60000);
  if (m < 1) return ms > 0 ? "<1m" : "0m";
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};
const fmtN = (n) => n.toLocaleString();

function useWindowSize() {
  const [s, set] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const f = () => set({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  return s;
}

// ===========================================================================
// Gallery
// ===========================================================================
function Thumb({ meta, size }) {
  const ref = useRef(null);
  useEffect(() => {
    const pat = P.loadPattern(meta.id);
    if (ref.current) renderBoard(ref.current, size, meta, pat && pat.seq, meta.step, { dpr: Math.min(2, window.devicePixelRatio || 1) });
  }, [meta.id, meta.step, size]);
  return <canvas ref={ref} style={{ width: size, height: size, borderRadius: 10, display: "block" }} />;
}

function Home() {
  const [items, setItems] = useState(P.list);
  const { w } = useWindowSize();
  const cols = w >= 1000 ? 4 : w >= 680 ? 3 : 2;
  const inner = Math.min(w, 1100) - 40;
  const card = Math.floor((inner - (cols - 1) * 14) / cols) - 2;

  const del = async (m) => {
    if (!confirm(`Delete "${m.name}"? It's removed from this device and its link stops working.`)) return;
    await P.remove(m.id);
    setItems(P.list());
  };

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: "max(24px, env(safe-area-inset-top)) 20px 60px" }}>
      <header style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 22 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 34, letterSpacing: "-0.02em", fontFamily: 'Georgia, "Times New Roman", serif', fontWeight: 400 }}>String Art</h1>
          <p style={{ margin: "6px 0 0", color: C.dim, fontSize: 15 }}>Thread a picture onto a ring of pins, one pull at a time.</p>
        </div>
        <button style={{ ...primary, padding: "14px 22px", fontSize: 17 }} onClick={() => { location.hash = "#new"; }}>+ New piece</button>
      </header>

      {items.length === 0 ? (
        <div style={{ border: `1px dashed ${C.line}`, borderRadius: 16, padding: "40px 24px", textAlign: "center", color: C.dim, lineHeight: 1.55 }}>
          <div style={{ fontSize: 17, color: C.text, marginBottom: 8 }}>No pieces yet.</div>
          Pick a photo or a starter picture. The app works out the thread path,<br />
          then you pull each string from pin to pin — with sound, haptics and a slow, steady reveal.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 14 }}>
          {items.map((m) => {
            const pct = m.total ? Math.floor((100 * m.step) / m.total) : 0;
            return (
              <div key={m.id} style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 14, padding: 10, position: "relative" }}>
                <a href={"#c=" + m.id + "." + m.key} style={{ color: "inherit", textDecoration: "none", display: "block" }}>
                  <Thumb meta={m} size={card - 20} />
                  <div style={{ marginTop: 9, fontWeight: 650, fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.name}</div>
                  <div style={{ height: 4, background: C.line, borderRadius: 2, marginTop: 7, overflow: "hidden" }}>
                    <div style={{ width: pct + "%", height: "100%", background: m.step >= m.total ? C.good : C.accent }} />
                  </div>
                  <div style={{ color: C.dim, fontSize: 12.5, marginTop: 6 }}>
                    {m.step >= m.total ? "Finished" : `${pct}%`} · {fmtN(m.step)}/{fmtN(m.total)} · {fmtTime(m.timeMs)}
                  </div>
                </a>
                <button aria-label="Delete" onClick={() => del(m)} style={{ position: "absolute", top: 14, right: 14, width: 32, height: 32, borderRadius: 16, border: "none", background: "rgba(0,0,0,.45)", color: "#fff", fontSize: 16, cursor: "pointer" }}>×</button>
              </div>
            );
          })}
        </div>
      )}
      <p style={{ color: C.dim, fontSize: 12.5, marginTop: 28, lineHeight: 1.5 }}>
        Pieces save on this device as you go. Each has its own link — open it on another device to carry on there.
        Labels match a physical kit (quadrants A–D, pins numbered from 1), so the pattern can guide a real board too.
      </p>
    </div>
  );
}

// ===========================================================================
// New piece: choose a picture → frame it → generate
// ===========================================================================
function PresetTile({ p, onPick }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = p.make(160);
    const x = ref.current.getContext("2d");
    ref.current.width = ref.current.height = 160;
    x.save();
    x.beginPath(); x.arc(80, 80, 80, 0, Math.PI * 2); x.clip();
    x.drawImage(c, 0, 0);
    x.restore();
  }, [p]);
  return (
    <button onClick={() => onPick({ img: p.make(800), w: 800, h: 800, name: p.name })} style={{ ...btn, padding: 8, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
      <canvas ref={ref} style={{ width: 92, height: 92 }} />
      <span style={{ fontSize: 13 }}>{p.name}</span>
    </button>
  );
}

function Choose({ onPick }) {
  const [txt, setTxt] = useState("");
  const [err, setErr] = useState("");
  const pickFile = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try { onPick(await loadFile(f)); }
    catch (x) { setErr("Couldn't read that image. Try a JPEG or PNG."); }
  };
  return (
    <div>
      <h2 style={{ fontSize: 20, margin: "0 0 14px" }}>Choose a picture</h2>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <label style={{ ...primary, display: "inline-flex", alignItems: "center" }}>
          Photo library
          <input type="file" accept="image/*" onChange={pickFile} style={{ display: "none" }} />
        </label>
        <label style={{ ...btn, display: "inline-flex", alignItems: "center" }}>
          Take a photo
          <input type="file" accept="image/*" capture="environment" onChange={pickFile} style={{ display: "none" }} />
        </label>
      </div>
      {err && <div style={{ color: "#ff8a80", marginTop: 10 }}>{err}</div>}
      <p style={{ color: C.dim, fontSize: 13.5, margin: "12px 0 22px", lineHeight: 1.5 }}>
        Faces and bold shapes work best: one subject, strong light and dark, filling most of the circle.
        Your photo is processed on this device.
      </p>
      <h3 style={{ fontSize: 15, color: C.dim, fontWeight: 600, margin: "0 0 10px" }}>Or start from a sample</h3>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {PRESETS.map((p) => <PresetTile key={p.id} p={p} onPick={onPick} />)}
      </div>
      <h3 style={{ fontSize: 15, color: C.dim, fontWeight: 600, margin: "22px 0 10px" }}>Or a letter / initials</h3>
      <div style={{ display: "flex", gap: 10 }}>
        <input value={txt} maxLength={3} onChange={(e) => setTxt(e.target.value)} placeholder="e.g. A or JD"
          style={{ ...btn, background: C.panel, width: 140, fontSize: 18, textAlign: "center" }} />
        <button style={btn} disabled={!txt.trim()} onClick={() => onPick({ img: textCanvas(txt, 800), w: 800, h: 800, name: txt.trim().toUpperCase() })}>Use</button>
      </div>
    </div>
  );
}

function Seg({ value, options, onChange }) {
  return (
    <div style={{ display: "flex", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 3, gap: 3 }}>
      {options.map((o) => (
        <button key={String(o.v)} onClick={() => onChange(o.v)} style={{
          flex: 1, border: "none", borderRadius: 9, padding: "9px 6px", minHeight: 40, cursor: "pointer", fontFamily: font,
          background: value === o.v ? C.panel2 : "transparent", color: value === o.v ? C.text : C.dim,
          fontWeight: value === o.v ? 700 : 500, fontSize: 14, boxShadow: value === o.v ? `inset 0 0 0 1px ${C.line}` : "none",
        }}>
          {o.label}{o.sub && <div style={{ fontSize: 11, opacity: 0.7, fontWeight: 500 }}>{o.sub}</div>}
        </button>
      ))}
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange, fmt }) {
  return (
    <label style={{ display: "block", marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, color: C.dim, marginBottom: 4 }}>
        <span>{label}</span><span>{fmt ? fmt(value) : value}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)}
        style={{ width: "100%", accentColor: C.accent, height: 28 }} />
    </label>
  );
}

function Frame({ src, onBack, onGenerate }) {
  const { w, h } = useWindowSize();
  const wide = w >= 820;
  const P0 = Math.floor(Math.min(wide ? Math.min(w - 420, h - 140) : w - 40, 560));
  const ref = useRef(null);
  const [tf, setTf] = useState({ zoom: 1, ox: 0, oy: 0 });
  const [adj, setAdj] = useState({ bright: 0, contrast: 1.5 });
  const [opt, setOpt] = useState({ pins: 240, lines: 3500, board: "light", thread: "graphite", name: src.name || "Untitled" });
  const ptrs = useRef(new Map());
  const gest = useRef(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const res = Math.round(Math.min(P0 * dpr, 640));
    const { canvas } = processImage(src, tf, adj, res);
    c.width = c.height = res;
    const x = c.getContext("2d");
    const B = BOARDS[opt.board];
    x.fillStyle = B.bg;
    x.fillRect(0, 0, res, res);
    x.save();
    x.beginPath(); x.arc(res / 2, res / 2, res / 2 - 1, 0, Math.PI * 2); x.clip();
    x.drawImage(canvas, 0, 0);
    x.restore();
  }, [src, tf, adj, opt.board, P0]);

  // One finger pans, two pinch. Offsets are fractions of the frame, so the
  // same framing applies at the solver's resolution.
  const onDown = (e) => {
    ref.current.setPointerCapture(e.pointerId);
    ptrs.current.set(e.pointerId, [e.clientX, e.clientY]);
    gest.current = null;
  };
  const onMove = (e) => {
    if (!ptrs.current.has(e.pointerId)) return;
    const prev = ptrs.current.get(e.pointerId);
    ptrs.current.set(e.pointerId, [e.clientX, e.clientY]);
    const pts = [...ptrs.current.values()];
    if (pts.length === 1) {
      const dx = (e.clientX - prev[0]) / P0, dy = (e.clientY - prev[1]) / P0;
      setTf((t) => ({ ...t, ox: clampOff(t.ox + dx), oy: clampOff(t.oy + dy) }));
    } else if (pts.length >= 2) {
      const d = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
      if (gest.current) setTf((t) => ({ ...t, zoom: Math.max(1, Math.min(5, (t.zoom * d) / gest.current)) }));
      gest.current = d;
    }
  };
  const onUp = (e) => { ptrs.current.delete(e.pointerId); gest.current = null; };
  const onWheel = (e) => setTf((t) => ({ ...t, zoom: Math.max(1, Math.min(5, t.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))) }));

  const threads = THREADS[opt.board];
  const controls = (
    <div style={{ flex: 1, minWidth: 0 }}>
      <Slider label="Zoom" value={tf.zoom} min={1} max={5} step={0.01} onChange={(v) => setTf({ ...tf, zoom: v })} fmt={(v) => v.toFixed(1) + "×"} />
      <Slider label="Brightness" value={adj.bright} min={-0.4} max={0.4} step={0.01} onChange={(v) => setAdj({ ...adj, bright: v })} fmt={(v) => (v > 0 ? "+" : "") + Math.round(v * 100)} />
      <Slider label="Contrast" value={adj.contrast} min={0.6} max={2.6} step={0.01} onChange={(v) => setAdj({ ...adj, contrast: v })} fmt={(v) => v.toFixed(2)} />
      <div style={{ fontSize: 13.5, color: C.dim, margin: "6px 0 6px" }}>Board</div>
      <Seg value={opt.board} onChange={(v) => setOpt({ ...opt, board: v, thread: THREADS[v][0].id })}
        options={[{ v: "light", label: "Light board" }, { v: "dark", label: "Dark board" }]} />
      <div style={{ fontSize: 13.5, color: C.dim, margin: "12px 0 6px" }}>Thread</div>
      <Seg value={opt.thread} onChange={(v) => setOpt({ ...opt, thread: v })}
        options={threads.map((t) => ({ v: t.id, label: <span><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 5, background: t.c, border: "1px solid #555", marginRight: 6 }} />{t.name}</span> }))} />
      <div style={{ fontSize: 13.5, color: C.dim, margin: "12px 0 6px" }}>Strings (most you'll thread)</div>
      <Seg value={opt.lines} onChange={(v) => setOpt({ ...opt, lines: v })} options={STRING_OPTS.map((o) => ({ v: o.n, label: o.label, sub: o.sub }))} />
      <div style={{ fontSize: 13.5, color: C.dim, margin: "12px 0 6px" }}>Pins</div>
      <Seg value={opt.pins} onChange={(v) => setOpt({ ...opt, pins: v })} options={PIN_OPTS.map((n) => ({ v: n, label: String(n), sub: n === 240 ? "kit size" : n < 240 ? "bolder" : "finer" }))} />
      <div style={{ fontSize: 13.5, color: C.dim, margin: "12px 0 6px" }}>Name</div>
      <input value={opt.name} maxLength={40} onChange={(e) => setOpt({ ...opt, name: e.target.value })}
        style={{ ...btn, width: "100%", boxSizing: "border-box", background: C.panel, fontWeight: 500 }} />
      <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
        <button style={btn} onClick={onBack}>Back</button>
        <button style={{ ...primary, flex: 1 }} onClick={() => onGenerate({ tf, adj, opt: { ...opt, name: opt.name.trim() || "Untitled" } })}>Make the pattern</button>
      </div>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: wide ? "row" : "column", gap: 24, alignItems: wide ? "flex-start" : "center" }}>
      <div style={{ textAlign: "center" }}>
        <canvas ref={ref} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel}
          style={{ width: P0, height: P0, borderRadius: "50%", touchAction: "none", cursor: "grab", boxShadow: "0 10px 40px rgba(0,0,0,.5)" }} />
        <div style={{ color: C.dim, fontSize: 13, marginTop: 8 }}>Drag to move · pinch or use Zoom to frame</div>
      </div>
      {controls}
    </div>
  );
}
const clampOff = (v) => Math.max(-1.5, Math.min(1.5, v));

function Generating({ job, onDone, onCancel }) {
  const ref = useRef(null);
  const [done, setDone] = useState(0);
  const [err, setErr] = useState("");
  const { w, h } = useWindowSize();
  const S = Math.floor(Math.min(w - 40, h - 200, 620));

  useEffect(() => {
    const { src, tf, adj, opt } = job;
    const meta = { pins: opt.pins, board: opt.board, thread: opt.thread };
    const c = ref.current;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const g = renderBoard(c, S, meta, null, 0, { labels: false, dpr });
    const x = c.getContext("2d");
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const col = threadColor(meta);
    let drawn = 0;

    const { gray, canvas } = processImage(src, tf, adj, WORK_R);
    const th = document.createElement("canvas");
    th.width = th.height = 200;
    th.getContext("2d").drawImage(canvas, 0, 0, 200, 200);
    const thumb = th.toDataURL("image/jpeg", 0.72);

    const wk = new Worker("solver.worker.js");
    wk.onmessage = async (e) => {
      const { type, seq } = e.data;
      drawThreads(x, g, seq, drawn, seq.length - 1, col);
      drawn = seq.length - 1;
      setDone(drawn);
      if (type === "done") {
        wk.terminate();
        try {
          const m = await P.create({ name: opt.name, pins: opt.pins, board: opt.board, thread: opt.thread, seq, thumb });
          setTimeout(() => onDone(m), 600);
        } catch (x2) { setErr(x2.message); }
      }
    };
    wk.onerror = () => setErr("The pattern maker failed to start. Reload and try again.");
    wk.postMessage({
      img: gray, R: WORK_R, pins: opt.pins, lines: opt.lines, minGap: Math.round(opt.pins * 0.06),
      weight: WEIGHT, dark: opt.board === "dark", lenPow: 0, bias: 15, stopMean: -25,
    }, [gray.buffer]);
    return () => wk.terminate();
  }, []);

  return (
    <div style={{ textAlign: "center" }}>
      <canvas ref={ref} style={{ width: S, height: S, borderRadius: 12 }} />
      <div style={{ marginTop: 14, fontSize: 16 }}>
        {err ? <span style={{ color: "#ff8a80" }}>{err}</span> : <>Working out the path… <b>{fmtN(done)}</b> strings</>}
      </div>
      <div style={{ color: C.dim, fontSize: 13, marginTop: 6 }}>This is a preview of the finished piece. Next, you thread it yourself.</div>
      <button style={{ ...btn, marginTop: 16 }} onClick={onCancel}>Cancel</button>
    </div>
  );
}

function NewPiece() {
  const [src, setSrc] = useState(null);
  const [job, setJob] = useState(null);
  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: "max(20px, env(safe-area-inset-top)) 20px 40px" }}>
      <div style={{ marginBottom: 18 }}>
        <button style={{ ...btn, minHeight: 38, padding: "8px 12px" }} onClick={() => { location.hash = ""; }}>‹ Gallery</button>
      </div>
      {job ? (
        <Generating job={job} onCancel={() => setJob(null)} onDone={(m) => { location.replace("#c=" + m.id + "." + m.key); }} />
      ) : src ? (
        <Frame src={src} onBack={() => setSrc(null)} onGenerate={(j) => setJob({ ...j, src })} />
      ) : (
        <Choose onPick={setSrc} />
      )}
    </div>
  );
}

// ===========================================================================
// Play
// ===========================================================================
function Toggle({ label, on, onClick, hint }) {
  return (
    <button onClick={onClick} style={{ ...btn, display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", background: C.panel, textAlign: "left" }}>
      <span>{label}{hint && <div style={{ fontSize: 12, color: C.dim, fontWeight: 400, marginTop: 2 }}>{hint}</div>}</span>
      <span style={{ width: 42, height: 26, borderRadius: 13, background: on ? C.accent : C.line, position: "relative", flex: "none", marginLeft: 12, transition: "background .15s" }}>
        <span style={{ position: "absolute", top: 3, left: on ? 19 : 3, width: 20, height: 20, borderRadius: 10, background: "#fff", transition: "left .15s" }} />
      </span>
    </button>
  );
}

function Settings({ prefs, setPrefs, onClose }) {
  const t = (k) => () => setPrefs({ ...prefs, [k]: !prefs[k] });
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 20, display: "flex", justifyContent: "flex-end" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(380px, 100%)", height: "100%", overflowY: "auto", background: C.bg, borderLeft: `1px solid ${C.line}`, padding: "max(20px, env(safe-area-inset-top)) 18px 30px", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
          <h2 style={{ margin: 0, fontSize: 20 }}>Feel</h2>
          <button style={btn} onClick={onClose}>Done</button>
        </div>
        <Toggle label="Sound" on={prefs.sound} onClick={t("sound")} hint="Each string plucks a note; longer strings ring lower. iPhone/iPad: turn off silent mode." />
        {prefs.sound && <div style={{ padding: "0 4px" }}><Slider label="Volume" value={prefs.volume} min={0.05} max={1} step={0.05} onChange={(v) => setPrefs({ ...prefs, volume: v })} fmt={(v) => Math.round(v * 100) + "%"} /></div>}
        {"vibrate" in navigator && <Toggle label="Haptics" on={prefs.haptics} onClick={t("haptics")} hint="A tap you can feel as each string catches." />}
        <Toggle label="Read pins aloud" on={prefs.voice} onClick={t("voice")} hint="Says the next pin — handy when following along on a real board." />
        <Toggle label="Show the path" on={prefs.guide} onClick={t("guide")} hint="A dotted line to the next pin." />
        <Toggle label="Easy catch" on={prefs.easy} onClick={t("easy")} hint="Bigger target when pulling thread by hand." />
        <Toggle label="Ghost picture" on={prefs.ghost} onClick={t("ghost")} hint="Faint original under the strings." />
        <Toggle label="Pin numbers" on={prefs.labels} onClick={t("labels")} hint="Off gives a bigger, quieter board." />
      </div>
    </div>
  );
}

function Play({ id, k, prefs, setPrefs }) {
  const { w, h } = useWindowSize();
  const land = w > h * 1.05 && w >= 700;
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [step, setStep] = useState(0);
  const [timeMs, setTimeMs] = useState(0);
  const [flow, setFlowS] = useState(false);
  const [done, setDone] = useState(false);
  const [showSet, setShowSet] = useState(false);
  const [toast, setToast] = useState("");
  const [sync, setSync] = useState(P.syncStatus(id));
  const [name, setName] = useState("");
  const hostRef = useRef(null);
  const layers = [useRef(null), useRef(null), useRef(null), useRef(null)];
  const eng = useRef(null);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const [size, setSize] = useState(0);

  useEffect(() => {
    let dead = false;
    P.open(id, k).then(async (r) => {
      if (dead) return;
      let ghost = null;
      if (r.thumb) {
        ghost = new Image();
        ghost.src = r.thumb;
        try { await ghost.decode(); } catch (e) { ghost = null; }
      }
      if (dead) return;
      setData({ ...r, ghost });
      setStep(r.meta.step);
      setTimeMs(r.meta.timeMs);
      setName(r.meta.name);
      setDone(r.meta.step >= r.meta.total);
      document.title = r.meta.name + " · String Art";
    }).catch((e) => { if (!dead) setErr(e.message || String(e)); });
    const off = P.onSync((sid, s) => { if (sid === id) setSync(s); });
    const flush = () => { if (document.visibilityState === "hidden") P.flush(id); };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      dead = true; off();
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
      P.flush(id);
      document.title = "String Art";
    };
  }, [id, k]);

  useEffect(() => {
    if (!data || !hostRef.current) return;
    const el = hostRef.current;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize(Math.max(200, Math.floor(Math.min(r.width, r.height) - 12)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [data]);

  useEffect(() => {
    if (!data || !size) return;
    if (!eng.current) {
      eng.current = createEngine({
        layers: layers.map((r) => r.current),
        meta: data.meta, seq: data.seq, ghost: data.ghost, prefs: prefsRef.current,
        onStep: (s, t) => { setStep(s); setTimeMs(t); P.saveProgress(id, s, t); if (s < data.meta.total) setDone(false); },
        onDone: () => { setDone(true); if (prefsRef.current.sound) Snd.chime(); },
        onFlow: setFlowS,
      });
    }
    eng.current.resize(size);
  }, [data, size]);

  useEffect(() => () => { if (eng.current) eng.current.destroy(); eng.current = null; }, []);
  useEffect(() => { if (eng.current) eng.current.setPrefs(prefs); Snd.setVolume(prefs.sound ? prefs.volume : 0); }, [prefs]);

  // Keyboard, for a tablet with a keyboard case: space lays a string, ⌫ undoes.
  useEffect(() => {
    const f = (e) => {
      if (!eng.current || e.target.tagName === "INPUT") return;
      if (e.key === " " || e.key === "ArrowRight") { e.preventDefault(); eng.current.place(); }
      else if (e.key === "Backspace" || e.key === "ArrowLeft") { e.preventDefault(); eng.current.undo(); }
      else if (e.key === "f") eng.current.setFlow(!flow);
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [flow]);

  const say = (t) => { setToast(t); setTimeout(() => setToast(""), 2200); };

  const share = async () => {
    const url = P.linkFor(data.meta);
    try {
      if (navigator.share) { await navigator.share({ title: name, text: `${name} — String Art`, url }); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(url); say("Link copied"); }
    catch (e) { prompt("Copy this link:", url); }
  };

  const saveImage = async () => {
    const c = document.createElement("canvas");
    renderBoard(c, 2048, data.meta, data.seq, eng.current ? eng.current.step : step, { labels: false });
    const blob = await new Promise((r) => c.toBlob(r, "image/png"));
    const file = new File([blob], (name || "string-art").replace(/[^\w-]+/g, "-") + ".png", { type: "image/png" });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  const doRename = () => {
    const n = prompt("Name this piece", name);
    if (n && n.trim()) { setName(n.trim()); P.rename(id, n.trim()); }
  };

  if (err) {
    return (
      <div style={{ maxWidth: 520, margin: "0 auto", padding: "60px 20px", textAlign: "center" }}>
        <div style={{ fontSize: 18, marginBottom: 10 }}>Couldn't open this piece</div>
        <div style={{ color: C.dim, lineHeight: 1.5 }}>{err}</div>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 22 }}>
          <button style={btn} onClick={() => location.reload()}>Try again</button>
          <button style={primary} onClick={() => { location.hash = ""; }}>Gallery</button>
        </div>
      </div>
    );
  }
  if (!data) return <div style={{ padding: 60, textAlign: "center", color: C.dim }}>Opening…</div>;

  const { meta, seq } = data;
  const total = meta.total;
  const pct = total ? (100 * step) / total : 0;
  const cur = step < total ? pinLabel(seq[step], meta.pins) : null;
  const next = step < total ? pinLabel(seq[step + 1], meta.pins) : null;
  const syncText = sync === "synced" ? "Saved · link works on any device" : sync === "syncing" ? "Saving…" : "Saved on this device";

  const panel = (
    <div style={{
      width: land ? 320 : "100%", flex: "none", boxSizing: "border-box", background: C.panel,
      borderLeft: land ? `1px solid ${C.line}` : "none", borderTop: land ? "none" : `1px solid ${C.line}`,
      padding: land ? "max(16px, env(safe-area-inset-top)) 16px 16px" : "12px 14px max(12px, env(safe-area-inset-bottom))",
      display: "flex", flexDirection: "column", gap: land ? 14 : 10, overflowY: land ? "auto" : "visible",
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button style={{ ...btn, minHeight: 38, padding: "6px 11px" }} onClick={() => { location.hash = ""; }}>‹</button>
        <button onClick={doRename} style={{ background: "none", border: "none", color: C.text, fontSize: 17, fontWeight: 700, padding: 0, cursor: "pointer", flex: 1, textAlign: "left", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontFamily: font }}>{name}</button>
        <button style={{ ...btn, minHeight: 38, padding: "6px 11px" }} onClick={() => setShowSet(true)} aria-label="Settings">⚙︎</button>
      </div>

      <div style={{ background: C.panel2, borderRadius: 14, padding: land ? "14px 14px" : "10px 12px", display: "flex", alignItems: "center", gap: 12 }}>
        {done ? (
          <div style={{ fontSize: 20, fontWeight: 700, color: C.good }}>Finished</div>
        ) : (
          <>
            <div style={{ fontSize: 12, color: C.dim, lineHeight: 1.2 }}>from<br /><span style={{ color: C.accent2, fontSize: land ? 20 : 17, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{cur}</span></div>
            <div style={{ color: C.dim, fontSize: 20 }}>→</div>
            <div style={{ fontSize: 12, color: C.dim, lineHeight: 1.2 }}>to<br /><span style={{ color: C.accent, fontSize: land ? 30 : 24, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{next}</span></div>
          </>
        )}
        <div style={{ marginLeft: "auto", textAlign: "right", fontSize: 12.5, color: C.dim, fontVariantNumeric: "tabular-nums" }}>
          <div style={{ color: C.text, fontSize: 15, fontWeight: 700 }}>{pct.toFixed(pct < 10 ? 1 : 0)}%</div>
          {fmtN(step)} / {fmtN(total)}<br />{fmtTime(timeMs)}
        </div>
      </div>
      <div style={{ height: 4, background: C.line, borderRadius: 2, overflow: "hidden", marginTop: land ? -6 : -4 }}>
        <div style={{ width: pct + "%", height: "100%", background: done ? C.good : C.accent, transition: "width .2s" }} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: land ? "1fr 1fr" : "repeat(4, 1fr)", gap: 8 }}>
        <button style={btn} onClick={() => eng.current && eng.current.undo()} disabled={step === 0}>↶ Undo</button>
        <button style={btn} onClick={() => eng.current && eng.current.place()} disabled={done}>+1 string</button>
        <button style={{ ...(flow ? primary : btn), gridColumn: land ? "1 / span 2" : "auto" }} onClick={() => eng.current && eng.current.setFlow(!flow)} disabled={done}>{flow ? "❚❚ Pause" : "▶ Flow"}</button>
        <button style={btn} onClick={() => setPrefs({ ...prefs, ghost: !prefs.ghost })}>{prefs.ghost ? "Hide ghost" : "Show ghost"}</button>
      </div>
      <Slider label="Flow speed" value={prefs.speed} min={1} max={40} step={1} onChange={(v) => setPrefs({ ...prefs, speed: v })} fmt={(v) => v + " / sec"} />

      {land && (
        <div style={{ color: C.dim, fontSize: 13, lineHeight: 1.5 }}>
          <b style={{ color: C.text }}>Pull:</b> touch the board and drag thread to the glowing pin. Keep going without lifting to wrap pin after pin.<br />
          <b style={{ color: C.text }}>Tap:</b> lays one string for you. <b style={{ color: C.text }}>Flow:</b> sit back and watch.
        </div>
      )}

      <div style={{ display: "flex", gap: 8, marginTop: land ? "auto" : 0 }}>
        <button style={{ ...btn, flex: 1 }} onClick={share}>Share link</button>
        <button style={{ ...btn, flex: 1 }} onClick={saveImage}>Save image</button>
      </div>
      <div style={{ fontSize: 12, color: sync === "synced" ? C.good : C.dim, textAlign: "center" }}>{syncText}</div>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: land ? "row" : "column", height: "100dvh", overflow: "hidden" }}>
      <div ref={hostRef} style={{ flex: 1, minHeight: 0, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", position: "relative", padding: land ? 6 : "max(6px, env(safe-area-inset-top)) 6px 6px" }}>
        <div style={{ position: "relative", width: size, height: size, borderRadius: 10, overflow: "hidden", boxShadow: "0 12px 50px rgba(0,0,0,.55)" }}>
          {layers.map((r, i) => (
            <canvas key={i} ref={r} style={{ position: "absolute", inset: 0, touchAction: "none", pointerEvents: i === 3 ? "auto" : "none" }} />
          ))}
        </div>
        {toast && <div style={{ position: "absolute", top: 20, left: "50%", transform: "translateX(-50%)", background: "#000c", padding: "8px 14px", borderRadius: 20, fontSize: 14 }}>{toast}</div>}
        {done && step >= total && (
          <div style={{ position: "absolute", bottom: 24, left: "50%", transform: "translateX(-50%)", background: "#000d", padding: "12px 18px", borderRadius: 16, textAlign: "center", fontSize: 15, border: `1px solid ${C.line}` }}>
            Finished — {fmtN(total)} strings in {fmtTime(timeMs)}.
          </div>
        )}
      </div>
      {panel}
      {showSet && <Settings prefs={prefs} setPrefs={setPrefs} onClose={() => setShowSet(false)} />}
    </div>
  );
}

// ===========================================================================
function App() {
  const [hash, setHash] = useState(location.hash);
  const [prefs, setPrefsS] = useState(P.loadPrefs);
  const setPrefs = useCallback((p) => { setPrefsS(p); P.savePrefs(p); }, []);
  useEffect(() => {
    const f = () => setHash(location.hash);
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  const m = /^#c=([\w-]+)\.([\w-]+)/.exec(hash);
  if (m) return <Play key={m[1]} id={m[1]} k={m[2]} prefs={prefs} setPrefs={setPrefs} />;
  if (hash === "#new") return <NewPiece />;
  return <Home />;
}

createRoot(document.getElementById("root")).render(<App />);
