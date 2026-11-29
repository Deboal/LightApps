// Two phones, one game. The host's phone runs the engine; both players call
// their plays secretly; the host plays the snap out and sends the recording,
// and both phones watch the same play. (Running the engine on both phones and
// trusting them to agree is not safe: Math.exp and friends may differ in the
// last bit between Safari and Chrome, and a football play amplifies that.)
import React, { useEffect, useRef, useState } from "react";
import { Game, makeTeam, pickWeather, teamCost } from "./engine.js";
import { drawScene, frameView, frameAt, recLength } from "./render.js";
import { encodePlay, decodePlay } from "./wire.js";
import { room, newCode, cleanCode, available, local } from "./net.js";
import { Scoreboard, CallPanel, PlayLog, BoxScore, FieldOverlay, useViewPrefs, snapOf, movesList, bannerFor, playSounds } from "./game.jsx";
import { fgChance } from "./engine.js";
import { sfx, unlock } from "./sound.js";
import { C, Art, btn } from "./ui.jsx";

export function Versus({ myTeam, weather, onBack }) {
  const [role, setRole] = useState(null);
  const [code, setCode] = useState("");
  const [entry, setEntry] = useState("");
  const [link, setLink] = useState({ state: "idle", peer: false });
  const [peerTeam, setPeerTeam] = useState(null);
  const [started, setStarted] = useState(null); // { teams: [t0, t1] (makeTeam), weather }
  const [, setTick] = useState(0);
  const bump = () => setTick((t) => t + 1);
  const R = useRef({ room: null, g: null, need: null, mine: {}, queue: [], cur: null, snap: null, log: [], guestNeed: null, final: null, lastPlay: null, s: {} }).current;
  const handler = useRef(null);

  const join = (asRole, c) => {
    unlock();
    setRole(asRole); setCode(c);
    R.room = room({
      code: c, seat: asRole,
      onMessage: (ev, p) => handler.current && handler.current(ev, p),
      onLink: (l) => { setLink(l); if (l.peer && asRole === "guest") R.room.send("hello", { team: myTeam }); },
    });
  };
  useEffect(() => () => R.room && R.room.close(), []);

  // ---------------- host
  const hostStart = () => {
    const teams = [makeTeam(myTeam.name, myTeam.ids), makeTeam(peerTeam.name, peerTeam.ids)];
    const w = weather === "random" ? pickWeather(Math.random) : weather, seed = (Math.random() * 2 ** 31) | 0;
    R.g = new Game(teams[0], teams[1], { weather: w, seed, record: true });
    R.queue = []; R.cur = null; R.final = null; R.log = R.g.log.slice(); R.sent = R.g.log.length; R.snap = snapOf(R.g); R.lastPlay = null; R.s = {};
    setStarted({ teams, weather: w });
    R.room.send("start", { teams: [myTeam, peerTeam], weather: w, snap: R.snap, log: R.log });
    hostNext();
  };

  const hostNext = () => {
    const g = R.g;
    if (g.phase === "final") return;
    const o = g.poss, sp = g.special(), key = `${g.log.length}:${o}:${sp}:${g.down}`;
    const sideOf = (tm) => (tm === o ? "off" : "def");
    R.need = { key, off: null, def: sp === "kickoff" ? "base" : null, moves: {} };
    const ask = (tm) => {
      const side = sideOf(tm);
      if (side === "def" && sp === "kickoff") return null;
      return { key, side, special: sp, fg: side === "off" && !sp ? { dist: Math.round(g.ytg() + 17), p: fgChance(g) } : null, moves: movesList(g, tm, side) };
    };
    R.mine = ask(0);
    const theirs = ask(1);
    if (theirs) R.room.send("need", theirs);
    bump();
  };

  const hostTake = (tm, call, ri) => {
    const g = R.g, n = R.need;
    if (!n) return;
    const side = tm === g.poss ? "off" : "def";
    n[side] = call; n.moves[side] = ri;
    if (tm === 0) R.mine = null;
    const kick = ["kickoff", "onside", "punt", "fg", "pat"].includes(n.off);
    if (n.off && (n.def || kick)) {
      R.need = null; R.mine = null;
      g.begin(n.off, n.def || "base", n.moves);
      while (g.phase === "play") g.step(1 / 30);
      // the log and score are shown when the play has been watched, not before
      const fresh = g.log.slice(R.sent);
      R.sent = g.log.length;
      const P = g.play, text = fresh.map((l) => l.text).join(" ");
      const msg = { rec: encodePlay(P), text, snap: snapOf(g), log: fresh, final: g.phase === "final" ? { stats: g.stats, sta: g.sta, mvp: (() => { const m = g.mvp(); return m && { tm: m.tm, ri: m.ri }; })() } : null };
      R.room.send("play", msg);
      queuePlay({ P, text, snap: msg.snap, log: msg.log, final: msg.final });
    }
    bump();
  };

  // ---------------- both: watch plays as they come
  const queuePlay = (item) => { R.queue.push(item); if (!R.cur) nextPlayback(); };
  const nextPlayback = () => {
    R.cur = R.queue.shift() || null;
    if (R.cur) {
      R.cur.t = 0; sfx.whistle();
      const used = /used ([^!]+)!/.exec(R.cur.text);
      R.s.banner = used ? { text: `${used[0]}`, color: "#c9a8ff", t: 1.4 } : null;
      if (used) sfx.move();
    }
    bump();
  };
  const playbackDone = () => {
    const c = R.cur;
    R.snap = c.snap;
    R.log = [...R.log, ...c.log];
    const b = bannerFor(c.text, R.s);
    R.s.banner = b ? { ...b, t: 1.6 } : null;
    playSounds(c.text);
    R.lastPlay = c.P;
    if (c.final) R.final = c.final;
    R.cur = null;
    if (R.queue.length) nextPlayback();
    else if (role === "host") hostNext();
    bump();
  };

  handler.current = (ev, p) => {
    if (role === "host") {
      if (ev === "hello") {
        setPeerTeam(p.team);
        // a guest coming back mid-game gets the game as it stands, and the call it owes
        if (R.g) { R.room.send("start", { teams: [myTeam, p.team], weather: R.g.weather, snap: R.snap, log: R.log }); if (R.need && !R.cur) hostNext(); }
      }
      if (ev === "call" && R.need && p.key === R.need.key) hostTake(1, p.call, p.ri);
      if (ev === "quit") { setLink((l) => ({ ...l, peer: false })); }
    } else {
      if (ev === "start") {
        const teams = p.teams.map((t) => makeTeam(t.name, t.ids));
        R.queue = []; R.cur = null; R.final = null; R.log = p.log || []; R.snap = p.snap; R.guestNeed = null; R.lastPlay = null; R.s = {};
        setStarted({ teams, weather: p.weather });
      }
      if (ev === "need") { R.guestNeed = p; bump(); }
      if (ev === "play") queuePlay({ P: decodePlay(p.rec), text: p.text, snap: p.snap, log: p.log, final: p.final });
      if (ev === "quit") setLink((l) => ({ ...l, peer: false }));
    }
    bump();
  };

  // ---------------- lobby
  if (!started) {
    return (
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "calc(env(safe-area-inset-top) + 16px) 16px 40px" }}>
        <button onClick={onBack} style={{ ...btn(), padding: "6px 12px", fontSize: 13 }}>← Back</button>
        <div style={{ fontSize: 26, fontWeight: 900, marginTop: 12 }}>Play a friend</div>
        <div style={{ color: C.dim, fontSize: 14, margin: "6px 0 14px" }}>Two phones, one game. Each of you calls your own plays and moves in secret; the snap reveals them.</div>
        <div style={{ background: C.panel, borderRadius: 14, padding: 12 }}>
          <div style={{ fontSize: 12, color: C.dim }}>Your team</div>
          <div style={{ fontWeight: 800 }}>{myTeam.name} <span style={{ color: C.dim, fontWeight: 400, fontSize: 12 }}>· salary {teamCost(myTeam.ids).toLocaleString()}</span></div>
          <div style={{ display: "flex", gap: 2, marginTop: 6, flexWrap: "wrap" }}>{myTeam.ids.map((id, i) => <Art key={i} id={id} size={34} />)}</div>
          <div style={{ fontSize: 11, color: C.dim, marginTop: 4 }}>Change it on the main screen (home team).</div>
        </div>
        {!available ? (
          <div style={{ color: C.bad, marginTop: 14 }}>Two-phone play needs the hub's realtime backend, which isn't configured on this copy.</div>
        ) : !role ? (
          <div style={{ marginTop: 14 }}>
            <button onClick={() => join("host", newCode())} style={{ ...btn(C.accent, "#111"), width: "100%", fontSize: 17 }}>Host a game</button>
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <input value={entry} onChange={(e) => setEntry(cleanCode(e.target.value))} placeholder="CODE" maxLength={5}
                style={{ flex: 1, minWidth: 0, background: C.panel, color: C.text, border: `1px solid ${C.line}`, borderRadius: 12, padding: 12, fontSize: 20, fontWeight: 800, letterSpacing: 4, textAlign: "center" }} />
              <button disabled={entry.length !== 5} onClick={() => join("guest", entry)} style={{ ...btn(), opacity: entry.length === 5 ? 1 : 0.5 }}>Join</button>
            </div>
            {local && <div style={{ fontSize: 11, color: C.dim, marginTop: 6 }}>Local test link: open this page in a second tab to join.</div>}
          </div>
        ) : (
          <div style={{ marginTop: 14, background: C.panel, borderRadius: 14, padding: 14, textAlign: "center" }}>
            <div style={{ fontSize: 12, color: C.dim }}>Room code</div>
            <div style={{ fontSize: 40, fontWeight: 900, letterSpacing: 8 }}>{code}</div>
            <div style={{ fontSize: 13, color: link.state === "failed" ? C.bad : C.dim, margin: "6px 0" }}>
              {link.state === "failed" ? "Couldn't connect. Check your signal and try again." : !link.peer ? (role === "host" ? "Waiting for your friend to join…" : "Joining…") : role === "host" ? "Connected!" : "Connected — waiting for the host to kick off."}
            </div>
            {role === "host" && peerTeam && (
              <>
                <div style={{ fontWeight: 800, marginTop: 6 }}>vs {peerTeam.name} <span style={{ color: C.dim, fontWeight: 400, fontSize: 12 }}>· salary {teamCost(peerTeam.ids).toLocaleString()}</span></div>
                <div style={{ display: "flex", gap: 2, justifyContent: "center", margin: "6px 0", flexWrap: "wrap" }}>{peerTeam.ids.map((id, i) => <Art key={i} id={id} size={30} />)}</div>
                <button onClick={hostStart} style={{ ...btn(C.accent, "#111"), width: "100%", marginTop: 8 }}>Kick off</button>
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  const myTm = role === "host" ? 0 : 1;
  const ask = role === "host" ? R.mine : R.guestNeed;
  const answer = (call, ri) => {
    if (role === "host") hostTake(0, call, ri);
    else { R.room.send("call", { key: R.guestNeed.key, call, ri }); R.guestNeed = null; bump(); }
  };
  return (
    <VersusGame teams={started.teams} weather={started.weather} R={R} role={role} myTm={myTm} ask={R.cur ? null : ask} onAnswer={answer}
      onPlaybackDone={playbackDone} peer={link.peer} onBack={() => { R.room && R.room.close(); onBack(); }}
      onRematch={role === "host" ? hostStart : null} />
  );
}

function VersusGame({ teams, weather, R, role, myTm, ask, onAnswer, onPlaybackDone, peer, onBack, onRematch }) {
  const canvasRef = useRef(null);
  const prefs = useViewPrefs();
  const camRef = useRef(prefs.cam); camRef.current = prefs.cam;
  const doneRef = useRef(onPlaybackDone); doneRef.current = onPlaybackDone;
  const [, setTick] = useState(0);
  useEffect(() => {
    let raf, last = performance.now(), uiT = 0;
    const loop = (now) => {
      const real = Math.min(0.1, (now - last) / 1000); last = now;
      const s = R.s;
      let view = null;
      const info = { teams, weather, toGo: R.snap ? R.snap.toGo : 10, mode: camRef.current, lines: true };
      if (R.cur) {
        R.cur.t += real * prefs.speed;
        const P = R.cur.P;
        view = frameView(P, frameAt(P, R.cur.t));
        if (R.cur.t > recLength(P) + 0.4) doneRef.current();
      } else if (R.lastPlay) view = frameView(R.lastPlay, R.lastPlay.frames.length - 1);
      if (s.banner) { s.banner.t -= real; if (s.banner.t > 0) info.banner = { ...s.banner, alpha: Math.min(1, s.banner.t * 2) }; }
      drawScene(canvasRef.current, view, info, s, real);
      uiT += real; if (uiT > 0.3) { uiT = 0; setTick((t) => t + 1); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [teams, prefs.speed]);

  const snap = R.snap;
  const final = R.final && !R.cur;
  const them = teams[1 - myTm].name;
  return (
    <div style={{ maxWidth: 560, margin: "0 auto", paddingTop: "env(safe-area-inset-top)", paddingBottom: "calc(env(safe-area-inset-bottom) + 16px)" }}>
      {snap && <Scoreboard s={{ ...snap, final: !!final }} />}
      <div style={{ position: "relative" }}>
        <canvas ref={canvasRef} style={{ width: "100%", height: "min(56dvh, 125vw)", display: "block", background: "#2f6b3a" }} />
        <FieldOverlay prefs={prefs} weather={weather}>
          {!peer && <div style={{ position: "absolute", bottom: 8, left: 8, fontSize: 12, background: "#000b", color: C.bad, padding: "4px 8px", borderRadius: 8 }}>Your friend's connection dropped…</div>}
        </FieldOverlay>
      </div>
      <div style={{ padding: "10px 12px 0" }}>
        {final ? (
          <div style={{ display: "flex", gap: 8 }}>
            {onRematch ? <button onClick={onRematch} style={{ ...btn(C.accent, "#111"), flex: 1 }}>Rematch</button> : <div style={{ flex: 1, color: C.dim, fontSize: 13 }}>The host can start a rematch.</div>}
            <button onClick={onBack} style={{ ...btn(), flex: 1 }}>Leave</button>
          </div>
        ) : ask ? (
          <CallPanel key={ask.key + ask.side} side={ask.side} special={ask.special} fg={ask.fg} moves={ask.moves}
            prompt={ask.side === "off" ? (ask.special === "kickoff" ? "You're kicking off" : ask.special === "conv" ? "Touchdown! One or two?" : "Your ball — call the play") : `${them} has it — call your defense`}
            onCall={onAnswer} />
        ) : (
          <div style={{ fontSize: 13, color: C.dim, minHeight: 20 }}>{R.cur ? " " : `Waiting for ${them}…`}</div>
        )}
        {!final && <button onClick={onBack} style={{ ...btn(), padding: 8, fontSize: 13, marginTop: 8 }}>Leave game</button>}
      </div>
      {final && R.final.stats && (
        <BoxScore teams={teams} stats={R.final.stats} sta={R.final.sta} mvp={R.final.mvp && { ...R.final.mvp, p: teams[R.final.mvp.tm].pks[R.final.mvp.ri] }} />
      )}
      <PlayLog log={R.log} />
    </div>
  );
}
