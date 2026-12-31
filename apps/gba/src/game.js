// game.js — what the emulator can see of the game it is running.
//
// The core is a Game Boy Advance and knows nothing about Pokémon. This is the
// decoder ring: a handful of addresses in the cartridge's work RAM, and the
// structs they point at. It exists so that something driving the game — a
// policy, a readout — can act on what is actually true rather than on what a
// screenshot appears to show.
//
// The addresses come from `symbols.js`, which is generated (see the table
// below). The shape test that originally found them is still here and still
// runs: `partyOf` re-validates on every read and returns null rather than
// plausible nonsense. A named address and a shape that fits are different
// kinds of evidence, and the second one still catches a record read
// mid-write, which no address can.

import { decode } from "./mon.js";
import { SYMBOLS, PARTY_MENU_SLOT } from "./symbols.js";

/** Cartridges this knows how to read, by the four-character code in the ROM
 *  header.
 *
 *  The addresses are no longer found by searching a running machine's RAM for
 *  the shape they must have. That method worked -- and produced one answer
 *  that was wrong for weeks. `0x0203b0a8`, believed to be "which Pokémon is
 *  out in battle", is nine bytes into `gPartyMenu`; it reads zero in an
 *  ordinary battle, which is the right answer for the wrong reason, so it
 *  never failed loudly. They come from the decompilation's own symbol files
 *  now (`tools/gen-symbols.mjs`), which agreed with every hand-found address
 *  except that one.
 *
 *  FireRed and LeafGreen share their RAM layout exactly -- checked across both
 *  published builds, not assumed -- so both get the same table. The battle
 *  menus are ROM code addresses and do differ between builds, which is why
 *  they are lists: the running one is recognised rather than assumed, and a
 *  build in neither list simply fails to match and falls back to mashing A,
 *  which is what this did before any of it.
 */
const LAYOUT = {
  party: SYMBOLS.gPlayerParty,
  partyCount: SYMBOLS.gPlayerPartyCount,
  main: SYMBOLS.gMain,
  saveBlock: SYMBOLS.gSaveBlock1Ptr,
  controllerFuncs: SYMBOLS.gBattlerControllerFuncs,
  actionCursor: SYMBOLS.gActionSelectionCursor,
  moveCursor: SYMBOLS.gMoveSelectionCursor,
  battlerParty: SYMBOLS.gBattlerPartyIndexes,
  partyMenuSlot: PARTY_MENU_SLOT,
  fieldLocked: SYMBOLS.sLockFieldControls,
  partyMenu: SYMBOLS.gPartyMenu,
  partyMenuInternal: SYMBOLS.sPartyMenuInternal,
  listMenu: SYMBOLS.sMenu,
  battleType: SYMBOLS.gBattleTypeFlags,
  atActionMenu: SYMBOLS.HandleInputChooseAction,
  atMoveList: SYMBOLS.HandleInputChooseMove,
  atTarget: SYMBOLS.HandleInputChooseTarget,
  atPartyMenu: SYMBOLS.WaitForMonSelection,
  script: SYMBOLS.gBattlescriptCurrInstr,
  scripting: SYMBOLS.gBattleScripting,
  battleStruct: SYMBOLS.gBattleStruct,
  moveToLearn: SYMBOLS.gMoveToLearn,
  battleMons: SYMBOLS.gBattleMons,
  outcome: SYMBOLS.gBattleOutcome,
  results: SYMBOLS.gBattleResults,
  enemyParty: SYMBOLS.gEnemyParty,
  bagMenu: SYMBOLS.gBagMenuState,
  saveBlock2: SYMBOLS.gSaveBlock2Ptr,
  tasks: SYMBOLS.gTasks,
  forgetCursor: SYMBOLS.sMoveSelectionCursorPos,
  askToLearn: SYMBOLS.BattleScript_AskToLearnMove,
  evolutionTask: SYMBOLS.Task_EvolutionScene,
  objects: SYMBOLS.gObjectEvents,
  startOrder: SYMBOLS.sStartMenuOrder,
  startCount: SYMBOLS.sNumStartMenuItems,
  shop: SYMBOLS.sShopData,
  boxes: SYMBOLS.gPokemonStoragePtr,
  boxArea: SYMBOLS.sCursorArea,
  boxPosition: SYMBOLS.sCursorPosition,
  machines: SYMBOLS.sTMCaseStaticResources,
  waiting: {
    shopMenu: SYMBOLS.Task_ShopMenu,
    shopList: SYMBOLS.Task_BuyMenu,
    howMany: SYMBOLS.Task_BuyHowManyDialogueHandleInput,
    chooseMon: SYMBOLS.Task_HandleChooseMonInput,
    forgetMove: SYMBOLS.Task_HandleReplaceMoveYesNoInput,
    stopLearning: SYMBOLS.Task_HandleStopLearningMoveYesNoInput,
    yesNo: SYMBOLS.Task_YesNoMenu_HandleInput,
    choose: SYMBOLS.Task_MultichoiceMenu_HandleInput,
    pcMenu: SYMBOLS.Task_PCMainMenu,
    box: SYMBOLS.Task_PokeStorageMain,
    boxMon: SYMBOLS.Task_OnSelectedMon,
    whichBox: SYMBOLS.Task_DepositMenu,
    machines: SYMBOLS.Task_HandleListInput,
    machine: SYMBOLS.Task_ContextMenu_HandleInput,
  },
  screens: {
    overworld: SYMBOLS.CB2_Overworld,
    battle: SYMBOLS.BattleMainCB2,
    evolution: SYMBOLS.CB2_EvolutionSceneUpdate,
    summary: SYMBOLS.CB2_RunPokemonSummaryScreen,
    party: SYMBOLS.CB2_UpdatePartyMenu,
    bag: SYMBOLS.CB2_BagMenuRun,
    shop: SYMBOLS.CB2_BuyMenu,
  },
};

