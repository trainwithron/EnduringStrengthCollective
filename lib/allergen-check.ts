// Allergy and food-preference safety for meal text. Pure, no AI, no network: it reads ingredient lines (and option titles) and says which allergen, intolerance,
// dislike or diet rule a line breaks, so a plan can be filtered before a client ever sees it.
//
// How it matches. Text is lower-cased and reduced to words. A term matches as a WHOLE WORD (so "eggplant" is not "egg", "butternut" is not a nut, "buckwheat" is not
// "wheat"), and it is plural-aware ("eggs", "anchovies"). A short list of SAFE PHRASES is removed first, so "coconut milk" and "almond milk" are not dairy and
// "peanut butter" is not butter. An allergy is a hard drop, always. An intolerance or a dislike is also dropped from what a client is offered, but it is reported as a
// PREFERENCE, never as a safety hit. "May contain" and cross-contact are NOT modelled (the coach screen says so); this is a filter on what the text names, not a guarantee.

export type AllergenKey = "peanut" | "tree nut" | "dairy" | "egg" | "soy" | "wheat or gluten" | "fish" | "shellfish" | "sesame";

export const ALLERGEN_KEYS: AllergenKey[] = ["peanut", "tree nut", "dairy", "egg", "soy", "wheat or gluten", "fish", "shellfish", "sesame"];

export const ALLERGEN_TERMS: Record<AllergenKey, string[]> = {
  peanut: ["peanut", "arachis", "satay", "groundnut", "nut", "mixed nut", "trail mix", "nut butter"],
  "tree nut": [
    "almond", "walnut", "cashew", "pecan", "pistachio", "hazelnut", "macadamia", "pine nut", "brazil nut", "chestnut", "pesto", "marzipan", "praline", "nutella",
    "nut butter", "nut milk", "gianduja", "nut", "mixed nut", "trail mix", "filbert", "nougat", "amaretto", "orgeat", "frangipane", "baklava",
  ],
  dairy: [
    "milk", "whey", "casein", "caseinate", "butter", "ghee", "cheese", "cheddar", "mozzarella", "parmesan", "feta", "ricotta", "gouda", "brie", "mascarpone", "halloumi",
    "paneer", "yogurt", "yoghurt", "kefir", "skyr", "cream", "custard", "buttermilk", "lactose", "curd", "half and half", "ice cream",
    "queso", "provolone", "swiss", "gruyere", "pecorino", "romano", "alfredo", "bechamel", "tzatziki", "labneh", "quark", "creamer", "latte", "cappuccino", "gelato",
    "milk chocolate", "ranch", "cheesecake", "buttercream",
    // Shakes, powders and bars are usually made with whey or milk protein, so they are flagged for a dairy allergy unless they say they are plant based.
    "protein shake", "protein powder", "protein bar", "milkshake",
  ],
  egg: [
    "egg", "albumin", "ovalbumin", "mayonnaise", "mayo", "aioli", "hollandaise", "meringue", "eggnog", "omelet", "omelette", "frittata", "quiche", "souffle", "shakshuka",
    "carbonara", "challah", "french toast", "benedict",
  ],
  soy: ["soy", "soya", "soybean", "tofu", "tempeh", "edamame", "miso", "tamari", "shoyu", "teriyaki", "hoisin", "natto", "gochujang", "soysauce", "ponzu", "doenjang"],
  "wheat or gluten": [
    "wheat", "gluten", "flour", "bread", "breadcrumb", "pasta", "spaghetti", "macaroni", "noodle", "couscous", "semolina", "bulgur", "farro", "orzo", "panko", "tortilla",
    "barley", "rye", "seitan", "bagel", "pita", "naan", "cracker", "pretzel", "croissant", "udon", "ramen", "spelt", "kamut", "durum", "malt", "soy sauce",
    "toast", "sourdough", "baguette", "brioche", "ciabatta", "bun", "waffle", "pancake", "muffin", "biscuit", "teriyaki", "hoisin",
    "penne", "fettuccine", "linguine", "fusilli", "rigatoni", "lasagna", "lasagne", "ravioli", "tortellini", "gnocchi", "pizza", "cereal", "granola", "crouton", "dumpling",
    // more pasta shapes (Dec 1), with their "... pasta" forms so a label in front still covers the whole name ("Gluten-free rotini pasta")
    "rotini", "farfalle", "ziti", "elbow", "elbow macaroni", "rotini pasta", "farfalle pasta", "ziti pasta", "elbow pasta",
    "wrap", "chapati", "roti", "tempura", "breaded", "batter", "graham", "freekeh", "einkorn", "emmer", "beer", "pie crust", "cake", "cookie", "brownie", "donut", "doughnut",
    // Oats: gluten for a celiac or gluten rule unless the line says gluten-free (see glutenWords). "oat" also covers oats, oat flour, oat bran and oat milk.
    "oat", "oatmeal", "oatmilk", "muesli", "porridge", "flapjack", "steel cut", "triticale", "malted", "cheerio",
    // one-word and brand forms of oats, and a crumble topping or dessert (flour or oats) unless it is labelled. ("Crumble the tofu" and feta crumbles are not one; a line that is
    // only "Crumble" is read in glutenWords.)
    "oatcake", "oatbran", "oatly", "steelcut", "groat",
    // compound oat foods, so a label closing the food covers its whole name ("Oat flour (certified gluten-free)")
    "oat flour", "oat bran", "oat milk", "oat cream", "oat groat", "steel cut oat", "steelcut oat", "flour tortilla",
    "english muffin", "hamburger bun", "burger bun", "hot dog bun", "pankostyle breadcrumb", "pita bread", "lasagna noodle", "ramen noodle", "egg noodle", "udon noodle",
    // the same foods in other languages (oats, bread, barley, wheat, flour): a foreign "gluten-free" is not read as a label
    "avena", "avoine", "haferflocken", "hafer", "brot", "vollkornbrot", "brotchen", "cebada", "trigo", "orge", "gerste", "ble", "farina", "weizen", "dinkel", "roggen", "segale",
    "orzo", "pan integral", "pan de molde", "pan blanco", "pan tostado", "pan rallado", "pain complet", "pain de mie", "pain grille", "pane", "harina",
    "musli", "aveia", "pan con",
    // pastry, wrappers and the like (made with wheat flour)
    "pastry", "puff pastry", "phyllo", "filo", "spring roll", "spring roll wrapper", "wonton", "wonton wrapper", "dumpling wrapper", "mcmuffin",
    // breads and crackers by name ("roll" is a bread roll; turkey or ham roll-ups and rice paper rolls are not: safe phrases)
    "saltine", "cornbread", "corn bread", "roll", "dinner roll", "bread roll", "cinnamon roll", "sub roll", "hoagie", "focaccia", "scone", "crepe", "oyster cracker", "pita chip",
    "tortilla chip", "garlic bread",
    // sausage wrapped in dough (Dec 1: a "Pig in a blanket" record named no gluten word)
    "pig in a blanket", "pigs in a blanket", "pigs in blanket",
    // wheat and rye breads by name, and couscous as also written (Dec 1: "Gluten-free bagel (matched: Bagel, pumpernickel)" passed)
    "pumpernickel", "challah", "matzo", "matzoh", "matzah", "matza", "panettone", "lavash", "paratha", "bialy", "stollen", "cous cous", "ptitim", "fregola",
    // shoyu is soy sauce brewed with wheat; meatballs are bound with breadcrumbs; "sourdough bread" is one food, so a label in front covers the whole name
    "shoyu", "meatball", "sourdough bread",
    // Dec 1 review: gochujang (fermented with wheat or barley), bao buns, and wheat noodles by name (soba is usually part wheat, so it is no safe phrase)
    "gochujang", "bao", "baozi", "soba", "soba noodle", "somen", "lo mein", "chow mein", "soya sauce", "soysauce",
    // ponzu and doenjang are usually made with wheat; mugi miso is barley miso (plain miso is soy only)
    "ponzu", "doenjang", "mugi miso",
    // tamari is not always wheat-free: gluten unless a gluten-free label sits on it (glutenWords)
    "tamari",
    // breaded, battered or flour-thickened foods and wheat-based seasonings (Dec 1, round 8): blocked on an unmatched line too
    "breading", "battered", "gravy", "roux", "bechamel", "stuffing", "schnitzel", "nugget", "tenders", "fish stick", "fish finger", "onion ring", "meatloaf", "creamsoup",
    "cream of mushroom", "cream of chicken", "cream of celery", "oyster sauce", "worcestershire", "bouillon", "seasoning packet", "soup base", "brewer s yeast", "brewers yeast",
    "licorice", "liquorice", "surimi", "soy glaze", "splash of soy",
    // dishes named for plain foods that are breaded, battered or sauced with wheat (Dec 1, round 9); "chicken nugget" is one food, so a label in front covers it
    "chicken nugget", "chicken parmesan", "parmesan chicken", "chicken parmigiana", "eggplant parmigiana", "veal parmigiana", "eggplant parmesan", "veal parmesan",
    "chicken parm", "veal parm", "eggplant parm", "orange chicken", "orange beef", "general tso", "general tsos", "general tso s", "sesame chicken", "sweetandsour chicken",
    "sweetandsour pork", "katsu", "tonkatsu", "chicken fried steak", "country fried",
    // cereals and crispbreads made with wheat, barley or malt, and a sandwich (it has bread)
    "shreddies", "ryvita", "wheaties", "grape nuts", "special k", "corn flake", "rice krispie", "weetabix", "sandwich", "sandwich bread",
    // crumbles, crisps and cobblers are made with flour or oats ("crumble the tofu" and feta crumbles are safe phrases). The longer terms let a label cover the whole dish name.
    "crumble", "crumble topping", "oat crumble", "apple crumble", "berry crumble", "fruit crumble", "streusel", "cobbler", "crumb topping",
    ...["blueberry", "strawberry", "raspberry", "blackberry", "mixed berry", "mango", "banana", "peach", "pear", "plum", "cherry", "rhubarb", "apple"].flatMap((f) => [`${f} crumble`, `${f} cobbler`]),
    "apple crisp", "peach crisp", "pear crisp", "berry crisp", "fruit crisp", "cherry crisp", "rhubarb crisp", "plum crisp",
  ],
  fish: [
    "fish", "salmon", "tuna", "cod", "tilapia", "halibut", "trout", "sardine", "anchovy", "mackerel", "haddock", "snapper", "mahi", "swordfish", "herring", "pollock",
    "catfish", "sea bass", "fish sauce", "worcestershire", "caesar",
    "roe", "caviar", "surimi", "dashi", "bonito", "eel", "flounder", "sole", "perch", "carp", "grouper", "barramundi", "monkfish", "lox", "gravlax", "sushi", "sashimi", "poke",
    "nigiri", "bass",
    // pastes and sauces that usually hold fish or shrimp (Dec 1 review): Thai curry pastes, shrimp paste, belacan, terasi, sambal
    "curry paste", "massaman paste", "panang paste", "shrimp paste", "belacan", "terasi", "sambal", "nam pla",
  ],
  shellfish: ["shrimp", "prawn", "crab", "lobster", "mussel", "clam", "scallop", "oyster", "crawfish", "crayfish", "shellfish", "squid", "calamari", "octopus",
    "krill", "abalone", "langoustine", "cuttlefish", "conch", "whelk", "cockle", "scampi", "paella", "bisque", "cioppino", "etouffee",
    // (Dec 1 review) the same pastes, and fish sauce, which is often made with shrimp too
    "curry paste", "massaman paste", "panang paste", "shrimp paste", "belacan", "terasi", "sambal", "fish sauce", "nam pla",
  ],
  sesame: ["sesame", "tahini", "hummus", "halva", "zaatar", "za atar", "gomashio", "benne", "baba ganoush", "baba ghanoush"],
};

