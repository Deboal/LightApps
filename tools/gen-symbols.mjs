// gen-symbols.mjs — take the addresses from the decompilation instead of
// guessing them.
//
// Every address this app reads was originally found by searching a running
// machine's RAM for the shape it must have. That works, and it produced four
// correct answers -- and one wrong one that read plausibly for weeks:
// `0x0203b0a8`, believed to be "which Pokémon is out in battle", is actually
// `gPartyMenu + 8`, the party menu's type field. It returns zero in an
// ordinary battle, which is the right answer for the wrong reason, so nothing
// ever failed loudly enough to notice.
//
// pret publishes a symbol file per ROM revision. The one for FireRed rev 1
// agrees exactly with every address we had found by hand, names the one we had
// wrong, and hands over several we had been inferring badly -- the party menu
// cursor, the status conditions, and a byte that says outright whether the
// game has taken control away from the player.
//
//   node tools/gen-symbols.mjs [path-to.sym]
//
// The output is committed. It is a few dozen numbers; the input is 2.4 MB and
// downloading it at build time would make Netlify depend on GitHub being up.

import { readFileSync, writeFileSync } from "node:fs";

// Both published builds. The RAM addresses are identical between them --
// checked, not assumed -- so only the three code addresses differ, by exactly
// twenty bytes. Shipping both and matching whichever the cartridge is running
// beats gating on a revision: the match is its own proof, and a build we do
// not know simply fails to match and falls back to the behaviour that existed
// before any of this.
const SOURCES = process.argv.length > 2
  ? process.argv.slice(2)
  : ["/tmp/claude-0/pokefirered_rev1.sym", "/tmp/claude-0/pokefirered.sym"];

