// How well a meal option answers what the coach asked for in "Favorite foods / requests" (meal audit v3, N3: the best three of five were picked by
// macro distance alone, so a "chicken" request showed shrimp and a Thai request showed black-bean bowls). The request is read as a few groups
// ("loves Mexican food, chicken" -> Mexican, chicken); an option answers a group when the group's word, or a food typical of the cuisine it
// names, is in the option's name or its ingredient lines. Nothing here is a safety check: it only orders options that already passed every check.

// Words in a request that name no food (how people phrase a request, the slot, generic diet words).
const NOT_A_FOOD = new Set(
  (
    "a an the and or of with for to in on at is are be he she they his her their him them it its client athlete kid kids friendly year years old " +
    "love loves loved like likes liked enjoy enjoys prefer prefers preferred want wants wanted favorite favorites favourite favourites fan big " +
    "really very lot lots more less some any much many few extra please only mostly usually always often also too " +
    "food foods meal meals dish dishes cuisine style type kind recipe recipes stuff thing things option options " +
    "breakfast lunch dinner snack snacks brunch supper dessert " +
    "quick quickly easy simple fast healthy clean light lighter heavy hearty filling high low protein carb carbs fat fats calorie calories macro macros " +
    "cook cooking cooked prep prepped minutes minute min mins hour hours time under over day days week weekly daily travel travels traveling travelling " +
    "need needs needed busy work office school home all anything everything"
  ).split(" ")
);
// Words that make a part of the request something NOT wanted ("no fish", "hates mushrooms", "allergic to peanuts"). Wrongly moving up a food the
// client ruled out is worse than missing a favourite, so a negation carries across commas and joins ("no pork, beef, or lamb", "allergic to
// shrimp, crab, lobster", "Food allergies (peanuts, shellfish)") until a part asks for a food again ("Dislikes: mushrooms, loves chicken") or the
// clause ends (. ; ! ? a new line, "but"). "except" and "anything but" start one ("loves all fish except tuna", "anything but fish").
const NEGATED =
  /\b(?:no|not|non|never|nothing|none|without|avoid\w*|hat(?:e|es|ed|ing)|dislik\w*|allerg\w*|intoleran\w*|sensitiv\w*|skip\w*|can'?t|cannot|won'?t|doesn'?t|don'?t|isn'?t|aren'?t|stay away|free of|not a fan|can'?t stand|won'?t eat|refus\w*|exclud\w*|zero|gets? sick from|keep it away from|minus)\b/i;
// A limit, not a food ruled out ("no more than 2 eggs", "not too sweet"): the part is left out and starts nothing.
const LIMIT = /\b(?:no|not)\s+(?:more|less|fewer)\s+than\b|\b(?:not|nothing)\s+(?:too|overly)\b/i;
// A describing word, not a food to avoid or want ("gluten free", "low carb", "high protein", "no-cook", "reduced sodium"): it never starts a
// negation, and a part that has one names nothing wanted.
const DESCRIPTOR = /\b[a-z]+[- ]free\b|\b(?:low|high|reduced)[- ][a-z]+|\bno-[a-z]+/gi;
// A cuisine food that is made with another food a request can rule out ("Allergic to peanuts, likes Thai": a satay is peanut).
const TERM_IMPLIES: Record<string, string[]> = { satay: ["peanut"], "pad thai": ["peanut"], "kung pao": ["peanut"], "peanut sauce": ["peanut"], "fish sauce": ["fish"] };
// A part that asks for a food (again): it ends a carried negation ("no fish, loves salmon").
const POSITIVE = /\b(?:loves?|loved|likes?|liked|enjoys?|enjoyed|prefers?|preferred|wants?|wanted|favou?rites?|craves?|craving|into)\b/i;