// "Gluten free pasta" is a pasta that names gluten only to say it has none. Each of these is stripped as a whole phrase, so the food word after it does not flag.
const GLUTEN_FREE_FOODS = [
  "bread", "pasta", "tortilla", "wrap", "noodle", "flour", "bun", "bagel", "cracker", "cereal", "pizza", "crust", "spaghetti", "penne", "macaroni", "waffle", "pancake",
  "muffin", "toast", "granola", "pita", "naan", "roll", "cookie", "brownie", "cake", "gnocchi", "lasagna", "ravioli", "pretzel", "breadcrumb", "panko", "beer", "teriyaki",
];

// A curry paste that says it is vegan or vegetarian has no fish or shrimp paste.
const PLANT_CURRY_PASTES = ["", "red ", "green ", "yellow ", "thai ", "thai red ", "thai green ", "thai yellow ", "massaman ", "panang "].flatMap((c) => [
  `vegan ${c}curry paste`,
  `vegetarian ${c}curry paste`,
]);

// Phrases that contain an allergen word but are NOT that allergen. Removed before matching that allergen.
export const SAFE_PHRASES: Partial<Record<AllergenKey, string[]>> = {
  dairy: [
    "coconut milk", "almond milk", "oat milk", "soy milk", "rice milk", "cashew milk", "hemp milk", "pea milk", "flax milk", "coconut cream", "coconut yogurt", "coconut yoghurt",
    "coconut butter", "peanut butter", "almond butter", "cashew butter", "nut butter", "sunflower butter", "sunflower seed butter", "seed butter", "apple butter", "cocoa butter",
    "shea butter", "cream of tartar", "coconut whipped cream", "oat cream", "soy yogurt", "almond yogurt", "plant milk", "plant based milk", "dairy free",
    "butter lettuce", "butter bean", "butter squash", "cream of rice", "cream of coconut", "vegan cheese", "vegan butter", "vegan yogurt", "vegan yoghurt", "vegan cream",
    "vegan milk", "cashew cheese", "plant based cheese", "plant based butter", "plant based yogurt", "bean curd", "non dairy", "swiss chard", "romano bean", "romano pepper",
    "pea protein", "plant protein", "plant based protein", "vegan protein", "soy protein", "rice protein", "hemp protein", "brown rice protein",
  ],
  egg: ["flax egg", "chia egg", "egg free", "egg replacer", "vegan mayo", "vegan mayonnaise", "eggless"],
  "wheat or gluten": [
    "almond flour", "coconut flour", "rice flour", "chickpea flour", "corn flour", "tapioca flour", "cassava flour", "buckwheat flour", "potato flour", "banana flour",
    "rice noodle", "rice noodles", "rice pasta", "corn tortilla", "corn tortillas", "rice cracker", "rice crackers", "glass noodle", "glass noodles",
    "lettuce wrap", "collard wrap", "nori wrap", "rice cake", "root beer", "ginger beer", "rice paper wrap", "egg muffin", "lettuce wrap sandwich",
    "roll up", "roll ups", "rice paper roll",
    "buckwheat groat porridge", "buckwheat groat", "kasha groat", "kasha", "zucchini noodle", "zoodle", "veggie noodle", "vegetable noodle", "kelp noodle", "shirataki noodle",
    "sweet potato noodle", "squash noodle",
    "feta crumble", "cheese crumble", "goat cheese crumble", "bacon crumble", "tofu crumble", "tempeh crumble", "sausage crumble", "beef crumble",
    // (the verb is read only on a food that is not gluten: rewriteGluten; "Crumble it in" and "Peach crumble the size of a fist" stay crumbles)
    "crumble tofu", "crumble tempeh", "crumble feta", "crumble cheese", "crumble bacon",
    "rice porridge", "quinoa porridge", "millet porridge", "buckwheat porridge", "amaranth porridge", "chia porridge", "corn porridge", "cream of rice",
    ...GLUTEN_FREE_FOODS.map((w) => `gluten free ${w}`),
    // "wheat-free" is NOT gluten-free (oats, barley, rye), and it is no safe phrase: "wheat" in "wheat free" is read as wheat (Dec 1 review; over-blocking is fine).
    "gluten free",
  ],
  "tree nut": ["peanut butter", "butternut", "nutmeg", "water chestnut", "water chestnuts", "nut free"],
  peanut: ["peanut free", "nut free", "pine nut", "brazil nut", "tree nut"],
  shellfish: ["oyster mushroom", "crab apple", "lobster mushroom", ...PLANT_CURRY_PASTES],
  fish: ["fish free", "fishless", ...PLANT_CURRY_PASTES],
  // "soy-free" names soy only to say it has none
  soy: ["soy free", "soya free"],
};

// Meat and poultry words, for the diet rules (a vegetarian, vegan or pescatarian is never offered these).
const MEAT_TERMS = [
  "beef", "steak", "pork", "bacon", "ham", "sausage", "chicken", "turkey", "lamb", "veal", "duck", "venison", "bison", "prosciutto", "salami", "pepperoni", "jerky",
  "meatball", "brisket", "ribs", "hot dog", "meat", "gelatin", "lard", "tallow", "goose", "rabbit", "mutton", "chorizo", "pancetta", "bone broth", "pate", "foie gras",
];
const NOT_MEAT_MARKERS = ["plant based", "vegan", "meatless", "meat free", "vegetarian", "meat alternative", "veggie"];
// A marker only clears the ONE word it sits on ("plant based chicken", "vegan sausage"), never the whole line: "chicken breast with vegan pesto" is still chicken.
const NOT_MEAT_RE = new RegExp(`(?<![a-z0-9])(?:${NOT_MEAT_MARKERS.join("|")})(?: [a-z0-9]+)?(?![a-z0-9])`, "g");

// Words people type that mean one of the groups above ("lactose", "gluten", "tree nuts").
const ALIASES: Record<string, AllergenKey> = {
  peanut: "peanut", peanuts: "peanut",
  "tree nut": "tree nut", "tree nuts": "tree nut", nut: "tree nut", nuts: "tree nut",
  dairy: "dairy", milk: "dairy", lactose: "dairy",
  egg: "egg", eggs: "egg",
  soy: "soy", soya: "soy",
  gluten: "wheat or gluten", wheat: "wheat or gluten", "wheat or gluten": "wheat or gluten",
  fish: "fish",
  shellfish: "shellfish",
  sesame: "sesame",
};

