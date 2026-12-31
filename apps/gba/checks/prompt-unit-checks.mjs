// The decisions behind the prompts, with no ROM: which move goes, and what is
// pressed. `prompt-checks.mjs` is the same questions asked by the real game.
//
// Run: node apps/gba/checks/prompt-unit-checks.mjs

import { moveToForget, learnKeys, sendOutKeys } from "../src/prompts.js";
import { MOVES } from "../src/moves.js";
import { BTN } from "../src/buttons.js";

let failures = 0;
const check = (name, ok) => { console.log(`${ok ? "pass" : "FAIL"}  ${name}`); if (!ok) failures++; };
const id = (n) => MOVES.findIndex((m) => m.n === n);
const know = (...names) => names.map((n) => ({ id: id(n), pp: 10 }));

const char = know("SCRATCH", "SMOKESCREEN", "EMBER", "METAL CLAW");
check("FLAMETHROWER takes EMBER's place", moveToForget(char, id("FLAMETHROWER")) === 2);
check("a status move takes nobody's place", moveToForget(char, id("SCARY FACE")) === -1);
check("a new type takes nobody's place", moveToForget(char, id("WING ATTACK")) === -1);
check("a weaker move takes nobody's place", moveToForget(know("FLAMETHROWER"), id("EMBER")) === -1);
check("a recoil move is not an upgrade", moveToForget(char, id("DOUBLE EDGE")) === -1);
check("a field move is never forgotten", moveToForget(know("CUT", "GROWL"), id("SLASH")) === -1);

const at = (learn, moves = char) => ({ learn: { slot: 0, cursor: 0, ...learn }, party: [{ name: "X", record: { moves } }] });
const flame = id("FLAMETHROWER"), face = id("SCARY FACE");
check("no question means no answer", learnKeys({ learn: null }, true) === null);
check("declining presses B", learnKeys(at({ prompt: "forget", move: face }), true) === BTN.B);
check("then confirms giving up", learnKeys(at({ prompt: "stop", move: face }), true) === BTN.A);
check("accepting presses A", learnKeys(at({ prompt: "forget", move: flame }), true) === BTN.A);
check("the picker walks to the right move", learnKeys(at({ prompt: "pick", move: flame, cursor: 0 }), true) === BTN.DOWN);
check("and presses A only there", learnKeys(at({ prompt: "pick", move: flame, cursor: 2 }), true) === BTN.A);
check("the picker backs out if nothing should go", learnKeys(at({ prompt: "pick", move: face }), true) === BTN.B);
check("a fade is waited out", learnKeys(at({ prompt: "wait", move: flame }), true) === 0);
check("an unreadable record presses nothing", learnKeys(at({ prompt: "forget", move: flame }, null) && { learn: { prompt: "forget", move: flame, slot: 0 }, party: [{ name: "X", record: null }] }, true) === 0);

const mon = (level, fainted = false) => ({ level, fainted });
const pick = (slot, ...party) => sendOutKeys({ party, menu: { slot } }, true);
check("the strongest one standing is sent", pick(0, mon(10, true), mon(5), mon(36)) === BTN.DOWN);
check("A only once the cursor is on it", pick(2, mon(10, true), mon(5), mon(36)) === BTN.A);
check("CANCEL is walked back from", pick(7, mon(10, true), mon(5), mon(36)) === BTN.UP);
check("nobody left says so", pick(0, mon(10, true)) === null);
// The little menu that A opens beside somebody, and the fifty minutes spent
// pressing DOWN in the wrong one.
const beside = (slot, cursor, actions = [11, 0, 2]) => ({ party: [mon(10, true), mon(5), mon(36)], menu: { slot, cursor, actions }, waiting: { for: null } });
check("a menu open on the wrong one is closed", sendOutKeys(beside(1, 2), true) === BTN.B);
check("the cursor goes back to SEND OUT", sendOutKeys(beside(2, 2), true) === BTN.UP);
check("and A is pressed on it", sendOutKeys(beside(2, 0), true) === BTN.A && sendOutKeys(beside(2, 0, [10, 0, 2]), true) === BTN.A);
check("what is left of an old menu is not one that is open", sendOutKeys({ ...beside(1, 2), waiting: { for: "chooseMon" } }, true) === BTN.DOWN);
check("nobody is picked out of a half-written party", sendOutKeys({ party: [{ ...mon(36), record: null }, mon(5)], menu: { slot: 0 } }, true) === 0);

console.log(failures ? `\n${failures} failed` : "\nall good");
process.exit(failures ? 1 : 0);