// A cuisine is answered by its name or a food typical of it.
const CUISINE_FOODS: Record<string, string[]> = {
  // Signature foods only (review fix, Dec 1): garlic, ginger, sesame, olive oil, lemon, lime, basil, coconut, cumin, oregano, paprika, cucumber,
  // mint, cilantro, "smoked" and "pulled" are in every kitchen, so a turkey burger with garlic was "Chinese" and a smoked-salmon bagel "BBQ".
  mexican: ["mexican", "taco", "burrito", "fajita", "salsa", "tortilla", "enchilada", "quesadilla", "black bean", "pinto", "chipotle", "jalapeno", "pico", "guacamole", "carnitas", "ancho", "southwest", "tex mex", "elote"],
  thai: ["thai", "curry", "lemongrass", "peanut sauce", "satay", "pad thai", "fish sauce", "galangal", "sriracha", "coconut curry"],
  asian: ["asian", "stir fry", "stir fried", "teriyaki", "bok choy", "thai", "korean", "japanese", "chinese", "curry", "coconut aminos", "rice noodle", "fried rice", "bibimbap", "bulgogi", "lemongrass", "miso", "sriracha", "gochujang", "edamame", "soy sauce", "tamari"],
  chinese: ["chinese", "stir fry", "stir fried", "bok choy", "fried rice", "hoisin", "szechuan", "kung pao", "lo mein", "soy sauce", "tamari"],
  japanese: ["japanese", "teriyaki", "miso", "sushi", "edamame", "soba", "udon", "ramen", "poke", "seaweed", "nori"],
  korean: ["korean", "bibimbap", "bulgogi", "gochujang", "kimchi"],
  vietnamese: ["vietnamese", "pho", "banh mi", "rice noodle", "lemongrass", "fish sauce"],
  indian: ["indian", "curry", "masala", "tikka", "tandoori", "dal", "dahl", "garam", "turmeric", "chickpea", "basmati", "paneer", "korma", "biryani"],
  italian: ["italian", "pasta", "spaghetti", "penne", "marinara", "pesto", "parmesan", "tomato sauce", "risotto", "bolognese", "caprese", "meatball", "lasagna", "zucchini noodle", "polenta", "gnocchi"],
  mediterranean: ["mediterranean", "greek", "feta", "tzatziki", "hummus", "pita", "falafel", "chickpea", "kalamata"],
  greek: ["greek", "feta", "tzatziki", "gyro", "souvlaki", "pita", "kalamata"],
  "middle eastern": ["middle eastern", "hummus", "falafel", "tahini", "shawarma", "za atar", "zaatar", "pita", "tabbouleh", "chickpea"],
  cajun: ["cajun", "creole", "blackened", "andouille", "jambalaya", "gumbo"],
  bbq: ["bbq", "barbecue", "barbeque", "brisket"],
  spicy: ["spicy", "chili", "chile", "jalapeno", "sriracha", "chipotle", "cayenne", "hot sauce", "gochujang", "harissa", "red pepper flakes", "buffalo", "habanero"],
};
const CUISINE_ALIASES: Record<string, string> = {
  "tex mex": "mexican", texmex: "mexican", southwest: "mexican", southwestern: "mexican", latin: "mexican",
  barbecue: "bbq", barbeque: "bbq", "middle east": "middle eastern", "mid eastern": "middle eastern",
};

