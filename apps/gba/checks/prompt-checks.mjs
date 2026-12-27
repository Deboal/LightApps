// prompt-checks.mjs — the questions that cost something, asked by the real game.
//
//   GBA_ROM=... GBA_SAV=... node apps/gba/checks/prompt-checks.mjs [name]
//
// Every scenario runs the shipped runner against the shipped core from a real
// save, staged to the frame before the prompt. The verdict is read off the
// cartridge: which moves it has, whether anything else changed, and whether a
// person could pick the game up. "Pick up" means standing in the overworld out
// of battle and taking a step -- an earlier verifier accepted "in a battle" as
// walking, and so passed runs that had stopped mid-fight.

import { readFileSync } from "node:fs";
import { boot, resume } from "../../../gba/tools/autoplay/machine.mjs";
import { stage, EXP } from "../../../gba/tools/autoplay/stage.mjs";
import { runner } from "../src/policy.js";
import { slotOfMon } from "../src/recovery.js";
import { MOVES, moveName } from "../src/moves.js";
import { world } from "../src/world.js";
import { BTN } from "../src/buttons.js";
import { sameTile } from "../src/game.js";

const ROM = process.env.GBA_ROM;
const SAV = process.env.GBA_SAV;
if (!ROM || !SAV) {
  console.log("set GBA_ROM and GBA_SAV to run these");
  process.exit(2);
}
const only = process.argv[2];
const id = (name) => MOVES.findIndex((m) => m.n === name);
const ids = (...names) => names.map(id);
const assets = new URL("../assets/", import.meta.url);
const atlas = world(
  JSON.parse(readFileSync(new URL("world.json", assets), "utf8")),
  new Uint8Array(readFileSync(new URL("world.bin", assets)))
);

const CLEFAIRY = 35, CHARMELEON = 5, CHARIZARD = 6;
const MINUTES = 60 * 60;

const SCENARIOS = [
  {
    name: "decline",
    about: "a status move is offered: all four moves are kept",
    set: { species: CLEFAIRY, level: 16, exp: EXP.fast(17) - 1, moves: ids("POUND", "DOUBLE SLAP", "ENCORE", "SING"), stats: 200 },
    to: 17,
    moves: ids("POUND", "DOUBLE SLAP", "ENCORE", "SING"),
  },
  {
    name: "upgrade",
    about: "a stronger move of the same type replaces the weaker one, not the first one",
    set: { species: CHARMELEON, level: 33, exp: EXP.mediumSlow(34) - 1, moves: ids("SCRATCH", "SMOKESCREEN", "EMBER", "METAL CLAW"), stats: 300 },
    to: 34,
    moves: ids("SCRATCH", "SMOKESCREEN", "FLAMETHROWER", "METAL CLAW"),
  },
  {
    name: "evolve",
    about: "evolves, and the evolution's own move offer is declined",
    set: { species: CHARMELEON, level: 35, exp: EXP.mediumSlow(36) - 1, moves: ids("SCRATCH", "SMOKESCREEN", "FLAMETHROWER", "METAL CLAW"), stats: 300 },
    to: 36,
    moves: ids("SCRATCH", "SMOKESCREEN", "FLAMETHROWER", "METAL CLAW"),
    species: CHARIZARD,
  },
  {
    name: "faint",
    about: "the lead is knocked out: another comes in, it heals, and the run carries on",
    set: { hp: 1 },
    frail: true,
    until: (run) => run.heals >= 1 && run.battles >= 3,
  },
];

const machine = await boot({ rom: ROM, save: SAV, code: readFileSync(ROM).toString("latin1", 0xac, 0xb0) });
resume(machine);
const START = machine.snapshot();

let failed = 0;
for (const s of SCENARIOS) {
  if (only && s.name !== only) continue;
  machine.restore(START);
  for (let i = 0; i < 30; i++) machine.step(0);
  stage(machine, 0, s.set);
  const before = machine.look().party;
  const want = before[0];
  const began = machine.frames;
  const run = runner({ slot: 0, stopAtLevel: s.to || 100 }, null, atlas);
  let end = null;
  while (!end && machine.frames - began < 12 * MINUTES) {
    const state = machine.look();
    // Keep it at death's door until it has gone down once.
    if (s.frail && run.heals === 0 && state.inBattle && state.battle?.menu === "action") {
      const v = machine.ewram();
      const at = 0x02023be4 + 0x28 - 0x02000000; // gBattleMons[0].hp
      if (state.battle.active === 0 && (v[at] | v[at + 1]) > 1) { v[at] = 1; v[at + 1] = 0; }
    }
    if (s.until && s.until(run) && !state.inBattle) { end = { reason: "carried on" }; break; }
    const out = run.step({ ...state, frame: machine.frames });
    if (out.done) end = out;
    else machine.step(out.keys);
  }

  const after = machine.look();
  const mon = after.party[slotOfMon(after.party, { ...want, record: { ...want.record, species: undefined } }, 0)];
  const problems = [];
  if (!end) problems.push("ran out of time");
  if (after.inBattle && end) problems.push(`it said: ${end.reason}`);
  if (after.inBattle) problems.push("left in a battle");
  if (s.to && !(mon.level >= s.to)) problems.push(`level ${mon.level}, wanted ${s.to}: ${end && end.reason}`);
  const got = mon.record ? mon.record.moves.map((m) => m.id) : [];
  if (s.moves && got.join() !== s.moves.join()) problems.push(`moves are ${got.map(moveName).join(", ")}`);
  if (s.species && mon.record.species !== s.species) problems.push(`species ${mon.record.species}, wanted ${s.species}`);
  if (s.until && end && end.reason !== "carried on") problems.push(`stopped: ${end.reason}`);
  if (after.party.length !== before.length) problems.push("the party changed size");
  if (after.party.some((m, i) => m.record && before[i].record && m.record.heldItem !== before[i].record.heldItem)) problems.push("a held item moved");
  let walked = false;
  for (const way of [BTN.LEFT, BTN.RIGHT, BTN.UP, BTN.DOWN]) {
    for (let i = 0; i < 30; i++) machine.step(way);
    for (let i = 0; i < 10; i++) machine.step(0);
    if (!after.inBattle && !sameTile(after.position, machine.look().position)) { walked = true; break; }
  }
  if (!walked) problems.push("the player cannot walk");
  if (problems.length) failed++;
  const spent = ((machine.frames - began) / MINUTES).toFixed(1);
  console.log(`${problems.length ? "FAIL" : "ok  "}  ${s.name}: ${problems.length ? problems.join("; ") : s.about} (${spent} game-min, ${run.battles} battles)`);
  for (const note of run.notes || []) console.log(`        ${note}`);
}
process.exit(failed ? 1 : 0);
