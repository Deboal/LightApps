// stage.mjs — set up a moment instead of grinding to it.
//
// The prompts that did damage are hours apart in play: a fifth move, an
// evolution, a faint. A check that has to earn its way to one is a check that
// gets run once, so this edits a *scratch* machine's party into the frame just
// before. Nothing here writes a save file, and the app never imports it.

import { ORDER } from "../../../apps/gba/src/mon.js";
import { SYMBOLS } from "../../../apps/gba/src/symbols.js";

const PARTY = SYMBOLS.gPlayerParty - 0x02000000;

/** Experience at level `n`, for the two growth curves the checks use. */
export const EXP = {
  fast: (n) => Math.floor((4 * n ** 3) / 5),
  mediumSlow: (n) => Math.floor((6 * n ** 3) / 5) - 15 * n ** 2 + 100 * n - 140,
};

/** Rewrite a party slot, re-encrypting and re-checksumming as the game does. */
export function stage(machine, slot, { species, exp, moves, level, hp, stats }) {
  const v = machine.ewram();
  const at = PARTY + slot * 100;
  const dv = new DataView(v.buffer, v.byteOffset + at, 100);
  const key = (dv.getUint32(0, true) ^ dv.getUint32(4, true)) >>> 0;
  const plain = new DataView(new ArrayBuffer(48));
  for (let i = 0; i < 48; i += 4) plain.setUint32(i, (dv.getUint32(32 + i, true) ^ key) >>> 0, true);

  const order = ORDER[dv.getUint32(0, true) % 24];
  const growth = order[0] * 12;
  const attacks = order[1] * 12;
  if (species !== undefined) plain.setUint16(growth, species, true);
  if (exp !== undefined) plain.setUint32(growth + 4, exp, true);
  if (moves) moves.forEach((id, i) => {
    plain.setUint16(attacks + i * 2, id, true);
    plain.setUint8(attacks + 8 + i, id ? 20 : 0);
  });

  let sum = 0;
  for (let i = 0; i < 48; i += 2) sum = (sum + plain.getUint16(i, true)) & 0xffff;
  dv.setUint16(0x1c, sum, true);
  for (let i = 0; i < 48; i += 4) dv.setUint32(32 + i, (plain.getUint32(i, true) ^ key) >>> 0, true);

  if (level !== undefined) dv.setUint8(84, level);
  if (stats) {
    dv.setUint16(88, stats, true);
    for (let o = 90; o < 100; o += 2) dv.setUint16(o, stats, true);
  }
  if (hp !== undefined || stats) dv.setUint16(86, hp ?? stats, true);
}
