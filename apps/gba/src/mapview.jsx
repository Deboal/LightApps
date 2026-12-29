// mapview.jsx — the world as it stands on this save.
//
// Two pictures of the same survey. "Here" is the map underfoot with everything
// still to be done on it marked; "Kanto" is every outdoor map in its place,
// lit where the player can walk. What is lit is the route search itself, so
// the map cannot promise somewhere the autoplayer cannot reach.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button, Sheet, Tabs, panel } from "./ui.jsx";
import { placeName } from "./plan.js";
import { goalOf } from "./story.js";
import { SPECIES } from "./wild.js";

const dim = { color: "var(--dim)" };
const small = { fontSize: 12, lineHeight: 1.5 };

/** Ground, lit and unlit. Lit means it can be walked to. */
const GROUND = {
  wall: ["#15151f", "#15151f"], open: ["#5b6178", "#2b2d3a"], grass: ["#3f8f5a", "#234433"],
  door: ["#d9dce8", "#5a5d6b"], ledge: ["#8a7350", "#463d30"],
  water: ["#3d6fb5", "#1e2f4d"], lock: ["#8f7bd9", "#4a4170"], shut: ["#15151f", "#15151f"],
  tree: ["#1f6b3a", "#1f6b3a"], rock: ["#7a6a5a", "#4a4138"], boulder: ["#7a6a5a", "#4a4138"], snorlax: ["#3d6f8f", "#3d6f8f"],
};
/** Marks differ in shape as well as colour. */
const MARK = {
  trainer: ["#ff6b81", "▲", "Trainer to beat"], item: ["#ffd166", "●", "Item"], hidden: ["#c79bff", "◆", "Hidden item"],
  shop: ["#5cc8ff", "■", "Shop"], gift: ["#ffffff", "★", "Somebody with a gift"], pokemon: ["#ff9f45", "✚", "One-off Pokémon"],
};
const LEFT = (t) => t.status === "open";

function describe(t, atlas) {
  switch (t.kind) {
    case "item": return atlas.describeItem(t.item);
    case "hidden": return `${atlas.describeItem(t.item) || "Coins"}${t.count > 1 ? ` ×${t.count}` : ""} (hidden)`;
    case "trainer": return `${t.kindName} ${t.name}: ${t.party.map(([s, l]) => `${SPECIES[s]} L${l}`).join(", ")}`;
    case "shop": return `Shop: ${t.sells.map((i) => atlas.itemName(i)).join(", ")}`;
    case "gift": return `Gives ${t.gives.map((i) => atlas.describeItem(i)).join(", ")}`;
    case "pokemon": return t.species.map((s) => SPECIES[s]).join(", ");
    default: return "";
  }
}

const Legend = () => (
  <div style={{ ...small, ...dim, display: "flex", flexWrap: "wrap", gap: "2px 12px", margin: "8px 0" }}>
    {Object.values(MARK).map(([color, shape, label]) => <span key={label}><span aria-hidden style={{ color }}>{shape}</span> {label}</span>)}
    <span>Brighter ground is ground you can reach</span>
  </div>
);

