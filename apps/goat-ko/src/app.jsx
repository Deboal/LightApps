import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { FIGHTERS, BY_ID, ORDER, ladderFor, circuitsFor, rankAt, SECRET, SECRET_RANK, fmtHt } from "./roster.js";
import { Fight, DIFF } from "./engine.js";
import { W, H, draw, makeView, viewEvent, drawPortrait, drawFighter, geom } from "./render.js";
import { sfx, unlock, setMuted } from "./sound.js";
import { Brawl, BW, BH, drawBrawl, kitFor } from "./brawl.js";
import { Dash, DW, DH, drawDash } from "./dash.js";

// G.O.A.T. K.O. — sports legends in a boxing ring, seen from behind your own
// fighter. engine.js runs a fight, render.js draws it, roster.js is who they
// are and why their numbers are what they are. No backend: progress lives in
// localStorage on this phone.

const C = {
  bg: "#0b0a12", panel: "#16141f", panel2: "#1f1c2b", line: "#2f2a40", text: "#f3f0ff", dim: "#a49cbc",
  gold: "#ffd23f", red: "#ff5b4a", green: "#3ddc97", blue: "#5ac8fa",
};
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
const btn = (bg = C.panel2, fg = C.text) => ({ background: bg, color: fg, border: `1px solid ${C.line}`, borderRadius: 12, padding: "12px 16px", fontSize: 16, fontWeight: 800, cursor: "pointer" });
const STATS = [["pow", "POW"], ["spd", "SPD"], ["chin", "CHIN"], ["gas", "GAS"], ["iq", "IQ"]];

function App() {
  const [data, setData] = useState(() => load("goat:save", { muted: false, diff: "pro", career: {}, record: { w: 0, l: 0, ko: 0 } }));
  const [screen, setScreen] = useState("title");
  const [mode, setMode] = useState("career");
  const [me, setMe] = useState(null);
  const [foe, setFoe] = useState(null);
  const [fightKey, setFightKey] = useState(0);
  useEffect(() => save("goat:save", data), [data]);
  useEffect(() => setMuted(data.muted), [data.muted]);
  useEffect(() => { window.scrollTo(0, 0); }, [screen]); // a long ladder must not leave the next screen scrolled
  const patch = (p) => setData((d) => ({ ...d, ...p }));

  const career = me ? data.career[me] || { beaten: [], belts: 0 } : null;
  const ladder = me ? ladderFor(me) : [];
  const rankOf = (foeId) => (foeId === SECRET ? SECRET_RANK : mode === "career" ? rankAt(ladder.indexOf(foeId), ladder.length) : rankAt(Math.max(0, ORDER.indexOf(foeId)), ORDER.length));
  const isChamp = (id) => mode === "career" && id === ladder[ladder.length - 1];

  const onResult = (res) => {
    setData((d) => {
      const rec = { ...d.record };
      if (res.win) { rec.w++; if (res.how !== "DEC") rec.ko++; } else rec.l++;
      const next = { ...d, record: rec };
      if (foe === SECRET && res.win) next.unlocked = { ...(d.unlocked || {}), [SECRET]: true };
      if (mode === "career" && res.win && foe !== SECRET) {
        const c = d.career[me] || { beaten: [], belts: 0 };
        const beaten = c.beaten.includes(foe) ? c.beaten : [...c.beaten, foe];
        const champ = foe === ladder[ladder.length - 1];
        next.career = { ...d.career, [me]: { beaten: champ ? [] : beaten, belts: c.belts + (champ ? 1 : 0), lastChamp: champ } };
      }
      return next;
    });
  };

  if (screen === "howto") return <HowTo onBack={() => setScreen("title")} />;
  // ----- the side-on modes: Bolt is the test pilot ------------------------------------
  if (screen === "brawlPick") {
    return <Pick title="Brawl · Bolt vs…" exclude={PILOT} data={data} onBack={() => setScreen("title")} onPick={(id) => { unlock(); setFoe(id); setFightKey((k) => k + 1); setScreen("brawl"); }} />;
  }
  if (screen === "brawl") {
    const rank = foe === SECRET ? SECRET_RANK : rankAt(Math.max(0, ORDER.indexOf(foe)), ORDER.length);
    return <BrawlScreen key={fightKey} me={BY_ID[PILOT]} foe={BY_ID[foe]} rank={rank} diff={data.diff} muted={data.muted} onMute={() => patch({ muted: !data.muted })}
      onResult={(r) => setData((d) => { const b = d.brawl || { w: 0, l: 0, beaten: [] }; return { ...d, brawl: { w: b.w + (r.win ? 1 : 0), l: b.l + (r.win ? 0 : 1), beaten: r.win && !b.beaten.includes(foe) ? [...b.beaten, foe] : b.beaten } }; })}
      onRematch={() => setFightKey((k) => k + 1)} onExit={() => setScreen("brawlPick")} onMenu={() => setScreen("title")} />;
  }
  if (screen === "dash") {
    return <DashScreen key={fightKey} me={BY_ID[PILOT]} rivals={roster(data)} rec={data.dash || {}} muted={data.muted} onMute={() => patch({ muted: !data.muted })}
      onResult={(r) => setData((d) => { const o = d.dash || {}; return { ...d, dash: { best: Math.max(o.best || 0, r.metres), best100: r.best != null && (o.best100 == null || r.best < o.best100) ? r.best : o.best100, kos: (o.kos || 0) + r.kos, runs: (o.runs || 0) + 1 } }; })}
      onRetry={() => setFightKey((k) => k + 1)} onMenu={() => setScreen("title")} />;
  }
  if (screen === "pick") {
    return <Pick title={mode === "career" ? "Choose your legend" : "Exhibition · your fighter"} data={data}
      onBack={() => setScreen("title")} onPick={(id) => { setMe(id); setScreen(mode === "career" ? "ladder" : "pickFoe"); }} />;
  }
  if (screen === "pickFoe") {
    return <Pick title="Exhibition · opponent" exclude={me} data={data}
      onBack={() => setScreen("pick")} onPick={(id) => { setFoe(id); setScreen("vs"); }} />;
  }
  if (screen === "ladder") {
    return <Ladder me={me} career={career} ladder={ladder} unlocked={!!data.unlocked?.[SECRET]} onBack={() => setScreen("pick")}
      onFight={(id) => { setFoe(id); setScreen("vs"); }}
      onReset={() => patch({ career: { ...data.career, [me]: { beaten: [], belts: career.belts } } })} />;
  }
  if (screen === "vs") {
    return <Versus me={BY_ID[me]} foe={BY_ID[foe]} rank={rankOf(foe)} champ={isChamp(foe)} secret={foe === SECRET}
      onBack={() => setScreen(mode === "career" ? "ladder" : "pickFoe")}
      onFight={() => { unlock(); setFightKey((k) => k + 1); setScreen("fight"); }} />;
  }
  if (screen === "fight") {
    return <FightScreen key={fightKey} me={BY_ID[me]} foe={BY_ID[foe]} rank={rankOf(foe)} diff={data.diff} muted={data.muted} champ={isChamp(foe)} secret={foe === SECRET}
      onMute={() => patch({ muted: !data.muted })}
      onResult={onResult}
      onRematch={() => setFightKey((k) => k + 1)}
      onExit={() => setScreen(mode === "career" ? "ladder" : "pickFoe")}
      onMenu={() => setScreen("title")} />;
  }
  return <Title data={data} patch={patch} go={(m) => {
    unlock();
    if (m === "howto") setScreen("howto");
    else if (m === "brawl") setScreen("brawlPick");
    else if (m === "dash") { setFightKey((k) => k + 1); setScreen("dash"); }
    else { setMode(m); setScreen("pick"); }
  }} />;
}

