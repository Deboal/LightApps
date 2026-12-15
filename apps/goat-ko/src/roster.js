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
  // ----- Prime Time: TV personalities and sport's great characters -----------
  // Same rules as everyone else: listed height and weight, ratings from what
  // they are known for. Each one's famous bit is a move with a real effect.
  {
    id: "bobross", name: "Bob Ross", short: "ROSS", nick: "The Joy of Punching", sport: "Painting (TV)", cat: "tv",
    ht: 74, wt: 180, pow: 3, spd: 4, chin: 6, gas: 8, iq: 6,
    look: { skin: "#f0c8a6", hair: "afro", hairC: "#7a4a26", beard: true, top: "#6d8fb8", shirt: true, trunks: "#3b4f6b", trim: "#c9d6e3", glove: "#ece6d4" },
    star: "Titanium Hwhite", perk: { id: "accident", name: "Happy Accidents", desc: "One punch in four that would hit you turns into a happy little accident: half damage." },
    why: "6'2\" and the gentlest man who ever had a TV show. He never raised his voice on air. He will not hit you hard. He will, however, paint.",
    tip: "If he stops to paint a happy little tree, he heals a lot. Don't let him finish. When he starts tapping the brush, that's the flurry: hold block until it's over.",
    intro: "We don't make mistakes. Just happy little accidents.", win: "And that's a happy little knockout.", lose: "That's okay. Everybody needs a friend.",
    moves: [
      { id: "dab", name: "Little Dab", kind: "jab", side: "LR", w: 3, dmg: 5, tell: 700 },
      { id: "fan", name: "Fan Brush", kind: "hook", side: "LR", w: 2, dmg: 8 },
      { id: "devil", name: "Beat the Devil Out of It", kind: "combo", w: 1.6, chain: ["dab", "dab", "dab", "dab", "dab", "dab"], bubble: "BEAT THE DEVIL OUT OF IT!", cd: 9000, sig: true },
      { id: "tree", name: "Happy Little Tree", kind: "taunt", side: "C", w: 1.6, pose: "paint", effect: "heal", heal: 15, tell: 1700, bubble: "a happy little tree…", cd: 8000 },
      { id: "mountain", name: "Big Ol' Mountain", kind: "overhead", side: "C", w: 1, dmg: 14, tell: 1300, bubble: "LET'S PUT A MOUNTAIN HERE", cd: 9000 },
    ],
  },
  {
    id: "judy", name: "Judge Judy", short: "JUDY", nick: "Her Honor", sport: "Courtroom (TV)", cat: "tv",
    ht: 61, wt: 105, pow: 3, spd: 6, chin: 5, gas: 7, iq: 10,
    look: { skin: "#f2cdb0", hair: "bob", hairC: "#8a4b2a", top: "#141414", robe: true, trunks: "#141414", trim: "#ffffff", glove: "#6b4423" },
    star: "Case Closed", perk: { id: "overruled", name: "Overruled", desc: "The first punch that would land on you each round is thrown out of court." },
    why: "5'1\" and decades on the bench taking apart people who thought they were smarter than her. Feather-light hands, perfect reads.",
    tip: "She covers up fast and counters if you punch her gloves. Be patient. The gavel comes straight down, so slip it. If she starts lecturing, interrupt her, or she'll fine you a star.",
    intro: "Beauty fades. Dumb is forever.", win: "Case dismissed.", lose: "I'll be filing an appeal.",
    moves: [
      { id: "point", name: "Point of Order", kind: "jab", side: "LR", w: 3, dmg: 5 },
      { id: "obj", name: "Objection!", kind: "hook", side: "LR", w: 2, dmg: 8 },
      { id: "gavel", name: "ORDER!", kind: "overhead", side: "C", w: 1.5, dmg: 15, tell: 1100, pose: "gavel", bubble: "ORDER IN THE COURT!", cd: 8000, sig: true },
      { id: "lecture", name: "Lecture", kind: "taunt", side: "C", w: 1.4, pose: "lecture", effect: "shake", bubble: "I'M SPEAKING!", cd: 9000 },
      { id: "closed", name: "Case Closed", kind: "combo", w: 1, chain: ["point", "point", "gavel"], cond: (f) => f.round >= 2, cd: 10000 },
    ],
  },
  {
    id: "chestnut", name: "Joey Chestnut", short: "CHESTNUT", nick: "Jaws", sport: "Competitive Eating", cat: "tv",
    ht: 71, wt: 230, pow: 6, spd: 6, chin: 8, gas: 10, iq: 6,
    look: { skin: "#f0c8a6", hair: "short", hairC: "#3b2a1e", stubble: true, trunks: "#e8b000", trim: "#c8102e", glove: "#c8102e" },
    star: "Dunk the Bun", perk: { id: "bottomless", name: "Bottomless", desc: "Your gas never runs out. You can always throw a punch." },
    why: "5'11\", 230 lb, the most decorated competitive eater ever: 76 hot dogs in ten minutes. Ordinary in the ring until he eats, which he does faster than anyone alive.",
    tip: "If he starts eating, he heals, and fast. Babe Ruth's hot dog was a snack; this is a buffet. Punish it right away. The bun dunk comes straight down.",
    intro: "Seventy-six hot dogs in ten minutes. You're an appetizer.", win: "Still hungry.", lose: "Need… antacid.",
    moves: [
      { id: "jab", name: "Jab", kind: "jab", side: "LR", w: 3 },
      { id: "hook", name: "Hook", kind: "hook", side: "LR", w: 2, dmg: 11 },
      { id: "dunk", name: "Dunk the Bun", kind: "overhead", side: "C", w: 1.5, dmg: 18, pose: "dunk", bubble: "DUNK THE BUN!", cd: 8000, sig: true },
      { id: "eat", name: "Speed Eat", kind: "taunt", side: "C", w: 1.8, pose: "eat", effect: "heal", heal: 20, tell: 1700, bubble: "*nom nom nom nom*", cd: 9000 },
      { id: "chug", name: "Chew & Chug", kind: "combo", w: 1.2, chain: ["jab", "jab", "hook"], cd: 7000 },
    ],
  },
  {
    id: "fieri", name: "Guy Fieri", short: "FIERI", nick: "The Mayor of Flavortown", sport: "Food TV", cat: "tv",
    ht: 70, wt: 230, pow: 7, spd: 5, chin: 7, gas: 6, iq: 5,
    look: { skin: "#f0c09a", hair: "spiky", hairC: "#f6e7a3", goatee: true, goateeC: "#8a6a3a", top: "#151515", flames: true, shirt: true, trunks: "#151515", trim: "#ff7a00", glove: "#ff6a00" },
    star: "Donkey Sauce", perk: { id: "flavortown", name: "Flavortown", desc: "Every star punch that lands heals you 10." },
    why: "5'10\", 230 lb of frosted tips and flame shirts. Sturdy and loud, fuelled entirely by diner food. Not quick.",
    tip: "Big, slow, and loves to show off. When he squeezes the donkey sauce, that's your opening. When the flames come out, that's the Flavortown Express. You can't block it, so get out of the way.",
    intro: "We're ridin' the bus to Flavortown, and you're on the menu!", win: "That's MONEY!", lose: "Off the hook… and onto the floor.",
    moves: [
      { id: "taste", name: "Taste Test", kind: "jab", side: "LR", w: 3 },
      { id: "ddd", name: "Triple D", kind: "hook", side: "LR", w: 2, dmg: 12 },
      { id: "express", name: "Flavortown Express", kind: "charge", side: "C", w: 1.6, dmg: 20, tell: 1000, pose: "charge", bubble: "FLAVORTOWN!", cd: 8000, sig: true },
      { id: "sauce", name: "Donkey Sauce", kind: "taunt", side: "C", w: 1.3, pose: "sauce", effect: "buff", bubble: "DONKEY SAUCE!", cd: 10000 },
      { id: "dives", name: "Diners, Drive-ins & Dives", kind: "combo", w: 1.2, chain: ["taste", "ddd", "ddd"], cd: 9000 },
    ],
  },
  {
    id: "flav", name: "Flavor Flav", short: "FLAV", nick: "Hype Man", sport: "Hype (TV)", cat: "tv",
    ht: 67, wt: 140, pow: 3, spd: 9, chin: 4, gas: 6, iq: 6,
    look: { skin: "#4a2c1a", hair: "short", hairC: "#111111", shades: true, clock: true, trunks: "#e53935", trim: "#ffd23f", glove: "#ffd23f" },
    star: "Yeah Boyyy", perk: { id: "yeahboy", name: "YEAH BOYYY", desc: "Every star you earn also gives you 4 gas back." },
    why: "5'7\" and maybe 140 lb with the clock on. A hype man: lightning hands, light punches, and he never stops talking.",
    tip: "Fast and only sort of dangerous. Watch the clock: when he asks what time it is, he winds the round clock back, so hit him first. His hype flurries go side to side.",
    intro: "YEEEAAAHH BOYYY! What time is it? It's YOUR bedtime!", win: "Flavor Flaaav! Yeah boy!", lose: "Time out! TIME OUT!",
    moves: [
      { id: "jab", name: "Jab", kind: "jab", side: "LR", w: 4, dmg: 5, tell: 560 },
      { id: "hook", name: "Hook", kind: "hook", side: "LR", w: 2, dmg: 8 },
      { id: "hype", name: "Hype Man", kind: "combo", w: 1.6, chain: ["jab", "jab", "jab", "hook"], bubble: "YEAH BOYYY!", cd: 7000, sig: true },
      { id: "time", name: "What Time Is It?", kind: "taunt", side: "C", w: 1.2, pose: "clock", effect: "clock", bubble: "WHAT TIME IS IT?!", cd: 12000 },
      { id: "fake", name: "Stutter Step", kind: "feint", side: "LR", w: 1 },
    ],
  },
  {
    id: "ramsay", name: "Gordon Ramsay", short: "RAMSAY", nick: "Hell's Chef", sport: "Cooking (TV)", cat: "tv",
    ht: 74, wt: 200, pow: 6, spd: 7, chin: 6, gas: 9, iq: 8,
    look: { skin: "#f1c09a", hair: "side", hairC: "#d9b26a", top: "#f7f7f2", chef: true, shirt: true, trunks: "#222222", trim: "#c8102e", glove: "#9aa3ad" },
    star: "Lamb Sauce", perk: { id: "yeschef", name: "Yes, Chef!", desc: "Your counter-punches stun twice as long." },
    why: "6'2\", a marathon and Ironman finisher who has yelled at people professionally for twenty years. Quick hands, endless stamina, zero patience.",
    tip: "When he screams IT'S RAW, punch him in the mouth. Let him finish the rant and you lose a star and your wind. The frying pan comes straight down, so slip it.",
    intro: "Look at that stance. It's RAAAW!", win: "Done. Perfectly cooked.", lose: "…Finally. Some good food.",
    moves: [
      { id: "chop", name: "Quick Chop", kind: "jab", side: "LR", w: 3, tell: 560 },
      { id: "jul", name: "Julienne", kind: "hook", side: "LR", w: 2, dmg: 11 },
      { id: "raw", name: "IT'S RAW!", kind: "taunt", side: "C", w: 1.6, pose: "rant", effect: "shake", bubble: "IT'S RAAAW!!", cd: 8000 },
      { id: "pan", name: "Frying Pan", kind: "overhead", side: "C", w: 1.5, dmg: 19, tell: 1050, pose: "pan", bubble: "SERVICE!", cd: 8000, sig: true },
      { id: "rush", name: "Dinner Rush", kind: "combo", w: 1.4, chain: ["chop", "jul", "chop", "jul"], cd: 8000 },
    ],
  },
  {
    id: "konishiki", name: "Konishiki", short: "KONISHIKI", nick: "The Dump Truck", sport: "Sumo", cat: "sports",
    ht: 73, wt: 630, pow: 10, spd: 2, chin: 10, gas: 2, iq: 4,
    look: { skin: "#b9875f", hair: "topknot", hairC: "#111111", trunks: "#3b2a6b", trim: "#3b2a6b", mawashi: true, glove: "#efe8d6", nosocks: true },
    star: "Hakkeyoi!", perk: { id: "sumo", name: "630 lb", desc: "You take 30% less damage, but your dodges are slow." },
    why: "6'1\" and 630 lb: the heaviest wrestler in sumo history, and the first foreign-born ozeki. Nothing he throws is fast. Everything he throws moves the ring.",
    tip: "The slowest tells in the game, and the heaviest hands. He tires fast: survive round one and he's yours. When he throws the salt he's getting his wind back. Don't let him.",
    intro: "Hakkeyoi! …That means 'get ready.'", win: "Oshidashi. Pushed out.", lose: "Time for chanko.",
    moves: [
      { id: "tsu", name: "Tsuppari", kind: "jab", side: "LR", w: 3, dmg: 11, tell: 780 },
      { id: "slap", name: "Big Slap", kind: "hook", side: "LR", w: 2, dmg: 15 },
      { id: "barrage", name: "Tsuppari Barrage", kind: "combo", w: 1.4, chain: ["tsu", "tsu", "tsu"], cd: 8000 },
      { id: "belly", name: "Belly Bump", kind: "charge", side: "C", w: 1.5, dmg: 30, tell: 1300, pose: "charge", bubble: "HAKKEYOI!", cd: 8000, sig: true },
      { id: "salt", name: "Salt Throw", kind: "taunt", side: "C", w: 1.2, pose: "salt", effect: "heal", heal: 12, bubble: "*purifies the ring*", cd: 11000 },
    ],
  },
  {
    id: "rodman", name: "Dennis Rodman", short: "RODMAN", nick: "The Worm", sport: "Basketball", cat: "sports",
    ht: 79, wt: 210, pow: 6, spd: 8, chin: 7, gas: 10, iq: 6, whiffMul: 0.8,
    look: { skin: "#5a3a22", hair: "short", hairC: "#39d353", hairCycle: ["#39d353", "#ff4fa3", "#3a7bff", "#ffd23f"], nosering: true, trunks: "#111111", trim: "#ce1141", num: "91", glove: "#ff4fa3" },
    star: "The Worm", perk: { id: "worm", name: "The Worm", desc: "You shake off getting hit 40% faster." },
    why: "6'7\", 210 lb, five rings and seven straight rebounding titles. A relentless motor, he rebounds off every miss, and his hair is a different color every round.",
    tip: "He bounces back off his own misses faster than anyone, so your window is short. Hit once and get out. When he dives, it's for a loose ball: slip it.",
    intro: "You can't out-hustle me. Nobody can.", win: "Rebound.", lose: "Whatever. I'm dyeing it pink.",
    moves: [
      { id: "jab", name: "Jab", kind: "jab", side: "LR", w: 3, tell: 580 },
      { id: "hook", name: "Hook", kind: "hook", side: "LR", w: 2, dmg: 11 },
      { id: "dive", name: "Loose Ball Dive", kind: "charge", side: "C", w: 1.5, dmg: 18, tell: 900, pose: "charge", bubble: "LOOSE BALL!", cd: 7000, sig: true },
      { id: "putback", name: "Putback", kind: "combo", w: 1.5, chain: ["jab", "hook", "jab"], cd: 6000 },
      { id: "flip", name: "Hair Flip", kind: "taunt", side: "C", w: 0.8, pose: "vee", effect: "pace", bubble: "*new color*", cd: 12000 },
    ],
  },
  {
    id: "mrt", name: "Mr. T", short: "MR. T", nick: "The Fool-Pitier", sport: "Bouncing (TV)", cat: "tv",
    ht: 70, wt: 230, pow: 9, spd: 6, chin: 9, gas: 7, iq: 5,
    look: { skin: "#4a2c1a", hair: "mohawk", hairC: "#111111", goatee: true, mustache: true, chains: true, trunks: "#4b5b2a", trim: "#ffd23f", glove: "#c8102e" },
    star: "Fool Stopper", perk: { id: "pity", name: "I Pity the Fool", desc: "Counter-punching a taunt does double damage." },
    why: "5'10\", 230 lb, a former bouncer and bodyguard who won 'America's Toughest Bouncer' twice. Heavy hands, a granite chin, and a lot of gold.",
    tip: "The gold chain swings like a hook, so slip away from the side it's on. He shouts before the big one. And he's proud: when he stops to pity you, hit him.",
    intro: "I pity the fool who steps in this ring!", win: "Quit your jibber-jabber.", lose: "…Treat your mother right.",
    moves: [
      { id: "jab", name: "Jibber Jabber", kind: "jab", side: "LR", w: 3, dmg: 8 },
      { id: "chain", name: "Gold Chain", kind: "hook", side: "LR", w: 2.4, dmg: 13 },
      { id: "upper", name: "Uppercut", kind: "upper", side: "LR", w: 1.4, dmg: 16 },
      { id: "fool", name: "Fool Stopper", kind: "hook", side: "LR", w: 1.5, dmg: 22, tell: 1300, pose: "windup", bubble: "FOOL!", cd: 8000, sig: true },
      { id: "pity", name: "I Pity the Fool", kind: "taunt", side: "C", w: 1.2, pose: "pity", effect: "buff", bubble: "I PITY THE FOOL!", cd: 10000 },
    ],
  },
  {
    id: "rock", name: "The Rock", short: "THE ROCK", nick: "The Most Electrifying", sport: "Wrestling", cat: "tv",
    ht: 77, wt: 260, pow: 9, spd: 6, chin: 9, gas: 7, iq: 7,
    look: { skin: "#a66a43", hair: "bald", hairC: "#111111", trunks: "#111111", trim: "#c9a227", glove: "#111111", tattoo: true },
    star: "Rock Bottom", perk: { id: "electric", name: "Electrifying", desc: "Three-star punches hit 50% harder." },
    why: "6'5\", 260 lb, a former Miami defensive lineman who became wrestling's biggest star. Massive, strong, and he cannot resist showing off.",
    tip: "The People's Elbow has the longest wind-up in the building. He has to run the ropes first. Wait, slip it, and punish him. When the eyebrow goes up, that's your shot.",
    intro: "Know your role.", win: "Just bring it.", lose: "The Rock… needs a minute.",
    moves: [
      { id: "jab", name: "Jab", kind: "jab", side: "LR", w: 3, dmg: 9 },
      { id: "hook", name: "Rock Hook", kind: "hook", side: "LR", w: 2, dmg: 14 },
      { id: "bottom", name: "Rock Bottom", kind: "upper", side: "LR", w: 1.4, dmg: 18 },
      { id: "elbow", name: "The People's Elbow", kind: "overhead", side: "C", w: 1.6, dmg: 30, tell: 2100, whiff: 1600, pose: "elbow", bubble: "THE PEOPLE'S ELBOW!", cd: 9000, sig: true },
      { id: "brow", name: "The Eyebrow", kind: "taunt", side: "C", w: 1.2, pose: "eyebrow", effect: "buff", bubble: "…", cd: 10000 },
    ],
  },
  {
    id: "exotic", name: "Joe Exotic", short: "JOE EXOTIC", nick: "The Tiger King", sport: "Big Cats (TV)", cat: "tv",
    ht: 70, wt: 190, pow: 6, spd: 5, chin: 6, gas: 5, iq: 4,
    look: { skin: "#eabf98", hair: "mullet", hairC: "#f3e2a0", mustache: true, mustacheC: "#9a7436", earring: true, top: "#e8892c", shirt: true, tiger: true, trunks: "#1a1a1a", trim: "#e8892c", glove: "#1a1a1a" },
    star: "Big Cat Pounce", perk: { id: "tigerking", name: "Tiger King", desc: "Every star punch brings a big cat with it: +35% damage and a longer daze." },
    why: "About 5'10\" and 190 lb, a bleached mullet, a rhinestone wardrobe and two hundred tigers. A showman first and a fighter a distant second.",
    tip: "He can't stop performing. The pounce is a big crouch and a lunge — slip it, never block it. When he starts singing, he's wide open, and he sings a lot.",
    intro: "Hey all you cool cats and kittens!", win: "That's how we do it in Oklahoma.", lose: "…I'm gonna need a sequel.",
    moves: [
      { id: "jab", name: "Jab", kind: "jab", side: "LR", w: 3, dmg: 7 },
      { id: "swipe", name: "Tiger Swipe", kind: "hook", side: "LR", w: 2.4, dmg: 12 },
      { id: "mullet", name: "Mullet Whip", kind: "feint", side: "LR", w: 1.4 },
      { id: "pounce", name: "Big Cat Pounce", kind: "charge", side: "C", w: 1.5, dmg: 21, tell: 1300, whiff: 1200, pose: "crouch", bubble: "ROAAAR!", cd: 8000, sig: true },
      { id: "tour", name: "Park Tour", kind: "combo", w: 1.2, chain: ["jab", "swipe", "swipe"], cd: 8000 },
      { id: "song", name: "Country Ballad", kind: "taunt", side: "C", w: 1.6, pose: "sing", effect: "heal", heal: 12, bubble: "♪ I saw a tiger… ♪", cd: 10000 },
      { id: "vote", name: "Vote Joe", kind: "taunt", side: "C", w: 0.9, pose: "fistpump", effect: "buff", bubble: "VOTE JOE!", cd: 14000 },
    ],
  },
  {
    id: "irwin", name: "Steve Irwin", short: "IRWIN", nick: "The Crocodile Hunter", sport: "Wildlife (TV)", cat: "tv",
    ht: 70, wt: 180, pow: 6, spd: 8, chin: 8, gas: 10, iq: 7,
    look: { skin: "#e2a77c", hair: "side", hairC: "#d8b56a", top: "#b8a174", shirt: true, khaki: true, trunks: "#9c8a5e", trim: "#6b5a36", glove: "#6b8e3a" },
    star: "Croc Jaws", perk: { id: "crikey", name: "Crikey!", desc: "Reflexes from wrangling crocs: every third clean dodge earns a star." },
    why: "5'10\", 180 lb, and spent a life jumping on crocodiles and catching snakes by hand. Reflexes like nobody else on this list, and an energy that never runs down.",
    tip: "Quick hands and he never tires, so you won't outlast him. The croc roll comes in fast and twisting — dodge each one the other way. When he yells 'Crikey!' he's admiring you, not watching you.",
    intro: "Crikey! Look at the size of this one!", win: "She's a beauty, mate.", lose: "Ah, she got me. Fair dinkum.",
    moves: [
      { id: "snake", name: "Snake Grab", kind: "jab", side: "LR", w: 3.2, dmg: 7, tell: 540 },
      { id: "wrestle", name: "Croc Wrestle", kind: "hook", side: "LR", w: 2.2, dmg: 12 },
      { id: "jump", name: "Jump the Croc", kind: "upper", side: "LR", w: 1.3, dmg: 15 },
      { id: "jaws", name: "Croc Jaws", kind: "overhead", side: "C", w: 1.4, dmg: 19, tell: 1100, bubble: "SNAP!", cd: 8000, sig: true },
      { id: "roll", name: "Croc Roll", kind: "combo", w: 1.4, chain: ["wrestle", "wrestle", "wrestle", "jump"], bubble: "CROC ROLL!", cd: 9000 },
      { id: "crikey", name: "Crikey!", kind: "taunt", side: "C", w: 1.1, pose: "crikey", effect: "buff", bubble: "CRIKEY!", cd: 11000 },
      { id: "beauty", name: "She's a Beauty", kind: "feint", side: "LR", w: 1 },
    ],
  },
];

