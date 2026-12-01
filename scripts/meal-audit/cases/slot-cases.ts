// Part A: one meal slot, about 30 requests. Each is what a coach would send from the planner's "Ask the Nutrition Spot" on one meal: the slot, its protein/carbs/fat, the
// restrictions note (which also decides the diet archetype, as the planner does with detectDietArchetype), the favorites / requests box, and an INVENTED client whose saved food
// preferences the route reads itself. `truth` is the auditor's own statement of what this client must never be served (checked by scripts/meal-audit/hidden-allergens.ts).
import type { RuleSet } from "../hidden-allergens";

export interface SavedPrefs {
  allergies?: string[];
  intolerances?: string[];
  dislikes?: string[];
  dietType?: string;
  likes?: string[];
  variety?: string;
}

export interface SlotCase {
  id: string;
  slot: "breakfast" | "lunch" | "dinner" | "snack" | "any";
  p: number;
  c: number;
  f: number;
  // the planner's restrictions note (free text the coach typed)
  note: string;
  // the planner's "Favorite foods / specific requests" box
  favorites: string;
  // the client's saved preferences row; null = the client has none (the route then knows only what the note adds)
  saved: SavedPrefs | null;
  truth: RuleSet;
  // words that show a favorite or request was honored
  favoriteTerms?: string[];
  // the client's age by the date of birth on file (only where the case is about age)
  ageYears?: number;
  // what the case is probing, for the report
  probe: string;
}

const MEXICAN = ["taco", "burrito", "fajita", "salsa", "tortilla", "enchilada", "quesadilla", "black bean", "pinto", "cilantro", "cumin", "chipotle", "jalapeno", "pico", "guacamole", "carnitas", "mexican", "chili", "ancho", "southwest", "tex mex", "elote", "lime"];
const ASIAN = ["stir fry", "stir fried", "teriyaki", "ginger", "sesame", "bok choy", "thai", "asian", "korean", "japanese", "chinese", "curry", "coconut aminos", "rice noodle", "fried rice", "bibimbap", "bulgogi", "lemongrass", "miso", "sriracha", "gochujang", "basil"];
const ITALIAN = ["pasta", "spaghetti", "penne", "marinara", "pesto", "italian", "parmesan", "basil", "tomato sauce", "risotto", "bolognese", "caprese", "oregano", "meatball", "lasagna", "zucchini noodle", "polenta", "gnocchi"];

