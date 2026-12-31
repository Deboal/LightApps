# LightApps — guide for Claude

A hub of small, self-owned web apps that share one Supabase backend and deploy
to one Netlify site. See `SETUP.md` for the one-time backend/Netlify setup and
`AUTH-SETUP.md` for the magic-link auth details.

## Repo layout

- `apps/<name>/index.html` + `apps/<name>/src/app.jsx` — one app per folder.
- `shared/` — one Supabase client (`client.js`), the namespaced data helper
  (`store.js`), and shared magic-link sign-in (`auth.js`), plus `config.js`
  (public Supabase URL + publishable key; safe to commit).
- `build.sh` — bundles every `apps/*/src/app.jsx` into `public/<name>/` with
  esbuild and generates the landing page. Netlify runs it via `netlify.toml`.
  It also picks up three optional sidecars per app:
  `apps/<name>/src/*worker.js` gets its own bundle (a Worker needs its own entry
  point; load it as `new Worker("worker.js")`), `apps/<name>/assets/` is
  copied verbatim for anything the app fetches at runtime, and
  `apps/<name>/sw.js` is copied as a service worker with `__BUILD__` replaced
  by a hash of everything it precaches — so a changed build is a changed
  worker and one atomic cache swap, rather than a version constant someone has
  to remember to bump.
- React + esbuild only. No framework, no router — each app is a standalone
  bundle served at `/<name>/`.

## Building a new app

1. Create `apps/<name>/index.html` (copy an existing one; change the `<title>`)
   and `apps/<name>/src/app.jsx`. Match the existing style (dark theme, inline
   styles, `createRoot(...).render(...)` at the bottom).
2. Decide on backend needs:
   - **Needs saved/shared data** → use the shared store and wrap in `AuthGate`:
     ```js
     import { store } from "../../../shared/store.js";
     import { AuthGate, signOut } from "../../../shared/auth.js";
     const db = store("<name>");              // per-user private
     const db = store("<name>", {shared:true}); // shared across users
     ```
     `gear-tracker` is the reference example (~80 lines).
   - **Self-contained / no data** → skip auth and the network entirely. Better
     UX for casual or offline use (no sign-in friction). `concert-line` is the
     reference: purely client-side, `localStorage` for state.
3. Verify before committing: `bash build.sh` must build with no errors. For UI,
   smoke-test in headless Chromium (`/opt/pw-browsers/chromium`, Playwright is
   available) at a phone viewport — confirm it renders and has no console
   errors. `public/` and `node_modules/` are gitignored; don't commit them, and
   don't add test-only deps (e.g. playwright) to `package.json`.

## Deploying (this is the important part)

Deploy is **git-driven**: there is no manual deploy step and no Netlify CLI here.

1. Push the branch and open a PR (ready for review, not draft).
2. **Merge the PR to `main`.** Netlify watches `main`, runs `bash build.sh`, and
   publishes `public/`. Live in ~30–60s at `https://<hub>.netlify.app/<name>/`,
   and the app auto-appears on the landing page. Watch progress under **Deploys**
   in the Netlify dashboard.

Iterating is the same loop: edit → PR → merge → redeploys shortly after.

## Offline for an app with a backend

`make-offline.sh` refuses anything that imports `shared/client|store|auth` or
ships an `assets/` folder, and it is right to: a `file://` page needing
Supabase just spins. An app that is *local-first* rather than self-contained
wants the other approach — a service worker, so the app that reads the
device's data is available without a connection too. `apps/gba/sw.js` is the
worked example, and its one rule is worth stealing: precache the whole shell
in a single pass into a cache named for the build, and never revalidate a file
on its own. Two halves of one program cached out of step is a worse failure
than being offline.

## Offline single-file export (for self-contained apps)

For an app with no backend, you can hand the user one file that runs offline
(great for spotty signal): `bash make-offline.sh <name>` writes
`offline/<name>.html` with the bundle inlined. It refuses apps that import
`shared/client|store|auth`, since a `file://` page needing Supabase just spins —
and likewise apps with an `assets/` folder or a worker, whose sidecar files it
does not inline.
Verify the result by loading it as a `file://` URL with all network requests
blocked. `offline/` is gitignored; the file is a build artifact to hand over,
not something to commit.

## Generated data an app carries

`apps/gba/assets/world.*` is the worked example: map data derived from a
pokefirered checkout by `tools/gen-world.mjs`, committed rather than built.
Netlify has no checkout and should not need one, and the input never changes.
The rules that make this safe rather than sloppy: the generator is in the repo
and takes the source path as an argument, the output is small enough to read
the size of in a diff (about 28 KB gzipped), and the app gates on it — a
cartridge the data does not describe loads no data and falls back, rather than
navigating Emerald with Kanto's walls.

## Reading a running game's memory

