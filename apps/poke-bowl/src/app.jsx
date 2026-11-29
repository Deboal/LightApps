import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { DEX } from "./dex.js";
import {
  BY_ID, W, MID, QLEN, Game, makeTeam, teamGrades, ratings, aiOffense, aiDefense, simSeries, pickWeather,
  WEATHER, OFF_ROLES, DEF_ROLES, ROLE_NAME, fgChance, Play,
} from "./engine.js";

// Poké Bowl — 7-on-7 football played by the original 151, every number from
// their base stats. The engine is in engine.js; this file draws it and lets you
// pick the teams and call the plays.

const C = {
  bg: "#0f1a12", panel: "#16241a", panel2: "#1d3023", line: "#2c4434", text: "#eef4ee", dim: "#9db3a3",
  accent: "#ffcb05", good: "#3ddc97", bad: "#ff6b5b", home: "#e5484d", away: "#3e8bff",
};
const TYPE_C = {
  normal: "#A8A77A", fire: "#EE8130", water: "#6390F0", electric: "#F7D02C", grass: "#7AC74C", ice: "#96D9D6",
  fighting: "#C22E28", poison: "#A33EA1", ground: "#E2BF65", flying: "#A98FF3", psychic: "#F95587", bug: "#A6B91A",
  rock: "#B6A136", ghost: "#735797", dragon: "#6F35FC", dark: "#705746", steel: "#B7B7CE", fairy: "#D685AD",
};
const TYPES = Object.keys(TYPE_C);

const PRESETS = [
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
];

const OFF_CALLS = [
  { k: "inside", label: "Inside run", hint: "RB up the middle" },
  { k: "outside", label: "Outside run", hint: "RB to the edge" },
  { k: "short", label: "Short pass", hint: "quick routes" },
  { k: "deep", label: "Deep pass", hint: "go / post / corner" },
];
const DEF_CALLS = [
  { k: "base", label: "Base", hint: "man coverage" },
  { k: "blitz", label: "Blitz", hint: "LB rushes" },
  { k: "prevent", label: "Prevent", hint: "soft & deep" },
];

// ---------------------------------------------------------------------------
// storage (a convenience: everything works without it)
// ---------------------------------------------------------------------------
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

// ---------------------------------------------------------------------------
// artwork: borrowed from pokemon-guess-who on the same site; tokens if missing
// ---------------------------------------------------------------------------
const ART = (id) => `../pokemon-guess-who/assets/art/${id}.webp`;
const imgCache = new Map();
function sprite(id) {
  let im = imgCache.get(id);
  if (!im) { im = new Image(); im.src = ART(id); imgCache.set(id, im); }
  return im.complete && im.naturalWidth > 0 ? im : null;
}

function Art({ id, size = 40, style }) {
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

const TypeChip = ({ t }) => (
  <span style={{ background: TYPE_C[t], color: "#111", fontSize: 10, fontWeight: 700, padding: "1px 6px", borderRadius: 8, textTransform: "uppercase" }}>{t}</span>
);

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
function App() {
  const [teams, setTeams] = useState(() => load("pb:teams", [
    { name: PRESETS[3].name, ids: PRESETS[3].ids },
    { name: PRESETS[4].name, ids: PRESETS[4].ids },
  ]));
  const [weather, setWeather] = useState(() => load("pb:weather", "random"));
  const [mode, setMode] = useState(() => load("pb:mode", "coach0"));
  const [screen, setScreen] = useState("setup");
  const [picking, setPicking] = useState(null);
  const [game, setGame] = useState(null);

  useEffect(() => save("pb:teams", teams), [teams]);
  useEffect(() => save("pb:weather", weather), [weather]);
  useEffect(() => save("pb:mode", mode), [mode]);

  const built = useMemo(() => [makeTeam(teams[0].name, teams[0].ids, C.home), makeTeam(teams[1].name, teams[1].ids, C.away)], [teams]);

  const kickoff = () => {
    const w = weather === "random" ? pickWeather(Math.random) : weather;
    setGame(new Game(built[0], built[1], { weather: w, seed: (Math.random() * 2 ** 31) | 0 }));
    setScreen("game");
  };

  if (picking !== null) {
    return <Picker team={teams[picking]} side={picking} onDone={(t) => { const n = teams.slice(); n[picking] = t; setTeams(n); setPicking(null); }}
      onCancel={() => setPicking(null)} />;
  }
  if (screen === "game" && game) {
    return <GameScreen game={game} mode={mode} onExit={() => setScreen("setup")} onRematch={kickoff} />;
  }
  return <Setup teams={teams} built={built} weather={weather} setWeather={setWeather} mode={mode} setMode={setMode}
    onPick={setPicking} onKickoff={kickoff} swap={() => setTeams([teams[1], teams[0]])} />;
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------
const btn = (bg = C.panel2, fg = C.text) => ({
  background: bg, color: fg, border: `1px solid ${C.line}`, borderRadius: 12, padding: "12px 14px", fontSize: 15, fontWeight: 700, cursor: "pointer",
});

function Bar({ label, v, max = 130, color }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: C.dim }}>
      <span style={{ width: 30 }}>{label}</span>
      <div style={{ flex: 1, height: 6, background: "#0a120d", borderRadius: 3 }}>
        <div style={{ width: `${Math.min(100, (v / max) * 100)}%`, height: "100%", background: color, borderRadius: 3 }} />
      </div>
      <span style={{ width: 24, textAlign: "right", color: C.text }}>{v}</span>
    </div>
  );
}

