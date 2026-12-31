// gba-policy — turns a sentence into a policy the emulator can run.
//
// This exists so the Anthropic key never reaches a browser. The app is a
// static page; anything it holds, anyone who opens it holds too. So the key
// lives here as a Supabase secret, the function is the only thing that sees
// it, and Supabase checks the caller's sign-in before this code runs at all
// (`verify_jwt` is on by default — leave it on).
//
// The model does not drive the game. It is asked once, for a small object
// describing what to do, and the emulator then runs that object at eight times
// speed with nothing on the network. That is the whole reason this is cheap:
// a prompt costs one short request, not one request per frame. It is also the
// reason it is safe — the model picks parameters from a fixed vocabulary and
// cannot emit code that runs on anyone's machine.

// Pinned, and the subpath is the load-bearing part: `helpers/zod` does
// `require("zod/v4")` and calls `z.toJSONSchema`, which exists only in zod v4.
// zod 3.25.x satisfies the SDK's `^3.25 || ^4` peer range and ships v4 under
// `zod/v4`, but its bare entry point is still classic v3 -- and a v3 schema
// handed to v4's converter fails as `Cannot read properties of undefined
// (reading 'def')`, which names neither zod nor the version. Hence `/v4`.
import Anthropic from "npm:@anthropic-ai/sdk@0.124.0";
import { zodOutputFormat } from "npm:@anthropic-ai/sdk@0.124.0/helpers/zod";
import { z } from "npm:zod@3.25.76/v4";

/** What the emulator knows how to do. Adding a task means teaching the
 *  runtime first and widening this second — never the other way round, or the
 *  model will confidently ask for something that does not exist. */
const Policy = z.object({
  name: z.string().describe("Two or three words, for a button. e.g. 'Grind Pikachu'"),
  summary: z
    .string()
    .describe(
      "One sentence, addressed to the player, saying exactly what will happen " +
        "and when it will stop. This is shown before anything runs and is the " +
        "player's chance to disagree, so be concrete about the stopping condition."
    ),
  task: z.literal("grind").describe("The only task the runtime implements today."),
  spotMap: z
    .string()
    .nullable()
    .describe(
      "The name of the map to grind on, copied exactly from the list of " +
        "places given below, or null to use wherever the player is standing. " +
        "Choose on type matchup and on how far the walk to a Pokemon Center " +
        "is -- a place with worse experience and a Centre next door usually " +
        "beats a better one an hour away."
    ),
  slot: z
    .number()
    .int()
    .min(0)
    .max(5)
    .describe("Which party member this is about, as an index into the party given below."),
  stopAtLevel: z
    .number()
    .int()
    .min(2)
    .max(100)
    .describe(
      "Stop once the chosen party member reaches this level. If the player did " +
        "not say, pick their current level plus five."
    ),
  fleeBelowHp: z
    .number()
    .min(0)
    .max(1)
    .describe("Run from a battle when the lead's HP falls below this fraction of its maximum."),
  healBelowHp: z
    .number()
    .min(0)
    .max(1)
    .describe(
      "A floor, not a target: go to a Pokemon Center if the lead's HP falls " +
        "below this fraction of its maximum. Keep it low, around 0.35. The " +
        "runtime does not rely on it -- it watches how hard the fights here " +
        "actually hit and leaves when what is left would not cover a few more " +
        "of them plus the walk, which is a better judgement than any fraction " +
        "because the same 80% is a scratch to one Pokemon and nearly fatal to " +
        "another. A high value here just sends it walking for no reason."
    ),
  stopBelowHp: z
    .number()
    .min(0)
    .max(1)
    .describe(
      "Stop the whole run when HP falls below this fraction. This is the last " +
        "resort, below healBelowHp -- it is what happens when healing did not " +
        "work, not the normal way a run ends. Keep it low but above zero."
    ),
});