`apps/gba/src/symbols.js` is generated by `tools/gen-symbols.mjs` from pret's
published symbol files, and committed. Before it, every address the emulator
app read was found by searching a running machine's RAM for the shape it must
have. That works — and one of the five it produced was wrong for weeks:
`0x0203b0a8`, believed to be "which Pokémon is out in battle", is nine bytes
into `gPartyMenu` and reads zero in an ordinary battle, so it was right for the
wrong reason and never failed loudly. A name from the decompilation is better
evidence than a shape that happens to fit.

Three rules make this safe rather than a table of magic numbers. The generator
reads **both published builds** and refuses to emit anything whose RAM address
differs between them, so "FireRed and LeafGreen share a layout" is checked
rather than assumed. Code addresses *do* differ, by twenty bytes, so they ship
as lists and the running one is matched with `.includes` — the match is its own
proof, and a build in neither list falls back to the behaviour that existed
before. And the shape test that originally found the party still runs on every
read, because a record caught mid-write is not a wrong address but looks like
one.

Each new address earns its place by removing a guess. `sLockFieldControls`
replaced "press a direction for two seconds and if the tile never changed,
assume a message box" — it cannot tell a box from a wall, and answering a wall
with A talks to whoever is behind it. `gBattleTypeFlags` replaced nothing at
all: a trainer cannot be fled, the game says so, and without that the walker
pressed RUN at the Nugget Bridge for a full minute and then reported that the
battle had stopped responding.

**A frame that cannot be read is not a frame to decide on.** Three separate
failures were one frame long: the party count reads 1 while the game recounts
it ("every Pokémon has fainted"), a record mid-write hides the Pokémon being
trained ("reached level 36", said of whoever stood in its old slot), and a
clone answers to its twin's identity. Hold the last buttons and look again.

The worst of them is caught in `readState` itself. The game moves its save in
memory on the way into a battle, and a frame taken halfway has every flag
wrong at once; it is answered with the frame before.

**A is not a safe default.** It is right for text and wrong for a question.
`prompts.js` owns the two in a battle that cost something -- the move being
deleted and who comes in next -- and both the grinder and the walk to a Centre
ask it first. `screenOf` names the screen that is up; null means press nothing.

**Every caller reads through `readState`.** The app, the harness and the checks
each used to assemble the state by hand, and the one that was missed behaved as
if the fix had never shipped.

## Plans: how a sentence becomes play

`gba-policy` turns a sentence into a list of steps from eleven verbs -- go,
heal, lead, train, evs, catch, pickup, buy, use, fight, story -- plus `cannot`, for the part
it will not do. `plan.js`
carries the list out. The order for adding a verb is fixed: teach `plan.js` to
do it *and to check it happened* (`went`), then `problemsWith`, then the
function's schema and prompt. The other way round and the model asks for
something that does not exist.

- A step is over when the cartridge's memory says so, not when code returns.
- Each step starts with a save state. Ending one with a move, held item or
  Pokémon missing that nobody agreed to lose puts the game back.
- The model is asked again only when a step has failed every way it can be
  tried, and at most twice.
- `situation.js` is everything the planner is told, read from the save. The
  model knows the games and not this save, and confuses the two.
- Merging does **not** deploy the function. `supabase/functions/gba-policy` has
  to be deployed separately; it once sat months behind the app. It answers
  `version: 2` with steps and anything older the old way, so either can go
  first.

Routes are searched over tiles across every map at once (`travel` in
`world.js`), with elevation, one-way ledges, trees, and which way each warp has
to be pressed. Asking only which maps touch sent every trip from Route 6 into
Saffron's guards, and six of nine destinations failed. `tools/gen-world.mjs`
and `tools/gen-wild.mjs` make the data, and a tileset or table that does not
parse is an error there rather than ordinary floor.

## What is in the world, and what is left of it

`assets/atlas.json` (`tools/gen-atlas.mjs`) is every trainer, item, hidden
item, shop and gift in the game with the flag the game sets when it is done
with, found by following each person's script through its gotos. `atlas.js`
reads it against the running save. The Map screen draws that survey, and what
it lights up is the route search itself, so it cannot promise somewhere the
autoplayer cannot go.

- What a player can get past is `access(world, state)` in `journey.js`: closed
  story gates (the `GATES` table, each with the flag that opens it and what it
  wants), whether trees can be cut, barriers that fall when somebody is beaten,
  boulders where they have been pushed to, sleepers that have been woken, lifts that will run, tiles that turn with a
  flag, and whether there is somebody to surf on. Pass it to every route question.
  A new ability belongs there and nowhere else.
- `evs.js` has the effort and IV arithmetic, checked against stats read off a
  real cartridge. The game banks effort after a battle and adds it to the
  stats only at the next level, so the two disagree in between and both are
  right.