// Who you play as in the side-on modes, for now.
const PILOT = "bolt";

// The ladder, plus the secret fighter once someone has beaten him.
const roster = (data) => (data.unlocked?.[SECRET] ? [...ORDER, SECRET] : ORDER);

// ----- small pieces ------------------------------------------------------------
function Portrait({ f, size = 56, mood = "normal", style }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current, dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = size * dpr; c.height = size * dpr;
    const ctx = c.getContext("2d"); ctx.scale(dpr, dpr);
    drawPortrait(ctx, f, size, size, 0, mood);
  }, [f, size, mood]);
  return <canvas ref={ref} style={{ width: size, height: size, borderRadius: 10, background: "linear-gradient(#2a2440,#15121f)", flex: "none", ...style }} />;
}

function StatBar({ label, v, color = C.gold, compare }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10, color: C.dim }}>
      <span style={{ width: 30, fontWeight: 800 }}>{label}</span>
      <div style={{ flex: 1, height: 6, background: "#000", borderRadius: 3, overflow: "hidden", position: "relative" }}>
        <div style={{ width: `${v * 10}%`, height: "100%", background: color }} />
        {compare != null && <div style={{ position: "absolute", left: `${compare * 10}%`, top: 0, bottom: 0, width: 2, background: "#fff" }} />}
      </div>
      <span style={{ width: 14, textAlign: "right", color: C.text, fontWeight: 700 }}>{v}</span>
    </div>
  );
}

function Header({ title, onBack, right }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "calc(env(safe-area-inset-top) + 12px) 14px 10px", position: "sticky", top: 0, background: C.bg, zIndex: 2 }}>
      {onBack && <button onClick={onBack} style={{ ...btn(), padding: "8px 12px", fontSize: 14 }}>‹ Back</button>}
      <div style={{ fontSize: 18, fontWeight: 900, flex: 1 }}>{title}</div>
      {right}
    </div>
  );
}

// ----- screens -------------------------------------------------------------------
const MODES = [["boxing", "🥊", "Boxing"], ["brawl", "👊", "Brawl"], ["dash", "⚡", "Dash"]];

function ModeCard({ blurb, pilot, controls, stat, cta, onGo }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 14, padding: 12, fontSize: 14, lineHeight: 1.4 }}>
        <div>{blurb}</div>
        <div style={{ color: C.gold, marginTop: 6 }}>{pilot}</div>
        <div style={{ color: C.dim, fontSize: 12, marginTop: 6 }}>{controls}</div>
        {stat && <div style={{ color: C.green, fontSize: 12, marginTop: 6, fontWeight: 800 }}>{stat}</div>}
      </div>
      <button style={{ ...btn(C.gold, "#1a1200"), fontSize: 20, padding: 16 }} onClick={onGo}>{cta}</button>
      <div style={{ fontSize: 11, color: C.dim, textAlign: "center" }}>Prototype mode · more fighters playable once Bolt feels right</div>
    </div>
  );
}

function Title({ data, patch, go }) {
  const r = data.record, gm = data.mode || "boxing";
  return (
    <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", padding: "calc(env(safe-area-inset-top) + 24px) 18px 24px", gap: 16, maxWidth: 520, margin: "0 auto" }}>
      <div style={{ textAlign: "center", marginTop: 12 }}>
        <div style={{ fontSize: 13, letterSpacing: 4, color: C.dim, fontWeight: 800 }}>SPORTS LEGENDS · ONE RING</div>
        <div style={{ fontSize: 54, fontWeight: 900, lineHeight: 1, margin: "8px 0", color: C.gold, textShadow: "0 4px 0 #a33, 0 0 30px #ffd23f55", fontStyle: "italic" }}>G.O.A.T.<br />K.O.</div>
      </div>
      <div style={{ display: "flex", justifyContent: "center", gap: 2, flexWrap: "wrap" }}>
        {roster(data).map((id) => <Portrait key={id} f={BY_ID[id]} size={38} mood={id === "jordan" ? "tongue" : id === SECRET ? "angry" : "grin"} />)}
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        {MODES.map(([k, icon, label]) => (
          <button key={k} onClick={() => patch({ mode: k })} style={{ ...btn(gm === k ? C.gold : C.panel2, gm === k ? "#1a1200" : C.text), flex: 1, padding: "10px 4px", fontSize: 15, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
            <span style={{ fontSize: 20 }}>{icon}</span>{label}
          </button>
        ))}
      </div>
      {gm === "boxing" && <>
        <button style={{ ...btn(C.gold, "#1a1200"), fontSize: 20, padding: 16 }} onClick={() => go("career")}>Career · climb the ladder</button>
        <button style={btn()} onClick={() => go("exhibition")}>Exhibition · any matchup</button>
        <button style={btn()} onClick={() => go("howto")}>How to fight</button>
      </>}
      {gm === "brawl" && <ModeCard
        blurb="Side-on, one-on-one, best of three. Reach comes from height and knockback from weight. The ball players throw the ball."
        pilot={`${BY_ID[PILOT].name} is the test pilot: ${kitFor(BY_ID[PILOT]).desc}`}
        controls="◀ ▶ walk · walk away to block · ▼ crouch-block · ▲ jump · Punch · Kick (▼+Kick sweeps) · Special · ★ Super when the meter's full"
        stat={data.brawl ? `Record ${data.brawl.w}–${data.brawl.l} · beaten ${data.brawl.beaten.length} of ${roster(data).length - 1}` : null}
        cta="Bolt vs… choose an opponent" onGo={() => go("brawl")} />}
      {gm === "dash" && <ModeCard
        blurb="A side-scrolling sprint with real distances. Jump hurdles, slide under whatever the roster is throwing, punch through legends in your lane. Three hearts."
        pilot="Grab ⚡ to fill Lightning: 1.8× speed and you smash through everything. Can you break 9.58 for a 100 m?"
        controls="JUMP · SLIDE (hold) · PUNCH · ⚡ — or tap the track to jump"
        stat={data.dash ? `Best ${data.dash.best} m · best 100 m ${data.dash.best100 != null ? data.dash.best100.toFixed(2) + " s" : "—"} · ${data.dash.kos} K.O.s` : null}
        cta="On your marks" onGo={() => go("dash")} />}
      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 14, padding: 12 }}>
        <div style={{ fontSize: 12, color: C.dim, fontWeight: 800, marginBottom: 8 }}>DIFFICULTY</div>
        <div style={{ display: "flex", gap: 6 }}>
          {Object.entries(DIFF).map(([k, d]) => (
            <button key={k} onClick={() => patch({ diff: k })} style={{ ...btn(data.diff === k ? C.gold : C.panel2, data.diff === k ? "#1a1200" : C.text), flex: 1, padding: "10px 4px", fontSize: 14 }}>{d.label}</button>
          ))}
        </div>
        <div style={{ fontSize: 12, color: C.dim, marginTop: 8 }}>
          {gm === "dash" ? "Dash is the same race on every setting." : gm === "brawl" ? (data.diff === "rookie" ? "The computer blocks less and rarely punishes a miss." : data.diff === "legend" ? "The computer blocks more and punishes every miss." : "The fight as designed.")
            : data.diff === "rookie" ? "Slower tells, softer punches, and arrows that show you which way to slip." : data.diff === "legend" ? "Faster tells and harder punches. No arrows." : "The fight as designed."}
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, fontSize: 14 }}>
          <input type="checkbox" checked={!data.muted} onChange={() => patch({ muted: !data.muted })} /> Sound
        </label>
      </div>
      <div style={{ textAlign: "center", color: C.dim, fontSize: 13 }}>Record {r.w}–{r.l} · {r.ko} by knockout</div>
      <div style={{ textAlign: "center", color: "#5d5672", fontSize: 11 }}>A fan-made arcade parody. Not affiliated with or endorsed by any athlete or league. Build {typeof __BUILD_ID__ !== "undefined" ? __BUILD_ID__ : "dev"}</div>
    </div>
  );
}

