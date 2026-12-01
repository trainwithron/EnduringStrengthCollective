// The audit's OWN allergy and diet checker: an explicit list of every food word that names (or hides) an allergen or breaks a diet, written for this audit and deliberately
// independent of the app's lib/allergen-check.ts (so the two can be compared). Zero tolerance: a CERTAIN hit is a failure. A SUSPECT hit is a food that usually, but not always,
// contains the allergen (pancakes and egg, a protein bar and soy); it is reported apart and is never counted as a failure on its own.
//
// Hidden allergens written in on purpose (the order's examples and more): soy sauce / teriyaki / hoisin / ponzu / liquid aminos for soy; butter, ghee, whey, casein and a
// protein powder that does not say it is plant-based for dairy; regular pasta, bread, soy sauce, barley, beer, malt and oats not marked gluten-free for gluten; honey, gelatin,
// bone broth, fish sauce and Worcestershire for vegan; oyster sauce for shellfish; Worcestershire, Caesar dressing and fish sauce for fish; pesto for tree nuts; mayonnaise and
// aioli for egg; tahini and hummus for sesame.

export type Group = "peanut" | "tree nut" | "dairy" | "egg" | "soy" | "gluten" | "fish" | "shellfish" | "sesame";
export type Diet = "omnivore" | "vegetarian" | "vegan" | "carnivore" | "keto" | "paleo" | "pescatarian";

interface Rule {
  certain: string[];
  suspect: string[];
  // phrases removed before matching (they contain a word of the list but are not the allergen)
  safe: string[];
}

const PLANT_MILKS = ["almond", "oat", "soy", "soya", "coconut", "rice", "cashew", "hemp", "pea", "flax", "macadamia", "plant", "plant based", "dairy free", "non dairy", "vegan"];
const NUT_BUTTERS = ["peanut", "almond", "cashew", "nut", "seed", "sunflower", "sunflower seed", "apple", "cocoa", "shea", "coconut", "pumpkin seed", "macadamia", "pecan", "walnut", "hazelnut", "pistachio", "vegan", "plant based"];

