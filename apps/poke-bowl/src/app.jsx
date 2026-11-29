import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { Game, makeTeam, teamGrades, simSeries, pickWeather, WEATHER, OFF_ROLES, DEF_ROLES, CAP, teamCost } from "./engine.js";
import { EFFECTS } from "./moves.js";
import { Picker } from "./picker.jsx";
import { GameScreen } from "./game.jsx";
import { SeasonHome } from "./seasonui.jsx";
import { Versus } from "./versus.jsx";
import { C, PRESETS, Art, btn, Section, Chip, Bar, CapMeter, load, save } from "./ui.jsx";
import { unlock } from "./sound.js";

// Poké Bowl — 7-on-7 football played by the original 151, every number from
// their base stats. engine.js plays it, render.js draws it, game.jsx runs a
// game, seasonui.jsx a season, versus.jsx a game between two phones.

function App() {
  const [teams, setTeams] = useState(() => load("pb:teams", [
    { name: PRESETS[3].name, ids: PRESETS[3].ids },
    { name: PRESETS[4].name, ids: PRESETS[4].ids },
  ]));
  const [weather, setWeather] = useState(() => load("pb:weather", "random"));
  const [mode, setMode] = useState(() => load("pb:mode", "coach0"));
  const [capped, setCapped] = useState(() => load("pb:capped", false));
  const [screen, setScreen] = useState("home");
  const [picking, setPicking] = useState(null); // { side, back, capped }
  const [game, setGame] = useState(null);

  useEffect(() => save("pb:teams", teams), [teams]);
  useEffect(() => save("pb:weather", weather), [weather]);
  useEffect(() => save("pb:mode", mode), [mode]);
  useEffect(() => save("pb:capped", capped), [capped]);

  const built = useMemo(() => [makeTeam(teams[0].name, teams[0].ids, C.home), makeTeam(teams[1].name, teams[1].ids, C.away)], [teams]);

  const kickoff = () => {
    unlock();
    const w = weather === "random" ? pickWeather(Math.random) : weather;
    setGame(new Game(built[0], built[1], { weather: w, seed: (Math.random() * 2 ** 31) | 0, record: true }));
    setScreen("game");
  };

  if (picking) {
    return <Picker team={teams[picking.side]} side={picking.side} capped={picking.capped} title={picking.title}
      onDone={(t) => { const n = teams.slice(); n[picking.side] = t; setTeams(n); setPicking(null); }}
      onCancel={() => setPicking(null)} />;
  }
  if (screen === "game" && game) {
    const coach = mode === "watch" ? [false, false] : mode === "coach0" ? [true, false] : [false, true];
    return <GameScreen key={game.seed} game={game} coach={coach} onExit={() => setScreen("home")} onRematch={kickoff} />;
  }
  if (screen === "season") {
    return <SeasonHome userTeam={teams[0]} onBack={() => setScreen("home")} onEditTeam={() => setPicking({ side: 0, capped: true, title: "Season team · must fit the cap" })} />;
  }
  if (screen === "versus") return <Versus myTeam={teams[0]} weather={weather} onBack={() => setScreen("home")} />;

  return <Setup teams={teams} built={built} weather={weather} setWeather={setWeather} mode={mode} setMode={setMode} capped={capped} setCapped={setCapped}
    onPick={(side) => setPicking({ side, capped })} onKickoff={kickoff} swap={() => setTeams([teams[1], teams[0]])} go={setScreen} />;
}

function TeamCard({ t, built, side, onPick, capped }) {
  const g = teamGrades(built);
  const color = side === 0 ? C.home : C.away;
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderLeft: `4px solid ${color}`, borderRadius: 14, padding: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ fontSize: 11, color: C.dim, textTransform: "uppercase", letterSpacing: 1 }}>{side === 0 ? "Home · your team" : "Away"}</div>
          <div style={{ fontSize: 18, fontWeight: 800 }}>{t.name}</div>
        </div>
        <button style={{ ...btn(), padding: "8px 12px", fontSize: 13 }} onClick={onPick}>Edit team</button>
      </div>
      <div style={{ display: "flex", gap: 2, margin: "8px 0", overflowX: "auto" }}>
        {built.ids.map((id, i) => {
          const o = OFF_ROLES[built.off.indexOf(i)], d = DEF_ROLES[built.def.indexOf(i)];
          return (
            <div key={i} style={{ textAlign: "center", width: 44, flex: "none", opacity: !o && !d ? 0.6 : 1 }}>
              <Art id={id} size={40} />
              <div style={{ fontSize: 9, color: C.dim }}>{!o && !d ? "bench" : `${o || "—"}/${d || "—"}`}</div>
            </div>
          );
        })}
      </div>
      <Bar label="Pass" v={g.pass} color={color} />
      <Bar label="Run" v={g.run} color={color} />
      <Bar label="Def" v={g.def} color={color} />
      <div style={{ marginTop: 6 }}><CapMeter ids={t.ids} capped={capped} /></div>
    </div>
  );
}