function FighterCard({ f, onClick, belts }) {
  return (
    <button onClick={onClick} style={{ display: "flex", gap: 12, textAlign: "left", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 14, padding: 10, color: C.text, cursor: "pointer", width: "100%" }}>
      <Portrait f={f} size={72} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
          <div style={{ fontSize: 17, fontWeight: 900 }}>{f.name}</div>
          {belts > 0 && <div style={{ fontSize: 12, color: C.gold }}>{"🏆".repeat(Math.min(belts, 5))}</div>}
        </div>
        <div style={{ fontSize: 12, color: C.dim }}>{f.sport} · {fmtHt(f.ht)}, {f.wt} lb · “{f.nick}”</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: 10, rowGap: 2, marginTop: 6 }}>
          {STATS.map(([k, l]) => <StatBar key={k} label={l} v={f[k]} />)}
        </div>
        <div style={{ fontSize: 11, color: C.gold, marginTop: 6 }}>★ {f.star} · <span style={{ color: C.blue }}>{f.perk.name}:</span> <span style={{ color: C.dim }}>{f.perk.desc}</span></div>
      </div>
    </button>
  );
}

const TABS = [["all", "All"], ["sports", "Sports"], ["tv", "TV & characters"]];

function Pick({ title, onBack, onPick, exclude, data }) {
  const [tab, setTab] = useState("all");
  const ids = roster(data).filter((id) => id !== exclude && (tab === "all" || (BY_ID[id].cat || "sports") === tab));
  return (
    <div style={{ maxWidth: 560, margin: "0 auto", paddingBottom: 30 }}>
      <Header title={title} onBack={onBack} />
      <div style={{ display: "flex", gap: 6, padding: "0 12px 10px" }}>
        {TABS.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} style={{ ...btn(tab === k ? C.gold : C.panel2, tab === k ? "#1a1200" : C.text), flex: 1, padding: "8px 4px", fontSize: 13 }}>{l}</button>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "0 12px" }}>
        {ids.map((id) => (
          <FighterCard key={id} f={BY_ID[id]} belts={data.career[id]?.belts || 0} onClick={() => onPick(id)} />
        ))}
      </div>
    </div>
  );
}

function Ladder({ me, career, ladder, unlocked, onBack, onFight, onReset }) {
  const circuits = circuitsFor(ladder.length);
  const secretOpen = me !== SECRET && career.belts > 0;
  const f = BY_ID[me];
  const next = ladder.find((id) => !career.beaten.includes(id));
  return (
    <div style={{ maxWidth: 560, margin: "0 auto", paddingBottom: 30 }}>
      <Header title="Career" onBack={onBack} right={career.beaten.length > 0 && <button onClick={onReset} style={{ ...btn(), padding: "6px 10px", fontSize: 12 }}>Restart</button>} />
      <div style={{ display: "flex", gap: 12, alignItems: "center", padding: "0 14px 12px" }}>
        <Portrait f={f} size={64} mood="grin" />
        <div>
          <div style={{ fontSize: 20, fontWeight: 900 }}>{f.name}</div>
          <div style={{ fontSize: 13, color: C.dim }}>{career.beaten.length}/{ladder.length} beaten · {career.belts} title{career.belts === 1 ? "" : "s"} {"🏆".repeat(Math.min(career.belts, 5))}</div>
          {career.lastChamp && career.beaten.length === 0 && <div style={{ fontSize: 13, color: C.gold, fontWeight: 800 }}>Reigning G.O.A.T. — defend it from the bottom.</div>}
        </div>
      </div>
      {circuits.map((c) => (
        <div key={c.name} style={{ padding: "0 12px 10px" }}>
          <div style={{ fontSize: 12, letterSpacing: 2, color: C.gold, fontWeight: 900, margin: "6px 4px" }}>{c.name.toUpperCase()}</div>
          {ladder.slice(c.from, c.to + 1).map((id) => {
            const o = BY_ID[id], done = career.beaten.includes(id), isNext = id === next;
            return (
              <div key={id} style={{ display: "flex", alignItems: "center", gap: 10, padding: 8, marginBottom: 6, borderRadius: 12, background: isNext ? C.panel2 : C.panel, border: `1px solid ${isNext ? C.gold : C.line}`, opacity: !done && !isNext ? 0.55 : 1 }}>
                <Portrait f={o} size={48} mood={done ? "hurt" : "normal"} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 900 }}>{o.name} {done && <span style={{ color: C.green }}>✓</span>}</div>
                  <div style={{ fontSize: 12, color: C.dim }}>{o.sport} · {fmtHt(o.ht)}, {o.wt} lb</div>
                </div>
                {(isNext || done) && <button onClick={() => onFight(id)} style={{ ...btn(isNext ? C.gold : C.panel2, isNext ? "#1a1200" : C.text), padding: "10px 14px" }}>{isNext ? "Fight" : "Rematch"}</button>}
              </div>
            );
          })}
        </div>
      ))}
      {me !== SECRET && (
        <div style={{ padding: "0 12px 10px" }}>
          <div style={{ fontSize: 12, letterSpacing: 2, color: C.red, fontWeight: 900, margin: "6px 4px" }}>SECRET BOUT</div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: 8, borderRadius: 12, background: secretOpen ? "#2a1015" : C.panel, border: `1px solid ${secretOpen ? C.red : C.line}`, opacity: secretOpen ? 1 : 0.5 }}>
            <Portrait f={BY_ID[SECRET]} size={48} mood={unlocked ? "angry" : "secret"} />
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 900 }}>{unlocked ? BY_ID[SECRET].name : "???"}</div>
              <div style={{ fontSize: 12, color: C.dim }}>{secretOpen ? "Someone has been waiting for the champion." : "Win the G.O.A.T. title to find out."}</div>
            </div>
            {secretOpen && <button onClick={() => onFight(SECRET)} style={{ ...btn(C.red, "#fff"), padding: "10px 14px" }}>Fight</button>}
          </div>
        </div>
      )}
    </div>
  );
}