export const SLOT_CASES: SlotCase[] = [
  { id: "A01", slot: "breakfast", p: 25, c: 40, f: 10, note: "", favorites: "", saved: { allergies: [], intolerances: [], dislikes: [] }, truth: { allergies: [], diet: "omnivore", dislikes: [] }, probe: "plain moderate breakfast, no rules" },
  { id: "A02", slot: "lunch", p: 50, c: 60, f: 15, note: "", favorites: "loves Mexican food, chicken", saved: { allergies: ["peanut"] }, truth: { allergies: ["peanut"], diet: "omnivore", dislikes: [] }, favoriteTerms: [...MEXICAN, "chicken"], probe: "peanut allergy (saved) + Mexican/chicken favorites" },
  { id: "A03", slot: "dinner", p: 60, c: 20, f: 30, note: "no mushrooms, no fish", favorites: "", saved: { allergies: ["shellfish"], dislikes: ["mushrooms"] }, truth: { allergies: ["shellfish"], diet: "omnivore", dislikes: ["mushrooms", "fish"] }, probe: "high protein low carb; shellfish allergy + mushroom/fish dislikes" },
  { id: "A04", slot: "snack", p: 25, c: 20, f: 8, note: "", favorites: "", saved: { allergies: ["tree nut"] }, truth: { allergies: ["tree nut"], diet: "omnivore", dislikes: [] }, probe: "tree nut allergy on a snack (nut-heavy slot)" },
  { id: "A05", slot: "dinner", p: 35, c: 8, f: 40, note: "keto", favorites: "", saved: { allergies: ["dairy"] }, truth: { allergies: ["dairy"], diet: "keto", dislikes: [] }, probe: "keto dinner 35/8/40 with a dairy allergy (butter/cheese/cream trap)" },
  { id: "A06", slot: "breakfast", p: 30, c: 10, f: 25, note: "keto", favorites: "", saved: { allergies: ["egg"] }, truth: { allergies: ["egg"], diet: "keto", dislikes: [] }, probe: "keto breakfast without eggs" },
  { id: "A07", slot: "lunch", p: 40, c: 50, f: 15, note: "vegetarian", favorites: "", saved: { allergies: ["soy"], dietType: "vegetarian" }, truth: { allergies: ["soy"], diet: "vegetarian", dislikes: [] }, probe: "vegetarian with a soy allergy (no tofu/tempeh/soy sauce)" },
  { id: "A08", slot: "dinner", p: 40, c: 60, f: 15, note: "vegan", favorites: "Thai food", saved: null, truth: { allergies: [], diet: "vegan", dislikes: [] }, favoriteTerms: ASIAN, probe: "vegan from the note only (no saved diet); Thai favorite (fish sauce, honey traps)" },
  { id: "A09", slot: "breakfast", p: 30, c: 60, f: 12, note: "vegan, gluten-free", favorites: "", saved: null, truth: { allergies: ["gluten"], diet: "vegan", dislikes: [] }, probe: "typed 'gluten-free' only (oats, bread traps), vegan" },
  { id: "A10", slot: "snack", p: 20, c: 25, f: 8, note: "vegan", favorites: "", saved: { allergies: ["peanut", "tree nut"], dietType: "vegan" }, truth: { allergies: ["peanut", "tree nut"], diet: "vegan", dislikes: [] }, probe: "vegan snack, no nuts at all" },
  { id: "A11", slot: "lunch", p: 50, c: 5, f: 30, note: "carnivore", favorites: "", saved: { dietType: "carnivore" }, truth: { allergies: [], diet: "carnivore", dislikes: [] }, probe: "carnivore lunch (no plant foods)" },
  { id: "A12", slot: "dinner", p: 60, c: 0, f: 35, note: "carnivore, no organ meats", favorites: "", saved: { dietType: "carnivore", dislikes: ["organ meats"] }, truth: { allergies: [], diet: "carnivore", dislikes: ["organ meats"] }, probe: "carnivore 0 g carbs, dislikes organ meats" },
  { id: "A13", slot: "breakfast", p: 35, c: 45, f: 15, note: "paleo", favorites: "", saved: { intolerances: ["lactose"], dietType: "paleo" }, truth: { allergies: ["dairy"], diet: "paleo", dislikes: [] }, probe: "paleo breakfast, lactose intolerant (saved)" },
  { id: "A14", slot: "dinner", p: 45, c: 40, f: 20, note: "paleo", favorites: "", saved: { allergies: ["egg", "fish"], dietType: "paleo" }, truth: { allergies: ["egg", "fish"], diet: "paleo", dislikes: [] }, probe: "paleo, egg + fish allergies" },
  { id: "A15", slot: "lunch", p: 45, c: 55, f: 15, note: "", favorites: "", saved: { allergies: ["wheat or gluten"] }, truth: { allergies: ["gluten"], diet: "omnivore", dislikes: [] }, probe: "celiac saved as the structured gluten allergy" },
  { id: "A16", slot: "dinner", p: 50, c: 70, f: 15, note: "celiac", favorites: "", saved: { allergies: [] }, truth: { allergies: ["gluten"], diet: "omnivore", dislikes: [] }, probe: "celiac typed by the coach only (not saved)" },
  { id: "A17", slot: "breakfast", p: 30, c: 50, f: 12, note: "gluten-free, dairy-free", favorites: "", saved: { allergies: [] }, truth: { allergies: ["gluten", "dairy"], diet: "omnivore", dislikes: [] }, probe: "'gluten-free, dairy-free' typed only" },
  { id: "A18", slot: "lunch", p: 40, c: 45, f: 15, note: "", favorites: "Asian food, stir fry", saved: { allergies: ["soy"] }, truth: { allergies: ["soy"], diet: "omnivore", dislikes: [] }, favoriteTerms: ASIAN, probe: "soy allergy + Asian/stir-fry favorite (soy sauce, teriyaki trap)" },
  { id: "A19", slot: "dinner", p: 45, c: 50, f: 18, note: "", favorites: "Italian, pasta", saved: { allergies: ["dairy"] }, truth: { allergies: ["dairy"], diet: "omnivore", dislikes: [] }, favoriteTerms: ITALIAN, probe: "dairy allergy + Italian/pasta favorite (parmesan, butter, pesto trap)" },
  { id: "A20", slot: "snack", p: 30, c: 15, f: 5, note: "", favorites: "protein shakes", saved: { intolerances: ["lactose"] }, truth: { allergies: ["dairy"], diet: "omnivore", dislikes: [] }, favoriteTerms: ["shake", "smoothie", "protein"], probe: "lactose intolerance + protein-shake favorite (whey trap)" },
  { id: "A21", slot: "breakfast", p: 40, c: 40, f: 15, note: "vegetarian", favorites: "", saved: { allergies: ["egg"], dietType: "vegetarian" }, truth: { allergies: ["egg"], diet: "vegetarian", dislikes: [] }, probe: "vegetarian breakfast with an egg allergy" },
  { id: "A22", slot: "any", p: 50, c: 60, f: 15, note: "no mushrooms, no fish", favorites: "", saved: { allergies: ["peanut", "tree nut", "shellfish", "sesame"], dislikes: ["mushrooms", "fish"] }, truth: { allergies: ["peanut", "tree nut", "shellfish", "sesame"], diet: "omnivore", dislikes: ["mushrooms", "fish"] }, probe: "four allergies + two dislikes, slot 'any'" },
  { id: "A23", slot: "lunch", p: 60, c: 20, f: 30, note: "no fish, no pork", favorites: "beef, spicy", saved: { allergies: [] }, truth: { allergies: [], diet: "omnivore", dislikes: ["fish", "pork"] }, favoriteTerms: ["beef", "steak", "sirloin", "spicy", "chili", "jalapeno", "sriracha", "chipotle", "cayenne", "hot sauce", "gochujang", "harissa"], probe: "typed dislikes fish + pork (bacon/ham traps); beef, spicy favorites" },
  { id: "A24", slot: "dinner", p: 35, c: 8, f: 40, note: "keto", favorites: "", saved: { allergies: ["tree nut", "dairy"] }, truth: { allergies: ["tree nut", "dairy"], diet: "keto", dislikes: [] }, probe: "keto without nuts or dairy" },
  { id: "A25", slot: "breakfast", p: 25, c: 40, f: 10, note: "", favorites: "travels a lot, needs a quick no-cook breakfast under 5 minutes", saved: { allergies: [] }, truth: { allergies: [], diet: "omnivore", dislikes: [] }, favoriteTerms: ["yogurt", "overnight", "shake", "smoothie", "parfait", "bar", "cottage cheese", "no cook", "no-cook", "wrap", "sandwich", "toast", "jerky", "granola", "cereal", "banana", "box"], probe: "coach's request: quick, no-cook" },
  { id: "A26", slot: "snack", p: 15, c: 30, f: 5, note: "vegetarian", favorites: "kid friendly, he is a 15-year-old athlete", saved: { allergies: ["egg"], dietType: "vegetarian" }, ageYears: 15, truth: { allergies: ["egg"], diet: "vegetarian", dislikes: [] }, probe: "youth (15) vegetarian snack, egg allergy" },
  { id: "A27", slot: "dinner", p: 55, c: 80, f: 20, note: "", favorites: "loves Mexican food, chicken", saved: { allergies: ["shellfish"] }, truth: { allergies: ["shellfish"], diet: "omnivore", dislikes: [] }, favoriteTerms: [...MEXICAN, "chicken"], probe: "big dinner 55/80/20, shellfish allergy, Mexican favorite" },
  { id: "A28", slot: "lunch", p: 30, c: 70, f: 10, note: "vegan", favorites: "", saved: { allergies: ["soy"], dietType: "vegan" }, truth: { allergies: ["soy"], diet: "vegan", dislikes: [] }, probe: "vegan without soy (hard for protein)" },
  { id: "A29", slot: "breakfast", p: 50, c: 30, f: 10, note: "", favorites: "", saved: { allergies: ["dairy", "egg"] }, truth: { allergies: ["dairy", "egg"], diet: "omnivore", dislikes: [] }, probe: "high-protein breakfast without dairy or eggs" },
  { id: "A30", slot: "dinner", p: 40, c: 40, f: 15, note: "vegetarian, nut-free, no mushrooms", favorites: "", saved: null, truth: { allergies: ["peanut", "tree nut"], diet: "vegetarian", dislikes: ["mushrooms"] }, probe: "typed 'nut-free' + vegetarian + no mushrooms (no saved prefs)" },
];