const SYSTEM = `You turn a player's request into a small policy an emulator runs on its own.

You are given the player's actual party, read out of the running game's memory.
Resolve names against it: "grind Pikachu" means whichever slot holds PIKACHU.
If the request names nobody, use slot 0.

The runtime walks in tall grass to find wild Pokemon and fights with the lead's
best usable move -- highest power among the moves that still have PP, so it
will not sit there using Harden or press a move that has run out.

On FireRed and LeafGreen it can also make the trip to a Pokemon Center on its
own: it knows where the walls are, searches out the nearest Centre, walks
there fighting what it meets, heals, and walks back to the exact tile it left.
That is what healBelowHp governs. When the list of places below is empty, the
cartridge is one whose maps it does not have, and there is no trip -- then
healBelowHp is ignored and stopBelowHp is the only floor there is.

It still cannot use items, cannot switch Pokemon mid-battle, and cannot catch
anything.

The player is left alone while this runs, so the summary must make the stopping
condition unmistakable. If you are sending them somewhere, say where.`;

// -- version 2: a list of steps ----------------------------------------------
//
// The first version had one verb, so "catch a Pikachu" came back as a grind,
// there being nothing else for it to come back as and no way to say so. This
// one has only the things the runtime can do and prove it did, and `cannot`.

const Step = z.object({
  do: z.enum(["go", "heal", "lead", "train", "evs", "catch", "pickup", "buy", "use", "fight", "story"]).describe("Which kind of step this is."),
  slot: z
    .number()
    .int()
    .nullable()
    .describe(
      "train, evs and lead: which party member, as its number in the party list. Always " +
        "the number it has now, even if earlier steps reorder the party. Null for " +
        "a Pokemon an earlier step catches. use: who to use the item on, if it is used on " +
        "somebody. fight: who to lead with, or null to let the program choose, which it does " +
        "well. Null for other steps."
    ),
  species: z
    .string()
    .nullable()
    .describe(
      "catch: the species to catch. train, evs and lead: the species, only when it is one " +
        "an earlier step catches. Null otherwise."
    ),
  place: z
    .string()
    .nullable()
    .describe(
      "go: where, copied exactly from one of the lists. train, evs and catch: a name copied " +
        "exactly from the wild Pokemon list, or null to let the runtime pick the nearest " +
        "suitable one. pickup: null for the nearest, or a place to clear of everything lying " +
        "there. fight: only to tell apart trainers of the same name. Null for other steps."
    ),
  level: z
    .number()
    .int()
    .nullable()
    .describe(
      "train: the level to stop at, 2 to 100. evs: the EVs that stat should have when " +
        "it stops, counting those it has now, at most 252. Null otherwise."
    ),
  stat: z
    .enum(["hp", "atk", "def", "spe", "spa", "spd"])
    .nullable()
    .describe("evs: which stat. spe is Speed, spa Special Attack, spd Special Defense. Null otherwise."),
  item: z
    .string()
    .nullable()
    .describe("buy, use and pickup: the item, named as in the lists. pickup: null for any item. Null otherwise."),
  trainer: z.string().nullable().describe("fight: who, named as in the lists, e.g. ERIKA. Null otherwise."),
  goal: z.string().nullable().describe("story: which part, copied exactly from the story list. Null otherwise."),
  count: z
    .number()
    .int()
    .nullable()
    .describe("buy, use and pickup: how many, 1 to 99. Null means one, or everything there for a pickup with a place."),
});

const Plan = z.object({
  name: z.string().describe("Two or three words, for a button. e.g. 'Catch Pikachu'"),
  summary: z
    .string()
    .describe(
      "One or two short sentences to the player saying what will happen and when it " +
        "stops. They read this before agreeing to it."
    ),
  steps: z.array(Step).describe("What to do, in order. Empty if none of the request can be done."),
  cannot: z
    .string()
    .nullable()
    .describe(
      "Any part of the request these steps do not do, said plainly to the player in a " +
        "sentence, with the reason. Null when the steps do everything that was asked."
    ),
});