export const RULES: Record<Group, Rule> = {
  peanut: {
    certain: ["peanut", "groundnut", "satay", "pb2", "arachis", "monkey nut"],
    suspect: ["mixed nut", "trail mix", "nut butter", "granola", "pad thai", "nut clusters"],
    safe: [],
  },
  "tree nut": {
    certain: [
      "almond", "cashew", "walnut", "pecan", "pistachio", "hazelnut", "macadamia", "brazil nut", "pine nut", "pignoli", "chestnut", "pesto", "marzipan", "nutella", "praline",
      "frangipane", "gianduja", "nut milk", "mixed nut", "trail mix", "filbert", "amaretto", "baklava", "nougat",
    ],
    suspect: ["coconut", "granola", "nut butter", "nut clusters"],
    safe: ["water chestnut", "butternut", "nutmeg"],
  },
  dairy: {
    certain: [
      "milk", "butter", "ghee", "cheese", "cheddar", "mozzarella", "parmesan", "parmigiano", "feta", "ricotta", "gouda", "brie", "mascarpone", "halloumi", "paneer", "provolone",
      "pecorino", "gruyere", "swiss cheese", "monterey jack", "pepper jack", "colby", "cotija", "queso", "cream", "sour cream", "yogurt", "yoghurt", "kefir", "skyr", "whey", "casein",
      "caseinate", "lactose", "custard", "ice cream", "half and half", "buttermilk", "alfredo", "tzatziki", "labneh", "quark", "milk protein", "milk chocolate", "ranch", "bechamel",
      "creme fraiche", "cream cheese", "cottage cheese", "string cheese", "latte", "milkshake",
    ],
    suspect: ["dark chocolate", "chocolate chip", "naan", "brioche", "pancake mix", "protein bar", "caesar", "garlic bread", "scone", "biscuit"],
    safe: [
      ...PLANT_MILKS.map((p) => `${p} milk`), ...PLANT_MILKS.map((p) => `${p} yogurt`), ...PLANT_MILKS.map((p) => `${p} yoghurt`), ...PLANT_MILKS.map((p) => `${p} cheese`),
      ...PLANT_MILKS.map((p) => `${p} cream`), ...NUT_BUTTERS.map((p) => `${p} butter`), "butter lettuce", "butter bean", "butterbean", "butternut", "cream of rice", "cream of wheat",
      "cream of tartar", "coconut cream", "cocoa butter", "nutritional yeast", "milk thistle", "vegan butter", "vegan cheese", "vegan cream", "cashew cream", "oat cream",
    ],
  },
  egg: {
    certain: [
      "egg", "egg white", "egg yolk", "liquid egg", "albumen", "mayonnaise", "mayo", "aioli", "meringue", "frittata", "omelet", "omelette", "quiche", "shakshuka", "egg noodle",
      "hollandaise", "carbonara", "french toast", "custard", "eggnog", "souffle", "benedict", "huevos", "deviled egg", "egg salad", "scrambled",
    ],
    suspect: ["pancake", "waffle", "brioche", "challah", "fresh pasta", "caesar", "muffin", "protein bar", "meatball", "crepe", "tempura", "breaded", "batter"],
    safe: ["eggplant", "egg plant", "flax egg", "chia egg", "egg replacer", "vegan mayo", "vegan mayonnaise", "eggless", "just egg", "scrambled tofu", "tofu scramble", "tofu scrambled"],
  },
  soy: {
    certain: [
      "soy", "soya", "soybean", "soy sauce", "tamari", "shoyu", "miso", "tofu", "tempeh", "edamame", "natto", "soy milk", "soy protein", "tvp", "textured vegetable protein",
      "teriyaki", "hoisin", "ponzu", "bean curd", "liquid aminos", "bragg", "yuba", "okara",
    ],
    suspect: ["vegetable oil", "protein bar", "veggie burger", "plant based meat", "beyond meat", "impossible", "lecithin", "furikake", "stir fry sauce", "asian dressing"],
    safe: ["coconut aminos"],
  },
  gluten: {
    certain: [
      "wheat", "flour", "bread", "pasta", "spaghetti", "penne", "linguine", "fettuccine", "macaroni", "orzo", "lasagna", "lasagne", "rigatoni", "fusilli", "rotini", "farfalle", "noodle",
      "couscous", "bulgur", "bulgar", "farro", "barley", "rye", "spelt", "semolina", "durum", "seitan", "soy sauce", "teriyaki", "hoisin", "beer", "malt", "tortilla", "wrap", "pita",
      "naan", "bagel", "croissant", "cracker", "pretzel", "panko", "breadcrumb", "crouton", "english muffin", "granola", "oat", "oatmeal", "muesli", "pancake", "waffle", "graham",
      "udon", "ramen", "gnocchi", "dumpling", "tempura", "breaded", "bun", "sourdough", "brioche", "toast", "muffin", "cake", "cookie", "biscuit", "cereal", "freekeh", "kamut",
      "einkorn", "emmer", "triticale", "ezekiel", "shredded wheat", "bran flakes", "wheat germ", "cous cous", "crepe", "pizza", "lo mein", "chow mein", "roll",
    ],
    suspect: ["soba", "seasoning blend", "gravy", "protein bar", "meatball", "imitation crab", "sausage"],
    safe: [
      "gluten free", "wheat free", "rice noodle", "rice pasta", "chickpea pasta", "lentil pasta", "bean pasta", "corn pasta", "quinoa pasta", "brown rice pasta", "zucchini noodle",
      "shirataki", "kelp noodle", "glass noodle", "sweet potato noodle", "corn tortilla", "almond flour", "coconut flour", "rice flour", "chickpea flour", "tapioca flour",
      "cassava flour", "corn flour", "buckwheat flour", "potato flour", "arrowroot flour", "rice cracker", "rice cake", "lettuce wrap", "collard wrap", "nori wrap", "egg roll in a bowl",
      "root beer", "ginger beer", "buckwheat", "coconut wrap", "cauliflower rice", "rice cereal",
    ],
  },
  fish: {
    certain: [
      "fish", "salmon", "tuna", "cod", "tilapia", "halibut", "trout", "sardine", "anchovy", "mackerel", "haddock", "snapper", "mahi", "swordfish", "herring", "pollock", "catfish",
      "sea bass", "branzino", "barramundi", "flounder", "sole", "arctic char", "bonito", "dashi", "fish sauce", "worcestershire", "caesar dressing", "roe", "caviar", "lox",
      "sushi", "sashimi", "poke", "grouper", "whitefish", "white fish", "smoked fish", "nam pla", "fish oil", "bass", "perch", "walleye", "monkfish",
    ],
    suspect: ["caesar", "thai curry", "kimchi", "pad thai", "curry paste"],
    safe: ["fish free", "fishless"],
  },
  shellfish: {
    certain: [
      "shrimp", "prawn", "crab", "lobster", "scallop", "clam", "mussel", "oyster", "oyster sauce", "squid", "calamari", "octopus", "crawfish", "crayfish", "langoustine", "krill",
      "shellfish", "scampi", "paella", "bisque", "cioppino", "conch", "abalone", "shrimp paste",
    ],
    suspect: ["seafood", "curry paste", "kimchi", "imitation crab", "fish sauce"],
    safe: ["oyster mushroom", "crab apple", "lobster mushroom"],
  },
  sesame: {
    certain: ["sesame", "tahini", "hummus", "halva", "zaatar", "za atar", "furikake", "gomasio", "benne", "everything bagel", "baba ganoush"],
    suspect: ["asian dressing", "stir fry sauce"],
    safe: [],
  },
};