export function normalizeText(text: string): string {
  return ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A whole-word, plural-aware matcher for one term over text already run through normalizeText (spaces on both ends).
function termRegex(term: string): RegExp {
  const t = normalizeText(term).trim();
  const body = t.endsWith("y") && t.length > 2 ? `${escapeRe(t.slice(0, -1))}(?:y|ies)` : `${escapeRe(t)}(?:s|es)?`;
  return new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`);
}

// Removes the safe phrases from already-normalized text, plural-aware like the terms ("chia egg" also removes "chia eggs").
function stripPhrases(normalized: string, phrases: string[]): string {
  let out = normalized;
  for (const p of phrases) out = out.replace(new RegExp(termRegex(p).source, "g"), " ");
  return out;
}

export interface AllergenHit {
  // 'allergy' is a safety hit; 'intolerance' and 'dislike' are preference hits; 'diet' is a diet-type rule.
  kind: "allergy" | "intolerance" | "dislike" | "diet";
  // What was declared (the allergen, the typed item, or the diet), for the message.
  label: string;
  // The word in the text that matched.
  matched: string;
  line: string;
}

function firstMatch(normalized: string, terms: string[]): string | null {
  for (const term of terms) {
    const m = termRegex(term).exec(normalized);
    if (m) return m[0].trim();
  }
  return null;
}

// GLUTEN, read one food PART at a time (meal re-audit Nov 30, N1 and N6; the adversarial reviews of the hotfix). Oats count as gluten for a celiac or gluten rule unless a
// gluten-free label sits on THAT food. A line is split into food parts (commas, "&", "+", "/", ";", " - ", colons, question marks, brackets, and the joining words and / with / or /
// plus / topped / served / on / over), and is safe only if every part is safe:
//   * A label covers ONE gluten word of ONE part: a label in front ("gluten-free oats", "GF rolled oats") covers the first gluten word after it (the longest term where terms overlap:
//     "gluten free oat crumble" covers "oat crumble"); a label on its own after a food ("Rolled Oats (dry, gluten-free)", "Oats, gluten-free") covers that food's last gluten word.
//     Every other gluten word in the part, and every other part, is read in full.
//   * A label counts for nothing when its part is hedged or negated ("Gluten-free oats if available", "Not gluten-free oats", "Gluten-free oats isn't required") or a part after it
//     with no food carries a hedge ("Gluten-free oats (recommended)", "Oats, gluten-free preferred", "(any kind)", "(else regular)"), or a part after "or" names no food ("Gluten-free
//     oats or rolled"), or another sentence in the line names no food and carries a hedge ("Gluten-free oats: 40g. Not certified."). "No salt", "non-dairy", "no butter", "without
//     seeds" are about another food and void nothing. "Optional" makes the ITEM optional (it is used gluten-free or not at all), so it voids a label only when it sits on the label
//     itself ("Oats (gluten-free optional)") or stands alone as a sentence.
//   * The grains, malt in every form and Cheerios are never covered. A part that names a gluten-free flour ("chickpea flour pancakes") does not trip on a dish word.
//   * The matched food the checks append ("(matched: ...)") is read in full, minus only the words a label covered (and the oat words and USDA's "cereals" when oats were covered).
// Gluten whatever a line's label says: the grains, malt in every form, and Cheerios (celiac groups advise against them even when they are labelled gluten-free).
// (Oatly too: its oat drink is not sold gluten-free everywhere. Couscous is wheat semolina, so "Gluten-free couscous" is still wheat, and pumpernickel is rye bread, Dec 1.)
const HARD_GLUTEN = [
  "wheat", "gluten", "barley", "rye", "spelt", "kamut", "durum", "semolina", "bulgur", "farro", "freekeh", "einkorn", "emmer", "triticale", "seitan", "malt", "malted", "cheerio", "oatly",
  "couscous", "cous cous", "ptitim", "fregola", "pumpernickel", "shoyu", "bao", "baozi", "mugi miso",
];
const GLUTEN_DISH_WORDS = new Set([
  "pancake", "waffle", "muffin", "bread", "wrap", "cake", "cookie", "brownie", "pizza", "pie crust", "toast", "bun", "biscuit", "cracker", "batter", "breaded", "tempura",
  "dumpling", "donut", "doughnut", "tortilla", "flour", "crouton",
]);
// ("wheat free" is no label: a wheat-free food can still have barley, rye or oats; nor is "celiac safe", which is no standard label)
const GF_LABEL = / (?:certified gluten free|gluten free|gf)(?= )/g;
const GF_FLOUR = / (?:(?:chickpea|garbanzo|almond|rice|coconut|cassava|tapioca|buckwheat|potato|corn|banana|sorghum|millet|teff|quinoa) flour|besan|socca) /;
const GLUTEN: AllergenKey = "wheat or gluten";
const LABEL_MARK = " zzgfzz ";
// Words that hedge or negate a label. A negation followed by another food ("no salt", "non dairy", "without seeds") is about that food, not the label (LABEL_OBJECT).
const HEDGE_WORDS = new Set([
  "if", "ideally", "preferably", "preferred", "recommended", "optional", "optionally", "unless", "available", "unavailable", "substitute", "substituted", "sub", "instead", "else",
  "otherwise", "either", "ok", "okay", "may", "might", "possibly", "try", "ish", "choose", "nor", "isn", "aren", "doesn", "don", "wasn", "weren",
  "shouldn", "isnt", "arent", "doesnt", "dont", "unsure", "maybe", "hopefully",
]);
const NEGATIONS = new Set(["not", "no", "non", "never", "without"]);
const LABEL_OBJECT = new Set(["zzgfzz", "gluten", "gf", "certified", "celiac", "coeliac", "wheat", "required", "necessary", "needed", "guaranteed", "always", "sure", "verified", "tested", "labelled", "labeled", "safe", "a", "an", "the", "free", "cross", "fully", "strictly", "100"]);
const HEDGE_PHRASES = / (?:any kind|any type|works too|work too|when possible|where possible|if possible|check the label|check label|look for|or similar|your choice|of choice) /;
// Words that name no food: descriptors, amounts and units, and small words.
const DESCRIPTORS = new Set([
  "rolled", "regular", "quick", "instant", "old", "fashioned", "jumbo", "steel", "cut", "steelcut", "whole", "fresh", "frozen", "dry", "dried", "cooked", "raw", "organic", "plain",
  "unsweetened", "sweetened", "large", "small", "medium", "ground", "chopped", "sliced", "diced", "toasted", "thin", "thick", "light", "extra", "warm", "hot", "cold", "uncooked",
  "kind", "type", "brand", "version", "style", "flavour", "flavor",
]);
const SMALL_WORDS = new Set([
  "the", "a", "an", "of", "to", "for", "it", "is", "are", "use", "add", "any", "some", "your", "as", "at", "be", "made", "prepared", "using", "from", "way", "works", "work", "too",
  // ("label" is not one: "Oats with GF label" names no gluten-free food, so that label closes nothing)
  "check", "look", "contain", "contains", "cross", "contamination", "possible", "when", "where", "then", "also", "can", "you", "if", "about", "approx", "x", "t", "s", "or",
  "and", "with", "per", "each", "serving", "servings", "portion", "only", "just",
  // ("topping", "top" and "side" are NOT small words: "gluten-free toppings" names a food, so that label never closes the food before it)
]);
const isAmountWord = (w: string) => /^(?:\d+(?:[a-z]+)?|[a-z]?\d+[a-z]*|g|grams?|kg|oz|ounces?|ml|l|cups?|tbsp|tsp|tablespoons?|teaspoons?|slices?|scoops?|pieces?|pcs|handful)$/.test(w);

interface FoodPart {
  // normalized words, label phrases replaced by LABEL_MARK
  text: string;
  sep: string;
  sentence: number;
  food: boolean;
  descriptorOnly: boolean;
  hedged: boolean;
  frontLabel: boolean;
  // a label-only part after a food ("Oats, gluten-free", "Rolled Oats (dry, gluten-free)") closes the nearest food part before it
  labelOnly: boolean;
  optionalOnly: boolean;
  voided: boolean;
  closingLabel: boolean;
}

// Words a label is made of: never a food word themselves ("wheat" and "gluten" are, and they are gluten).
const LABEL_WORDS = new Set(["zzgfzz", "free", "certified", "gf"]);

function readPart(raw: string, sep: string, sentence: number): FoodPart | null {
  // "as needed", "to taste": an amount, not a hedge
  const normalized = normalizeText(raw).replace(/ (?:as (?:needed|required|necessary|desired|wanted|preferred)|to taste)(?= )/g, " ");
  if (!normalized.trim()) return null;
  const words = normalized.trim().split(" ");
  // a negation or hedge, read on the words as written (before the label is marked)
  let hedged = HEDGE_PHRASES.test(normalized);
  let optional = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (NEGATIONS.has(w)) {
      const next = words[i + 1] ?? "";
      if (!next || LABEL_OBJECT.has(next)) hedged = true;
    } else if (HEDGE_WORDS.has(w)) {
      if (w === "optional" || w === "optionally") optional = true;
      else hedged = true;
    }
  }
  const text = normalized.replace(GF_LABEL, LABEL_MARK).replace(/ +/g, " ");
  const label = text.includes(LABEL_MARK);
  const left = text.trim().split(" ").filter((w) => w && !LABEL_WORDS.has(w) && !isAmountWord(w) && !SMALL_WORDS.has(w) && !HEDGE_WORDS.has(w) && !NEGATIONS.has(w));
  const foodWords = left.filter((w) => !DESCRIPTORS.has(w));
  // "optional" on a label is a hedge ("Oats (gluten-free optional)"); on an item it only makes the item optional
  if (optional && label) hedged = true;
  return {
    text: ` ${text.trim()} `,
    sep,
    sentence,
    food: foodWords.length > 0,
    descriptorOnly: foodWords.length === 0 && left.length > 0,
    hedged,
    frontLabel: label && foodWords.length > 0,
    labelOnly: label && foodWords.length === 0,
    optionalOnly: optional && !label,
    voided: false,
    closingLabel: false,
  };
}

const PART_SEP = /(\s*[,&+\/;?:]\s*|\s+-\s+|\s+(?:and|with|or|plus|topped|served|on|over)\s+)/;

// The line's own text as food parts, sentence by sentence; a bracket is its own part (split only on its commas and semicolons).
function foodParts(own: string): FoodPart[] {
  const parts: FoodPart[] = [];
  own.split(/(?<!\d)\.|\.(?!\d)|[!\n|•]/).forEach((sentence, s) => {
    const groups: string[] = [];
    const top = sentence.replace(/\(([^()]*)\)?/g, (_, g: string) => `\u0001${groups.push(g) - 1}\u0001`);
    const pieces = (` ${top} `).split(PART_SEP);
    let sep = "";
    for (let i = 0; i < pieces.length; i++) {
      if (i % 2 === 1) {
        sep = pieces[i].trim();
        continue;
      }
      // a bracket inside this piece: the text around it, then the bracket's own parts
      const chunks = pieces[i].split(/\u0001(\d+)\u0001/);
      for (let c = 0; c < chunks.length; c++) {
        if (c % 2 === 0) {
          const p = readPart(chunks[c], c === 0 ? sep : "(", s);
          if (p) parts.push(p);
        } else {
          for (const g of groups[Number(chunks[c])].split(/[,;]/)) {
            const p = readPart(g, "(", s);
            if (p) parts.push(p);
          }
        }
      }
      sep = "";
    }
  });
  // what the parts with no food say about the food before them
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.food) {
      if (p.hedged) p.voided = true;
      continue;
    }
    let prev = -1;
    for (let j = i - 1; j >= 0; j--) if (parts[j].food && parts[j].sentence === p.sentence) { prev = j; break; }
    if (prev < 0) continue;
    const q = parts[prev];
    if (p.hedged) q.voided = true;
    else if (p.labelOnly) q.closingLabel = true;
    // "Gluten-free oats or rolled": the other choice is the same food without the label
    if (p.descriptorOnly && p.sep === "or" && i - 1 === prev && (q.frontLabel || q.closingLabel)) q.voided = true;
  }
  // a sentence that names no food but carries a hedge ("... 40g. Not certified.", "... 40g. Optional.") voids every label in the line
  const sentences = new Set(parts.map((p) => p.sentence));
  for (const s of sentences) {
    const ps = parts.filter((p) => p.sentence === s);
    if (ps.every((p) => !p.food) && ps.some((p) => p.hedged || p.optionalOnly)) for (const p of parts) p.voided = true;
  }
  return parts;
}

// The gluten words of one part, longest match where terms overlap.
function partHits(text: string, terms: string[]): { start: number; end: number; word: string; term: string }[] {
  const all: { start: number; end: number; word: string; term: string }[] = [];
  for (const term of terms) {
    const re = new RegExp(termRegex(term).source, "g");
    for (let m = re.exec(text); m; m = re.exec(text)) all.push({ start: m.index, end: m.index + m[0].length, word: m[0].trim(), term });
  }
  all.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: typeof all = [];
  for (const h of all) {
    const last = out[out.length - 1];
    if (last && h.start < last.end) continue;
    out.push(h);
  }
  return out;
}

// Rewrites that say what a food is made of: "Porridge (rice)" is rice porridge, "Groats (buckwheat)" are buckwheat groats; a rice cake's count ("3 cake(s)") is no cake.
function rewriteGluten(own: string): string {
  // accents off ("blé" is "ble"), so foreign words read as words
  let t = own.normalize("NFD").replace(/[̀-ͯ]/g, "");
  t = t.replace(/\bporridge\s*\(\s*(rice|quinoa|millet|buckwheat|amaranth|chia|corn|teff|sorghum)(?:[\s-]*based)?\s*\)/gi, "$1 porridge");
  t = t.replace(/\bgroats?\s*\(\s*(buckwheat|kasha)\s*\)/gi, "$1 groats");
  // "&" and "+" are "and": "corn & flour" is corn and flour, never the safe phrase "corn flour"
  t = t.replace(/[&+]/g, " and ").replace(/ {2,}/g, " ");
  // "cream of mushroom (chicken, celery ...) soup" is thickened with flour
  t = t.replace(/\bcream\s+of\s+[a-z]+(?:\s+[a-z]+)?\s+soup\b/gi, " creamsoup ");
  // "sweet and sour chicken / pork" is one dish (battered), not "sweet" and "sour chicken"
  t = t.replace(/\bsweet\s+(?:and|&|n)\s+sour\s+(chicken|pork)\b/gi, "sweetandsour $1");
  // "Tamari (gluten-free soy sauce)" names the tamari itself as gluten-free soy sauce: a closing label on the tamari ("Tamari (gluten-free)")
  t = t.replace(/\btamari\s*\(\s*((?:certified\s+)?(?:gluten[\s\-‐-―]*free|gf))\s+soy\s+sauce\s*\)/gi, "tamari ($1)");
  // and "Gluten-free soy sauce (tamari)" names the gluten-free soy sauce as tamari: a front label on the tamari
  t = t.replace(/((?:\bcertified\s+)?(?:\bgluten[\s\-‐-―]*free|\bgf))\s+soy\s+sauce\s*\(\s*tamari\s*\)/gi, "$1 tamari");
  // "Tamari GF", "Tamari gluten free", "Tamari [gluten-free]", "Tamari sauce GF": a closing label, the same as "Tamari (gluten-free)"
  t = t.replace(/\btamari(\s+sauce)?\s*\[?\s*((?:certified\s+)?(?:gluten[\s\-‐-―]*free|gf))\s*\]?(?=\s*(?:$|[:,;.]))/gi, "tamari$1 ($2)");
  // soy as a condiment ("light soy", "dark soy", "with soy", "tamari, soy", "tamari soy"): soy sauce, which is gluten. Soy as a food ("soy milk", "soy yogurt") is not.
  t = t.replace(/\b(?:light|dark)\s+soy\b(?!\s+(?:milk|yogurt|yoghurt|protein|beans?|nuts?|flour|lecithin|curls|chunks|mince|crumbles?|sauce))/gi, " soysauce ");
  // (bare "soy" ending a food only beside tamari, or after "with": "Soy" alone, "soy-free" and "Tofu (soy)" are the bean, not a condiment)
  const BARE_SOY = /\bsoy\b(?=\s*(?:$|[,;:)\].!]|\s(?:and|or|with)\b))/gi;
  if (/\btamari\b/i.test(t)) t = t.replace(BARE_SOY, "soysauce");
  t = t.replace(/\bwith\s+soy\b(?=\s*(?:$|[,;:)\].!]|\s(?:and|or)\b))/gi, "with soysauce");
  // "Tortillas, corn" and "Tortilla (corn)" are corn tortillas, the order USDA writes them in. Only when the tortilla starts the line (after an amount) and "corn" ENDS the food:
  // a closing bracket, or the end of the line or a colon and an amount after "Tortillas, corn". "Tortillas, corn, beans, salsa", "Tortillas (corn, or regular)", "Tortillas, corn
  // 1 cup, black beans" and "Tacos: chicken, tortillas, corn: 2" stay tortillas. (Linear: anchored at the start, no nested scan.)
  t = t
    .replace(/^(\s*(?:\d+\s*)?)(tortillas?)\s*\(\s*corn\s*\)/i, "$1corn $2")
    .replace(/^(\s*(?:\d+\s*)?)(tortillas?)\s*,\s*corn(?=\s*(?:$|:\s*\d))/i, "$1corn $2");
  if (/rice cakes?/i.test(t)) t = t.replace(/\b\d+\s*cakes?(?:\s*\(s\))?/gi, " ");
  // "crumble" the verb on a food that is not gluten ("Crumble the tofu", "Crumble and pan-sear", "pan-crumble tempeh", "crumble the feta") is no crumble topping (read before the
  // line is split into parts). Any other "crumble" stays a crumble ("Peach crumble the size of a fist", "Crumble it in").
  t = t.replace(/\b(?:pan[\s-]*)?crumble(?=\s+(?:the\s+)?(?:and pan|tofu|tempeh|feta|goat cheese|blue cheese|cheese|bacon)\b)/gi, "break up");
  // abbreviations, BEFORE "/" is read as a choice: w/o, n/a, u/a, pref., opt., reg. ...; their full stops are no sentence break. "g.f." is the label "gf".
  t = t
    .replace(/\bwith\s*\/\s*without\b/gi, "with or without")
    .replace(/\bw\s*\/\s*o\b/gi, "without")
    .replace(/\b(?:n|u)\s*\/\s*a\b/gi, "unavailable")
    .replace(/\bpref(?:er)?\.(?=\s|$|\W)/gi, "preferably")
    .replace(/\bopt\.(?=\s|$|\W)/gi, " opt ")
    .replace(/\bposs\.(?=\s|$|\W)/gi, " possible ")
    .replace(/\b(reg|norm|std|approx|cert)\.(?=\s|$|\W)/gi, " $1 ")
    .replace(/\be\.g\./gi, "eg")
    .replace(/\bi\.e\./gi, "ie")
    .replace(/\bg\.\s?f\.?(?=\s|$|[^a-z])/gi, "gf")
    .replace(/\bpanko[\s-]+style\b/gi, "pankostyle");
  // a footnote mark on a label ("GF*", "GF†") is a condition: it voids the label
  t = t.replace(/\b(gf|gluten[\s\-‐-―]*free)\s*[*†‡]/gi, "$1 footnoteflag ");
  // any footnote mark or "(see note)" in a labelled line, a question mark, or a label in quotes ("'gluten-free' pasta") is a condition on the label
  if (
    /(?:gluten[\s\-‐-―]*free|\bgf\b)/i.test(t) &&
    /[¹²³⁴†‡^*?`«»]|see note|see below|\bnote\s*\d|\[\s*\d+\s*\]|['"‘’“”]\s*(?:gluten[\s\-‐-―]*free|gf)\s*['"‘’“”]/i.test(t)
  )
    t = `${t} footnoteflag `;
  // glued tokens ("2granola", "40g2 granola") are two words
  t = t.replace(/(\d)([a-z]{2,})/gi, "$1 $2").replace(/([a-z])(\d)/gi, "$1 $2");
  // the only wordings that keep a label: an item that is optional as a whole, or an amount
  t = t.replace(/\b(?:if desired|as desired|as needed|to taste)\b/gi, " ");
  return t;
}

