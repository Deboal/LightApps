// gen-wild.mjs — which wild Pokémon live in which grass, and what they are
// called, from a pokefirered checkout.
//
//   node tools/gen-wild.mjs [path-to-pokefirered]
//
// Two uses. "Catch a Pikachu" needs somewhere to go, and choosing where to
// train is a guess without the levels. Both are facts the cartridge already
// has, so neither is left to a model's memory of the games. The versions
// differ, so each cartridge gets its own table.

import { readFileSync, writeFileSync } from "node:fs";

const PRET = process.argv[2] || process.env.PRET || "/home/user/pret/pokefirered";
const read = (p) => readFileSync(`${PRET}/${p}`, "utf8");

const ids = {};
for (const [, name, n] of read("include/constants/species.h").matchAll(/#define SPECIES_(\w+)\s+(\d+)\b/g)) {
  if (Number(n) < 412) ids[name] = Number(n);
}
const names = [];
for (const [, name, shown] of read("src/data/text/species_names.h").matchAll(/\[SPECIES_(\w+)\]\s*=\s*_\("([^"]*)"\)/g)) {
  if (name in ids) names[ids[name]] = shown.replace("♀", " F").replace("♂", " M");
}
const rates = {};
for (const [, name, body] of read("src/data/pokemon/species_info.h").matchAll(/\[SPECIES_(\w+)\]\s*=\s*\{([\s\S]*?)\n\s{4}\}/g)) {
  const m = body.match(/\.catchRate\s*=\s*(\d+)/);
  if (m && name in ids) rates[ids[name]] = Number(m[1]);
}

const index = {};
const groups = JSON.parse(read("data/maps/map_groups.json"));
for (const [g, group] of groups.group_order.entries()) {
  for (const [n, map] of groups[group].entries()) {
    try { index[JSON.parse(read(`data/maps/${map}/map.json`)).id] = [g, n]; } catch { /* not a map */ }
  }
}

// Which types do what to which, from the battle engine's own table, and what
// types each species is: enough to not send an electric mouse to fight moles.
const typeIds = {};
for (const [, name, n] of read("include/constants/pokemon.h").matchAll(/#define TYPE_(\w+)\s+(\d+)/g)) typeIds[name] = Number(n);
const chartText = read("src/battle_main.c").match(/gTypeEffectiveness\[[^\]]*\]\s*=\s*\{([\s\S]*?)\};/)[1];
const MUL = { NO_EFFECT: 0, NOT_EFFECTIVE: 0.5, NORMAL: 1, SUPER_EFFECTIVE: 2 };
const chart = {};
for (const [, from, to, mul] of chartText.matchAll(/TYPE_(\w+),\s*TYPE_(\w+),\s*TYPE_MUL_(\w+)/g)) {
  if (from in typeIds && to in typeIds && from !== "FORESIGHT") chart[`${typeIds[from]}/${typeIds[to]}`] ??= MUL[mul];
}
const types = {};
for (const [, name, body] of read("src/data/pokemon/species_info.h").matchAll(/\[SPECIES_(\w+)\]\s*=\s*\{([\s\S]*?)\n\s{4}\}/g)) {
  const m = body.match(/\.types\s*=\s*\{\s*TYPE_(\w+),\s*TYPE_(\w+)/);
  if (m && name in ids) types[ids[name]] = [typeIds[m[1]], typeIds[m[2]]];
}
if (Object.keys(chart).length < 100) throw new Error("the type chart did not parse");

const table = JSON.parse(read("src/data/wild_encounters.json")).wild_encounter_groups[0];
const odds = table.fields.find((f) => f.type === "land_mons").encounter_rates;
const wild = { BPRE: {}, BPRG: {} };
for (const e of table.encounters) {
  if (!e.land_mons || !index[e.map]) continue;
  const code = /LeafGreen$/.test(e.base_label) ? "BPRG" : "BPRE";
  const seen = new Map();
  e.land_mons.mons.forEach((m, i) => {
    const id = ids[m.species.replace("SPECIES_", "")];
    const was = seen.get(id) || [id, m.min_level, m.max_level, 0];
    seen.set(id, [id, Math.min(was[1], m.min_level), Math.max(was[2], m.max_level), was[3] + odds[i]]);
  });
  // The first table for a map is the one in force; later ones are variants.
  wild[code][index[e.map].join("/")] ??= [...seen.values()].sort((a, b) => b[3] - a[3]);
}

// What beating one is worth, and what it was born with. Six digits and six
// numbers, in the order the game keeps them: HP, Attack, Defense, Speed,
// Special Attack, Special Defense.
const STATS = ["HP", "Attack", "Defense", "Speed", "SpAttack", "SpDefense"];
const yields = {};
const bases = {};
const worth = {};
for (const [, name, body] of read("src/data/pokemon/species_info.h").matchAll(/\[SPECIES_(\w+)\]\s*=\s*\{([\s\S]*?)\n\s{4}\}/g)) {
  if (!(name in ids) || !/evYield_HP/.test(body)) continue;
  const n = (field) => Number(body.match(new RegExp(`\\.${field}\\s*=\\s*(\\d+)`))[1]);
  yields[ids[name]] = STATS.map((s) => n(`evYield_${s}`)).join("");
  bases[ids[name]] = STATS.map((s) => n(`base${s}`));
  worth[ids[name]] = n("expYield");
}

// Which machines each species can use: a bit a machine, TM01 the lowest and
// HM08 the highest, in hexadecimal because it does not fit in a number.
const machines = {};
for (const [, name, body] of read("src/data/pokemon/tmhm_learnsets.h").matchAll(/\[SPECIES_(\w+)\]\s*=\s*TMHM_LEARNSET\(([\s\S]*?)\),/g)) {
  if (!(name in ids)) continue;
  let bits = 0n;
  for (const [, kind, n] of body.matchAll(/TMHM\((TM|HM)(\d\d)_/g)) bits |= 1n << BigInt(Number(n) - 1 + (kind === "HM" ? 50 : 0));
  machines[ids[name]] = bits.toString(16);
}
if (Object.values(machines).filter((m) => (BigInt(`0x${m}`) >> 52n) & 1n).length < 50) throw new Error("the learnsets did not parse");
const teaches = {};
{
  const moves = {};
  for (const [, name, n] of read("include/constants/moves.h").matchAll(/#define MOVE_(\w+)\s+(\d+)\b/g)) moves[name] = Number(n);
  const items = {};
  for (const [, name, n] of read("include/constants/items.h").matchAll(/#define ITEM_((?:TM|HM)\d\d)\s+(\d+)\b/g)) items[name] = Number(n);
  const order = read("src/data/party_menu.h").match(/sTMHMMoves\[\][^{]*\{([\s\S]*?)\};/)[1];
  [...order.matchAll(/MOVE_(\w+)/g)].forEach(([, move], i) => {
    const item = items[i < 50 ? `TM${String(i + 1).padStart(2, "0")}` : `HM${String(i - 49).padStart(2, "0")}`];
    teaches[item] = moves[move];
  });
}
if (Object.keys(teaches).length !== 58) throw new Error("the machines did not parse");

const out = `// wild.js -- generated from pokefirered by tools/gen-wild.mjs. Do not hand-edit.

/** Species names by the game's own id, which is not the Pokédex number. */
export const SPECIES = ${JSON.stringify([...names].map((n) => n || ""))};

/** How catchable each is, 3 to 255. */
export const CATCH_RATE = ${JSON.stringify([...names].map((_, i) => rates[i] || 0))};

/** Wild Pokémon in the grass (or the cave floor), by cartridge and then by
 *  "group/num": rows of [species, lowest level, highest level, percent]. */
export const WILD = ${JSON.stringify(wild)};

/** The two types of each species, by id. */
export const TYPES = ${JSON.stringify([...names].map((_, i) => types[i] || 0))};

/** Effort values for beating one, a digit a stat: HP, Attack, Defense, Speed,
 *  Special Attack, Special Defense. The order is the game's. */
export const EV_YIELD = ${JSON.stringify([...names].map((_, i) => yields[i] || 0))};

/** Experience for beating one, before its level is counted. */
export const EXP_YIELD = ${JSON.stringify([...names].map((_, i) => worth[i] || 0))};

/** Base stats in the same order. */
export const BASE = ${JSON.stringify([...names].map((_, i) => bases[i] || 0))};

/** Which machines each species can use: a bit a machine, TM01 the lowest. */
const MACHINES = ${JSON.stringify([...names].map((_, i) => machines[i] || 0))};

/** The move each machine teaches, by item id. */
export const TEACHES = ${JSON.stringify(teaches)};
const TM01 = 289;

/** Whether a species can be taught what an item teaches. */
export const canLearn = (species, item) => {
  const bits = MACHINES[species];
  if (!TEACHES[item] || !bits) return false;
  const at = item - TM01;
  // A digit is four of them, counting from the right.
  return ((parseInt(bits[bits.length - 1 - (at >> 2)] || "0", 16) >> (at & 3)) & 1) === 1;
};

/** Type matchups that are not ordinary, as "attacking/defending". */
const CHART = ${JSON.stringify(chart)};

/** How well a type of move does against something of these types, 0 to 4. */
export const against = (type, defending) => {
  const each = (t) => CHART[\`\${type}/\${t}\`] ?? 1;
  const [a, b] = defending || [];
  return a === undefined ? 1 : a === b ? each(a) : each(a) * each(b);
};

const plain = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** A species id from however somebody wrote its name, or 0. */
export const speciesOf = (name) => (plain(name) ? Math.max(0, SPECIES.findIndex((n) => n && plain(n) === plain(name))) : 0);

/** What lives on a map, or an empty list. */
export const wildOn = (code, mapGroup, mapNum) => ((WILD[code] || {})[\`\${mapGroup}/\${mapNum}\`] || []);
`;
writeFileSync(new URL("../apps/gba/src/wild.js", import.meta.url), out);
console.log(`${Object.keys(wild.BPRE).length} maps, ${(out.length / 1024).toFixed(1)} KB`);