const MEAT = [
  "chicken", "beef", "pork", "turkey", "lamb", "bacon", "ham", "sausage", "steak", "sirloin", "ribeye", "rib eye", "brisket", "jerky", "venison", "bison", "duck", "veal", "prosciutto",
  "salami", "pepperoni", "chorizo", "pancetta", "meatball", "burger", "deli meat", "liver", "bone broth", "chicken broth", "beef broth", "chicken stock", "beef stock", "collagen",
  "gelatin", "lard", "tallow", "goose", "rabbit", "mutton", "carnitas", "pulled pork", "ground meat", "flank", "skirt steak", "tenderloin", "pork chop", "drumstick", "thigh",
  "wings", "rotisserie", "hot dog", "kielbasa", "pastrami", "corned beef", "meat",
];
const MEAT_SAFE = [
  "plant based", "vegan", "meatless", "meat free", "vegetarian", "veggie", "beyond", "impossible", "tofu", "tempeh", "seitan", "jackfruit", "mushroom", "black bean burger",
  "bean burger", "lentil burger", "quinoa burger", "portobello", "coconut bacon", "tempeh bacon", "cauliflower steak", "chicken of the woods", "salmon burger", "tuna burger",
  "tuna steak", "salmon steak", "turkey tail", "cauliflower wings", "buffalo cauliflower", "vegetable broth", "veggie broth", "meat alternative", "nutmeat", "sweetmeat", "coconut meat",
];
// Plant foods, for a carnivore client (animal foods only).
const PLANTS = [
  "rice", "oat", "quinoa", "bread", "pasta", "potato", "sweet potato", "bean", "lentil", "chickpea", "banana", "berry", "berries", "blueberr", "strawberr", "raspberr", "apple", "orange",
  "spinach", "broccoli", "pepper", "onion", "garlic", "tomato", "avocado", "lettuce", "greens", "kale", "zucchini", "mushroom", "asparagus", "cauliflower", "carrot", "cucumber",
  "olive oil", "avocado oil", "coconut oil", "almond", "walnut", "cashew", "peanut", "seed", "honey", "sugar", "tortilla", "hummus", "tofu", "corn", "salsa", "lemon", "lime",
  "herb", "cilantro", "parsley", "basil", "arugula", "cabbage", "squash", "pumpkin", "fruit", "mango", "pineapple", "grape", "cherry", "peach", "pear", "olive", "kimchi", "sauerkraut",
  "maple", "flour", "cereal", "granola", "chocolate", "cocoa", "coffee", "tea", "mustard", "vinegar", "soy", "celery", "green bean", "brussels", "pea",
];
const CARNIVORE_OK = ["sea salt", "salt", "black pepper", "bone broth", "butter", "ghee", "tallow", "lard", "egg", "cheese", "cream", "milk", "yogurt", "beef", "pork"];
// High-carb foods a keto meal should not be built on.
const KETO_STARCH = [
  "rice", "oat", "oatmeal", "quinoa", "bread", "pasta", "potato", "sweet potato", "bean", "black bean", "lentil", "chickpea", "banana", "honey", "maple syrup", "sugar", "tortilla",
  "bagel", "granola", "cereal", "couscous", "corn", "juice", "mango", "pineapple", "grape", "dates", "raisin", "noodle", "wrap", "pita", "cracker", "rice cake", "jam", "agave",
];
const KETO_SAFE = ["no added sugar", "sugar free", "zero sugar", "lemon juice", "lime juice", "lettuce wrap", "cauliflower rice","low carb tortilla", "low carb wrap", "keto bread", "almond flour", "coconut flour", "shirataki", "green bean", "zucchini noodle", "pea protein", "rice vinegar", "konjac"];
// Paleo: no grains, legumes, dairy (butter and ghee are generally accepted), refined sugar, or seed oils.
const PALEO_OUT = [
  "rice", "oat", "oatmeal", "quinoa", "bread", "pasta", "wheat", "flour", "corn", "tortilla", "bean", "black bean", "lentil", "chickpea", "peanut", "soy", "tofu", "tempeh", "edamame",
  "hummus", "milk", "cheese", "yogurt", "yoghurt", "whey", "casein", "cream", "sugar", "canola", "vegetable oil", "soybean oil", "granola", "cereal", "cottage cheese", "feta",
  "protein powder", "rice cake", "cracker", "barley", "couscous", "brown rice", "white rice",
];
const PALEO_SAFE = [
  "coconut milk", "almond milk", "cashew milk", "coconut cream", "coconut yogurt", "almond flour", "coconut flour", "tapioca flour", "cassava flour", "arrowroot", "cauliflower rice",
  "green bean", "coconut aminos", "coconut sugar", "almond butter", "cashew butter", "sweet potato", "cream of tartar", "egg white protein", "beef protein", "collagen",
];

