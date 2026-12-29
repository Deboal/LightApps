// The judgement behind the actions, with no ROM: names, matchups, refused
// moves, and what a plan does when a battle is lost. `plan-live-checks.mjs`
// does the pressing.
//
// Run: node apps/gba/checks/actions-checks.mjs

import { readFileSync } from "node:fs";
import { atlas } from "../src/atlas.js";
import { world } from "../src/world.js";
import { itemOf, countOf, shoppingList, useOf } from "../src/actions.js";
import { champion, pickFor, rate, strongest } from "../src/matchup.js";
import { movePicker } from "../src/policy.js";
import { planRunner, problemsWith, stepText } from "../src/plan.js";
import { throughBattle } from "../src/journey.js";
import { drive } from "../src/drive.js";
import { cureFor, medic, potionFor } from "../src/medicine.js";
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
{
  // Off a real save. The better move belongs to the one who cannot stay up.
  const koga = [[speciesOf("KOFFING"), 37], [speciesOf("MUK"), 39], [speciesOf("KOFFING"), 37], [speciesOf("WEEZING"), 43]];
  const big = { ...mon("CHARIZARD", 46, ["WING ATTACK", "EMBER"]), hp: 141, maxHp: 141, stats: [141, 100, 96, 117, 125, 94] };
  const quick = { ...mon("PIKACHU", 36, ["THUNDERBOLT"]), hp: 77, maxHp: 77, stats: [77, 53, 31, 80, 49, 34] };
  check("a better move does not outweigh half the HP and ten levels", champion([quick, big], koga) === 1);
  check("the strongest does the walking", strongest([quick, big]) === 1 && strongest([quick, { ...big, fainted: true }]) === 0);
}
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
  // No PP spent either way; what differs is whether a turn went by.
  const r = movePicker();
  r.took(r.pick(zard, null, 3).index); r.away();
  check("a turn lost to paralysis is not held against the move", r.pick(zard, null, 4).id === id("WING ATTACK"));
  r.took(0); r.away();
  check("a move turned down with no turn passing is", r.pick(zard, null, 4).id === id("EMBER"));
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

// -- a potion, when it would change something
{
  const hurt = { hp: 20, maxHp: 150, fainted: false };
  const bag = (...items) => ({ items: items.map(([id, count]) => ({ id, count })), balls: [] });
  check("a POTION worth less than the next hit is kept", potionFor(bag([13, 5]), hurt, 40) === 0);
  check("one that brings them back is given", potionFor(bag([13, 5], [21, 1]), hurt, 40) === 21);
  check("the least that will do is", potionFor(bag([20, 1], [21, 1]), { hp: 20, maxHp: 90 }, 30) === 21);
  check("and not to somebody who has fainted", potionFor(bag([21, 1]), { ...hurt, fainted: true }, 10) === 0);

  const well = { hp: 140, maxHp: 150 };
  check("TOXIC is cured at once, and with an ANTIDOTE before a FULL HEAL", cureFor(bag([23, 1], [14, 2]), well, 0x180) === 14);
  check("sleep is woken from", cureFor(bag([17, 1]), hurt, 3) === 17);
  check("plain poison is lived with once it is nearly over", cureFor(bag([14, 1]), well, 8) === 14 && cureFor(bag([14, 1]), hurt, 8) === 0);
  check("nor in front of somebody who hits it hard", cureFor(bag([14, 1]), well, 8, true) === 0 && cureFor(bag([14, 1]), well, 0x80, true) === 14);
  check("paralysis is cured however hurt they are", cureFor(bag([18, 1]), hurt, 0x40) === 18);
  check("nothing is given for nothing, or for what there is no cure to hand for", cureFor(bag([14, 1]), well, 0) === 0 && cureFor(bag([14, 1]), well, 0x40) === 0);

  const big = { ...mon("CHARIZARD", 46, ["WING ATTACK"]), hp: 20, maxHp: 150 };
  const little = { ...mon("CLEFAIRY", 15, ["POUND"]), hp: 5, maxHp: 50 };
  const facing = (active, over = {}) => ({
    party: [big, little], bag: bag([21, 1]), screen: "battle", fight: { foe: { species: 110 } },
    battle: { menu: "action", action: 0, active, trainer: true, ...over },
  });
  const goes = (state) => { const m = medic(); return m.keys(state, 0) !== null; };
  check("it is given in a battle with a trainer", goes(facing(0)));
  check("not to one sent in to be knocked out", !goes(facing(1)));
  check("and not against a wild one", !goes(facing(0, { trainer: false })));
}

// -- after losing, the shop. In Saffron, with the money off a real save.
{
  const saffron = W.meta.maps.find((m) => m.name === "SaffronCity");
  const here = (money, items = []) => ({ party: [zard], badges: 7, tea: true, sailed: true, flag: () => false, has: () => false, bag: { money, items, balls: [] }, position: { x: 33, y: 33, map: { mapGroup: saffron.g, mapNum: saffron.n } } });
  const buys = (state) => shoppingList(state, A, W);
  check("HYPER POTIONS, since Saffron sells them", JSON.stringify(buys(here(65860))) === JSON.stringify({ id: 21, count: 6, cost: 7200 }), JSON.stringify(buys(here(65860))));
  check("only as many as are missing", buys(here(65860, [{ id: 22, count: 1 }, { id: 13, count: 9 }])).count === 5);
  check("never more than a quarter of the money", buys(here(12000)).cost <= 3000);
  check("and nothing with a full bag or an empty purse", buys(here(65860, [{ id: 21, count: 6 }])) === null && buys(here(900)) === null);
}

// -- losing twice is a reason to train
{
  const lead = { ...mon("CHARIZARD", 48, ["WING ATTACK"]), hp: 150, maxHp: 150 };
  const io = { rewinds: 0, mark() {}, rewind() { this.rewinds++; } };
  const run = planRunner({ steps: [{ do: "fight", trainer: "KOGA" }] }, { world: W, atlas: A, io });
  const gym = W.meta.maps.find((m) => m.name === "FuchsiaCity_Gym");
  const base = { party: [lead], inBattle: false, screen: "overworld", fieldLocked: false, objects: [], menu: {}, waiting: {}, bag: { items: [], balls: [], money: 0 },
    flag: () => false, has: () => false, badges: 7, code: "BPRE", position: { x: 7, y: 14, map: { mapGroup: gym.g, mapNum: gym.n } } };
  const beaten = { ...base, inBattle: true, party: [{ ...lead, hp: 0, fainted: true }], battle: { menu: null, active: 0, trainer: true }, fight: {} };
  let training = false;
  for (let i = 0; i < 6000 && !training; i++) {
    // Every approach meets a battle that is already lost.
    run.step({ ...(i % 700 > 300 ? beaten : base), frame: i });
    training = run.notes.some((n) => /trained to level 50/.test(n));
  }
  check("losing twice sends it to train, after being put back both times", training && io.rewinds === 2, `${io.rewinds} rewinds`);
}

console.log(failures ? `\n${failures} failed` : "\nall good");
process.exit(failures ? 1 : 0);
