// No diet-culture wording reaches a youth plan (a client under 18, or of unknown age not confirmed 18 or older: lib/youth-block.ts mealYouthWording): a meal's NAME is cleaned
// of it ("Skinny Shred Burrito Bowl" -> "Burrito Bowl"); a LINE that uses it ("detox tea") fails the meal with the reason, so it is rewritten or replaced. "Shredded" is a way of
// cutting food and is fine; "light" is dropped from names only ("light mayo" is a food). Kept in its own small file so the library selection (which also runs in the browser)
// uses the very same words as the AI week planner (lib/meal-week/check.ts re-exports these).
const YOUTH_WORDS = /\b(?:diet|dieting|low[- ]?cal(?:orie)?s?|skinny|cutting|shreds?|fat[- ]?burn(?:er|ers|ing)?|detox\w*|weight[- ]loss|slim(?:ming)?|guilt[- ]free)\b/gi;
const YOUTH_NAME_ONLY = /\blight\b/gi;

export function youthName(name: string): string {
  const cleaned = name
    .replace(YOUTH_WORDS, " ")
    .replace(YOUTH_NAME_ONLY, " ")
    .replace(/\s+([,&+/-])(?=\s*(?:[,&+/-]|$))/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,&+/-]+|[\s,&+/-]+$/g, "")
    .trim();
  if (!/[a-z]/i.test(cleaned)) return "Meal";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

// The first diet word a meal's lines use, as a reason, or null.
export function youthWordingProblem(lines: string[]): string | null {
  for (const l of lines) {
    const m = new RegExp(YOUTH_WORDS.source, "i").exec(l.replace(/<[^>]+>/g, ""));
    if (m) return `"${m[0].toLowerCase()}" is diet wording, kept off plans for clients under 18`;
  }
  return null;
}

// A starter meal's cooking note ("<strong>Preparation:</strong> ... slow-cook it and shred it"): how to make the meal, not a food line.
const PREP_NOTE = /^\s*<strong>\s*Preparation:\s*<\/strong>/i;
export const isPrepNote = (line: string): boolean => PREP_NOTE.test(line);

// The same check on a meal's FOOD lines only: a starter meal's own cooking note is skipped ("shred it" is how to cut the beef, not diet talk: two starter chuck-roast meals were
// dropped for youth plans, Commander review Dec 6). Only that note: the first line the starter library's own template writes (starterMeal: the meal came from the library's code,
// source "library"). A coach's recipe and an AI meal have no such note, so a line a coach labelled "Preparation" is read like any other (review, Dec 6). A diet word in a food
// line still fails the meal, and the name is still cleaned (youthNamed).
export function youthFoodLinesProblem(lines: string[], starterMeal: boolean): string | null {
  return youthWordingProblem(starterMeal && lines.length > 0 && isPrepNote(lines[0]) ? lines.slice(1) : lines);
}

// The option with its name cleaned for a youth plan (the same object when nothing changes).
export function youthNamed<T extends { recipeName: string }>(o: T): T {
  const name = youthName(o.recipeName);
  return name === o.recipeName ? o : { ...o, recipeName: name };
}
