// partyview.jsx — the party, and how to make it stronger.
//
// HP and level are on the game's own screen. What is here is what the game
// never shows: the effort each Pokémon has earned and where it went, what it
// was born with, how much a full stat would really be worth to it, and where
// on this save to go and get it.

import React, { useMemo, useState } from "react";
import { Button, Sheet, Tabs, panel } from "./ui.jsx";
import { FULL, MAX_TOTAL, STATS, boosts, ivWord, placesFor, profile, suggest, totalOf } from "./evs.js";
import { access } from "./journey.js";
import { placeName } from "./plan.js";
import { TOO_HARD, mismatch } from "./policy.js";

const dim = { color: "var(--dim)" };
const small = { fontSize: 12, lineHeight: 1.5 };

function Hp({ mon }) {
  const share = mon.maxHp ? mon.hp / mon.maxHp : 0;
  return (
    <div style={{ height: 5, background: "var(--line)", borderRadius: 3, marginTop: 5, overflow: "hidden" }}>
      <div style={{ width: `${Math.round(share * 100)}%`, height: "100%", background: share > 0.5 ? "var(--accent)" : share > 0.2 ? "#e8b14a" : "var(--accent2)" }} />
    </div>
  );
}

/** One stat: what it is, the effort in it against the goal, and its IV. */
function StatRow({ stat, goal, onPick, picked }) {
  const pct = (n) => `${Math.min(100, (n / FULL) * 100)}%`;
  return (
    <button
      onClick={onPick} aria-pressed={picked}
      style={{
        display: "grid", gridTemplateColumns: "78px 30px 1fr 52px 42px", gap: 8, alignItems: "center", width: "100%", textAlign: "left",
        padding: "9px 6px", border: 0, borderRadius: 8, cursor: "pointer", color: "inherit", fontSize: 13,
        background: picked ? "rgba(127,127,160,.16)" : "transparent",
      }}
    >
      <span>
        {stat.label}
        {stat.nature !== 0 && <span aria-label={stat.nature > 0 ? "raised by its nature" : "lowered by its nature"} style={dim}>{stat.nature > 0 ? " ▲" : " ▼"}</span>}
      </span>
      <strong style={{ textAlign: "right" }}>{stat.now}</strong>
      <span style={{ position: "relative", height: 8, background: "var(--line)", borderRadius: 4 }}>
        <span style={{ position: "absolute", inset: 0, width: pct(stat.ev), background: "var(--accent)", borderRadius: 4 }} />
        {goal > 0 && <span title={`goal ${goal}`} style={{ position: "absolute", top: -3, bottom: -3, width: 2, left: `calc(${pct(goal)} - 1px)`, background: "currentColor" }} />}
      </span>
      <span style={{ textAlign: "right" }}>{stat.ev}<span style={dim}> EV</span></span>
      <span style={{ textAlign: "right" }}>{stat.iv}<span style={dim}> IV</span></span>
    </button>
  );
}

