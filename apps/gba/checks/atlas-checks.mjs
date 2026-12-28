// The world database and the effort arithmetic, with no ROM.
//
// Run: node apps/gba/checks/atlas-checks.mjs

import { readFileSync } from "node:fs";
import { atlas } from "../src/atlas.js";
import { world } from "../src/world.js";
import { access, canCut } from "../src/journey.js";
import { STATS, statAt, natureEffect, statOf, suggest, placesFor, evLog, yieldOf, totalOf } from "../src/evs.js";
import { SPECIES, speciesOf } from "../src/wild.js";
import { MOVES } from "../src/moves.js";
import { problemsWith, stepText } from "../src/plan.js";

let failures = 0;
const check = (name, ok, detail) => { console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`); if (!ok) failures++; };
const at = (f) => new URL(`../assets/${f}`, import.meta.url);
const W = world(JSON.parse(readFileSync(at("world.json"))), new Uint8Array(readFileSync(at("world.bin"))));
const A = atlas(JSON.parse(readFileSync(at("atlas.json"))));
const map = (name) => { const m = W.meta.maps.find((o) => o.name === name); return { mapGroup: m.g, mapNum: m.n }; };
const on = (name) => { const m = map(name); return A.on(m.mapGroup, m.mapNum); };
const move = (n) => MOVES.findIndex((m) => m.n === n);

// -- the database
check("Erika is in her Gym with three grass types", on("CeladonCity_Gym").some((t) => t.name === "ERIKA" && t.party.length === 3 && SPECIES[t.party[0][0]] === "VICTREEBEL"));
check("every trainer sends something out", Object.values(A.data.maps).flat().every((r) => r[0] !== "trainer" || r[7].length > 0));
check("Cerulean's shop sells Poké Balls", on("CeruleanCity_Mart").some((t) => t.kind === "shop" && t.sells.map(A.itemName).includes("POKé BALL")));
check("Misty hands over a TM, by what it teaches", on("CeruleanCity_Gym").some((t) => t.kind === "gift" && t.gives.map(A.describeItem).some((n) => /WATER PULSE/.test(n))));
check("the Macho Brace is found", A.whereIs("MACHO BRACE").length === 1);
check("a thing with no flag set is still to do", A.statusOf({ kind: "item", hide: 5 }, () => false) === "open");
check("and one with it set is done", A.statusOf({ kind: "item", hide: 5 }, (f) => f === 5) === "done");
check("a rival beaten under any of his three teams is beaten", A.statusOf({ kind: "trainer", flags: [1, 2, 3], hide: 0 }, (f) => f === 2) === "done");

// -- the survey, and what is in the way
const mon = (species, moves, over = {}) => ({
  slot: 0, name: species, level: 20, hp: 9, maxHp: 9,
  record: { species: speciesOf(species), personality: 0, otId: 1, experience: 8000, heldItem: 0, ivs: { hp: 0, atk: 0, def: 0, spe: 0, spa: 0, spd: 0 }, evs: { hp: 0, atk: 0, def: 0, spe: 0, spa: 0, spd: 0 }, moves: moves.map((n) => ({ id: move(n), pp: 9 })), ...over },
});
const here = (over) => ({ position: { x: 4, y: 21, map: map("Route6") }, badges: 0b111, tea: false, sailed: false, flag: () => false, party: [mon("BEEDRILL", ["CUT"])], ...over });
check("CUT needs the move and the badge", canCut(here()) && !canCut(here({ badges: 1 })) && !canCut(here({ party: [mon("PIDGEY", ["TACKLE"])] })));
{
  const can = A.survey(here(), W);
  const cannot = A.survey(here({ party: [mon("PIDGEY", ["TACKLE"])] }), W);
  const pewter = W.indexOf(...Object.values(map("PewterCity")));
  check("with CUT, Pewter is in reach", can.reached.any(pewter));
  check("without it, it is not", !cannot.reached.any(pewter));
  check("and the tree is named, with what it needs", cannot.blocks.some((b) => b.what === "tree" && b.needs.join() === "a Pokémon that knows CUT"));
  check("a tree that can be cut is not in the way", !can.blocks.some((b) => b.what === "tree"));
  const away = W.travel(here().position, map("PewterCity"), access(W, here()));
  check("the route goes through a tree only when it has to", away !== null && W.travel(here().position, map("VermilionCity"), access(W, here())).trees.length === 0);
  const ship = W.indexOf(...Object.values(map("SSAnne_Exterior")));
  check("the S.S. Anne is gone once it has sailed", A.survey(here(), W).reached.any(ship) && !A.survey(here({ sailed: true }), W).reached.any(ship));
}

// Gyms the story keeps locked. The map said Giovanni could be walked up to
// from three badges in.
{
  const idx = (n) => W.indexOf(...Object.values(map(n)));
  const at3 = A.survey(here({ sailed: true }), W);
  check("Giovanni's Gym is locked at three badges", !at3.reached.any(idx("ViridianCity_Gym")) && at3.reached.any(idx("ViridianCity")));
  check("and says what opens it", at3.blocks.some((b) => b.map === "ViridianCity_Gym" && /seven badges/.test(b.needs[0])));
  check("with the others in hand it is not", A.survey(here({ sailed: true, badges: 0x7f }), W).reached.any(idx("ViridianCity_Gym")));
  check("Erika's is open to anybody who can cut a tree", at3.reached.any(idx("CeladonCity_Gym")));
  check("a ship that has sailed is not called an obstacle", !at3.blocks.some((b) => /SSAnne/.test(b.map)));
}

// -- effort. The numbers below were read off a real cartridge.
const zard = { species: speciesOf("CHARIZARD"), level: 36, personality: 22 }; // Sassy
const real = [[0, 21, 16, 111], [1, 30, 18, 77], [2, 27, 35, 73], [3, 12, 255, 93], [4, 23, 66, 97], [5, 6, 0, 74]];
check("stats come out as the game has them", real.every(([stat, iv, ev, is]) => statAt({ ...zard, stat, iv, ev }) === is), real.map(([stat, iv, ev]) => statAt({ ...zard, stat, iv, ev })).join());
check("a Sassy nature is Sp. Def up and Speed down", natureEffect(22).join() === "5,3");
check("a Hardy one does nothing", natureEffect(0) === null);
check("a stat is known by any of its names", ["spe", "Speed", "speed"].every((n) => statOf(n) === 3) && statOf("Special Attack") === 4 && statOf("Sp. Def") === 5 && statOf("luck") === -1);
check("a DIGLETT is worth a point of Speed", yieldOf(speciesOf("Diglett"), 3) === 1 && yieldOf(speciesOf("Diglett"), 1) === 0);
{
  const full = mon("CHARIZARD", ["WING ATTACK"], { evs: { hp: 16, atk: 18, def: 35, spe: 255, spa: 66, spd: 0 } });
  const { goal } = suggest(full);
  check("a suggestion spends only what is left", goal.reduce((a, b) => a + b, 0) === 510 && goal[3] === 255, goal.join("/"));
  check("and spends it on what it hits with", goal[1] === 18 + 120);
  check("an electric mouse with THUNDERBOLT is told Sp. Atk", suggest(mon("PIKACHU", ["THUNDERBOLT", "MEGA PUNCH"])).goal[4] === 252);
  const places = W.placesNear(here().position, { code: "BPRE", ...access(W, here()) });
  const speedy = placesFor(places, 3);
  const { mismatch, runner } = await import("../src/policy.js");
  const small = { ...mon("CLEFAIRY", ["POUND"]), level: 15 };
  const forIt = placesFor(places, 3, (p) => mismatch(p.wild, 15, small));
  check("the best cave for Speed is not the best place for a level 15", speedy[0].name === "DiglettsCave_B1F" && forIt[0].name === "Route6", `${speedy[0].name}, but ${forIt[0].name} for it`);
  // Knocked out twice in one place is a reason to be in another.
  const run = runner({ slot: 0, stopAtLevel: 50 }, null, W);
  let end = null;
  for (let i = 0; i < 400 && !end; i++) {
    // Down, revived and down again in one battle, then out of it.
    const down = Math.floor(i / 40) % 2 === 1;
    const inBattle = i < 160;
    const o = run.step({ ...here(), party: [{ ...small, hp: down ? 0 : 9, fainted: down }], inBattle, screen: inBattle ? "battle" : "overworld", fieldLocked: false, code: "BPRE" });
    if (o.done) end = o;
  }
  check("and a place that keeps knocking it out is given up", end && !end.final && /not the place/.test(end.reason), end && end.reason);
  check("somewhere to raise Speed is found, with who to fight", speedy.length > 0 && speedy[0].who.every((w) => w.n > 0));
}
{
  const kept = {};
  const store = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
  const log = evLog(store);
  const with1 = (spe, over = {}) => mon("PIKACHU", ["THUNDERBOLT"], { evs: { hp: 0, atk: 0, def: 0, spe, spa: 0, spd: 0 }, ...over });
  log.see([with1(4)], 1000);
  check("the first look is a starting point, not a gain", log.historyOf(with1(4)).length === 0);
  log.see([with1(6)], 2000);
  log.see([with1(9)], 3000);
  check("gains close together are one entry", log.historyOf(with1(9)).length === 1 && log.historyOf(with1(9))[0].got[3] === 5);
  log.see([with1(2)], 4000);
  check("loading an old save is not history", log.historyOf(with1(2))[0].got[3] === 5);
  check("and it is all still there next time", evLog(store).historyOf(with1(2)).length === 1);
  const twins = [{ ...with1(10, { experience: 9000 }), slot: 0 }, { ...with1(50, { experience: 500 }), slot: 1 }];
  const two = evLog(null);
  for (let i = 0; i < 6; i++) two.see(twins, 1000 * i);
  check("clones do not write over each other", two.historyOf(twins[0]).length === 0 && two.historyOf(twins[1]).length === 0);
}

// -- the step
{
  const party = [mon("PIKACHU", ["THUNDERBOLT"])];
  const wrong = (step) => problemsWith({ steps: [step] }, { party, world: W }).join("; ");
  check("an effort step reads as a sentence", stepText({ do: "evs", slot: 0, stat: "spe", level: 100 }, party) === "Raise PIKACHU's Speed effort to 100");
  check("a good one is accepted", wrong({ do: "evs", slot: 0, stat: "spe", level: 100 }) === "");
  check("a made-up stat is not", /not a stat/.test(wrong({ do: "evs", slot: 0, stat: "luck", level: 100 })));
  party[0].record.evs = { hp: 255, atk: 255, def: 0, spe: 0, spa: 0, spd: 0 };
  check("nor one for a Pokémon with no room", /already has all 510/.test(wrong({ do: "evs", slot: 0, stat: "spe", level: 100 })) && totalOf(party[0].record.evs) === 510);
  check("every stat has a vitamin the shops know", STATS.every((s) => A.whereIs(s.vitamin).some((w) => w.kind === "shop")));
}

console.log(failures ? `\n${failures} failed` : "\nall good");
process.exit(failures ? 1 : 0);