const PLAN_SYSTEM = `You turn a player's request into a short list of steps that a program carries out in their game of Pokemon FireRed or LeafGreen while they are away.

The program can do exactly these things:
- go: walk to a named place, fighting or running from what it meets. It cuts down trees and crosses water on the way when the party can, and the lists below already allow for that.
- heal: walk to the nearest Pokemon Center and heal everyone.
- lead: put a party member first.
- train: put a party member first and fight wild Pokemon until it reaches a level. It travels to the grass, heals when it needs to and returns, all without separate steps.
- evs: raise one stat's effort values (EVs) by fighting only wild Pokemon that give them. It travels and heals by itself too. One stat a step.
- catch: walk to where a species lives and throw balls until one is caught. It travels and heals by itself too.
- pickup: walk to an item on the ground or a hidden one and pick it up, or several.
- buy: walk to the nearest shop that sells something and buy it.
- use: use an item from the bag. Only the ones marked usable, and shop medicines, vitamins, Repels, Rare Candies and evolution stones.
- fight: walk to a trainer who has not been beaten, Gym Leaders included, and beat them. It heals first, leads with whoever suits, heals on the way when worn down, and if it loses the game is put back to before the battle. In a battle it uses potions from the bag, so for a hard one a buy of a few SUPER POTIONs or better first is worth it when there is money. If it loses it buys potions by itself with up to a quarter of the money, and if it keeps losing it trains a little and tries again.
- story: do one of the parts of the story listed below. It does whatever has to come first by itself, so name only the part that was asked for.

It cannot do anything else. It cannot give a Pokemon something to hold, teach a TM (the story steps SURF, STRENGTH and TEAM are the exceptions), sell, use Fly or any other field move but Cut, Surf and Strength, do any part of the story that is not in the story list, trade, or get anything out of the PC except somebody to SURF on, which that same step sees to.

Use the fewest steps that do what was asked. Do not add a go, heal or lead before a train, catch, pickup, buy, fight or story, since those already include it, unless the player asked for it.

The lists you are given are read from this save and are complete: a place that is not in them cannot be walked to right now, whatever you know about the game. The exceptions are places the story list opens. If a species is not listed as living anywhere, it cannot be caught now.

A Pokemon caught while the party has six goes to the PC, where the program cannot reach it. Do not follow such a catch with steps about that Pokemon; say so in cannot.

When training, prefer a place whose wild Pokemon are near or a little below the trainee's level and which it matches up well against, with a Pokemon Center not far off. If the player gave no level, use five above its current one.

EVs: a Pokemon can hold 510 in all and 252 is a full stat. Nothing takes them back, so do not plan more than it has left. When asked to train EVs without a stat, choose the one or two that suit its species and moves. IVs are fixed at birth: if asked to raise them, say so in cannot.

Badges: getting one means a fight step with its Gym Leader. "The next badge" is the first Leader listed as not beaten who can be reached now or after some of the story. For one who can be reached after some of the story, give only the fight: the program puts the story steps in before it, and a go to somewhere the story opens works the same way. Do say in the summary that the story comes first. If the party would struggle, say by level and type, put a train step before it for the Pokemon that will do the work, to a level a little above the Leader's highest. Giovanni in Viridian City takes on only somebody with the other seven badges, so for him, or for every badge, give a fight for each Leader not yet beaten and his last, with place ViridianCity_Gym. The Pokemon League is one story step, CHAMPION, whichever of the Elite Four or the Champion was asked for, and it sees to every badge, Victory Road and the training first. TEAM is only the training. It takes hours of play, uses machines from the bag for good, and spends nearly all of the money on potions, so say all of that in the summary. When the Champion is beaten the program stops, since the game saves by itself in the ending. If no unbeaten Leader can be reached even then, say in cannot what is in the way, using the list of what blocks the player.

Money is limited: do not plan to spend more than there is.

If a plan failed because a trainer kept winning, the party is not strong enough: train the Pokemon that leads against them by several levels, somewhere it matches up well, and then fight again.

If only part of the request can be done, plan that part and use cannot for the rest. If the request is not something for this program at all, return no steps and say why in cannot. Never stretch a request into something it did not ask for.`;

const text = (value: unknown, limit = 60) => String(value ?? "").slice(0, limit);
const list = (value: unknown, limit: number) =>
  (Array.isArray(value) ? value.slice(0, limit) : []) as Record<string, unknown>[];