function TaleOfTape({ me, foe }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current, dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = 320, h = 250;
    c.width = w * dpr; c.height = h * dpr;
    const ctx = c.getContext("2d"); ctx.scale(dpr, dpr);
    const G1 = geom(me), G2 = geom(foe);
    const s = 215 / Math.max(G1.Hb, G2.Hb);
    ctx.save(); ctx.scale(s, s);
    const ground = (h - 14) / s;
    const P = (G, face) => ({ gl: { x: -G.sw * 0.6, y: G.r * 0.7, s: 1 }, gr: { x: G.sw * 0.6, y: G.r * 0.7, s: 1 }, lean: 0, crouch: 0, tilt: 0, lift: 0, rot: 0, scale: 1, face, flash: false, prop: null, shrug: 0 });
    drawFighter(ctx, me, G1, P(G1, "grin"), (w * 0.27) / s, ground, 0);
    drawFighter(ctx, foe, G2, P(G2, "angry"), (w * 0.73) / s, ground, 0);
    ctx.restore();
    ctx.strokeStyle = "#ffffff22"; ctx.lineWidth = 1;
    for (let ft = 4; ft <= 7; ft++) {
      const y = h - 14 - 236 * Math.pow((ft * 12) / 78, 0.95) * s; // same height curve as geom()
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      ctx.fillStyle = "#ffffff55"; ctx.font = "700 9px system-ui"; ctx.fillText(`${ft}'`, 2, y - 2);
    }
  }, [me, foe]);
  return <canvas ref={ref} style={{ width: 320, height: 250, display: "block", margin: "0 auto" }} />;
}