const norm = (text: string) =>
  ` ${text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;

// One word or phrase as written in a request, plural or not ("tacos" finds "taco", "berries" finds "berry").
const KEEP_IES: Record<string, string> = { fries: "fries", cookies: "cookie", brownies: "brownie", smoothies: "smoothie", veggies: "veggie", calories: "calorie", pies: "pie", movies: "movie" };
function singular(word: string): string {
  if (word in KEEP_IES) return KEEP_IES[word];
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && /(?:o|ch|sh|x|s)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}
function phraseRe(phrase: string): RegExp {
  const words = phrase.split(" ").filter(Boolean);
  const last = singular(words[words.length - 1]);
  const lastRe = last === "fries" ? "fries" : last.endsWith("y") && last.length > 3 ? `${last.slice(0, -1)}(?:y|ies)` : `${last}(?:e?s)?`;
  return new RegExp(` ${[...words.slice(0, -1), lastRe].join(" ")} `);
}

// What a request asks for: the groups, each a list of words or phrases any one of which answers it (empty when the request names no food), and
// the foods it rules out, as written ("red meat", "fish sauce", "tree nuts"), which an option must not name to answer anything (requestFit).
export type RequestGroups = { groups: string[][]; avoid: string[] };
const NEGATED_ALL = new RegExp(NEGATED.source, "gi");
// Words around a negation that name no food ("stay away from", "doesn't eat", "no cheese please").
const AVOID_FILLER = new Set(["from", "away", "keep", "stay", "sick", "gets", "get", "the", "this", "that", "them", "any", "all", "fan", "stand", "eat", "eats", "than", "too", "please"]);
// A word that is no food on its own ("no red meat" rules out red meat, not red peppers; "not too sweet" is not sweet potatoes).
const NOT_ALONE = new Set(["red", "white", "green", "black", "brown", "yellow", "sweet", "sour", "salty", "savory", "bitter", "sauce", "bar", "more", "less", "bake", "baked", "raw", "plain"]);
export function requestGroupsOf(request: string | null | undefined): RequestGroups {
  const groups: string[][] = [];
  const avoid = new Set<string>();
  if (!request) return { groups, avoid: [] };
  // The food a negated part rules out, as one phrase: its words without the negation and the filler ("allergic to tree nuts" -> "tree nut").
  const avoidPart = (part: string) => {
    const words = norm(part.replace(NEGATED_ALL, " ")).trim().split(" ").filter((w) => w.length >= 3 && !/^\d/.test(w) && !NOT_A_FOOD.has(w) && !AVOID_FILLER.has(w));
    if (words.length === 0 || (words.length === 1 && NOT_ALONE.has(words[0]))) return;
    words[words.length - 1] = singular(words[words.length - 1]);
    avoid.add(words.join(" "));
  };
  const text = request
    .slice(0, 2000)
    .normalize("NFKD")
    .replace(/\b(?:anything|everything|all)\s+but\b/gi, " except ")
    .replace(/\bexcept(?:\s+for)?\b/gi, "; no ")
    .replace(/\bbut\b/gi, ";");
  for (const clause of text.split(/[.;!?\n]+/)) {
    let negated = false;
    // Commas, a colon ("Allergies: peanuts"), brackets ("Food allergies (peanuts, shellfish)"), "/" and and / & / + / or joins.
    for (const raw of clause.split(/[,:()]|\/|\s+(?:and|&|\+|or)\s+/i)) {
      if (!raw.trim() || LIMIT.test(raw)) continue;
      const described = DESCRIPTOR.test(raw);
      DESCRIPTOR.lastIndex = 0;
      const part = raw.replace(DESCRIPTOR, " ");
      if (NEGATED.test(part)) negated = true;
      else if (POSITIVE.test(part)) negated = false;
      if (negated) {
        avoidPart(part);
        continue;
      }
      if (described) continue;
      const t = norm(part).trim();
      if (t) groups.push(...groupsOfPart(t));
    }
  }
  // A term that names, or is made with, a ruled-out food answers nothing ("fish sauce" or "satay" for a client with no fish or no peanuts).
  const ruledOut = [...avoid];
  const names = (term: string, food: string) => phraseRe(food).test(` ${term} `);
  const named = (term: string) => ruledOut.some((food) => names(term, food)) || (TERM_IMPLIES[term] ?? []).some((f) => avoid.has(f));
  const implied = Object.keys(TERM_IMPLIES).filter((term) => TERM_IMPLIES[term].some((f) => avoid.has(f)));
  return {
    groups: groups.map((g) => g.filter((term) => !named(term))).filter((g) => g.length > 0),
    avoid: [...new Set([...ruledOut, ...implied])],
  };
}

// A cuisine word that names a food, not the cuisine ("Greek yogurt", "Italian dressing", "Mexican rice").
const CUISINE_FOOD_AFTER = "(?!yogurt |cheese |sausage |dressing |seasoning |rice |basil |fries |toast )";

// The groups of one part of a request.
function groupsOfPart(text: string): string[][] {
  const groups: string[][] = [];
  // Every cuisine named in the part ("loves Mexican food", "Thai Mexican", "anything spicy"); the part's other food words are a group of their
  // own ("bbq chicken": BBQ, and chicken).
  let rest = ` ${text} `;
  const seen = new Set<string>();
  for (const name of [...Object.keys(CUISINE_ALIASES), ...Object.keys(CUISINE_FOODS)]) {
    const re = new RegExp(` ${name} ${CUISINE_FOOD_AFTER}`);
    if (re.test(rest)) {
      const cuisine = CUISINE_ALIASES[name] ?? name;
      if (!seen.has(cuisine)) groups.push(CUISINE_FOODS[cuisine]);
      seen.add(cuisine);
      rest = rest.replace(new RegExp(` ${name} `), " ");
    }
  }
  const words = rest.trim().split(" ").filter((w) => w.length >= 3 && !/^\d/.test(w) && !NOT_A_FOOD.has(w));
  if (words.length === 0) return groups;
  // The food as written ("stir fry", "sweet potato"), or any one of its words when the whole phrase is not there.
  groups.push(words.length > 1 ? [words.join(" "), ...words] : words);
  return groups;
}

// How many of the request's groups an option answers (0 when the request names no food, or when the option names a food the request rules out:
// "no fish, loves Thai" and a Thai salad with fish sauce).
export function requestFit(option: { recipeName?: string; ingredients?: (string | { rawLine: string })[] }, request: RequestGroups): number {
  if (request.groups.length === 0) return 0;
  const text = norm([option.recipeName ?? "", ...(option.ingredients ?? []).map((l) => (typeof l === "string" ? l : l.rawLine))].join(" . "));
  if (request.avoid.some((food) => phraseRe(food).test(text))) return 0;
  return request.groups.filter((g) => g.some((term) => phraseRe(term).test(text))).length;
}
