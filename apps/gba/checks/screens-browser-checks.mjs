// screens-browser-checks.mjs — the Party and Map screens, on the real page.
//
//   (cd public && python3 -m http.server 8199 &)
//   GBA_ROM=... GBA_SAV=... node apps/gba/checks/screens-browser-checks.mjs [party|map|item|story]
//
// Opens each as a player does and presses the button that hands the game over,
// which starts a plan with no question to the model. Nothing here signs in.

const { chromium } = await import(process.env.PLAYWRIGHT || "playwright");
const { GBA_ROM: ROM, GBA_SAV: SAV, SHOTS } = process.env;
const which = process.argv[2] || "party";
if (!ROM || !SAV) { console.error("set GBA_ROM and GBA_SAV"); process.exit(2); }
let failures = 0;
const check = (name, ok, detail) => { console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`); if (!ok) failures++; };

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const page = await browser.newPage({ viewport: { width: 400, height: 860 }, deviceScaleFactor: 2 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error" && !/favicon|supabase|Failed to load resource/i.test(m.text())) errors.push(m.text()); });
const asked = [];
page.on("request", (r) => { if (/gba-policy/.test(r.url())) asked.push(r.url()); });
await page.goto(process.env.GBA_URL || "http://localhost:8199/gba/", { waitUntil: "domcontentloaded" });
await page.waitForSelector("text=Choose a ROM");
await page.setInputFiles("input[type=file]", ROM);
await page.waitForSelector("canvas");
await page.waitForTimeout(1500);
await page.setInputFiles('input[accept*=".sav"]', SAV);
for (let i = 0; i < 36; i++) { await page.keyboard.press("z", { delay: 90 }); await page.waitForTimeout(500); }
for (let i = 0; i < 6; i++) { await page.keyboard.press("x", { delay: 90 }); await page.waitForTimeout(200); }
const shot = (name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });
const finished = (seconds = 120) => page.waitForFunction(() => !document.body.innerText.match(/battles[\s\S]*Stop/), null, { timeout: seconds * 1000, polling: 500 }).then(() => true, () => false);
const why = async () => { await page.getByRole("button", { name: "Auto", exact: true }).click(); return page.locator("text=/stopped:/").innerText().catch(() => ""); };

if (which === "party") {
  await page.getByRole("button", { name: "Party", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Party" });
  await sheet.waitFor();
  check("every Pokémon says how much effort it has", (await sheet.locator("text=/\\d+\\/510 EVs/").count()) === 6);
  check("the open one shows six stats with effort and IVs", (await sheet.locator("button[aria-pressed]").count()) === 6);
  await shot("party");
  // The third, which has nearly everything still to earn.
  await sheet.locator("button[aria-expanded]").nth(2).click();
  await sheet.getByRole("button", { name: /^Speed/ }).click();
  const goal = await sheet.locator("text=/Speed to \\d+/").first().innerText();
  await sheet.getByRole("button", { name: "Raise the goal" }).click();
  const higher = await sheet.locator("text=/Speed to \\d+/").first().innerText();
  check("a goal can be changed", goal !== higher, `${goal} → ${higher}`);
  await shot("party-guide");
  const train = sheet.getByRole("button", { name: /^Train Speed to/ });
  check("and it offers to do the training", (await train.count()) === 1, await train.innerText().catch(() => ""));
  await train.click();
  await page.waitForTimeout(40000);
  await page.getByRole("button", { name: "Stop", exact: true }).first().click();
  await page.getByRole("button", { name: "Party", exact: true }).click();
  await sheet.locator("button[aria-expanded]").nth(0).click().catch(() => {});
  await sheet.locator("button[aria-expanded]").nth(0).click().catch(() => {});
  const log = await sheet.locator("text=/Speed \\+\\d+/").first().innerText({ timeout: 5000 }).catch(() => "");
  check("effort earned is written down", /Speed \+\d/.test(log), log);
  await shot("party-log");
} else if (which === "story") {
  // The long one: Route 6 to an old woman in Celadon, off one button.
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await page.getByRole("button", { name: "Get TEA for the thirsty guards" }).click();
  check("it goes all the way there and back out with it", await finished(9 * 60));
  const said = await why();
  check("and says so", /Done: Get TEA/.test(said), said);
  await shot("story-done");
} else if (which === "item") {
  await page.getByRole("button", { name: "Map", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Map" });
  await sheet.locator("button", { hasText: "RARE CANDY" }).first().click({ timeout: 8000 });
  await shot("map-item");
  await sheet.getByRole("button", { name: "Get it for me" }).click();
  check("it goes and gets it", await finished());
  const said = await why();
  check("and says what it picked up", /Picked up RARE CANDY/.test(said), said);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await sheet.locator("text=Still to do here").waitFor();
  await page.waitForTimeout(500);
  const left = await sheet.locator("div", { hasText: /^Still to do here/ }).last().innerText();
  check("and the map no longer lists it here", !/RARE CANDY/.test(left), left.replace(/\n/g, " ").slice(0, 80));
} else {
  await page.getByRole("button", { name: "Map", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Map" });
  await sheet.getByRole("img", { name: "Map of Route 6" }).waitFor({ timeout: 8000 });
  await page.waitForTimeout(600);
  check("it opens on where the player is", true);
  check("it lists what is left, with how far", (await sheet.locator("text=/\\d+ steps/").count()) > 5);
  check("it says what is in the way", (await sheet.locator("text=/SNORLAX/").count()) > 0);
  const story = page.getByRole("button", { name: "Wake the SNORLAX on Route 12" });
  check("and offers to see to the parts it knows how to", (await story.count()) === 1 && (await page.getByRole("button", { name: "Get TEA for the thirsty guards" }).count()) === 1);
  await story.scrollIntoViewIfNeeded();
  await shot("map-story");
  await shot("map-here");
  await sheet.getByRole("tab", { name: "Kanto" }).click();
  const kanto = sheet.getByRole("img", { name: "Map of Kanto" });
  await kanto.waitFor();
  await page.waitForTimeout(600);
  await shot("map-kanto");
  // Tap down the picture until Vermilion City answers.
  const box = await kanto.boundingBox();
  let found = false;
  for (let y = 0.05; y < 1 && !found; y += 0.05) for (let x = 0.05; x < 1 && !found; x += 0.06) {
    await kanto.click({ position: { x: box.width * x, y: box.height * y } });
    found = (await sheet.locator("strong", { hasText: /^Vermilion City$/ }).count()) > 0;
  }
  check("a place can be tapped", found);
  await sheet.getByRole("button", { name: "Walk me there" }).click();
  check("the walk ends by itself", await finished());
  const said = await why();
  check("because it got there", /Go to Vermilion City/.test(said), said);
}
check("and the model was never asked", asked.length === 0);
check("no page errors", errors.length === 0, errors.slice(0, 3).join("; "));
await browser.close();
process.exit(failures ? 1 : 0);
