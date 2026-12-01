// The coach's typed note ("no dairy, peanut allergy, hates mushrooms, vegetarian") as food rules. The planner's note field used to pick only the diet and the macro split; the
// library-first builder reads rules, so the note is turned into rules here and MERGED with the client's saved ones. An allergen group the note names becomes an ALLERGY (the safe
// side: a hard drop), a diet word sets the diet, and any other food named becomes a dislike. Nothing here is saved: it only shapes the meals offered in this build.
import { ALLERGEN_KEYS, allergyKeysOf, textHasAllergen, type FoodRules } from "@/lib/allergen-check";

export interface TypedRules {
  allergies: string[];
  dislikes: string[];
  dietType: string | null;
  // Foods the note says the client LIKES ("loves cheese"): these only boost a meal, they are never a restriction.
  likes: string[];
}

const DIET_WORDS: [RegExp, string][] = [
  [/\bvegan\b/, "vegan"],
  // "Plant-based" as a way of eating is vegan (the safe side).
  [/\bplant ?based\b/, "vegan"],
  [/\bvegetarian\b/, "vegetarian"],
  [/\bpesc(?:a|e)tarian\b/, "pescatarian"],
  [/\bketo\b/, "keto"],
  [/\bpaleo\b/, "paleo"],
  [/\bcarnivore\b/, "carnivore"],
];