const KNOWN = {
  BPRE: { name: "FireRed", ...LAYOUT },
  BPRG: { name: "LeafGreen", ...LAYOUT },
};

const EWRAM_BASE = 0x02000000;
const IWRAM_BASE = 0x03000000;

/** `gMain` is the game's per-frame bookkeeping struct, and the one field worth
 *  reading out of it is whether a battle is happening. It was found the same
 *  way as the party: the only word in IWRAM advancing by exactly forty over
 *  forty frames is its vblank counter, and the three callback pointers ahead
 *  of it all land in ROM, which nothing else at that address would.
 *
 *  The offset and the bit come from the game's own source rather than from
 *  observation -- unlike the party, this flag has never been *watched* turning
 *  on here. So nothing downstream trusts it on its own: the policy runner
 *  cross-checks it against HP actually falling and stops if the two disagree.
 *  Read `inBattleOf` as evidence, not as fact. */
const MAIN_FLAGS = 0x439;
const IN_BATTLE = 1 << 1;

/** `BATTLE_TYPE_TRAINER`, from the game's own constants. */
const BATTLE_TYPE_DOUBLE = 1 << 0;
const BATTLE_TYPE_TRAINER = 1 << 3;
/** The ghosts of the Pokémon Tower, and the bit that says the SILPH SCOPE
 *  has shown what one is. */
const BATTLE_TYPE_SAFARI = 1 << 7;
const BATTLE_TYPE_GHOST = 1 << 15;
const BATTLE_TYPE_UNVEILED = 1 << 13;

/** One party slot: eighty bytes of box data, then the fields that only a
 *  Pokémon in a party has. */
const SLOT = 100;
const OFF = { nickname: 8, level: 84, hp: 86, maxHp: 88 };

/** The byte of box flags; bit 1 is set on any slot that holds a Pokémon. */
const HAS_SPECIES = 0x13;

// The games store text in their own character set. Only the printable run
// matters here: everything else in a nickname is padding.
function decodeName(bytes) {
  let out = "";
  for (const byte of bytes) {
    if (byte === 0xff) break;
    if (byte === 0x00) out += " ";
    else if (byte >= 0xa1 && byte <= 0xaa) out += String.fromCharCode(48 + byte - 0xa1);
    else if (byte >= 0xbb && byte <= 0xd4) out += String.fromCharCode(65 + byte - 0xbb);
    else if (byte >= 0xd5 && byte <= 0xee) out += String.fromCharCode(97 + byte - 0xd5);
    else if (byte === 0xae) out += "-";
    else if (byte === 0xb0) out += "…";
    else out += "";
  }
  return out.trim();
}

export function supports(code) {
  return Object.prototype.hasOwnProperty.call(KNOWN, code);
}

export function gameName(code) {
  return KNOWN[code] ? KNOWN[code].name : null;
}

/**
 * The player's party, or null if this cartridge is not one of the ones above
 * or its memory does not currently hold something shaped like a party.
 *
 * `view` is a Uint8Array over the machine's work RAM. It is re-derived by the
 * caller each read: WebAssembly memory can move when it grows, and a stale
 * view reads whatever is there now.
 */
export function partyOf(view, code) {
  const map = KNOWN[code];
  if (!map || !view) return null;

  const said = view[map.partyCount - EWRAM_BASE];
  if (!(said >= 1 && said <= 6)) return null;

  const base = map.party - EWRAM_BASE;
  // The count is not trusted downwards. The game recounts the party by zeroing
  // this byte and adding one per Pokémon, so for a frame at a time it reads 1
  // with six Pokémon standing there. One of those frames, landing as a lead
  // fainted, read as "every Pokémon has fainted" and ended a run for good with
  // five of them healthy. An occupied slot is one whose record says it holds a
  // species, which is the same test the recount itself is making.
  let count = said;
  while (count < 6 && view[base + count * SLOT + HAS_SPECIES] & 2) count++;
  const read16 = (at) => view[at] | (view[at + 1] << 8);
  const party = [];
  for (let slot = 0; slot < count; slot++) {
    const at = base + slot * SLOT;
    const level = view[at + OFF.level];
    const hp = read16(at + OFF.hp);
    const maxHp = read16(at + OFF.maxHp);
    // The same shape test that found the array in the first place. A party
    // read mid-write, or from a cartridge that merely shares a game code,
    // fails it -- and a policy acting on nonsense is worse than one that
    // waits.
    if (!(level >= 1 && level <= 100)) return null;
    if (!(maxHp >= 1 && maxHp <= 999) || hp > maxHp) return null;
    party.push({
      slot,
      name: decodeName(view.subarray(at + OFF.nickname, at + OFF.nickname + 10)),
      level,
      hp,
      maxHp,
      fainted: hp === 0,
      // The six numbers as the game last worked them out, HP first. Effort
      // earned since then is in the record and not in these.
      stats: [maxHp, read16(at + 90), read16(at + 92), read16(at + 94), read16(at + 96), read16(at + 98)],
      // The encrypted half: species, moves, PP, EVs, IVs. Null when the
      // checksum disagrees, which is a record caught mid-write rather than a
      // reason to throw away the plain fields that did read cleanly.
      record: decode(view, at),
    });
  }
  return party;
}

