// The plan runner's judgement, with no ROM: what it refuses to start, when it
// undoes, and when it gives up. `plan-live-checks.mjs` runs real plans.
//
// Run: node apps/gba/checks/plan-checks.mjs

import { planRunner, problemsWith, stepText, damage } from "../src/plan.js";
import { gentleMove, ballRow, worstCase, catchKeys } from "../src/catching.js";
import { MOVES } from "../src/moves.js";
import { speciesOf } from "../src/wild.js";
import { BTN } from "../src/buttons.js";

let failures = 0;
const check = (name, ok, detail) => { console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`); if (!ok) failures++; };
const id = (n) => MOVES.findIndex((m) => m.n === n);
let key = 1;
const mon = (name, level, over = {}) => ({
  name, level, hp: 30, maxHp: 30, fainted: false,
  record: { personality: key++, otId: 9, species: speciesOf(name), experience: level ** 3, heldItem: 0, moves: [{ id: id("POUND"), pp: 9 }], ...over },
});
const world = { standAt: (n) => (/^Route6$|^CeruleanCity$/.test(n) ? { mapGroup: 3, mapNum: 24 } : null) };
const party = [mon("CHARIZARD", 36), mon("CLEFAIRY", 15)];
const wrong = (...steps) => problemsWith({ steps }, { party, world }).join("; ");

check("a good plan has nothing wrong with it", wrong({ do: "go", place: "CeruleanCity" }, { do: "heal" }, { do: "train", slot: 1, level: 20 }) === "");
check("an empty plan is refused", wrong() !== "");
check("a made-up place is refused", /no place called Route99/.test(wrong({ do: "go", place: "Route99" })));
check("a made-up Pokémon is refused", /no Pokémon called Blorbo/.test(wrong({ do: "catch", species: "Blorbo" })));
check("an unknown kind of step is refused", /not something it can do/.test(wrong({ do: "surf" })));
check("training one that is not here is refused", /no Pikachu in the party/.test(wrong({ do: "train", species: "Pikachu", level: 20 })));
check("unless the plan catches it first", wrong({ do: "catch", species: "Pikachu" }, { do: "train", species: "Pikachu", level: 20 }) === "");
check("a step reads as a sentence", stepText({ do: "train", slot: 1, level: 20, place: "Route6" }, party) === "Train CLEFAIRY to level 20 at Route 6");

// -- damage
const had = party.map((m) => ({ mon: m, moves: m.record.moves.map((v) => v.id), item: m.record.heldItem }));
const with1 = (record) => [party[0], { ...party[1], record: { ...party[1].record, ...record } }];
check("nothing changed is no damage", damage(had, party) === null);
check("levelling is no damage", damage(had, with1({ experience: 9000 })) === null);
check("a move gone is", /lost a move/.test(damage(had, with1({ moves: [{ id: id("FOLLOW ME"), pp: 9 }] })) || ""));
check("a move swapped on purpose is not", damage(had, with1({ moves: [{ id: id("SLASH"), pp: 9 }] }), ["CLEFAIRY learned SLASH in place of POUND."]) === null);
check("being handed a Moon Stone is", /not given/.test(damage(had, with1({ heldItem: 94 })) || ""));
check("a missing Pokémon is", /not in the party/.test(damage(had, [party[0]]) || ""));
check("a frame that will not decode is not evidence", damage(had, [party[0], { ...party[1], record: null }]) === null);

// -- the walk through a plan. `lead` on whoever already leads finishes at once.
const at = (p) => ({ party: p, inBattle: false, screen: "overworld", fieldLocked: false, position: null });
const go = (run, state, frames = 4000) => { for (let i = 0; i < frames; i++) { const o = run.step(typeof state === "function" ? state(i) : state); if (o.done) return o; } return null; };
{
  const run = planRunner({ steps: [{ do: "lead", slot: 0 }, { do: "lead", slot: 0 }] });
  const out = go(run, at(party));
  check("steps run in order and the end says so", out && out.ok && run.finished.length === 2);
}
{
  const out = go(planRunner({ steps: [{ do: "train", species: "Pikachu", level: 20 }] }), at(party));
  check("a step about nobody ends the plan rather than training whoever is there", out && !out.ok && /Pikachu/.test(out.reason), out && out.reason);
}
{
  // The step "succeeds" while a move vanishes under it: undone each time, and
  // reported in the end rather than called done.
  let marks = 0, rewinds = 0;
  const run = planRunner({ steps: [{ do: "lead", slot: 0 }] }, { io: { mark: () => marks++, rewind: () => rewinds++ }, tries: 2 });
  let first = true;
  const out = go(run, () => { if (first) { first = false; return at(party); } return at(with1({ moves: [] })); });
  check("damage is undone, not built on", rewinds === 3 && marks === 1, `${marks} marks, ${rewinds} rewinds`);
  check("and a step that keeps doing it is not called done", out && !out.ok && /lost a move/.test(out.reason), out && out.reason);
}

// -- catching
const me = { level: 36, attack: 90, spAttack: 110, types: [10, 2] };
const foe = (hp, maxHp = hp) => ({ level: 14, hp, maxHp, defense: 25, spDefense: 25, types: [0, 0], species: speciesOf("Meowth") });
check("a level 36 does not hit a level 14 it wants", gentleMove({ me, foe: foe(36) }, [{ id: id("EMBER"), pp: 9 }]) === -1);
check("a level 12 may", gentleMove({ me: { level: 12, attack: 18, spAttack: 18, types: [3, 3] }, foe: foe(60) }, [{ id: id("PECK"), pp: 9 }]) === 0);
check("five hits are counted as five", worstCase(me, foe(36), id("FURY ATTACK")) >= 4 * worstCase(me, foe(36), id("POUND")) / 40 * 15);
check("the Master Ball is never thrown", ballRow([{ id: 1, count: 1 }], speciesOf("Meowth")) === -1);
check("an easy catch gets an ordinary ball", ballRow([{ id: 2, count: 1 }, { id: 4, count: 9 }], speciesOf("Meowth")) === 1);
check("a hard one gets the best", ballRow([{ id: 4, count: 9 }, { id: 2, count: 1 }], speciesOf("Snorlax")) === 1);
const throwing = (over) => catchKeys({ battle: { menu: null }, bag: { balls: [{ id: 4, count: 5 }], pocket: 0, row: 0 }, fight: { me, foe: foe(36) }, screen: "battle", ...over }, [], { on: true, softened: 0 });
check("text is never answered with A, because one of them is a nickname", throwing({}) === BTN.B);
check("the bag is walked to the ball pocket", throwing({ screen: "bag" }) === BTN.RIGHT);
check("no balls is somebody else's decision", throwing({ battle: { menu: "action", action: 0 }, bag: { balls: [] } }) === null);

{
  // The bag reads empty for a frame whenever the game shuffles its save block.
  const { runner } = await import("../src/policy.js");
  const place = { x: 4, y: 4, map: { mapGroup: 3, mapNum: 24 } };
  const having = (balls) => ({ ...at(party), position: place, bag: { balls, pocket: 0, row: 0 } });
  const run = runner({ slot: 0, catch: speciesOf("Meowth") });
  run.step(having([{ id: 4, count: 24 }]));
  check("one frame of an empty bag is not out of balls", !run.step(having([])).done);
  let end = null;
  for (let i = 0; i < 90 && !end; i++) { const o = run.step(having([])); if (o.done) end = o; }
  check("a second and a half of one is", end && /No Poké Balls/.test(end.reason), end && end.reason);
}

{
  const { runner, mismatch } = await import("../src/policy.js");
  const row = (low, high, percent) => [1, low, high, percent];
  check("a place at its own level suits it", mismatch([row(11, 13, 100)], 12) === 0);
  check("one ten levels up does not", mismatch([row(15, 22, 95), row(29, 31, 5)], 12) > 5);
  check("one far below is slow, which is better than losing", mismatch([row(3, 5, 100)], 30) > 0 && mismatch([row(3, 5, 100)], 30) < mismatch([row(38, 42, 100)], 30));

  // Something that cannot be run from: the menu comes back every time.
  const run = runner({ slot: 0, catch: speciesOf("Meowth") });
  let action = 0;
  let fought = false;
  for (let turn = 0; turn < 8 && !fought; turn++) {
    for (let i = 0; i < 60; i++) {
      const o = run.step({ ...at(party), inBattle: true, screen: "battle", bag: { balls: [{ id: 4, count: 9 }], pocket: 0, row: 0 },
        fight: { me: null, foe: { species: speciesOf("Diglett"), hp: 9, maxHp: 9, types: [4, 4] } },
        battle: { fn: turn, menu: i < 40 ? "action" : null, action, cursor: 0, active: 0, trainer: false } });
      if (i >= 40) continue;
      if (o.keys & BTN.RIGHT) action |= 1; else if (o.keys & BTN.LEFT) action &= 2;
      else if (o.keys & BTN.DOWN) action |= 2; else if (o.keys & BTN.UP) action &= 1;
      else if (o.keys & BTN.A && action === 0) fought = true;
    }
  }
  check("what will not be run from is fought", fought);
}

{
  const { bestMove, mismatch } = await import("../src/policy.js");
  const { TYPES } = await import("../src/wild.js");
  const zap = mon("PIKACHU", 36, { moves: [{ id: id("QUICK ATTACK"), pp: 9 }, { id: id("THUNDERBOLT"), pp: 9 }] });
  const facing = (name) => bestMove(zap, { types: TYPES[speciesOf(name)] }).index;
  check("THUNDERBOLT is for a PIDGEY", facing("Pidgey") === 1);
  check("and not for a DIGLETT", facing("Diglett") === 0);
  check("with nobody in front of it, power decides", bestMove(zap).index === 1);
  const bolt = mon("PIKACHU", 36, { moves: [{ id: id("THUNDERBOLT"), pp: 9 }] });
  const moles = [[speciesOf("Diglett"), 34, 36, 100]];
  check("a cave of moles is no place for it", mismatch(moles, 36, bolt) > 4 && mismatch(moles, 36) === 0);
}

console.log(failures ? `\n${failures} failed` : "\nall good");
process.exit(failures ? 1 : 0);