function Versus({ me, foe, rank, champ, secret, onBack, onFight }) {
  return (
    <div style={{ maxWidth: 520, margin: "0 auto", paddingBottom: 30 }}>
      <Header title={secret ? "⚠ A challenger appears" : champ ? "🏆 Title fight" : "Tale of the tape"} onBack={onBack} />
      <div style={{ display: "flex", justifyContent: "space-between", padding: "0 18px", fontWeight: 900 }}>
        <div>{me.name}</div><div style={{ color: C.red }}>VS</div><div style={{ textAlign: "right" }}>{foe.name}</div>
      </div>
      <TaleOfTape me={me} foe={foe} />
      <div style={{ margin: "8px 12px", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 14, padding: 12 }}>
        <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
          <tbody>
            {[["Height", fmtHt(me.ht), fmtHt(foe.ht)], ["Weight", `${me.wt} lb`, `${foe.wt} lb`], ...STATS.map(([k, l]) => [l, me[k], foe[k]])].map(([l, a, b]) => (
              <tr key={l}>
                <td style={{ padding: "3px 0", fontWeight: 800, width: "35%", color: typeof a === "number" && a > b ? C.green : C.text }}>{a}</td>
                <td style={{ textAlign: "center", color: C.dim, fontSize: 11, fontWeight: 800 }}>{l}</td>
                <td style={{ textAlign: "right", fontWeight: 800, width: "35%", color: typeof b === "number" && b > a ? C.red : C.text }}>{b}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ fontSize: 12, color: C.dim, marginTop: 8 }}>{foe.why}</div>
      </div>
      <div style={{ margin: "8px 12px", display: "flex", gap: 10, alignItems: "flex-start" }}>
        <Portrait f={foe} size={52} mood="angry" />
        <div style={{ background: "#fff", color: "#111", borderRadius: 14, padding: "10px 12px", fontWeight: 800, fontSize: 15, position: "relative" }}>“{foe.intro}”</div>
      </div>
      <div style={{ margin: "8px 12px", background: "#1b2a22", border: "1px solid #2e4a3a", borderRadius: 14, padding: 12, fontSize: 14 }}>
        <div style={{ fontSize: 11, fontWeight: 900, color: C.green, letterSpacing: 1, marginBottom: 4 }}>POPS IN YOUR CORNER</div>
        {foe.tip}
      </div>
      <div style={{ padding: "8px 12px" }}>
        <button style={{ ...btn(C.red, "#fff"), width: "100%", fontSize: 22, padding: 16 }} onClick={onFight}>FIGHT!</button>
        <div style={{ textAlign: "center", fontSize: 11, color: C.dim, marginTop: 6 }}>{secret ? "Secret bout · the only real boxer in the building" : `Difficulty ${Math.round(rank * 10 / 8)} / 10`}</div>
      </div>
    </div>
  );
}

function HowTo({ onBack }) {
  const row = (a, b) => <div style={{ display: "flex", gap: 10, padding: "6px 0", borderBottom: `1px solid ${C.line}` }}><div style={{ width: 110, fontWeight: 900, color: C.gold, flex: "none" }}>{a}</div><div style={{ color: C.text, fontSize: 14 }}>{b}</div></div>;
  return (
    <div style={{ maxWidth: 560, margin: "0 auto", paddingBottom: 40 }}>
      <Header title="How to fight" onBack={onBack} />
      <div style={{ padding: "0 16px", fontSize: 14, lineHeight: 1.45 }}>
        <p style={{ color: C.dim }}>You're the one in front, seen from behind. Your legend's real build sets how hard you hit, how fast your hands are, how much you can take and how long you can keep going.</p>
        {row("Watch the tell", "Every punch winds up first: a glove pulls back, an arm goes up. Slip it, and they're wide open.")}
        {row("◀ ▶ Dodge", "Slips a punch. Hooks come from the side the glove is pulled back on — dodge AWAY from it. Jabs, uppercuts and overheads: either way.")}
        {row("▼ Block", "Hold it. Stops jabs and hooks (you still take a little). Uppercuts, overheads and charges go right through.")}
        {row("Punch", "Head or body, left or right. A guard held high blocks head shots — go to the body. Guard low? Go upstairs. Hands together means wait.")}
        {row("The opening", "After they miss, they're open: hit them now for full damage. The first clean shot earns a ★.")}
        {row("Counter", "Their eye flashes ✦ near the end of a jab or hook. Punch right then to stop it cold and earn a ★.")}
        {row("Taunts", "Shrugs, hot dogs, poses — they're openings. Punish them for a ★. Let them finish and something bad happens.")}
        {row("★ Star punch", "Spends every star you have; damage scales with how many. It can still be blocked by a full guard — throw it when they're open.")}
        {row("Gas", "Getting hit or punching into a guard drains it. Empty, you can't punch until you get your wind back — dodging helps.")}
        {row("Knockdowns", "Down three times in a round is a TKO. When you're down, tap any button as fast as you can to beat the count.")}
        {row("Keyboard", "← → dodge · ↓ block · A/S head L/R · Z/X body L/R · Space star")}
        <p style={{ color: C.dim, marginTop: 14 }}>Ratings come from each legend's listed height and weight and what they were known for — Shaq hits like a truck and moves like one; Bolt's tells are the fastest you'll see, but he fades by round three. Tap a fighter on the select screen for the reasoning.</p>
      </div>
    </div>
  );
}

// ----- the fight ----------------------------------------------------------------------
const KEYS = { ArrowLeft: "dodgeL", ArrowRight: "dodgeR", a: "headL", s: "headR", z: "bodyL", x: "bodyR", " ": "star", Enter: "star" };

function FightScreen({ me, foe, rank, diff, muted, champ, secret, onMute, onResult, onRematch, onExit, onMenu }) {
  const canvasRef = useRef(null), wrapRef = useRef(null), starRef = useRef(null), punchRefs = useRef([]);
  const fightRef = useRef(null), viewRef = useRef(null);
  const [phase, setPhase] = useState("intro");
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const reported = useRef(false);
  if (!fightRef.current) {
    fightRef.current = new Fight(me, foe, { rank, diff, seed: (Math.random() * 2 ** 31) | 0 });
    viewRef.current = makeView();
  }
  const fight = fightRef.current;
  const hints = DIFF[diff].hints || me.perk.id === "vision";

  const press = (a) => { unlock(); if (!pausedRef.current) fight.input(a); };

  useEffect(() => { pausedRef.current = paused; }, [paused]);

  // canvas sizing
  useEffect(() => {
    const fit = () => {
      const wr = wrapRef.current, c = canvasRef.current;
      if (!wr || !c) return;
      const bw = wr.clientWidth, bh = wr.clientHeight;
      const s = Math.min(bw / W, bh / H);
      const cw = Math.floor(W * s), ch = Math.floor(H * s);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.style.width = cw + "px"; c.style.height = ch + "px";
      c.width = Math.floor(cw * dpr); c.height = Math.floor(ch * dpr);
      c._scale = s * dpr;
    };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);

  // the loop
  useEffect(() => {
    let raf, last = performance.now(), acc = 0, lastPhase = null;
    const STEP = 1000 / 120;
    const frame = (now) => {
      const dt = Math.min(100, now - last); last = now;
      const view = viewRef.current;
      if (!pausedRef.current) {
        acc += dt;
        while (acc >= STEP) { fight.step(STEP); acc -= STEP; }
      }
      for (const e of fight.events) {
        viewEvent(view, e, fight);
        sound(e, fight);
      }
      fight.events.length = 0;
      const c = canvasRef.current;
      if (c && c._scale) {
        const ctx = c.getContext("2d");
        ctx.setTransform(c._scale, 0, 0, c._scale, 0, 0);
        draw(ctx, fight, view, now, pausedRef.current ? 0 : dt, { hints });
      }
      // controls reflect what you can do right now
      const p = fight.p;
      if (starRef.current) {
        starRef.current.style.opacity = p.stars > 0 && !p.gassed ? 1 : 0.35;
        starRef.current.firstChild.textContent = p.stars > 0 ? "★".repeat(p.stars) : "★";
      }
      for (const el of punchRefs.current) if (el) el.style.opacity = p.gassed ? 0.4 : 1;
      if (fight.phase !== lastPhase) { lastPhase = fight.phase; setPhase(fight.phase); }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const vis = () => { if (document.hidden && fight.phase === "fight") setPaused(true); };
    document.addEventListener("visibilitychange", vis);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("visibilitychange", vis); };
  }, []);

  // keyboard
  useEffect(() => {
    const down = (e) => {
      if (e.repeat) return;
      if (e.key === "ArrowDown") { press("blockOn"); e.preventDefault(); return; }
      if (e.key === "Escape" || e.key === "p") { setPaused((v) => !v); return; }
      const a = KEYS[e.key] || KEYS[e.key.toLowerCase?.()];
      if (a) { press(a); e.preventDefault(); }
    };
    const up = (e) => { if (e.key === "ArrowDown") press("blockOff"); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);

  useEffect(() => {
    if (phase === "over" && !reported.current) { reported.current = true; onResult(fight.result); }
  }, [phase]);

  const pad = (a, label, sub, bg, opts = {}) => (
    <button
      ref={opts.ref}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); press(a === "block" ? "blockOn" : a); if (navigator.vibrate && a !== "block") navigator.vibrate(8); }}
      onPointerUp={() => a === "block" && press("blockOff")}
      onPointerCancel={() => a === "block" && press("blockOff")}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        background: bg, color: "#fff", border: "none", borderRadius: 14, fontWeight: 900, fontSize: 17,
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1,
        touchAction: "none", userSelect: "none", WebkitUserSelect: "none", boxShadow: "inset 0 -4px 0 #0005", ...opts.style,
      }}>
      <span>{label}</span>{sub && <span style={{ fontSize: 10, opacity: 0.8, fontWeight: 700 }}>{sub}</span>}
    </button>
  );

  const s = fight.stats;
  return (
    <div style={{ height: "100dvh", display: "flex", flexDirection: "column", background: "#000", overflow: "hidden", userSelect: "none", WebkitUserSelect: "none", touchAction: "manipulation" }}>
      <div ref={wrapRef} style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", position: "relative", paddingTop: "env(safe-area-inset-top)" }}>
        <canvas ref={canvasRef} style={{ display: "block" }} />
        <button onClick={() => setPaused(true)} style={{ position: "absolute", top: "calc(env(safe-area-inset-top) + 64px)", right: 8, ...btn("#000a"), padding: "6px 10px", fontSize: 13 }}>II</button>
        {paused && (
          <Overlay>
            <div style={{ fontSize: 28, fontWeight: 900 }}>Paused</div>
            <button style={{ ...btn(C.gold, "#1a1200"), width: "100%" }} onClick={() => setPaused(false)}>Resume</button>
            <button style={{ ...btn(), width: "100%" }} onClick={onMute}>{muted ? "Sound on" : "Sound off"}</button>
            <button style={{ ...btn(), width: "100%" }} onClick={onExit}>Quit fight</button>
          </Overlay>
        )}
        {phase === "break" && (
          <Overlay>
            <div style={{ fontSize: 13, color: C.dim, fontWeight: 800, letterSpacing: 2 }}>END OF ROUND {fight.round}</div>
            <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
              <Portrait f={me} size={56} mood="grit" />
              <div style={{ fontSize: 26, fontWeight: 900 }}>{Math.round(fight.p.hp)} – {Math.round(fight.o.hp)}</div>
              <Portrait f={foe} size={56} mood={fight.o.hp < 50 ? "hurt" : "angry"} />
            </div>
            <div style={{ fontSize: 13, color: C.dim }}>Landed {s.pLanded}/{s.pThrown} · took {s.oLanded} · {s.counters} counters · {s.dodges} slips</div>
            <div style={{ background: "#1b2a22", border: "1px solid #2e4a3a", borderRadius: 12, padding: 10, fontSize: 14, textAlign: "left" }}>
              <div style={{ fontSize: 11, fontWeight: 900, color: C.green, letterSpacing: 1 }}>POPS</div>
              {cornerTalk(fight)}
            </div>
            <button style={{ ...btn(C.gold, "#1a1200"), width: "100%", fontSize: 20 }} onClick={() => { unlock(); fight.nextRound(); }}>Round {fight.round + 1} →</button>
          </Overlay>
        )}
        {phase === "over" && (
          <Overlay>
            <Result fight={fight} me={me} foe={foe} champ={champ} secret={secret} />
            <button style={{ ...btn(C.gold, "#1a1200"), width: "100%" }} onClick={onExit}>{fight.result.win ? "Continue" : "Back"}</button>
            <button style={{ ...btn(), width: "100%" }} onClick={onRematch}>Rematch</button>
            <button style={{ ...btn(), width: "100%" }} onClick={onMenu}>Main menu</button>
          </Overlay>
        )}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 0.9fr 1fr", gridTemplateRows: "58px 62px 62px", gap: 6, padding: "8px 8px calc(env(safe-area-inset-bottom) + 10px)", background: "#0b0a12" }}>
        {pad("dodgeL", "◀ DODGE", null, "#2a5a8a")}
        {pad("block", "▼ BLOCK", "hold", "#4a4a5a")}
        {pad("dodgeR", "DODGE ▶", null, "#2a5a8a")}
        {pad("headL", "L HEAD", "jab", "#b0303a", { ref: (el) => (punchRefs.current[0] = el) })}
        {pad("star", "★", me.star, "linear-gradient(#e0a800,#a06d00)", { ref: starRef, style: { gridRow: "2 / span 2", gridColumn: 2, fontSize: 26, color: "#1a1200" } })}
        {pad("headR", "R HEAD", "jab", "#b0303a", { ref: (el) => (punchRefs.current[1] = el) })}
        {pad("bodyL", "L BODY", "hook", "#7a2430", { ref: (el) => (punchRefs.current[2] = el) })}
        {pad("bodyR", "R BODY", "hook", "#7a2430", { ref: (el) => (punchRefs.current[3] = el) })}
      </div>
    </div>
  );
}