/** Which battle menu is up, and where its cursor is.
 *
 *  `gBattlerControllerFuncs[0]` is a function pointer that *is* the state:
 *  one address while the FIGHT/BAG/POKéMON/RUN menu waits for input, another
 *  while the move list does. Found by diffing a machine's RAM across a single
 *  A press in a real battle -- it was the only word in either RAM that
 *  changed from one ROM pointer to another -- and it stays put while the
 *  cursor moves, which is what makes it a state rather than a step counter.
 *
 *  The cursor is `gMoveSelectionCursor[0]`, and it moves by XOR: left and
 *  right flip bit 0, up and down flip bit 1. So any move is at most two
 *  presses away -- but *which* of the two directions is not free, because the
 *  cursor does not wrap. RIGHT from the right-hand column does nothing at all.
 *  `cursorStep` in `buttons.js` is the only place that should decide this; the
 *  sentence that used to be here said the direction did not matter and cost a
 *  full minute of pressing RIGHT at a move with no PP.
 *
 *  Returns null when this is not a build these addresses describe, and
 *  `{ menu: null }` when a battle is doing something other than waiting for
 *  a menu choice -- text, an animation, or anything unrecognised. The
 *  difference matters: null means do not act on this at all. */
export function battleMenuOf(iwram, ewram, code) {
  const map = KNOWN[code];
  if (!map || !map.controllerFuncs || !iwram || !ewram) return null;

  const at = map.controllerFuncs - IWRAM_BASE;
  if (at < 0 || at + 16 > iwram.length) return null;
  // Two against two, there are two of ours, each with menus of its own: the
  // first and third of the four. Whichever is being asked is who this is about.
  const double = (word(ewram, map.battleType - EWRAM_BASE) & BATTLE_TYPE_DOUBLE) !== 0;
  const asked = (which) => [map.atActionMenu, map.atMoveList, map.atTarget, map.atPartyMenu].some((l) => l.includes(word(iwram, at + which * 4)));
  const side = double && !asked(0) && asked(2) ? 2 : 0;
  const fn = word(iwram, at + side * 4);

  const cursorAt = map.moveCursor - EWRAM_BASE;
  if (cursorAt < 0 || cursorAt >= ewram.length) return null;

  const at8 = (address) => {
    const o = address - EWRAM_BASE;
    return o >= 0 && o < ewram.length ? ewram[o] : 0;
  };
  const at32 = (address) => {
    const o = address - EWRAM_BASE;
    if (o < 0 || o + 4 > ewram.length) return 0;
    return (ewram[o] | (ewram[o + 1] << 8) | (ewram[o + 2] << 16) | (ewram[o + 3] << 24)) >>> 0;
  };

  return {
    /** The raw controller pointer. Kept so a build whose menus this does not
     *  recognise can *say* the number instead of silently doing nothing --
     *  which is exactly how a wrong one went unnoticed. */
    fn,
    menu:
      // A list per build, because these are ROM code addresses and the two
      // published builds put them twenty bytes apart. Matching against the
      // list is its own proof that the right one was found.
      map.atActionMenu.includes(fn) ? "action"
      : map.atMoveList.includes(fn) ? "move"
      : map.atTarget.includes(fn) ? "target"
      // "Choose a POKéMON", which the game also opens by itself when the one
      // that was out faints. Learned by opening it: A picks the highlighted
      // party member, and A again takes SHIFT, which is already under the
      // cursor. Two presses and the next one is out.
      : map.atPartyMenu.includes(fn) ? "party"
      : null,
    /** Two against two, and which of the four battlers this is about. */
    double, side,
    cursor: at8(map.moveCursor + side) & 3,
    /** FIGHT 0, BAG 1, POKéMON 2, RUN 3 — the same XOR grid as the moves. */
    action: at8(map.actionCursor + side) & 3,
    /** Which party member is actually out.
     *
     *  `gBattlerPartyIndexes` is one entry per battler and the player is the
     *  first, so the low byte of entry zero is the slot. This used to read
     *  `gPartyMenu + 8` instead -- the party menu's *type* -- which is zero in
     *  an ordinary battle and so looked correct until the menu opened. */
    active: at8(map.battlerParty + side * 2),
    /** Where the cursor sits in the party menu, in battle or out of it. */
    slot: at8(map.partyMenuSlot),
    /** Whether this is a trainer, who cannot be run from.
     *
     *  Worth the address on its own. A run interrupted by a battle wants to
     *  leave, so it steers the cursor to RUN and presses A -- and against a
     *  trainer the game answers "No! There's no running from a trainer
     *  battle!" and puts the cursor back. Nothing could see that, so the
     *  policy pressed RUN at the Nugget Bridge for a full minute and then
     *  reported that the battle had stopped responding. The battle was
     *  responding perfectly. */
    trainer: (at32(map.battleType) & BATTLE_TYPE_TRAINER) !== 0,
    /** The Safari Zone, where there is no fighting: BALL, BAIT, ROCK, RUN. */
    safari: (at32(map.battleType) & BATTLE_TYPE_SAFARI) !== 0,
    /** Turns that have passed in this battle. */
    turn: iwram[map.results + 0x13 - IWRAM_BASE] ?? null,
    /** "hidden" is a ghost nobody can hit, and running is all there is.
     *  "shown" is the one that blocks the stairs, and running from it only
     *  puts you back in front of it. */
    ghost: (at32(map.battleType) & BATTLE_TYPE_GHOST) === 0 ? null
      : (at32(map.battleType) & BATTLE_TYPE_UNVEILED) ? "shown" : "hidden",
  };
}

