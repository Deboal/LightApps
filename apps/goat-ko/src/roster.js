// The legends. Every number here is a judgment made from the record, not an
// invention: height and weight are their listed playing measurements, and the
// 1–10 ratings follow from what each one was famous for.
//
//   pow  – how hard they hit        (weight, sport: a 325 lb center vs a 104 lb gymnast)
//   spd  – hand and foot speed      (sets how long their tells last, and your punch/dodge timing)
//   chin – how much they can absorb (and how readily they get up from a knockdown)
//   gas  – stamina                  (your punch meter; their pace late in the fight)
//   iq   – ring sense               (how often they switch guard, cover up, and counter you)
//
// Moves are thrown from a screen side ("L" or "R", or "LR" for either). The
// kinds decide how to avoid them:
//   jab      – dodge either way, or block
//   hook     – dodge AWAY from the side it comes from, or block
//   upper    – dodge either way; cannot be blocked
//   overhead – dodge either way; cannot be blocked
//   charge   – dodge either way; cannot be blocked
//   feint    – a tell that never lands (dodging it wastes your dodge)
//   taunt    – no attack at all: an opening, and it does something if you let it finish
//   combo    – a chain of the above with short tells between them

export const KIND = {
  jab: { tell: 620, dmg: 7, whiff: 560, strike: 120 },
  hook: { tell: 780, dmg: 11, whiff: 680, strike: 150 },
  upper: { tell: 920, dmg: 15, whiff: 900, strike: 150 },
  overhead: { tell: 1100, dmg: 20, whiff: 1150, strike: 170 },
  charge: { tell: 950, dmg: 18, whiff: 1000, strike: 150 },
  feint: { tell: 520, dmg: 0, whiff: 0, strike: 0 },
  taunt: { tell: 1500, dmg: 0, whiff: 0, strike: 0 },
};

const behind = (f) => f.o.hp < f.p.hp;

