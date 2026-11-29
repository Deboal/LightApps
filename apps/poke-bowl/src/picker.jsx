// Team builder: 7–10 Pokémon, with the cap meter and each one's signature move.
import React, { useMemo, useState } from "react";
import { DEX } from "./dex.js";
import { BY_ID, makeTeam, OFF_ROLES, DEF_ROLES, ROSTER_MIN, ROSTER_MAX, CAP, bst, price, teamCost } from "./engine.js";
import { moveFor } from "./moves.js";
import { C, TYPES, PRESETS, Art, TypeChip, btn, CapMeter, MoveTag, ratings } from "./ui.jsx";

export function Picker({ team, side, capped, onDone, onCancel, title }) {
  const [name, setName] = useState(team.name);
  const [ids, setIds] = useState(team.ids);
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [sort, setSort] = useState("dex");
  const [open, setOpen] = useState(null);
  const total = teamCost(ids);
  const list = useMemo(() => {
    let l = DEX.filter((p) => (!q || p.name.toLowerCase().includes(q.toLowerCase()) || String(p.id) === q || moveFor(p).name.toLowerCase().includes(q.toLowerCase())) && (!type || p.types.includes(type)));
    const key = { spe: (p) => -p.spe, atk: (p) => -p.atk, tgh: (p) => -(p.def + p.hp), spa: (p) => -p.spa, spd: (p) => -p.spd, tot: (p) => -price(p), cheap: (p) => price(p) }[sort];
    if (key) l = l.slice().sort((a, b) => key(a) - key(b));
    return l;
  }, [q, type, sort]);
  const full = ids.length >= ROSTER_MAX;
  const ok = ids.length >= ROSTER_MIN && (!capped || total <= CAP);
  const t = ids.length >= ROSTER_MIN ? makeTeam(name, ids) : null;
  const toggle = (id) => setIds(ids.includes(id) ? ids.filter((x) => x !== id) : full ? ids : [...ids, id]);
  const room = capped ? CAP - total : Infinity;
  const random = () => {
    const n = ids.slice();
    const pool = DEX.map((p) => p.id).filter((id) => !n.includes(id));
    let guard = 0;
    while (n.length < 7 && guard++ < 500) {
      const id = pool[Math.floor(Math.random() * pool.length)];
      if (n.includes(id)) continue;
      // keep a capped random team legal: leave room for the picks still to come
      const left = CAP - teamCost(n) - price(BY_ID.get(id));
      if (capped && left < (6 - n.length) * 330) continue;
      n.push(id);
    }
    setIds(n);
  };
  const roleOf = (i) => (t ? `${OFF_ROLES[t.off.indexOf(i)] || "—"}/${DEF_ROLES[t.def.indexOf(i)] || "—"}` : "");
  const sel = { background: C.panel, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10, padding: 8 };

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "calc(env(safe-area-inset-top) + 12px) 16px 120px" }}>
      {title && <div style={{ fontSize: 12, color: C.dim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 6 }}>{title}</div>}
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24}
          style={{ flex: 1, minWidth: 0, background: C.panel, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10, padding: 10, fontSize: 18, fontWeight: 800 }} />
        <button onClick={onCancel} style={{ ...btn(), padding: "10px 12px" }}>Cancel</button>
      </div>

      <div style={{ display: "flex", gap: 6, overflowX: "auto", margin: "10px 0", paddingBottom: 4 }}>
        {PRESETS.map((p) => {
          const over = capped && teamCost(p.ids) > CAP;
          return (
            <button key={p.name} onClick={() => { setName(p.name.replace(/^Capped: /, "")); setIds(p.ids); }}
              style={{ ...btn(), padding: "6px 10px", fontSize: 12, flex: "none", opacity: over ? 0.55 : 1 }}>
              {p.name}<span style={{ color: over ? C.bad : C.dim, fontWeight: 500 }}> · {teamCost(p.ids).toLocaleString()}</span>
            </button>
          );
        })}
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 14, padding: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: C.dim, marginBottom: 6, gap: 6 }}>
          <span>Roster {ids.length} · 7 start, up to 3 on the bench</span>
          <span style={{ flex: "none" }}>
            <button onClick={random} style={{ ...btn(), padding: "4px 8px", fontSize: 12 }}>Random</button>{" "}
            <button onClick={() => setIds([])} style={{ ...btn(), padding: "4px 8px", fontSize: 12 }}>Clear</button>
          </span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 4 }}>
          {[...Array(ROSTER_MAX)].map((_, i) => {
            const id = ids[i];
            return (
              <div key={i} onClick={() => id && toggle(id)} style={{ background: i < 7 ? C.panel2 : "#18261c", border: i < 7 ? "none" : `1px dashed ${C.line}`, borderRadius: 10, minHeight: 66, textAlign: "center", padding: 2, cursor: id ? "pointer" : "default" }}>
                {id ? <>
                  <Art id={id} size={38} />
                  <div style={{ fontSize: 9, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{BY_ID.get(id).name}</div>
                  {t && <div style={{ fontSize: 9, color: roleOf(i) === "—/—" ? C.dim : C.accent }}>{roleOf(i) === "—/—" ? "bench" : roleOf(i)}</div>}
                </> : <div style={{ color: C.line, fontSize: 22, lineHeight: "60px" }}>{i < 7 ? "+" : "bench"}</div>}
              </div>
            );
          })}
        </div>
        <div style={{ marginTop: 8 }}><CapMeter ids={ids} capped={capped} /></div>
        {t && <div style={{ fontSize: 11, color: C.dim, marginTop: 4 }}>Kicker: {t.pks[t.K].name} (highest Sp. Atk). Tired starters rotate out for bench players who fit the spot.</div>}
      </div>

      <div style={{ display: "flex", gap: 6, margin: "10px 0" }}>
        <input placeholder="Search name, # or move" value={q} onChange={(e) => setQ(e.target.value)}
          style={{ flex: 1, minWidth: 0, background: C.panel, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10, padding: 10, fontSize: 15 }} />
        <select value={type} onChange={(e) => setType(e.target.value)} style={sel}>
          <option value="">All types</option>
          {TYPES.map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} style={sel}>
          <option value="dex">Dex #</option><option value="tot">Price ↓</option><option value="cheap">Price ↑</option><option value="spe">SPD</option><option value="atk">PWR</option>
          <option value="tgh">TGH</option><option value="spa">ARM</option><option value="spd">AWR</option>
        </select>
      </div>

      <div>
        {list.map((p) => {
          const on = ids.includes(p.id), r = ratings(p), cost = price(p), afford = on || (ids.length >= 7 ? cost / 2 : cost) <= room;
          const m = moveFor(p);
          return (
            <div key={p.id} style={{ marginBottom: 4, background: on ? "#2a3d1e" : C.panel, border: `1px solid ${on ? C.accent : C.line}`, borderRadius: 10, opacity: !on && (full || !afford) ? 0.5 : 1 }}>
              <div onClick={() => toggle(p.id)} style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px 8px", cursor: "pointer" }}>
                <Art id={p.id} size={44} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 800 }}>{p.name}</span>
                    <span style={{ color: C.dim, fontSize: 11 }}>#{p.id} · {p.w} kg</span>
                    {p.types.map((x) => <TypeChip key={x} t={x} />)}
                    <span title={`base-stat total ${bst(p)}`} style={{ marginLeft: "auto", fontSize: 11, color: afford ? C.accent : C.bad, fontWeight: 700 }}>${cost}</span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", fontSize: 11, color: C.dim, marginTop: 2 }}>
                    {Object.entries(r).map(([k, v]) => <span key={k}>{k} <b style={{ color: C.text }}>{v}</b></span>)}
                  </div>
                </div>
              </div>
              <div onClick={() => setOpen(open === p.id ? null : p.id)} style={{ padding: "0 8px 6px 60px", fontSize: 11, color: "#d6c3ff", cursor: "pointer" }}>
                ✦ {m.name}{open === p.id ? <span style={{ color: C.dim }}> — {m.text}</span> : <span style={{ color: C.dim }}> (tap for effect)</span>}
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ position: "fixed", left: 0, right: 0, bottom: 0, padding: "10px 16px calc(env(safe-area-inset-bottom) + 10px)", background: "linear-gradient(transparent, #0f1a12 30%)" }}>
        <button disabled={!ok} onClick={() => onDone({ name: name.trim() || (side ? "Away" : "Home"), ids })}
          style={{ ...btn(ok ? C.accent : C.panel2, ok ? "#111" : C.dim), width: "100%", maxWidth: 528, display: "block", margin: "0 auto", fontSize: 17 }}>
          {ids.length < ROSTER_MIN ? `Pick ${ROSTER_MIN - ids.length} more` : capped && total > CAP ? `${(total - CAP).toLocaleString()} over the cap` : "Done"}
        </button>
      </div>
    </div>
  );
}

export { MoveTag };