/** Where the player is standing.
 *
 *  `gSaveBlock1Ptr` is a word in IWRAM holding the address of SaveBlock1,
 *  which begins with the player's tile and the map they are on. It was found
 *  by walking six tiles left and looking for the only word pair in EWRAM whose
 *  x fell by six while y held -- and then confirmed twice over: the sole
 *  pointer anywhere in the machine to that address, and a second structure
 *  seven tiles away in both axes, which is the map border offset the games
 *  add to object coordinates. Five more fields of the struct then read
 *  correctly without being asked to (party count, the lead's level and HP).
 *
 *  Unlike the battle flag, this needs no faith: press LEFT and x falls by one.
 *  That is what makes it worth building on -- a runner that knows whether it
 *  actually moved can tell being blocked by an item ball from walking, which
 *  is the difference between pacing in a grass patch and bumping into a wall
 *  for ninety seconds. */
const SB = { pos: 0x00, location: 0x04, lastHeal: 0x1c, partyCount: 0x34 };

/** WarpData is eight bytes, not seven: an alignment pad sits after `warpId`,
 *  so the coordinates start at +4. Reading them at +3 gives plausible-looking
 *  nonsense, which is how this was found. */
const warpAt = (view, at) => ({
  mapGroup: view[at],
  mapNum: view[at + 1],
  x: (view[at + 4] | (view[at + 5] << 8)) << 16 >> 16,
  y: (view[at + 6] | (view[at + 7] << 8)) << 16 >> 16,
});

export function positionOf(iwram, ewram, code) {
  const map = KNOWN[code];
  if (!map || !map.saveBlock || !iwram || !ewram) return null;

  const at = map.saveBlock - IWRAM_BASE;
  if (at < 0 || at + 4 > iwram.length) return null;
  const block =
    (iwram[at] | (iwram[at + 1] << 8) | (iwram[at + 2] << 16) | (iwram[at + 3] << 24)) >>> 0;

  // The pointer is the whole verification. SaveBlock1 lives in EWRAM, so an
  // address outside it means the game has not built the block yet, or this
  // cartridge does not keep it here -- either way there is nothing to read.
  const base = block - EWRAM_BASE;
  if (!(base >= 0 && base + 0x40 <= ewram.length)) return null;

  const read16 = (o) => (ewram[o] | (ewram[o + 1] << 8)) << 16 >> 16;
  const x = read16(base + SB.pos);
  const y = read16(base + SB.pos + 2);
  // A map is at most a few hundred tiles across, and the party count is right
  // there to cross-check against. Memory that fails either is not SaveBlock1.
  if (!(x >= 0 && x < 1000 && y >= 0 && y < 1000)) return null;
  const count = ewram[base + SB.partyCount];
  if (!(count >= 1 && count <= 6)) return null;

  return {
    x,
    y,
    map: warpAt(ewram, base + SB.location),
    lastHeal: warpAt(ewram, base + SB.lastHeal),
  };
}

/**
 * Whether the game currently has the controls.
 *
 * `sLockFieldControls` is one byte that the overworld sets whenever a script,
 * a cutscene or a message box is in charge, and clears when the player can
 * walk again. It is the direct answer to the question every freeze in this
 * app has really been asking.
 *
 * Before this, the answer was inferred: press a direction for two seconds, and
 * if the tile never changed, guess that something is on screen and press A.
 * That works, and it is slow, and it cannot tell a message box from a wall.
 * "CLEFAIRY fainted…" sat there for as long as the guard allowed because
 * nothing could see the box.
 *
 * Null rather than false when it cannot be read: not knowing and knowing there
 * is no lock are different, and a caller that treats them the same is the
 * mistake this file keeps making.
 */
export function fieldLockedOf(iwram, code) {
  const map = KNOWN[code];
  if (!map || !map.fieldLocked || !iwram) return null;
  const at = map.fieldLocked - IWRAM_BASE;
  if (at < 0 || at >= iwram.length) return null;
  return iwram[at] !== 0;
}

/**
 * `MENU_*`, the ids the party submenu is built from.
 *
 * Read rather than counted. The submenu is not a fixed list -- it grows an
 * entry for every field move the selected Pokémon knows -- and the two ways to
 * cope with that are to compute the offset or to find out. Computing it means
 * keeping a list of every field move in the game and being right about it
 * forever. Finding out means reading four bytes.
 *
 * What made this worth doing rather than interesting: the old code searched by
 * *trying*. It pressed A on entry one, saw whether the party had reordered,
 * pressed A on entry two, and so on. Entry three is ITEM, and pressing A there
 * opens GIVE, and the next A in the sequence gave a Moon Stone to the player's
 * Charizard. A menu where the wrong guess costs somebody an item is a menu you
 * read before you press.
 */
export const MENU = { SUMMARY: 0, SWITCH: 1, CANCEL: 2, ITEM: 3, GIVE: 4, TAKE: 5, SHIFT: 10 };

/** `gPartyMenu.action` while a Pokémon is held, waiting to be put somewhere. */
const SWITCHING = 8;

/**
 * The party menu as something to act on: which entries its submenu is
 * offering, where the cursor is, and which slot is held.
 *
 * Null when nothing can be read. Every field is a fact from the game's own
 * memory, so a caller can press one button and then check that the thing it
 * meant actually happened -- which is the rule this app keeps re-learning.
 */