function Guide({ mon, stat, info, places, atlas, world, goal, onTrain, busy }) {
  // The same judgement the run itself makes about where it would lose, so the
  // place at the top of this list is one it would really go to.
  const best = useMemo(() => placesFor(places, stat, (p) => mismatch(p.wild, mon.level, mon))
    .map((p) => ({ ...p, hard: p.hard >= TOO_HARD, tough: p.hard >= 1 }))
    .slice(0, 3), [places, stat, mon.level]);
  const s = info.stats[stat];
  const want = Math.min(FULL, goal[stat] || Math.min(FULL, s.ev + info.left));
  const need = Math.max(0, want - s.ev);
  const full = s.ev >= FULL;
  return (
    <div style={{ ...panel, padding: 12, marginTop: 8, ...small }}>
      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>Raising {s.label}</div>
      {full ? (
        <p style={{ margin: 0 }}>Full. Points past {FULL} do nothing.</p>
      ) : info.left === 0 ? (
        <p style={{ margin: 0 }}>{mon.name} has used all {MAX_TOTAL} points it can ever hold. This game has nothing that takes them back.</p>
      ) : (
        <>
          <p style={{ margin: "0 0 8px" }}>
            {need > 0 ? `${need} more points reach ${want}. ` : "Your goal for this one is met. "}
            A full stat would be worth <strong>+{s.toGain}</strong> now and <strong>+{s.toGain100}</strong> at level 100.
          </p>
          {best.length === 0 && <p style={{ margin: 0, ...dim }}>Nothing you can walk to right now gives {s.label}.</p>}
          {best.map((p) => (
            <div key={p.name} style={{ padding: "6px 0", borderTop: "1px solid var(--line)" }}>
              <strong>{placeName(p.name)}</strong> <span style={dim}>{p.steps ? `${p.steps} steps away` : "right here"}</span>
              {p.hard && <span style={{ color: "var(--accent2)" }}> · too strong for it yet</span>}
              {!p.hard && p.tough && <span style={dim}> · a hard fight for it</span>}
              <div style={dim}>
                {p.who.map((w) => `${w.name} +${w.n} (${w.percent}%, L${w.low}–${w.high})`).join(", ")}
                {need > 0 && ` · about ${Math.ceil(need / p.perFight)} wins`}
              </div>
            </div>
          ))}
          {best.some((p) => !p.hard) && need > 0 && (
            <Button tone="accent" disabled={busy} onClick={() => onTrain(stat, want)} style={{ width: "100%", marginTop: 10, padding: 12 }}>
              {busy ? "Already playing" : `Train ${s.label} to ${want} for me`}
            </Button>
          )}
          <div style={{ marginTop: 10 }}>
            {boosts(mon, atlas).map((b) => (
              <div key={b.name} style={{ marginTop: 4 }}>
                <strong>{b.name}</strong> {b.done ? "is being held: it " : ""}{b.what}.
                {!b.done && b.where.length > 0 && (
                  <span style={dim}>
                    {" "}{b.name === "Vitamins" ? "Sold" : "One is"} {(() => {
                      const w = b.where.find((x) => x.kind === "shop") || b.where[0];
                      const m = world && world.mapAt(w.mapGroup, w.mapNum);
                      return `${w.kind === "hidden" ? "hidden in" : "at"} ${placeName(m ? m.name : "")}${w.price ? `, ₽${w.price.toLocaleString()} each` : ""}`;
                    })()}.
                  </span>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Detail({ mon, state, world, atlas, log, onTrain, busy }) {
  const [, redraw] = useState(0);
  const [picked, setPicked] = useState(null);
  const info = profile(mon);
  const where = state && state.position ? `${state.position.map.mapGroup}/${state.position.map.mapNum}` : "";
  // A search of the whole world, so only when the map underfoot changes.
  const places = useMemo(
    () => (world && state && state.position ? world.placesNear(state.position, { code: state.code, ...access(world, state) }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [world, where]
  );
  if (!info) return <p style={{ ...dim, ...small }}>Reading…</p>;
  const idea = suggest(mon);
  const saved = log.goalOf(mon);
  const goal = saved || idea.goal;
  const history = log.historyOf(mon);
  const first = STATS.findIndex((s, i) => goal[i] > mon.record.evs[s.key]);
  const stat = picked === null ? (first < 0 ? 0 : first) : picked;
  const set = (i, n) => {
    const next = goal.slice();
    next[i] = Math.max(mon.record.evs[STATS[i].key], Math.min(FULL, n));
    log.setGoal(mon, next);
    redraw((x) => x + 1);
  };
  const planned = goal.reduce((n, g, i) => n + Math.max(g, mon.record.evs[STATS[i].key]), 0);
  // The game adds effort to the numbers only when it recounts them, which is
  // at a level. Until then it is earned and does not show.
  const waiting = mon.stats && info.stats.some((s, i) => s.now !== mon.stats[i]);

  return (
    <div style={{ padding: "6px 0 12px" }}>
      <p style={{ ...small, ...dim, margin: "0 0 6px" }}>
        {info.nature} nature{info.effect ? ` (▲ ${STATS[info.effect[0]].label}, ▼ ${STATS[info.effect[1]].label})` : " (no effect)"}
        {" · "}{info.total} of {MAX_TOTAL} EVs used, {info.left} left
      </p>
      {info.stats.map((s, i) => (
        <StatRow key={s.key} stat={s} goal={goal[i]} picked={i === stat} onPick={() => setPicked(i)} />
      ))}
      {waiting && <p style={{ ...small, margin: "6px 0 0" }}>Some of this effort is not in its stats yet. The game adds it at the next level.</p>}

      <div style={{ ...small, marginTop: 10 }}>
        <strong>Goal</strong> <span style={dim}>(the mark on each bar)</span>{" "}
        {saved ? "set by you." : `${idea.why}`}
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
          <span>{info.stats[stat].label} to {Math.max(goal[stat], info.stats[stat].ev)}</span>
          <Button onClick={() => set(stat, goal[stat] - 20)} aria-label="Lower the goal" style={{ padding: "8px 14px" }}>−</Button>
          <Button onClick={() => set(stat, goal[stat] + 20)} aria-label="Raise the goal" style={{ padding: "8px 14px" }}>+</Button>
          {saved && <Button onClick={() => { log.setGoal(mon, null); redraw((x) => x + 1); }} style={{ padding: "8px 12px", fontSize: 12 }}>Use the suggestion</Button>}
        </div>
        {planned > MAX_TOTAL && <div style={{ color: "var(--accent2)", marginTop: 6 }}>These goals add up to {planned}, and the most it can hold is {MAX_TOTAL}.</div>}
      </div>

      <Guide mon={mon} stat={stat} info={info} places={places} atlas={atlas} world={world} goal={goal} onTrain={(i, n) => onTrain(mon, i, n)} busy={busy} />

      <div style={{ ...panel, padding: 12, marginTop: 8, ...small }}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>IVs: {info.ivTotal} of 186</div>
        <p style={{ margin: 0 }}>
          Best: {info.stats.slice().sort((a, b) => b.iv - a.iv).slice(0, 2).map((s) => `${s.label} ${s.iv} (${ivWord(s.iv)})`).join(", ")}.
          {" "}Weakest: {info.stats.slice().sort((a, b) => a.iv - b.iv).slice(0, 1).map((s) => `${s.label} ${s.iv}`).join("")}.
        </p>
        <p style={{ margin: "6px 0 0", ...dim }}>
          These are fixed for life. An IV is worth its own number at level 100 and about a third of it at 36. To do
          better, catch several and keep the best, or breed: a baby takes three of its six from its parents.
        </p>
      </div>

      <div style={{ ...small, marginTop: 10 }}>
        <strong>Earned while you have been playing here</strong>
        {history.length === 0 && <div style={dim}>Nothing yet. It is written down from now on, on this device.</div>}
        {history.slice(0, 6).map((h) => (
          <div key={h.from} style={{ padding: "3px 0" }}>
            <span style={dim}>{new Date(h.to).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>{" "}
            {h.got.map((n, i) => (n ? `${STATS[i].label} +${n}` : null)).filter(Boolean).join(", ")}
          </div>
        ))}
      </div>
    </div>
  );
}

function Wild({ foe }) {
  const info = profile(foe);
  if (!info) return null;
  return (
    <div style={{ ...panel, padding: 12, marginBottom: 12, ...small }}>
      <strong>Wild {foe.name} L{foe.level}</strong> · {info.nature} · IVs {info.ivTotal} of 186
      <div style={dim}>{info.stats.map((s) => `${s.label} ${s.iv}`).join(" · ")}</div>
    </div>
  );
}

export function PartyPanel({ party, state, foe, world, atlas, log, raw, busy, onTrain, onClose }) {
  const [open, setOpen] = useState(0);
  const [tab, setTab] = useState("party");
  return (
    <Sheet title="Party" onClose={onClose}>
      <Tabs options={[["party", "EVs and IVs"], ["raw", "Raw readings"]]} value={tab} onChange={setTab} />
      {tab === "raw" ? raw : (
        <>
          {foe && <Wild foe={foe} />}
          {!party && <p style={{ ...dim, fontSize: 13 }}>No party in memory yet. It appears once a save is loaded and the game is past its title screen.</p>}
          {(party || []).map((mon) => (
            <div key={mon.slot} style={{ borderTop: "1px solid var(--line)" }}>
              <button
                onClick={() => setOpen(open === mon.slot ? -1 : mon.slot)} aria-expanded={open === mon.slot}
                style={{ display: "flex", gap: 10, alignItems: "center", width: "100%", padding: "11px 0", background: "none", border: 0, color: "inherit", cursor: "pointer", textAlign: "left" }}
              >
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>{mon.name || "—"}</span> <span style={{ ...dim, fontSize: 13 }}>Lv {mon.level}</span>
                  <Hp mon={mon} />
                </span>
                <span style={{ ...small, ...dim, textAlign: "right", width: 108 }}>
                  {mon.fainted ? <span style={{ color: "var(--accent2)" }}>fainted</span> : `${mon.hp}/${mon.maxHp} HP`}
                  <br />{mon.record ? `${totalOf(mon.record.evs)}/${MAX_TOTAL} EVs` : "…"}
                </span>
                <span aria-hidden style={dim}>{open === mon.slot ? "▾" : "▸"}</span>
              </button>
              {open === mon.slot && <Detail key={mon.record ? mon.record.personality : mon.slot} mon={mon} state={state} world={world} atlas={atlas} log={log} onTrain={onTrain} busy={busy} />}
            </div>
          ))}
        </>
      )}
    </Sheet>
  );
}