- A place is ranked by whether the Pokémon would win there as well as by what
  it gives, and two knockouts in one place is a reason to leave it.

## Doing things to the world

`actions.js` picks up, shops, uses items and takes on trainers. The rules, each
from a run that broke:

- **Ask what is waiting, not what is on screen.** A shop is a menu, a list, a
  number and a question on one screen; `waitingOf` names the task that wants
  input. A menu can be waiting while it is still fading in and drop what is
  pressed at it, so press until the waiting changes.
- **Finish by asking the save**: a flag, or a count in the bag. Never the text.
- **A lost battle did not happen.** Losing is reported before the black-out and
  the plan runner goes back to the mark. So is anything else marked `lost`.
- **A move that cost no PP, with no turn passing, was refused.** DISABLE, TAUNT
  and TORMENT all put the menu back; `movePicker` tries another rather than
  knowing their names. A turn spent paralysed costs no PP either, which is why
  the game's turn counter is asked.
- Long walks are `goSafely`, which breaks off to a Centre when the lead is worn.
- **A state is a snapshot.** `readState` copies whatever it hands out. A view
  over the machine's memory dies when that memory grows, which taking a save
  state does, and a dead view answers "not set" to every flag.
- **Anything started is seen through** (`seeThrough`): talk, a battle, more
  talk, until it has been quiet for half a second. Somebody else can speak
  first, and a flag can be set before the battle it is about: a SNORLAX's is.

## The story

`story.js` is the part of the game done in order, a row a milestone: what comes
first, the flags it sets, how to do it, and the flag that proves it. To add one,
write the row; nothing else lists them.

- `prepare` in `plan.js` puts the missing ones in front of a step that cannot
  be reached. It supposes a milestone done (`supposing`) and searches the world
  again, so which story a place needs is worked out and never written down.
  The model is not asked to know it.
- Each milestone is its own step with its own save state. Losing to Giovanni
  goes back to before Giovanni, with the LIFT KEY.
- `fight` moves the mark up to just before the challenge (`checkpoint`), so
  losing costs the battle and not the walk. After the first loss the plan goes
  shopping (up to six good potions, a quarter of the money at most, and it says
  so); after two more it trains the strongest two levels, at most three times.
- Somebody who starts when a tile is trodden on is `walkInto`: up to the tile
  before, healed and marked, and then the step.
- `medicine.js` gives a potion or a cure in a battle that was set out for: a
  potion only when it gives back more than the foe is taking, a cure for TOXIC
  and sleep always.
- Read the script in the decompilation before writing a row. It says which flag
  is set when, who is removed, and what is asked.
- Items on the ground are walls until picked up. The search goes round one if
  it can and picks it up if it cannot; a spinner in the Rocket Hideout shuts
  you in with one.
- A pad is two places to the search: walked onto, which takes you away, and
  landed on, which does not. One ROCKET can only be got past by using both.
- Doors that a map shuts until a flag is set come out of the scripts with the
  flag (`doorsOf` in `gen-world.mjs`), as something to press A at with the key.
- One switch turns four floors of Pokémon Mansion inside out. `switches.js`
  searches over statues and which way the switch lies, in and out again; which
  to press is not written down anywhere.
- **While the PC is open the party cannot be read**: the game leaves its count
  alone until it closes. `boxes.js` judges by who is in the boxes. Asking the
  party "has it worked yet?" once put three Pokémon away for one.
- A step that is meant to change the party (`swaps`) is still checked: one into
  the PC and one move given up, or the game is put back (`overswapped`).
- `state.storage` is the PC, readable from anywhere, and never decoded twice.
- `boulders.js` works out every push before the first and asks again after
  each. A boulder is where the game says it is only while it is in sight; one
  out of sight is back where it started, and so is one left in a corner once
  the floor is left. Victory Road's barriers go by a story *variable*
  (`state.var`), and going outside undoes all of them, which is why the party is
  seen to out of the bag in there (`mend`) and never by a nurse.
- Open ground can have a side that cannot be crossed: the lip of a drop. The
  tile says so (`b` in `world.json`) and nothing else does.
- Choosing who comes in is two menus on one screen, and A opens the second on
  whoever the cursor is at. `sendKeys` closes one that is open on the wrong
  Pokémon. Fifty minutes went by pressing DOWN in one, because one frame of a
  half-written party had made a different choice.
- A battle in which nothing changes for two minutes is `lost`: the way out of
  it is the mark, whatever it is stuck in.
- A walk that goes by switches is worked out again whenever it is broken off. A
  trip to a nurse comes back in by the front door, behind the doors again.
- `captain.js` fights the battles that matter, with the game's own damage
  formula over both sides' live stats and moves: the move that wins soonest,
  a change of places when the one who is out would lose, and nothing spent on
  a potion that would only be hit off again. Two against two is played and not
  managed.
