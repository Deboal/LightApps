// Shared pieces: palette, artwork, small controls, presets, storage.
import React, { useState } from "react";
import { BY_ID, ratings, bst, CAP, teamCost } from "./engine.js";
import { ART, TYPE_C } from "./render.js";
import { moveFor } from "./moves.js";

export const C = {
  bg: "#0f1a12", panel: "#16241a", panel2: "#1d3023", line: "#2c4434", text: "#eef4ee", dim: "#9db3a3",
  accent: "#ffcb05", good: "#3ddc97", bad: "#ff6b5b", home: "#e5484d", away: "#3e8bff",
};
export { TYPE_C };
export const TYPES = Object.keys(TYPE_C);

export const PRESETS = [
  { name: "Indigo Legends", ids: [150, 151, 144, 145, 146, 149, 143] },
  { name: "Pallet Stars", ids: [3, 6, 9, 25, 18, 143, 131] },
  { name: "Pewter Rockslide", ids: [76, 95, 112, 142, 141, 139, 51] },
  { name: "Cerulean Tide", ids: [130, 131, 121, 134, 9, 55, 99] },
  { name: "Vermilion Volts", ids: [26, 135, 101, 82, 125, 145, 25] },
  { name: "Celadon Bloom", ids: [3, 71, 45, 103, 114, 47, 123] },
  { name: "Fuchsia Toxins", ids: [34, 31, 89, 110, 24, 49, 73] },
  { name: "Saffron Minds", ids: [65, 122, 97, 80, 124, 64, 96] },
  { name: "Cinnabar Blaze", ids: [59, 6, 38, 78, 126, 136, 146] },
  { name: "Lavender Haunt", ids: [94, 93, 92, 42, 105, 36, 39] },
  { name: "Kanto Brawlers", ids: [68, 106, 107, 57, 62, 128, 115] },
  { name: "Route 1 Rookies", ids: [16, 19, 10, 13, 129, 21, 27] },
  // drafted to the 3,500 salary cap by the same search the computer teams use (season.js)
  { name: "Capped: Heavy Line", ids: [87, 101, 106, 76, 130, 143, 45, 112, 65] },
  { name: "Capped: Deep Bench", ids: [106, 94, 73, 130, 149, 3, 46, 54, 112, 76] },
];

export const OFF_CALLS = [
  { k: "inside", label: "Inside run", hint: "RB up the middle" },
  { k: "outside", label: "Outside run", hint: "RB to the edge" },
  { k: "short", label: "Short pass", hint: "quick routes" },
  { k: "deep", label: "Deep pass", hint: "go / post / corner" },
];
export const DEF_CALLS = [
  { k: "base", label: "Base", hint: "man coverage" },
  { k: "blitz", label: "Blitz", hint: "LB rushes" },
  { k: "prevent", label: "Prevent", hint: "soft & deep" },
];

// storage is a convenience: everything works without it
export const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
export const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

export function Art({ id, size = 40, style }) {
  const p = BY_ID.get(id);
  const [ok, setOk] = useState(true);
  if (!ok) {
    return (
      <div style={{ width: size, height: size, borderRadius: "50%", background: TYPE_C[p.types[0]], display: "grid", placeItems: "center",
        fontSize: size * 0.3, fontWeight: 800, color: "#111", flex: "none", ...style }}>{p.name.slice(0, 3)}</div>
    );
  }
  return <img src={ART(id)} alt={p.name} width={size} height={size} onError={() => setOk(false)}
    style={{ objectFit: "contain", flex: "none", ...style }} loading="lazy" />;
}

export const TypeChip = ({ t }) => (
  <span style={{ background: TYPE_C[t], color: "#111", fontSize: 10, fontWeight: 700, padding: "1px 6px", borderRadius: 8, textTransform: "uppercase" }}>{t}</span>
);