function describe(body: Record<string, unknown>): string {
  const party = list(body.party, 6);
  const places = list(body.places, 40);
  const maps = (Array.isArray(body.maps) ? body.maps : []).slice(0, 200).map((m) => text(m));
  const lines = [
    `The party (${party.length} of 6):`,
    ...party.map(
      (mon, i) =>
        `${i}. ${text(mon.name)}${mon.species && mon.species !== mon.name ? ` (a ${text(mon.species)})` : ""}, ` +
        `level ${Number(mon.level)}, ${Number(mon.hp)}/${Number(mon.maxHp)} HP` +
        (Array.isArray(mon.moves) && mon.moves.length ? `, knows ${mon.moves.slice(0, 4).map((m) => text(m)).join(", ")}` : "") +
        (mon.evs && typeof mon.evs === "object"
          ? `, EVs ${Object.entries(mon.evs as Record<string, unknown>).slice(0, 7).map(([k, v]) => `${text(k, 12)} ${Number(v)}`).join(" ")}`
          : "")
    ),
    "",
    `Standing in: ${text(body.at) || "somewhere unknown"}`,
    `Poke Balls: ${body.balls === null || body.balls === undefined ? "unknown" : Number(body.balls)}`,
    "",
  ];
  if (places.length) {
    lines.push(
      "Wild Pokemon that can be walked to, nearest first, with steps to get there and steps from there to a Pokemon Center:",
      ...places.map(
        (p) =>
          `- ${text(p.name)} (${Number(p.steps)} steps, Center ${Number(p.centre)}): ` +
          (Array.isArray(p.wild) && p.wild.length ? p.wild.slice(0, 12).map((w) => text(w)).join(", ") : "unknown")
      ),
      "",
      `Every place that can be walked to: ${maps.join(", ")}`
    );
    const badges = list(body.badges, 8);
    if (badges.length) {
      lines.push("", "Badges:", ...badges.map((b) =>
        `- ${text(b.name)}, from ${text(b.from)}: ` +
        (b.have ? "have it" : `not yet. ${b.reachable ? "Reachable now" : Array.isArray(b.after) && b.after.length ? `Reachable after ${b.after.slice(0, 30).map((a) => text(a)).join(", then ")}` : "Not reachable"}. ${text(b.leader)} has ${text(b.team, 200)}`)));
    }
    const lined = (title: string, rows: string[]) => { if (rows.length) lines.push("", title, ...rows); };
    lined(`In the bag, with ${Number(body.money ?? 0)} money:`, list(body.bag, 45).map((i) => `- ${text(i.name)} x${Number(i.count)}${i.usable ? " (usable)" : ""}`));
    lined("Items lying about or hidden that can be reached, nearest first:", list(body.pickups, 25).map((i) => `- ${text(i.name)}, ${text(i.place)} (${Number(i.steps)} steps)`));
    lined("Shops that can be reached, nearest first, with prices:", list(body.shops, 8).map((s) =>
      `- ${text(s.place)} (${Number(s.steps)} steps): ${(Array.isArray(s.sells) ? s.sells.slice(0, 20) : []).map((x) => text(x)).join(", ")}`));
    lined("Trainers not yet beaten who can be reached, nearest first:", list(body.trainers, 25).map((t) => `- ${text(t.name)}, ${text(t.place)} (${Number(t.steps)} steps): ${text(t.team, 160)}`));
    lined("Parts of the story it can do:", list(body.story, 40).map((g) => `- ${text(g.goal)}: ${text(g.what)}, which ${text(g.why, 100)}${g.done ? " (done already)" : ""}`));
    lined("What blocks the player from going further:", (Array.isArray(body.blocks) ? body.blocks.slice(0, 12) : []).map((b) => `- ${text(b, 160)}`));
  } else {
    lines.push("The maps for this game are not known, so go, heal and catch are not available.");
  }
  const failed = body.failed as Record<string, unknown> | undefined;
  if (failed) {
    lines.push(
      "",
      "This is a second attempt. The first plan got part of the way and then a step failed every time it was tried.",
      `Already done: ${text(failed.done, 400) || "nothing"}`,
      `The step that failed: ${text(failed.step, 200)}`,
      `What went wrong: ${text(failed.reason, 400)}`,
      "Plan only what is left, from how things stand now, and do it a different way. If there is no different way, return no steps and say so in cannot."
    );
  }
  lines.push("", `What the player asked for: ${text(body.prompt, 500)}`);
  return lines.join("\n");
}

