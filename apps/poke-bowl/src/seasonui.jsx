// Season mode screens: standings, this week's game, evolutions, leaders, roster.
import React, { useState } from "react";
import { BY_ID, Game, pickWeather, teamCost, CAP } from "./engine.js";
import { newSeason, standings, currentGames, teamOf, simGame, recordGame, finishWeek, weekName, leaders, xpToEvolve, canEvolve } from "./season.js";
import { GameScreen } from "./game.jsx";
import { C, Art, btn, Section, load, save, lineFor } from "./ui.jsx";

const KEY = "pb:season";

export function SeasonHome({ userTeam, onBack, onEditTeam }) {
  const [S, setS] = useState(() => load(KEY, null));
  const [playing, setPlaying] = useState(null);
  const [tab, setTab] = useState("table");
  const commit = (next) => { save(KEY, next); setS({ ...next }); };
  const legal = teamCost(userTeam.ids) <= CAP;

  if (!S) {
    return (
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "calc(env(safe-area-inset-top) + 16px) 16px 40px" }}>
        <button onClick={onBack} style={{ ...btn(), padding: "6px 12px", fontSize: 13 }}>← Back</button>
        <div style={{ fontSize: 26, fontWeight: 900, marginTop: 12 }}>Season</div>
        <div style={{ color: C.dim, fontSize: 14, margin: "6px 0 14px" }}>
          Eight teams, all built to the {CAP.toLocaleString()} salary cap. Seven weeks, then the top four play off for the Poké Bowl.
          Your Pokémon earn experience from what they do on the field and evolve between games — and evolving can take you past the cap, which is the point.
        </div>
        <div style={{ background: C.panel, borderRadius: 14, padding: 12, border: `1px solid ${legal ? C.line : C.bad}` }}>
          <div style={{ fontWeight: 800 }}>{userTeam.name}</div>
          <div style={{ display: "flex", gap: 2, margin: "6px 0", flexWrap: "wrap" }}>{userTeam.ids.map((id, i) => <Art key={i} id={id} size={36} />)}</div>
          <div style={{ fontSize: 12, color: legal ? C.dim : C.bad }}>Salary {teamCost(userTeam.ids).toLocaleString()} / {CAP.toLocaleString()}{legal ? "" : " — over the cap; trim it to start a season"}</div>
          <button onClick={onEditTeam} style={{ ...btn(), padding: "6px 12px", fontSize: 13, marginTop: 8 }}>Edit team</button>
        </div>
        <button disabled={!legal} onClick={() => commit(newSeason(userTeam))} style={{ ...btn(legal ? C.accent : C.panel2, legal ? "#111" : C.dim), width: "100%", marginTop: 14, fontSize: 18, padding: 16 }}>Start the season</button>
      </div>
    );
  }

  const games = currentGames(S);
  const mine = games.find(([h, a]) => S.teams[h].user || S.teams[a].user);
  const userIdx = S.teams.findIndex((t) => t.user);
  const table = standings(S);
  const out = S.week >= S.sched.length && !mine && S.champion == null; // eliminated: just watch the rest

  // play the rest of the week: the user's game (already finished, or simulated) plus everyone else's
  const closeWeek = (userGame) => {
    const next = { ...S };
    const res = games.map(([h, a]) => {
      const isMine = mine && h === mine[0] && a === mine[1];
      const g = isMine && userGame ? userGame : simGame(next, h, a);
      return recordGame(next, h, a, g);
    });
    finishWeek(next, res);
    commit(next);
    setPlaying(null);
  };

  if (playing) {
    const [h, a] = mine;
    return <GameScreen key={S.week} game={playing.g} coach={playing.watch ? [false, false] : [!!S.teams[h].user, !!S.teams[a].user]} doneLabel="Back to the season"
      onDone={(g) => closeWeek(g)} onExit={() => setPlaying(null)} />;
  }

  const startMine = (watch) => {
    const [h, a] = mine;
    const g = new Game(teamOf(S, h), teamOf(S, a), { weather: pickWeather(Math.random), seed: (Math.random() * 2 ** 31) | 0, record: true });
    setPlaying({ g, watch });
  };

  const tabBtn = (k, label) => <button onClick={() => setTab(k)} style={{ ...btn(tab === k ? C.accent : C.panel2, tab === k ? "#111" : C.text), padding: "6px 10px", fontSize: 13 }}>{label}</button>;

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", padding: "calc(env(safe-area-inset-top) + 16px) 16px 40px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <button onClick={onBack} style={{ ...btn(), padding: "6px 12px", fontSize: 13 }}>← Back</button>
        <button onClick={() => { if (confirm("Abandon this season and start over?")) { save(KEY, null); setS(null); } }} style={{ ...btn(C.bg, C.dim), padding: "6px 12px", fontSize: 12 }}>New season</button>
      </div>
      <div style={{ fontSize: 24, fontWeight: 900, marginTop: 10 }}>{weekName(S)}</div>

      {S.champion != null ? (
        <div style={{ background: C.panel, border: `1px solid ${C.accent}`, borderRadius: 14, padding: 14, marginTop: 10, textAlign: "center" }}>
          <div style={{ fontSize: 40 }}>🏆</div>
          <div style={{ fontSize: 20, fontWeight: 900 }}>{S.teams[S.champion].name}</div>
          <div style={{ color: C.dim }}>{S.teams[S.champion].user ? "You won the Poké Bowl!" : "won the Poké Bowl."}</div>
          <div style={{ display: "flex", gap: 2, justifyContent: "center", marginTop: 8, flexWrap: "wrap" }}>{S.teams[S.champion].ids.map((id, i) => <Art key={i} id={id} size={40} />)}</div>
        </div>
      ) : mine ? (
        <div style={{ background: C.panel, borderRadius: 14, padding: 12, marginTop: 10, border: `1px solid ${C.line}` }}>
          <div style={{ fontSize: 12, color: C.dim }}>Your game</div>
          <div style={{ fontSize: 18, fontWeight: 800, margin: "4px 0 10px" }}>{S.teams[mine[0]].name} <span style={{ color: C.dim }}>vs</span> {S.teams[mine[1]].name}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
            <button onClick={() => startMine(false)} style={{ ...btn(C.accent, "#111"), padding: 10 }}>Coach it</button>
            <button onClick={() => startMine(true)} style={{ ...btn(), padding: 10 }}>Watch</button>
            <button onClick={() => closeWeek(null)} style={{ ...btn(), padding: 10 }}>Simulate</button>
          </div>
          <div style={{ fontSize: 11, color: C.dim, marginTop: 6 }}>The rest of the league plays when your game ends.</div>
        </div>
      ) : (
        <div style={{ background: C.panel, borderRadius: 14, padding: 12, marginTop: 10 }}>
          <div style={{ color: C.dim, fontSize: 13, marginBottom: 8 }}>{out ? "You missed the playoffs — the rest of the bracket:" : "No game for you this week."}</div>
          {games.map(([h, a], i) => <div key={i} style={{ fontSize: 14 }}>{S.teams[h].name} vs {S.teams[a].name}</div>)}
          <button onClick={() => closeWeek(null)} style={{ ...btn(C.accent, "#111"), width: "100%", marginTop: 8 }}>Play the week</button>
        </div>
      )}

      {S.news.length > 0 && (
        <Section title="Evolutions & news">
          {S.news.slice(0, 6).map((n, i) => (
            <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0", borderBottom: `1px solid ${C.line}`, fontSize: 13, fontWeight: n.user ? 800 : 400, color: n.user ? C.text : C.dim }}>
              {n.from ? <><Art id={n.from} size={28} />→<Art id={n.to} size={34} /></> : <span>🏆</span>}
              <span>{n.text} <span style={{ color: C.dim, fontWeight: 400 }}>{S.teams[n.team].user ? "(yours)" : `· ${S.teams[n.team].name}`}</span></span>
            </div>
          ))}
        </Section>
      )}

      <div style={{ display: "flex", gap: 6, marginTop: 18 }}>{tabBtn("table", "Standings")}{tabBtn("roster", "Your roster")}{tabBtn("leaders", "Leaders")}{tabBtn("results", "Results")}</div>

      {tab === "table" && (
        <div style={{ marginTop: 8 }}>
          {table.map((r, k) => (
            <div key={r.i} style={{ display: "flex", gap: 8, padding: "6px 4px", borderBottom: `1px solid ${C.line}`, fontSize: 14, fontWeight: S.teams[r.i].user ? 800 : 400, background: k < 4 ? "#ffffff06" : "none" }}>
              <span style={{ width: 18, color: C.dim }}>{k + 1}</span>
              <span style={{ flex: 1 }}>{r.name}</span>
              <span style={{ width: 54, textAlign: "right" }}>{r.w}-{r.l}{r.t ? `-${r.t}` : ""}</span>
              <span style={{ width: 70, textAlign: "right", color: C.dim }}>{r.pf}–{r.pa}</span>
            </div>
          ))}
          <div style={{ fontSize: 11, color: C.dim, marginTop: 4 }}>Top four make the playoffs. Ties broken by point difference.</div>
        </div>
      )}

      {tab === "roster" && (
        <div style={{ marginTop: 8 }}>
          {S.teams[userIdx].ids.map((id, slot) => {
            const p = BY_ID.get(id), xp = S.teams[userIdx].xp[slot], need = canEvolve(id) ? xpToEvolve(id) : 0;
            return (
              <div key={slot} style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px 0", borderBottom: `1px solid ${C.line}` }}>
                <Art id={id} size={40} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>{p.name}</div>
                  <div style={{ fontSize: 12, color: C.dim }}>{lineFor(S.teams[userIdx].stats[slot])}</div>
                  {need ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: C.dim }}>
                      <div style={{ flex: 1, height: 5, background: "#0a120d", borderRadius: 3 }}><div style={{ width: `${Math.min(100, (xp / need) * 100)}%`, height: "100%", background: "#b89cff", borderRadius: 3 }} /></div>
                      <span>evolves at {need} XP</span>
                    </div>
                  ) : <div style={{ fontSize: 11, color: C.dim }}>fully evolved</div>}
                </div>
              </div>
            );
          })}
          <div style={{ fontSize: 11, color: C.dim, marginTop: 6 }}>XP = what it did in a game (yards, touchdowns, tackles, sacks, picks) plus 3 for playing at all. Bench players earn it only when they get snaps.</div>
        </div>
      )}

      {tab === "leaders" && (
        <div style={{ marginTop: 8 }}>
          {[["pYds", "Passing yards"], ["rYds", "Rushing yards"], ["recYds", "Receiving yards"], ["tkl", "Tackles"], ["sack", "Sacks"], ["defInt", "Interceptions"]].map(([k, label]) => (
            <div key={k} style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 12, color: C.dim, textTransform: "uppercase", letterSpacing: 1 }}>{label}</div>
              {leaders(S, k).map((x, i) => (
                <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, fontWeight: S.teams[x.ti].user ? 800 : 400 }}>
                  <Art id={x.id} size={24} /><span style={{ flex: 1 }}>{BY_ID.get(x.id).name} <span style={{ color: C.dim }}>· {S.teams[x.ti].name}</span></span><b>{x.v}</b>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {tab === "results" && (
        <div style={{ marginTop: 8 }}>
          {[...S.results, ...(S.playoffs ? S.playoffs.results : [])].map((wk, w) => (
            <div key={w} style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 12, color: C.dim }}>{w < S.sched.length ? `Week ${w + 1}` : w === S.sched.length ? "Semifinals" : "Poké Bowl"}</div>
              {wk.map((g, i) => (
                <div key={i} style={{ fontSize: 13, fontWeight: S.teams[g.h].user || S.teams[g.a].user ? 800 : 400 }}>
                  {S.teams[g.h].name} {g.sh} – {g.sa} {S.teams[g.a].name}
                </div>
              ))}
            </div>
          )).reverse()}
        </div>
      )}
    </div>
  );
}
