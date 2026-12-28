// The judgement behind the actions, with no ROM: names, matchups, refused
// moves, and what a plan does when a battle is lost. `plan-live-checks.mjs`
// does the pressing.
//
// Run: node apps/gba/checks/actions-checks.mjs

import { readFileSync } from "node:fs";
import { atlas } from "../src/atlas.js";
import { world } from "../src/world.js";
import { itemOf, countOf, useOf } from "../src/actions.js";
import { champion, pickFor, rate } from "../src/matchup.js";
import { movePicker } from "../src/policy.js";
import { planRunner, problemsWith, stepText } from "../src/plan.js";
import { throughBattle } from "../src/journey.js";
import { drive } from "../src/drive.js";
import { MOVES } from "../src/moves.js";
import { speciesOf } from "../src/wild.js";

let failures = 0;
const check = (name, ok, detail) => { console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`); if (!ok) failures++; };
const at = (f) => new URL(`../assets/${f}`, import.meta.url);
const W = world(JSON.parse(readFileSync(at("world.json"))), new Uint8Array(readFileSync(at("world.bin"))));
const A = atlas(JSON.parse(readFileSync(at("atlas.json"))));
const id = (n) => MOVES.findIndex((m) => m.n === n);
let key = 1;
const mon = (name, level, moves, over = {}) => ({
  slot: 0, name, level, hp: 50, maxHp: 50, fainted: false, ...over,
  record: { personality: key++, otId: 9, species: speciesOf(name), experience: level ** 3, heldItem: 0, ivs: {}, evs: { hp: 0, atk: 0, def: 0, spe: 0, spa: 0, spd: 0 }, moves: moves.map((n) => ({ id: id(n), pp: 9 })) },
});

// -- names, as people write them
const same = (a, b) => itemOf(A, a) === itemOf(A, b) && itemOf(A, a) > 0;
check("Poke Balls is a POKé BALL", same("Poke Balls", "POKé BALL"));
check("great ball, rare candies and Super Potions are found", ["great ball", "Rare Candies", "Super Potions"].every((n) => itemOf(A, n) > 0));
check("a TM is found by what it teaches", itemOf(A, "Focus Punch") === itemOf(A, "TM01"));
check("a made-up item is not", itemOf(A, "Banana") === 0);
check("what is in the bag is counted, in either pocket", countOf({ bag: { items: [{ id: 13, count: 3 }], balls: [{ id: 4, count: 25 }] } }, 4) === 25 && countOf({ bag: { items: [], balls: [] } }, 4) === 0);
check("a bag that cannot be read is not an empty one", countOf({ bag: null }, 4) === null);
check("a POTION is used on somebody and a REPEL is not", useOf("POTION").onMon && !useOf("REPEL").onMon);
check("it does not claim to use what it cannot", useOf("MASTER BALL") === null && useOf("BICYCLE") === null && useOf("ETHER") === null);

// -- who to send
const zard = mon("CHARIZARD", 36, ["WING ATTACK", "EMBER"]);
const pika = mon("PIKACHU", 36, ["THUNDERBOLT"]);
const small = mon("CLEFAIRY", 15, ["POUND"]);
const erika = [[speciesOf("VICTREEBEL"), 29], [speciesOf("TANGELA"), 24], [speciesOf("VILEPLUME"), 29]];
const misty = [[speciesOf("STARYU"), 18], [speciesOf("STARMIE"), 21]];
check("CHARIZARD is sent to Erika", champion([pika, small, zard], erika) === 2);
check("and PIKACHU to Misty", champion([zard, small, pika], misty) === 2);
check("level counts for more than type when the gap is wide", rate(zard, { species: speciesOf("RATTATA"), level: 5 }) > rate(small, { species: speciesOf("RATTATA"), level: 5 }));
check("nobody fainted is sent in", pickFor([{ ...zard, fainted: true }, small], { species: speciesOf("ODDISH"), level: 20 }) === 1);
check("and with nobody left it says so", pickFor([{ ...zard, fainted: true }], null) === -1);

// -- a move the game refuses
{
  const p = movePicker();
  const first = p.pick(zard, null);
  check("the best move is tried first", first.id === id("WING ATTACK"));
  p.took(first.index); p.away();
  const second = p.pick(zard, null);
  check("one that cost no PP is not tried again", second.id === id("EMBER"));
  p.took(second.index); p.away();
  check("when all are turned down it starts over", p.pick(zard, null) !== null);
  const paid = { ...zard, record: { ...zard.record, moves: [{ id: id("WING ATTACK"), pp: 9 }, { id: id("EMBER"), pp: 8 }] } };
  check("and once a turn is really taken, nothing is held against anybody", p.pick(paid, null).id === id("WING ATTACK"));
  const q = movePicker();
  q.took(q.pick(zard).index);
  check("the menu still being up is not a refusal", q.pick(zard).id === id("WING ATTACK"));
}

// -- plans
const party = [zard, small, pika];
const wrong = (step) => problemsWith({ steps: [step] }, { party, world: W, atlas: A }).join("; ");
check("good ones are accepted", [
  { do: "buy", item: "Great Ball", count: 5 }, { do: "use", item: "Rare Candy", slot: 1 }, { do: "pickup", place: "Route6" }, { do: "fight", trainer: "ERIKA" },
].every((s) => wrong(s) === ""));
check("a potion needs somebody to drink it", /who to use POTION on/.test(wrong({ do: "use", item: "Potion" })));
check("an item it cannot use is refused before anything moves", /does not know how to use/.test(wrong({ do: "use", item: "Bicycle" })));
check("a hundred of something is refused", /1 to 99/.test(wrong({ do: "buy", item: "Potion", count: 100 })));
check("without the world's data it says so", /has not loaded/.test(problemsWith({ steps: [{ do: "fight", trainer: "ERIKA" }] }, { party, world: W }).join()));
check("they read as sentences", stepText({ do: "buy", item: "GREAT BALL", count: 5 }) === "Buy 5 × GREAT BALL" && stepText({ do: "pickup", place: "Route6" }) === "Pick up what is left at Route 6");

// -- losing
const down = party.map((m) => ({ ...m, hp: 0, fainted: true }));
{
  const d = drive(() => throughBattle());
  let out = null;
  for (let i = 0; i < 400 && !out; i++) { const o = d.step({ party: down, inBattle: true, battle: { menu: null, active: 0 }, fight: {} }); if (o.done) out = o.result; }
  check("everybody down is reported as a loss, before the black-out", out && out.lost === true, out && out.reason);
  const e = drive(() => throughBattle());
  let early = null;
  for (let i = 0; i < 60 && !early; i++) { const o = e.step({ party: i % 2 ? down : party, inBattle: true, battle: { menu: null, active: 0 }, fight: {} }); if (o.done) early = o.result; }
  check("a frame or two of it is not", early === null);
}
{
  // Somebody who has been beaten, and somebody who does not exist.
  const flags = new Set();
  const state = (over) => ({ party, inBattle: false, screen: "overworld", fieldLocked: false, badges: 7, tea: false, sailed: true, flag: (f) => flags.has(f), code: "BPRE",
    position: { x: 4, y: 21, map: (() => { const m = W.meta.maps.find((o) => o.name === "Route6"); return { mapGroup: m.g, mapNum: m.n }; })() }, ...over });
  const run = (step) => { const r = planRunner({ steps: [step] }, { world: W, atlas: A }); for (let i = 0; i < 50; i++) { const o = r.step(state()); if (o.done) return o.reason; } return null; };
  check("a trainer nobody has heard of is said to be", /no trainer called NOBODY/.test(run({ do: "fight", trainer: "NOBODY" })));
  check("one out of reach is said to be", /no way to walk to SABRINA/.test(run({ do: "fight", trainer: "SABRINA" })));
  for (const t of A.on(...Object.values((() => { const m = W.meta.maps.find((o) => o.name === "VermilionCity_Gym"); return { g: m.g, n: m.n }; })()))) if (t.kind === "trainer") t.flags.forEach((f) => flags.add(f));
  check("one already beaten is not gone to fight again", /already been beaten/.test(run({ do: "fight", trainer: "LT. SURGE" }) || ""), run({ do: "fight", trainer: "LT. SURGE" }));
}

console.log(failures ? `\n${failures} failed` : "\nall good");
process.exit(failures ? 1 : 0);
