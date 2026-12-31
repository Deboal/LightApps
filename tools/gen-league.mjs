// gen-league.mjs — who is waiting at the Pokémon League, and what they know.
//
//   node tools/gen-league.mjs [path-to-pokefirered]
//
// The atlas has everybody's team by species and level, which is enough to
// choose who leads. These five are what a whole party is got ready for, so
// their moves are wanted too. The last depends on what the player's first
// Pokémon was, which the save remembers.

import { readFileSync, writeFileSync } from "node:fs";

const PRET = process.argv[2] || process.env.PRET || "/home/user/pret/pokefirered";
const read = (p) => readFileSync(`${PRET}/${p}`, "utf8");
const defines = (file, prefix) => Object.fromEntries([...read(file).matchAll(new RegExp(`#define ${prefix}(\\w+)\\s+(\\d+)\\b`, "g"))].map(([, n, v]) => [n, Number(v)]));
const species = defines("include/constants/species.h", "SPECIES_");
const moves = defines("include/constants/moves.h", "MOVE_");
const trainers = read("src/data/trainers.h");
const parties = read("src/data/trainer_parties.h");

function team(name) {
  const entry = trainers.match(new RegExp(`\\[TRAINER_${name}\\] = \\{([\\s\\S]*?)\\n    \\},`));
  const party = entry && entry[1].match(/sParty_\w+/);
  const list = party && parties.match(new RegExp(`${party[0]}\\[\\] = \\{([\\s\\S]*?)\\n\\};`));
  if (!list) throw new Error(`no team for ${name}`);
  const out = [...list[1].matchAll(/\.lvl = (\d+),\s*\.species = SPECIES_(\w+),([\s\S]*?)\n    \}/g)]
    .map(([, level, who, rest]) => [species[who], Number(level), [...rest.matchAll(/MOVE_(\w+)/g)].map(([, m]) => moves[m]).filter(Boolean)]);
  if (out.length < 5 || out.some((m) => !m[0] || !m[2].length)) throw new Error(`${name} did not parse`);
  return out;
}

const four = ["LORELEI", "BRUNO", "AGATHA", "LANCE"].map((n) => team(`ELITE_FOUR_${n}`));
// By what the save calls the player's first: 0 BULBASAUR, 1 SQUIRTLE, 2 CHARMANDER.
const last = ["CHARMANDER", "BULBASAUR", "SQUIRTLE"].map((n) => team(`CHAMPION_FIRST_${n}`));
writeFileSync(new URL("../apps/gba/src/league.js", import.meta.url), `// league.js -- generated from pokefirered by tools/gen-league.mjs. Do not hand-edit.

/** Lorelei, Bruno, Agatha and Lance: rows of [species, level, moves]. */
export const FOUR = ${JSON.stringify(four)};

/** The Champion, by what the player's first Pokémon was (the save's 0x4031). */
export const CHAMPIONS = ${JSON.stringify(last)};
`);
console.log("written");
