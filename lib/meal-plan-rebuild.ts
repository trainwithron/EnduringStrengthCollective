import { requestPieces, rulesFromTypedText } from "@/lib/typed-restrictions";

// "Rebuild with their requests" (a client's answers about their meal plan, audit Nov 21): the answers panel asks the meal plan builder on the same page to build again with the client's
// requests in it. One browser event, so the two parts of the page need no shared state.
export const REBUILD_WITH_REQUESTS_EVENT = "spotlight:rebuild-meal-plan";

export interface RebuildWithRequests {
  // What goes into "Favorite foods / specific requests" (comma-separated, the box's own form).
  requests: string;
}

// A client's requests split in two before a rebuild (meal audit Nov 30: "no fish" went into the favorites box as a LIKE of the words "no fish", which matches nothing, so the week
// still offered salmon). What restricts ("no fish", "I'm allergic to shellfish", "dairy-free", "vegetarian") goes into the restrictions note, read by the same reader as the coach's
// own note, so an allergen is never offered and a dislike is left out. Only what asks for a food ("more chicken" as "chicken", "Mexican", "salmon") goes into favorites.
export interface SplitRequests {
  // The restriction pieces as the client wrote them, comma-separated (empty when there are none).
  restrictions: string;
  // The foods asked for, comma-separated, in the favorites box's own form.
  favorites: string;
}

export function splitRequests(text: string | null | undefined): SplitRequests {
  const restrictions: string[] = [];
  const favorites: string[] = [];
  // Split on sentences and commas only: "no nuts and eggs" is one piece, so its "eggs" is never read as a food asked for. A piece with any restriction in it goes to the note whole
  // (the note reader reads its likes as likes too: "more chicken and no fish"). A bare food in a list after a restricting lead ("avoid: dairy, eggs") is carried as out too.
  for (const { text: piece, restricts } of requestPieces(text)) {
    if (restricts) {
      restrictions.push(piece);
      continue;
    }
    // "more chicken please" asks for chicken: the box gets the food, not the wording around it.
    for (const sub of piece.split(/\band\b|&|\/|\bplus\b/i).map((x) => x.trim()).filter(Boolean)) {
      const liked = rulesFromTypedText(sub).likes;
      favorites.push(...(liked.length > 0 ? liked : [sub]));
    }
  }
  const once = (xs: string[]) => [...new Map(xs.map((x) => [x.toLowerCase(), x])).values()];
  return { restrictions: once(restrictions).join(", "), favorites: once(favorites).join(", ") };
}

// The restrictions note with the client's restriction pieces added (a piece it already says is not added twice). The coach sees the note change, and what was understood under it.
export function noteWithRestrictions(note: string, restrictions: string): string {
  const have = new Set(note.split(/[,;\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean));
  const add = restrictions.split(",").map((x) => x.trim()).filter((x) => x && !have.has(x.toLowerCase()));
  return [note.trim(), ...add].filter(Boolean).join(", ");
}

// The requests of the answers still open: each one trimmed, empty ones left out, the same request said twice kept once, one answer per sentence.
export function requestsFromAnswers(answers: { requestsText: string; status: string }[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const a of answers) {
    if (a.status !== "new") continue;
    const text = a.requestsText.trim().replace(/\s+/g, " ");
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
  }
  // Each answer is its own sentence ("; "), so a restricting list in one answer ("no fish, eggs") never carries into the next answer ("quick breakfasts").
  return out.join("; ");
}
