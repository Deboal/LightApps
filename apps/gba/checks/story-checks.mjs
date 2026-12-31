// The story, with no ROM: what has to come first, which doors that opens,
// spinners, lifts, and things lying in the way. The routes are searched over
// the real map data, so these fail if a door is modelled wrongly.
//
// Run: node apps/gba/checks/story-checks.mjs

import { readFileSync } from "node:fs";
import { atlas } from "../src/atlas.js";
import { BTN } from "../src/buttons.js";
import { drive } from "../src/drive.js";
import { access, canPush, goTo, throughBattle, walkPath } from "../src/journey.js";
import { overswapped, prepare, problemsWith, stepText, planRunner } from "../src/plan.js";
import { moveToSpare, sendOutKeys } from "../src/prompts.js";
import { spare, surferFor } from "../src/boxes.js";
import { pressing } from "../src/switches.js";
import { pushing } from "../src/boulders.js";
import { partnerFor, teams } from "../src/champion.js";
import { asFighter, blow, captain, quickest, ranked } from "../src/captain.js";
import { bestLesson, likely } from "../src/lessons.js";
import { MOVES } from "../src/moves.js";
import { STORY, chainTo, goalOf, openings, supposing } from "../src/story.js";
import { world } from "../src/world.js";

let failures = 0;
const check = (name, ok, detail) => { console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`); if (!ok) failures++; };
const at = (f) => new URL(`../assets/${f}`, import.meta.url);
const W = world(JSON.parse(readFileSync(at("world.json"))), new Uint8Array(readFileSync(at("world.bin"))));
const A = atlas(JSON.parse(readFileSync(at("atlas.json"))));
const map = (name) => { const m = W.meta.maps.find((o) => o.name === name); return { mapGroup: m.g, mapNum: m.n }; };
const spot = (name, x, y) => ({ x, y, map: map(name) });
const CUTTER = { name: "BEEDRILL", level: 19, hp: 5, maxHp: 5, record: { personality: 1, otId: 1, species: 15, heldItem: 0, moves: [{ id: 15, pp: 9 }], evs: {} } };
/** A save standing somewhere, with some flags set and some things in the bag. */
const save = (position, flags = [], things = []) => ({
  position, badges: 0b1111, party: [CUTTER], sailed: true, tea: flags.includes(0x2a6), code: "BPRE",
  flag: (f) => flags.includes(f), has: (i) => things.includes(i),
});
const [HID, LIFT, DOOR_A, DOOR_B] = [0x26d, 0x2a5, 0x66e, 0x66f];
const go = (from, to, flags, things, extra = {}) => W.travel(from, to, { ...access(W, save(from, flags, things)), ...extra });
const steps = (plan) => plan.steps.map((s) => s.goal || s.do);

// -- what comes first
const celadon = spot("CeladonCity", 11, 32);
const fresh = save(celadon);
check("the flute takes five things, in this order", chainTo(goalOf("poke flute"), fresh).map((g) => g.id).join() === "ROCKET HIDEOUT,LIFT KEY,SILPH SCOPE,MR. FUJI,POKé FLUTE");
check("and fewer once some are done", chainTo(goalOf("POKé FLUTE"), save(celadon, [HID, LIFT], [359])).length === 2);
check("and none when it is in the bag", chainTo(goalOf("POKé FLUTE"), save(celadon, [0x23d])).length === 0);
check("every milestone can be named, and needs only ones that exist", STORY.every((g) => goalOf(g.id) === g && (typeof g.needs === "function" ? g.needs(fresh) : g.needs).every((n) => goalOf(n))));
check("a goal nobody has written down is refused", goalOf("the Sevii Islands") === null && problemsWith({ steps: [{ do: "story", goal: "the Sevii Islands" }] }, { party: [CUTTER], world: W, atlas: A }).length === 1);
check("Koga can be had after six of them", openings(W, fresh)(W.indexOf(...Object.values(map("FuchsiaCity_Gym"))))?.length === 6);

const plan = (list, state = fresh) => prepare({ steps: list }, { state, world: W, atlas: A });
check("'fight KOGA' puts the story in front of it", steps(plan([{ do: "fight", trainer: "KOGA" }])).join() === "ROCKET HIDEOUT,LIFT KEY,SILPH SCOPE,MR. FUJI,POKé FLUTE,SNORLAX,fight");
check("twice over changes nothing", steps(plan(plan([{ do: "fight", trainer: "KOGA" }]).steps)).length === 7);
check("somebody within reach needs none of it", steps(plan([{ do: "fight", trainer: "ERIKA" }])).join() === "fight");
check("nor does somebody it cannot help with", steps(plan([{ do: "fight", trainer: "SEVII SAM" }])).join() === "fight");
const south = steps(plan([{ do: "fight", trainer: "BLAINE" }]));
check("'fight BLAINE' is fifteen things first, and the sea is one of them", south.length === 16 && south.indexOf("LAPRAS") < south.indexOf("SURF") && south.indexOf("KOGA") < south.indexOf("SURF") && south.slice(-3).join() === "SECRET KEY,BLAINE'S QUIZ,fight", south.join(" > "));
const every = steps(plan(["ERIKA", "KOGA", "SABRINA", "BLAINE", "GIOVANNI"].map((trainer) => ({ do: "fight", trainer }))));
check("every badge is one plan, with nothing in it twice", every.filter((s) => s === "fight").length === 5 && !every.includes("KOGA") && new Set(every.filter((s) => s !== "fight")).size === every.length - 5, `${every.length} steps`);
check("a trip into Saffron wants TEA", steps(plan([{ do: "go", place: "SaffronCity" }])).join() === "TEA,go");
check("asking for what is done leaves the plan able to say so", steps(plan([{ do: "story", goal: "TEA" }], save(celadon, [0x2a6]))).join() === "story" || steps(plan([{ do: "story", goal: "TEA" }], save(celadon, [0x2a6]))).join() === "TEA");
check("supposing something does not change the save", supposing(fresh, STORY).flag(HID) && !fresh.flag(HID));
check("each has words for the list", stepText({ do: "story", goal: "LIFT KEY" }) === "Get the LIFT KEY");

// -- doors
const corner = spot("CeladonCity_GameCorner", 10, 5);
const floor4 = map("RocketHideout_B4F");
check("the hideout is shut until the poster has been pushed", !go(corner, map("RocketHideout_B1F"), []) && !!go(corner, map("RocketHideout_B1F"), [HID]));
check("the LIFT KEY can be walked to without one", !!go(corner, { ...floor4, x: 4, y: 3 }, [HID]));
check("Giovanni cannot", !go(corner, { ...floor4, x: 19, y: 5 }, [HID]));
check("nor with the key, while his guards stand", !go(corner, { ...floor4, x: 19, y: 5 }, [HID, LIFT]));
check("one guard is not both", !go(corner, { ...floor4, x: 19, y: 5 }, [HID, LIFT, DOOR_A]));
check("with both down he can", !!go(corner, { ...floor4, x: 19, y: 5 }, [HID, LIFT, DOOR_A, DOOR_B]));
const inLift = go(spot("RocketHideout_Elevator", 2, 5), { ...floor4, x: 19, y: 15 }, [HID, LIFT]);
check("the lift is asked for the right floor", inLift && inLift.ride && inLift.ride.row === 2 && inLift.ride.x === 0 && inLift.ride.y === 2, JSON.stringify(inLift && inLift.ride));
check("and is no use without its key", !go(spot("RocketHideout_Elevator", 2, 5), { ...floor4, x: 19, y: 15 }, [HID]));
check("the ghosts keep the tower shut until the SILPH SCOPE", !go(spot("PokemonTower_1F", 11, 17), map("PokemonTower_7F"), []) && !!go(spot("PokemonTower_1F", 11, 17), map("PokemonTower_7F"), [], [359]));
const lavender = spot("LavenderTown", 18, 10);
check("a sleeping SNORLAX is a wall and a woken one is not", !go(lavender, map("FuchsiaCity"), []) && !!go(lavender, map("FuchsiaCity"), [0x54]));
check("it is not sent down Cycling Road on foot", !W.reached(lavender, access(W, save(lavender, [0x54, 0x80]))).any(W.indexOf(...Object.values(map("Route17")))));

// -- spinners. The tile a slide ends on is the game's own, off a real run.
const b2 = (x, y) => spot("RocketHideout_B2F", x, y);
const slide = go(b2(3, 9), { ...map("RocketHideout_B2F"), x: 8, y: 11 }, [HID]);
check("a spinner lands where the game puts you, and says which way to step", slide && slide.tiles.length === 1 && slide.tiles[0].slide === 3, JSON.stringify(slide && slide.tiles));
const walkSlide = (path) => {
  let here = b2(3, 9);
  const pressed = [];
  const d = drive(() => walkPath([{ x: 8, y: 11, slide: 3 }]));
  let out = null;
  for (let f = 0; f < 400 && !out; f++) {
    const o = d.step({ position: here, party: [CUTTER], inBattle: false, fieldLocked: false });
    if (o.done) { out = o.result; break; }
    if (o.keys) pressed.push([f, o.keys]);
    if (pressed.length > 4 && f % 4 === 0 && path.length) here = b2(...path.shift());
  }
  return { out, pressed };
};
const good = walkSlide([[4, 9], [5, 9], [6, 9], [6, 10], [7, 11], [8, 11]]);
check("nothing is pressed once it has you", good.out && good.out.ok && good.pressed.every(([, k]) => k === BTN.RIGHT) && good.pressed.length < 16, `${good.pressed.length} frames`);
const wrong = walkSlide([[4, 9], [5, 9]]);
check("ending up somewhere else is said, not walked on from", wrong.out && !wrong.out.ok && wrong.out.reason === "left the planned path");

// -- things lying about are walls. One shut a run into a corner of B2F.
const boxed = go(b2(2, 4), { ...floor4, x: 19, y: 15 }, [HID, LIFT]);
check("a ball in the only way out is picked up", boxed && boxed.trees.some((t) => t.x === 2 && t.y === 5));
check("and is ordinary floor once it has been", go(b2(2, 4), { ...floor4, x: 19, y: 15 }, [HID, LIFT, A.on(...Object.values(map("RocketHideout_B2F"))).find((t) => t.x === 2 && t.y === 5).hide], []).steps > 0);
{
  // Every ball in the game with floor on both sides: step past it, and see
  // that it is only ever walked through as something to pick up.
  let round = 0, through = 0, blind = 0;
  for (const m of W.meta.maps) for (const [x, y, what] of m.o || []) {
    const grid = what === "ball" && W.gridOf(m.g, m.n);
    if (!grid || !grid.at(x - 1, y) || !grid.at(x + 1, y)) continue;
    const from = spot(m.name, x - 1, y);
    const p = go(from, { ...map(m.name), x: x + 1, y }, [HID, LIFT], [359]);
    if (!p) continue;
    const on = p.tiles.some((t) => t.x === x && t.y === y);
    if (!on) round++; else if (p.trees.some((t) => t.x === x && t.y === y)) through++; else blind++;
  }
  check("one that can be walked round is, and none is walked through unawares", round > 20 && !blind, `${round} round, ${through} picked up, ${blind} unawares`);
}

// -- Silph Co.: a guard, locked doors, and pads
const saffron = spot("SaffronCity", 33, 33);
const five = map("SilphCo_5F");
const OPEN = [0x2a6, 0x23c]; // TEA given, Mr. Fuji rescued
check("'fight SABRINA' works out the whole of it", steps(plan([{ do: "fight", trainer: "SABRINA" }])).join() === "TEA,ROCKET HIDEOUT,LIFT KEY,SILPH SCOPE,MR. FUJI,CARD KEY,SILPH CO.,fight");
check("the guard keeps the door until Mr. Fuji is back", !go(saffron, map("SilphCo_1F"), [0x2a6]) && !!go(saffron, map("SilphCo_1F"), OPEN));
check("the CARD KEY can be got without one", !!go(saffron, { ...five, x: 21, y: 21 }, OPEN));
const locked = go(spot("SilphCo_11F", 5, 18), { ...map("SilphCo_11F"), x: 5, y: 15 }, OPEN);
const opened = go(spot("SilphCo_11F", 5, 18), { ...map("SilphCo_11F"), x: 5, y: 15 }, OPEN, [355]);
check("the boardroom cannot be reached without the key", !locked);
check("and with it the door is something to press A at", opened && opened.trees.length > 0);
check("a door already opened is only floor", go(spot("SilphCo_11F", 5, 18), { ...map("SilphCo_11F"), x: 5, y: 15 }, [...OPEN, 0x28d]).trees.length === 0);
check("Sabrina's Gym waits for Team Rocket to go", !go(saffron, map("SaffronCity_Gym"), OPEN) && !!go(saffron, { ...map("SaffronCity_Gym"), x: 14, y: 12 }, [...OPEN, 0x3e]));
const maze = go(spot("SaffronCity_Gym", 14, 20), { ...map("SaffronCity_Gym"), x: 14, y: 12 }, [...OPEN, 0x3e]);
check("her maze is a string of pads, each one leg", maze && maze.pad && maze.to.name === "SaffronCity_Gym", JSON.stringify(maze && maze.pad));
check("and can be walked out of again", !!go(spot("SaffronCity_Gym", 14, 12), map("SaffronCity"), [...OPEN, 0x3e]));
{
  // A ROCKET stands in the one gap on 5F. The pad beside him goes to 9F, and
  // back again onto his far side.
  const key = `${five.mapGroup}/${five.mapNum}`;
  const past = go(spot("SilphCo_5F", 9, 19), { ...five, x: 21, y: 21 }, OPEN, [], { blocked: new Set([`${key}:9,20`]) });
  check("somebody in the only gap is got round by a pad and back", past && past.pad && past.pad.x === 10 && past.pad.y === 20, `${past && past.steps} steps`);
  check("standing on a pad is not being taken by it", go(spot("SilphCo_5F", 10, 20), { ...five, x: 21, y: 21 }, OPEN).pad === null);
}

// -- water, the switch, and the quiz
const SURFER = { name: "LAPRAS", level: 25, hp: 9, maxHp: 9, record: { personality: 2, otId: 1, species: 131, heldItem: 0, moves: [{ id: 57, pp: 15 }], evs: {} } };
const afloat = (position, flags = [], badges = 0b110111) => ({ ...save(position, flags, [355, 359]), badges, party: [CUTTER, SURFER] });
const sea = (from, to, state) => W.travel(from, to, access(W, state));
const pallet = spot("PalletTown", 12, 14);
const cinnabar = map("CinnabarIsland");
check("the sea is a wall to somebody who cannot SURF", !sea(pallet, cinnabar, save(pallet)));
const sail = sea(pallet, cinnabar, afloat(pallet));
check("and a road to somebody who can, with one place to get on", sail && sail.tiles.filter((t) => t.launch !== undefined).length === 1, `${sail && sail.steps} steps`);
check("knowing how is not enough without Koga's badge", !sea(pallet, cinnabar, afloat(pallet, [], 0b100111)));
check("the Safari Zone is behind a turnstile", !go(lavender, map("SafariZone_Center"), [0x54]) && !!go(lavender, map("SafariZone_Center"), [0x54, 0x800]));

const SW = 0x26c;
const statues = [["PokemonMansion_1F", 5, 5], ["PokemonMansion_2F", 2, 16], ["PokemonMansion_3F", 12, 5], ["PokemonMansion_B1F", 24, 29], ["PokemonMansion_B1F", 27, 5]].map(([n, x, y]) => ({ ...map(n), x, y }));
const door = spot("PokemonMansion_1F", 8, 31);
const byKey = [[5, 8], [4, 7], [6, 7], [5, 6]].map(([x, y]) => ({ ...map("PokemonMansion_B1F"), x, y })).filter((t) => W.gridOf(t.mapGroup, t.mapNum).at(t.x, t.y));
check("the SECRET KEY cannot be walked to, however the switch lies", !sea(door, byKey, afloat(door)) && !sea(door, byKey, afloat(door, [SW])));
const began = performance.now();
const inward = pressing(W, afloat(door), byKey, statues, SW);
check("but can by pressing the right statues in turn", inward && inward.press.length >= 2, `${inward && inward.press.length} presses, ${inward && inward.steps} steps, ${Math.round(performance.now() - began)}ms`);
// Walk what it says, flipping the switch each time, to see that it is true.
const follow = (state, way, goal) => {
  let now = state;
  for (const s of way.press) {
    const near = [[0, 1], [0, -1], [-1, 0], [1, 0]].map(([dx, dy]) => ({ ...s, x: s.x + dx, y: s.y + dy })).filter((t) => W.gridOf(t.mapGroup, t.mapNum).at(t.x, t.y));
    const leg = sea(now.position, near, now);
    if (!leg) return false;
    const on = !now.flag(SW);
    now = afloat({ x: leg.target.x, y: leg.target.y, map: { mapGroup: leg.target.mapGroup, mapNum: leg.target.mapNum } }, on ? [SW] : []);
  }
  return !!sea(now.position, goal, now);
};
check("and following it gets there", follow(afloat(door), inward, byKey));
const shutIn = spot("PokemonMansion_B1F", byKey[0].x, byKey[0].y);
const outward = pressing(W, afloat(shutIn, [SW]), [cinnabar], statues, SW);
check("and there is a way back out with it", outward && follow(afloat(shutIn, [SW]), outward, [cinnabar]), `${outward && outward.press.length} presses`);
check("somewhere already open needs nothing pressed", pressing(W, afloat(door), [cinnabar], statues, SW).press.length === 0);

const gym = spot("CinnabarIsland_Gym", 25, 22);
const quiz = [0x265, 0x267, 0x268, 0x269, 0x26a, 0x26b];
const toBlaine = (n) => sea(gym, { ...map("CinnabarIsland_Gym"), x: 5, y: 5 }, afloat(gym, quiz.slice(0, n)));
check("Blaine is behind six doors and not five", !toBlaine(5) && !!toBlaine(6));

// -- boulders
const CAVE = [["VictoryRoad_1F", 7, 18, 20, 16], ["VictoryRoad_2F", 6, 17, 2, 19], ["VictoryRoad_3F", 32, 5, 7, 7], ["VictoryRoad_3F", 33, 18, 34, 18], ["VictoryRoad_2F", 33, 19, 14, 19]];
const PUSHER = { name: "CLEFAIRY", level: 15, hp: 9, maxHp: 9, record: { personality: 3, otId: 1, species: 35, heldItem: 0, moves: [{ id: 70, pp: 15 }], evs: {} } };
const incave = (position, vars = [], flags = [0x58], objects = []) => ({ ...afloat(position, flags, 0xff), party: [CUTTER, SURFER, PUSHER], objects, var: (id) => (vars.includes(id) ? 100 : 0) });
const mouth = spot("VictoryRoad_1F", 11, 19);
const plateau = map("IndigoPlateau_Exterior");
check("the League is shut off by the boulders", !sea(mouth, plateau, incave(mouth)));
check("and open once each is where it goes", !!sea(mouth, plateau, incave(mouth, [0x4064, 0x4065, 0x4066, 0x4067], [0x59])));
// Push each of them by what it says, checking every push against the map.
{
  const vars = [];
  let flags = [0x58];
  let pushes = 0;
  let sound = true;
  for (const [i, [name, x, y, tx, ty]] of CAVE.entries()) {
    const way = pushing(W, incave(mouth, vars, flags), { ...map(name), x, y }, { x: tx, y: ty });
    if (!way) { sound = false; break; }
    const b = { x, y };
    for (const p of way) {
      const [dx, dy] = [[0, 1], [0, -1], [-1, 0], [1, 0]][p.dir];
      if (p.x !== b.x - dx || p.y !== b.y - dy) sound = false;
      b.x += dx; b.y += dy;
      const at = W.tile(W.indexOf(map(name).mapGroup, map(name).mapNum), b.x, b.y);
      if (!at.open) sound = false;
    }
    if (b.x !== tx || b.y !== ty) sound = false;
    pushes += way.length;
    if (i === 3) flags = [0x59]; else vars.push([0x4064, 0x4065, 0x4067, 0, 0x4066][i]);
  }
  check("all five boulders can be pushed home, one after another", sound && vars.length === 4, `${pushes} pushes`);
}
{
  const { mapGroup, mapNum } = map("VictoryRoad_1F");
  const pushed = { boulder: true, mapGroup, mapNum, homeX: 7, homeY: 18, x: 7, y: 19 };
  const now = access(W, incave(mouth, [], [0x58], [pushed]));
  check("a boulder that has been pushed is where it is, and not where it was", now.moved.has(`${mapGroup}/${mapNum}:7,18`) && now.walls.has(`${mapGroup}/${mapNum}:7,19`));
  check("and one in a corner is known to be stuck", pushing(W, incave(mouth, [], [0x58], [{ ...pushed, x: 4, y: 19 }]), { mapGroup, mapNum, x: 7, y: 18 }, { x: 20, y: 16 }) === null);
}
check("nobody pushes anything without Erika's badge", canPush(incave(mouth)) && !canPush({ ...incave(mouth), badges: 0xf7 }));
// The lip of a drop in Mt. Moon, which looks like floor on both sides of it.
const above = spot("MtMoon_B2F", 37, 13);
check("a drop cannot be walked off", sea(above, { ...map("MtMoon_B2F"), x: 37, y: 14 }, afloat(above))?.steps !== 1);
check("Cerulean Cave has somebody standing in it", !sea(spot("CeruleanCity", 10, 20), map("CeruleanCave_1F"), afloat(spot("CeruleanCity", 10, 20), [], 0xff)));

// -- the League
const rooms5 = teams({ var: () => 2 });
check("there are five teams, and the last is the rival's", rooms5.length === 5 && rooms5.every((t) => t.length >= 5) && rooms5[4].some((f) => f.species === 9));
const strong = (name, species, level, moves, over = {}) => {
  const s = likely(species, level);
  return { name, level, hp: s.hp, maxHp: s.hp, stats: [s.hp, s.attack, s.defense, s.speed, s.spAttack, s.spDefense], record: { personality: species * 1000 + level, otId: 1, species, heldItem: 0, experience: level ** 3, moves: moves.map((id) => ({ id, pp: MOVES[id].pp })), evs: {} }, ...over };
};
const id = (n) => MOVES.findIndex((m) => m.n === n);
const CHAR = strong("CHARIZARD", 6, 57, [id("WING ATTACK"), id("SMOKESCREEN"), id("EMBER"), id("METAL CLAW")]);
const LAP = strong("LAPRAS", 131, 25, [id("SURF"), id("BODY SLAM"), id("CONFUSE RAY"), id("PERISH SONG")]);
const PIKA = strong("PIKACHU", 25, 36, [id("THUNDERBOLT")]);
check("LAPRAS is who to bring up beside a CHARIZARD, not whoever is next highest", partnerFor([CHAR, PIKA, LAP], rooms5.flat()).name === "LAPRAS");
const lesson = bestLesson({ party: [CHAR, LAP], bag: { machines: [{ id: 314 }, { id: 341 }, { id: 293 }] } }, rooms5);
check("EARTHQUAKE goes to CHARIZARD, for the move that does nothing", lesson && lesson.item === 314 && lesson.mon.name === "CHARIZARD" && lesson.at === 1, lesson && `×${lesson.gain.toFixed(2)}`);
check("whichever of the four is asked for, it is the League", goalOf("BRUNO").id === "CHAMPION" && goalOf("the Elite Four").id === "CHAMPION" && !steps(plan([{ do: "fight", trainer: "LANCE" }])).includes("fight"));

// -- fighting them
{
  const gengar = { ...likely(94, 54), ability: 26, moves: [id("SHADOW PUNCH")] };
  const me = asFighter(strong("CHARIZARD", 6, 57, [id("EARTHQUAKE"), id("EMBER")]));
  check("EARTHQUAKE does nothing to something that floats", blow(me, gengar, id("EARTHQUAKE")) === 0 && quickest(me, gengar).id === id("EMBER"));
  const zubat = likely(41, 30);
  const fire = asFighter(strong("CHARIZARD", 6, 57, [id("FIRE BLAST"), id("WING ATTACK"), id("EMBER")]));
  check("five PP are not spent on what a lesser move would finish", quickest(fire, zubat).id !== id("FIRE BLAST"));
  const blastoise = rooms5[4].find((f) => f.species === 9);
  const lapras = strong("LAPRAS", 131, 48, [id("SURF"), id("BODY SLAM")]);
  check("LAPRAS is sent at BLASTOISE and CHARIZARD is not", ranked([CHAR, lapras], blastoise, { healing: true })[0].mon.name === "LAPRAS");
  const battle = { menu: "action", active: 0, action: 0, trainer: true, turn: 0 };
  const inBattle = (over = {}) => ({ party: [CHAR, lapras], battle, screen: "battle", waiting: {}, menu: { slot: 0 }, bag: { items: [{ id: 24, count: 1 }, { id: 19, count: 4 }], balls: [], pocket: 0, row: 0 },
    fight: { me: { ...asFighter(CHAR) }, foe: blastoise }, ...over });
  const c = captain({ items: true });
  c.keys(inBattle(), 0);
  check("so it changes places with it", c.keys(inBattle(), 24) === BTN.DOWN && c.keys(inBattle({ battle: { ...battle, action: 2 } }), 48) === BTN.A);
  check("and picks it out of the list", c.keys(inBattle({ battle: { ...battle, menu: "party" } }), 72) === BTN.DOWN && c.keys(inBattle({ battle: { ...battle, menu: "party" }, menu: { slot: 1 } }), 96) === BTN.A);
  const down = { ...CHAR, hp: 0, fainted: true };
  const d = captain({ items: true });
  const losing = inBattle({ party: [strong("PIDGEY", 16, 38, [id("GUST")]), down], fight: { me: asFighter(strong("PIDGEY", 16, 38, [id("GUST")])), foe: blastoise } });
  check("somebody losing anyway gets the best of them back up", d.keys(losing, 0) === 0 && d.keys(losing, 24) === BTN.RIGHT);
}

{
  const town = spot("ViridianCity", 20, 20);
  const waiting = (flags = []) => ({ ...afloat(town, flags, 0xff), var: (n) => (n === 0x4054 ? 3 : 0) });
  check("nobody walks past a rival who is waiting without meaning to", !sea(town, map("Route22_NorthEntrance"), waiting()));
  check("and once he has been beaten it is only a road", !!sea(town, map("Route22_NorthEntrance"), waiting([0x6b3])));
}
// Behind a locked door. The same battle again from inside, and after enough of
// that, outside for more training and in once more.
{
  const goal = goalOf("CHAMPION");
  const real = { run: goal.run, toughen: goal.toughen, done: goal.done };
  const calls = [];
  let entered = 0;
  let inside = 0;
  let trained = 0;
  goal.run = function* (w, a, mark) {
    const now = yield 0;
    if (!inside) { entered++; mark(now, { stage: "outside", outer: true }); inside = 1; }
    mark(now, { stage: 0 });
    if (trained < 1) return { ok: false, lost: true, reason: "Lorelei won" };
    goal.done = () => true;
    return { ok: true, reason: "won" };
  };
  goal.toughen = function* () { yield 0; trained++; return { ok: true }; };
  const io = { mark: (n = "step") => calls.push(`mark ${n}`), rewind: (n = "step") => { calls.push(`back ${n}`); if (n === "outer") inside = 0; } };
  const now = { ...afloat(plateau.x === undefined ? spot("IndigoPlateau_Exterior", 11, 8) : plateau), party: [CHAR, LAP], inBattle: false, screen: "overworld", fieldLocked: false, waiting: {} };
  const run = planRunner({ steps: [{ do: "story", goal: "CHAMPION" }] }, { world: W, atlas: A, io });
  let out = null;
  for (let i = 0; i < 9000 && !(out && out.done); i++) out = run.step(now);
  const back = (n) => calls.filter((c) => c === `back ${n}`).length;
  check("a battle behind a locked door is tried again from inside it", back("step") === 7 && !calls.includes("shop"));
  check("and then it goes outside, trains, and comes back in", back("outer") === 1 && trained === 1 && entered === 2 && out && out.ok, out && out.reason);
  Object.assign(goal, real);
}
// What is worth stopping for, bringing somebody up.
{
  const wild = (species, level, moves) => ({ party: [LAP, CHAR], screen: "battle", waiting: {}, menu: { slot: 0 }, bag: null,
    battle: { menu: "action", active: 0, action: 0, trainer: false, turn: 0 }, fight: { me: asFighter(LAP), foe: { ...likely(species, level), moves } } });
  const c = (s) => { const k = captain({ raising: LAP, items: false }); return { keys: k.keys(s, 0), leave: k.leave }; };
  check("a MACHOP is run from: it would win, and it is not worth anybody else's time", c(wild(66, 34, [id("KARATE CHOP")])).leave === true);
  check("a MACHOKE is changed places for", c(wild(67, 46, [id("LOW KICK")])).keys === 0 && !c(wild(67, 46, [id("LOW KICK")])).leave);
}
// Two against two, where the first two on the list are out already.
{
  const pair = { party: [CHAR, { ...PIKA, hp: 0, fainted: true }, LAP], menu: { slot: 0 }, battle: { double: true, menu: "party" }, fight: { foe: likely(31, 45) } };
  check("whoever is already out is not sent out again", sendOutKeys(pair, true) === BTN.DOWN && sendOutKeys({ ...pair, menu: { slot: 2 } }, true) === BTN.A);
  check("and one against one it still is whoever suits", sendOutKeys({ ...pair, battle: { menu: "party" } }, true) === BTN.A);
}

// -- who carries the player, and who makes way
const stored = (species) => ({ storage: { mons: [{ species, box: 0, slot: 3 }] } });
check("somebody who already can is asked first", surferFor({ party: [CUTTER, SURFER] }).ready === true);
check("then one in the PC, without a trip for LAPRAS", surferFor({ party: [CUTTER], ...stored(131) }).species === 131);
check("and with nobody, LAPRAS is fetched", surferFor({ party: [CUTTER], storage: { mons: [] } }) === null && chainTo(goalOf("SURF"), fresh).some((g) => g.id === "LAPRAS"));
const low = { ...CUTTER, name: "NIDORAN", level: 12, record: { ...CUTTER.record, personality: 7, moves: [{ id: 64, pp: 9 }] } };
check("whoever knows a field move is never put away", spare([{ ...CUTTER, level: 2 }, low]) === 1 && spare([CUTTER]) === -1);
{
  const held = (m) => ({ mon: m, moves: m.record.moves.map((v) => v.id), item: 0 });
  const other = { ...low, name: "PIKACHU", record: { ...low.record, personality: 8, species: 25 } };
  const pc = (...species) => ({ mons: species.map((s) => ({ species: s })) });
  check("one in the PC for one out is what was agreed", overswapped([held(CUTTER), held(low)], { party: [CUTTER, SURFER], storage: pc(15) }) === null);
  check("two is not", /not in the party/.test(overswapped([held(CUTTER), held(low), held(other)], { party: [CUTTER, SURFER, SURFER], storage: pc(15, 25) }) || ""));
  check("nor is a party that came back smaller", /short/.test(overswapped([held(CUTTER), held(low)], { party: [CUTTER], storage: pc(15) }) || ""));
}
check("a move that has been asked for replaces the least use in a fight, never CUT", moveToSpare([{ id: 15 }, { id: 54 }, { id: 34 }, { id: 109 }]) === 1);

// -- ghosts
const fightAs = (battle) => {
  const big = { ...CUTTER, level: 60, hp: 100, maxHp: 100 };
  const d = drive(() => throughBattle());
  const keys = new Set();
  for (let i = 0; i < 80; i++) keys.add(d.step({ party: [big], inBattle: true, battle: { menu: "action", action: 0, cursor: 0, active: 0, ...battle }, fight: { foe: { level: 30, types: [4, 4], species: 105, hp: 50, maxHp: 50 } } }).keys);
  return keys;
};
check("one far weaker is run from", fightAs({ ghost: null }).has(BTN.RIGHT) || fightAs({ ghost: null }).has(BTN.DOWN));
check("but not the ghost on the stairs, which would only come back", [...fightAs({ ghost: "shown" })].every((k) => k === 0 || k === BTN.A));
check("a ghost with no name is always run from", !fightAs({ ghost: "hidden" }).has(BTN.A));

// -- a crowded road. Somebody steps in front every few tiles of Route 13, a
// dozen in all. Eight used to be taken for a guard, and the only way on was shut.
{
  const from = spot("Route13", 62, 5);
  const target = { ...map("Route14") };
  let here = { ...from };
  let held = 0;
  let moves = 0;
  let person = null;
  let since = 0;
  const been = new Set();
  let crowd = 0;
  const trip = drive(() => goTo(W, target), { budget: 60 * 60 * 20 });
  const grid = W.gridOf(target.mapGroup, target.mapNum) && W.gridOf(from.map.mapGroup, from.map.mapNum);
  let out = null;
  for (let f = 0; f < 60 * 60 * 10 && !out; f++) {
    const o = trip.step({ ...save(here, [0x54]), inBattle: false, fieldLocked: false, frame: f });
    if (o.done) { out = o.result; break; }
    const d = [BTN.DOWN, BTN.UP, BTN.LEFT, BTN.RIGHT].findIndex((b) => o.keys & b);
    if (d < 0) { held = 0; continue; }
    if (++held < 8) continue;
    const [dx, dy] = [[0, 1], [0, -1], [-1, 0], [1, 0]][d];
    const to = { ...here, x: here.x + dx, y: here.y + dy };
    if (to.x < 0) { here = { x: 23, y: to.y, map: map("Route14") }; continue; }
    if (moves >= 4 && crowd < 12) { person = `${to.x},${to.y}`; moves = 0; crowd++; since = f; }
    if (f - since > 300) person = null; // they wander off
    if (person === `${to.x},${to.y}` || !grid.at(to.x, to.y)) continue;
    here = to; held = 0;
    if (!been.has(`${to.x},${to.y}`)) moves++;
    been.add(`${to.x},${to.y}`);
  }
  check("a crowd is not a guard, and does not shut the road", crowd === 12 && out && out.ok, `${crowd} people, ${out && (out.reason || "got there")}`);
}

// -- "no way" is final only if there never was one. A way that was there a
// minute ago is blocked, and blocked is worth another go.
{
  const from = spot("Route13", 62, 5);
  const stuck = drive(() => goTo(W, map("Route14")));
  const never = drive(() => goTo(W, map("FuchsiaCity")));
  let a = null, b = null;
  for (let f = 0; f < 60 * 60 && !(a && b); f++) {
    const seen = { inBattle: false, fieldLocked: false, frame: f };
    if (!a) { const o = stuck.step({ ...save(from, [0x54]), ...seen }); if (o.done) a = o.result; }
    if (!b) { const o = never.step({ ...save(lavender), ...seen }); if (o.done) b = o.result; }
  }
  check("being hemmed in is worth another go", a && !a.ok && !a.unreachable, a && a.reason);
  check("and there being no road is not", b && !b.ok && b.unreachable, b && b.reason);
}

// -- a milestone is a step like any other
{
  const lead = { ...CUTTER, slot: 0 };
  const run = planRunner({ steps: [{ do: "story", goal: "TEA" }] }, { world: W, atlas: A });
  let out = null;
  for (let i = 0; i < 400 && !out; i++) { const o = run.step({ ...save(celadon, [0x2a6]), party: [lead], inBattle: false, fieldLocked: false, screen: "overworld", objects: [], frame: i }); if (o.done) out = o; }
  check("one already done is over at once, and well", out && out.ok && /already done/.test(out.reason), out && out.reason);
}

console.log(failures ? `\n${failures} FAILED` : "\nall good");
process.exit(failures ? 1 : 0);