function TeamCard({ t, built, side, onPick }) {
  const g = teamGrades(built);
  const color = side === 0 ? C.home : C.away;
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderLeft: `4px solid ${color}`, borderRadius: 14, padding: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ fontSize: 11, color: C.dim, textTransform: "uppercase", letterSpacing: 1 }}>{side === 0 ? "Home" : "Away"}</div>
          <div style={{ fontSize: 18, fontWeight: 800 }}>{t.name}</div>
        </div>
        <button style={{ ...btn(), padding: "8px 12px", fontSize: 13 }} onClick={onPick}>Edit team</button>
      </div>
      <div style={{ display: "flex", gap: 2, margin: "8px 0", overflowX: "auto" }}>
        {built.ids.map((id, i) => (
          <div key={i} style={{ textAlign: "center", width: 46, flex: "none" }}>
            <Art id={id} size={42} />
            <div style={{ fontSize: 9, color: C.dim }}>{OFF_ROLES[built.off.indexOf(i)]}/{DEF_ROLES[built.def.indexOf(i)]}</div>
          </div>
        ))}
      </div>
      <Bar label="Pass" v={g.pass} color={color} />
      <Bar label="Run" v={g.run} color={color} />
      <Bar label="Def" v={g.def} color={color} />
    </div>
  );
}

function Setup({ teams, built, weather, setWeather, mode, setMode, onPick, onKickoff, swap }) {
  const [odds, setOdds] = useState(null);
  const [showRules, setShowRules] = useState(false);
  const run = async () => {
    setOdds({ running: true, w: 0, l: 0, t: 0, n: 0, pf: 0, pa: 0 });
    const res = await simSeries(built[0], built[1], 200, weather, (p) => setOdds({ running: true, ...p }));
    setOdds({ running: false, ...res });
  };
  useEffect(() => setOdds(null), [teams, weather]);
  const wx = weather === "random" ? null : WEATHER[weather];
  return (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "calc(env(safe-area-inset-top) + 16px) 16px 40px" }}>
      <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: -0.5 }}>🏈 Poké Bowl</div>
      <div style={{ color: C.dim, fontSize: 14, marginBottom: 14 }}>7-on-7 football with the original 151. Speed, Attack, Defense, HP, type matchups and weight decide every snap.</div>

      <TeamCard t={teams[0]} built={built[0]} side={0} onPick={() => onPick(0)} />
      <div style={{ textAlign: "center", margin: "6px 0" }}>
        <button onClick={swap} style={{ ...btn(C.bg, C.dim), padding: "4px 12px", fontSize: 12 }}>⇅ swap sides</button>
      </div>
      <TeamCard t={teams[1]} built={built[1]} side={1} onPick={() => onPick(1)} />

      <Section title="Weather">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {["random", ...Object.keys(WEATHER)].map((k) => (
            <Chip key={k} on={weather === k} onClick={() => setWeather(k)}>{k === "random" ? "🎲 Random" : WEATHER[k].name}</Chip>
          ))}
        </div>
        <div style={{ color: C.dim, fontSize: 12, marginTop: 6 }}>{wx ? wx.note : "Picked at kickoff."}</div>
      </Section>

      <Section title="Who calls the plays">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          <Chip on={mode === "coach0"} onClick={() => setMode("coach0")}>I coach {teams[0].name}</Chip>
          <Chip on={mode === "coach1"} onClick={() => setMode("coach1")}>I coach {teams[1].name}</Chip>
          <Chip on={mode === "watch"} onClick={() => setMode("watch")}>Just watch</Chip>
        </div>
      </Section>

      <button onClick={onKickoff} style={{ ...btn(C.accent, "#111"), width: "100%", marginTop: 16, fontSize: 18, padding: 16 }}>Kick off</button>

      <Section title="Who wins?">
        <button onClick={run} disabled={odds && odds.running} style={{ ...btn(), width: "100%" }}>
          {odds && odds.running ? `Simulating… ${odds.n}/200` : "Simulate 200 games"}
        </button>
        {odds && odds.n > 0 && (
          <div style={{ marginTop: 10 }}>
            <div style={{ display: "flex", height: 26, borderRadius: 8, overflow: "hidden", fontSize: 12, fontWeight: 800 }}>
              <div style={{ width: `${(odds.w / odds.n) * 100}%`, background: C.home, display: "grid", placeItems: "center" }}>{Math.round((odds.w / odds.n) * 100)}%</div>
              {odds.t > 0 && <div style={{ width: `${(odds.t / odds.n) * 100}%`, background: "#555" }} />}
              <div style={{ width: `${(odds.l / odds.n) * 100}%`, background: C.away, display: "grid", placeItems: "center" }}>{100 - Math.round((odds.w / odds.n) * 100) - Math.round((odds.t / odds.n) * 100)}%</div>
            </div>
            <div style={{ color: C.dim, fontSize: 12, marginTop: 6 }}>
              {teams[0].name} {odds.w}–{odds.l}{odds.t ? `–${odds.t}` : ""} · average score {(odds.pf / odds.n).toFixed(1)}–{(odds.pa / odds.n).toFixed(1)}
              {weather === "random" ? " · random weather each game" : ` · ${WEATHER[weather].name}`}
            </div>
          </div>
        )}
      </Section>

      <Section title={<span onClick={() => setShowRules(!showRules)} style={{ cursor: "pointer" }}>How the stats play {showRules ? "▾" : "▸"}</span>}>
        {showRules && <Rules />}
      </Section>
    </div>
  );
}

function Rules() {
  const row = (a, b) => <div style={{ display: "flex", gap: 8, padding: "4px 0", borderBottom: `1px solid ${C.line}` }}><b style={{ width: 70, flex: "none" }}>{a}</b><span style={{ color: C.dim }}>{b}</span></div>;
  return (
    <div style={{ fontSize: 13 }}>
      {row("SPD", "Speed → top speed and acceleration. 15 Speed runs ~6 yd/s, 150 runs ~10.")}
      {row("PWR", "Attack → tackling, breaking tackles, rushing the passer.")}
      {row("TGH", "(Defense + HP) ÷ 2 → blocking and absorbing hits.")}
      {row("ARM", "Sp. Atk → throw speed and accuracy, field goals and punts.")}
      {row("AWR", "Sp. Def → coverage, catching, how fast a defender reads the play and how good its pursuit angle is.")}
      {row("STA", "HP → stamina. Everyone plays both ways; tired players lose speed and power.")}
      {row("Weight", "Scales every collision. Snorlax (460 kg) moves people; Gastly (0.1 kg) does not.")}
      {row("Types", "Every tackle uses the tackler's best type against the ball carrier's. A blocker whose type can't touch the rusher's (Normal on Ghost, Electric on Ground) can't hold it: Gengar slips through Snorlax.")}
      {row("Size", "Drawn from canon height (Onix is huge, Diglett tiny) but every body takes the same space on the field: height is a look, not a stat.")}
      {row("Flying", "Flying-types win contested catches more often.")}
      {row("Positions", "Picked automatically: each Pokémon gets the offensive and defensive spot that gives the best total fit.")}
    </div>
  );
}