// STRICT LABELS (the gluten-free label design, Nov 30): a gluten-free label counts only in a plain shape, and a word in the line that hedges, negates or offers a choice voids every
// label in the line. Over-rejecting an odd phrasing is acceptable; missing one is not.
const STRICT_HEDGE_WORDS = new Set([
  "if", "ideally", "ideal", "best", "preferably", "norm", "std", "reg", "ordinary", "conventional", "uncertified", "unverified", "never", "nor", "fine", "works", "work",
  "whatever", "cheaper", "swap", "sub", "instead", "else", "otherwise", "contaminated", "contamination", "may", "might", "possibly", "choose", "recommended", "preferred", "required",
  "necessary", "nope", "false", "questionable", "unclear", "uncertain", "unsure", "either", "unless", "available", "unavailable", "substitute", "substituted", "ok", "okay", "ish",
  "isn", "aren", "doesn", "don", "wasn", "weren", "maybe", "hopefully", "facility", "alternatively", "alternative", "similar", "equivalent", "guess", "probably", "usually", "opt",
  "pinch", "backup", "fallback", "but", "pending", "shared", "trace", "traces", "ppm", "style", "type", "kind", "flavour", "flavor", "friendly", "imitation", "inspired",
  "footnoteflag", "possible",
]);
// doubt words: a label that only looks, sounds or claims to be gluten-free, or holds only sometimes
const DOUBT_WORDS = new Set([
  "adjacent", "looking", "lookalike", "knockoff", "option", "options", "alternatives", "sounding", "mostly", "partly", "hopeful", "claimed", "supposedly", "allegedly", "unconfirmed",
  "ready", "upon", "request", "requested", "weekends", "weekend", "weekdays", "sometimes", "occasionally", "seldom", "rarely", "unless",
]);
for (const w of DOUBT_WORDS) STRICT_HEDGE_WORDS.add(w);
// "almost / nearly / sorta / kinda / pseudo / faux / so-called / marketed as" gluten-free, and "reportedly / presumably / typically / usual / everyday / apparently / except"
for (const w of ["almost", "nearly", "sorta", "kinda", "pseudo", "faux", "marketed", "apparently", "reportedly", "presumably", "typically", "usual", "everyday", "except", "allegedly"]) {
  STRICT_HEDGE_WORDS.add(w);
}
const STRICT_HEDGE_PHRASES =
  / (?:where possible|when possible|will do|cross contact|look for|also good|is good|are good|if possible|works too|in a pinch|see note|see below|so called|when you can|if you can|you can find|what you have|whatever you have|whichever you have|you have|on hand|in the pantry|hard to find|can find|if needed|in place of|of choice|your pick|your choice|favorite brand|vs|versus|etc)(?= )/;
// Words that hedge only when they sit on a gluten food, an oat word or the label ("regular oats", "not gluten-free", "check the label", "any oats"), or stand alone as a choice
// ("(not really)"): "with regular milk", "any nut butter", "not too dark", "no crust" and "check sodium" are about something else.
const SCOPED_HEDGE_WORDS = new Set(["regular", "standard", "any", "not", "no", "non", "without", "check"]);
// "no salt", "non-dairy", "without seeds", "no added sugar": the negation is about another food that is not gluten
const NEGATION_SAFE_OBJECT = new Set(["dairy", "sugar", "sugars", "salt", "butter", "cheese", "skin", "dressing", "oil", "oils", "added", "sodium", "seeds"]);
const NEGATION_WORDS = new Set(["no", "non", "without"]);
// what a label is made of, or says about itself
const LABEL_ISH = new Set([
  "gluten", "gf", "free", "certified", "certification", "cert", "label", "labelled", "labeled", "guarantee", "guaranteed", "ppm", "yet", "zzgfzz",
  // what proves a label: "not tested", "no seal", "not from a dedicated bakery", "check allergens / packaging / ingredients"
  "tested", "testing", "verified", "lab", "dedicated", "seal", "certificate", "logo", "claim", "allergens", "allergen", "packaging", "ingredients", "brand", "bakery", "loaf",
]);
// After "regular", "standard" or "normal" only a food that is not gluten keeps a label ("with regular milk", "standard marinara"); anything else is the regular product.
const REGULAR_OK_NEXT = new Set(["milk", "butter", "cream", "yogurt", "cheese", "salt", "sugar", "coffee", "tea", "water", "marinara", "sauce", "size", "portion", "serving", "amount"]);
// Foods that are not gluten, for the other side of a choice ("GF pasta or brown rice"). Anything else (a brand, an abbreviation, "store brand") voids the label.
const KNOWN_SAFE_FOODS = new Set([
  "rice", "quinoa", "potato", "potatoes", "polenta", "lettuce", "cauliflower", "zucchini", "squash", "chicken",
  "turkey", "beef", "pork", "fish", "salmon", "tuna", "shrimp", "tofu", "tempeh", "egg", "eggs", "beans", "bean", "lentils", "lentil", "chickpeas", "chickpea", "buckwheat", "millet",
  "amaranth", "teff", "sorghum", "apple", "apples", "pear", "pears", "banana", "bananas", "berries", "yogurt", "milk", "cheese", "seeds",
  "chia", "flax", "hummus", "avocado", "vegetables", "veggies", "salad", "aminos", "greens", "spinach", "kale", "broccoli", "carrots", "peas", "edamame",
]);
// words that only describe a food: never an alternative food on their own ("Gluten-free pasta or white", "or Greek", "or almond")
const SAFE_MODIFIERS = new Set(["brown", "white", "wild", "jasmine", "basmati", "sweet", "corn", "greek", "almond", "cottage", "coconut", "flakes", "red", "green", "black"]);

const GLUTEN_OR_OAT = (w: string) => partHits(` ${w} `, ALLERGEN_TERMS[GLUTEN]).length > 0;

// Does the line's own text void its gluten-free labels?
function strictLabelsVoided(own: string): boolean {
  const n = normalizeText(own);
  if (STRICT_HEDGE_PHRASES.test(n)) return true;
  const words = n.trim().split(" ");
  // the words of each chunk between punctuation, for "stands alone"
  const chunkOf: number[] = [];
  {
    let c = 0;
    const raw = own.replace(/[,;:()\[\]•→\n]/g, " | ").replace(/[^a-z0-9|]+/gi, " ").trim().split(" ");
    for (const w of raw) {
      if (w === "|") c++;
      else if (w) chunkOf.push(c);
    }
  }
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (STRICT_HEDGE_WORDS.has(w) || /^\d*ppm$/.test(w)) return true;
    // "regular", "standard", "normal" anywhere: the regular product, unless a food that is not gluten follows ("with regular milk"); "regular on weekends", "(standard loaf)" void
    if ((w === "regular" || w === "standard" || w === "normal") && !REGULAR_OK_NEXT.has(words[i + 1] ?? "")) return true;
    if (!SCOPED_HEDGE_WORDS.has(w)) continue;
    let next = words.slice(i + 1, i + 4);
    if (NEGATION_WORDS.has(w)) {
      if (next[0] === "added") next = next.slice(1);
      // "no salt", "non dairy": about another food; "no bread", "without croutons": that gluten food is not there (a negated food, not a hedge)
      if (NEGATION_SAFE_OBJECT.has(next[0] ?? "") || GLUTEN_OR_OAT(next[0] ?? "")) continue;
    }
    if (next.some((x) => LABEL_ISH.has(x))) return true;
    if (w !== "no" && w !== "non" && w !== "without" && next.slice(0, 2).some((x) => GLUTEN_OR_OAT(x))) return true;
    // standing alone in its chunk ("(not really)", "(no)", "regular")
    const chunk = chunkOf[i];
    const rest = words.filter((x, j) => j !== i && chunkOf[j] === chunk && !SMALL_WORDS.has(x) && !STRICT_HEDGE_WORDS.has(x) && !SCOPED_HEDGE_WORDS.has(x));
    if (rest.length === 0 || rest.every((x) => ["really", "necessarily", "officially", "actually", "so", "sure", "always", "quite", "exactly", "too"].includes(x))) return true;
  }
  // "optional" ON the label ("Optional GF: oats", "(gluten-free optional)"), and "try" in front of it ("Try gluten-free oats"); "Optional: GF soy sauce" makes the item optional
  const label = String.raw`(?:certified\s+)?(?:gluten\W*free|gf)`;
  if (new RegExp(String.raw`\b(?:optional(?:ly)?|try)\s+${label}\b`, "i").test(own) || new RegExp(String.raw`\b${label}\W*optional\b`, "i").test(own)) return true;
  // a choice: "or" (or "/") with a label on one side, when the other side is neither a known food that is not gluten nor labelled itself ("Gluten-free oats (or Quaker)", "Rolled
  // or GF oats", "Gluten-free oats / regular"); an amount is no alternative food ("Gluten-free oats (40g) or 1 cup")
  // (a label undercut by a doubt word, "GF-adjacent pasta", is no label)
  const hasLabel = (s: string) => {
    const t = normalizeText(s);
    return / (?:certified gluten free|gluten free|gf) /.test(t) && !t.trim().split(" ").some((x) => STRICT_HEDGE_WORDS.has(x));
  };
  const okOther = (s: string) => {
    const t = normalizeText(s);
    if (hasLabel(s)) return true;
    const words2 = t.trim().split(" ").filter(Boolean);
    if (words2.length > 0 && words2.every((x) => isAmountWord(x) || SMALL_WORDS.has(x))) return true;
    // "fruit and nut", "flakes": a variety of the same product, not another food ("Gluten-free oats or quinoa flakes" is a food)
    if (/ (?:and|&) /.test(t) || (/ flakes /.test(t) && !/ quinoa flakes /.test(t))) return false;
    const stripped = stripPhrases(t, SAFE_PHRASES[GLUTEN] ?? []);
    if (partHits(stripped, ALLERGEN_TERMS[GLUTEN]).length > 0) return false;
    const left = stripped.trim().split(" ").filter((x) => x && !SMALL_WORDS.has(x) && !isAmountWord(x) && !DESCRIPTORS.has(x));
    // a food the safe phrases name ("a corn tortilla", "rice cakes", "lettuce wrap"), or known foods with a head noun ("brown rice"; "white", "greek" or "almond" alone are not)
    const allKnown = left.every((x) => KNOWN_SAFE_FOODS.has(x) || SAFE_MODIFIERS.has(x));
    if (stripped.replace(/\s+/g, " ") !== t.replace(/\s+/g, " ") && allKnown) return true;
    return allKnown && left.some((x) => KNOWN_SAFE_FOODS.has(x));
  };
  const chunks = own.replace(/(\d)\s*\/\s*(\d)/g, "$1 of $2").replace(/\//g, " or ").split(/[,;:()•→\[\]]|\s[-–—]\s|\n/);
  for (let c = 0; c < chunks.length; c++) {
    const m = /\bor\b/i.exec(chunks[c]);
    if (!m) continue;
    let left = chunks[c].slice(0, m.index);
    const right = chunks[c].slice(m.index + m[0].length);
    if (!left.trim()) for (let j = c - 1; j >= 0; j--) if (chunks[j].trim()) { left = chunks[j]; break; }
    if ((hasLabel(left) && !okOther(right)) || (hasLabel(right) && !okOther(left))) return true;
  }
  return false;
}

