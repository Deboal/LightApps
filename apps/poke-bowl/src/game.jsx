// The game screen: field, scoreboard, play calling, replays, box score.
// The play-calling panel and scoreboard are shared with the two-phone mode.
import React, { useEffect, useRef, useState } from "react";
import { WEATHER, aiOffense, aiDefense, aiMove, fgChance, Play, OFF_ROLES, DEF_ROLES, BY_ID } from "./engine.js";
import { fits } from "./moves.js";
import { drawScene, frameView, frameAt, recLength } from "./render.js";
import { sfx, unlock, setMuted } from "./sound.js";
import { C, Art, btn, load, save, fmtClock, ord, lineFor, OFF_CALLS, DEF_CALLS } from "./ui.jsx";

const STUB = Object.assign(() => 0.5, { gauss: () => 0 });

// ---------------------------------------------------------------------------
// shared pieces
// ---------------------------------------------------------------------------
export function spotText(poss, ballX) {
  const own = poss === 0 ? ballX : 100 - ballX;
  const yl = Math.round(own);
  if (yl === 50) return "midfield";
  return yl < 50 ? `own ${yl}` : `opp ${100 - yl}`;
}

/** Everything the scoreboard shows, from a Game or from a snapshot sent by the other phone. */
export const snapOf = (g) => ({
  names: g.teams.map((t) => t.name), score: g.score.slice(), poss: g.poss, final: g.phase === "final", qtr: g.qtr, clock: g.clock, ot: g.ot,
  down: g.down, toGo: g.toGo, ytg: g.ytg(), ballX: g.ballX, special: g.special(), weather: g.weather,
});

export function Scoreboard({ s }) {
  const sit = s.special === "kickoff" ? "Kickoff" : s.special === "conv" ? "Try for 1 or 2" : `${ord(s.down)} & ${s.toGo >= s.ytg ? "Goal" : Math.max(1, Math.round(s.toGo))}`;
  return (
    <div style={{ display: "flex", alignItems: "stretch", background: "#0a120d", borderBottom: `1px solid ${C.line}` }}>
      <Score name={s.names[0]} pts={s.score[0]} color={C.home} has={s.poss === 0 && !s.final} />
      <div style={{ textAlign: "center", padding: "6px 4px", minWidth: 96, fontSize: 12 }}>
        <div style={{ fontWeight: 800, fontSize: 14 }}>{s.final ? "FINAL" : s.ot ? `OT${s.ot > 1 ? s.ot : ""}` : `Q${s.qtr} ${fmtClock(s.clock)}`}</div>
        {!s.final && <div style={{ color: C.accent }}>{sit}</div>}
        {!s.final && !s.special && <div style={{ color: C.dim }}>{spotText(s.poss, s.ballX)}</div>}
      </div>
      <Score name={s.names[1]} pts={s.score[1]} color={C.away} has={s.poss === 1 && !s.final} right />
    </div>
  );
}