const Section = ({ title, children }) => (
  <div style={{ marginTop: 18 }}>
    <div style={{ fontSize: 12, color: C.dim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>{title}</div>
    {children}
  </div>
);
const Chip = ({ on, onClick, children }) => (
  <button onClick={onClick} style={{ background: on ? C.accent : C.panel2, color: on ? "#111" : C.text, border: `1px solid ${on ? C.accent : C.line}`,
    borderRadius: 999, padding: "8px 12px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>{children}</button>
);

// ---------------------------------------------------------------------------
// Team picker
// ---------------------------------------------------------------------------
function Picker({ team, side, onDone, onCancel }) {
  const [name, setName] = useState(team.name);
  const [ids, setIds] = useState(team.ids);
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [sort, setSort] = useState("dex");
  const list = useMemo(() => {
    let l = DEX.filter((p) => (!q || p.name.toLowerCase().includes(q.toLowerCase()) || String(p.id) === q) && (!type || p.types.includes(type)));
    const key = { spe: (p) => -p.spe, atk: (p) => -p.atk, tgh: (p) => -(p.def + p.hp), spa: (p) => -p.spa, spd: (p) => -p.spd, tot: (p) => -(p.hp + p.atk + p.def + p.spa + p.spd + p.spe) }[sort];
    if (key) l = l.slice().sort((a, b) => key(a) - key(b));
    return l;
  }, [q, type, sort]);
  const full = ids.length === 7;
  const t = full ? makeTeam(name, ids) : null;
  const toggle = (id) => setIds(ids.includes(id) ? ids.filter((x) => x !== id) : full ? ids : [...ids, id]);
  const random = () => {
    const pool = DEX.map((p) => p.id).filter((id) => !ids.includes(id));
    const n = ids.slice();
    while (n.length < 7) n.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    setIds(n);
  };
  return (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "calc(env(safe-area-inset-top) + 12px) 16px 120px" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24}
          style={{ flex: 1, minWidth: 0, background: C.panel, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10, padding: 10, fontSize: 18, fontWeight: 800 }} />
        <button onClick={onCancel} style={{ ...btn(), padding: "10px 12px" }}>Cancel</button>
      </div>

      <div style={{ display: "flex", gap: 6, overflowX: "auto", margin: "10px 0", paddingBottom: 4 }}>
        {PRESETS.map((p) => (
          <button key={p.name} onClick={() => { setName(p.name); setIds(p.ids); }} style={{ ...btn(), padding: "6px 10px", fontSize: 12, flex: "none" }}>{p.name}</button>
        ))}
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 14, padding: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: C.dim, marginBottom: 6 }}>
          <span>Roster {ids.length}/7 · tap to remove</span>
          <span>
            <button onClick={random} style={{ ...btn(), padding: "4px 8px", fontSize: 12 }}>Fill random</button>{" "}
            <button onClick={() => setIds([])} style={{ ...btn(), padding: "4px 8px", fontSize: 12 }}>Clear</button>
          </span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
          {[...Array(7)].map((_, i) => {
            const id = ids[i];
            return (
              <div key={i} onClick={() => id && toggle(id)} style={{ background: C.panel2, borderRadius: 10, minHeight: 64, textAlign: "center", padding: 2, cursor: id ? "pointer" : "default" }}>
                {id ? <>
                  <Art id={id} size={40} />
                  <div style={{ fontSize: 9, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{BY_ID.get(id).name}</div>
                  {t && <div style={{ fontSize: 9, color: C.accent }}>{OFF_ROLES[t.off.indexOf(i)]}/{DEF_ROLES[t.def.indexOf(i)]}</div>}
                </> : <div style={{ color: C.line, fontSize: 26, lineHeight: "60px" }}>+</div>}
              </div>
            );
          })}
        </div>
        {t && <div style={{ fontSize: 11, color: C.dim, marginTop: 6 }}>Kicker: {t.pks[t.K].name} (highest Sp. Atk)</div>}
      </div>

      <div style={{ display: "flex", gap: 6, margin: "10px 0" }}>
        <input placeholder="Search name or #" value={q} onChange={(e) => setQ(e.target.value)}
          style={{ flex: 1, minWidth: 0, background: C.panel, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10, padding: 10, fontSize: 15 }} />
        <select value={type} onChange={(e) => setType(e.target.value)} style={{ background: C.panel, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10, padding: 8 }}>
          <option value="">All types</option>
          {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ background: C.panel, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10, padding: 8 }}>
          <option value="dex">Dex #</option><option value="tot">Total</option><option value="spe">SPD</option><option value="atk">PWR</option>
          <option value="tgh">TGH</option><option value="spa">ARM</option><option value="spd">AWR</option>
        </select>
      </div>

      <div>
        {list.map((p) => {
          const on = ids.includes(p.id), r = ratings(p);
          return (
            <div key={p.id} onClick={() => toggle(p.id)} style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px 8px", marginBottom: 4,
              background: on ? "#2a3d1e" : C.panel, border: `1px solid ${on ? C.accent : C.line}`, borderRadius: 10, cursor: "pointer", opacity: !on && full ? 0.5 : 1 }}>
              <Art id={p.id} size={44} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 800 }}>{p.name}</span>
                  <span style={{ color: C.dim, fontSize: 11 }}>#{p.id} · {p.w} kg</span>
                  {p.types.map((t) => <TypeChip key={t} t={t} />)}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", fontSize: 11, color: C.dim, marginTop: 2 }}>
                  {Object.entries(r).map(([k, v]) => <span key={k}>{k} <b style={{ color: C.text }}>{v}</b></span>)}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ position: "fixed", left: 0, right: 0, bottom: 0, padding: "10px 16px calc(env(safe-area-inset-bottom) + 10px)", background: "linear-gradient(transparent, #0f1a12 30%)" }}>
        <button disabled={!full} onClick={() => onDone({ name: name.trim() || (side ? "Away" : "Home"), ids })}
          style={{ ...btn(full ? C.accent : C.panel2, full ? "#111" : C.dim), width: "100%", maxWidth: 528, display: "block", margin: "0 auto", fontSize: 17 }}>
          {full ? "Done" : `Pick ${7 - ids.length} more`}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Game
// ---------------------------------------------------------------------------
const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);
const fmtClock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, Math.round(s)) % 60).padStart(2, "0")}`;
const ord = (n) => ["", "1st", "2nd", "3rd", "4th"][n] || `${n}th`;
function spotText(g) {
  const own = g.poss === 0 ? g.ballX : 100 - g.ballX;
  const yl = Math.round(own);
  if (yl === 50) return "midfield";
  return yl < 50 ? `own ${yl}` : `opp ${100 - yl}`;
}

function GameScreen({ game: g, mode, onExit, onRematch }) {
  const canvasRef = useRef(null);
  const [, setTick] = useState(0);
  const [speed, setSpeed] = useState(() => load("pb:speed", 1));
  const [auto, setAuto] = useState(mode === "watch");
  const st = useRef({ pause: 0, banner: null, lastLogLen: 0, preview: null, particles: null, cam: null });
  const coach = mode === "watch" ? -1 : mode === "coach0" ? 0 : 1;
  useEffect(() => save("pb:speed", speed), [speed]);

  const waitingOn = g.phase === "snap" && !auto && coach >= 0 ? (g.poss === coach ? "off" : "def") : null;
  const waitRef = useRef(waitingOn); waitRef.current = waitingOn;
  const speedRef = useRef(speed); speedRef.current = speed;

  const call = (side, k) => {
    if (g.phase !== "snap") return;
    const off = side === "off" ? k : aiOffense(g);
    const def = side === "def" ? k : aiDefense(g);
    st.current.preview = null; st.current.logMark = g.log.length;
    g.begin(off, def);
    setTick((t) => t + 1);
  };

  // main loop
  useEffect(() => {
    let raf, last = performance.now(), acc = 0, uiT = 0;
    const s = st.current;
    const loop = (now) => {
      const real = Math.min(0.1, (now - last) / 1000); last = now;
      const sp = speedRef.current;
      if (g.phase === "play") {
        acc += real * sp;
        while (acc >= 1 / 30 && g.phase === "play") { g.step(1 / 30); acc -= 1 / 30; }
        if (g.phase !== "play") { s.pause = 1.5; s.lastPlay = g.play; s.banner = bannerFor(g, s.logMark || 0, s); acc = 0; setTick((t) => t + 1); }
      } else if (g.phase === "snap") {
        s.pause -= real * Math.min(sp, 3);
        if (s.pause <= 0 && !waitRef.current) {
          s.preview = null; s.logMark = g.log.length;
          g.begin(aiOffense(g), aiDefense(g));
          setTick((t) => t + 1);
        }
      }
      draw(canvasRef.current, g, s, real);
      uiT += real;
      if (uiT > 0.25) { uiT = 0; setTick((t) => t + 1); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [g]);

  const skip = () => {
    // finish the game instantly, with the same coaches
    let guard = 0;
    while (g.phase !== "final" && guard++ < 600) {
      if (g.phase === "snap") g.begin(aiOffense(g), aiDefense(g));
      while (g.phase === "play") g.step(1 / 20);
    }
    st.current.banner = null; st.current.pause = 0;
    setTick((t) => t + 1);
  };

  const [h, a] = g.teams;
  const sit = g.situation();
  const final = g.phase === "final";
  const log = g.log.slice(-40).reverse();
  const pFG = g.phase === "snap" && !final ? fgChance(g) : 0;

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", paddingTop: "env(safe-area-inset-top)", paddingBottom: "calc(env(safe-area-inset-bottom) + 16px)" }}>
      {/* scoreboard */}
      <div style={{ display: "flex", alignItems: "stretch", background: "#0a120d", borderBottom: `1px solid ${C.line}` }}>
        <Score name={h.name} pts={g.score[0]} color={C.home} has={g.poss === 0 && !final} />
        <div style={{ textAlign: "center", padding: "6px 4px", minWidth: 92, fontSize: 12 }}>
          <div style={{ fontWeight: 800, fontSize: 14 }}>{final ? "FINAL" : g.ot ? `OT${g.ot > 1 ? g.ot : ""}` : `Q${g.qtr} ${fmtClock(g.clock)}`}</div>
          {!final && <div style={{ color: C.accent }}>{ord(sit.down)} & {sit.toGo >= sit.ytg ? "Goal" : Math.max(1, Math.round(sit.toGo))}</div>}
          {!final && <div style={{ color: C.dim }}>{spotText(g)}</div>}
        </div>
        <Score name={a.name} pts={g.score[1]} color={C.away} has={g.poss === 1 && !final} right />
      </div>

      <div style={{ position: "relative" }}>
        <canvas ref={canvasRef} style={{ width: "100%", height: "min(56dvh, 125vw)", display: "block", background: "#2f6b3a" }} />
        <div style={{ position: "absolute", top: 6, left: 8, fontSize: 11, fontWeight: 700, background: "#0009", padding: "2px 8px", borderRadius: 8 }}>
          {WEATHER[g.weather].name}
        </div>
        <div style={{ position: "absolute", top: 6, right: 8, display: "flex", gap: 4 }}>
          {[1, 2, 4].map((v) => (
            <button key={v} onClick={() => setSpeed(v)} style={{ background: speed === v ? C.accent : "#0009", color: speed === v ? "#111" : "#fff", border: "none", borderRadius: 8, padding: "3px 8px", fontSize: 12, fontWeight: 800 }}>{v}×</button>
          ))}
        </div>
      </div>

      {/* controls */}
      <div style={{ padding: "10px 12px 0" }}>
        {final ? (
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={onRematch} style={{ ...btn(C.accent, "#111"), flex: 1 }}>Rematch</button>
            <button onClick={onExit} style={{ ...btn(), flex: 1 }}>Change teams</button>
          </div>
        ) : waitingOn ? (
          <div>
            <div style={{ fontSize: 12, color: C.dim, marginBottom: 6 }}>
              {waitingOn === "off" ? "Your ball — call the play" : `${g.teams[g.poss].name} has it — call your defense`}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: waitingOn === "off" ? "1fr 1fr" : "1fr 1fr 1fr", gap: 6 }}>
              {(waitingOn === "off" ? OFF_CALLS : DEF_CALLS).map((c) => (
                <button key={c.k} onClick={() => call(waitingOn, c.k)} style={{ ...btn(), padding: "10px 8px", textAlign: "left" }}>
                  <div>{c.label}</div><div style={{ fontSize: 11, color: C.dim, fontWeight: 500 }}>{c.hint}</div>
                </button>
              ))}
              {waitingOn === "off" && <>
                <button onClick={() => call("off", "punt")} style={{ ...btn(), padding: "10px 8px", textAlign: "left" }}>
                  <div>Punt</div><div style={{ fontSize: 11, color: C.dim, fontWeight: 500 }}>flip the field</div>
                </button>
                <button onClick={() => call("off", "fg")} disabled={pFG < 0.03} style={{ ...btn(), padding: "10px 8px", textAlign: "left", opacity: pFG < 0.03 ? 0.4 : 1 }}>
                  <div>Field goal</div><div style={{ fontSize: 11, color: C.dim, fontWeight: 500 }}>{Math.round(g.ytg() + 17)} yd · {Math.round(pFG * 100)}%</div>
                </button>
              </>}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 12, color: C.dim, minHeight: 20 }}>
            {g.phase === "play" && g.play ? describeCall(g.play) : " "}
          </div>
        )}
        {!final && (
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            {coach >= 0 && <button onClick={() => setAuto(!auto)} style={{ ...btn(auto ? C.accent : C.panel2, auto ? "#111" : C.text), flex: 1, padding: 8, fontSize: 13 }}>{auto ? "Auto-coach on" : "Auto-coach off"}</button>}
            <button onClick={skip} style={{ ...btn(), flex: 1, padding: 8, fontSize: 13 }}>Skip to final</button>
            <button onClick={onExit} style={{ ...btn(), padding: 8, fontSize: 13 }}>Quit</button>
          </div>
        )}
      </div>

      {final && <BoxScore g={g} />}

      <div style={{ padding: "12px 12px 0" }}>
        <div style={{ fontSize: 12, color: C.dim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 6 }}>Play by play</div>
        {log.map((l, i) => (
          <div key={g.log.length - i} style={{ fontSize: 13, padding: "6px 0", borderBottom: `1px solid ${C.line}`, display: "flex", gap: 8,
            color: l.big ? C.text : "#c9d6cc", fontWeight: l.big ? 700 : 400 }}>
            <span style={{ width: 4, flex: "none", borderRadius: 2, background: l.team === 0 ? C.home : C.away }} />
            <span style={{ color: C.dim, width: 54, flex: "none", fontSize: 11, paddingTop: 2 }}>{l.q > 4 ? "OT" : `Q${l.q}`} {fmtClock(l.clock)}</span>
            <span>{l.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function describeCall(P) {
  const o = P.g.teams[P.o].name;
  const off = { inside: "inside run", outside: "outside run", short: "short pass", deep: "deep shot", punt: "punt", fg: "field goal" }[P.offCall];
  const def = P.kick ? "" : ` vs ${{ base: "base D", blitz: "a blitz", prevent: "prevent" }[P.defCall]}`;
  return `${o}: ${off}${def}`;
}

const Score = ({ name, pts, color, has, right }) => (
  <div style={{ flex: 1, padding: "6px 10px", borderTop: `3px solid ${color}`, textAlign: right ? "right" : "left", minWidth: 0 }}>
    <div style={{ fontSize: 12, color: C.dim, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{!right && has ? "🏈 " : ""}{name}{right && has ? " 🏈" : ""}</div>
    <div style={{ fontSize: 30, fontWeight: 900, lineHeight: 1 }}>{pts}</div>
  </div>
);

function bannerFor(g, from, s) {
  const all = g.log.slice(from).map((l) => l.text).join(" ");
  if (!all) return null;
  const pick = (re, text, color) => (re.test(all) ? { text, color } : null);
  return pick(/TOUCHDOWN|PICK SIX/, "TOUCHDOWN!", C.accent) || pick(/INTERCEPTED/, "INTERCEPTED!", C.bad) || pick(/FUMBLE/, "FUMBLE!", C.bad) ||
    pick(/SACK/, "SACK!", C.bad) || pick(/SAFETY/, "SAFETY!", C.bad) || pick(/field goal is GOOD/, "IT'S GOOD!", C.good) ||
    // the block immunity can fire every snap in some matchups: say it once a game
    (!s.immuneShown && /slips .* block/.test(all) ? ((s.immuneShown = true), { text: "It doesn't affect…", color: "#b89cff" }) : null) ||
    pick(/super effective/, "It's super effective!", "#ffb347") || pick(/It doesn't affect/, "It doesn't affect…", "#b89cff") ||
    pick(/First down/, "FIRST DOWN", "#fff") || pick(/Turnover on downs/, "TURNOVER ON DOWNS", C.bad) || null;
}

// ---------------------------------------------------------------------------
// Box score
// ---------------------------------------------------------------------------
function lineFor(s, role) {
  const parts = [];
  if (s.pAtt) parts.push(`${s.pCmp}/${s.pAtt} ${s.pYds} yds${s.pTD ? ` ${s.pTD} TD` : ""}${s.int ? ` ${s.int} INT` : ""}`);
  if (s.rAtt) parts.push(`${s.rAtt} car ${s.rYds} yds${s.rTD ? ` ${s.rTD} TD` : ""}`);
  if (s.rec) parts.push(`${s.rec} rec ${s.recYds} yds${s.recTD ? ` ${s.recTD} TD` : ""}`);
  const d = [];
  if (s.tkl) d.push(`${s.tkl} tkl`);
  if (s.sack) d.push(`${s.sack} sack`);
  if (s.defInt) d.push(`${s.defInt} INT`);
  if (s.ff) d.push(`${s.ff} FF`);
  if (s.brk) d.push(`${s.brk} broken tkl`);
  return [...parts, d.join(", ")].filter(Boolean).join(" · ") || "—";
}

function BoxScore({ g }) {
  const mvp = g.mvp();
  return (
    <div style={{ padding: "12px 12px 0" }}>
      {mvp && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", background: C.panel, border: `1px solid ${C.accent}`, borderRadius: 14, padding: 10, marginBottom: 10 }}>
          <Art id={mvp.p.id} size={64} />
          <div>
            <div style={{ fontSize: 11, color: C.accent, letterSpacing: 1 }}>MVP · {g.teams[mvp.tm].name}</div>
            <div style={{ fontSize: 20, fontWeight: 900 }}>{mvp.p.name}</div>
            <div style={{ fontSize: 12, color: C.dim }}>{lineFor(g.stats[mvp.tm][mvp.ri])}</div>
          </div>
        </div>
      )}
      {g.teams.map((t, tm) => (
        <div key={tm} style={{ background: C.panel, borderRadius: 14, padding: 10, marginBottom: 8, borderLeft: `4px solid ${tm ? C.away : C.home}` }}>
          <div style={{ fontWeight: 800, marginBottom: 4 }}>{t.name} <span style={{ color: C.dim, fontWeight: 400, fontSize: 12 }}>· stamina left shown as bar</span></div>
          {t.pks.map((p, ri) => (
            <div key={ri} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0", borderTop: `1px solid ${C.line}` }}>
              <Art id={p.id} size={34} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{p.name} <span style={{ color: C.dim, fontWeight: 400, fontSize: 11 }}>{t.offR[ri]}/{t.defR[ri]}</span></div>
                <div style={{ fontSize: 12, color: C.dim }}>{lineFor(g.stats[tm][ri])}</div>
              </div>
              <div style={{ width: 36, height: 5, background: "#0a120d", borderRadius: 3 }}>
                <div style={{ width: `${g.sta[tm][ri] * 100}%`, height: "100%", background: g.sta[tm][ri] > 0.6 ? C.good : g.sta[tm][ri] > 0.35 ? C.accent : C.bad, borderRadius: 3 }} />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Drawing. The field runs up the screen: home attacks up, away attacks down.
// ---------------------------------------------------------------------------
function draw(cv, g, s, dt) {
  if (!cv) return;
  const dpr = window.devicePixelRatio || 1;
  const cw = cv.clientWidth, ch = cv.clientHeight;
  if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) { cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); }
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // what to show: the live play, the play that just ended, or a preview formation
  let P = g.phase === "play" ? g.play : null;
  if (!P && g.phase === "snap" && s.pause > 0 && s.lastPlay) P = s.lastPlay;
  if (!P && g.phase === "snap") {
    if (!s.preview || s.previewKey !== g.log.length) {
      // a frozen formation for the next snap; built with a throwaway RNG so it does not perturb the game
      const saved = g.r; g.r = Object.assign(() => 0.5, { gauss: () => 0 });
      s.preview = new Play(g, "inside", "base"); s.previewKey = g.log.length;
      g.r = saved;
    }
    P = s.preview;
  }
  if (!P && g.play) P = g.play;

  // Zoomed in to about 36 of the field's 53 yards across, following the ball
  // sideways too: at full width a Pikachu drawn to scale next to Onix was a few pixels.
  const VW = 36, s_ = cw / VW; // px per yard
  let fx, fy;
  if (P && P.ball && (P.phase === "air" || P.phase === "loose" || P.kick)) { const b = ballPos(P); fx = b.x; fy = b.y; }
  else if (P && P.carrier && P !== s.preview) { fx = P.carrier.x; fy = P.carrier.y; }
  else { fx = P ? P.los : g.ballX; fy = MID; }
  // look a little ahead of the ball, in the direction the offense is going
  const tx = fx + (P ? P.dir * 6 : 0), ty = clampN(fy, VW / 2 - 3, W + 3 - VW / 2);
  if (s.cam == null) { s.cam = tx; s.camY = ty; }
  s.cam += (tx - s.cam) * Math.min(1, dt * 4);
  s.camY += (ty - s.camY) * Math.min(1, dt * 3);
  const cam = s.cam, camY = s.camY;
  const X = (y) => cw / 2 + (y - camY) * s_; // field y (sideline) → screen x
  const Y = (x) => ch / 2 - (x - cam) * s_; // field x (length) → screen y

  // grass
  ctx.fillStyle = "#2f6b3a"; ctx.fillRect(0, 0, cw, ch);
  for (let x = -10; x < 110; x += 5) {
    if (((x + 10) / 5) % 2) { ctx.fillStyle = "#2a6234"; ctx.fillRect(X(0), Y(x + 5), W * s_, 5 * s_); }
  }
  // end zones
  const ez = (x0, x1, color, name) => {
    ctx.fillStyle = color + "cc"; ctx.fillRect(X(0), Y(x1), W * s_, (x1 - x0) * s_);
    ctx.save(); ctx.fillStyle = "#fff"; ctx.font = `900 ${Math.round(s_ * 4)}px system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    // fit the name to the screen, not the (wider than the screen) field
    const label = name.toUpperCase().slice(0, 18);
    let fs = Math.round(s_ * 4); ctx.font = `900 ${fs}px system-ui`;
    const tw = ctx.measureText(label).width, maxW = cw * 0.86;
    if (tw > maxW) { fs = Math.floor(fs * maxW / tw); ctx.font = `900 ${fs}px system-ui`; }
    ctx.globalAlpha = 0.85; ctx.fillText(label, cw / 2, Y((x0 + x1) / 2)); ctx.restore();
  };
  ez(100, 110, C.away, g.teams[1].name); // home attacks up into the away end zone... label whose end it is
  ez(-10, 0, C.home, g.teams[0].name);
  // lines
  ctx.strokeStyle = "#ffffffcc"; ctx.lineWidth = 1.5;
  for (let x = 0; x <= 100; x += 5) { ctx.beginPath(); ctx.moveTo(X(0), Y(x)); ctx.lineTo(X(W), Y(x)); ctx.stroke(); }
  ctx.lineWidth = 2; ctx.strokeRect(X(0), Y(110), W * s_, 120 * s_);
  ctx.fillStyle = "#ffffffaa";
  for (let x = 1; x < 100; x++) {
    if (x % 5 === 0) continue;
    for (const hy of [1, 20, W - 20, W - 1]) ctx.fillRect(X(hy) - s_ * 0.5, Y(x), s_, 1);
  }
  ctx.font = `700 ${Math.round(s_ * 2.4)}px system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (let x = 10; x <= 90; x += 10) {
    const n = x <= 50 ? x : 100 - x;
    ctx.fillText(String(n), X(6), Y(x)); ctx.fillText(String(n), X(W - 6), Y(x));
  }

  // line of scrimmage and line to gain
  if (P && !P.kick && g.phase !== "final") {
    ctx.fillStyle = "#4da3ff"; ctx.fillRect(X(0), Y(P.los) - 1.5, W * s_, 3);
    if (P === s.preview || g.phase === "play") {
      const gain = P.los + P.dir * g.toGo;
      if (gain > 0 && gain < 100) { ctx.fillStyle = "#ffd60a"; ctx.fillRect(X(0), Y(gain) - 1.5, W * s_, 3); }
    }
  }

  // players: drawn far-to-near so a big Pokémon in front covers a small one behind,
  // each standing on its spot (feet at the point the engine moves) and sized by canon height
  if (P) {
    const ag = P.agents.slice().sort((a, b) => Y(b.x) - Y(a.x) < 0 ? 1 : -1);
    for (const a of ag.sort((u, v) => Y(u.x) - Y(v.x))) {
      const px = X(a.y), py = Y(a.x);
      const S = drawSize(a.p) * s_;
      const col = a.tm === 0 ? C.home : C.away;
      const rr = Math.max(S * 0.3, s_ * 0.85); // footprint ring
      const has = a === P.carrier && !P.kick && P.phase !== "air" && P.phase !== "loose";
      ctx.fillStyle = "#0005"; ctx.beginPath(); ctx.ellipse(px, py, rr * 1.1, rr * 0.42, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = has ? 3 : 2;
      ctx.beginPath(); ctx.ellipse(px, py, rr, rr * 0.38, 0, 0, Math.PI * 2); ctx.stroke();
      const im = sprite(a.p.id);
      ctx.globalAlpha = a.stun > 0 ? 0.6 : 1;
      if (im) {
        const flip = a.vy < -0.3; // face where it is going
        ctx.save(); ctx.translate(px, py); if (flip) ctx.scale(-1, 1);
        ctx.drawImage(im, -S / 2, -S * 0.95, S, S); ctx.restore();
      } else {
        const R = S * 0.42;
        ctx.fillStyle = TYPE_C[a.p.types[0]]; ctx.beginPath(); ctx.arc(px, py - R, R, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = "#111"; ctx.font = `800 ${Math.max(8, Math.round(R * 0.7))}px system-ui`; ctx.fillText(a.p.name.slice(0, 3), px, py - R);
      }
      ctx.globalAlpha = 1;
      a._top = py - S * 0.95; a._S = S;
      if (has || (a.role === "QB" && P === s.preview)) {
        ctx.font = `700 ${Math.max(10, Math.round(s_ * 1.5))}px system-ui`; ctx.fillStyle = "#000a";
        const label = a.p.name; const tw = ctx.measureText(label).width + 8;
        ctx.fillRect(px - tw / 2, py + rr * 0.5, tw, s_ * 1.9); ctx.fillStyle = "#fff"; ctx.fillText(label, px, py + rr * 0.5 + s_ * 0.95);
      }
    }
    drawBall(ctx, P, g, s, X, Y, s_, dt);
  }

  drawWeather(ctx, g.weather, cw, ch, s, dt);

  // banner
  if (s.banner && s.pause > 0 && g.phase !== "play") {
    const a = Math.min(1, s.pause * 2);
    ctx.save(); ctx.globalAlpha = a;
    let fs = Math.round(Math.min(cw / 9, 44));
    ctx.font = `900 ${fs}px system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const tw = ctx.measureText(s.banner.text).width;
    if (tw > cw * 0.92) { fs = Math.floor(fs * cw * 0.92 / tw); ctx.font = `900 ${fs}px system-ui`; }
    ctx.lineWidth = 6; ctx.strokeStyle = "#000"; ctx.strokeText(s.banner.text, cw / 2, ch * 0.3);
    ctx.fillStyle = s.banner.color; ctx.fillText(s.banner.text, cw / 2, ch * 0.3);
    ctx.restore();
  }
}

