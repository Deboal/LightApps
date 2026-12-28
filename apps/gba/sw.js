// Offline for the emulator.
//
// The cartridge and the saves already live on the device, in IndexedDB. What
// was missing was the app that reads them: with no connection the page itself
// never arrived, so a browser full of your saves showed you nothing.
//
// The one rule that shapes this: `bundle.js` and `gba-core.wasm` are two
// halves of one program and must never be cached out of step. A save state
// encodes the core's internal layout, so a new shell against an old core is
// not a cosmetic mismatch -- it is a state that will not load, or worse, one
// that loads wrong. So this precaches the whole shell in a single pass into a
// cache named for the build, and serves only ever from one cache. There is no
// per-file revalidation, because that is exactly how the halves drift apart.
//
// BUILD is substituted at build time with a hash of the files below, so a new
// deploy is a new service worker, a new cache, and one atomic swap. Nothing
// needs to be remembered to bump.
const BUILD = "__BUILD__";
const CACHE = `gba-${BUILD}`;

const SHELL = [
  "./",
  "./bundle.js",
  "./assets/gba-core.wasm",
  // The atlas. Two halves of one thing again -- the tile bits are indexed by
  // offsets that live in the JSON -- so they are precached together, and the
  // build stamp already hashes every asset, which makes a changed map a
  // changed worker and one atomic swap.
  "./assets/world.json",
  "./assets/world.bin",
  "./assets/atlas.json",
  "./assets/manifest.webmanifest",
  "./assets/icon-180.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
];

self.addEventListener("install", (event) => {
  // No skipWaiting. A running game holds emulator state in memory, and
  // swapping the core out from under it mid-session is a worse failure than
  // waiting: the update lands on the next visit instead.
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      // One pass, so every file in the cache came from the same deploy.
      cache.addAll(SHELL.map((path) => new Request(path, { cache: "reload" })))
    )
  );
});

// Taking an update, when the player asks for one.
//
// There is still no automatic `skipWaiting`: swapping the emulator core out
// from under a running game is worse than waiting, and that rule stands. But
// the consequence of it is a trap -- a waiting worker activates only once
// every tab controlled by the old one has closed, so *reloading does nothing*
// and a player who reloads to pick up a fix keeps getting the old build. They
// were reloading into the same bug I had already fixed, twice.
//
// So the swap is on offer rather than automatic. The page asks, having warned
// what it costs, and reloads itself the moment this takes effect.
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase and friends.

  // A navigation carries whatever query string the visit had -- `?link=local`,
  // a magic-link token -- and none of that changes which document to serve.
  const key = request.mode === "navigate" ? new Request("./") : request;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(key, { ignoreSearch: true });
      if (hit) return hit;
      try {
        return await fetch(request);
      } catch (error) {
        // Offline and not part of the shell. A navigation still gets the app,
        // which can then run entirely from IndexedDB.
        const shell = await cache.match("./");
        if (request.mode === "navigate" && shell) return shell;
        throw error;
      }
    })
  );
});