/** What we read, and why. Anything not here is not worth carrying. */
const WANTED = {
  // The party, and how much of it there is.
  gPlayerParty: "the six hundred bytes the whole policy is judged from",
  gPlayerPartyCount: "how many of them are real",
  // Where the player is standing lives behind this pointer.
  gSaveBlock1Ptr: "SaveBlock1, which holds the position and the last heal",
  gMain: "per-frame bookkeeping; the in-battle flag lives in its flags",
  // Battle.
  gBattlerControllerFuncs:
    "a function pointer that *is* the battle's state: one address while the " +
    "action menu waits for input, another while the move list does",
  gBattlerPartyIndexes: "which party slot each battler is -- the one we had wrong",
  gActionSelectionCursor: "FIGHT / BAG / POKéMON / RUN, as a two-bit grid",
  gMoveSelectionCursor: "which of the four moves is under the cursor",
  gBattleTypeFlags: "a trainer battle cannot be fled; this says which it is",
  // The party menu, in battle and out of it.
  gPartyMenu: "slotId at +9 is the cursor, slotId2 at +10 is where a held Pokémon will go, action at +11",
  sPartyMenuInternal:
    "a pointer to the party menu's scratch struct. actions[] at +15 and " +
    "numActions at +23 are the submenu entries as ids -- which is how the " +
    "run can know SWITCH from ITEM instead of pressing A at both",
  sMenu:
    "the generic menu cursor: position at +2, last valid index at +4. Every " +
    "list menu in the field uses it, so nothing has to count its own presses",
  // The overworld's own answer to 'can the player act right now'.
  sLockFieldControls:
    "TRUE while the game holds the controls -- a script, a cutscene, or a " +
    "message box. Every freeze reported so far is this byte being set while " +
    "the walk pressed directions at it",
  // Battle menu states, read as the controller function that is executing.
  // Thumb, so the running value is the symbol with the low bit set.
  HandleInputChooseAction: "the action menu is up",
  HandleInputChooseMove: "the move list is up",
  HandleInputChooseTarget: "two against two, and which of them to hit is being asked",
  WaitForMonSelection: "the in-battle party menu is up",
  // Learning a fifth move. The game asks two yes/no questions with the cursor
  // on YES, and A on the first one deletes a move for good.
  gBattlescriptCurrInstr: "which battle script instruction is running",
  gBattleMons: "both sides' live stats in battle, 0x58 bytes each; the foe is the second",
  gEnemyParty: "the other side; the first of them is the wild Pokémon in front of you",
  gBattleResults: "how many turns have passed, at +0x13, which is how a move the game would not have is told from a turn spent paralysed",
  gBattleOutcome: "how the battle ended; 7 is caught",
  gBagMenuState: "which pocket is open and where its cursor is",
  gSaveBlock2Ptr: "SaveBlock2, whose encryptionKey hides item counts and money",
  gBattleScripting: "learnMoveState at +0x1f says whether the yes/no box is listening yet",
  gBattleStruct: "a pointer; expGetterMonId at +0x10 is the party slot being offered the move",
  gMoveToLearn: "the move being offered",
  gTasks: "sixteen forty-byte tasks; the evolution scene keeps its own copy of the question in one",
  sMoveSelectionCursorPos: "which move the 'forget which?' screen is pointing at",
  BattleScript_AskToLearnMove: "the script that asks. The questions sit at +0x11 and +0x20",
  Task_EvolutionScene: "the evolution scene's task",
  // People and things as they stand now, rather than where the map put them.
  gObjectEvents: "sixteen 0x24-byte records: where everything on screen is and which way it faces",
  // Menus outside battle.
  sStartMenuOrder: "which entry is where in the START menu, so BAG is found by name and SAVE is never counted past",
  sNumStartMenuItems: "how many of those there are",
  sShopData: "the shop list: row at +0xc and scroll at +0xe",
  Task_ShopMenu: "BUY / SELL / SEE YA",
  Task_BuyMenu: "the shop's list is waiting for a choice",
  Task_BuyHowManyDialogueHandleInput: "how many?",
  Task_HandleChooseMonInput: "the party screen is waiting for a choice",
  Task_HandleReplaceMoveYesNoInput: "delete a move to make room? -- the third copy of that question, outside battle",
  Task_HandleStopLearningMoveYesNoInput: "stop trying to learn it?",
  gPokemonStoragePtr: "the PC's boxes: which is open, and then fourteen of thirty eighty-byte records",
  sCursorArea: "where the storage screen's cursor is: 0 a box, 1 the party, 2 the box's name, 3 the buttons",
  sCursorPosition: "and which one of those",
  sTMCaseStaticResources: "the TM CASE's list: row at +8 and scroll at +10",
  Task_PCMainMenu: "WITHDRAW / DEPOSIT / MOVE",
  Task_PokeStorageMain: "the storage screen is waiting",
  Task_OnSelectedMon: "somebody in the storage screen has been picked, and what to do with them is being asked",
  Task_DepositMenu: "which box to put them in",
  Task_HandleListInput: "the TM CASE is waiting for a choice",
  Task_ContextMenu_HandleInput: "USE / GIVE / EXIT, for the machine chosen",
  Task_YesNoMenu_HandleInput: "somebody in the field asked yes or no",
  Task_MultichoiceMenu_HandleInput: "somebody in the field offered a list, such as an elevator's floors",
  // Which screen is up, by the function drawing it.
  CB2_Overworld: "walking around",
  BattleMainCB2: "in a battle",
  CB2_EvolutionSceneUpdate: "evolving",
  CB2_RunPokemonSummaryScreen: "a summary, or the 'forget which move?' picker",
  CB2_UpdatePartyMenu: "the party screen",
  CB2_BagMenuRun: "the bag",
  CB2_BuyMenu: "the shop's list",
};

/** Symbols that are Thumb code rather than data: the pointer has bit 0 set. */
const CODE = new Set([
  "HandleInputChooseAction", "HandleInputChooseMove", "HandleInputChooseTarget", "WaitForMonSelection", "Task_EvolutionScene",
  "CB2_Overworld", "BattleMainCB2", "CB2_EvolutionSceneUpdate", "CB2_RunPokemonSummaryScreen",
  "CB2_UpdatePartyMenu", "CB2_BagMenuRun", "CB2_BuyMenu",
  "Task_ShopMenu", "Task_BuyMenu", "Task_BuyHowManyDialogueHandleInput", "Task_HandleChooseMonInput",
  "Task_HandleReplaceMoveYesNoInput", "Task_HandleStopLearningMoveYesNoInput",
  "Task_YesNoMenu_HandleInput", "Task_MultichoiceMenu_HandleInput",
  "Task_PCMainMenu", "Task_PokeStorageMain", "Task_OnSelectedMon", "Task_DepositMenu", "Task_HandleListInput", "Task_ContextMenu_HandleInput",
]);

/** ROM data rather than code: differs per build like code does, but nothing
 *  sets the low bit of a pointer to it. */