function ballPos(P) {
  const b = P.ball, k = Math.min(1, b.t / b.T);
  // a fumble skips along the ground in shrinking hops; a pass or kick is one arc
  const h = b.bounce ? b.h * Math.abs(Math.sin(k * Math.PI * 3)) * (1 - k) : 4 * b.h * k * (1 - k);
  return { x: b.x0 + (b.x1 - b.x0) * k, y: b.y0 + (b.y1 - b.y0) * k, h };
}

// Canon height decides how big a Pokémon is drawn, and nothing else. Heights run
// 0.2 m (Diglett) to 8.8 m (Onix), a 44× spread; drawn literally Diglett would be a
// pixel. h^0.45 keeps the order and squeezes the spread to about 5×.
const SIZE_CACHE = new Map();
function drawSize(p) {
  let v = SIZE_CACHE.get(p.id);
  if (v === undefined) { v = Math.max(2, 2.8 * Math.pow(p.h || 1, 0.45)); SIZE_CACHE.set(p.id, v); }
  return v; // yards
}

// The ball is always on screen: on the ground before the snap, flying to the QB on
// the snap, tucked under the carrier's arm, in the air on a pass or kick, bouncing
// on a fumble. Between those it glides rather than jumps, so a handoff is visible.
function drawBall(ctx, P, g, s, X, Y, s_, dt) {
  let tx, ty, lift = 0, exact = false;
  const fly = P.ball && (P.phase === "air" || P.phase === "loose" || P.kick);
  if (fly && (g.phase === "play" || P.done)) {
    const b = ballPos(P);
    tx = X(b.y); ty = Y(b.x); lift = b.h * s_ * 0.6; exact = true;
  } else if (!P.kick && P.center && (P === s.preview || P.t === 0)) {
    tx = X(MID); ty = Y(P.los); exact = true;
  } else if (!P.kick && P.center && P.t < 0.3 && P.carrier === P.qb) {
    const k = P.t / 0.3, c = P.center, q = P.qb;
    tx = X(c.y + (q.y - c.y) * k); ty = Y(c.x + (q.x - c.x) * k); lift = Math.sin(k * Math.PI) * s_ * 0.8; exact = true;
  } else if (P.carrier) {
    const c = P.carrier, S = drawSize(c.p) * s_;
    const side = c.vy < -0.3 ? -1 : 1;
    tx = X(c.y) + side * S * 0.22; ty = Y(c.x) - S * 0.38;
  } else return;
  if (s.ballFor !== P || exact || s.bx == null) { s.bx = tx; s.by = ty; s.ballFor = P; }
  else { const k = Math.min(1, dt * 18); s.bx += (tx - s.bx) * k; s.by += (ty - s.by) * k; }
  const bx = s.bx, by = s.by - lift;
  const L = Math.max(9, s_ * 1.3), Wd = Math.max(6, s_ * 0.8);
  if (lift > 1) { ctx.fillStyle = "#0005"; ctx.beginPath(); ctx.ellipse(s.bx, s.by, L * 0.45, Wd * 0.3, 0, 0, 7); ctx.fill(); }
  ctx.save(); ctx.translate(bx, by); ctx.rotate(-0.5);
  ctx.fillStyle = "#8b4513"; ctx.strokeStyle = "#3b1d08"; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.ellipse(0, 0, L / 2, Wd / 2, 0, 0, 7); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(-L * 0.18, 0); ctx.lineTo(L * 0.18, 0); ctx.stroke();
  for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * L * 0.09, -Wd * 0.2); ctx.lineTo(i * L * 0.09, Wd * 0.2); ctx.stroke(); }
  ctx.restore();
  // and a marker over whoever has it, visible from anywhere on the field
  const c = P.carrier;
  if (c && !P.kick && P.phase !== "air" && P.phase !== "loose" && !(P === s.preview) && c._top != null) {
    const mx = X(c.y), my = c._top - 6;
    ctx.fillStyle = C.accent; ctx.strokeStyle = "#000"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(mx - 6, my - 9); ctx.lineTo(mx + 6, my - 9); ctx.lineTo(mx, my); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
}