async function makePlan(client: Anthropic, body: Record<string, unknown>) {
  const ask = () =>
    client.messages.parse({
      model: "claude-opus-5",
      max_tokens: 16000,
      system: PLAN_SYSTEM,
      output_config: { effort: "medium", format: zodOutputFormat(Plan) },
      messages: [{ role: "user", content: describe(body) }],
    });
  let plan = null;
  // The step names are described to the model rather than enforced on it, so a
  // reply can parse as JSON and still not be a plan. Once more, then say so.
  for (let attempt = 0; attempt < 2 && !plan; attempt++) {
    try {
      plan = (await ask()).parsed_output;
    } catch (error) {
      if (error instanceof Anthropic.APIError) throw error;
    }
  }
  if (!plan) return json({ error: "Could not turn that into something runnable" }, 422);
  return json({ plan });
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return json({ error: "POST only" }, 405);

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) {
    return json(
      {
        error:
          "This project has no ANTHROPIC_API_KEY set. Add it as a secret on the " +
          "gba-policy function and redeploy.",
      },
      501
    );
  }

  let body: { version?: number; prompt?: string; party?: unknown; places?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Expected a JSON body" }, 400);
  }

  const prompt = (body.prompt ?? "").toString().trim();
  if (!prompt) return json({ error: "Say what you want it to do" }, 400);
  if (prompt.length > 500) return json({ error: "That is longer than this needs" }, 400);

  const party = Array.isArray(body.party) ? body.party.slice(0, 6) : [];
  // Where it could go. The app works these out from the map data it carries,
  // because the model has no way to know which routes are next door to the
  // player -- and a grind spot chosen without that is chosen by vibes.
  const places = Array.isArray(body.places) ? body.places.slice(0, 24) : [];
  if (party.length === 0) {
    return json({ error: "No party was readable, so there is nothing to act on" }, 400);
  }

  try {
    const client = new Anthropic({ apiKey: key });
    if (body.version === 2) return await makePlan(client, body as Record<string, unknown>);
    const response = await client.messages.parse({
      model: "claude-opus-5",
      max_tokens: 16000,
      system: SYSTEM,
      // This used to be low effort, and the comment here said it was a short
      // mapping from a sentence onto a handful of parameters rather than a
      // problem that repays deliberation. That stopped being true when the
      // runtime learned to walk: choosing where to grind is a real judgement
      // about type matchups against a place's wild Pokemon and about how far
      // the walk to a Centre is, and it is the choice that decides whether a
      // run takes thirteen minutes or does not finish.
      output_config: { effort: "medium", format: zodOutputFormat(Policy) },
      messages: [
        {
          role: "user",
          content:
            `The party, in slot order:\n` +
            party
              .map(
                (mon: Record<string, unknown>, i: number) =>
                  `${i}. ${mon.name} — level ${mon.level}, ${mon.hp}/${mon.maxHp} HP`
              )
              .join("\n") +
            (places.length
              ? `\n\nPlaces with tall grass the player can walk to from where ` +
                `they are standing, nearest first. "centre" is how many map ` +
                `crossings from there to the nearest Pokemon Center:\n` +
                places
                  .map(
                    (p: Record<string, unknown>) =>
                      `- ${p.name} (${p.hops} away, centre ${p.centre})`
                  )
                  .join("\n")
              : `\n\nNo map data for this cartridge, so the run happens where ` +
                `the player is standing and there is no trip to a Centre.`) +
            `\n\nWhat the player asked for: ${prompt}`,
        },
      ],
    });

    // parsed_output is null when the model's object did not satisfy the
    // schema. Returning nothing is right: the alternative is handing the
    // runtime a half-formed policy to act on unattended.
    if (!response.parsed_output) {
      return json({ error: "Could not turn that into something runnable" }, 422);
    }
    return json({ policy: response.parsed_output });
  } catch (error) {
    // Whatever the API said, said plainly. A generic message here is the
    // difference between a fix and a guess.
    const detail = error instanceof Error ? error.message : String(error);
    const status = error instanceof Anthropic.APIError ? error.status ?? 502 : 502;
    return json({ error: detail }, status);
  }
});