export function partyMenuOf(ewram, code) {
  const map = KNOWN[code];
  if (!map || !map.partyMenuInternal || !ewram) return null;

  const at8 = (address) => {
    const o = address - EWRAM_BASE;
    return o >= 0 && o < ewram.length ? ewram[o] : 0;
  };
  const at32 = (address) => {
    const o = address - EWRAM_BASE;
    if (o < 0 || o + 4 > ewram.length) return 0;
    return (ewram[o] | (ewram[o + 1] << 8) | (ewram[o + 2] << 16) | (ewram[o + 3] << 24)) >>> 0;
  };

  // The scratch struct is allocated when the screen opens and freed when it
  // closes, so a null pointer is the ordinary answer for "no party menu".
  const internal = at32(map.partyMenuInternal);
  let actions = null;
  if (internal > EWRAM_BASE && internal < EWRAM_BASE + ewram.length) {
    const count = at8(internal + 23);
    // Eight is the array's size. A count outside it means this is not the
    // struct -- freed memory, a build that moved it -- and the honest answer
    // is that the entries are unknown, never a list read out of whatever is
    // there now.
    if (count >= 1 && count <= 8) {
      actions = [];
      for (let i = 0; i < count; i++) actions.push(at8(internal + 15 + i));
    }
  }

  return {
    /**
     * Whether the party screen is up at all.
     *
     * The scratch struct is allocated when it opens and freed when it closes,
     * so this is the game's own answer rather than an inference from a cursor
     * that might just be stale. It matters because every other field here
     * reads zero in the overworld, and zero is a legitimate cursor position --
     * a caller that cannot tell "closed" from "on the first entry" starts
     * pressing at a game that is not listening.
     */
    open: internal > EWRAM_BASE && internal < EWRAM_BASE + ewram.length,
    /** The submenu entries as `MENU_*` ids, or null when they cannot be read. */
    actions,
    /** Where the cursor sits in whichever list menu is up. */
    cursor: at8(map.listMenu + 2),
    /** The last valid index, so a cursor can be walked without falling off. */
    lastIndex: at8(map.listMenu + 4),
    /** The party slot under the cursor, or being held during a switch. */
    slot: at8(map.partyMenu + 9),
    /** Where a held Pokémon will go when A is pressed. */
    moveTo: at8(map.partyMenu + 10),
    /** True once SWITCH has been taken and the game is asking "move where?". */
    switching: at8(map.partyMenu + 11) === SWITCHING,
  };
}

/** Whether two readings are the same tile of the same map. Being blocked and
 *  walking look identical from the buttons; they differ only here. */
export function sameTile(a, b) {
  return (
    !!a && !!b && a.x === b.x && a.y === b.y &&
    a.map.mapGroup === b.map.mapGroup && a.map.mapNum === b.map.mapNum
  );
}

/**
 * Whether the game currently believes it is in a battle, or null if this
 * cartridge is not one it can read. See MAIN_FLAGS above for why this is
 * evidence rather than fact.
 */
export function inBattleOf(view, code) {
  const map = KNOWN[code];
  if (!map || !view) return null;
  const at = map.main + MAIN_FLAGS - IWRAM_BASE;
  if (at < 0 || at >= view.length) return null;
  return (view[at] & IN_BATTLE) !== 0;
}

const word = (view, at) =>
  at >= 0 && at + 4 <= view.length
    ? (view[at] | (view[at + 1] << 8) | (view[at + 2] << 16) | (view[at + 3] << 24)) >>> 0
    : 0;

/**
 * Which screen is up, or null for one this has no name for.
 *
 * `gMain.callback2` is the function that draws the current screen, so it is
 * the screen. Null is a real answer: it covers every fade and every menu not
 * listed, and the rule it supports is that nothing presses A on a null.
 */
export function screenOf(iwram, code) {
  const map = KNOWN[code];
  if (!map || !iwram) return null;
  const fn = word(iwram, map.main + 4 - IWRAM_BASE);
  for (const [name, at] of Object.entries(map.screens)) if (at.includes(fn)) return name;
  return null;
}

/** States of the evolution scene's task, from evolution_scene.c. */
const EVO = { REPLACE_MOVE: 22, YES_NO: 4, PICKING: 6, ASK_CANCEL: 10 };

/**
 * The "delete a move to make room?" conversation, or null when it is not up.
 *
 * It has to be recognised rather than pressed through. The cursor starts on
 * YES and the picker behind it starts on the first move, so the A presses
 * that advance every other line of battle text delete a Pokémon's first move
 * here. A CLEFAIRY reaching 17 lost POUND to FOLLOW ME that way.
 *
 * `prompt` is what the game is waiting on: "forget" (delete a move?), "stop"
 * (give up on learning it?), "pick" (which one?), or "wait" while text or a
 * fade is running and no press means anything. Evolving asks the same
 * questions through entirely separate code, hence two halves.
 */