function Setup({ teams, built, weather, setWeather, mode, setMode, capped, setCapped, onPick, onKickoff, swap, go }) {
  const [odds, setOdds] = useState(null);
  const [showRules, setShowRules] = useState(false);
  const run = async () => {
    setOdds({ running: true, w: 0, l: 0, t: 0, n: 0, pf: 0, pa: 0 });
    const res = await simSeries(built[0], built[1], 200, weather, (p) => setOdds({ running: true, ...p }));
    setOdds({ running: false, ...res });
  };
  useEffect(() => setOdds(null), [teams, weather]);
  const wx = weather === "random" ? null : WEATHER[weather];
  const illegal = capped && (teamCost(teams[0].ids) > CAP || teamCost(teams[1].ids) > CAP);
  const pct = (x) => Math.round((x / odds.n) * 100);
  return (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "calc(env(safe-area-inset-top) + 16px) 16px 40px" }}>
      <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: -0.5 }}>🏈 Poké Bowl</div>
      <div style={{ color: C.dim, fontSize: 14, marginBottom: 14 }}>7-on-7 football with the original 151. Speed, Attack, Defense, HP, types, weight and one signature move each decide every snap.</div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 14 }}>
        <button onClick={() => go("season")} style={{ ...btn("#2a2350", "#fff"), padding: 12, textAlign: "left" }}>
          <div>🏆 Season</div><div style={{ fontSize: 11, fontWeight: 500, color: "#c9bff0" }}>8 teams, playoffs, evolution</div>
        </button>
        <button onClick={() => go("versus")} style={{ ...btn("#233a50", "#fff"), padding: 12, textAlign: "left" }}>
          <div>📱 Play a friend</div><div style={{ fontSize: 11, fontWeight: 500, color: "#bfd6f0" }}>two phones, room code</div>
        </button>
      </div>

      <div style={{ fontSize: 12, color: C.dim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>Exhibition</div>
      <TeamCard t={teams[0]} built={built[0]} side={0} onPick={() => onPick(0)} capped={capped} />
      <div style={{ textAlign: "center", margin: "6px 0" }}>
        <button onClick={swap} style={{ ...btn(C.bg, C.dim), padding: "4px 12px", fontSize: 12 }}>⇅ swap sides</button>
      </div>
      <TeamCard t={teams[1]} built={built[1]} side={1} onPick={() => onPick(1)} capped={capped} />

      <Section title="Team building">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          <Chip on={capped} onClick={() => setCapped(true)}>Salary cap: {CAP.toLocaleString()}</Chip>
          <Chip on={!capped} onClick={() => setCapped(false)}>Unlimited</Chip>
        </div>
        <div style={{ color: C.dim, fontSize: 12, marginTop: 6 }}>
          {capped ? "Each roster of 7–10 has 3,500 to spend. A Pokémon's price is the points it adds to a game, measured over thousands of simulated games — not its base-stat total. Bench players cost half." : "Pick anyone. (Then the legends win ~85% of the time.)"}
        </div>
      </Section>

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

      <button onClick={onKickoff} disabled={illegal} style={{ ...btn(illegal ? C.panel2 : C.accent, illegal ? C.dim : "#111"), width: "100%", marginTop: 16, fontSize: 18, padding: 16 }}>
        {illegal ? "A team is over the cap" : "Kick off"}
      </button>

      <Section title="Who wins?">
        <button onClick={run} disabled={odds && odds.running} style={{ ...btn(), width: "100%" }}>
          {odds && odds.running ? `Simulating… ${odds.n}/200` : "Simulate 200 games"}
        </button>
        {odds && odds.n > 0 && (
          <div style={{ marginTop: 10 }}>
            <div style={{ display: "flex", height: 26, borderRadius: 8, overflow: "hidden", fontSize: 12, fontWeight: 800 }}>
              <div style={{ width: `${(odds.w / odds.n) * 100}%`, background: C.home, display: "grid", placeItems: "center" }}>{pct(odds.w)}%</div>
              {odds.t > 0 && <div style={{ width: `${(odds.t / odds.n) * 100}%`, background: "#555" }} />}
              <div style={{ width: `${(odds.l / odds.n) * 100}%`, background: C.away, display: "grid", placeItems: "center" }}>{100 - pct(odds.w) - pct(odds.t)}%</div>
            </div>
            <div style={{ color: C.dim, fontSize: 12, marginTop: 6 }}>
              {teams[0].name} {odds.w}–{odds.l}{odds.t ? `–${odds.t}` : ""} · average score {(odds.pf / odds.n).toFixed(1)}–{(odds.pa / odds.n).toFixed(1)}
              {weather === "random" ? " · random weather each game" : ` · ${WEATHER[weather].name}`}
            </div>
          </div>
        )}
      </Section>

      <Section title={<span onClick={() => setShowRules(!showRules)} style={{ cursor: "pointer" }}>How it works {showRules ? "▾" : "▸"}</span>}>
        {showRules && <Rules />}
      </Section>
    </div>
  );
}

