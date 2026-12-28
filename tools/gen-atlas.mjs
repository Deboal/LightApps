// gen-atlas.mjs — who and what is in every room, from a pokefirered checkout.
//
//   node tools/gen-atlas.mjs [path-to-pokefirered]
//
// `gen-world.mjs` says where you can walk. This says what is there: every
// trainer and what they send out, every item on the ground or under it, every
// shop and what it sells, every person who hands something over. Each comes
// with the flag the game sets when it is finished with, so the same table read
// against a save says what is left.
//
// People are found by reading their scripts. A script is followed through its
// own gotos and calls and searched for the handful of commands that matter,
// which finds what somebody *can* do. It does not work out when they will.
//
// The output is committed, for the reasons gen-world.mjs gives.

import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";

const PRET = process.argv[2] || process.env.PRET || "/home/user/pret/pokefirered";
const read = (p) => readFileSync(`${PRET}/${p}`, "utf8");

// ---- constants, including the ones defined as sums of others ---------------

const raw = {};
for (const file of ["flags", "items", "species", "opponents", "vars", "moves"]) {
  for (const [, name, body] of read(`include/constants/${file}.h`).matchAll(/^#define[ \t]+(\w+)[ \t]+([^\n]+?)[ \t]*(?:\/\/.*)?$/gm)) raw[name] ??= body;
}
const known = {};
const value = (name, depth = 0) => {
  if (name in known) return known[name];
  if (/^(0x[0-9a-f]+|\d+)$/i.test(name)) return Number(name);
  if (!(name in raw) || depth > 12) return NaN;
  const sum = raw[name].replace(/\/\*.*?\*\//g, "").replace(/\b[A-Za-z_]\w*/g, (w) => value(w, depth + 1));
  const flat = sum.replace(/0x[0-9a-f]+/gi, (h) => Number(h));
  return (known[name] = /^[\d\s()+*-]+$/.test(flat) ? Number(Function(`return (${flat})`)()) : NaN);
};
const need = (name) => {
  const v = value(name);
  if (!Number.isFinite(v)) throw new Error(`${name} has no value`);
  return v;
};
const flagOf = (name) => (!name || name === "0" ? 0 : need(name));

// ---- trainers ----------------------------------------------------------------

const parties = {};
for (const [, name, body] of read("src/data/trainer_parties.h").matchAll(/struct \w+ (\w+)\[\]\s*=\s*\{([^;]*)\};/g)) {
  parties[name] = [...body.matchAll(/\.lvl\s*=\s*(\d+)[\s\S]*?\.species\s*=\s*(\w+)/g)].map(([, lvl, species]) => [need(species), Number(lvl)]);
}
const classes = {};
for (const [, name, shown] of read("src/data/text/trainer_class_names.h").matchAll(/\[(TRAINER_CLASS_\w+)\]\s*=\s*_\("([^"]*)"\)/g)) classes[name] = shown;
const TRAINER_FLAGS = need("TRAINER_FLAGS_START");
const trainers = {};
for (const [, id, body] of read("src/data/trainers.h").matchAll(/\[(TRAINER_\w+)\]\s*=\s*\{([\s\S]*?)\n\s{4}\}/g)) {
  const party = body.match(/\.party\s*=\s*\w+\((\w+)\)/);
  trainers[id] = {
    name: (body.match(/\.trainerName\s*=\s*_\("([^"]*)"\)/) || [])[1] || "",
    kind: classes[(body.match(/\.trainerClass\s*=\s*(\w+)/) || [])[1]] || "",
    double: /\.doubleBattle\s*=\s*TRUE/.test(body),
    party: party ? parties[party[1]] || [] : [],
  };
}

// ---- items -------------------------------------------------------------------

const itemNames = [];
for (const item of JSON.parse(read("src/data/items.json")).items) {
  const id = value(item.itemId);
  if (Number.isFinite(id)) itemNames[id] = [item.english, item.price || 0];
}
// The machines are a plain list in order, TM01 first and the HMs after TM50.
const TMS = {};
const tmBlock = read("src/data/party_menu.h").match(/sTMHMMoves\[\][^{]*\{([\s\S]*?)\};/);
if (!tmBlock) throw new Error("no list of TM moves");
[...tmBlock[1].matchAll(/MOVE_(\w+)/g)].forEach(([, move], i) => { TMS[need("ITEM_TM01") + i] = move.replace(/_/g, " "); });

// ---- scripts -----------------------------------------------------------------

const blocks = new Map();
const order = [];
const swallow = (text) => {
  let at = null;
  for (const line of text.split("\n")) {
    const label = line.match(/^(\w+)::?/);
    if (label) { at = label[1]; blocks.set(at, []); order.push(at); continue; }
    if (at && line.trim()) blocks.get(at).push(line.trim());
  }
};
for (const dir of readdirSync(`${PRET}/data/maps`)) {
  const p = `data/maps/${dir}/scripts.inc`;
  if (existsSync(`${PRET}/${p}`)) swallow(read(p));
}
for (const f of readdirSync(`${PRET}/data/scripts`)) if (f.endsWith(".inc")) swallow(read(`data/scripts/${f}`));
const nextOf = new Map(order.map((label, i) => [label, order[i + 1]]));

/** Every line a script can reach. It stops at shared system scripts, whose
 *  contents are the same for everybody and so say nothing about anybody. */
const follow = (start) => {
  const seen = new Set();
  const lines = [];
  const queue = [start];
  while (queue.length && seen.size < 60) {
    const label = queue.shift();
    if (seen.has(label) || !blocks.has(label)) continue;
    if (label !== start && /^(EventScript_|Std_|Common_|CableClub_)/.test(label)) continue;
    seen.add(label);
    const body = blocks.get(label);
    for (const line of body) {
      lines.push(line);
      const jump = line.match(/^(?:goto|call)(?:_if_\w+)?\s+(.*)$/);
      if (jump) queue.push(jump[1].split(",").pop().trim());
      const beaten = line.match(/^trainerbattle\w*\s+(.*)$/);
      if (beaten) for (const w of beaten[1].split(",")) if (/EventScript/.test(w)) queue.push(w.trim());
    }
    const last = body[body.length - 1] || "";
    if (!/^(end|return|goto\s)/.test(last) && nextOf.get(label)) queue.push(nextOf.get(label));
  }
  return lines;
};

const shelf = (label) =>
  (blocks.get(label) || []).map((l) => l.match(/^\.2byte (ITEM_\w+)/)).filter((m) => m && m[1] !== "ITEM_NONE").map((m) => need(m[1]));

// ---- the maps ------------------------------------------------------------------

const groups = JSON.parse(read("data/maps/map_groups.json"));
const maps = {};
const count = {};
const add = (list, kind, row) => { count[kind] = (count[kind] || 0) + 1; list.push([kind, ...row]); };
const OBSTACLE = /CUT_TREE|ROCK_SMASH_ROCK|PUSHABLE_BOULDER|SNORLAX/;

for (const [g, group] of groups.group_order.entries()) {
  for (const [n, name] of groups[group].entries()) {
    const path = `data/maps/${name}/map.json`;
    if (!existsSync(`${PRET}/${path}`)) continue;
    const map = JSON.parse(read(path));
    const things = [];
    for (const o of map.object_events || []) {
      if (o.type === "clone") continue;
      const flag = /^FLAG_TEMP/.test(o.flag || "") ? 0 : flagOf(o.flag);
      const lines = o.script && o.script !== "0" && o.script !== "0x0" ? follow(o.script) : [];
      const find = (re) => lines.map((l) => l.match(re)).filter(Boolean).map((m) => m[1]);

      const found = find(/^finditem\s+(ITEM_\w+)/)[0];
      if (found) { add(things, "item", [o.x, o.y, flag, need(found)]); continue; }

      const fights = [...new Set(find(/^trainerbattle\w*\s+(?:TRAINER_BATTLE_\w+,\s*)?(TRAINER_\w+)/))].filter((t) => trainers[t]);
      if (fights.length) {
        // The first is who they are; a rival has one per starter you chose.
        const t = trainers[fights[0]];
        add(things, "trainer", [o.x, o.y, flag, fights.map((f) => TRAINER_FLAGS + need(f)), t.kind, t.name, t.party, t.double ? 1 : 0]);
      }
      const sells = find(/^pokemart\s+(\w+)/).flatMap(shelf);
      if (sells.length) add(things, "shop", [o.x, o.y, flag, [...new Set(sells)]]);
      const gives = [...new Set(find(/^(?:giveitem|additem)\w*\s+(?:.*?\W)?(ITEM_\w+)/))].filter((i) => Number.isFinite(value(i)));
      if (gives.length) {
        const got = find(/^setflag\s+(FLAG_\w*GOT\w*|FLAG_\w*GAVE\w*|FLAG_\w*TM\w*)/)[0];
        add(things, "gift", [o.x, o.y, flag, gives.map(need), got ? need(got) : 0]);
      }
      const mons = find(/^(?:givemon|setwildbattle)\s+(SPECIES_\w+)/).filter((s) => Number.isFinite(value(s)));
      if (mons.length) add(things, "pokemon", [o.x, o.y, flag, [...new Set(mons)].map(need)]);
      if (!fights.length && !sells.length && !gives.length && !mons.length && !OBSTACLE.test(o.graphics_id)) add(things, "person", [o.x, o.y, flag]);
    }
    for (const b of map.bg_events || []) {
      if (b.type === "hidden_item") add(things, "hidden", [b.x, b.y, need(b.flag), need(b.item), b.quantity || 1, b.underfoot ? 1 : 0]);
    }
    if (things.length) maps[`${g}/${n}`] = things;
  }
}

// Where each outdoor map sits relative to the others, by walking the edges
// from Pallet Town, so the whole region can be drawn as one picture.
const byId = new Map();
for (const [g, group] of groups.group_order.entries()) for (const [n, name] of groups[group].entries()) {
  const path = `data/maps/${name}/map.json`;
  if (existsSync(`${PRET}/${path}`)) { const json = JSON.parse(read(path)); byId.set(json.id, { key: `${g}/${n}`, json }); }
}
const layouts = new Map(JSON.parse(read("data/layouts/layouts.json")).layouts.filter(Boolean).map((l) => [l.id, l]));
const placed = {};
const queue = [["MAP_PALLET_TOWN", 0, 0]];
while (queue.length) {
  const [id, x, y] = queue.shift();
  const m = byId.get(id);
  if (!m || placed[m.key]) continue;
  placed[m.key] = [x, y];
  const here = layouts.get(m.json.layout);
  for (const c of m.json.connections || []) {
    const to = byId.get(c.map);
    if (!to) continue;
    const there = layouts.get(to.json.layout);
    if (c.direction === "up") queue.push([c.map, x + c.offset, y - there.height]);
    if (c.direction === "down") queue.push([c.map, x + c.offset, y + here.height]);
    if (c.direction === "left") queue.push([c.map, x - there.width, y + c.offset]);
    if (c.direction === "right") queue.push([c.map, x + here.width, y + c.offset]);
  }
}

const out = {
  games: ["BPRE", "BPRG"],
  badges: need("FLAG_BADGE01_GET"),
  items: itemNames.map((i) => i || 0),
  tms: TMS,
  region: placed,
  maps,
};
const json = JSON.stringify(out);
writeFileSync(new URL("../apps/gba/assets/atlas.json", import.meta.url), json);
console.log(count, `${Object.keys(placed).length} maps in the region`);
console.log(`atlas.json ${(json.length / 1024).toFixed(1)} KB, ${(gzipSync(json).length / 1024).toFixed(1)} KB gzipped`);
