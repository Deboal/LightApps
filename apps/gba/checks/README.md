# Browser checks

Things that can only be verified in a real browser: the frame loop, canvas
output, and the lifecycle events that a headless emulator run cannot exercise.

These are deliberately not wired into CI and Playwright is deliberately not in
`package.json` — they need a ROM, which cannot be committed, and a browser.

```sh
bash build.sh
(cd public && python3 -m http.server 8199 &)
GBA_ROM=/path/to/rom.gba node apps/gba/checks/browser-checks.mjs

# GBA_SAV is optional. With one, the checks that need a party in memory --
# the party panel, the AI player, recording a route -- run for real.
GBA_ROM=... GBA_SAV=/path/to/save.sav node apps/gba/checks/browser-checks.mjs
node apps/gba/checks/game-checks.mjs     # no browser, no ROM
node apps/gba/checks/mon-checks.mjs      # no browser, no ROM
node apps/gba/checks/route-checks.mjs    # no browser, no ROM
node apps/gba/checks/policy-checks.mjs   # no browser, no ROM
```

There is also an end-to-end check that needs no browser at all: the shipped
wasm core booted with a real cartridge and save, driven by the shipped policy
through the shipped reads. It is the fastest way to tell "the move picker is
off" from "the move picker is running and choosing badly".

```sh
GBA_ROM=/path/to/rom.gba GBA_SAV=/path/to/save.sav node apps/gba/checks/live-checks.mjs
```

`PLAYWRIGHT` and `CHROMIUM` can override where those are found.

## The two that matter most

```sh
# The costly prompts, asked by the real game: a fifth move, an evolution, a
# faint. Staged to the frame before, so each takes under a minute.
GBA_ROM=... GBA_SAV=... node apps/gba/checks/prompt-checks.mjs [decline|upgrade|evolve|faint]

# What a player does: load, type a sentence, approve, watch it finish. Only the
# planner's answer is stubbed. Needs the server above.
GBA_ROM=... GBA_SAV=... node apps/gba/checks/autoplay-browser-checks.mjs NIDORAN 1
```

`prompt-unit-checks.mjs` covers the same decisions with no ROM.

```sh
# Whole plans on a real cartridge, one a process, so run several at once.
GBA_ROM=... GBA_SAV=... node apps/gba/checks/plan-live-checks.mjs \
  '[{"do":"catch","species":"Meowth"},{"do":"go","place":"CeruleanCity"}]' 8
```

`plan-checks.mjs` covers the plan runner, catching and type matchups with no ROM.

```sh
# The Party and Map screens, including their "do it for me" buttons.
GBA_ROM=... GBA_SAV=... node apps/gba/checks/screens-browser-checks.mjs [party|map]
```

`atlas-checks.mjs` covers the world database and the effort arithmetic with no ROM.

`actions-checks.mjs` covers item names, matchups, refused moves and losing with
no ROM. The longest live check is a whole badge from a mid-game save:

```sh
GBA_ROM=... GBA_SAV=... node apps/gba/checks/plan-live-checks.mjs '[{"do":"fight","trainer":"ERIKA"}]' 60
```

`story-checks.mjs` covers what comes before what, the doors, lifts, spinners and
item balls, over the real map data and with no ROM.