const Score = ({ name, pts, color, has, right }) => (
  <div style={{ flex: 1, padding: "6px 10px", borderTop: `3px solid ${color}`, textAlign: right ? "right" : "left", minWidth: 0 }}>
    <div style={{ fontSize: 12, color: C.dim, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{!right && has ? "🏈 " : ""}{name}{right && has ? " 🏈" : ""}</div>
    <div style={{ fontSize: 30, fontWeight: 900, lineHeight: 1 }}>{pts}</div>
  </div>
);

/** Moves a side may use this snap, in a form that can travel between phones. */
export function movesList(g, tm, side) {
  g.lu = g.lineups();
  const seen = new Map();
  for (const call of side === "off" ? ["short", "inside"] : ["base"]) {
    for (const o of g.movesFor(tm, side, call)) seen.set(o.ri, { ri: o.ri, pname: o.p.name, id: o.p.id, name: o.move.name, eff: o.move.eff, side: o.move.side, text: o.move.text });
  }
  return [...seen.values()];
}

const KCALLS = [{ k: "kickoff", label: "Kick off", hint: "deep, they return it" }, { k: "onside", label: "Onside kick", hint: "short — gamble to keep it" }];
const CONV_CALLS = [{ k: "pat", label: "Extra point", hint: "kick for 1" }, { k: "inside", label: "Go for 2: run", hint: "inside from the 2" }, { k: "short", label: "Go for 2: pass", hint: "quick throw" }];

/**
 * side: "off" | "def"; special: "kickoff" | "conv" | null
 * fg: { dist, p } for the field goal button; moves: from movesList()
 */
export function CallPanel({ side, special, fg, moves, onCall, prompt }) {
  const [armed, setArmed] = useState(null);
  const move = moves.find((m) => m.ri === armed) || null;
  let calls = side === "off" ? OFF_CALLS : DEF_CALLS;
  if (special === "kickoff") calls = KCALLS;
  else if (special === "conv" && side === "off") calls = CONV_CALLS;
  const usable = (k) => !move || fits({ eff: move.eff, side: move.side }, side, k);
  const go = (k) => { unlock(); onCall(k, move && usable(k) ? move.ri : null); setArmed(null); };
  const extras = side === "off" && !special ? [{ k: "punt", label: "Punt", hint: "flip the field" }, { k: "fg", label: "Field goal", hint: fg ? `${fg.dist} yd · ${Math.round(fg.p * 100)}%` : "", off: !fg || fg.p < 0.03 }] : [];
  const showMoves = special !== "kickoff" && moves.length > 0;
  return (
    <div>
      <div style={{ fontSize: 12, color: C.dim, marginBottom: 6 }}>{prompt}</div>
      {showMoves && (
        <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 6, marginBottom: 4 }}>
          {moves.map((m) => (
            <button key={m.ri} onClick={() => setArmed(armed === m.ri ? null : m.ri)} title={m.text}
              style={{ flex: "none", display: "flex", alignItems: "center", gap: 4, background: armed === m.ri ? "#5b3fb0" : "#231a3a", color: "#efe6ff", border: `1px solid ${armed === m.ri ? "#b89cff" : "#3d2f63"}`, borderRadius: 999, padding: "3px 10px 3px 3px", fontSize: 12, fontWeight: 700 }}>
              <Art id={m.id} size={24} /> ✦ {m.name}
            </button>
          ))}
        </div>
      )}
      {move && <div style={{ fontSize: 11, color: "#d6c3ff", marginBottom: 6 }}>{move.pname} will use {move.name}: {move.text}</div>}
      <div style={{ display: "grid", gridTemplateColumns: calls.length === 3 ? "1fr 1fr 1fr" : "1fr 1fr", gap: 6 }}>
        {[...calls, ...extras].map((c) => {
          const dis = c.off || (move && !usable(c.k) && c.k !== "punt" && c.k !== "fg") ;
          return (
            <button key={c.k} onClick={() => go(c.k)} disabled={dis} style={{ ...btn(), padding: "10px 8px", textAlign: "left", opacity: dis ? 0.4 : 1 }}>
              <div>{c.label}</div><div style={{ fontSize: 11, color: C.dim, fontWeight: 500 }}>{c.hint}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function bannerFor(text, s) {
  const pick = (re, t, color) => (re.test(text) ? { text: t, color } : null);
  return pick(/TOUCHDOWN|PICK SIX|ALL THE WAY/, "TOUCHDOWN!", C.accent) || pick(/INTERCEPTED/, "INTERCEPTED!", C.bad) || pick(/FUMBLE/, "FUMBLE!", C.bad) ||
    pick(/ONSIDE/, "ONSIDE!", C.accent) || pick(/SACK/, "SACK!", C.bad) || pick(/SAFETY/, "SAFETY!", C.bad) ||
    pick(/two-point try is GOOD/, "TWO POINTS!", C.good) || pick(/field goal is GOOD/, "IT'S GOOD!", C.good) ||
    // the block immunity can fire every snap in some matchups: say it once a game
    (!s.immuneShown && /slips .* block/.test(text) ? ((s.immuneShown = true), { text: "It doesn't affect…", color: "#b89cff" }) : null) ||
    pick(/super effective/, "It's super effective!", "#ffb347") || pick(/It doesn't affect/, "It doesn't affect…", "#b89cff") ||
    pick(/out of reach/, "Missed!", "#b89cff") || pick(/paralyzed/, "Paralyzed!", "#f7d02c") ||
    pick(/First down/, "FIRST DOWN", "#fff") || pick(/Turnover on downs/, "TURNOVER ON DOWNS", C.bad) || null;
}

export function playSounds(text) {
  if (/TOUCHDOWN|ALL THE WAY|PICK SIX/.test(text)) { sfx.crowd(true); return; }
  if (/INTERCEPTED|FUMBLE/.test(text)) { sfx.hit(true); sfx.groan(); return; }
  if (/SACK/.test(text)) { sfx.hit(true); sfx.crowd(false); return; }
  if (/super effective/.test(text)) sfx.super();
  if (/\(.*\)\.|tackle|returns it/.test(text)) sfx.hit(false);
  if (/GOOD|First down/.test(text)) sfx.crowd(false);
}

export function PlayLog({ log }) {
  return (
    <div style={{ padding: "12px 12px 0" }}>
      <div style={{ fontSize: 12, color: C.dim, textTransform: "uppercase", letterSpacing: 1, marginBottom: 6 }}>Play by play</div>
      {log.slice(-40).reverse().map((l, i) => (
        <div key={log.length - i} style={{ fontSize: 13, padding: "6px 0", borderBottom: `1px solid ${C.line}`, display: "flex", gap: 8,
          color: l.big ? C.text : "#c9d6cc", fontWeight: l.big ? 700 : 400 }}>
          <span style={{ width: 4, flex: "none", borderRadius: 2, background: l.team === 0 ? C.home : C.away }} />
          <span style={{ color: C.dim, width: 54, flex: "none", fontSize: 11, paddingTop: 2 }}>{l.q > 4 ? "OT" : `Q${l.q}`} {fmtClock(l.clock)}</span>
          <span>{l.text}</span>
        </div>
      ))}
    </div>
  );
}

/** Speed, camera and sound: the same three toggles everywhere a field is drawn. */
export function useViewPrefs() {
  const [speed, setSpeed] = useState(() => load("pb:speed", 1));
  const [cam, setCam] = useState(() => load("pb:cam", "broadcast"));
  const [mute, setMute] = useState(() => load("pb:mute", false));
  useEffect(() => save("pb:speed", speed), [speed]);
  useEffect(() => save("pb:cam", cam), [cam]);
  useEffect(() => { save("pb:mute", mute); setMuted(mute); }, [mute]);
  return { speed, setSpeed, cam, setCam, mute, setMute };
}

export function FieldOverlay({ prefs, weather, children }) {
  const { speed, setSpeed, cam, setCam, mute, setMute } = prefs;
  const pill = (on) => ({ background: on ? C.accent : "#000a", color: on ? "#111" : "#fff", border: "none", borderRadius: 8, padding: "4px 8px", fontSize: 12, fontWeight: 800 });
  return (
    <>
      <div style={{ position: "absolute", top: 6, left: 8, display: "flex", gap: 4 }}>
        <span style={{ fontSize: 11, fontWeight: 700, background: "#0009", padding: "4px 8px", borderRadius: 8 }}>{WEATHER[weather].name}</span>
        <button onClick={() => setCam(cam === "broadcast" ? "overhead" : "broadcast")} style={pill(false)}>{cam === "broadcast" ? "🎥 TV" : "🗺️ Top"}</button>
        <button onClick={() => { unlock(); setMute(!mute); }} style={pill(false)}>{mute ? "🔇" : "🔊"}</button>
      </div>
      <div style={{ position: "absolute", top: 6, right: 8, display: "flex", gap: 4 }}>
        {[1, 2, 4].map((v) => <button key={v} onClick={() => setSpeed(v)} style={pill(speed === v)}>{v}×</button>)}
      </div>
      {children}
    </>
  );
}

// ---------------------------------------------------------------------------
// the local game
// ---------------------------------------------------------------------------
/**
 * coach: [bool, bool] — which teams this device calls plays for
 * onDone(g): called from the final screen (season mode records the result)
 */
export function GameScreen({ game: g, coach, onExit, onRematch, onDone, doneLabel }) {
  const canvasRef = useRef(null);
  const [, setTick] = useState(0);
  const prefs = useViewPrefs();
  const [auto, setAuto] = useState(!coach[0] && !coach[1]);
  const st = useRef({ pause: 0.6, banner: null, preview: null, logMark: g.log.length, replay: null, highlights: [], need: null });
  const speedRef = useRef(prefs.speed); speedRef.current = prefs.speed;
  const camRef = useRef(prefs.cam); camRef.current = prefs.cam;
  const autoRef = useRef(auto); autoRef.current = auto;
  const bump = () => setTick((t) => t + 1);

  /** Who calls this snap, and what the computer has already decided. */
  const decide = () => {
    const s = st.current, key = `${g.log.length}:${g.poss}:${g.special()}:${g.down}`;
    if (s.need && s.need.key === key) return s.need;
    const o = g.poss, d = 1 - o, sp = g.special();
    const human = (tm) => coach[tm] && !autoRef.current;
    let need = { key, off: null, def: null, waitOff: false, waitDef: false };
    if (human(o)) need.waitOff = true; else need.off = aiOffense(g);
    const kickish = (c) => ["kickoff", "onside", "punt", "fg", "pat"].includes(c);
    if (sp === "kickoff") need.def = "base";
    else if (need.off && kickish(need.off)) need.def = "base";
    else if (human(d)) need.waitDef = true; else need.def = aiDefense(g);
    g.lu = g.lineups();
    s.need = need;
    return need;
  };

  const start = (off, def, moves) => {
    const s = st.current;
    s.preview = null; s.logMark = g.log.length; s.need = null;
    const o = g.poss;
    const m = { off: moves.off ?? (coach[o] && !autoRef.current ? null : aiMove(g, o, "off", off)), def: moves.def ?? (coach[1 - o] && !autoRef.current ? null : aiMove(g, 1 - o, "def", off)) };
    const P = g.begin(off, def, m);
    sfx.whistle();
    if (P.used.length) {
      const u = P.used[P.used.length - 1];
      s.banner = { text: `${g.teams[u.tm].pks[u.ri].name} used ${u.move.name}!`, color: "#c9a8ff", t: 1.4 };
      sfx.move();
    } else s.banner = null;
    s.kickSound = false;
    bump();
  };

  const userCall = (side, k, ri) => {
    if (g.phase !== "snap" || st.current.replay) return;
    const need = decide();
    const off = side === "off" ? k : need.off;
    let def = side === "def" ? k : need.def;
    if (!def) def = aiDefense(g);
    // a human offense picking a kick means the defense has nothing to call
    start(off, def, side === "off" ? { off: ri } : { def: ri });
  };

  // main loop
  useEffect(() => {
    let raf, last = performance.now(), acc = 0, uiT = 0;
    const s = st.current;
    const loop = (now) => {
      const real = Math.min(0.1, (now - last) / 1000); last = now;
      const sp = speedRef.current;
      let view = null, info = { teams: g.teams, weather: g.weather, toGo: g.toGo, mode: camRef.current, lines: true };
      if (s.replay) {
        const R = s.replay, P = R.list[R.i].P;
        R.t += real * (R.slow ? 0.45 : 1);
        if (R.t > recLength(P) + 0.8) {
          R.i++; R.t = 0;
          if (R.i >= R.list.length) { s.replay = null; bump(); }
        }
        if (s.replay) {
          const cur = R.list[R.i];
          view = frameView(cur.P, frameAt(cur.P, R.t));
          info.label = `${R.slow ? "SLOW-MO " : ""}REPLAY${R.list.length > 1 ? ` ${R.i + 1}/${R.list.length}` : ""}${cur.title ? ` · ${cur.title}` : ""}`;
          info.toGo = cur.toGo;
        }
      } else if (g.phase === "play") {
        acc += real * sp;
        const P = g.play;
        while (acc >= 1 / 30 && g.phase === "play") {
          g.step(1 / 30); acc -= 1 / 30;
          if (!s.kickSound && P.ball && P.ball.launch != null && P.ball.t > 0) { s.kickSound = true; sfx.kick(); }
        }
        if (s.banner && s.banner.t) s.banner.t -= real;
        if (g.phase !== "play") {
          const text = g.log.slice(s.logMark).map((l) => l.text).join(" ");
          const b = bannerFor(text, s);
          s.pause = 1.6; s.lastPlay = P; acc = 0;
          s.banner = b ? { ...b, t: 1.6 } : null;
          playSounds(text);
          if (P.frames && (b && !/FIRST DOWN/.test(b.text) || P.used.length)) {
            s.highlights.push({ P, title: b ? b.text.replace(/!$/, "") : `${P.used[0].move.name}`, toGo: g.toGo, q: g.qtr });
            if (s.highlights.length > 14) s.highlights.shift();
          }
          bump();
        }
        view = P;
      } else if (g.phase === "snap") {
        s.pause -= real * Math.min(sp, 3);
        if (s.banner && s.banner.t) s.banner.t -= real;
        if (s.pause > 0 && s.lastPlay) view = s.lastPlay;
        else {
          const need = decide();
          if (!need.waitOff && !need.waitDef && s.pause <= 0) start(need.off, need.def, {});
          else {
            if (!s.preview || s.previewKey !== need.key) {
              const saved = g.r; g.r = STUB;
              const sp2 = g.special();
              s.preview = new Play(g, sp2 === "kickoff" ? "kickoff" : "inside", "base", {});
              g.r = saved; s.previewKey = need.key;
            }
            view = s.preview; info.preview = true;
          }
        }
      } else view = s.lastPlay || g.play;
      if (s.banner && (!s.banner.t || s.banner.t > 0)) info.banner = { ...s.banner, alpha: s.banner.t ? Math.min(1, s.banner.t * 2) : 1 };
      drawScene(canvasRef.current, view, info, s, real);
      uiT += real;
      if (uiT > 0.25) { uiT = 0; bump(); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [g]);

  const skip = () => {
    let guard = 0;
    st.current.replay = null;
    while (g.phase !== "final" && guard++ < 700) {
      if (g.phase === "snap") { const off = aiOffense(g), def = aiDefense(g); g.lu = g.lineups(); g.begin(off, def, { off: aiMove(g, g.poss, "off", off), def: aiMove(g, 1 - g.poss, "def", off) }); }
      const mark = g.log.length;
      while (g.phase === "play") g.step(1 / 30);
      // skipped plays still make the highlight reel
      const P = g.play, text = g.log.slice(mark).map((l) => l.text).join(" "), b = bannerFor(text, {});
      if (P && P.frames && (b && !/FIRST DOWN|doesn't affect/.test(b.text) || P.used.length)) st.current.highlights.push({ P, title: b ? b.text.replace(/!$/, "") : P.used[0].move.name, toGo: g.toGo });
      if (st.current.highlights.length > 14) st.current.highlights.shift();
    }
    st.current.banner = null; st.current.pause = 0;
    bump();
  };

  const s = st.current;
  const final = g.phase === "final";
  const need = g.phase === "snap" && !final && s.pause <= 0 && !s.replay ? decide() : null;
  const waiting = need && (need.waitOff ? "off" : need.waitDef ? "def" : null);
  const fg = waiting === "off" && !g.special() ? { dist: Math.round(g.ytg() + 17), p: fgChance(g) } : null;
  const myTm = waiting === "off" ? g.poss : 1 - g.poss;
  const replayable = !s.replay && s.lastPlay && s.lastPlay.frames && g.phase !== "play";
  const prompt = waiting === "off"
    ? g.special() === "kickoff" ? "You're kicking off" : g.special() === "conv" ? "Touchdown! One or two?" : `${g.teams[g.poss].name} ball — call the play`
    : `${g.teams[g.poss].name} has it — call your defense${g.special() === "conv" ? " (they're going for two)" : ""}`;

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", paddingTop: "env(safe-area-inset-top)", paddingBottom: "calc(env(safe-area-inset-bottom) + 16px)" }}>
      <Scoreboard s={snapOf(g)} />
      <div style={{ position: "relative" }}>
        <canvas ref={canvasRef} style={{ width: "100%", height: "min(56dvh, 125vw)", display: "block", background: "#2f6b3a" }} />
        <FieldOverlay prefs={prefs} weather={g.weather}>
          {replayable && (
            <div style={{ position: "absolute", bottom: 8, right: 8, display: "flex", gap: 4 }}>
              <button onClick={() => { s.replay = { list: [{ P: s.lastPlay, toGo: g.toGo }], i: 0, t: 0, slow: false }; bump(); }} style={{ ...btn("#000b"), padding: "6px 10px", fontSize: 12 }}>↺ Replay</button>
              <button onClick={() => { s.replay = { list: [{ P: s.lastPlay, toGo: g.toGo }], i: 0, t: 0, slow: true }; bump(); }} style={{ ...btn("#000b"), padding: "6px 10px", fontSize: 12 }}>🐢 Slow-mo</button>
            </div>
          )}
          {s.replay && (
            <button onClick={() => { s.replay = null; bump(); }} style={{ position: "absolute", bottom: 8, right: 8, ...btn("#000b"), padding: "6px 10px", fontSize: 12 }}>Skip replay ⏭</button>
          )}
        </FieldOverlay>
      </div>

      <div style={{ padding: "10px 12px 0" }}>
        {final ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {s.highlights.length > 0 && <button onClick={() => { s.replay = { list: s.highlights, i: 0, t: 0, slow: false }; bump(); window.scrollTo(0, 0); }} style={{ ...btn("#5b3fb0", "#fff"), flex: "1 1 100%" }}>▶ Watch highlights ({s.highlights.length})</button>}
            {onDone ? <button onClick={() => onDone(g)} style={{ ...btn(C.accent, "#111"), flex: 1 }}>{doneLabel || "Continue"}</button> : <>
              <button onClick={onRematch} style={{ ...btn(C.accent, "#111"), flex: 1 }}>Rematch</button>
              <button onClick={onExit} style={{ ...btn(), flex: 1 }}>Change teams</button>
            </>}
          </div>
        ) : waiting ? (
          <CallPanel key={need.key + waiting} side={waiting} special={g.special()} fg={fg} moves={movesList(g, myTm, waiting)} prompt={prompt}
            onCall={(k, ri) => userCall(waiting, k, ri)} />
        ) : (
          <div style={{ fontSize: 12, color: C.dim, minHeight: 20 }}>{g.phase === "play" && g.play ? describeCall(g.play) : " "}</div>
        )}
        {!final && (
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            {(coach[0] || coach[1]) && <button onClick={() => setAuto(!auto)} style={{ ...btn(auto ? C.accent : C.panel2, auto ? "#111" : C.text), flex: 1, padding: 8, fontSize: 13 }}>{auto ? "Auto-coach on" : "Auto-coach off"}</button>}
            <button onClick={skip} style={{ ...btn(), flex: 1, padding: 8, fontSize: 13 }}>Skip to final</button>
            <button onClick={onExit} style={{ ...btn(), padding: 8, fontSize: 13 }}>Quit</button>
          </div>
        )}
      </div>

      {final && <BoxScore g={g} />}
      <PlayLog log={g.log} />
    </div>
  );
}

function describeCall(P) {
  const o = P.g.teams[P.o].name;
  const off = { inside: "inside run", outside: "outside run", short: "short pass", deep: "deep shot", punt: "punt", fg: "field goal", pat: "extra point", kickoff: "kickoff", onside: "onside kick" }[P.offCall];
  const def = P.kick ? "" : ` vs ${{ base: "base D", blitz: "a blitz", prevent: "prevent" }[P.defCall]}`;
  return `${o}: ${off}${def}`;
}

// ---------------------------------------------------------------------------
// box score
// ---------------------------------------------------------------------------
export function BoxScore({ g, teams, stats, sta, mvp }) {
  teams = teams || g.teams; stats = stats || g.stats; sta = sta || g.sta; mvp = mvp || (g && g.mvp());
  return (
    <div style={{ padding: "12px 12px 0" }}>
      {mvp && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", background: C.panel, border: `1px solid ${C.accent}`, borderRadius: 14, padding: 10, marginBottom: 10 }}>
          <Art id={mvp.p.id} size={64} />
          <div>
            <div style={{ fontSize: 11, color: C.accent, letterSpacing: 1 }}>MVP · {teams[mvp.tm].name}</div>
            <div style={{ fontSize: 20, fontWeight: 900 }}>{mvp.p.name}</div>
            <div style={{ fontSize: 12, color: C.dim }}>{lineFor(stats[mvp.tm][mvp.ri])}</div>
          </div>
        </div>
      )}
      {teams.map((t, tm) => (
        <div key={tm} style={{ background: C.panel, borderRadius: 14, padding: 10, marginBottom: 8, borderLeft: `4px solid ${tm ? C.away : C.home}` }}>
          <div style={{ fontWeight: 800, marginBottom: 4 }}>{t.name} <span style={{ color: C.dim, fontWeight: 400, fontSize: 12 }}>· bar = stamina left</span></div>
          {t.pks.map((p, ri) => (
            <div key={ri} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0", borderTop: `1px solid ${C.line}` }}>
              <Art id={p.id} size={34} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{p.name} <span style={{ color: C.dim, fontWeight: 400, fontSize: 11 }}>{(t.offR[ri] || "bench")}/{(t.defR[ri] || "bench")}</span></div>
                <div style={{ fontSize: 12, color: C.dim }}>{lineFor(stats[tm][ri])}</div>
              </div>
              <div style={{ width: 36, height: 5, background: "#0a120d", borderRadius: 3 }}>
                <div style={{ width: `${sta[tm][ri] * 100}%`, height: "100%", background: sta[tm][ri] > 0.6 ? C.good : sta[tm][ri] > 0.35 ? C.accent : C.bad, borderRadius: 3 }} />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