- `raise.js` brings somebody up by putting them in front of things twice their
  size and changing places. Half the experience of an ONIX at 46 is more than
  all of a PIDGEY.
- The League is `champion.js`. Every door locks, so it is marked in each room
  and a lost battle is tried again from there (`sealed`), and only then from a
  second mark outside, after more training. It stops with the Champion beaten
  and still talking: **the Hall of Fame writes the save by itself**, and that
  is the player's to walk into.
- Running from the ghost Marowak only brings it back, so the rule about not
  bothering with the weak does not apply to it (`battle.ghost`).

## Playing it headless

`node gba/tools/autoplay/play.mjs --rom X.gba --sav Y.sav --mon NAME --to 40`
runs the app's own autoplayer with the browser taken out — same policy, same
core, same atlas, same reads — with `--show` to draw the screen in the
terminal and `--dump` to write a save state, a screenshot and the reason on
every stop. `gba/tools/autoplay/README.md` has the flags.

It is **not faster**, and an earlier version of this page claimed it was: the
core runs at 209 frames a second in Node and 210 in the browser, about 3.5×
real time in both. Drawing is not the bottleneck and turning it off does not
help. What headless buys is that a stop becomes a file you can replay, rather
than one line in a panel on somebody's phone.

The important word is *same*. The other files in that folder are an older,
second autoplayer, and the bugs it did not share with the app were the
expensive ones: `leadWith` lived there, worked there, and was never ported, so
the app booked a trip to the Pokémon Center after every battle for a week and
nothing that ran headless could see it. A harness that does not run the shipped
code proves nothing about the shipped code.

## Server-side secrets

`shared/config.js` holds public values only. Anything that must not reach a
browser — an API key for a paid service — goes in a Supabase Edge Function
under `supabase/functions/<name>/`, with the value stored as a project secret
and read via `Deno.env.get`. Leave "Verify JWT" on so the function is only
reachable by a signed-in user; it is the only thing standing between a URL and
someone else's bill. `supabase/functions/gba-policy/` is the worked example.

## Locking one app to specific people

The hub's default access model is "the published URL plus sign-in is the gate",
and `schema-anon-restore.sql` widens that further: it grants the `anon` role
full CRUD on *all* of `app_data`, table-wide, because the seating board needs
it. The publishable key is committed and ships inside every bundle, so for any
app that holds something private, that key is not a boundary at all.

`schema-household.sql` is the worked example of making the boundary real for
one app without touching the others. Three parts worth reusing:

- **Membership is data**, in a small table with RLS on and no policies (plus an
  explicit `revoke`, since Supabase's default privileges on `public` decide
  whether a grant exists at all). The list is referenced by several policies,
  and an email list copied into several policies goes out of sync.
- **The policy is `as restrictive`.** A permissive policy adds access;
  restrictive subtracts it, ANDing with every other policy on the table. That
  is what makes it hold regardless of what else grants access now or later —
  the broad anon grant included — and scoping it `app <> '<name>' or …` is what
  keeps every other app's access exactly as it was.
- **The membership test needs `security definer`.** A policy's `USING` runs as
  the requesting user, so a plain subquery against the members table is subject
  to that table's own RLS, finds nothing, and denies everyone including you.

Attachments are a separate boundary and easy to miss: `hub-files` is a **public**
bucket, so a receipt in it is readable by anyone with the link, forever, signed
in or not. An app that locks its rows and leaves its files there has not locked
anything. Give it its own private bucket and ask for signed links:

```js
const db = store("<name>", { shared: true, bucket: "<name>-files", privateFiles: true });
const links = await db.fileUrls(paths, 8 * 3600);  // { path: signedUrl }, one request
```

Verify it rather than trusting it — a policy that quietly denies everyone looks
identical to one that works until the wrong person tries. `schema-household.sql`
ends with checks that run as `anon`, as a member and as a stranger; each is
wrapped in `begin … rollback` because **`SET LOCAL` outside a transaction is
ignored with only a warning**, and the query then runs as the table owner, who
bypasses RLS. That failure mode reports every private row as world-readable when
nothing is wrong.

## A share link for an app with no sign-in

`apps/string-art/src/persist.js` is the worked example. Anon can list all of
`app_data`, so an app without sign-in that stores anything personal should
not store it readable: it encrypts in the browser (AES-GCM) and puts the key
after the `#` in the link, which browsers never send anywhere. A listing gets
ciphertext; the link is the only way in. It does not stop deletes or
overwrites (anon can do both) — tampering fails to decrypt rather than
changing what the link shows, and the local copy is unaffected.

## Conventions

- Keep apps small and dependency-light; reuse `shared/` rather than adding libs.
- Public Supabase values live in `shared/config.js` — the real security boundary
  is Postgres row-level security, not those strings.
- Mobile-first: `viewport-fit=cover`, `100dvh`, generous tap targets.