const FILLER = /^(?:none|n\/a|na|nothing|restrictions?|allergies|allergy|preferences?|omnivore|eats everything|normal|no|n|a|please|thanks|thank you|ok|okay)$/;
// Who the note is about ("I'm", "she is", "client has"), before what they avoid or like: taken off so "she's allergic to shellfish" reads like "allergic to shellfish".
const SUBJECT = /^(?:i'?m|i am|i have|i|he'?s|he is|he has|he|she'?s|she is|she has|she|they'?re|they are|they have|they|the client is|the client has|client is|client has|has(?: an?)?|is)\s+/;
const LEAD =
  /^(?:no more|no|not|never|without|avoid(?:s|ing)?|allergic to|allergy to|allergies to|allergies|allergy|intolerant to|intolerance to|sensitive to|doesn'?t eat|does not eat|dont eat|don'?t eat|do not eat|won'?t eat|will not eat|doesn'?t like|does not like|dont like|don'?t like|do not like|doesn'?t want|does not want|dont want|don'?t want|do not want|not a fan of|not into|sick of|tired of|hates?|hated|dislikes?|can'?t have|cannot have|cant have|can'?t eat|cannot eat|cant eat|free of|cut out|remove|nothing with)\s+/;
// Positive wording: what the client likes, not a restriction. "more chicken", "extra rice", "add salmon" and "lots of veggies" ask for MORE of a food: a like, never something avoided.
const LIKE_LEAD = /^(?:likes?|loves?|enjoys?|prefers?|favou?rites?|favou?rite|fond of|wants?|would like|needs?|craves?|more of|more|extra|add|lots of|a lot of|plenty of)\b\s*/;
const TRAIL = /\s+(?:allergy|allergies|intolerant|intolerance|sensitive|sensitivity|free|diet|please|pls|anymore|any more|at all)$/;

// Medical conditions and food laws people type, which name no food themselves. Celiac disease and "GF" are the wheat or gluten ALLERGY (the safe side: a hard drop). Kosher is no
// pork and no shellfish; halal is no pork and no alcohol. Those are kept as foods the client avoids (kosher's meat-with-dairy rule is about two foods in one meal and is not read here).
const CONDITIONS: { re: RegExp; allergies?: string[]; dislikes?: string[] }[] = [
  { re: /^(?:celiac|coeliac|celiacs|coeliacs|celiac disease|coeliac disease|celiac sprue|gf|gluten sensitive|gluten sensitivity)$/, allergies: ["wheat or gluten"] },
  { re: /^(?:keeps? |eats? )?kosher$/, dislikes: ["pork", "shellfish"] },
  { re: /^(?:eats? )?halal$/, dislikes: ["pork", "alcohol", "wine", "beer", "rum", "bourbon", "whiskey", "vodka", "brandy", "sake", "mirin", "liqueur"] },
];

// The note's pieces: split on commas, "and", "or", "but" and the like, each piece in plain lower-case words. A hyphen is a space, so "gluten-free" reads as "gluten free" (it was
// read as a dislike of the word "gluten-free", which matches no food).
export function typedFragments(text: string | null | undefined): string[] {
  const lower = (text ?? "").toLowerCase();
  const out: string[] = [];
  for (const raw of lower.split(/[,;.!\n]|\band\b|&|\/|\bor\b|\bbut\b|\bplus\b/)) {
    let frag = raw.replace(/[‘’`]/g, "'").replace(/-/g, " ").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
    for (let i = 0; i < 2; i++) frag = frag.replace(SUBJECT, "");
    if (frag) out.push(frag);
  }
  return out;
}

// Like-wording around a restriction ("prefers no dairy", "wants meals without dairy", "more gluten-free bread"): read as the restriction, never filed as a like (the unsafe direction).
const restrictionInLike = (liked: string) => LEAD.test(liked) || /\b(?:no|not|without|never|free|allergic|allergy|intolerant)\b/.test(liked);

// Does this piece of a client's request RESTRICT what they eat anywhere in it ("no fish", "more chicken and no fish", "I'm allergic to shellfish", "dairy-free", "celiac",
// "vegetarian", "prefers no dairy")? A piece that only names foods ("salmon", "Mexican") or asks for more of one ("more chicken and rice") does not. Used to keep a client's
// restrictions out of the favorites box.
export function isRestrictionFragment(piece: string): boolean {
  return typedFragments(piece).some(restricts);
}

function restricts(fragment: string): boolean {
  let frag = fragment;
  if (LIKE_LEAD.test(frag)) {
    const liked = frag.replace(LIKE_LEAD, "").trim();
    if (!restrictionInLike(liked)) return false;
    frag = liked;
  }
  if (LEAD.test(frag) || /\s(?:allergy|allergies|allergic|intolerant|intolerance|sensitive|sensitivity|free)$/.test(frag)) return true;
  if (DIET_WORDS.some(([re]) => re.test(frag)) || /^animal products?$/.test(frag)) return true;
  return CONDITIONS.some((c) => c.re.test(frag.replace(TRAIL, "").trim()));
}

export function rulesFromTypedText(text: string | null | undefined): TypedRules {
  const out: TypedRules = { allergies: [], dislikes: [], dietType: null, likes: [] };
  if (!(text ?? "").trim()) return out;
  const allergies = new Set<string>();
  const dislikes = new Set<string>();
  const likes = new Set<string>();
  for (let frag of typedFragments(text)) {
    // "likes eggs, loves cheese, more chicken" is wording about what they enjoy: it boosts, it never restricts.
    if (LIKE_LEAD.test(frag)) {
      let liked = frag.replace(LIKE_LEAD, "").trim();
      // "prefers no dairy" is a restriction wearing like-wording: it is read as the restriction, never filed as a like (the unsafe direction).
      if (restrictionInLike(liked)) frag = liked;
      else {
        for (let i = 0; i < 2; i++) liked = liked.replace(TRAIL, "").trim();
        if (liked.length >= 3 && liked.length <= 40) likes.add(liked);
        continue;
      }
    }
    // A diet word (not inside a "likes ..." fragment): the stricter one wins if several are named.
    for (const [re, diet] of DIET_WORDS) {
      if (re.test(frag)) {
        if (strictness(diet) > strictness(out.dietType) || out.dietType === null) out.dietType = diet;
        break;
      }
    }
    // A leading word can repeat ("no no dairy", "she is allergic to"); strip until nothing more comes off.
    for (let i = 0; i < 3; i++) frag = frag.replace(SUBJECT, "").replace(LEAD, "");
    for (let i = 0; i < 2; i++) frag = frag.replace(TRAIL, "").trim();
    frag = frag.replace(/^(?:any|all|the|a|an)\s+/, "").trim();
    if (!frag || FILLER.test(frag)) continue;
    const condition = CONDITIONS.find((c) => c.re.test(frag));
    if (condition) {
      condition.allergies?.forEach((a) => allergies.add(a));
      condition.dislikes?.forEach((d) => dislikes.add(d));
      continue;
    }
    // "no animal products" is a vegan diet; "no meat" is the meat group (poultry and red meat, not fish), handled below as a group dislike.
    if (/^animal products?$/.test(frag)) {
      out.dietType = "vegan";
      continue;
    }
    // A fragment that is only a diet word ("vegan", "plant based") was handled above.
    if (DIET_WORDS.some(([re]) => frag.replace(re, "").trim() === "")) continue;
    const keys: string[] = [...new Set([...allergyKeysOf([frag]), ...ALLERGEN_KEYS.filter((k) => textHasAllergen(frag, k) !== null)])];
    if (keys.length > 0) {
      keys.forEach((k) => allergies.add(k));
      continue;
    }
    if (frag.length >= 3 && frag.length <= 40) dislikes.add(frag);
  }
  out.allergies = [...allergies];
  out.dislikes = [...dislikes];
  out.likes = [...likes];
  return out;
}

const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

// How strict a diet is: only the three meat-free diets are enforced line by line, and vegan is stricter than vegetarian, which is stricter than pescatarian. Anything else
// (keto, paleo, carnivore, omnivore) is a style of eating, not a filter on the lines.
const STRICTNESS: Record<string, number> = { vegan: 3, vegetarian: 2, pescatarian: 1 };
const strictness = (d: string | null | undefined) => (d ? STRICTNESS[d] ?? 0 : 0);

// `current`, unless `other` is a stricter meat-free diet (then `other`). A diet can only tighten this way, never relax.
export function stricterDiet(current: string | null, other: string | null | undefined): string | null {
  return strictness(other) > strictness(current) ? (other as string) : current;
}

// The client's saved rules plus what the coach typed. Allergies and dislikes are unions. The diet is the STRICTER of the two (a note can tighten a saved rule, never relax it);
// on a tie, or when neither is a meat-free diet, the saved diet wins and a typed one only fills in when nothing is saved.
export function mergeRules(saved: FoodRules | undefined, typed: TypedRules): FoodRules {
  const own = saved?.dietType && saved.dietType !== "omnivore" ? saved.dietType : null;
  const dietType = strictness(typed.dietType) > strictness(own) ? typed.dietType : own ?? typed.dietType ?? saved?.dietType ?? null;
  return {
    allergies: uniq([...(saved?.allergies ?? []), ...typed.allergies]),
    intolerances: saved?.intolerances ?? [],
    dislikes: uniq([...(saved?.dislikes ?? []), ...typed.dislikes]),
    dietType,
  };
}

// Plain words for what was understood, shown under the note field.
export function describeTypedRules(t: TypedRules): string {
  const parts: string[] = [];
  if (t.allergies.length > 0) parts.push(`${t.allergies.join(", ")} (never offered)`);
  if (t.dislikes.length > 0) parts.push(`avoids ${t.dislikes.join(", ")}`);
  if (t.dietType) parts.push(`${t.dietType} diet`);
  if (t.likes.length > 0) parts.push(`likes ${t.likes.join(", ")}`);
  return parts.join(" · ");
}

// What the note adds beyond the saved rules (so the coach can be told to save it).
export function newFromTyped(saved: FoodRules | undefined, typed: TypedRules): boolean {
  const has = (list: string[] | undefined, v: string) => (list ?? []).some((x) => x.toLowerCase() === v.toLowerCase());
  return typed.allergies.some((a) => !has(saved?.allergies, a)) || typed.dislikes.some((d) => !has(saved?.dislikes, d)) || (!!typed.dietType && typed.dietType !== saved?.dietType);
}
