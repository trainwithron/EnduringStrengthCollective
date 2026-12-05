// The week planner's note and the allergens it mentions (Ron, Dec 4: the SIMPLE design). A coach's note never makes a rule silently: it reaches the AI as context. Every
// allergen group it mentions, whatever the wording, is asked about under the note ("Your note mentions eggs. Is that an allergy?"): [Add egg allergy] saves it on the client's
// allergies, [No, it's fine] lets it go for this note text, and until one is pressed the group is kept out of this build as an allergy (the safe side). Pure, except
// addAllergyTo, which takes the database client it saves through.
import { MAX_ALLERGY_ITEMS } from "@/lib/nutrition-preferences";
import { allergenMentions } from "@/lib/typed-restrictions";

// "Your note mentions {eggs}."
export const MENTION_NAME: Record<string, string> = {
  egg: "eggs",
  dairy: "dairy",
  fish: "fish",
  shellfish: "shellfish",
  peanut: "peanuts",
  "tree nut": "tree nuts",
  soy: "soy",
  "wheat or gluten": "wheat or gluten",
  sesame: "sesame",
};
// "[Add {egg} allergy]"
export const ALLERGY_WORD: Record<string, string> = {
  egg: "egg",
  dairy: "dairy",
  fish: "fish",
  shellfish: "shellfish",
  peanut: "peanut",
  "tree nut": "tree nut",
  soy: "soy",
  "wheat or gluten": "gluten",
  sesame: "sesame",
};

// The allergen groups the client's saved allergies and intolerances already keep out ("egg", "other: almonds" -> tree nut, an intolerance "lactose" -> dairy).
export function coveredGroups(allergies: string[], intolerances: string[]): string[] {
  const named = allergenMentions([...allergies.map((a) => a.replace(/^other:\s*/i, "")), ...intolerances].join(". "));
  return [...new Set([...allergies.map((a) => a.toLowerCase()), ...named])];
}

// The groups the note mentions that are still waiting for the coach: not already kept out, and not answered "No, it's fine" for this very note text. `dismissed` maps a group
// to the note text it was dismissed for (a changed note asks again).
export function pendingMentions(notes: string, covered: string[], dismissed: Record<string, string>): string[] {
  const text = notes.trim();
  return allergenMentions(text).filter((k) => !covered.includes(k) && dismissed[k] !== text);
}

// The allergies a build keeps out: the saved allergies, the intolerances (kept out as strictly), and the note's unanswered mentions.
export function buildAllergies(saved: string[], intolerances: string[], notes: string, dismissed: Record<string, string>): string[] {
  return [...new Set([...saved, ...intolerances, ...pendingMentions(notes, coveredGroups(saved, intolerances), dismissed)])];
}

// [Add egg allergy]: the group is added to the client's saved allergies (the same column the coach's Preferences and the client's own allergy chips save), never dropping one
// already there. Returns the saved list, or the reason it could not be saved.
export interface PrefsTable {
  from(table: "client_nutrition_preferences"): {
    select(cols: "allergies"): { eq(col: "athlete_id", v: string): { maybeSingle(): PromiseLike<{ data: { allergies: string[] | null } | null; error: unknown }> } };
    update(row: { allergies: string[] }): { eq(col: "athlete_id", v: string): { select(cols: "athlete_id"): PromiseLike<{ data: unknown[] | null; error: unknown }> } };
  };
}
export async function addAllergyTo(db: PrefsTable, athleteId: string, group: string): Promise<{ allergies: string[] } | { error: string }> {
  const failed = { error: "Couldn't save the allergy. Check your connection and try again." };
  const { data, error } = await db.from("client_nutrition_preferences").select("allergies").eq("athlete_id", athleteId).maybeSingle();
  if (error || !data) return failed;
  const current = data.allergies ?? [];
  if (current.some((a) => a.toLowerCase() === group)) return { allergies: current };
  if (current.length >= MAX_ALLERGY_ITEMS) return { error: `The allergy list is full (${MAX_ALLERGY_ITEMS} at most). Change it under Preferences.` };
  const next = [...current, group];
  const saved = await db.from("client_nutrition_preferences").update({ allergies: next }).eq("athlete_id", athleteId).select("athlete_id");
  if (saved.error || !saved.data || saved.data.length === 0) return failed;
  return { allergies: next };
}

// [No, it's fine]: the group is let go for this note text (a changed note asks again).
export const withDismissed = (dismissed: Record<string, string> | undefined, group: string, notes: string): Record<string, string> => ({ ...(dismissed ?? {}), [group]: notes.trim() });