const ROM_DATA = new Set(["BattleScript_AskToLearnMove"]);
const PER_BUILD = (name) => CODE.has(name) || ROM_DATA.has(name);

/**
 * Names that appear more than once, and the size that picks the right one.
 *
 * "The first occurrence wins" is a fine rule for a battle controller, where
 * the player's is the one in the lowest bank. It is the wrong rule for a
 * `static` that several translation units happen to share a name for: there
 * are two `sMenu`s, four bytes apart in the listing and nothing alike, and
 * taking the first would have shipped a four-byte one where the menu cursor
 * was wanted. A size is the cheapest thing that tells them apart and it is
 * checked rather than assumed -- a build that changes it fails here instead
 * of reading somebody else's variable at run time.
 */
const SIZED = { sMenu: 0x0c };

const found = new Map(); // name -> Set of addresses across the builds
for (const source of SOURCES) {
  const seen = new Set();
  for (const line of readFileSync(source, "utf8").split("\n")) {
    // "02024284 g 00000258 gPlayerParty"
    const parts = line.trim().split(/\s+/);
    if (parts.length < 4) continue;
    const [address, , size, name] = parts;
    if (!(name in WANTED) || seen.has(name)) continue;
    if (name in SIZED && parseInt(size, 16) !== SIZED[name]) continue;
    // A name can appear more than once -- several battle controllers have a
    // function called HandleInputChooseAction. The player's is the first, in
    // the lowest bank, which is what the hand-found addresses agreed with.
    seen.add(name);
    if (!found.has(name)) found.set(name, new Set());
    found.get(name).add(parseInt(address, 16));
  }
  // Per source, not across all of them. One of pret's published files is a
  // 404 page saved to disk; a check against the accumulated map would let it
  // pass silently behind a good file read earlier in the list.
  const gaps = Object.keys(WANTED).filter((name) => !seen.has(name));
  if (gaps.length) {
    console.error(`missing from ${source}: ${gaps.join(", ")}`);
    process.exit(1);
  }
}

// A data address that moved between builds would break everything downstream
// silently, so it is an error rather than a note.
for (const [name, addresses] of found) {
  if (!PER_BUILD(name) && addresses.size > 1) {
    console.error(`${name} is at different addresses in different builds; this generator assumes it is not`);
    process.exit(1);
  }
}

const hex = (n) => `0x${n.toString(16).padStart(8, "0")}`;
const body = [...found]
  .map(([name, addresses]) => {
    const values = [...addresses].sort((a, b) => a - b);
    const doc = `  /** ${WANTED[name]} */`;
    if (!PER_BUILD(name)) return `${doc}\n  ${name}: ${hex(values[0])},`;
    // Thumb code has the low bit set in a running pointer; data does not. One
    // entry per build.
    return `${doc}\n  ${name}: [${values.map((v) => hex(CODE.has(name) ? v | 1 : v)).join(", ")}],`;
  })
  .join("\n");

const out = `// symbols.js — addresses, from the decompilation rather than from guessing.
//
// GENERATED by tools/gen-symbols.mjs from pret's published symbol files. Do not
// edit by hand; re-run the generator.
//
// An address that is merely plausible is worse than no address at all -- that
// is the whole reason this file exists rather than a list of constants found
// by searching RAM for the right shape. The one that was found that way and
// was wrong, \`0x0203b0a8\`, is nine bytes into \`gPartyMenu\`.

/** The cartridges these describe. Every RAM address below is identical across
 *  both published builds; only the code addresses differ, and those are given
 *  as a list so the running one can be recognised rather than assumed. */
export const FOR = ["BPRE", "BPRG"];

export const SYMBOLS = {
${body}
};

/** \`gPartyMenu.slotId\` — the party cursor, nine bytes into the struct. */
export const PARTY_MENU_SLOT = SYMBOLS.gPartyMenu + 9;
`;

writeFileSync(new URL("../apps/gba/src/symbols.js", import.meta.url), out);
console.log(`wrote ${found.size} symbols from ${SOURCES.length} build(s)`);
for (const [name, addresses] of found) {
  const values = [...addresses].sort((a, b) => a - b).map((v) => hex(CODE.has(name) ? v | 1 : v));
  console.log(`  ${name.padEnd(28)} ${values.join("  ")}`);
}