export const FIGHTERS = [
  {
    id: "ruth", name: "Babe Ruth", short: "RUTH", nick: "The Sultan of Swat", sport: "Baseball",
    ht: 74, wt: 235, pow: 9, spd: 3, chin: 7, gas: 3, iq: 5,
    look: { skin: "#f0c6a0", hair: "part", hairC: "#2b1d14", trunks: "#f4f1e8", trim: "#1c2841", pin: "#1c2841", num: "3", glove: "#b3202a", wide: true },
    star: "Called Shot", perk: { id: "called", name: "Called Shot", desc: "The first punch after every whiff hits twice as hard." },
    why: "235 lb of home-run swing. Huge power, a sturdy chin, and the stamina of a man who ate hot dogs between innings.",
    tip: "He points at the bleachers before the big swing. The swing comes from that side — slip the OTHER way, then unload. If he stops for a hot dog, don't let him finish it.",
    intro: "I'm gonna knock you clean outta the park, kid.", win: "Another one for the bleachers!", lose: "Somebody get me a hot dog...",
    moves: [
      { id: "jab", name: "Jab", kind: "jab", side: "LR", w: 3 },
      { id: "swing", name: "Big Swing", kind: "hook", side: "LR", w: 3, dmg: 13, tell: 900 },
      { id: "moon", name: "Moonshot", kind: "upper", side: "LR", w: 1.5, dmg: 17, tell: 1050 },
      { id: "called", name: "Called Shot", kind: "hook", side: "LR", w: 2, dmg: 22, tell: 1500, whiff: 1100, pose: "point", bubble: "CALLED SHOT!", cd: 9000, sig: true },
      { id: "hotdog", name: "Hot Dog", kind: "taunt", side: "C", w: 1.5, pose: "eat", effect: "heal", bubble: "*munch*", cond: (f) => f.o.hp < 75, cd: 12000 },
    ],
  },
  {
    id: "brady", name: "Tom Brady", short: "BRADY", nick: "The GOAT QB", sport: "Football",
    ht: 76, wt: 225, pow: 5, spd: 3, chin: 7, gas: 10, iq: 10,
    look: { skin: "#f2cfae", hair: "side", hairC: "#7a5a3a", trunks: "#0b2240", trim: "#c60c30", num: "12", glove: "#c60c30", chin: true },
    star: "Hail Mary", perk: { id: "comeback", name: "Comeback Kid", desc: "When you're behind on health, every punch hits 30% harder." },
    why: "Famously slow 40-yard dash, famously 23 seasons. Slow hands, bottomless stamina, and he reads you better than anyone.",
    tip: "Brady pump-fakes. If you dodge the first wind-up, you'll be standing in the wrong place for the real throw. Wait for him to actually let go.",
    intro: "I've been down 28–3 before. Don't get comfortable.", win: "That's another ring.", lose: "We'll get 'em next season.",
    moves: [
      { id: "slant", name: "Quick Slant", kind: "jab", side: "LR", w: 3 },
      { id: "out", name: "Out Route", kind: "hook", side: "LR", w: 2 },
      { id: "pump", name: "Pump Fake", kind: "feint", side: "LR", w: 1.5 },
      { id: "hail", name: "Hail Mary", kind: "overhead", side: "C", w: 2, dmg: 21, tell: 1150, fakes: 2, bubble: "HAIL MARY!", cd: 8000, sig: true },
      { id: "rings", name: "Count the Rings", kind: "taunt", side: "C", w: 1, pose: "rings", effect: "buff", bubble: "SEVEN.", cd: 14000 },
      { id: "drive", name: "Two-Minute Drill", kind: "combo", w: 1.2, chain: ["slant", "slant", "out"], cond: (f) => f.round >= 2 || behind(f), cd: 9000 },
    ],
  },
  {
    id: "gretzky", name: "Wayne Gretzky", short: "GRETZKY", nick: "The Great One", sport: "Hockey",
    ht: 72, wt: 185, pow: 4, spd: 8, chin: 5, gas: 8, iq: 10,
    look: { skin: "#f3d2b4", hair: "flow", hairC: "#b98d55", trunks: "#041e42", trim: "#ff4c00", num: "99", glove: "#ff4c00" },
    star: "Slapshot", perk: { id: "vision", name: "Vision", desc: "You see where every punch is going: arrows show the safe way to slip." },
    why: "Light for a hockey player and never a fighter — but he saw the play two moves ahead. Quick, smart, and fragile.",
    tip: "He doesn't hit hard, but he never stops passing. Short combos, and he covers up the moment you get greedy. Hit twice, then wait.",
    intro: "You miss a hundred percent of the punches you don't throw.", win: "Just skating to where the puck was going.", lose: "Good game, eh.",
    moves: [
      { id: "jab", name: "Jab", kind: "jab", side: "LR", w: 4, tell: 560 },
      { id: "wrist", name: "Wrist Shot", kind: "hook", side: "LR", w: 2 },
      { id: "slap", name: "Slapshot", kind: "hook", side: "LR", w: 1.6, dmg: 17, tell: 1250, pose: "windup", bubble: "SLAPSHOT!", cd: 8000, sig: true },
      { id: "rush", name: "Odd-Man Rush", kind: "combo", w: 1.6, chain: ["jab", "jab", "wrist"], cd: 6000 },
      { id: "deke", name: "Deke", kind: "feint", side: "LR", w: 1.2 },
    ],
  },
  {
    id: "biles", name: "Simone Biles", short: "BILES", nick: "The GOAT of the Mat", sport: "Gymnastics",
    ht: 56, wt: 104, pow: 4, spd: 10, chin: 4, gas: 7, iq: 8,
    look: { skin: "#6e4529", hair: "pony", hairC: "#1a120c", trunks: "#3047c9", trim: "#e8e8ff", top: "#3047c9", sparkle: true, num: "", glove: "#ff3b6b" },
    star: "Yurchenko", perk: { id: "tiny", name: "Too Small to Hit", desc: "4'8\": blocking a jab or hook ducks it completely — no damage, and it opens them up." },
    why: "Pound-for-pound the strongest athlete here, but she's 104 lb. Blinding speed, tiny target, light chin.",
    tip: "She's tiny — punches to the head lose a lot of steam. Work the body. And when she flips, slip it: you can't block a landing.",
    intro: "I've landed harder things than you.", win: "Stuck it.", lose: "Fine. I'm still the most decorated one here.",
    moves: [
      { id: "jab", name: "Jab", kind: "jab", side: "LR", w: 3, dmg: 6 },
      { id: "vault", name: "Vault", kind: "upper", side: "LR", w: 2, dmg: 13 },
      { id: "flip", name: "The Biles", kind: "overhead", side: "C", w: 1.6, dmg: 17, tell: 1150, pose: "flip", bubble: "THE BILES!", cd: 8000, sig: true },
      { id: "floor", name: "Floor Routine", kind: "combo", w: 1.5, chain: ["jab", "jab", "vault"], cd: 7000 },
      { id: "stick", name: "Stick the Landing", kind: "taunt", side: "C", w: 0.8, pose: "vee", effect: "buff", bubble: "TA-DA!", cd: 14000 },
    ],
  },
  {
    id: "tiger", name: "Tiger Woods", short: "TIGER", nick: "Sunday Red", sport: "Golf",
    ht: 73, wt: 185, pow: 6, spd: 6, chin: 6, gas: 7, iq: 9,
    look: { skin: "#8a5a3b", hair: "cap", hairC: "#111111", cap: "#111111", trunks: "#1a1a1a", trim: "#d40000", num: "", glove: "#d40000" },
    star: "Sunday Drive", perk: { id: "sunday", name: "Sunday Red", desc: "Round 3 is Sunday: +35% punch power and a free star." },
    why: "The fittest golfer of his era, with the most famous closing instinct in sport. Average everything — until the final round.",
    tip: "FORE! means the big drive is coming up from low on the right — slip LEFT, and don't bother blocking. And watch out in round three — he puts on the red and gets mean.",
    intro: "I came here to win. Second is just the first loser.", win: "That's the tournament.", lose: "Just need to work on my short game.",
    moves: [
      { id: "jab", name: "Chip", kind: "jab", side: "LR", w: 3 },
      { id: "wood", name: "Fairway Wood", kind: "hook", side: "LR", w: 2.2 },
      { id: "fore", name: "FORE!", kind: "upper", side: "R", away: true, w: 1.8, dmg: 20, tell: 1150, pose: "golf", bubble: "FORE!", cd: 7000, sig: true },
      { id: "pump", name: "Fist Pump", kind: "taunt", side: "C", w: 1, pose: "fistpump", effect: "buff", bubble: "C'MON!", cond: (f) => f.o.landedRecent, cd: 9000 },
      { id: "back9", name: "Back Nine", kind: "combo", w: 1.4, chain: ["jab", "wood", "fore"], cond: (f) => f.round >= 2, cd: 10000 },
    ],
  },
  {
    id: "serena", name: "Serena Williams", short: "SERENA", nick: "The Queen of the Court", sport: "Tennis",
    ht: 69, wt: 155, pow: 7, spd: 7, chin: 8, gas: 8, iq: 8,
    look: { skin: "#5c3a24", hair: "puff", hairC: "#1a1a1a", trunks: "#e8338f", trim: "#ffffff", top: "#e8338f", num: "", glove: "#ffffff" },
    star: "Ace", perk: { id: "ace", name: "Ace", desc: "Counter-punches earn two stars instead of one." },
    why: "A 128 mph serve and the toughest mind in tennis. Strong, quick and durable — she hits like someone twice her size.",
    tip: "When she tosses one glove up, the serve is coming straight down — dodge, don't block. And her rallies go side to side: forehand, backhand, forehand.",
    intro: "I've returned faster than anything you've got.", win: "Game, set, match.", lose: "I'll be back. I always come back.",
    moves: [
      { id: "ret", name: "Return", kind: "jab", side: "LR", w: 3, tell: 560 },
      { id: "fore", name: "Forehand", kind: "hook", side: "R", w: 1.5, dmg: 12 },
      { id: "back", name: "Backhand", kind: "hook", side: "L", w: 1.5, dmg: 12 },
      { id: "ace", name: "Ace", kind: "overhead", side: "C", w: 1.6, dmg: 21, tell: 1000, strike: 110, pose: "serve", bubble: "ACE!", cd: 7000, sig: true },
      { id: "rally", name: "Rally", kind: "combo", w: 1.5, chain: ["fore", "back", "fore", "ret"], cd: 8000 },
      { id: "comeon", name: "Come On!", kind: "taunt", side: "C", w: 0.8, pose: "fistpump", effect: "buff", bubble: "COME ON!", cd: 12000 },
    ],
  },
  {
    id: "bolt", name: "Usain Bolt", short: "BOLT", nick: "Lightning", sport: "Sprinting",
    ht: 77, wt: 207, pow: 5, spd: 10, chin: 5, gas: 4, iq: 6,
    look: { skin: "#5a3a22", hair: "short", hairC: "#111111", trunks: "#ffd100", trim: "#009b3a", num: "", bolt: true, glove: "#009b3a" },
    star: "Lightning Bolt", perk: { id: "lightning", name: "9.58", desc: "Dodges recover 30% faster — slip and hit back before they reset." },
    why: "The fastest human ever timed — over 100 meters. Lightning hands and feet, a sprinter's lungs, and he's never taken a punch.",
    tip: "Fastest tells you'll see. But he's a sprinter: by round three he's sucking wind. And when he strikes the pose, that's your shot.",
    intro: "You can't hit what you can't catch.", win: "To di world!", lose: "Too much distance. I'm a 100 meter man.",
    moves: [
      { id: "jab", name: "Jab", kind: "jab", side: "LR", w: 4, tell: 600 },
      { id: "hook", name: "Hook", kind: "hook", side: "LR", w: 2 },
      { id: "958", name: "9.58", kind: "combo", w: 1.5, chain: ["jab", "jab", "jab", "jab", "hook"], bubble: "9.58!", cd: 9000, sig: true },
      { id: "pose", name: "To Di World", kind: "taunt", side: "C", w: 1.4, pose: "bolt", effect: "pace", bubble: "⚡", cd: 9000 },
      { id: "start", name: "False Start", kind: "feint", side: "LR", w: 1 },
    ],
  },
  {
    id: "shaq", name: "Shaquille O'Neal", short: "SHAQ", nick: "The Diesel", sport: "Basketball",
    ht: 85, wt: 325, pow: 10, spd: 4, chin: 10, gas: 5, iq: 5,
    look: { skin: "#4a2c1a", hair: "bald", hairC: "#111111", trunks: "#552583", trim: "#fdb927", num: "34", glove: "#fdb927", goatee: true },
    star: "Shaq Attack", perk: { id: "diesel", name: "Diesel", desc: "325 lb: blocked punches do nothing to you and cost you no stamina." },
    why: "7'1\", 325 lb. The most physically dominant player basketball has seen. Hits like a truck, can't be hurt, moves like one too.",
    tip: "Everything he throws is slow and everything he throws hurts. You can't block the dunk — slip it. And when he steps to the free-throw line... he's going to miss.",
    intro: "I'm the most dominant thing you'll ever see. Ask anybody.", win: "Can't stop the Diesel.", lose: "I'll just be on TV talkin' about it.",
    moves: [
      { id: "post", name: "Post Up", kind: "jab", side: "LR", w: 3, dmg: 9, tell: 700 },
      { id: "drop", name: "Drop Step", kind: "hook", side: "LR", w: 2.4, dmg: 15 },
      { id: "dunk", name: "Shaq Attack", kind: "overhead", side: "C", w: 1.6, dmg: 28, tell: 1250, pose: "dunk", bubble: "SHAQ ATTACK!", cd: 8000, sig: true },
      { id: "ft", name: "Free Throw", kind: "taunt", side: "C", w: 1.2, pose: "freethrow", effect: "brick", bubble: "...BRICK.", cd: 11000 },
      { id: "diesel", name: "Diesel", kind: "combo", w: 1.2, chain: ["drop", "drop", "dunk"], cond: (f) => f.o.hp < 60, cd: 12000 },
    ],
  },
  {
    id: "bo", name: "Bo Jackson", short: "BO", nick: "Bo Knows", sport: "Football & Baseball",
    ht: 73, wt: 230, pow: 8, spd: 9, chin: 8, gas: 6, iq: 6,
    look: { skin: "#5a3820", hair: "short", hairC: "#111111", trunks: "#a5acaf", trim: "#111111", num: "34", glove: "#c0c6cc", eyeblack: true },
    star: "Bo Knows", perk: { id: "boknows", name: "Bo Knows", desc: "Your star punch can't be blocked, and you start every round with a star." },
    why: "A 4.12 forty at 230 lb, and an All-Star in two sports at once. Power and speed, both near the top of the scale.",
    tip: "Bo's the whole package: fast AND heavy. When he drops his shoulder, that's the Tecmo Run — nothing blocks it, so get out of the way. He snaps a bat when he's showing off. Make him pay.",
    intro: "Bo knows boxing.", win: "Bo knows.", lose: "Bo knows... this one.",
    moves: [
      { id: "jab", name: "Stiff Jab", kind: "jab", side: "LR", w: 3, dmg: 8, tell: 560 },
      { id: "arm", name: "Stiff Arm", kind: "hook", side: "LR", w: 2.2, dmg: 14 },
      { id: "run", name: "Tecmo Run", kind: "charge", side: "C", w: 1.6, dmg: 24, tell: 900, pose: "charge", bubble: "TECMO RUN!", cd: 7000, sig: true },
      { id: "bat", name: "Bat Snap", kind: "taunt", side: "C", w: 1, pose: "snap", effect: "buff", bubble: "*SNAP*", cd: 12000 },
      { id: "knows", name: "Two Sports", kind: "combo", w: 1.4, chain: ["jab", "arm", "jab", "run"], cond: (f) => f.round >= 2, cd: 10000 },
      { id: "upper", name: "Uppercut", kind: "upper", side: "LR", w: 1.4 },
    ],
  },
  {
    id: "jordan", name: "Michael Jordan", short: "JORDAN", nick: "His Airness", sport: "Basketball",
    ht: 78, wt: 216, pow: 7, spd: 9, chin: 8, gas: 9, iq: 10,
    look: { skin: "#6b4226", hair: "bald", hairC: "#111111", trunks: "#ce1141", trim: "#111111", num: "23", glove: "#111111", tongue: true },
    star: "Air Jordan", perk: { id: "clutch", name: "Clutch", desc: "In the last 30 seconds of every round, punches hit 50% harder and counters earn an extra star." },
    why: "6'6\" with a 6'11\" wingspan, elite hands and feet, and the most competitive man who ever lived. Nothing is a weakness.",
    tip: "The crossover starts on one side and finishes on the other — wait for it to switch before you slip. When he goes airborne, he's coming down hard. And the shrug? That's him daring you.",
    intro: "...and I took that personally.", win: "Six for six.", lose: "I'll be back. Ask anyone what happens next.",
    moves: [
      { id: "jab", name: "Jab", kind: "jab", side: "LR", w: 3, tell: 540 },
      { id: "cross", name: "Crossover", kind: "hook", side: "LR", w: 2.4, dmg: 13, tell: 950, switchAt: 0.5, bubble: null },
      { id: "fade", name: "Fadeaway", kind: "upper", side: "LR", w: 1.4, dmg: 16 },
      { id: "air", name: "Air Jordan", kind: "overhead", side: "C", w: 1.5, dmg: 26, tell: 1200, pose: "air", bubble: "AIR JORDAN!", cd: 8000, sig: true },
      { id: "shrug", name: "The Shrug", kind: "taunt", side: "C", w: 0.9, pose: "shrug", effect: "buff", bubble: "¯\\_(ツ)_/¯", cd: 12000 },
      { id: "flu", name: "Flu Game", kind: "combo", w: 1.6, chain: ["jab", "cross", "jab", "air"], cond: (f) => f.o.hp < 50 || f.round >= 3, cd: 10000 },
    ],
  },
  {
    id: "tyson", name: "Mike Tyson", short: "TYSON", nick: "Iron Mike", sport: "Boxing", secret: true,
    ht: 70, wt: 218, pow: 10, spd: 9, chin: 9, gas: 7, iq: 9,
    look: { skin: "#4e3220", hair: "short", hairC: "#0d0d0d", trunks: "#111111", trim: "#2b2b2b", num: "", glove: "#8e1b22", nosocks: true },
    star: "Kid Dynamite", perk: { id: "peekaboo", name: "Peek-a-Boo", desc: "Your guard is so tight that blocking stops uppercuts too." },
    why: "The only actual boxer here, and the youngest heavyweight champion ever. Short for a heavyweight, so he works inside: head moving, hands high, then body hook, uppercut, lights out. Every rating is near the top.",
    tip: "He keeps both gloves up and slips your punches; don't punch the gloves. His combo goes to the body, then the uppercut comes straight up: the hooks can be blocked, but slip the uppercut. When he crouches low, the leaping hook is coming. Move away from that side. You'll need every star you can get.",
    intro: "Everybody has a plan until they get punched in the mouth.", win: "Baddest man on the planet.", lose: "...Respect. You earned that one.",
    moves: [
      { id: "jab", name: "Jab", kind: "jab", side: "LR", w: 1.6, tell: 520, dmg: 8 },
      { id: "body", name: "Body Hook", kind: "hook", side: "LR", w: 2.6, dmg: 13, tell: 720 },
      { id: "upper", name: "Uppercut", kind: "upper", side: "LR", w: 1.8, dmg: 18, tell: 820 },
      { id: "weave", name: "Bob & Weave", kind: "feint", side: "LR", w: 1.6 },
      { id: "leap", name: "Leaping Hook", kind: "hook", side: "LR", w: 1.5, dmg: 24, tell: 1000, whiff: 1050, pose: "crouch", bubble: "!!", cd: 7000, sig: true },
      { id: "combo", name: "Iron Combo", kind: "combo", w: 2, chain: ["body", "body", "upper"], cd: 6500 },
      { id: "stare", name: "Stare Down", kind: "taunt", side: "C", w: 0.7, pose: "stare", effect: "buff", bubble: "...", cd: 15000 },
    ],
  },
];

export const BY_ID = Object.fromEntries(FIGHTERS.map((f) => [f.id, f]));

// The ladder, easiest to hardest. Your own fighter is skipped, and the last
// one left is the title fight.
export const ORDER = ["ruth", "brady", "gretzky", "biles", "tiger", "serena", "bolt", "shaq", "bo", "jordan"];

export const ladderFor = (meId) => ORDER.filter((id) => id !== meId);

// Not on the ladder: unlocked by winning the title, playable once beaten.
export const SECRET = "tyson";
export const SECRET_RANK = 9;

export const CIRCUITS = [
  { name: "Rookie Circuit", from: 0, to: 2 },
  { name: "All-Star Circuit", from: 3, to: 5 },
  { name: "Hall of Fame Circuit", from: 6, to: 7 },
  { name: "G.O.A.T. Title", from: 8, to: 8 },
];

export const fmtHt = (inches) => `${Math.floor(inches / 12)}'${inches % 12}"`;