export const BY_ID = Object.fromEntries(FIGHTERS.map((f) => [f.id, f]));

// The ladder, easiest to hardest. Your own fighter is skipped, and the last
// one left is the title fight.
export const ORDER = [
  "bobross", "ruth", "exotic", "judy", "chestnut", "brady", "fieri", "flav",
  "gretzky", "irwin", "ramsay", "biles", "konishiki", "tiger", "rodman", "serena",
  "mrt", "bolt", "rock", "shaq", "bo", "jordan",
];

export const ladderFor = (meId) => ORDER.filter((id) => id !== meId);

// Not on the ladder: unlocked by winning the title, playable once beaten.
export const SECRET = "tyson";
export const SECRET_RANK = 9;

// Split a ladder into three circuits and the title fight.
export function circuitsFor(n) {
  const body = n - 1, a = Math.ceil(body / 3), b = Math.ceil((body - a) / 2);
  return [
    { name: "Rookie Circuit", from: 0, to: a - 1 },
    { name: "Prime Time Circuit", from: a, to: a + b - 1 },
    { name: "Hall of Fame Circuit", from: a + b, to: body - 1 },
    { name: "G.O.A.T. Title", from: body, to: body },
  ];
}

// Difficulty 0 (first rung) … 8 (title fight), whatever the ladder length.
export const rankAt = (i, n) => (n <= 1 ? 8 : (i * 8) / (n - 1));

export const fmtHt = (inches) => `${Math.floor(inches / 12)}'${inches % 12}"`;