export function learnMoveOf(iwram, ewram, code) {
  const map = KNOWN[code];
  if (!map || !iwram || !ewram) return null;
  const e = (address) => address - EWRAM_BASE;
  const screen = screenOf(iwram, code);
  const move = ewram[e(map.moveToLearn)] | (ewram[e(map.moveToLearn) + 1] << 8);
  const cursor = ewram[e(map.forgetCursor)];

  const script = word(ewram, e(map.script));
  const base = map.askToLearn.find((at) => script >= at && script <= at + 0x20);
  if (base !== undefined) {
    const struct = e(word(ewram, e(map.battleStruct)));
    const slot = struct > 0 && struct + 0x10 < ewram.length ? ewram[struct + 0x10] : 0;
    const listening = ewram[e(map.scripting) + 0x1f] === 1 && screen === "battle";
    const at = script - base;
    const prompt =
      at === 0x11 && screen === "summary" ? "pick"
      : at === 0x11 && listening ? "forget"
      : at === 0x20 && listening ? "stop"
      // Text before a question still wants A. Only the questions, and the
      // fade into the picker, are places a press can go wrong.
      : at === 0x11 ? "wait"
      : null;
    return prompt ? { prompt, move, slot, cursor } : null;
  }

  const tasks = map.tasks - IWRAM_BASE;
  for (let i = 0; i < 16; i++) {
    const at = tasks + i * 40;
    if (!iwram[at + 4] || !map.evolutionTask.includes(word(iwram, at))) continue;
    const data = (n) => iwram[at + 8 + n * 2] | (iwram[at + 9 + n * 2] << 8);
    if (data(0) !== EVO.REPLACE_MOVE) return null;
    const step = data(6);
    const prompt =
      step === EVO.PICKING && screen === "summary" ? "pick"
      : step === EVO.YES_NO && screen === "evolution"
        ? data(8) === EVO.ASK_CANCEL ? "forget" : "stop"
      // The fade into the picker and back. Everything else in here is text,
      // which is waiting for the same A as any other text.
      : step === EVO.PICKING || step === EVO.PICKING - 1 ? "wait"
      : null;
    return prompt ? { prompt, move, slot: data(10), cursor } : null;
  }

  // The third copy, for a move learned from the bag: a RARE CANDY's level.
  const waiting = waitingOf(iwram, code).for;
  if (waiting === "forgetMove" || waiting === "stopLearning") {
    const menu = e(map.partyMenu);
    return {
      prompt: waiting === "forgetMove" ? "forget" : "stop",
      move: half(ewram, menu + 0x0e), slot: ewram[menu + 9], cursor,
    };
  }
  // And its picker, which is the summary screen and nothing else says so. It
  // counts only while the party menu is holding a move for somebody who has
  // four and not that one.
  if (screen === "summary") {
    const menu = e(map.partyMenu);
    const wanted = half(ewram, menu + 0x0e);
    const slot = ewram[menu + 9];
    const party = partyOf(ewram, code);
    const mon = party && party[slot];
    const moves = mon && mon.record ? mon.record.moves.map((m) => m.id) : null;
    if (wanted > 0 && wanted < 355 && moves && moves.filter(Boolean).length === 4 && !moves.includes(wanted)) {
      return { prompt: "pick", move: wanted, slot, cursor };
    }
  }
  return null;
}

/** The wild Pokémon in front of the player, whole -- nature and IVs included.
 *  Only means anything during a wild battle; it is left over otherwise. */
export function foeOf(ewram, code) {
  const map = KNOWN[code];
  if (!map || !ewram) return null;
  const at = map.enemyParty - EWRAM_BASE;
  const record = decode(ewram, at);
  const level = ewram[at + OFF.level];
  if (!record || !(level >= 1 && level <= 100)) return null;
  return { slot: 0, name: decodeName(ewram.subarray(at + OFF.nickname, at + OFF.nickname + 10)), level, record };
}

const half = (view, at) => view[at] | (view[at + 1] << 8);

/** One side of a battle, live. The party record says what a Pokémon is; this
 *  says what it is doing. Null outside a battle, where it is left over. */
function battlerOf(ewram, map, which) {
  const at = map.battleMons - EWRAM_BASE + which * 0x58;
  const species = half(ewram, at);
  const maxHp = half(ewram, at + 0x2c);
  if (!species || species > 411 || !maxHp) return null;
  return {
    species, maxHp,
    attack: half(ewram, at + 2), defense: half(ewram, at + 4),
    spAttack: half(ewram, at + 8), spDefense: half(ewram, at + 10),
    types: [ewram[at + 0x21], ewram[at + 0x22]],
    speed: half(ewram, at + 6),
    moves: [0, 1, 2, 3].map((i) => half(ewram, at + 0x0c + i * 2)),
    ability: ewram[at + 0x20],
    /** Raised and lowered stats, 6 being neither: HP, Attack, Defense, Speed,
     *  Special Attack, Special Defense. */
    stages: Array.from(ewram.subarray(at + 0x18, at + 0x1e)),
    hp: half(ewram, at + 0x28), level: ewram[at + 0x2a],
    status: word(ewram, at + 0x4c),
  };
}

/** `B_OUTCOME_CAUGHT`. */
const CAUGHT = 7;

/** The fight itself: both sides, and whether the foe has just been caught. */
export function fightOf(ewram, code) {
  const map = KNOWN[code];
  if (!map || !ewram) return null;
  const double = (word(ewram, map.battleType - EWRAM_BASE) & BATTLE_TYPE_DOUBLE) !== 0;
  const foe = battlerOf(ewram, map, 1);
  // Of two in front, whichever is still standing.
  const other = double ? battlerOf(ewram, map, 3) : null;
  return {
    me: battlerOf(ewram, map, 0),
    /** The second of ours, two against two. */
    beside: double ? battlerOf(ewram, map, 2) : null,
    foe: other && other.hp > 0 && !(foe && foe.hp > 0) ? other : foe,
    caught: (ewram[map.outcome - EWRAM_BASE] & 0x7f) === CAUGHT,
  };
}

/**
 * What a menu outside battle is waiting for, by the task that is waiting.
 *
 * Several of these can be on one screen in turn -- a shop is a menu, then a
 * list, then a number, then a question -- and the screen's name does not
 * change between them. The task does. `count` is the number being chosen.
 */
export function waitingOf(iwram, code) {
  const map = KNOWN[code];
  if (!map || !iwram) return { for: null, count: 0 };
  const tasks = map.tasks - IWRAM_BASE;
  for (let i = 0; i < 16; i++) {
    const at = tasks + i * 40;
    if (!iwram[at + 4]) continue;
    const fn = word(iwram, at);
    for (const [name, where] of Object.entries(map.waiting)) {
      if (where.includes(fn)) return { for: name, count: half(iwram, at + 8 + 2) };
    }
  }
  return { for: null, count: 0 };
}

/** Map coordinates are kept with a seven-tile border on. */
const BORDER = 7;

/**
 * Everybody and everything on screen: where each is, where the map first put
 * it, and which way it faces (0 to 3, as DOWN UP LEFT RIGHT). A trainer who
 * has walked up to you is not where the map says, and an item ball that has
 * been taken is not here at all.
 */