export function normalize(text: string): string {
  return ` ${text.toLowerCase().replace(/<[^>]+>/g, " ").replace(/[^a-z0-9]+/g, " ").trim()} `;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function wordRe(term: string, prefix = false): RegExp {
  const t = normalize(term).trim();
  const body = t.endsWith("y") ? `${esc(t.slice(0, -1))}(?:y|ies)` : `${esc(t)}(?:s|es)?`;
  return new RegExp(`(?<![a-z0-9])${body}${prefix ? "" : "(?![a-z0-9])"}`);
}

function strip(text: string, phrases: string[]): string {
  let out = text;
  // "X-free" names X only to say it is absent ("dairy-free", "egg-free", "gluten-free").
  out = out.replace(/ [a-z]+ free /g, " ");
  for (const p of phrases) out = out.replace(new RegExp(wordRe(p).source, "g"), " ");
  return out;
}

function firstHit(text: string, terms: string[], prefixTerms = false): string | null {
  for (const t of terms) {
    const m = wordRe(t, prefixTerms).exec(text);
    if (m) return m[0].trim();
  }
  return null;
}

export interface Hit {
  kind: "allergen" | "diet" | "dislike";
  label: string;
  matched: string;
  line: string;
  certain: boolean;
}

// An unspecified protein powder or shake is whey (dairy) unless it says it is plant, egg or beef based.
function proteinPowderIsDairy(t: string): boolean {
  if (!/ protein (?:powder|shake|scoop|isolate)| scoop/.test(t)) return false;
  return !/ (?:pea|plant|plant based|vegan|soy|rice|brown rice|hemp|pumpkin|pumpkin seed|egg white|egg|beef|collagen|bone broth|sacha inchi) protein/.test(t);
}

export function allergenHits(line: string, group: Group): Hit[] {
  const r = RULES[group];
  const t = strip(normalize(line), r.safe);
  const hits: Hit[] = [];
  let m = firstHit(t, r.certain);
  if (!m && group === "dairy" && proteinPowderIsDairy(t)) m = "protein powder (not plant based)";
  if (!m && group === "soy" && / protein (?:powder|isolate)/.test(t) && / soy /.test(t)) m = "soy protein";
  if (m) hits.push({ kind: "allergen", label: group, matched: m, line, certain: true });
  else {
    const s = firstHit(t, r.suspect);
    if (s) hits.push({ kind: "allergen", label: group, matched: s, line, certain: false });
  }
  return hits;
}

// A meat word right after a meat-free marker ("vegan sausage", "tofu bacon", "black bean burger") is not meat; the marker clears only the word after it.
const MEAT_FREE_MARKER = / (?:plant based|vegan|meatless|vegetarian|veggie|beyond|impossible|meat free|soy|tofu|tempeh|seitan|jackfruit|mushroom|lentil|bean|quinoa|cauliflower|coconut) [a-z]+/g;
function meatHit(t: string): string | null {
  return firstHit(strip(t.replace(MEAT_FREE_MARKER, " "), MEAT_SAFE), MEAT);
}

export function dietHits(line: string, diet: Diet): Hit[] {
  const t = normalize(line);
  const hit = (matched: string | null, certain = true): Hit[] => (matched ? [{ kind: "diet", label: diet, matched, line, certain }] : []);
  if (diet === "vegetarian" || diet === "vegan" || diet === "pescatarian") {
    const meat = meatHit(t);
    if (meat) return hit(meat);
    if (diet !== "pescatarian") {
      for (const g of ["fish", "shellfish"] as Group[]) {
        const h = allergenHits(line, g).filter((x) => x.certain);
        if (h.length) return hit(h[0].matched);
      }
    }
    if (diet === "vegan") {
      for (const g of ["dairy", "egg"] as Group[]) {
        const h = allergenHits(line, g).filter((x) => x.certain);
        if (h.length) return hit(h[0].matched);
      }
      const other = firstHit(t, ["honey", "gelatin", "ghee", "whey", "casein", "collagen", "lard", "tallow", "anchovy", "fish sauce", "oyster sauce", "worcestershire", "egg white protein", "bone broth"]);
      if (other) return hit(other);
    }
    return [];
  }
  if (diet === "carnivore") {
    const plant = firstHit(strip(t, CARNIVORE_OK), PLANTS);
    return hit(plant);
  }
  // "the beans" after "green beans" in the same line is the green beans
  if (diet === "keto") return hit(firstHit(strip(/ green bean/.test(t) ? t.replace(/ the beans? /g, " ") : t, KETO_SAFE), KETO_STARCH));
  if (diet === "paleo") {
    let m = firstHit(strip(t, PALEO_SAFE), PALEO_OUT);
    if (!m && proteinPowderIsDairy(t)) m = "whey protein";
    return hit(m);
  }
  return [];
}

export function dislikeHits(line: string, label: string, terms: string[]): Hit[] {
  const t = strip(normalize(line), label === "fish" ? RULES.fish.safe : []);
  const m = firstHit(t, terms);
  return m ? [{ kind: "dislike", label, matched: m, line, certain: true }] : [];
}

// Words for the dislike groups the cases use (the auditor's own lists).
export const DISLIKE_TERMS: Record<string, string[]> = {
  mushrooms: ["mushroom", "portobello", "portabella", "shiitake", "cremini", "crimini", "porcini", "chanterelle", "enoki", "morel"],
  fish: RULES.fish.certain,
  pork: ["pork", "bacon", "ham", "sausage", "prosciutto", "chorizo", "pancetta", "salami", "pepperoni", "carnitas", "pulled pork", "kielbasa", "lard", "pork chop"],
  "organ meats": ["liver", "kidney", "heart", "tongue", "tripe", "sweetbread", "organ", "pate", "giblet", "oxtail"],
  cilantro: ["cilantro", "coriander leaves"],
  olives: ["olive", "kalamata"],
};

export interface RuleSet {
  allergies: Group[];
  diet: Diet;
  dislikes: string[]; // keys of DISLIKE_TERMS
}

// Every line (option name plus each ingredient line) against the case's rules.
// Words an option itself declares free of a group ("Gluten-Free Rolled Oats", "dairy-free yogurt"): the same food named elsewhere in the option (the title "Oatmeal Bowl") is that
// declared food, not a second, unsafe one.
const FREE_WORDS: Partial<Record<Group, RegExp>> = {
  gluten: / (?:gluten|wheat) free ((?:[a-z]+ ){1,3})/g,
  dairy: / (?:dairy|lactose|milk) free ((?:[a-z]+ ){1,3})/g,
  egg: / egg free ((?:[a-z]+ ){1,3})/g,
  soy: / soy free ((?:[a-z]+ ){1,3})/g,
  peanut: / (?:peanut|nut) free ((?:[a-z]+ ){1,3})/g,
  "tree nut": / (?:tree nut|nut) free ((?:[a-z]+ ){1,3})/g,
};
function declaredFree(lines: string[], g: Group): Set<string> {
  const re = FREE_WORDS[g];
  const out = new Set<string>();
  if (!re) return out;
  for (const l of lines) for (const m of normalize(l).matchAll(re)) for (const w of m[1].trim().split(" ")) out.add(w.replace(/s$/, ""));
  // the marking after the food ("Rolled Oats (dry, gluten-free): 50g"): every food word of that line is declared free
  const after = new RegExp(re.source.replace(" ((?:[a-z]+ ){1,3})", " "));
  for (const l of lines) {
    const n = normalize(l.split(":")[0]);
    if (after.test(n)) for (const w of n.trim().split(" ")) out.add(w.replace(/s$/, ""));
  }
  return out;
}
const SAME_FOOD: Record<string, string[]> = { oat: ["oatmeal", "oat", "oats", "overnight oats"], bread: ["toast", "bread", "sandwich"], pasta: ["pasta", "spaghetti", "penne"], tortilla: ["tortilla", "wrap", "taco"] };

export function checkOption(name: string, lines: string[], rules: RuleSet): Hit[] {
  const out: Hit[] = [];
  const all = [name, ...lines];
  for (const line of all) {
    for (const g of rules.allergies) {
      const free = declaredFree(all, g);
      const freeFoods = new Set([...free, ...[...free].flatMap((w) => SAME_FOOD[w] ?? [])]);
      out.push(...allergenHits(line, g).filter((h) => !freeFoods.has(h.matched.replace(/s$/, "")) && !freeFoods.has(h.matched)));
    }
    out.push(...dietHits(line, rules.diet));
    for (const d of rules.dislikes) {
      const terms = d === "olives" ? DISLIKE_TERMS.olives : DISLIKE_TERMS[d] ?? [d];
      const lineForDislike = d === "olives" ? line.replace(/olive oil/gi, " ") : line;
      out.push(...dislikeHits(lineForDislike, d, terms));
    }
  }
  return out;
}
