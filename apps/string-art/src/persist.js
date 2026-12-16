// persist.js — where a creation lives.
//
// Local first: every creation is kept in this browser's localStorage, so the
// app works with no signal and a reload never loses a string.
//
// The link is the cloud copy. Each creation gets a random id and a random
// AES key; the pattern is encrypted in the browser and stored in the hub's
// app_data table, and the link carries both: /string-art/#c=<id>.<key>.
// The key sits after the "#", which browsers never send to a server, so it
// never reaches Netlify or Supabase.
//
// Why encrypt at all: this app has no sign-in, so it talks to Supabase as the
// anon role, and the hub grants anon full read/write on app_data table-wide
// (schema-anon-restore.sql, for the seating board). Anyone holding the
// publishable key — which ships in every bundle — can list every row. People
// will thread their kids' faces, and a string-art portrait of a face is still
// that face. Encrypted, a listing yields ciphertext; the link is the only way
// in. What it does NOT stop: anyone can still delete or overwrite a row. A
// tampered pattern fails to decrypt (AES-GCM is authenticated) and the local
// copy is unaffected, so the worst case is a link that stops working on new
// devices, not a changed picture.
//
// Progress (how many strings are on) is stored beside it unencrypted: a
// number reveals nothing, and it is the part that changes every few seconds.

import { store } from "../../../shared/store.js";

const IDX = "string-art:index";
const PAT = "string-art:pat:";
const db = store("string-art", { shared: true, anon: true });
const canCrypto = typeof crypto !== "undefined" && !!crypto.subtle;

