// autoplay-browser-checks.mjs — the thing a player does, done the way they do it.
//
//   (cd public && python3 -m http.server 8199 &)
//   GBA_ROM=... GBA_SAV=... node apps/gba/checks/autoplay-browser-checks.mjs [NAME] [levels]
//
// Load the ROM and save, get into the game, type a sentence, approve the plan,
// watch it finish. Every autoplay check before this one started at the runner
// and so skipped the panel, the frame loop and the app's own recovery, which
// is where a player's failures were. The planner's *answer* is stubbed, since
// asking for a real one costs money and needs a sign-in; everything on either
// side of it is the shipped page.

const { chromium } = await import(process.env.PLAYWRIGHT || "playwright");
const { SUPABASE_URL } = await import("../../../shared/config.js");

const [who = "NIDORAN", levels = "1"] = process.argv.slice(2);
const { GBA_ROM: ROM, GBA_SAV: SAV, SHOTS } = process.env;
if (!ROM || !SAV) { console.error("set GBA_ROM and GBA_SAV"); process.exit(2); }

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
  if (!ok) failures++;
};

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

// A sign-in that exists only in this page. No request here leaves the machine.
const ref = new URL(SUPABASE_URL).hostname.split(".")[0];
await page.addInitScript(([key]) => {
  const part = (o) => btoa(JSON.stringify(o)).replace(/=+$/, "");
  const exp = Math.floor(Date.now() / 1000) + 86400;
  localStorage.setItem(key, JSON.stringify({
    access_token: `${part({ alg: "none" })}.${part({ sub: "check", exp })}.x`,
    refresh_token: "x", token_type: "bearer", expires_in: 86400, expires_at: exp,
    user: { id: "check", aud: "authenticated", app_metadata: {}, user_metadata: {} },
  }));
}, [`sb-${ref}-auth-token`]);
let asked = null;
const asks = [];
await page.route(`${SUPABASE_URL}/**`, async (route) => {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  if (route.request().method() === "OPTIONS") return route.fulfill({ status: 200, headers: cors });
  if (!route.request().url().includes("/functions/v1/gba-policy")) return route.fulfill({ status: 200, headers: cors, json: [] });
  asked = route.request().postDataJSON();
  const slot = asked.party.findIndex((m) => m.name === who);
  asks.push(asked);
  // The first plan is one that cannot be done, so the way round it -- told
  // what failed, asked again, carried on -- is part of what is checked.
  const steps = asks.length === 1
    ? [{ do: "lead", slot, species: null, place: null, level: null }, { do: "catch", slot: null, species: "Mewtwo", place: null, level: null }]
    : [{ do: "train", slot, species: null, place: null, level: asked.party[slot].level + Number(levels) }];
  return route.fulfill({ headers: cors, json: { plan: { name: `Train ${who}`, summary: "Stubbed.", steps, cannot: asks.length === 1 ? "It cannot buy more Poké Balls for you." : null } } });
});

await page.goto(process.env.GBA_URL || "http://localhost:8199/gba/", { waitUntil: "domcontentloaded" });
await page.waitForSelector("text=Choose a ROM");
await page.setInputFiles("input[type=file]", ROM);
await page.waitForSelector("canvas");
await page.waitForTimeout(1500);
await page.setInputFiles('input[accept*=".sav"]', SAV);

// Through the title and the "previously on your quest" recap.
for (let i = 0; i < 36; i++) { await page.keyboard.press("z", { delay: 90 }); await page.waitForTimeout(500); }
for (let i = 0; i < 6; i++) { await page.keyboard.press("x", { delay: 90 }); await page.waitForTimeout(200); }
if (SHOTS) await page.screenshot({ path: `${SHOTS}/before.png` });

await page.getByRole("button", { name: "Auto", exact: true }).click();
await page.getByLabel("What should it do?").fill(`Train ${who} up ${levels}`);
await page.getByRole("button", { name: "Make a plan" }).click();
await page.getByRole("button", { name: "Start", exact: true }).waitFor();
if (SHOTS) await page.screenshot({ path: `${SHOTS}/plan.png` });
await page.getByRole("button", { name: "Start", exact: true }).click();
check("the sentence reached the planner with the save's own facts", !!asked && asked.party[0].moves.length > 0 && asked.balls !== null && asked.places.some((p) => p.wild.length), asked && `${asked.places.length} places with wild Pokémon, ${asked.maps.length} maps, ${asked.balls} balls`);
const began = Date.now();
const ended = await page.waitForFunction(() => !document.querySelector("body").innerText.match(/battles[\s\S]*Stop/), null, { timeout: 150000, polling: 500 }).then(() => true, () => false);
if (SHOTS) await page.screenshot({ path: `${SHOTS}/after.png` });
check("the run ended by itself", ended, `${Math.round((Date.now() - began) / 1000)}s`);
if (ended) {
  await page.getByRole("button", { name: "Auto", exact: true }).click();
  const said = await page.locator("text=/stopped:/").innerText().catch(() => "");
  check("because the level was reached", new RegExp(`${who} reached level`).test(said), said);
}
check("a dead end is asked about, with what went wrong", asks.length === 2 && /MEWTWO/.test(asks[1].failed.reason) && /first/.test(asks[1].failed.done), asks[1] && JSON.stringify(asks[1].failed));
check("no page errors", errors.length === 0, errors.join("; "));
await browser.close();
process.exit(failures ? 1 : 0);