export const btn = (bg = C.panel2, fg = C.text) => ({
  background: bg, color: fg, border: `1px solid ${C.line}`, borderRadius: 12, padding: "12px 14px", fontSize: 15, fontWeight: 700, cursor: "pointer",
});

export const Section = ({ title, children }) => (
  <div style={{ marginTop: 18 }}>
    <div style={{ fontSize: 12, color: C.dim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>{title}</div>
    {children}
  </div>
);

export const Chip = ({ on, onClick, children, disabled }) => (
  <button onClick={onClick} disabled={disabled} style={{ background: on ? C.accent : C.panel2, color: on ? "#111" : C.text, border: `1px solid ${on ? C.accent : C.line}`,
    borderRadius: 999, padding: "8px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer", opacity: disabled ? 0.45 : 1 }}>{children}</button>
);

export function Bar({ label, v, max = 130, color }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: C.dim }}>
      <span style={{ width: 34 }}>{label}</span>
      <div style={{ flex: 1, height: 6, background: "#0a120d", borderRadius: 3 }}>
        <div style={{ width: `${Math.min(100, (v / max) * 100)}%`, height: "100%", background: color, borderRadius: 3 }} />
      </div>
      <span style={{ width: 28, textAlign: "right", color: C.text }}>{v}</span>
    </div>
  );
}

/** How much of the cap a roster spends. */
export function CapMeter({ ids, capped }) {
  const total = teamCost(ids);
  const over = capped && total > CAP;
  return (
    <div style={{ fontSize: 12, color: over ? C.bad : C.dim }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <span>Salary {total.toLocaleString()}{capped ? ` / ${CAP.toLocaleString()} cap` : ""}{ids.length > 7 ? " · bench at half" : ""}</span>
        {over && <b>{(total - CAP).toLocaleString()} over</b>}
      </div>
      {capped && (
        <div style={{ height: 6, background: "#0a120d", borderRadius: 3, marginTop: 3 }}>
          <div style={{ width: `${Math.min(100, (total / CAP) * 100)}%`, height: "100%", background: over ? C.bad : total > CAP * 0.95 ? C.accent : C.good, borderRadius: 3 }} />
        </div>
      )}
    </div>
  );
}

export const MoveTag = ({ p }) => {
  const m = moveFor(p);
  return <span title={m.text} style={{ fontSize: 10, color: "#d6c3ff", border: "1px solid #5b4a8a", borderRadius: 8, padding: "0 5px" }}>✦ {m.name}</span>;
};

export const fmtClock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, Math.round(s)) % 60).padStart(2, "0")}`;
export const ord = (n) => ["", "1st", "2nd", "3rd", "4th"][n] || `${n}th`;

export function lineFor(s) {
  if (!s) return "—";
  const parts = [];
  if (s.pAtt) parts.push(`${s.pCmp}/${s.pAtt} ${s.pYds} yds${s.pTD ? ` ${s.pTD} TD` : ""}${s.int ? ` ${s.int} INT` : ""}`);
  if (s.rAtt) parts.push(`${s.rAtt} car ${s.rYds} yds${s.rTD ? ` ${s.rTD} TD` : ""}`);
  if (s.rec) parts.push(`${s.rec} rec ${s.recYds} yds${s.recTD ? ` ${s.recTD} TD` : ""}`);
  if (s.kr) parts.push(`${s.kr} ret ${s.krYds} yds${s.krTD ? ` ${s.krTD} TD` : ""}`);
  const d = [];
  if (s.tkl) d.push(`${s.tkl} tkl`);
  if (s.sack) d.push(`${s.sack} sack`);
  if (s.defInt) d.push(`${s.defInt} INT`);
  if (s.ff) d.push(`${s.ff} FF`);
  if (s.brk) d.push(`${s.brk} broken tkl`);
  if (s.moves) d.push(`${s.moves} move${s.moves > 1 ? "s" : ""}`);
  return [...parts, d.join(", ")].filter(Boolean).join(" · ") || (s.snaps ? `${s.snaps} snaps` : "did not play");
}

export { ratings };