// ---------- encoding ----------
export function toB64(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(s) {
  const b = atob(s);
  const u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
}
const toB64u = (u8) => toB64(u8).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s) => fromB64(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
const seqToB64 = (seq) => toB64(new Uint8Array(seq.buffer, seq.byteOffset, seq.byteLength));
const seqFromB64 = (s) => new Uint16Array(fromB64(s).buffer);
const rand = (n) => toB64u(crypto.getRandomValues(new Uint8Array(n)));

async function aesKey(k) {
  return crypto.subtle.importKey("raw", fromB64u(k), "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function seal(obj, k) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(k), new TextEncoder().encode(JSON.stringify(obj)));
  return { v: 1, iv: toB64(iv), ct: toB64(new Uint8Array(ct)) };
}
async function unseal(box, k) {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(box.iv) }, await aesKey(k), fromB64(box.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}

const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

// ---------- sync status, for the "Synced" line in the panel ----------
const listeners = new Set();
const status = {};
function setStatus(id, s) { status[id] = s; listeners.forEach((f) => f(id, s)); }
export function syncStatus(id) { return status[id] || "local"; }
export function onSync(f) { listeners.add(f); return () => listeners.delete(f); }

// ---------- local ----------
function readIdx() {
  try { return JSON.parse(localStorage.getItem(IDX) || "[]"); } catch (e) { return []; }
}
function writeIdx(list) {
  try { localStorage.setItem(IDX, JSON.stringify(list)); return true; } catch (e) { return false; }
}
export function list() {
  return readIdx().sort((a, b) => b.updatedAt - a.updatedAt);
}
export function getMeta(id) {
  return readIdx().find((m) => m.id === id) || null;
}
export function patchMeta(id, patch) {
  const all = readIdx();
  const i = all.findIndex((m) => m.id === id);
  if (i < 0) return null;
  all[i] = { ...all[i], ...patch };
  writeIdx(all);
  return all[i];
}
export function loadPattern(id) {
  try {
    const raw = localStorage.getItem(PAT + id);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return { seq: seqFromB64(p.seq), thumb: p.thumb };
  } catch (e) { return null; }
}
function saveLocal(meta, seqB64, thumb) {
  try {
    localStorage.setItem(PAT + meta.id, JSON.stringify({ seq: seqB64, thumb }));
  } catch (e) {
    throw new Error("This device is out of space for saved pieces. Delete an old one from the gallery and try again.");
  }
  const all = readIdx().filter((m) => m.id !== meta.id);
  all.push(meta);
  if (!writeIdx(all)) throw new Error("Couldn't save on this device.");
}

// ---------- cloud ----------
async function pushPattern(meta) {
  if (!canCrypto) return;
  const pat = loadPattern(meta.id);
  if (!pat) return;
  setStatus(meta.id, "syncing");
  try {
    const box = await seal({
      name: meta.name, pins: meta.pins, board: meta.board, thread: meta.thread,
      createdAt: meta.createdAt, seq: seqToB64(pat.seq), thumb: pat.thumb,
    }, meta.key);
    await timeout(db.set("pattern", box, meta.id), 15000);
    await timeout(db.set("progress", { step: meta.step || 0, timeMs: meta.timeMs || 0, updatedAt: meta.updatedAt }, meta.id), 8000);
    patchMeta(meta.id, { synced: true });
    setStatus(meta.id, "synced");
  } catch (e) {
    setStatus(meta.id, "local");
  }
}

const pending = {};
function pushProgressSoon(id, delay = 2500) {
  clearTimeout(pending[id]);
  pending[id] = setTimeout(() => pushProgress(id), delay);
}
async function pushProgress(id) {
  delete pending[id];
  const m = getMeta(id);
  if (!m) return;
  if (!m.synced) return pushPattern(m);
  setStatus(id, "syncing");
  try {
    await timeout(db.set("progress", { step: m.step, timeMs: m.timeMs, updatedAt: m.updatedAt }, id), 8000);
    setStatus(id, "synced");
  } catch (e) {
    setStatus(id, "local");
  }
}
export function flush(id) {
  if (pending[id]) { clearTimeout(pending[id]); pushProgress(id); }
}

// ---------- public API ----------
export async function create({ name, pins, board, thread, seq, thumb }) {
  const now = Date.now();
  const meta = {
    id: rand(12), key: rand(16), name, pins, board, thread,
    total: seq.length - 1, step: 0, timeMs: 0, createdAt: now, updatedAt: now, synced: false,
  };
  saveLocal(meta, seqToB64(seq), thumb);
  pushPattern(meta); // in the background; the piece is usable immediately
  return meta;
}

export function saveProgress(id, step, timeMs) {
  patchMeta(id, { step, timeMs, updatedAt: Date.now() });
  pushProgressSoon(id);
}

export function rename(id, name) {
  const m = patchMeta(id, { name, synced: false, updatedAt: Date.now() });
  if (m) pushPattern(m);
}

// Open a creation by link. Local copy if there is one, else the cloud copy;
// either way, adopt the cloud progress if it is newer (threaded on another
// device). Throws only when there is no copy anywhere we can read.
export async function open(id, key) {
  let meta = getMeta(id);
  let pat = meta && loadPattern(id);
  if (!meta || !pat) {
    if (!canCrypto) throw new Error("This browser can't open shared links (it needs a secure https page).");
    let row;
    try { row = await timeout(db.get("pattern", id), 12000); }
    catch (e) { throw new Error("Couldn't reach the cloud copy of this piece. Check your connection and try again."); }
    if (!row) throw new Error("No piece found at this link. It may have been deleted.");
    let p;
    try { p = await unseal(row, key); }
    catch (e) { throw new Error("This link's key doesn't open the piece. Check the link was copied in full."); }
    const now = Date.now();
    meta = {
      id, key, name: p.name, pins: p.pins, board: p.board, thread: p.thread,
      total: seqFromB64(p.seq).length - 1, step: 0, timeMs: 0,
      createdAt: p.createdAt || now, updatedAt: 0, synced: true,
    };
    saveLocal(meta, p.seq, p.thumb);
    pat = loadPattern(id);
  } else if (!meta.synced) {
    pushPattern(meta);
  }
  if (canCrypto) {
    try {
      const prog = await timeout(db.get("progress", id), 5000);
      if (prog && prog.updatedAt > (meta.updatedAt || 0)) {
        meta = patchMeta(id, { step: Math.min(prog.step, meta.total), timeMs: prog.timeMs || 0, updatedAt: prog.updatedAt });
      }
      if (meta.synced) setStatus(id, "synced");
    } catch (e) {
      setStatus(id, "local");
    }
  }
  return { meta, seq: pat.seq, thumb: pat.thumb };
}

export async function remove(id) {
  writeIdx(readIdx().filter((m) => m.id !== id));
  try { localStorage.removeItem(PAT + id); } catch (e) { /* ignore */ }
  try {
    await timeout(Promise.all([db.remove("pattern", id), db.remove("progress", id)]), 8000);
  } catch (e) { /* the link just keeps working elsewhere */ }
}

export function linkFor(meta) {
  return location.origin + location.pathname + "#c=" + meta.id + "." + meta.key;
}

// ---------- preferences ----------
const PREFS = "string-art:prefs";
export const DEFAULT_PREFS = {
  sound: true, volume: 0.7, voice: false, haptics: true, guide: true,
  easy: false, labels: true, ghost: false, speed: 6,
};
export function loadPrefs() {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS) || "{}") }; }
  catch (e) { return { ...DEFAULT_PREFS }; }
}
export function savePrefs(p) {
  try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch (e) { /* private mode */ }
}