function drawWeather(ctx, w, cw, ch, s, dt) {
  if (w === "clear") return;
  if (w === "sun") { ctx.fillStyle = "rgba(255,200,80,0.12)"; ctx.fillRect(0, 0, cw, ch); return; }
  if (!s.particles || s.particlesFor !== w) {
    s.particlesFor = w;
    s.particles = [...Array(w === "rain" ? 90 : w === "snow" ? 70 : 60)].map(() => ({ x: Math.random() * cw, y: Math.random() * ch, v: 0.6 + Math.random() * 0.8 }));
  }
  if (w === "sand") { ctx.fillStyle = "rgba(214,180,110,0.28)"; ctx.fillRect(0, 0, cw, ch); }
  if (w === "rain") { ctx.fillStyle = "rgba(40,60,90,0.18)"; ctx.fillRect(0, 0, cw, ch); }
  for (const p of s.particles) {
    if (w === "rain") { p.y += dt * 600 * p.v; p.x -= dt * 80; ctx.strokeStyle = "rgba(190,210,255,0.5)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - 3, p.y + 12); ctx.stroke(); }
    if (w === "snow") { p.y += dt * 40 * p.v; p.x += Math.sin(p.y / 30) * 0.3; ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.beginPath(); ctx.arc(p.x, p.y, 1.6 * p.v, 0, 7); ctx.fill(); }
    if (w === "sand") { p.x += dt * 260 * p.v; p.y += dt * 20; ctx.strokeStyle = "rgba(240,215,160,0.55)"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - 16 * p.v, p.y); ctx.stroke(); }
    if (p.y > ch) { p.y = -10; p.x = Math.random() * cw; }
    if (p.x > cw + 20) { p.x = -20; p.y = Math.random() * ch; }
    if (p.x < -20) { p.x = cw + 10; }
  }
}

createRoot(document.getElementById("root")).render(<App />);