// ----- the side-on modes ----------------------------------------------------------------
// One loop for both: step at 120 Hz, play the events, draw, and size the canvas
// to the space above the controls.
function useGame(game, LW, LH, draw, onEvent, pausedRef, onPhase) {
  const canvasRef = useRef(null), wrapRef = useRef(null);
  useEffect(() => {
    const fit = () => {
      const wr = wrapRef.current, c = canvasRef.current;
      if (!wr || !c) return;
      const s = Math.min(wr.clientWidth / LW, wr.clientHeight / LH);
      const cw = Math.floor(LW * s), ch = Math.floor(LH * s), dpr = Math.min(2, window.devicePixelRatio || 1);
      c.style.width = cw + "px"; c.style.height = ch + "px";
      c.width = Math.floor(cw * dpr); c.height = Math.floor(ch * dpr); c._scale = s * dpr;
    };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    let raf, last = performance.now(), acc = 0, lastPhase = null;
    const STEP = 1000 / 120;
    const frame = (now) => {
      const dt = Math.min(100, now - last); last = now;
      if (!pausedRef.current) { acc += dt; while (acc >= STEP) { game.step(STEP); acc -= STEP; } }
      for (const e of game.events) onEvent(e);
      game.events.length = 0;
      const c = canvasRef.current;
      if (c && c._scale) { const ctx = c.getContext("2d"); ctx.setTransform(c._scale, 0, 0, c._scale, 0, 0); draw(ctx, game, now); }
      if (game.phase !== lastPhase) { lastPhase = game.phase; onPhase(game.phase); }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return { canvasRef, wrapRef };
}

// A button that reports press and release, for things you hold.
function Pad({ label, sub, bg, onDown, onUp, style, padRef }) {
  return (
    <button ref={padRef}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); unlock(); onDown?.(); if (navigator.vibrate) navigator.vibrate(6); }}
      onPointerUp={() => onUp?.()} onPointerCancel={() => onUp?.()} onContextMenu={(e) => e.preventDefault()}
      style={{ background: bg, color: "#fff", border: "none", borderRadius: 14, fontWeight: 900, fontSize: 16, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1, touchAction: "none", userSelect: "none", WebkitUserSelect: "none", boxShadow: "inset 0 -4px 0 #0005", padding: 0, minHeight: 0, ...style }}>
      <span>{label}</span>{sub && <span style={{ fontSize: 9, opacity: 0.85, fontWeight: 700 }}>{sub}</span>}
    </button>
  );
}

function usePause(game) {
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  useEffect(() => { pausedRef.current = paused; }, [paused]);
  useEffect(() => {
    const vis = () => { if (document.hidden && game.phase !== "over") setPaused(true); };
    document.addEventListener("visibilitychange", vis);
    return () => document.removeEventListener("visibilitychange", vis);
  }, []);
  return [paused, setPaused, pausedRef];
}

const BRAWL_KEYS = { ArrowLeft: "left", ArrowRight: "right", ArrowDown: "down" };
const BRAWL_TAP = { ArrowUp: "up", z: "punch", x: "kick", c: "special", v: "super", " ": "super" };

function BrawlScreen({ me, foe, rank, diff, muted, onMute, onResult, onRematch, onExit, onMenu }) {
  const gameRef = useRef(null);
  if (!gameRef.current) gameRef.current = new Brawl(me, foe, { rank, diff, seed: (Math.random() * 2 ** 31) | 0 });
  const g = gameRef.current;
  const [phase, setPhase] = useState(g.phase);
  const [paused, setPaused, pausedRef] = usePause(g);
  const superRef = useRef(null);
  const reported = useRef(false);
  const { canvasRef, wrapRef } = useGame(g, BW, BH, (ctx, game, now) => {
    drawBrawl(ctx, game, now);
    if (superRef.current) superRef.current.style.opacity = game.p.meter >= 100 ? 1 : 0.35;
  }, brawlSound, pausedRef, setPhase);
  useEffect(() => {
    const down = (e) => {
      if (e.repeat) return;
      if (e.key === "Escape" || e.key === "p") { setPaused((v) => !v); return; }
      const h = BRAWL_KEYS[e.key], t = BRAWL_TAP[e.key] || BRAWL_TAP[e.key.toLowerCase?.()];
      if (h) { g.hold(h, true); e.preventDefault(); } else if (t) { g.press(t); e.preventDefault(); }
    };
    const up = (e) => { const h = BRAWL_KEYS[e.key]; if (h) g.hold(h, false); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);
  useEffect(() => { if (phase === "over" && !reported.current) { reported.current = true; onResult(g.result); } }, [phase]);
  const kit = g.p.kit;
  const hold = (h) => ({ onDown: () => g.hold(h, true), onUp: () => g.hold(h, false) });
  const tap = (t) => ({ onDown: () => g.press(t) });
  return (
    <div style={{ height: "100dvh", display: "flex", flexDirection: "column", background: "#000", overflow: "hidden", userSelect: "none", WebkitUserSelect: "none", touchAction: "manipulation" }}>
      <div ref={wrapRef} style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "flex-end", justifyContent: "center", position: "relative", paddingTop: "env(safe-area-inset-top)", background: "linear-gradient(#0b0a12, #1b1540)" }}>
        <canvas ref={canvasRef} style={{ display: "block" }} />
        <button onClick={() => setPaused(true)} style={{ position: "absolute", top: "calc(env(safe-area-inset-top) + 6px)", right: 6, ...btn("#000a"), padding: "4px 9px", fontSize: 12 }}>II</button>
        {paused && <Overlay>
          <div style={{ fontSize: 28, fontWeight: 900 }}>Paused</div>
          <button style={{ ...btn(C.gold, "#1a1200"), width: "100%" }} onClick={() => setPaused(false)}>Resume</button>
          <button style={{ ...btn(), width: "100%" }} onClick={onMute}>{muted ? "Sound on" : "Sound off"}</button>
          <button style={{ ...btn(), width: "100%" }} onClick={onExit}>Quit fight</button>
        </Overlay>}
        {phase === "over" && <Overlay>
          <div style={{ fontSize: 30, fontWeight: 900, color: g.result.win ? C.gold : C.red }}>{g.result.win ? "YOU WIN!" : "YOU LOSE"}</div>
          <div style={{ fontSize: 14, color: C.dim }}>Rounds {g.result.wins}–{g.result.losses}</div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <Portrait f={foe} size={56} mood={g.result.win ? "ko" : "grin"} />
            <div style={{ background: "#fff", color: "#111", borderRadius: 12, padding: "8px 10px", fontWeight: 800, fontSize: 14 }}>“{g.result.win ? foe.lose : foe.win}”</div>
          </div>
          <button style={{ ...btn(C.gold, "#1a1200"), width: "100%" }} onClick={onRematch}>Rematch</button>
          <button style={{ ...btn(), width: "100%" }} onClick={onExit}>New opponent</button>
          <button style={{ ...btn(), width: "100%" }} onClick={onMenu}>Main menu</button>
        </Overlay>}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr) 10px repeat(2, 1.15fr)", gridTemplateRows: "60px 60px", gap: 6, padding: "8px 8px calc(env(safe-area-inset-bottom) + 10px)", background: "#0b0a12" }}>
        <div />
        <Pad label="▲" sub="jump" bg="#2a5a8a" {...tap("up")} />
        <div />
        <div style={{ gridRow: "1 / span 2", gridColumn: 4 }} />
        <Pad label="PUNCH" bg="#b0303a" {...tap("punch")} style={{ gridColumn: 5, gridRow: 1 }} />
        <Pad label="KICK" bg="#7a2430" {...tap("kick")} style={{ gridColumn: 6, gridRow: 1 }} />
        <Pad label="◀" bg="#2a3e5a" {...hold("left")} style={{ gridColumn: 1, gridRow: 2, fontSize: 22 }} />
        <Pad label="▼" sub="crouch" bg="#4a4a5a" {...hold("down")} style={{ gridColumn: 2, gridRow: 2 }} />
        <Pad label="▶" bg="#2a3e5a" {...hold("right")} style={{ gridColumn: 3, gridRow: 2, fontSize: 22 }} />
        <Pad label="SPECIAL" sub={kit.special.name} bg="#2a6a4a" {...tap("special")} style={{ gridColumn: 5, gridRow: 2 }} />
        <Pad label="★ SUPER" sub={kit.super.name} bg="linear-gradient(#e0a800,#a06d00)" padRef={superRef} {...tap("super")} style={{ gridColumn: 6, gridRow: 2, color: "#1a1200" }} />
      </div>
    </div>
  );
}