// A front label and its food (one gluten word in the part): any words may stand between them except an amount or another food ("Gluten-free cinnamon raisin bagel", "Gluten-free
// chickpea pasta" pass; "Gluten-free almond milk oatmeal", "Gluten-free 100g oats", "Gluten-free honey granola" do not). Oats are raw food, so only descriptors, brand names, sizes
// and flavours may stand before them ("Gluten-free maple brown sugar oatmeal" passes, "Gluten-free protein oats" does not).
const FOOD_HEADS = new Set([
  "milk", "yogurt", "yoghurt", "butter", "peanut", "almond", "almonds", "honey", "cheese", "cream", "berries", "nut", "nuts", "jam", "syrup", "fruit", "seeds", "egg", "eggs",
  "chicken", "beef", "turkey", "tuna", "salmon", "ham", "bacon", "sausage", "greek", "parfait", "smoothie", "shake",
  // sauces, dressings and spreads are foods of their own ("Gluten-free roasted red pepper sauce penne", "Gluten-free hummus wrap")
  "sauce", "dressing", "marinade", "seasoning", "glaze", "gravy", "pesto", "salsa", "hummus", "dip", "spread", "vinaigrette", "oil", "marinara",
]);
const OAT_FRONT_OK = new Set([
  "certified", "dry", "rolled", "quick", "instant", "old", "fashioned", "steel", "cut", "cooked", "plain", "whole", "organic", "raw", "uncooked", "jumbo", "cook", "overnight",
  "bob", "s", "red", "mill", "mills", "quaker", "nature", "path", "natures", "glutenfreeda", "gluten", "free",
  "maple", "brown", "sugar", "cinnamon", "vanilla", "apple", "apples", "chocolate", "strawberry", "blueberry", "banana", "peach", "pumpkin", "spice", "original",
]);

// The matched food's words, minus what the line's labels covered. The oat words come off only when the matched food is plain oats ("Oats, rolled, dry", "Cereals, oats, regular
// and quick, not fortified, dry"); a matched oat product ("Cereals, Quaker, Oatmeal Squares", "Bread, oatmeal") is read in full.
const PLAIN_OAT_MATCH = new Set(["cereals", "cereal", "oats", "oat", "oatmeal", "rolled", "regular", "and", "quick", "not", "fortified", "dry", "raw", "cooked", "old", "fashioned",
  "steel", "cut", "instant", "whole", "grain", "plain", "with", "water", "without", "salt", "unenriched", "enriched", "prepared", "uncooked"]);
const PLAIN_CRUMB_MATCH = new Set(["bread", "crumbs", "crumb", "breadcrumbs", "breadcrumb", "panko", "dry", "grated", "plain", "japanese", "style", "unseasoned"]);
// A corn tortilla record ("Tortilla, corn", "Tortillas, ready-to-bake or -fry, corn, without added salt"): every word is one of these, and "corn" is there. "Tortillas, corn and
// flour" or a record with "wheat" is no corn tortilla record.
const CORN_TORTILLA_MATCH = new Set(["tortilla", "tortillas", "corn", "white", "yellow", "blue", "enriched", "unenriched", "plain", "nfs", "soft",
  "baked", "toasted", "warmed", "heated", "fried"]);
// A plain English muffin or sandwich wrap record: the words left once the food's own name is gone.
const PLAIN_MUFFIN_MATCH = new Set(["plain", "enriched", "unenriched", "toasted", "untoasted", "nfs", "white", "commercially", "prepared"]);
const PLAIN_WRAP_MATCH = new Set(["nfs", "plain"]);

// THE RELAXATION GATE (adversarial reviews of 145011ee and d89329aa, Dec 1). Every relaxation (a corn tortilla, tamari, and each record-side "same food" rule) goes through it,
// and since round 7 it is an ALLOWLIST, not a list of bad words:
//   (i) the line is not voided (strictLabelsVoided, relaxGate), and its relaxed part (the line before any "with": a "with X" part is a food of its own, read on its own) holds
//       ONLY the gluten-free label, the relaxed food's own words, an amount, and a few harmless descriptors (lineAllowlisted). Any other word ("classic", "pantry", a brand,
//       "multigrain", "60 40", "part corn", "soy") means no relaxation.
//   (ii) the relaxed food is its part's sole food (checked where the parts are read, glutenWords);
//   (iii) a record-side relaxation also needs the record to hold ONLY its food words, "gluten free" and plain USDA descriptors (recordReadsGf).
// Over-blocking an odd phrasing is acceptable; missing one is not.
const GATE_WORDS = new Set([
  "or", "any", "anything", "sub", "subs", "substitute", "substituted", "else", "whatever", "store", "bought", "storebought", "if", "available", "unavailable", "optional",
  "optionally", "not", "non", "free", "style", "type", "kind", "regular", "standard", "normal", "instead", "alternative", "alternatively", "either", "similar", "like",
]);
function relaxGate(own: string, voided = strictLabelsVoided(own)): boolean {
  if (voided || /[/\\]/.test(own)) return false;
  const n = normalizeText(own).replace(/ (?:certified gluten free|gluten free|gf)(?= )/g, " ");
  return !n.trim().split(" ").some((w) => GATE_WORDS.has(w));
}
// The only words besides the label, the food and an amount that a relaxed part may hold.
const HARMLESS_WORDS = new Set([
  "cooked", "uncooked", "dry", "raw", "warmed", "toasted", "heated", "split", "sliced", "whole", "small", "medium", "large", "mini", "thin", "thick", "white", "yellow", "blue",
  "soft", "inch", "inches", "a", "an",
]);
// A "with X" part beside a RELAXED record (round 8): every word must name a plain food that is not gluten, a plain way of cooking or cutting it, or an amount. A breaded, battered,
// sauced or processed food (gravy, stuffing, nuggets, sausage, veggie burger, falafel, broth, a sauce, soy) means the record is read in full.
const WITH_SAFE_WORDS = new Set([
  // plain meat, fish and eggs
  "chicken", "turkey", "beef", "steak", "pork", "lamb", "fish", "salmon", "tuna", "cod", "tilapia", "halibut", "trout", "sardines", "sardine", "shrimp", "prawns", "scallops",
  "egg", "eggs", "breast", "breasts", "thigh", "thighs", "fillet", "fillets", "tofu",
  // vegetables, fruit, nuts and seeds
  "vegetables", "veggies", "greens", "lettuce", "spinach", "kale", "arugula", "broccoli", "cauliflower", "carrot", "carrots", "peas", "corn", "zucchini", "squash", "tomato",
  "tomatoes", "onion", "onions", "garlic", "pepper", "peppers", "bell", "mushroom", "mushrooms", "cucumber", "celery", "asparagus", "cabbage", "avocado", "jalapeno", "jalapenos",
  "potato", "potatoes", "sweet", "edamame", "apple", "apples", "pear", "pears", "banana", "bananas", "berries", "blueberries", "strawberries", "raspberries", "grapes", "orange",
  "oranges", "mango", "pineapple", "peach", "peaches", "lemon", "lime", "nuts", "almonds", "walnuts", "cashews", "pecans", "pistachios", "peanuts", "seeds", "chia", "flax",
  // grains and beans that are not gluten
  "rice", "quinoa", "beans", "bean", "black", "pinto", "kidney", "lentils", "lentil", "chickpeas", "chickpea", "millet", "buckwheat", "polenta",
  // dairy, fats, herbs and plain spices
  "cheese", "cheddar", "mozzarella", "parmesan", "feta", "yogurt", "milk", "butter", "oil", "olive", "salt", "herbs", "basil", "parsley", "cilantro", "dill", "mint", "oregano",
  "thyme", "rosemary", "ginger", "cumin", "paprika", "turmeric", "cinnamon", "honey", "jam", "jelly", "hummus",
  // how it is cooked or cut, and small words
  "fresh", "frozen", "grilled", "roasted", "steamed", "sauteed", "baked", "boiled", "poached", "chopped", "diced", "minced", "shredded", "ground", "mixed", "plain", "green", "red",
  "brown", "extra", "virgin", "side", "of", "and", "some", "little",
]);
// a ratio or a share is no amount: "60-40", "50/50", "50% corn", "1 to 1", "(1x1)", and any two plain numbers in a row with no unit after them, in any bracket or none ("60 40",
// "[60 40]", ", 60 40:"), or two plain numbers in one bracket ("(60 corn 40)"). "2 (60 g)" and "(2, 60g)" are a count and a weight.
const RATIO_UNIT = /^(?:g|grams?|kg|oz|ounces?|ml|l|cups?|c|tbsp|tsp|tablespoons?|teaspoons?|slices?|scoops?|pieces?|pcs|handfuls?|inch|inches|in|cm|mm|x|each|servings?|portions?)$/;
function hasRatio(own: string): boolean {
  if (/\d\s*(?:[-–—/:%]|\bto\b)\s*\d|\d\s*%/.test(own.replace(/:\s*(?=\d)/g, " ")) || /[([]\s*\d+\s*(?:x|:|\/|-|to)?\s*\d+\s*[)\]]/i.test(own)) return true;
  const bare = (t: string[], i: number) => /^\d+$/.test(t[i] ?? "") && !RATIO_UNIT.test(t[i + 1] ?? "");
  const t = own.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (let i = 0; i + 1 < t.length; i++) if (/^\d+$/.test(t[i]) && bare(t, i + 1)) return true;
  // (a bracket's text holds no other bracket, so an unclosed "(" is never scanned to the end of the line again: linear)
  for (const m of own.matchAll(/[([]([^()[\]]*)[)\]]/g)) {
    const b = m[1].toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (b.filter((_, i) => bare(b, i)).length >= 2) return true;
  }
  return false;
}
// Beside a relaxed record, a protein is a plain protein only when nothing but a plain cooking or cutting word, an amount or a joining word stands right before it, and no dish word
// right after it: "orange chicken", "parmesan chicken", "honey garlic chicken", "pepper steak", "chicken parmesan" and "chicken marsala" are dishes (over-blocking "lemon chicken"
// and "garlic shrimp" is accepted).
const PROTEINS = /^(?:chicken|beef|pork|shrimps?|prawns?|fish|turkey|tofu|lamb|steaks?|salmon|tuna|cod|tilapia|halibut|trout)$/;
const PROTEIN_BEFORE_OK = new Set([
  "grilled", "roasted", "baked", "steamed", "poached", "boiled", "sliced", "diced", "shredded", "chopped", "ground", "lean", "plain", "skinless", "boneless", "raw", "cooked",
  "and", "of", "some", "little", "side", "a", "an",
]);
const PROTEIN_DISH_AFTER = new Set(["parmesan", "parmigiana", "parm", "marsala", "piccata", "katsu"]);
function plainWithPart(part: string): boolean {
  const ws = part.trim().split(" ").filter(Boolean);
  if (!ws.every((w) => WITH_SAFE_WORDS.has(w) || HARMLESS_WORDS.has(w) || isAmountWord(w))) return false;
  for (let i = 0; i < ws.length; i++) {
    if (!PROTEINS.test(ws[i])) continue;
    const before = ws[i - 1];
    if (before !== undefined && !PROTEIN_BEFORE_OK.has(before) && !isAmountWord(before)) return false;
    if (PROTEIN_DISH_AFTER.has(ws[i + 1] ?? "")) return false;
  }
  return true;
}
function lineAllowlisted(own: string, food: RegExp, withParts = false): boolean {
  if (hasRatio(own)) return false;
  const n = normalizeText(own).replace(/ (?:certified gluten free|gluten free|gf)(?= )/g, " ").replace(/ +/g, " ");
  const [first, ...rest] = n.split(/ with (?=[a-z0-9])/);
  const ws = first.trim().split(" ").filter(Boolean);
  if (!(ws.some((w) => food.test(w)) && ws.every((w) => food.test(w) || HARMLESS_WORDS.has(w) || isAmountWord(w)))) return false;
  // beside a relaxed record, every "with X" food (to the end of the line, every later sentence too) must be plain and not gluten
  if (withParts) for (const part of rest) if (!plainWithPart(part)) return false;
  return true;
}
// A mix word in the same food as the tortilla ("Mixed corn tortillas", "Corn tortilla blend", "Corn tortillas (half and half)", "or mixed"). A food joined on with "with", "and"
// and the like is another food ("Corn tortillas with mixed greens"); "or" does not split (it is a choice of the same food).
const TORTILLA_MIX = / (?:mix|mixed|mixture|mixta|mixtas|mezcla|blend|blends|blended|hybrid|combo|half|halves|50) /;
const cornTortillaMixed = (own: string) =>
  normalizeText(own.replace(/[;.!\n]/g, " zzsepzz "))
    .split(/ (?:with|and|plus|on|over|topped|served|alongside|zzsepzz)(?= )/)
    .some((seg) => / tortillas? /.test(` ${seg} `) && TORTILLA_MIX.test(` ${seg} `));
