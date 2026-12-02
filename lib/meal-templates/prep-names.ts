// How a preparation sentence names a food line, for the check that the steps name only printed foods (Ron, Dec 1: client meal plan view, item 6; spec C4). Used by the tests
// over every library recipe (prep-names-printed.test.ts, amounts.test.ts); pure.

// The sizes a library recipe is checked at: 0.4 to 2.2 times every target family it serves, every 5 percent (the builder's own grid is 6 sizes).
export const DENSE_SCALES = Array.from({ length: 37 }, (_, i) => Math.round((0.4 + i * 0.05) * 100) / 100);

// Words a line's name is called by in a sentence: the whole name, its first and last words, and a word in brackets ("Whey Protein Isolate" -> "whey"; "Cream of Rice (Dry)"
// -> "cream of rice", "cream"; "White Fish (Cod)" -> "cod"). Descriptors, and words that are also cooking words or other foods' adjectives ("Top Sirloin" -> "top", "Pork
// Shoulder Roast" -> "roast", "Sweet Potato" -> "sweet", "Corn Flakes" -> "flake"), are never a name on their own.
const DESCRIPTORS = new Set(["raw", "fresh", "whole", "large", "liquid", "hass", "atlantic", "mixed", "extra", "virgin", "ground", "lean", "dry", "cooked", "organic", "plain",
  "natural", "grass", "fed", "unsweetened", "nonfat", "low", "fat", "boneless", "skinless", "frozen", "canned", "the", "and", "with"]);
const NOT_A_NAME_ALONE = new Set(["top", "roast", "brown", "sweet", "protein", "chop", "flake", "white", "oil", "steak", "fish", "bean", "rice", "milk", "green", "red", "baby",
  "string", "plant", "pea", "beef", "bell", "hard", "boiled", "egg", "chuck", "russet", "fillet", "thigh", "breast", "isolate", "butter", "seed", "nut", "cheese", "yogurt"]);
const words = (t: string) => t.toLowerCase().replace(/[^a-z ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 && !DESCRIPTORS.has(w));
export function namesOf(name: string): string[] {
  const base = words(name.replace(/\([^)]*\)/g, " "));
  const paren = words(name.match(/\(([^)]*)\)/)?.[1] ?? "");
  const whole = name.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  const one = [base[0], base[base.length - 1], ...paren].filter((w): w is string => !!w && !NOT_A_NAME_ALONE.has(w) && !NOT_A_NAME_ALONE.has(w.replace(/s$/, "")));
  return [...new Set([whole, ...one])].filter((w) => w.length > 2);
}

// "potatoes" is "potato", "berries" is "berry", "whey" is "whey".
export const stem = (w: string) => w.replace(/oes$/, "o").replace(/ies$/, "y").replace(/s$/, "");
// Whether a (plain, lower-case) sentence names this food name.
export const names = (sentence: string, name: string): boolean =>
  new RegExp(`\\b${name.split(" ").map(stem).join(" ")}(?:s|es)?\\b`).test(sentence.split(" ").map(stem).join(" "));

// Foods a sentence may name that no library recipe prints as a line (so the line names above cannot catch them): the salsa's red onion was one (Dec 1). Each is either a
// counted line in that meal or declared in declared-prep.ts with its reason. (Words for a dish the lines make up, "salsa", "dressing", "sauce", are not here.)
export const COOKING_FOODS = [
  "red onion", "onion", "lime", "lime juice", "lemon", "lemon juice", "garlic", "ginger", "cilantro", "parsley", "basil", "mint", "chili", "jalapeno", "teriyaki", "soy sauce",
  "hoisin", "sriracha", "honey", "maple syrup", "vinegar", "broth", "stock", "milk", "cream", "cheese", "parmesan", "feta", "butter", "olive oil", "mayo", "mustard", "ketchup",
  "hummus", "tahini", "pesto", "salt", "pepper", "paprika", "cumin", "cinnamon", "vanilla", "turmeric", "nutritional yeast", "spice", "water", "ice", "tomato", "cucumber",
  "lettuce", "scallion", "green onion", "shallot", "mushroom", "pickle", "olive", "sesame seeds", "coconut", "cocoa", "chocolate", "sugar", "syrup",
];
