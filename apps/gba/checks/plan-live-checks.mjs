// plan-live-checks.mjs — whole plans, on a real cartridge.
//
//   GBA_ROM=... GBA_SAV=... node apps/gba/checks/plan-live-checks.mjs '<steps as JSON>' [game-minutes]
//
//   ... '[{"do":"go","place":"CeruleanCity"},{"do":"heal"}]' 6
//
// The shipped plan runner, routes and reads, with save states for its undo.
// One plan a process, so several can run side by side. Exits 0 only if the
// plan finished and the player was left standing in the overworld.

import { readFileSync } from "node:fs";
import { boot, resume } from "../../../gba/tools/autoplay/machine.mjs";
import { planRunner, problemsWith, stepText } from "../src/plan.js";
import { world } from "../src/world.js";
import { atlas as makeAtlas } from "../src/atlas.js";

const { GBA_ROM: ROM, GBA_SAV: SAV } = process.env;
const [json, minutes = "8"] = process.argv.slice(2);
if (!ROM || !SAV || !json) { console.log("set GBA_ROM and GBA_SAV, and pass the steps as JSON"); process.exit(2); }
const assets = new URL("../assets/", import.meta.url);
const atlas = world(JSON.parse(readFileSync(new URL("world.json", assets))), new Uint8Array(readFileSync(new URL("world.bin", assets))));
const guide = makeAtlas(JSON.parse(readFileSync(new URL("atlas.json", assets))));
const machine = await boot({ rom: ROM, save: SAV, code: readFileSync(ROM).toString("latin1", 0xac, 0xb0) });
resume(machine);

const steps = JSON.parse(json);
const party = machine.look().party;
const wrong = problemsWith({ steps }, { party, world: atlas, atlas: guide });
if (wrong.length) { console.log(`FAIL  ${wrong.join("; ")}`); process.exit(1); }
const marks = {};
const run = planRunner({ steps }, { world: atlas, atlas: guide, io: { mark: (name = "step") => { marks[name] = machine.snapshot(); }, rewind: (name = "step") => machine.restore(marks[name]) } });
const began = machine.frames;
const spent = () => ((machine.frames - began) / 3600).toFixed(1);
let out = null;
while (machine.frames - began < Number(minutes) * 3600) {
  const state = { ...machine.look(), frame: machine.frames };
  out = run.step(state);
  if (out.done) break;
  machine.step(out.keys);
}
const end = machine.look();
const good = !!(out && out.done && out.ok) && !end.inBattle && end.screen === "overworld" && end.fieldLocked !== true;
const names = steps.map((s) => stepText(s, party)).join(", then ");
console.log(`${good ? "ok  " : "FAIL"}  ${names}: ${out && out.done ? out.reason : `out of time on step ${run.index + 1}`} (${spent()} game-min, ${run.battles} battles)`);
const bag = end.bag;
console.log(`        at ${atlas.mapAt(end.position.map.mapGroup, end.position.map.mapNum).name}, ₽${bag.money}, badges ${end.badges.toString(2)}, ${end.party.map((p) => `${p.name} L${p.level} ${p.hp}/${p.maxHp}`).join(", ")}`);
if (process.env.SHOT) machine.shoot(process.env.SHOT);
for (const line of [...run.stops.map((s) => `tried again after: ${s}`), ...run.notes]) console.log(`        ${line}`);
process.exit(good ? 0 : 1);