// A corn tortilla may be read as safe (the safe phrase, and the record): the line passes the gate, names no mix, and its corn tortilla part holds only allowlisted words.
const CORN_TORTILLA_WORDS = /^(?:corn|tortillas?)$/;
const cornTortillaOk = (own: string, gate: boolean) => gate && !cornTortillaMixed(own) && lineAllowlisted(own, CORN_TORTILLA_WORDS, true);
// The safe phrase on the line's own words (no record): the same gate, with the allowlist read on each food the line joins on ("Shrimp tacos on corn tortillas" names two foods;
// "Corn tortillas (multigrain)" names one, with an extra word).
const cornSafePhraseOk = (own: string, gate: boolean) =>
  gate &&
  !hasRatio(own) &&
  !cornTortillaMixed(own) &&
  normalizeText(own.replace(/[;.!\n]/g, " zzsepzz "))
    .split(/ (?:with|and|on|over|topped|served|alongside|plus|in|zzsepzz)(?= )/)
    .filter((seg) => / corn tortillas? /.test(` ${seg} `))
    .every((seg) => lineAllowlisted(seg, CORN_TORTILLA_WORDS));
// Does the matched record itself read gluten-free? Only its food words (each once), "gluten free" (once) and plain USDA descriptors may stand in it ("Pasta, gluten free", "Pasta,
// gluten-free, corn, dry"); "ready-to-bake or -fry" and "without added salt" count only as those whole phrases. "not", "style", "option", "claim", "shared facility", "may
// contain", "-ish", "to bake", a lone "without" or any other word means no.
const RECORD_PLAIN_WORDS = new Set(["cooked", "dry", "enriched", "unenriched", "plain", "corn", "rice", "brown", "quinoa", "nfs", "prepared"]);
function recordReadsGf(record: string, food: RegExp): boolean {
  const n = normalizeText(record);
  if ((n.match(/ gluten free /g) ?? []).length !== 1) return false;
  const ws = n.replace(/ gluten free /, " ").replace(/ ready to bake or fry /g, " ").replace(/ without added salt /g, " ").trim().split(" ").filter(Boolean);
  const foods = ws.filter((w) => food.test(w)).map((w) => w.replace(/(?:es|s)$/, ""));
  return foods.length === new Set(foods).size && ws.every((w) => food.test(w) || RECORD_PLAIN_WORDS.has(w));
}
// Removes ONE occurrence of a word or phrase from normalized text (a record-side relaxation covers one food, never every copy: "Pasta, gluten free, and pasta, enriched").
const removeOnce = (text: string, re: RegExp) => text.replace(new RegExp(re.source), " ");
interface Relax {
  // the line's relaxed part holds only the food's words (food), the label, an amount and harmless descriptors, and the line passes relaxGate (i)
  lineOk: (food: RegExp) => boolean;
  // the labelled words whose part has no other food (ii)
  sole: string[];
  // the line's corn tortilla passes cornTortillaOk and is its part's sole food
  cornTortilla: boolean;
  // the line is gluten-free labelled tamari alone, through the gate
  tamari: boolean;
}
// Pasta shapes: a gluten-free label on one covers the word "pasta" in a matched record that reads gluten-free itself ("Pasta, gluten free", "Pasta, gluten-free, corn, dry").
const PASTA_SHAPE = /^(?:spaghetti|penne|fusilli|rotini|macaroni|elbow|elbow macaroni|linguine|fettuccine|rigatoni|farfalle|ziti|orzo)(?:s|es)?(?: pasta(?:s|es)?)?$/;
const PASTA_WORDS = /^(?:spaghetti|penne|fusilli|rotini|macaroni|elbows?|linguine|fettuccine|rigatoni|farfalle|ziti|orzo|pastas?)$/;
const BUN_WORDS = /^(?:burger|hamburger|hot|dog|buns?|rolls?|dinner|bread)$/;
const NOODLE_WORDS = /^(?:soba|udon|ramen|somen|noodles?)$/;
// Breads named for a wheat (or rye) bread: a record that names one is that bread unless it reads gluten-free itself.
const NAMED_WHEAT_BREAD =
  /(?:^| )(?:sourdough|challah|brioche|matz(?:o|oh|ah|a)|panettone|focaccia|ciabatta|naan|pita|baguette|croissant|pumpernickel|lavash|paratha|bialy|stollen|chapati|roti)(?:s|es)?(?: |$)/;