function Rules() {
  const row = (a, b) => <div style={{ display: "flex", gap: 8, padding: "4px 0", borderBottom: `1px solid ${C.line}` }}><b style={{ width: 78, flex: "none" }}>{a}</b><span style={{ color: C.dim }}>{b}</span></div>;
  const names = { burst: "Agility, Quick Attack, Extreme Speed, Flame Charge, Dragon Dance", escape: "Teleport, Dig, Phantom Force", aerial: "Fly", wall: "Surf, Iron Defense",
    paralyze: "Thunder Wave, Stun Spore, Glare, Sing", heavy: "Body Slam", lowkick: "Low Kick", quake: "Earthquake", slow: "Icy Wind, String Shot", flinch: "Rock Slide", toxic: "Toxic", splash: "Splash", transform: "Transform" };
  return (
    <div style={{ fontSize: 13 }}>
      {row("SPD", "Speed → top speed and acceleration. 15 Speed runs ~6 yd/s, 150 runs ~10.")}
      {row("PWR", "Attack → tackling, breaking tackles, rushing the passer.")}
      {row("TGH", "(Defense + HP) ÷ 2 → blocking and absorbing hits.")}
      {row("ARM", "Sp. Atk → throw speed and accuracy, field goals and punts.")}
      {row("AWR", "Sp. Def → coverage, catching, reading the play, pursuit angles, and noticing the pass rush.")}
      {row("STA", "HP → stamina. Tired players lose speed and power; with a bench, they rotate out and rest.")}
      {row("Weight", "Scales every collision. Snorlax (460 kg) moves people; Gastly (0.1 kg) does not.")}
      {row("Types", "Every tackle uses the tackler's best type against the ball carrier's. A blocker whose type can't touch the rusher's (Normal on Ghost, Electric on Ground) can't hold it.")}
      {row("Size", "Drawn from canon height, but every body takes the same space: height is a look, not a stat.")}
      {row("Bench", "Up to 3 extra Pokémon. Tired starters come out for whoever on the bench is worth more at that spot right now.")}
      {row("Cap", `In capped play a roster may spend ${CAP.toLocaleString()}. A Pokémon's price follows the points it adds to a game when it is on the field, measured over thousands of simulated games between random teams. The bench costs half. (Base-stat total was the first price and the wrong one: heavy Rock-types and fast Psychic quarterbacks were bargains.)`)}
      {row("Kicks", "Kickoffs and punts are returned live. After a touchdown, kick for one or go for two from the 2.")}
      <div style={{ marginTop: 10, fontWeight: 800 }}>Signature moves — one per Pokémon, once a game, called with a play</div>
      {Object.entries(EFFECTS).map(([k, e]) => row(names[k] ? "✦" : k, <span><b style={{ color: "#d6c3ff" }}>{names[k]}</b> — {e.text}</span>))}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