const BOULDER = 97;
export function objectsOf(ewram, code) {
  const map = KNOWN[code];
  if (!map || !ewram) return [];
  const out = [];
  const signed = (at) => (half(ewram, at) << 16) >> 16;
  for (let i = 0; i < 16; i++) {
    const at = map.objects - EWRAM_BASE + i * 0x24;
    if (!(ewram[at] & 1)) continue;
    out.push({
      x: signed(at + 0x10) - BORDER, y: signed(at + 0x12) - BORDER,
      homeX: signed(at + 0x0c) - BORDER, homeY: signed(at + 0x0e) - BORDER,
      facing: (ewram[at + 0x18] & 15) - 1,
      mapGroup: ewram[at + 0x0a], mapNum: ewram[at + 9],
      player: (ewram[at + 2] & 1) === 1,
      boulder: ewram[at + 5] === BOULDER,
    });
  }
  return out;
}

/** The START menu's entries in order, by the game's own numbering. */
export const START = { POKEDEX: 0, POKEMON: 1, BAG: 2 };

/** Where each pocket sits in SaveBlock1, and how many slots it has. */
const POCKETS = { items: [0x310, 42], key: [0x3b8, 30], balls: [0x430, 13], machines: [0x464, 58] };
const MONEY = 0x290;
const KEY = 0xf20;

/** The bag: what is in it, and where its screen's cursor is when it is open. */
export function bagOf(iwram, ewram, code) {
  const map = KNOWN[code];
  if (!map || !iwram || !ewram) return null;
  const one = word(iwram, map.saveBlock - IWRAM_BASE) - EWRAM_BASE;
  const two = word(iwram, map.saveBlock2 - IWRAM_BASE) - EWRAM_BASE;
  if (!(one > 0 && two > 0 && one + 0xf00 < ewram.length && two + 0xf24 < ewram.length)) return null;
  const key = word(ewram, two + KEY);
  const pocket = ([at, size]) => {
    const out = [];
    for (let i = 0; i < size; i++) {
      const id = half(ewram, one + at + i * 4);
      // Not the end. The last of something leaves a gap where it was until
      // the bag is next opened, which closes them up, so a row counted past
      // the gaps is the row it will be on. Stopping here lost eighteen FULL
      // RESTOREs the moment the last REVIVE was used.
      if (!id) continue;
      out.push({ id, count: half(ewram, one + at + i * 4 + 2) ^ (key & 0xffff) });
    }
    return out;
  };
  const menu = map.bagMenu - EWRAM_BASE;
  const open = half(ewram, menu + 6);
  return {
    balls: pocket(POCKETS.balls),
    items: pocket(POCKETS.items),
    keys: pocket(POCKETS.key),
    machines: pocket(POCKETS.machines),
    money: (word(ewram, one + MONEY) ^ key) >>> 0,
    /** 0 items, 1 key items, 2 balls. */
    pocket: open,
    row: open < 3 ? half(ewram, menu + 8 + open * 2) + half(ewram, menu + 14 + open * 2) : 0,
  };
}

/** The eight badges, one flag each from here. */
const FLAG_BADGES = 0x820;

function startMenuOf(ewram, code) {
  const map = KNOWN[code];
  if (!map || !ewram) return [];
  const at = map.startOrder - EWRAM_BASE;
  return [...ewram.subarray(at, at + Math.min(9, ewram[map.startCount - EWRAM_BASE]))];
}

const BOXES = 14;
const PER_BOX = 30;
const RECORD = 80;
/** Records already decoded, by the parts that change when they do. There can
 *  be four hundred of them, and they are looked at every frame. */
const known = new Map();

/**
 * The PC: who is in it, which box is open, and where its cursor is.
 *
 * The boxes are in memory whether or not the PC is, so "is there anybody who
 * could learn SURF" does not need a trip to ask.
 */
export function storageOf(iwram, ewram, code) {
  const map = KNOWN[code];
  if (!map || !iwram || !ewram) return null;
  const at = word(iwram, map.boxes - IWRAM_BASE) - EWRAM_BASE;
  if (!(at > 0 && at + 4 + BOXES * PER_BOX * RECORD <= ewram.length)) return null;
  const mons = [];
  for (let i = 0; i < BOXES * PER_BOX; i++) {
    const from = at + 4 + i * RECORD;
    if (!(ewram[from + HAS_SPECIES] & 2)) continue;
    const key = `${word(ewram, from)}/${half(ewram, from + 0x1c)}/${word(ewram, from + 0x20)}`;
    if (!known.has(key)) {
      const record = decode(ewram, from);
      if (!record) continue;
      if (known.size > 2000) known.clear();
      known.set(key, { species: record.species, name: decodeName(ewram.subarray(from + OFF.nickname, from + OFF.nickname + 10)) });
    }
    mons.push({ box: (i / PER_BOX) | 0, slot: i % PER_BOX, ...known.get(key) });
  }
  return { mons, box: ewram[at], area: ewram[map.boxArea - EWRAM_BASE], position: ewram[map.boxPosition - EWRAM_BASE] };
}

/** Which row of the TM CASE is under the cursor, scrolling included. */
function machineRowOf(ewram, code) {
  const map = KNOWN[code];
  if (!map || !ewram) return 0;
  const at = map.machines - EWRAM_BASE;
  return half(ewram, at + 8) + half(ewram, at + 10);
}

/** Which row of the shop's list is under the cursor, scrolling included. */
function shopRowOf(ewram, code) {
  const map = KNOWN[code];
  if (!map || !ewram) return 0;
  const at = map.shop - EWRAM_BASE;
  return half(ewram, at + 0xc) + half(ewram, at + 0xe);
}

