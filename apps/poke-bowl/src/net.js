// The wire between two phones: one Supabase realtime broadcast channel per room
// code, nothing stored server-side. Adapted from pokemon-guess-who/src/net.js,
// with this game's messages. The session-blind client is used because this app
// has no sign-in of its own (see shared/client.js for why that matters).
//
// `?link=local` swaps the channel for a BroadcastChannel between two tabs of
// this origin, so the whole flow can be played through on one device.

import { sbAnon as sb, configured } from "../../../shared/client.js";

export const local = typeof location !== "undefined" && new URLSearchParams(location.search).get("link") === "local";
export const available = configured || local;

// No O/0 and no I/1/L: a code gets read aloud across a room.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}
export const cleanCode = (s) =>
  (s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/[OQ]/g, "0").replace(/[IL]/g, "1").slice(0, 5);

const PING_EVERY = 2000, PING_STALE = 9000;
const EVENTS = ["hello", "start", "need", "call", "play", "state", "rematch", "quit"];

function realtimeWire(code) {
  const channel = sb.channel(`pb-${code}`, { config: { broadcast: { self: false, ack: false } } });
  return {
    on: (event, fn) => channel.on("broadcast", { event }, ({ payload }) => fn(payload)),
    send: (event, payload) => channel.send({ type: "broadcast", event, payload }),
    subscribe: (fn) => channel.subscribe(fn),
    close: () => sb.removeChannel(channel),
  };
}

function loopbackWire(code) {
  const bus = new BroadcastChannel(`pb-${code}`);
  const handlers = new Map();
  bus.onmessage = (e) => { const h = handlers.get(e.data.event); if (h) h(e.data.payload); };
  return {
    on: (event, fn) => handlers.set(event, fn),
    send: (event, payload) => bus.postMessage({ event, payload }),
    subscribe: (fn) => setTimeout(() => fn("SUBSCRIBED"), 0),
    close: () => bus.close(),
  };
}

/** Join a room. onMessage(event, payload); onLink({state, peer}). Returns { send, close }. */
export function room({ code, seat, onMessage, onLink }) {
  const wire = local ? loopbackWire(code) : realtimeWire(code);
  let closed = false, lastHeard = 0, linkState = "connecting", peerHere = false;
  const report = () => onLink && onLink({ state: linkState, peer: peerHere });
  const send = (event, payload = {}) => {
    if (closed) return;
    try { wire.send(event, { ...payload, seat }); } catch { /* a dropped message is a late message */ }
  };
  wire.on("ping", (p) => {
    if (!p || p.seat === seat) return;
    lastHeard = Date.now();
    if (!peerHere) { peerHere = true; report(); onMessage && onMessage("peer-joined", p); }
  });
  EVENTS.forEach((event) => wire.on(event, (p) => {
    if (!p || p.seat === seat) return;
    lastHeard = Date.now();
    if (!peerHere) { peerHere = true; report(); }
    onMessage && onMessage(event, p);
  }));
  wire.subscribe((status) => {
    if (closed) return;
    if (status === "SUBSCRIBED") { linkState = "linked"; report(); send("ping"); }
    else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") { linkState = "failed"; report(); }
  });
  const beat = setInterval(() => {
    send("ping");
    if (peerHere && Date.now() - lastHeard > PING_STALE) { peerHere = false; report(); }
  }, PING_EVERY);
  const giveUp = setTimeout(() => { if (linkState === "connecting") { linkState = "failed"; report(); } }, 12000);
  return {
    send,
    close() {
      if (closed) return;
      closed = true;
      clearInterval(beat); clearTimeout(giveUp);
      try { wire.send("quit", { seat }); } catch {}
      wire.close();
    },
  };
}