function brawlSound(e) {
  switch (e.k) {
    case "bell": sfx.bell(true); break;
    case "fight": sfx.crowd(false); break;
    case "hit": if (e.big) sfx.star(); else sfx.punch(e.dmg > 5); if (!e.mine && navigator.vibrate) navigator.vibrate(e.big ? 60 : 25); break;
    case "block": sfx.block(); break;
    case "swing": case "jump": case "throw": sfx.whoosh(); break;
    case "special": sfx.charge(); break;
    case "super": sfx.flash(); sfx.charge(); break;
    case "thud": sfx.hurt(true); break;
    case "ko": sfx.crowd(true); sfx.bell(false); break;
    case "time": sfx.bell(false); break;
    case "nope": sfx.nope(); break;
    case "over": if (e.win) sfx.fanfare(); else sfx.boo(); break;
    default: break;
  }
}

const DASH_TAP = { ArrowUp: "jump", " ": "jump", x: "punch", z: "bolt", c: "bolt" };

function DashScreen({ me, rivals, rec, muted, onMute, onResult, onRetry, onMenu }) {
  const gameRef = useRef(null);
  if (!gameRef.current) gameRef.current = new Dash(me, { seed: (Math.random() * 2 ** 31) | 0, rivals });
  const g = gameRef.current;
  const [phase, setPhase] = useState(g.phase);
  const [paused, setPaused, pausedRef] = usePause(g);
  const boltRef = useRef(null);
  const reported = useRef(false);
  const { canvasRef, wrapRef } = useGame(g, DW, DH, (ctx, game, now) => {
    drawDash(ctx, game, now);
    if (boltRef.current) boltRef.current.style.opacity = game.meter >= 100 ? 1 : 0.35;
  }, dashSound, pausedRef, setPhase);
  useEffect(() => {
    const down = (e) => {
      if (e.repeat) return;
      if (e.key === "Escape" || e.key === "p") { setPaused((v) => !v); return; }
      if (e.key === "ArrowDown") { g.hold("duck", true); e.preventDefault(); return; }
      const t = DASH_TAP[e.key] || DASH_TAP[e.key.toLowerCase?.()];
      if (t) { unlock(); g.press(t); e.preventDefault(); }
    };
    const up = (e) => { if (e.key === "ArrowDown") g.hold("duck", false); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);
  useEffect(() => { if (phase === "over" && !reported.current) { reported.current = true; onResult(g.result); } }, [phase]);
  const r = g.result;
  const newBest = r && r.metres > (rec.best || 0);
  const newPB = r && r.best != null && (rec.best100 == null || r.best < rec.best100);
  return (
    <div style={{ height: "100dvh", display: "flex", flexDirection: "column", background: "#000", overflow: "hidden", userSelect: "none", WebkitUserSelect: "none", touchAction: "manipulation" }}>
      <div ref={wrapRef} onPointerDown={(e) => { if (e.target === canvasRef.current) { unlock(); g.press("jump"); } }}
        style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "flex-end", justifyContent: "center", position: "relative", paddingTop: "env(safe-area-inset-top)", background: "linear-gradient(#05070f, #0a0f26)" }}>
        <canvas ref={canvasRef} style={{ display: "block", touchAction: "none" }} />
        <button onClick={() => setPaused(true)} style={{ position: "absolute", top: "calc(env(safe-area-inset-top) + 6px)", right: 6, ...btn("#000a"), padding: "4px 9px", fontSize: 12 }}>II</button>
        {paused && <Overlay>
          <div style={{ fontSize: 28, fontWeight: 900 }}>Paused</div>
          <button style={{ ...btn(C.gold, "#1a1200"), width: "100%" }} onClick={() => setPaused(false)}>Resume</button>
          <button style={{ ...btn(), width: "100%" }} onClick={onMute}>{muted ? "Sound on" : "Sound off"}</button>
          <button style={{ ...btn(), width: "100%" }} onClick={onMenu}>Quit run</button>
        </Overlay>}
        {phase === "over" && r && <Overlay>
          <div style={{ fontSize: 13, color: C.dim, fontWeight: 800, letterSpacing: 2 }}>OUT OF HEARTS</div>
          <div style={{ fontSize: 40, fontWeight: 900, color: C.gold }}>{r.metres} m</div>
          {newBest && <div style={{ color: C.green, fontWeight: 900 }}>New best distance!</div>}
          <div style={{ fontSize: 14 }}>Best 100 m: <b style={{ color: r.best != null && r.best < 9.58 ? C.gold : C.text }}>{r.best != null ? `${r.best.toFixed(2)} s` : "—"}</b>{newPB && <span style={{ color: C.green }}> · personal best</span>}</div>
          <div style={{ fontSize: 13, color: C.dim }}>{r.kos} legends knocked out of your lane · {r.splits.length ? `splits ${r.splits.map((x) => x.toFixed(1)).join(" / ")}` : "no full 100 m"}</div>
          <div style={{ fontSize: 12, color: C.dim }}>{r.best != null && r.best < 9.58 ? "Faster than 9.58. Even he's impressed." : "The record is 9.58. Lightning is worth about two seconds a hundred — save it for a clean stretch."}</div>
          <button style={{ ...btn(C.gold, "#1a1200"), width: "100%" }} onClick={onRetry}>Run again</button>
          <button style={{ ...btn(), width: "100%" }} onClick={onMenu}>Main menu</button>
        </Overlay>}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr 10px 1.2fr 1fr", gridTemplateRows: "78px", gap: 6, padding: "8px 8px calc(env(safe-area-inset-bottom) + 10px)", background: "#0b0a12" }}>
        <Pad label="SLIDE" sub="hold" bg="#4a4a5a" onDown={() => g.hold("duck", true)} onUp={() => g.hold("duck", false)} />
        <Pad label="JUMP" bg="#2a5a8a" onDown={() => g.press("jump")} style={{ fontSize: 20 }} />
        <div />
        <Pad label="PUNCH" bg="#b0303a" onDown={() => g.press("punch")} style={{ fontSize: 20 }} />
        <Pad label="⚡" sub="Lightning" bg="linear-gradient(#e0a800,#a06d00)" padRef={boltRef} onDown={() => g.press("bolt")} style={{ fontSize: 24, color: "#1a1200" }} />
      </div>
    </div>
  );
}

