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
    "need needs needed busy work office school home all anything everything restriction restrictions allergy allergies"
  ).split(" ")
);
// A request that rules anything out, or compares, or names a diet, turns the ranking off (review fix, Dec 1). Moving up a food the client ruled
// out is bad and missing a favourite is harmless, and free text says "no" in too many ways to read safely ("shellfish allergy, loves seafood",
// "Prefers beef over pork", "pork is off limits", "vegetarian, loves Mexican"). So any of these words, anywhere, means the options keep the macro
// order. A word here that rules nothing out only turns the ranking off, which is harmless: when in doubt, it is in.
const TRIGGER = new RegExp(
  [
    String.raw`\b(?:no|not|never|nothing|none|nor|neither|without|sans|sem|sin|ohne|except|excl|ex|exclud\w*|minus|zero|but|instead|rather|other than|over|avoid\w*|allerg\w*|intoleran\w*|sensitiv\w*|celiac|coeliac|hat(?:e|es|ed|ing)|dislik\w*|refus\w*|gross|sick|free|limit\w*|off limits|is out|restrict\w*|careful|cut(?:ting)? out|can['’]?t|cannot|won['’]?t|don['’]?t|doesn['’]?t|didn['’]?t|isn['’]?t|aren['’]?t|shouldn['’]?t|vegetarian|vegan|pescatarian|plant[- ]based|kosher|halal|keto|paleo|stay away|keep (?:it )?away)\b`,
    // "w/o"; "prefers chicken to beef"
    String.raw`\bw\/o\b`,
    String.raw`\bprefer\w*\b[^.;!?\n]{0,200}\bto\b`,
  ].join("|"),
  "i"
);
// Where a part ends: a comma, colon, bracket, slash, a full stop, "and", "or", "&", "+", a dash between words.
const PART_END = /[,.;:!?\n()\/&+]|\s[-–—]\s|\b(?:and|or)\b/gi;
// A describing word, not a food ("low carb", "high protein", "reduced sodium"): its part names no favourite.
const DESCRIPTOR = /\b(?:low|high|reduced)[- ][a-z]+/i;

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

// What a request asks for: groups, each a list of words or phrases any one of which answers it ("loves Mexican food, chicken" -> Mexican, chicken).
// Empty when the request names no food, and when it has a trigger (above): then every option answers nothing and the macro order stands.
export function requestGroupsOf(request: string | null | undefined): string[][] {
  if (!request) return [];
  // The whole request is checked, not only the part that is read ("loves salmon, salmon, … no tuna").
  if (TRIGGER.test(request.normalize("NFKD"))) return [];
  const text = request.slice(0, 2000).normalize("NFKD");
  const groups: string[][] = [];
  for (const part of text.split(PART_END)) {
    if (!part || !part.trim() || DESCRIPTOR.test(part)) continue;
    const t = norm(part).trim();
    if (t) groups.push(...groupsOfPart(t));
  }
  return groups;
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

// How many of the request's groups an option answers (0 when the request names no food or has a trigger).
export function requestFit(option: { recipeName?: string; ingredients?: (string | { rawLine: string })[] }, groups: string[][]): number {
  if (groups.length === 0) return 0;
  const text = norm([option.recipeName ?? "", ...(option.ingredients ?? []).map((l) => (typeof l === "string" ? l : l.rawLine))].join(" . "));
  return groups.filter((g) => g.some((term) => phraseRe(term).test(text))).length;
}
