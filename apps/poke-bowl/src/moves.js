// Signature moves: one per Pokémon, usable once a game, called with a play.
//
// Each is a canon move whose battle effect has an honest football reading, and
// a dozen effects cover all 151. Where canon already says it, the game agrees:
// Agility and Extreme Speed are about speed, Dig and Fly and Phantom Force make
// the user untouchable for a turn, Low Kick hits harder the heavier the target,
// Icy Wind and String Shot slow every foe, Rock Slide makes them flinch,
// Earthquake misses anything flying or levitating, Splash does nothing.

export const EFFECTS = {
  burst: { side: "any", text: "Its speed sharply rose! (+40% speed this play)" },
  escape: { side: "off", text: "Can't be touched: the first tackle on it misses." },
  aerial: { side: "off", text: "As QB: a perfect throw. As receiver: wins any jump ball, and the QB looks its way." },
  wall: { side: "off", text: "Every blocker holds 50% harder this play." },
  paralyze: { side: "def", text: "Whoever gets the ball is paralyzed: 45% slower for 2.5 s." },
  heavy: { side: "def", text: "Its tackles hit 60% harder and jar the ball loose 3× as often." },
  lowkick: { side: "def", text: "Its tackles hit harder the heavier the ball carrier, and jar the ball loose 3× as often." },
  quake: { side: "def", text: "Knocks every grounded opponent off balance at the snap (flying and levitating Pokémon are immune)." },
  slow: { side: "def", text: "Every opponent is 20% slower this play." },
  flinch: { side: "def", text: "The receivers and running back flinch at the snap." },
  toxic: { side: "def", text: "Whoever is tackled this play is badly poisoned: it loses a third of its stamina." },
  splash: { side: "any", text: "But nothing happened!" },
  transform: { side: "any", text: "Copies the stats and types of the strongest opponent on the field for this play." },
};

const M = (name, eff) => ({ name, eff });

// Iconic ones first; everything else follows from its type.
const BY_ID = {
  143: M("Body Slam", "heavy"),
  59: M("Extreme Speed", "burst"),
  149: M("Extreme Speed", "burst"),
  129: M("Splash", "splash"),
  132: M("Transform", "transform"),
  151: M("Transform", "transform"),
  150: M("Agility", "burst"),
  63: M("Teleport", "escape"), 64: M("Teleport", "escape"), 65: M("Teleport", "escape"),
  50: M("Dig", "escape"), 51: M("Dig", "escape"), 27: M("Dig", "escape"), 28: M("Dig", "escape"),
  23: M("Glare", "paralyze"), 24: M("Glare", "paralyze"),
  35: M("Sing", "paralyze"), 36: M("Sing", "paralyze"), 39: M("Sing", "paralyze"), 40: M("Sing", "paralyze"),
  76: M("Earthquake", "quake"),
  142: M("Rock Slide", "flinch"),
  130: M("Dragon Dance", "burst"),
};

const BY_TYPE = {
  normal: (p) => (p.spe >= 90 ? M("Quick Attack", "burst") : M("Body Slam", "heavy")),
  fire: () => M("Flame Charge", "burst"),
  water: () => M("Surf", "wall"),
  electric: () => M("Thunder Wave", "paralyze"),
  grass: () => M("Stun Spore", "paralyze"),
  ice: () => M("Icy Wind", "slow"),
  fighting: () => M("Low Kick", "lowkick"),
  poison: () => M("Toxic", "toxic"),
  ground: () => M("Earthquake", "quake"),
  flying: () => M("Fly", "aerial"),
  psychic: () => M("Agility", "burst"),
  bug: () => M("String Shot", "slow"),
  rock: () => M("Rock Slide", "flinch"),
  ghost: () => M("Phantom Force", "escape"),
  dragon: () => M("Dragon Dance", "burst"),
  fairy: () => M("Sing", "paralyze"),
  steel: () => M("Iron Defense", "wall"),
};

// Flying wins over a "plain" first type (Pidgey is Normal/Flying and should Fly),
// but not over one with its own identity (Charizard keeps fire, Gyarados water).
const PLAIN = new Set(["normal", "bug", "poison", "grass", "psychic"]);

const cache = new Map();
export function moveFor(p) {
  if (cache.has(p.id)) return cache.get(p.id);
  let m = BY_ID[p.id];
  if (!m && p.types.includes("flying") && (p.types[0] === "flying" || PLAIN.has(p.types[0]))) m = M("Fly", "aerial");
  if (!m) m = BY_TYPE[p.types[0]](p);
  const out = { ...m, side: EFFECTS[m.eff].side, text: EFFECTS[m.eff].text };
  cache.set(p.id, out);
  return out;
}

/** Can this move be used by a player on this side, with this call? */
export function fits(move, side, call) {
  if (move.side !== "any" && move.side !== side) return false;
  if (move.eff === "aerial" && !(call === "short" || call === "deep")) return false;
  if (move.eff === "wall" && !(call === "inside" || call === "outside")) return false;
  return true;
}

// Levitate in the games that had these, plus everything with wings.
export const LEVITATES = new Set([92, 93, 94, 109, 110]);