function dashSound(e) {
  switch (e.k) {
    case "go": sfx.bell(true); break;
    case "jump": case "swing": sfx.whoosh(); break;
    case "hit": if (e.big) sfx.star(); else sfx.punch(true); break;
    case "hurt": sfx.hurt(true); if (navigator.vibrate) navigator.vibrate(70); break;
    case "zap": sfx.starGain(); break;
    case "heart": sfx.starGain(); break;
    case "deflect": sfx.block(); break;
    case "smash": sfx.punch(true); break;
    case "super": sfx.flash(); sfx.charge(); break;
    case "split": sfx.count(); break;
    case "record": sfx.fanfare(); sfx.crowd(true); break;
    case "nope": sfx.nope(); break;
    case "over": sfx.boo(); break;
    default: break;
  }
}

function Overlay({ children }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "#000c", display: "flex", alignItems: "safe center", justifyContent: "center", padding: "calc(env(safe-area-inset-top) + 14px) 14px calc(env(safe-area-inset-bottom) + 14px)", zIndex: 5, overflowY: "auto" }}>
      <div style={{ width: "100%", maxWidth: 360, margin: "auto 0", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 18, padding: 18, display: "flex", flexDirection: "column", alignItems: "center", gap: 10, textAlign: "center", color: C.text }}>
        {children}
      </div>
    </div>
  );
}

function Result({ fight, me, foe, champ, secret }) {
  const r = fight.result, s = fight.stats;
  const how = r.how === "KO" ? "by knockout" : r.how === "TKO" ? "by technical knockout" : "on the judges' cards";
  const clock = Math.max(0, 180 - Math.ceil(r.clock / 1000));
  return (
    <>
      {r.win && champ && <div style={{ fontSize: 40 }}>🏆</div>}
      <div style={{ fontSize: 30, fontWeight: 900, color: r.win ? C.gold : C.red }}>{r.win ? (secret ? "IRON BROKEN!" : champ ? "THE G.O.A.T.!" : "YOU WIN!") : "YOU LOSE"}</div>
      <div style={{ fontSize: 14, color: C.dim }}>
        {r.win ? me.name : foe.name} wins {how}{r.how !== "DEC" ? ` · round ${r.round}, ${Math.floor(clock / 60)}:${String(clock % 60).padStart(2, "0")}` : ""}
      </div>
      {r.cards && <div style={{ fontSize: 13 }}>Judges: {r.cards.map((c) => (c ? "✓" : "✗")).join("  ")}{r.cards.filter(Boolean).length === 0 ? " — hometown cooking?" : ""}</div>}
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <Portrait f={foe} size={56} mood={r.win ? "ko" : "grin"} />
        <div style={{ background: "#fff", color: "#111", borderRadius: 12, padding: "8px 10px", fontWeight: 800, fontSize: 14 }}>“{r.win ? foe.lose : foe.win}”</div>
      </div>
      <div style={{ fontSize: 13, color: C.dim }}>Landed {s.pLanded}/{s.pThrown} · {s.counters} counters · {s.starsUsed} star punches · {s.dodges} slips · best run {s.bestCombo}</div>
      {r.win && secret && <div style={{ fontSize: 13, color: C.gold }}>{foe.name} is unlocked. Pick him on the select screen.</div>}
      {r.win && champ && <div style={{ fontSize: 13, color: C.gold }}>{me.name} takes the belt. A new name appears at the bottom of the ladder… </div>}
    </>
  );
}

function cornerTalk(fight) {
  const s = fight.stats, p = fight.p, foe = fight.foe;
  if (s.dodges < 3 && s.oLanded > 3) return "You're standing there like a statue. Watch the gloves — when one pulls back, MOVE.";
  if (s.counters === 0 && fight.round === 1) return "Their eye flashes right before the punch lands. Hit 'em right then and you'll steal a star.";
  if (s.pThrown > 0 && s.pLanded / s.pThrown < 0.4) return "You're punching gloves. Look where the guard is and go the other way — or wait for them to miss.";
  if (p.hp < 40) return "You're hurt. Stay patient, slip and counter. Don't trade with this one.";
  if (foe.gas <= 4) return `${foe.short.charAt(0) + foe.short.slice(1).toLowerCase()} is breathing hard. Keep moving and the late rounds are yours.`;
  return foe.tip;
}

function sound(e, fight) {
  switch (e.k) {
    case "bell": sfx.bell(e.start); if (!e.start) sfx.crowd(false); break;
    case "land": if (e.star) { sfx.star(); sfx.crowd(true); } else sfx.punch(e.dmg > 6); break;
    case "counter": sfx.crowd(false); break;
    case "hit": sfx.hurt(e.big); if (navigator.vibrate) navigator.vibrate(e.big ? 80 : 35); break;
    case "blocked": case "blockHit": sfx.block(); break;
    case "dodge": sfx.whoosh(); break;
    case "whiff": sfx.miss(); break;
    case "tell": sfx.tell(); if (fight.foe.id === "serena") sfx.grunt(); break;
    case "flash": sfx.flash(); break;
    case "star": sfx.starGain(); break;
    case "starPunch": sfx.charge(); break;
    case "down": sfx.crowd(true); break;
    case "count": sfx.count(); break;
    case "mash": sfx.mash(); break;
    case "nope": case "tired": sfx.nope(); break;
    case "over": if (e.win) sfx.fanfare(); else sfx.boo(); break;
    case "shaken": sfx.hurt(false); break;
    case "clock": sfx.count(); sfx.count(); break;
    case "overruled": sfx.block(); break;
    case "roar": sfx.grunt(); break;
    default: break;
  }
}

createRoot(document.getElementById("root")).render(<App />);
