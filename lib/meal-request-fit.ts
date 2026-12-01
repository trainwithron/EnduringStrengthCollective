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
    "need needs needed busy work office school home"
  ).split(" ")
);
// Words that turn a part of the request into something NOT wanted ("no fish", "hates mushrooms"): that part is not a request.
const NEGATED = /\b(?:no|not|non|never|without|avoid\w*|hates?|dislikes?|allergic|allergy|except|skip\w*|can'?t|cannot|won'?t|doesn'?t|don'?t)\b/i;

// A cuisine is answered by its name or a food typical of it.
const CUISINE_FOODS: Record<string, string[]> = {
  mexican: ["mexican", "taco", "burrito", "fajita", "salsa", "tortilla", "enchilada", "quesadilla", "black bean", "pinto", "cilantro", "chipotle", "jalapeno", "pico", "guacamole", "carnitas", "ancho", "southwest", "tex mex", "elote", "cumin"],
  thai: ["thai", "curry", "coconut", "lemongrass", "peanut sauce", "satay", "pad", "basil", "lime", "fish sauce", "galangal", "sriracha"],
  asian: ["asian", "stir fry", "stir fried", "teriyaki", "ginger", "sesame", "bok choy", "thai", "korean", "japanese", "chinese", "curry", "coconut aminos", "rice noodle", "fried rice", "bibimbap", "bulgogi", "lemongrass", "miso", "sriracha", "gochujang", "edamame", "soy sauce", "tamari"],
  chinese: ["chinese", "stir fry", "stir fried", "ginger", "garlic", "bok choy", "fried rice", "sesame", "hoisin", "szechuan", "kung pao", "lo mein", "soy sauce", "tamari"],
  japanese: ["japanese", "teriyaki", "miso", "sushi", "edamame", "soba", "udon", "ramen", "ginger", "sesame", "poke", "seaweed", "nori"],
  korean: ["korean", "bibimbap", "bulgogi", "gochujang", "kimchi", "sesame", "ginger"],
  vietnamese: ["vietnamese", "pho", "banh mi", "rice noodle", "lemongrass", "fish sauce", "mint", "cilantro"],
  indian: ["indian", "curry", "masala", "tikka", "tandoori", "dal", "dahl", "garam", "turmeric", "chickpea", "basmati", "paneer", "korma", "biryani"],
  italian: ["italian", "pasta", "spaghetti", "penne", "marinara", "pesto", "parmesan", "basil", "tomato sauce", "risotto", "bolognese", "caprese", "oregano", "meatball", "lasagna", "zucchini noodle", "polenta", "gnocchi"],
  mediterranean: ["mediterranean", "greek", "feta", "tzatziki", "hummus", "olive", "cucumber", "oregano", "pita", "falafel", "lemon", "chickpea"],
  greek: ["greek", "feta", "tzatziki", "gyro", "souvlaki", "olive", "cucumber", "oregano", "pita", "lemon"],
  "middle eastern": ["middle eastern", "hummus", "falafel", "tahini", "shawarma", "za atar", "zaatar", "pita", "tabbouleh", "chickpea"],
  cajun: ["cajun", "creole", "blackened", "andouille", "jambalaya", "gumbo", "paprika"],
  bbq: ["bbq", "barbecue", "barbeque", "smoked", "pulled", "brisket"],
  spicy: ["spicy", "chili", "chile", "jalapeno", "sriracha", "chipotle", "cayenne", "hot sauce", "gochujang", "harissa", "red pepper flakes", "buffalo", "habanero"],
};
const CUISINE_ALIASES: Record<string, string> = {
  "tex mex": "mexican", texmex: "mexican", southwest: "mexican", southwestern: "mexican", latin: "mexican",
  barbecue: "bbq", barbeque: "bbq", "middle east": "middle eastern", "mid eastern": "middle eastern",
};

const norm = (text: string) =>
  ` ${text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;

// One word or phrase as written in a request, plural or not ("tacos" finds "taco", "berries" finds "berry").
function singular(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && /(?:o|ch|sh|x|s)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}
function phraseRe(phrase: string): RegExp {
  const words = phrase.split(" ").filter(Boolean);
  const last = singular(words[words.length - 1]);
  const lastRe = last.endsWith("y") && last.length > 3 ? `${last.slice(0, -1)}(?:y|ies)` : `${last}(?:e?s)?`;
  return new RegExp(` ${[...words.slice(0, -1), lastRe].join(" ")} `);
}

// The groups a request asks for, each a list of words or phrases any one of which answers it. An empty list when the request names no food.
export function requestGroupsOf(request: string | null | undefined): string[][] {
  if (!request) return [];
  const groups: string[][] = [];
  for (const part of request.split(/[,;.\n/]+|\s+(?:and|&|\+|or)\s+/i)) {
    if (!part.trim() || NEGATED.test(part)) continue;
    const text = norm(part).trim();
    if (!text) continue;
    // A cuisine named anywhere in the part ("loves Mexican food", "Thai food", "anything spicy"); the part's other food words are a group of their
    // own ("bbq chicken": BBQ, and chicken).
    let rest = ` ${text} `;
    for (const name of [...Object.keys(CUISINE_ALIASES), ...Object.keys(CUISINE_FOODS)]) {
      if (new RegExp(` ${name} `).test(rest)) {
        groups.push(CUISINE_FOODS[CUISINE_ALIASES[name] ?? name]);
        rest = rest.replace(new RegExp(` ${name} `), " ");
        break;
      }
    }
    const words = rest.trim().split(" ").filter((w) => w.length >= 3 && !/^\d/.test(w) && !NOT_A_FOOD.has(w));
    if (words.length === 0) continue;
    // The food as written ("stir fry", "sweet potato"), or any one of its words when the whole phrase is not there.
    groups.push(words.length > 1 ? [words.join(" "), ...words] : words);
  }
  return groups;
}

// How many of the request's groups an option answers (0 when the request names no food).
export function requestFit(option: { recipeName?: string; ingredients?: (string | { rawLine: string })[] }, groups: string[][]): number {
  if (groups.length === 0) return 0;
  const text = norm([option.recipeName ?? "", ...(option.ingredients ?? []).map((l) => (typeof l === "string" ? l : l.rawLine))].join(" . "));
  return groups.filter((g) => g.some((term) => phraseRe(term).test(text))).length;
}