/** Whether the Saffron guards have been given their tea. */
const FLAG_GOT_TEA = 0x2a6;
/** Set once the S.S. Anne has left Vermilion, which it does for good. */
const FLAG_SHIP_GONE = 0x087;
const FLAGS = 0xee0;
const FLAG_BYTES = 0x120;
const VARS = 0x1000;
const VAR_BYTES = 0x200;
const FIRST_VAR = 0x4000;

/** Every story flag, copied out, or null when the save is not readable. */
function flagsOf(iwram, ewram, code) {
  const map = KNOWN[code];
  if (!map || !iwram || !ewram) return null;
  const at = word(iwram, map.saveBlock - IWRAM_BASE) - EWRAM_BASE;
  return at > 0 && at + FLAGS + FLAG_BYTES < ewram.length ? ewram.slice(at + FLAGS, at + FLAGS + FLAG_BYTES) : null;
}

/** Every story variable, copied out: a number each, where a flag is a bit. */
function varsOf(iwram, ewram, code) {
  const map = KNOWN[code];
  if (!map || !iwram || !ewram) return null;
  const at = word(iwram, map.saveBlock - IWRAM_BASE) - EWRAM_BASE;
  return at > 0 && at + VARS + VAR_BYTES < ewram.length ? ewram.slice(at + VARS, at + VARS + VAR_BYTES) : null;
}

/** One of the game's story flags, or null when the save is not readable. */
export function flagOf(iwram, ewram, code, flag) {
  const map = KNOWN[code];
  if (!map || !iwram || !ewram) return null;
  const at = word(iwram, map.saveBlock - IWRAM_BASE) - EWRAM_BASE + FLAGS + (flag >> 3);
  return at > 0 && at < ewram.length ? ((ewram[at] >> (flag & 7)) & 1) === 1 : null;
}

/** What each machine read last: where its save was, and what came of it. */
const lastRead = new WeakMap();
/** Longer than the copy takes, and too short to matter if this is wrong. */
const MOVING = 3;
const VBLANK_CALLBACK = 0xc;

/**
 * Everything a policy is given, read in one place.
 *
 * The app, the headless harness and the checks each used to assemble this by
 * hand, so a new read had to be added three times and the one that was missed
 * behaved like the bug had never been fixed.
 *
 * Going into a battle or through a door, the game picks its save up and puts
 * it down a few bytes along, with the screen's interrupt off while it does.
 * A frame taken between moving the pointer and moving the save has a million
 * in the bank and flags set for things that never happened, and "is it done
 * yet?" is asked every frame: one start in two at the Champion's door was told
 * he was beaten before he had spoken. That frame is the one before it again.
 */
export function readState(core, code) {
  const map = KNOWN[code];
  const i = iwram(core);
  const at = map && map.saveBlock && map.main && i ? word(i, map.saveBlock - IWRAM_BASE) : 0;
  const last = lastRead.get(core);
  if (last && at && at !== last.at && last.held < MOVING && word(i, map.main - IWRAM_BASE + VBLANK_CALLBACK) === 0) {
    last.held += 1;
    return last.state;
  }
  const state = readNow(core, code);
  lastRead.set(core, { at, held: 0, state });
  return state;
}

function readNow(core, code) {
  const e = ewram(core);
  const i = iwram(core);
  // Copied, not looked up later. A view over the machine goes dead when its
  // memory grows, which taking a save state can make it do, and a dead view
  // answers "not set" to everything.
  const flags = flagsOf(i, e, code);
  const flag = (id) => !!flags && ((flags[id >> 3] >> (id & 7)) & 1) === 1;
  const vars = varsOf(i, e, code);
  const bag = bagOf(i, e, code);
  let badges = 0;
  for (let b = 0; b < 8; b++) if (flag(FLAG_BADGES + b)) badges |= 1 << b;
  return {
    party: partyOf(e, code),
    inBattle: inBattleOf(i, code) === true,
    battle: battleMenuOf(i, e, code),
    position: positionOf(i, e, code),
    fieldLocked: fieldLockedOf(i, code),
    menu: partyMenuOf(e, code),
    screen: screenOf(i, code),
    learn: learnMoveOf(i, e, code),
    tea: flag(FLAG_GOT_TEA),
    sailed: flag(FLAG_SHIP_GONE),
    /** A bit a badge, Boulder first. */
    badges,
    /** Any story flag, as it stood when this was read. */
    flag,
    /** Any story variable, by its number from 0x4000. */
    var: (id) => (vars && id >= FIRST_VAR && id < FIRST_VAR + VAR_BYTES / 2 ? half(vars, (id - FIRST_VAR) * 2) : 0),
    fight: fightOf(e, code),
    bag,
    /** Whether something is in the bag, in any pocket that can be read. */
    has: (id) => !!bag && [...bag.items, ...bag.balls, ...bag.keys, ...bag.machines].some((t) => t.id === id),
    waiting: waitingOf(i, code),
    objects: objectsOf(e, code),
    startMenu: startMenuOf(e, code),
    shopRow: shopRowOf(e, code),
    storage: storageOf(i, e, code),
    machineRow: machineRowOf(e, code),
    code,
  };
}

/** A view over the running machine's work RAM. */
export function ewram(core) {
  const ptr = core.gba_ewram();
  if (!ptr) return null;
  return new Uint8Array(core.memory.buffer, ptr, core.gba_ewram_len());
}

/** A view over the machine's fast internal RAM, where gMain lives. Both of
 *  these are rebuilt on every read on purpose: WebAssembly memory moves when
 *  it grows, and a view held across that reads whatever is there now. */
export function iwram(core) {
  const ptr = core.gba_iwram();
  if (!ptr) return null;
  return new Uint8Array(core.memory.buffer, ptr, core.gba_iwram_len());
}