function matchedForGluten(matched: string, covered: string[], relax: Relax): string {
  let text = normalizeText(matched.replace(/\(\s*matched\s*:/i, " "));
  const record = text;
  // the corn tortilla the line names, as its part's sole food, matched to USDA's corn tortilla (labelled or not): the gate, then an allowlist record with ONE tortilla in it
  if (relax.cornTortilla) {
    const words = text.replace(/ ready to bake or fry /g, " ").replace(/ without added salt /g, " ").trim().split(" ").filter(Boolean);
    if (words.includes("corn") && words.every((w) => CORN_TORTILLA_MATCH.has(w)) && words.filter((w) => /^tortillas?$/.test(w)).length === 1) text = removeOnce(text, / tortillas?(?= )/);
  }
  // a gluten-free labelled tamari line matched to USDA's wheat-free tamari ("Soy sauce made from soy (tamari)"); "Soy sauce made from soy and wheat (shoyu)" is read in full
  const tamariRecord = / soy sauce made from soy tamari /.test(text);
  if (relax.tamari && tamariRecord) text = removeOnce(text, / soy sauce made from soy tamari(?= )/);
  if (covered.length === 0) return text;
  const oats = covered.some((w) => /^oat/.test(w) || /oats?$/.test(w) || / oat/.test(w));
  const plainOats = text.trim().split(" ").filter(Boolean).every((w) => PLAIN_OAT_MATCH.has(w) || /^\d+$/.test(w));
  if (oats) return plainOats ? " " : text;
  const sole = relax.sole;
  // the same foods as USDA names them: a labelled English muffin is a PLAIN "Muffin, English" record, and a labelled wrap is a plain "Sandwich wrap" record (that exact phrase
  // only; a grain, flavour or filling in the record, or any other dish record, is read in full)
  if (sole.some((w) => /^english muffins?$/.test(w)) && relax.lineOk(/^(?:english|muffins?)$/) && / muffins? english /.test(text)) {
    const rest = removeOnce(text, / muffins? english(?= )/);
    if (rest.trim().split(" ").filter(Boolean).every((w) => PLAIN_MUFFIN_MATCH.has(w))) text = rest;
  }
  if (sole.some((w) => /^wraps?$/.test(w)) && relax.lineOk(/^wraps?$/) && / sandwich wraps? /.test(text)) {
    const rest = removeOnce(text, / sandwich wraps?(?= )/);
    if (rest.trim().split(" ").filter(Boolean).every((w) => PLAIN_WRAP_MATCH.has(w))) text = rest;
  }
  // Wheat noodles by name in the record (soba, udon, ramen, somen, lo mein, chow mein, egg noodles, "Noodles, egg") make it the regular noodle unless it reads gluten-free: the
  // record is read in full ("Gluten-free noodles (matched: Noodles, japanese, soba, cooked)" is blocked; "Rice noodles" is a safe phrase and passes).
  if (/ (?:soba|udon|ramen|somen|lo mein|chow mein|egg noodles?|noodles? egg) /.test(text) && !recordReadsGf(record, NOODLE_WORDS)) return text;
  // a labelled soba (udon, ramen, somen) matched to a gluten-free record of that noodle, in either word order ("Noodles, soba, gluten free", "Soba noodles, gluten free"): the
  // record's noodle name and its "noodles" are that noodle
  const noodle = sole.find((w) => /^(?:soba|udon|ramen|somen)s?(?: noodles?)?$/.test(w));
  if (noodle && relax.lineOk(NOODLE_WORDS) && recordReadsGf(record, NOODLE_WORDS)) {
    const name = noodle.split(" ")[0].replace(/s$/, "");
    if ((record.match(/ (?:soba|udon|ramen|somen)s?(?= )/g) ?? []).map((x) => x.trim().replace(/s$/, "")).join() === name) {
      text = removeOnce(text, new RegExp(` ${name}s?(?= )`));
      text = removeOnce(text, / noodles?(?= )/);
    }
  }
  // A wheat bread by name in the record (sourdough, challah, brioche, naan ...) is the regular bread unless the record itself reads gluten-free: the label on the line does not
  // cover it ("Gluten-free naan (matched: Naan)" is blocked; "Gluten-free sourdough (matched: Sourdough, gluten free)" passes). The line's own labelled soy sauce is no tamari.
  for (const w of covered) {
    if (NAMED_WHEAT_BREAD.test(w) && !recordReadsGf(record, new RegExp(`^(?:${w.split(" ").map((x) => `${escapeRe(x.replace(/s$/, ""))}s?`).join("|")}|breads?)$`))) continue;
    if (tamariRecord && /^soy sauces?$/.test(w)) continue;
    text = removeOnce(text, termRegex(w));
    if (/s$/.test(w)) text = removeOnce(text, termRegex(w.replace(/s$/, "")));
  }
  // crumbs are the same food however the record names them: labelled breadcrumbs / panko matched to a PLAIN crumb record ("Bread, crumbs, dry, grated, plain"). A seasoned,
  // white-bread, stuffing or crouton record is read in full, and so is any record for a crumble or crumb topping.
  const crumbRecord = / (?:crumbs?|breadcrumbs?|panko) /.test(text) && text.trim().split(" ").every((w) => PLAIN_CRUMB_MATCH.has(w));
  if (crumbRecord && covered.some((w) => /^(?:breadcrumbs?|panko|crumbs?|pankostyle)$/.test(w))) text = text.replace(/ (?:breadcrumbs?|bread|crumbs?|panko)(?= )/g, " ");
  // a labelled pasta shape matched to a gluten-free pasta record: the record's "pasta" is that shape. A regular pasta record ("Pasta, cooked") is read in full.
  if (sole.some((w) => PASTA_SHAPE.test(w)) && relax.lineOk(PASTA_WORDS) && recordReadsGf(record, PASTA_WORDS) && / (?:pastas? gluten free|gluten free pastas?) /.test(text)) {
    text = removeOnce(text, / pastas?(?= )/);
  }
  // the same for a labelled bun or roll and a roll record that reads gluten-free ("Roll, gluten free"); "Roll, white, hamburger bun" and wheat rolls are read in full
  if (
    sole.some((w) => /^(?:(?:burger|hamburger|hot dog) )?buns?$|^(?:(?:dinner|bread) )?rolls?$/.test(w)) &&
    relax.lineOk(BUN_WORDS) &&
    recordReadsGf(record, /^rolls?$/) &&
    / (?:rolls? gluten free|gluten free rolls?) /.test(text)
  ) {
    text = removeOnce(text, / rolls?(?= )/);
  }
  // the same for a labelled sourdough bread and a bread record that reads gluten-free ("Bread, gluten free"); a plain sourdough record is read in full
  if (
    sole.some((w) => /^sourdough breads?$/.test(w)) &&
    relax.lineOk(/^(?:sourdough|breads?)$/) &&
    recordReadsGf(record, /^breads?$/) &&
    / (?:breads? gluten free|gluten free breads?) /.test(text)
  ) {
    text = removeOnce(text, / breads?(?= )/);
  }
  return text.replace(/ cereals? /g, " ").replace(/\s+/g, " ");
}

// "Oatmeal made from certified gluten-free oats", "Overnight oats (certified gluten-free oats)": a label that names the SAME oats the dish is made of covers the dish's oat word. Only
// when the words before the label are one oat dish (exactly one oat word, no joining word, no other food), the label's oats end the food, nothing after names oats, and the line is
// not hedged (strictLabelsVoided).
const OAT_WORDS_RE = String.raw`(?:overnight oats|steel ?cut oats?|oats?|oatmeal|porridge)`;
// the dish: an oat word with at most two plain descriptors before it ("Overnight oats", "Oatmeal", "Steel-cut oats"); "Scottish porridge", "Protein oatmeal", "Big bowl porridge"
// and "Breakfast oats" are not a plain oat dish
const OAT_DISH = new RegExp(
  String.raw`^\s*(?:(?:overnight|rolled|steel|cut|quick|instant|old|fashioned|hot|warm|baked|creamy|simple|classic|plain)\s+){0,2}${OAT_WORDS_RE}\s*$`,
);
const SAME_OAT = new RegExp(
  String.raw`^(.*?)(?:\(\s*|\b(?:made\s+(?:with|from)|cooked\s+with|prepared\s+with)\s+)(?:certified\s+)?(?:gluten[\s\-‐-―]*free|gf)\s+(?:rolled\s+|steel[\s-]*cut\s+|whole\s+|old[\s-]*fashioned\s+|quick\s+)?oats?(?=\s*(?:$|[):;,]|\s\d|\s(?:and|with|plus|in|on|topped)\b))(.*)$`,
  "i",
);
function sameOatFood(own: string): boolean {
  const m = SAME_OAT.exec(own.split("\n")[0]);
  if (!m || own.includes("\n")) return false;
  const before = m[1].toLowerCase();
  const after = m[2].toLowerCase();
  if (!OAT_DISH.test(before) || /\b(?:and|with|or|plus|plain|regular|standard|normal|ordinary)\b|[&+,/]/.test(before)) return false;
  // exactly one oat word in the dish ("Oat porridge prepared with ..." names two)
  if ((before.match(/\b(?:oats?|oatmeal|oatmilks?|porridges?|groats?|oatcakes?|oatbran|steel ?cut)\b/g) ?? []).length !== 1) return false;
  if (FOOD_HEADS.has(before.trim().split(/\s+/)[0]) || /\b(?:milk|bran|flour|cream|latte|groats?|granola|muesli|bars?|bites?|cookies?|cakes?|muffins?|pancakes?|bread)\b/.test(before)) return false;
  if (new RegExp(String.raw`\b${OAT_WORDS_RE}\b`).test(after) || GLUTEN_OR_OAT(normalizeText(after).trim().split(" ")[0] ?? "")) return false;
  return true;
}

// The words of a food part that name a food: not a label word, an amount, a small word or a descriptor.
const foodWordsOf = (t: string) => t.trim().split(" ").filter((w) => w && !LABEL_WORDS.has(w) && !isAmountWord(w) && !SMALL_WORDS.has(w) && !DESCRIPTORS.has(w));

// Every gluten word in the text, or only the first.
function glutenWords(text: string, all: boolean): string[] {
  const found: string[] = [];
  const at = text.search(/\(\s*matched\s*:/i);
  const own = rewriteGluten(at >= 0 ? text.slice(0, at) : text).toLowerCase();
  const matched = at >= 0 ? text.slice(at) : "";
  const voided = strictLabelsVoided(own);
  const gateOwn = relaxGate(own, voided);
  const ownN = normalizeText(own);
  // a corn tortilla is read as safe only through the gate ("Corn tortillas or regular", "Corn tortillas (if available)", "Mixed corn tortillas" are tortillas)
  const namesCorn = / corn tortillas? /.test(ownN);
  const cornOk = namesCorn && cornTortillaOk(own, gateOwn);
  const cornSafe = namesCorn && cornSafePhraseOk(own, gateOwn);
  const safe = (SAFE_PHRASES[GLUTEN] ?? []).filter((p) => !p.startsWith("gluten free ") && (cornSafe || !/^corn tortillas?$/.test(p)));
  const covered: string[] = [];
  // the labelled words that are their part's sole food (gate ii)
  const sole: string[] = [];
  const parts = foodParts(own);
  if (voided) for (const p of parts) p.voided = true;
  const sameOats = !voided && sameOatFood(own);
  // the line is tamari alone: its relaxed part holds tamari, "sauce", the label, an amount and harmless descriptors, nothing else ("Gluten-free tamari: 15g", "GF tamari sauce";
  // no "soy", no "with" part)
  const tamariLine = / tamaris? /.test(ownN) && !/ with /.test(ownN) && lineAllowlisted(own, /^(?:tamaris?|sauces?)$/);
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    // a descriptor after a food ("Gluten-free oats, rolled or quick") describes that food; on its own, or joined on as another food ("... and steel cut"), it is a food
    const joined = ["and", "with", "plus", "&", "+", "topped", "served", "on", "over"].includes(p.sep);
    if (!p.food && !(p.descriptorOnly && (joined || !parts.slice(0, i).some((q) => q.food)))) continue;
    const terms = GF_FLOUR.test(p.text) ? ALLERGEN_TERMS[GLUTEN].filter((t) => !GLUTEN_DISH_WORDS.has(t)) : ALLERGEN_TERMS[GLUTEN];
    const stripped = stripPhrases(p.text, safe);
    // A gluten food after "no" or "without" ("Burger, no bun") still counts, as on master: reading "no X" as absent kept leaking ("no bun, with lettuce, your call", "no bread,
    // with saltines"), so the whole reading was removed (Nov 30). Those few safe lines are blocked on purpose.
    let hits = partHits(stripped, terms);
    // the count of a food already labelled ("Gluten-free crackers: 10 crackers") is its unit
    if (/^ \d+ [a-z]+ $/.test(stripped) && hits.length === 1 && covered.some((w) => w.replace(/s$/, "") === hits[0].word.replace(/s$/, ""))) hits = [];
    // the same oats: the dish's oat word (before the label) is the labelled oats
    if (sameOats && i === 0) {
      const mark = stripped.indexOf(LABEL_MARK);
      const dish = hits.filter((h) => (mark < 0 || h.start < mark) && new RegExp(String.raw`^${OAT_WORDS_RE}$`).test(h.word));
      for (const h of dish) covered.push(h.word);
      hits = hits.filter((h) => !dish.includes(h));
    }
    if (!p.voided) {
      // gochujang (made with wheat or barley) is covered only by a label right in front of it: "Gluten-free gochujang"
      // Tamari is not always wheat-free: it is covered only by a label ON it ("Gluten-free tamari", "Tamari (gluten-free)"), when the line is tamari alone ("tamari sauce" is
      // one food; "Gluten-free tamari almonds" and "Tamari (gluten-free) roasted cashews" are dishes), and only through the relaxation gate.
      const tamariOk = (h: (typeof hits)[number]) => gateOwn && tamariLine && (stripped.includes(`${LABEL_MARK.trimEnd()} ${h.word}`) || p.closingLabel);
      const coverable = hits.filter(
        (h) =>
          !HARD_GLUTEN.includes(h.term) &&
          (h.term !== "gochujang" || stripped.includes(`${LABEL_MARK.trimEnd()} gochujang`)) &&
          (h.term !== "tamari" || tamariOk(h)),
      );
      let cover: (typeof hits)[number] | undefined;
      if (p.frontLabel && hits.length === 1 && coverable.length === 1) {
        // the one gluten word after a label: no amount and no other food between them; before oats, only descriptors, brands, sizes and flavours
        const after = stripped.indexOf(LABEL_MARK) + LABEL_MARK.length - 1;
        const first = hits[0];
        const between = first.start >= after ? stripped.slice(after, first.start).trim().split(" ").filter(Boolean) : null;
        const oat = new RegExp(String.raw`^${OAT_WORDS_RE}`).test(first.word) || /^oat/.test(first.word);
        if (between && between.length <= 5 && !between.some((w) => isAmountWord(w) || FOOD_HEADS.has(w) || w === "zzgfzz") && (!oat || between.every((w) => OAT_FRONT_OK.has(w)))) cover = first;
      }
      if (!cover && p.closingLabel) cover = coverable[coverable.length - 1];
      if (cover) {
        covered.push(cover.word);
        if (foodWordsOf(`${stripped.slice(0, cover.start)} ${stripped.slice(cover.end)}`).length === 0) sole.push(cover.word);
        hits = hits.filter((h) => h !== cover);
      }
    }
    for (const h of hits) {
      found.push(h.word);
      if (!all) return found;
    }
  }
  if (matched) {
    const gate = gateOwn;
    const relax: Relax = {
      lineOk: (food: RegExp) => gate && lineAllowlisted(own, food, true),
      sole,
      cornTortilla: cornOk && parts.some((p) => / corn tortillas? /.test(p.text) && foodWordsOf(p.text.replace(/ corn tortillas?(?= )/, " ")).length === 0),
      // only a pure tamari or tamari-sauce line whose tamari is labelled gluten-free ("Gluten-free tamari: 15g", "GF tamari sauce"); a dish ("Tamari marinade", "Tamari almonds")
      // has other ingredients, and an unlabelled tamari is gluten (above)
      tamari: gate && tamariLine && covered.some((w) => /^tamaris?$/.test(w)),
    };
    // (the corn tortilla safe phrase is never read in the record: a record's corn tortilla is relaxed only by the rule above, once)
    const m = stripPhrases(matchedForGluten(matched, covered, relax), safe.filter((p) => !/^corn tortillas?$/.test(p)));
    for (const h of partHits(m, ALLERGEN_TERMS[GLUTEN])) {
      found.push(h.word);
      if (!all) return found;
    }
  }
  return [...new Set(found)];
}

// Does this text name that allergen group?
export function textHasAllergen(text: string, key: AllergenKey): string | null {
  if (key === GLUTEN) return glutenWords(text, false)[0] ?? null;
  const normalized = stripPhrases(normalizeText(text), SAFE_PHRASES[key] ?? []);
  return firstMatch(normalized, ALLERGEN_TERMS[key]);
}

// EVERY word in the text that names this allergen group (textHasAllergen returns only the first), for checks that compare what a text names with what a recipe lists.
export function allergenWordsIn(text: string, key: AllergenKey): string[] {
  if (key === GLUTEN) return glutenWords(text, true);
  const normalized = stripPhrases(normalizeText(text), SAFE_PHRASES[key] ?? []);
  const found: string[] = [];
  for (const term of ALLERGEN_TERMS[key]) {
    const m = termRegex(term).exec(normalized);
    if (m) found.push(m[0].trim());
  }
  return [...new Set(found)];
}

// FOOD GROUPS people type or save as a dislike ("no pork", "no beef", "no seafood", "no meat"): the group's own words, so bacon, ham and sausage count for "no pork" and steak,
// brisket and jerky for "no beef". A line that names a group word inside a meat-free or other-animal phrase ("turkey sausage", "veggie burger", "tuna steak") is not that group.
const SEAFOOD_TERMS = [...ALLERGEN_TERMS.fish, ...ALLERGEN_TERMS.shellfish];
const PORK_TERMS = ["pork", "bacon", "ham", "sausage", "pepperoni", "prosciutto", "pancetta", "chorizo", "salami", "hot dog", "lard"];
const BEEF_TERMS = [
  "beef", "steak", "sirloin", "ribeye", "ny strip", "strip steak", "brisket", "jerky", "burger", "meatball", "chuck roast", "ground chuck", "flank", "porterhouse", "t bone",
  "short rib", "veal", "tallow",
];
const POULTRY_TERMS = ["chicken", "turkey", "duck", "goose", "poultry", "drumstick", "wings"];
const LAMB_TERMS = ["lamb", "mutton"];
// Phrases that contain a red-meat word but are another food ("turkey sausage", "veggie burger", "tuna steak"): not beef or pork. Poultry and "meat" groups do NOT use these
// (turkey sausage is still meat).
const RED_MEAT_SAFE = [
  "turkey sausage", "chicken sausage", "turkey bacon", "chicken bacon", "turkey ham", "turkey pepperoni", "turkey burger", "chicken burger", "veggie burger", "bean burger",
  "black bean burger", "salmon burger", "tuna burger", "tuna steak", "salmon steak", "fish steak", "swordfish steak", "tofu steak", "cauliflower steak", "portobello steak",
  "turkey meatball", "chicken meatball", "turkey hot dog", "chicken hot dog", "coconut bacon", "tempeh bacon",
];
const FISH_SAFE = [...(SAFE_PHRASES.fish ?? []), ...(SAFE_PHRASES.shellfish ?? [])];
// Every meat word: the general meat list plus all the cuts of the groups above (so a ribeye or a burger is meat too).
const ALL_MEAT_TERMS = [...new Set([...MEAT_TERMS, ...BEEF_TERMS, ...PORK_TERMS, ...POULTRY_TERMS, ...LAMB_TERMS, "venison", "bison"])];
const FOOD_GROUPS: Record<string, { terms: string[]; safe: string[] }> = {
  pork: { terms: PORK_TERMS, safe: RED_MEAT_SAFE },
  beef: { terms: BEEF_TERMS, safe: RED_MEAT_SAFE },
  chicken: { terms: ["chicken", "drumstick", "wings", "poultry"], safe: [] },
  poultry: { terms: POULTRY_TERMS, safe: [] },
  turkey: { terms: ["turkey"], safe: [] },
  lamb: { terms: LAMB_TERMS, safe: [] },
  "red meat": { terms: [...BEEF_TERMS, ...PORK_TERMS, ...LAMB_TERMS, "venison", "bison"], safe: RED_MEAT_SAFE },
  seafood: { terms: SEAFOOD_TERMS, safe: FISH_SAFE },
  meat: { terms: ALL_MEAT_TERMS, safe: [] },
  "animal products": {
    terms: [...ALL_MEAT_TERMS, ...SEAFOOD_TERMS, ...ALLERGEN_TERMS.dairy, ...ALLERGEN_TERMS.egg, "honey"],
    safe: [...FISH_SAFE, ...(SAFE_PHRASES.dairy ?? []), ...(SAFE_PHRASES.egg ?? [])],
  },
};
type RuleEntry = { label: string; key: AllergenKey | null; terms: string[]; group?: boolean; safe?: string[] };
function groupEntry(raw: string): RuleEntry | null {
  const name = raw.trim().toLowerCase().replace(/\s+/g, " ");
  const g = FOOD_GROUPS[name] ?? FOOD_GROUPS[name.replace(/s$/, "")];
  return g ? { label: name, key: null, terms: g.terms, group: true, safe: g.safe } : null;
}

// An allergy item as stored: one of the controlled names, or "other: kiwi" free text.
function allergyTerms(item: string): { label: string; key: AllergenKey | null; terms: string[] } | null {
  const raw = item.trim().toLowerCase();
  if (!raw) return null;
  if (raw.startsWith("other:")) {
    const word = raw.slice("other:".length).trim();
    if (!word) return null;
    const key = ALIASES[word] ?? null;
    return key ? { label: word, key, terms: ALLERGEN_TERMS[key] } : groupEntry(word) ?? { label: word, key: null, terms: [word] };
  }
  const key = (ALLERGEN_KEYS as string[]).includes(raw) ? (raw as AllergenKey) : ALIASES[raw] ?? null;
  return key ? { label: key, key, terms: ALLERGEN_TERMS[key] } : groupEntry(raw) ?? { label: raw, key: null, terms: [raw] };
}

// The controlled allergen groups a client's allergy list covers (a typed alias such as "lactose" or "other: gluten" counts; free text that is no group does not).
export function allergyKeysOf(allergies: string[] | undefined): Set<AllergenKey> {
  const keys = new Set<AllergenKey>();
  for (const item of allergies ?? []) {
    const a = allergyTerms(item);
    if (a?.key) keys.add(a.key);
  }
  return keys;
}

// An intolerance or dislike is whatever the person typed; a known word ("lactose", "gluten") also covers its group.
function looseTerms(item: string): { label: string; key: AllergenKey | null; terms: string[] } | null {
  const raw = item.trim().toLowerCase();
  if (!raw) return null;
  const key = ALIASES[raw] ?? null;
  return key ? { label: raw, key, terms: ALLERGEN_TERMS[key] } : groupEntry(raw) ?? { label: raw, key: null, terms: [raw] };
}

export type DietType = "omnivore" | "vegetarian" | "vegan" | "pescatarian" | "carnivore" | "keto" | "paleo";

export interface FoodRules {
  allergies?: string[];
  intolerances?: string[];
  dislikes?: string[];
  dietType?: string | null;
}

function dietHit(normalized: string, dietType: string | null | undefined): { label: string; matched: string } | null {
  if (dietType !== "vegetarian" && dietType !== "vegan" && dietType !== "pescatarian") return null;
  // "Plant based chicken" is not meat, whatever animal it is named after; only the marked word is cleared.
  const meatText = normalized.replace(NOT_MEAT_RE, " ");
  const meat = firstMatch(meatText, MEAT_TERMS);
  if (meat) return { label: dietType, matched: meat };
  if (dietType === "vegetarian" || dietType === "vegan") {
    const fish = textHasAllergen(normalized, "fish") ?? textHasAllergen(normalized, "shellfish");
    if (fish) return { label: dietType, matched: fish };
  }
  if (dietType === "vegan") {
    const animal = textHasAllergen(normalized, "dairy") ?? textHasAllergen(normalized, "egg") ?? firstMatch(normalized, ["honey"]);
    if (animal) return { label: dietType, matched: animal };
  }
  return null;
}

// CANNED TUNA AND SOY (Code Chat review, Nov 30): major US brands pack canned tuna in "vegetable broth (contains soy)". For a soy ALLERGY (not an intolerance or a dislike), a tuna line
// that is canned, tinned, chunk, pouched or packed counts as soy, and so does any tuna line that does not say it is fresh ("Tuna: 150g", "tuna salad", "tuna melt", "tuna wrap": these
// are canned tuna), unless the line says it has no broth ("in water, no broth"), is packed in olive oil, or is soy-free. Fresh tuna, a tuna steak, ahi, seared tuna, sashimi and
// poke are not canned. The line is read with its matched food (the AI checks append it), so "Fish, tuna, light, canned in water" counts as canned even after "Tuna steak".
const CANNED_TUNA = / tuna(?: [a-z0-9]+){0,8} (?:canned|tinned|cans?|chunk|pouch(?:ed|es)?|packed|in water|in brine|drained)\b| (?:canned|tinned|chunk|chunk light|solid white|light|pouch(?:ed)?|albacore) (?:[a-z0-9]+ ){0,3}tuna\b/;
const FRESH_TUNA = / (?:fresh|steaks?|ahi|seared|sashimi|poke|tartare|tataki|sushi|yellowfin|bluefin|bigeye|skipjack steak) /;
const TUNA_NO_SOY = / (?:no broth|without broth|broth free|in olive oil|packed in olive oil|soy free|no soy) /;
function cannedTunaSoy(normalized: string): boolean {
  if (!/ tuna /.test(normalized) || TUNA_NO_SOY.test(normalized)) return false;
  return CANNED_TUNA.test(normalized) || !FRESH_TUNA.test(normalized);
}

// Every rule a set of text lines breaks. Each line is checked on its own, so the message can name the line.
export function checkLines(lines: string[], rules: FoodRules): AllergenHit[] {
  const hits: AllergenHit[] = [];
  const allergies = (rules.allergies ?? []).map(allergyTerms).filter((x): x is NonNullable<typeof x> => !!x);
  const intolerances = (rules.intolerances ?? []).map(looseTerms).filter((x): x is NonNullable<typeof x> => !!x);
  const dislikes = (rules.dislikes ?? []).map(looseTerms).filter((x): x is NonNullable<typeof x> => !!x);

  for (const line of lines) {
    if (!line || !line.trim()) continue;
    const base = normalizeText(line);
    const test = (entry: RuleEntry, kind: AllergenHit["kind"]) => {
      // A group word inside a meat-free or other-animal phrase ("vegan sausage", "turkey sausage") is not that group.
      // Gluten is read with the line's own gluten-free label (oats, dish words), the same as textHasAllergen.
      if (entry.key === GLUTEN) {
        const g = glutenWords(line, false)[0];
        if (g) hits.push({ kind, label: entry.label, matched: g, line });
        return;
      }
      const text = entry.key ? stripPhrases(base, SAFE_PHRASES[entry.key] ?? []) : entry.group ? stripPhrases(base.replace(NOT_MEAT_RE, " "), entry.safe ?? []) : base;
      const matched = firstMatch(text, entry.terms);
      if (matched) hits.push({ kind, label: entry.label, matched, line });
    };
    for (const a of allergies) {
      const before = hits.length;
      test(a, "allergy");
      // Canned tuna hides soy: for a soy ALLERGY a canned, tinned, chunk or pouch tuna line is soy unless it says how it is packed without it (see cannedTunaSoy).
      if (a.key === "soy" && hits.length === before && cannedTunaSoy(base)) hits.push({ kind: "allergy", label: a.label, matched: "canned tuna (often has soy in its broth)", line });
    }
    for (const i of intolerances) test(i, "intolerance");
    for (const d of dislikes) test(d, "dislike");
    const diet = dietHit(base, rules.dietType);
    if (diet) hits.push({ kind: "diet", label: diet.label, matched: diet.matched, line });
  }
  return hits;
}

export const hasSafetyHit = (hits: AllergenHit[]) => hits.some((h) => h.kind === "allergy");

// One plain sentence for a coach about a hit.
export function describeHit(h: AllergenHit): string {
  switch (h.kind) {
    case "allergy":
      return `contains ${h.matched} (allergy: ${h.label})`;
    case "intolerance":
      return `contains ${h.matched} (intolerance: ${h.label})`;
    case "dislike":
      return `contains ${h.matched} (a food they dislike: ${h.label})`;
    default:
      return `has ${h.matched}, which a ${h.label} client does not eat`;
  }
}