function drawMark(ctx, kind, x, y, size, faint) {
  const [color, shape] = MARK[kind];
  ctx.globalAlpha = faint ? 0.45 : 1;
  ctx.font = `${Math.max(9, size * 1.15)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#0b0b12";
  ctx.strokeText(shape, x, y);
  ctx.fillStyle = color;
  ctx.fillText(shape, x, y);
  ctx.globalAlpha = 1;
}

/** One map, big, with the player on it. */
function HereMap({ index, world, survey, here, onPick, picked }) {
  const ref = useRef(null);
  const box = useRef(null);
  const ground = useMemo(() => world.ground(index), [world, index]);
  const size = ground ? Math.max(8, Math.min(22, Math.floor(Math.min(490, window.innerWidth - 58) / ground.width))) : 10;
  const things = survey.found.filter((t) => t.index === index && LEFT(t));

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !ground) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = ground.width * size * ratio;
    canvas.height = ground.height * size * ratio;
    const ctx = canvas.getContext("2d");
    ctx.scale(ratio, ratio);
    for (let y = 0; y < ground.height; y++) for (let x = 0; x < ground.width; x++) {
      const lit = survey.reached.steps(index, x, y) >= 0;
      ctx.fillStyle = (GROUND[ground.at(x, y)] || GROUND.wall)[lit ? 0 : 1];
      ctx.fillRect(x * size, y * size, size, size);
    }
    for (const t of things) drawMark(ctx, t.kind, (t.x + 0.5) * size, (t.y + 0.5) * size, size, t.steps < 0);
    if (picked) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.strokeRect(picked.x * size - 1, picked.y * size - 1, size + 2, size + 2); }
    if (here) {
      ctx.beginPath();
      ctx.arc((here.x + 0.5) * size, (here.y + 0.5) * size, size * 0.62, 0, Math.PI * 2);
      ctx.fillStyle = "#fff"; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = "#7c5cff"; ctx.stroke();
    }
  });
  // Keep the player in view on a map bigger than the window onto it.
  useEffect(() => {
    if (!box.current || !here) return;
    box.current.scrollLeft = here.x * size - box.current.clientWidth / 2;
    box.current.scrollTop = here.y * size - box.current.clientHeight / 2;
  }, [index, size, here && here.x, here && here.y]);
  if (!ground) return <p style={{ ...dim, ...small }}>There is no picture of this place.</p>;
  return (
    <div ref={box} style={{ overflow: "auto", maxHeight: "44dvh", borderRadius: 8, background: GROUND.wall[0] }}>
      <canvas
        ref={ref} role="img" aria-label={`Map of ${placeName(world.meta.maps[index].name)}`}
        style={{ width: ground.width * size, height: ground.height * size, display: "block", margin: "0 auto" }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const x = (e.clientX - r.left) / size - 0.5;
          const y = (e.clientY - r.top) / size - 0.5;
          const near = things.map((t) => [Math.hypot(t.x - x, t.y - y), t]).sort((a, b) => a[0] - b[0])[0];
          onPick(near && near[0] < 2 ? near[1] : null);
        }}
      />
    </div>
  );
}

/** Every outdoor map in its place. Tap one to read about it. */
function RegionMap({ world, atlas, survey, here, index, onChoose }) {
  const ref = useRef(null);
  const spots = useMemo(() => Object.entries(atlas.region).map(([key, [x, y]]) => {
    const [g, n] = key.split("/").map(Number);
    const at = world.indexOf(g, n);
    const ground = at >= 0 ? world.ground(at) : null;
    return ground && { index: at, x, y, ground };
  }).filter(Boolean), [atlas, world]);
  const box = useMemo(() => {
    const x0 = Math.min(...spots.map((s) => s.x)), y0 = Math.min(...spots.map((s) => s.y));
    return { x0, y0, w: Math.max(...spots.map((s) => s.x + s.ground.width)) - x0, h: Math.max(...spots.map((s) => s.y + s.ground.height)) - y0 };
  }, [spots]);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const k = 2;
    canvas.width = box.w * k;
    canvas.height = box.h * k;
    const ctx = canvas.getContext("2d");
    for (const s of spots) {
      for (let y = 0; y < s.ground.height; y++) for (let x = 0; x < s.ground.width; x++) {
        const lit = survey.reached.steps(s.index, x, y) >= 0;
        ctx.fillStyle = (GROUND[s.ground.at(x, y)] || GROUND.wall)[lit ? 0 : 1];
        ctx.fillRect((s.x - box.x0 + x) * k, (s.y - box.y0 + y) * k, k, k);
      }
      if (s.index === index) {
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 3;
        ctx.strokeRect((s.x - box.x0) * k, (s.y - box.y0) * k, s.ground.width * k, s.ground.height * k);
      }
    }
    const mine = here && spots.find((s) => world.indexOf(here.map.mapGroup, here.map.mapNum) === s.index);
    if (mine) {
      ctx.beginPath();
      ctx.arc((mine.x - box.x0 + here.x) * k, (mine.y - box.y0 + here.y) * k, 10, 0, Math.PI * 2);
      ctx.fillStyle = "#fff"; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = "#7c5cff"; ctx.stroke();
    }
  });
  return (
    <canvas
      ref={ref} role="img" aria-label="Map of Kanto"
      style={{ width: "100%", display: "block", borderRadius: 8, background: "#0e0e16" }}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * box.w + box.x0;
        const y = ((e.clientY - r.top) / r.height) * box.h + box.y0;
        const hit = spots.find((s) => x >= s.x && y >= s.y && x < s.x + s.ground.width && y < s.y + s.ground.height);
        if (hit) onChoose(hit.index);
      }}
    />
  );
}

function List({ title, rows, atlas, empty, showMap, onPick }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 6);
  return (
    <div style={{ ...small, marginTop: 12 }}>
      <strong style={{ fontSize: 13 }}>{title}</strong>
      {rows.length === 0 && <div style={dim}>{empty}</div>}
      {shown.map((t, i) => (
        <button key={i} onClick={() => onPick && onPick(t)} style={{ display: "flex", gap: 8, width: "100%", padding: "6px 0", border: 0, borderTop: i ? "1px solid var(--line)" : 0, background: "none", color: "inherit", textAlign: "left", fontSize: 12, lineHeight: 1.45, cursor: "pointer" }}>
          <span aria-hidden style={{ color: MARK[t.kind][0], width: 12 }}>{MARK[t.kind][1]}</span>
          <span style={{ flex: 1 }}>{describe(t, atlas)}{showMap && <span style={dim}> · {placeName(t.map)}</span>}</span>
          <span style={dim}>{t.steps >= 0 ? `${t.steps} steps` : "out of reach"}</span>
        </button>
      ))}
      {rows.length > 6 && <button onClick={() => setAll(!all)} style={{ background: "none", border: 0, padding: "8px 0", color: "var(--accent)", cursor: "pointer", fontSize: 12 }}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
    </div>
  );
}

/** What is stopping the player going further, said once per kind and place. */
function Blocks({ blocks, busy, onAct }) {
  const said = new Map();
  for (const b of blocks) {
    const key = `${b.what}|${b.needs.join()}`;
    if (!said.has(key)) said.set(key, { ...b, maps: new Set() });
    said.get(key).maps.add(placeName(b.map));
  }
  if (!said.size) return null;
  return (
    <div style={{ ...small, marginTop: 14 }}>
      <strong style={{ fontSize: 13 }}>What is in your way</strong>
      {[...said.values()].map((b, i) => (
        <div key={i} style={{ padding: "5px 0" }}>
          {b.what[0].toUpperCase() + b.what.slice(1)} at {[...b.maps].join(", ")}. <span style={dim}>Needs {b.needs.join(" and ")}.</span>
          {b.story && (
            <Button disabled={busy} onClick={() => onAct({ do: "story", goal: b.story }, "Does whatever has to come first, one step at a time, and goes back to before any battle it loses.")}
              style={{ width: "100%", marginTop: 6, padding: "9px 14px", fontSize: 13 }}>
              {busy ? "Already playing" : goalOf(b.story).text}
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}

export function MapPanel({ world, atlas, observe, busy, onGo, onAct, onClose }) {
  const [tab, setTab] = useState("here");
  const [state, setState] = useState(null);
  const [survey, setSurvey] = useState(null);
  const [chosen, setChosen] = useState(null);
  const [picked, setPicked] = useState(null);

  // The player's dot four times a second; the survey, which is a search of
  // the whole world, when they change map and every few seconds otherwise.
  useEffect(() => {
    let last = "";
    let at = 0;
    const look = () => {
      const now = observe();
      // The save block moves about between maps, and a frame of that reads as
      // a player with no badges on a map that does not exist.
      if (!now.position || !world || world.indexOf(now.position.map.mapGroup, now.position.map.mapNum) < 0) return;
      setState(now);
      const key = `${now.position.map.mapGroup}/${now.position.map.mapNum}`;
      if (atlas && (key !== last || performance.now() - at > 4000)) {
        const made = atlas.survey(now, world);
        if (made) { setSurvey(made); last = key; at = performance.now(); }
      }
    };
    look();
    const tick = setInterval(look, 250);
    return () => clearInterval(tick);
  }, [world, atlas, observe]);

  if (!world || !atlas) return <Sheet title="Map" onClose={onClose}><p style={{ ...dim, fontSize: 13 }}>Maps are only known for FireRed and LeafGreen.</p></Sheet>;
  if (!state || !survey) return <Sheet title="Map" onClose={onClose}><p style={{ ...dim, fontSize: 13 }}>Load your save and get past the title screen first.</p></Sheet>;

  const mine = world.indexOf(state.position.map.mapGroup, state.position.map.mapNum);
  const index = tab === "here" || chosen === null ? mine : chosen;
  const name = world.meta.maps[index].name;
  const open = survey.found.filter(LEFT);
  const byNear = (a, b) => (a.steps < 0) - (b.steps < 0) || a.steps - b.steps;
  const on = open.filter((t) => t.index === index).sort(byNear);
  const loot = open.filter((t) => (t.kind === "item" || t.kind === "hidden" || t.kind === "gift") && t.steps >= 0).sort(byNear);
  const reachable = survey.reached.any(index);
  const done = survey.found.filter((t) => t.kind === "trainer" && t.status === "done").length;

  return (
    <Sheet title="Map" onClose={onClose} wide={520}>
      <Tabs options={[["here", "Here"], ["kanto", "Kanto"]]} value={tab} onChange={(t) => { setTab(t); setPicked(null); }} />
      {tab === "here"
        ? <HereMap index={mine} world={world} survey={survey} here={state.position} picked={picked} onPick={setPicked} />
        : <RegionMap world={world} atlas={atlas} survey={survey} here={state.position} index={index} onChoose={(i) => { setChosen(i); setPicked(null); }} />}
      {tab === "here" && <Legend />}
      {tab === "kanto" && <p style={{ ...small, ...dim, margin: "8px 0" }}>Brighter places are ones you can walk to now. Tap one to see what is there.</p>}
      {picked && (
        <div aria-live="polite" style={{ ...panel, padding: 10, marginBottom: 8, ...small }}>
          <span aria-hidden style={{ color: MARK[picked.kind][0] }}>{MARK[picked.kind][1]}</span> {describe(picked, atlas)}
          <span style={dim}> · {picked.steps >= 0 ? `${picked.steps} steps away` : "out of reach for now"}</span>
          {picked.buried && <div style={dim}>Buried: only the Itemfinder turns it up.</div>}
          {picked.steps >= 0 && !picked.buried && (picked.kind === "item" || picked.kind === "hidden") && (
            <Button tone="accent" disabled={busy} style={{ width: "100%", marginTop: 8 }}
              onClick={() => onAct({ do: "pickup", item: atlas.itemName(picked.item) || null, place: picked.map, count: 1, x: picked.x, y: picked.y }, "Walks over and picks it up.")}>
              {busy ? "Already playing" : "Get it for me"}
            </Button>
          )}
          {picked.steps >= 0 && picked.kind === "trainer" && (
            <Button tone="accent" disabled={busy} style={{ width: "100%", marginTop: 8 }}
              onClick={() => onAct({ do: "fight", trainer: `${picked.kindName} ${picked.name}`.trim(), place: picked.map, x: picked.x, y: picked.y }, "Heals first if it needs to, leads with whoever suits, and goes back to before the battle if it loses.")}>
              {busy ? "Already playing" : `Fight ${picked.name} for me`}
            </Button>
          )}
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 4 }}>
        <strong style={{ flex: 1, fontSize: 15 }}>{placeName(name)}</strong>
        {index !== mine && (
          <Button tone={reachable ? "accent" : undefined} disabled={!reachable || busy} onClick={() => onGo(name)} style={{ padding: "9px 14px", fontSize: 13 }}>
            {!reachable ? "Out of reach" : busy ? "Already playing" : "Walk me there"}
          </Button>
        )}
      </div>
      <List key={index} title="Still to do here" rows={on} atlas={atlas} empty="Nothing left here." onPick={setPicked} />
      {tab === "here" && <List title="Nearest things to pick up" rows={loot} atlas={atlas} showMap empty="Nothing left in reach." onPick={setPicked} />}
      <Blocks blocks={survey.blocks} busy={busy} onAct={onAct} />
      <p style={{ ...small, ...dim, margin: "14px 0 0" }}>
        {done} trainers beaten so far. {survey.pass.cut ? "Somebody in your party can cut trees, so trees count as passable." : ""}
      </p>
    </Sheet>
  );
}
