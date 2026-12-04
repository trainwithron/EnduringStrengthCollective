// The coach's typed note ("no dairy, peanut allergy, hates mushrooms, vegetarian") as food rules. The planner's note field used to pick only the diet and the macro split; the
// library-first builder reads rules, so the note is turned into rules here and MERGED with the client's saved ones. An allergen group the note names becomes an ALLERGY (the safe
// side: a hard drop), a diet word sets the diet, and a food named with avoid wording ("hates mushrooms") becomes a dislike. Nothing here is saved: it only shapes the meals offered in this build.
import { ALLERGEN_KEYS, allergenWordsIn, allergyKeysOf, checkLines, textHasAllergen, type FoodRules } from "@/lib/allergen-check";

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

const FILLER =
  /^(?:none|n\/a|na|nothing|restrictions?|allergies|allergy|preferences?|omnivore|eats everything|normal|no|n|a|please|thanks|thank you|ok|okay|everything|anything|all|food|foods|stuff|it|things|meals?|eats?|eating|likes?|loves?|will eat|happy with|happy to eat)$/;
// Saying a food is FINE, or a diet they no longer keep ("no problem with dairy", "fine with eggs", "doesn't mind fish", "not lactose intolerant", "no longer vegetarian", "used to be
// vegan", "gluten free is not needed", "nothing off limits"): that piece makes no rule at all. Read per piece, so "fine with eggs but no dairy" still keeps dairy out. A tolerance word
// that is itself negated ("dairy is not ok", "not fine with nuts") is not one.
const TOLERANCE =
  /(?:\b(?:is|are)|'s) (?:totally |completely |perfectly )?(?:fine|ok|okay|alright|all right)\b|\b(?:fine|ok|okay|alright|all right|good|happy) (?:with|eating|to eat)\b|\btolerates\b|\bno (?:problems?|issues?|trouble) with\b|\b(?:doesn'?t|does not|don'?t|do not|dont|doesnt) mind\b|\b(?:not|isn'?t|is not|aren'?t|are not|never been) (?:\w+ )?(?:intolerant|allergic|sensitive)\b|\bno longer (?:an? )?(?:vegan|vegetarian|pescatarian|keto|paleo|carnivore|plant based|allergic|intolerant)\b|\bused to be\b|\bnot (?:needed|necessary|required|an issue|a problem)\b|^nothing (?:is )?off limits$|\bcan (?:have|eat|do|tolerate)\b/;
const NEGATED_TOLERANCE = /\b(?:not|isn'?t|aren'?t|never|no longer|can'?t|cannot|cant|doesn'?t|doesnt|don'?t|dont|won'?t)\s+(?:really\s+|always\s+)?(?:fine|ok|okay|alright|all right|tolerate|handle)\b/;
// "peanuts fine", "eggs ok": a food then fine, with no word that says a food is out ("no fish ok" is not one).
const FOOD_THEN_FINE = /^[a-z' ]+ (?:fine|ok|okay|good)$/;
const isTolerance = (frag: string) => (TOLERANCE.test(frag) || (FOOD_THEN_FINE.test(frag) && !NEG_CUE.test(frag))) && !NEGATED_TOLERANCE.test(frag);
// Targets for the macros, not foods ("keep it low carb", "high protein", "no added sugar"): no food rule (the coach sets macros elsewhere).
const GOAL =
  /^(?:(?:keeps?|makes?) it |go |goes |prefers? |wants? )?(?:low|lower|high|higher|less|more|moderate|reduced|no added|added) (?:carbs?|carbohydrates?|protein|fats?|calories?|kcal|sodium|salt|sugars?|fib(?:er|re))$/;
// One shellfish named as out covers the words for the same animal, and each word's plural ("except shrimp" also leaves out "Garlic prawns").
const SHELLFISH_SAME: Record<string, string[]> = {
  shrimp: ["shrimp", "prawn"], shrimps: ["shrimp", "prawn"], prawn: ["prawn", "shrimp"], prawns: ["prawn", "shrimp"],
  crabs: ["crab"], lobsters: ["lobster"], scallops: ["scallop"], mussels: ["mussel"], clams: ["clam"], oysters: ["oyster"],
};
// Who the note is about ("I'm", "she is", "client has"), before what they avoid or like: taken off so "she's allergic to shellfish" reads like "allergic to shellfish".
const SUBJECT = /^(?:to be honest|honestly|tbh|fyi|btw|also|note|just so you know|(?:my|our|the|his|her|their) (?:client|athlete|daughter|son|kid|child|boy|girl|wife|husband|partner)(?:'s| is| has)?|i'?m|i am|i have|i|he'?s|he is|he has|he|she'?s|she is|she has|she|they'?re|they are|they have|they|the client is|the client has|client is|client has|has(?: an?)?|is)\s+/;
// The words that say a food is OUT, at the start of a piece. "to" in front is taken too ("needs to avoid shellfish", "prefers to skip red meat").
const LEAD = new RegExp(
  "^(?:to\\s+)?(?:" +
    [
      "no more", "no", "not", "never", "without", "nothing with", "free of", "zero", "0",
      "restrictions?", "intolerances?", "avoid list", "do not give", "don'?t give",
      "avoids?", "avoiding", "has to avoid", "have to avoid", "must avoid", "needs? to avoid", "should avoid", "has got to avoid",
      "allergic to", "allergy to", "allergies to", "allergies", "allergy", "anaphylactic to", "anaphylaxis to", "epi ?pens? for", "reacts? to", "reaction to",
      "intolerant to", "intolerant of", "intolerance to", "intolerance of", "sensitive to", "sensitivity to",
      "doesn'?t eat", "does not eat", "dont eat", "don'?t eat", "do not eat", "won'?t eat", "will not eat", "eats no", "never eats?",
      "doesn'?t like", "does not like", "dont like", "don'?t like", "do not like", "doesn'?t want", "does not want", "dont want", "don'?t want", "do not want",
      "can'?t do", "cannot do", "cant do", "doesn'?t do", "does not do", "don'?t do", "dont do",
      "doesn'?t tolerate", "does not tolerate", "can'?t tolerate", "cannot tolerate", "cant tolerate", "doesn'?t handle", "can'?t handle",
      "can'?t have", "cannot have", "cant have", "can'?t eat", "cannot eat", "cant eat",
      "stays? away from", "steers? clear of", "keeps? it", "skips?", "skipping", "cuts? out", "cutting out", "remove", "limits?", "limiting",
      "except(?: for)?", "other than", "apart from", "besides",
      "not a fan of", "not into", "sick of", "tired of", "hates?", "hated", "dislikes?",
      // (Assistant review of Part 2, Dec 4, D-F)
      "gave up", "gives? up", "giving up", "has given up", "can'?t stand", "cannot stand", "cant stand",
      "would rather not (?:have|eat|do)", "rather not (?:have|eat|do)", "would rather not", "rather not",
      "trying to avoid", "tries to avoid", "try to avoid", "refuses? to eat", "refuses?", "refusing", "off", "quits?", "quitting", "nothing",
      // ("off the table: pork")
      "off the table", "off limits",
      "isn'?t into", "is not into", "aren'?t into", "are not into", "not big on", "isn'?t big on", "is not big on",
    ]
      // the longest wording first, so "not a fan of" is taken whole, not as "not"
      .sort((a, b) => b.length - a.length)
      .join("|") +
    ")\\s+"
);
// Positive wording: what the client likes, not a restriction. "more chicken", "extra rice", "add salmon" and "lots of veggies" ask for MORE of a food: a like, never something avoided.
const LIKE_LEAD =
  /^(?:likes?|loves?|enjoys?|prefers?|would prefer|would love|favou?rites?|favou?rite|fond of|wants?|would like|needs?|craves?|more of|more|extra|add|lots of|a lot of|plenty of)\b\s*/;
// "likes to eat", "wants to have": the verb after the like-word.
const LIKE_VERB = /^(?:to\s+)?(?:eat|have|try|get|see)?\s*/;
const TRAIL =
  /\s+(?:allergy|allergies|intolerant|intolerance|sensitive|sensitivity|free|diet|please|pls|anymore|any more|at all|makes? (?:her|him|them|me|us|my client) (?:sick|ill|bloated|break out)|upsets? (?:her|his|their|my|the) stomach|upsets? (?:her|him|them|me)|is out|are out|is a no|(?:is|are) off limits|off limits|(?:is|are) off the table|off the table|(?:don'?t|doesn'?t|dont|doesnt|do not|does not) agree with (?:her|him|them|me|us|my client)|only)$/;
// The endings of TRAIL that say the food is out (not "please", "diet", "only").
const AVOID_TRAIL =
  /\s+(?:allergy|allergies|intolerant|intolerance|sensitive|sensitivity|free|makes? (?:her|him|them|me|us|my client) (?:sick|ill|bloated|break out)|upsets? (?:her|his|their|my|the) stomach|upsets? (?:her|him|them|me)|is out|are out|is a no|(?:is|are) off limits|off limits|(?:is|are) off the table|off the table|(?:don'?t|doesn'?t|dont|doesnt|do not|does not) agree with (?:her|him|them|me|us|my client))$/;
// "keep pork out", "keeps eggs out of her meals": the same as "no pork" (read before the note is split).
const KEEP_OUT = /\bkeeps?\s+([a-z][a-z' ]*?)\s+out\b(?:\s+of\s+[a-z' ]+?(?=\s*(?:$|[,;.!\n])))?/gi;
// A sentence that says what the client DOES eat ("eats eggs every morning", "has peanut butter on toast", "chicken, rice, eggs most days" with "eats"): a food it names on its own
// is context, not an allergy.
const POSITIVE = /\b(?:eats?|eating|ate|has|have|having|had|drinks?|drinking|drank|enjoys?|loves?|likes?|gets?|takes?|lives on|snacks on)\b/;
// How often or when a food is eaten ("eggs every morning", "fish on Fridays", "salmon twice a week", "oatmeal at breakfast"): eating context, the same as POSITIVE (Assistant
// re-check of Part 2). A food named on its own is ONLY the food.
const FREQUENCY =
  /\b(?:every|each|daily|most days|on (?:the )?(?:weekends?|weekdays|(?:mon|tues|wednes|thurs|fri|satur|sun)days?)|(?:\d+|one|two|three|four|five|six|seven|several|a few) times? (?:a|per|each) (?:week|day)|(?:once|twice) (?:a|per) (?:week|day)|at (?:breakfast|lunch|dinner|supper)|for (?:breakfast|lunch|dinner|supper)|in the mornings?)\b/;
// Words a dislike never starts with: what follows "quit", "gave up", "nothing" or "refuses" there is no food ("quit her job", "gave up on dieting", "refuses to weigh food",
// "nothing after 8pm"). (An allergen group named after one is still read: "gave up on dairy" is dairy.)
const JUNK_START = /^(?:to|on|her|his|their|my|it|after|before|at)\b/;
// A time at the end of what is out ("dairy at night", "pork on weekends", "sweets after 8pm"): taken off; the food is the rule.
const TIME_TRAIL =
  /\s+(?:at night|late at night|at bedtime|before bed(?:time)?|at (?:breakfast|lunch|dinner|supper)|for (?:breakfast|lunch|dinner|supper)|in the (?:morning|afternoon|evening)s?|during the (?:day|week)|on (?:the )?(?:weekends?|weekdays|(?:mon|tues|wednes|thurs|fri|satur|sun)days?)|(?:after|before) (?:\d+\s*(?:am|pm)?|noon|midnight|dinner|lunch|breakfast|practice|training|work|school|games?|workouts?)|(?:every|each) (?:day|night|morning|evening|week))$/;
// What follows avoid wording but is no food: the client's day, kitchen, schedule or a meal slot ("no time to cook", "no microwave at work", "skips breakfast", "can't do mornings").
const NOT_FOOD =
  /^(?:time|money|budget|kitchen|stove|oven|microwave|fridge|freezer|cooking|cook|prep|prepping|meal prep|days?|mornings?|evenings?|nights?|weekends?|weekdays?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|breakfasts?|lunch(?:es)?|dinners?|suppers?|snacks?|snacking|meals?|appetite|energy|sleep|training|practice|games?|school|work|gym|idea|clue|issues?|problems?|preferences?|season|else|smoking|vaping|tobacco|simple|job|dieting|weigh\w*|carbs|carbohydrates|calories|macros)\b/;
// Any word that says a food is out, ANYWHERE in a piece ("has to avoid peanuts", "dairy makes her sick", "epipen for peanuts", "dairy-free"). A piece with one is never filed as a
// like. "free range" is not one.
// What a food DOES to the client ("eggs give her hives", "swells up from shrimp", "throws up after eggs"): the food is out (an allergen food is that allergy, any other food a
// dislike), and the sentence is never eating context (Assistant last check of Part 2).
const REACTION =
  /\b(?:hives|rash(?:es)?|swell\w*|swollen|throws? up|threw up|throwing up|vomit\w*|itch\w*|reactions?|reacts?|reacted|breaks? out|broke out|breaking out|sick|ill|bloat\w*|cramp\w*|diarrh\w*|stomach\w*|epi ?pens?|anaphyla\w*)\b/;
const NEG_CUE_WORDS =
  /\b(?:no|not|never|without|avoid\w*|skip\w*|can'?t|cannot|cant|don'?t|dont|doesn'?t|doesnt|won'?t|allerg\w*|anaphyla\w*|epi ?pens?|intoleran\w*|tolerat\w*|sensitiv\w*|sick|stays? away|steers? clear|except|other than|apart from|besides|cuts? out|limit\w*|hates?|hated|dislikes?|celiac|coeliac|upsets?|problems?|reacts?|reaction|off limits|off the table|gave up|gives? up|giving up|given up|refus\w*|quit\w*|isn'?t|aren'?t|zero|0|none|(?:anything|everything|all|whatever) but)\b|[a-z] free\b(?! range)/;
const NEG_CUE = new RegExp(`${NEG_CUE_WORDS.source}|${REACTION.source}`);
// The food in a reaction piece: the reaction, how often, and the words around them taken off ("hives from eggs every time" -> "eggs").
const REACTION_G = new RegExp(REACTION.source, "g");
const FREQUENCY_G = new RegExp(FREQUENCY.source, "g");
const REACTION_GLUE =
  /\b(?:gives?|gave|giving|makes?|made|making|gets?|got|getting|causes?|caused|from|after|with|when|whenever|eating|eats?|ate|her|him|them|me|us|she|he|they|i|it|up|out|in|on|a|an|the|bad|badly|really|very|always|sometimes|times?|mornings?|nights?|days?|weeks?|throat|skin|face|lips|mouth)\b/g;
const reactionFood = (frag: string): string => frag.replace(FREQUENCY_G, " ").replace(REACTION_G, " ").replace(REACTION_GLUE, " ").replace(/\s+/g, " ").trim();
// "except", "other than", "but not", "anything but": what comes after names foods that are out.
const EXCEPT = /\b(?:except(?: for)?|other than|apart from|besides|but not|(?:anything|everything|all|whatever) but)\b/;
// The words that NAME an allergen group (not one food in it), found anywhere in a longer piece ("keep it dairy", "dairy is a problem").
const GROUP_WORDS = ["dairy", "gluten", "lactose", "wheat", "nut", "nuts", "tree nut", "tree nuts", "peanut", "peanuts", "egg", "eggs", "soy", "soya", "fish", "shellfish", "sesame"];

// Medical conditions and food laws people type, which name no food themselves. Celiac disease and "GF" are the wheat or gluten ALLERGY (the safe side: a hard drop). Kosher is no
// pork and no shellfish; halal is no pork and no alcohol. Those are kept as foods the client avoids (kosher's meat-with-dairy rule is about two foods in one meal and is not read here).
const CONDITIONS: { re: RegExp; allergies?: string[]; dislikes?: string[] }[] = [
  { re: /^(?:celiac|coeliac|celiacs|coeliacs|celiac disease|coeliac disease|celiac sprue|gf|gluten sensitive|gluten sensitivity)$/, allergies: ["wheat or gluten"] },
  { re: /^(?:keeps? |eats? )?kosher$/, dislikes: ["pork", "shellfish"] },
  { re: /^(?:eats? )?halal$/, dislikes: ["pork", "alcohol", "wine", "beer", "rum", "bourbon", "whiskey", "vodka", "brandy", "sake", "mirin", "liqueur"] },
];

interface Fragment {
  text: string;
  // Named after "except" / "but not" in the same sentence: the food is out.
  exception: boolean;
  // Which sentence it came from (an exception is read against the likes of its own sentence).
  chunk: number;
  // Only names a food, with no word around it and nothing carried to it ("rice", "salmon"): out in the coach's note, not understood in the client's retry.
  bare: boolean;
  // Its sentence says what the client DOES eat (POSITIVE): a food it names on its own is context there, never an allergy.
  positive: boolean;
}

function clean(raw: string): string {
  let frag = raw.replace(/[‘’`]/g, "'").replace(/-/g, " ").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 2; i++) frag = frag.replace(SUBJECT, "");
  return frag;
}

// "dairy: none", "gluten = no", "eggs - avoid": a label then a word that says it is out reads "no dairy".
const LABEL_OUT = /([a-z][a-z' ]*?)\s*(?::|=|\s-\s)\s*(?:none|nothing|no|never|avoid|out|zero|0|not allowed)(?=\s*(?:$|[,;.!\n]))/gi;
const LIST_LABEL = /^(?:allerg\w*|avoid\w*|restrictions?|intoleran\w*|dislikes?|no|none of|never|without|can'?t have|cannot have|does not eat|doesn'?t eat|don'?t eat)\b/;

// A piece as written, and how it reads: "restriction" (says a food is out), "like", "tolerance" (says a food is fine), or "bare" (only names a food).
export interface RequestPiece {
  text: string;
  // a bare food in a list that follows a restricting lead ("avoid: dairy, eggs"): the lead carries across the commas
  carried: boolean;
  // a bare food in a list that follows a like lead ("more chicken, rice"): the like carries the same way
  carriedLike: boolean;
  restricts: boolean;
  // its sentence says what the client DOES eat (POSITIVE)
  positive?: boolean;
}

// Sentences (full stops, semicolons, line breaks), then the comma pieces of each. A list after a restricting lead ("avoid: dairy, eggs", "allergic to peanuts, cashews", "no dairy,
// eggs") carries the restriction across its commas, and a list after a like lead ("more chicken, rice") carries the like, until a piece with its own wording (another lead, a
// tolerance) or the end of the sentence.
export function requestPieces(text: string | null | undefined): RequestPiece[] {
  const out: RequestPiece[] = [];
  for (const sentence of (text ?? "").replace(KEEP_OUT, "no $1").replace(LABEL_OUT, "no $1").split(/[;.!\n]/)) {
    // Eating context is read per comma piece ("eggs, eats chicken every day": the eggs are named on their own), and never in a sentence that says a food is out or what one does
    // to the client ("eggs most days give her hives", "eats eggs every morning, no shellfish") (Assistant last check of Part 2).
    const outInSentence = NEG_CUE.test(sentence.toLowerCase());
    const positiveOf = (piece: string) => !outInSentence && (POSITIVE.test(piece.toLowerCase()) || FREQUENCY.test(piece.toLowerCase()));
    const start = out.length;
    let carry: "out" | "like" | null = null;
    for (const raw of sentence.split(",")) {
      const piece = raw.replace(/\s+/g, " ").trim();
      if (!piece) continue;
      const frags = pieceFragments(piece);
      const first = frags[0] ?? "";
      // A list of liked foods carries on through bare words, an allergen group named on its own included ("more chicken, nuts").
      if (carry === "like" && frags.every(isBareWords)) {
        out.push({ text: piece, carried: false, carriedLike: true, restricts: false });
        continue;
      }
      if (frags.some((f, idx) => restricts(f) && !(BARE_ALLERGEN.test(f) && frags.slice(0, idx).some(isLikeFrag)))) {
        out.push({ text: piece, carried: false, carriedLike: false, restricts: true });
        // a piece that STARTS with a restricting lead starts (or keeps) a list; one that only ends saying so ("dairy makes her sick") does not
        carry = LIST_LABEL.test(first) || LEAD.test(first) ? "out" : null;
        continue;
      }
      if (frags.some((f) => LIKE_LEAD.test(f) || isTolerance(f))) {
        carry = LIKE_LEAD.test(first) ? "like" : null;
        out.push({ text: piece, carried: false, carriedLike: false, restricts: false });
        continue;
      }
      out.push({ text: piece, carried: carry === "out", carriedLike: carry === "like", restricts: carry === "out" });
    }
    for (let k = start; k < out.length; k++) out[k].positive = positiveOf(out[k].text);
  }
  return out;
}

// A fragment with no word of its own: no lead, no like-word, no word saying a food is out or fine, and not a group-only answer ("tree nuts only").
const isBareWords = (f: string) =>
  !LEAD.test(f) && !LIKE_LEAD.test(f) && !NEG_CUE.test(f) && !isTolerance(f) && !GOAL.test(f) && !/\s(?:is|are) out$|\sis a no$/.test(f) && !groupOnly(f);
// An allergen GROUP named on its own ("shellfish", "Peanuts!", "nuts", "dairy"): a restriction in every reader, unless it sits in a list of liked foods. Everyday foods ("eggs", "fish",
// "salmon", "milk", "cheese", "shrimp") named on their own keep their bare meaning.
const BARE_ALLERGEN = /^(?:dairy|lactose|gluten|wheat|peanuts?|nuts?|tree nuts?|shellfish|crustaceans?|soy|soya|sesame)$/;
export const isBareAllergenWord = (text: string) => BARE_ALLERGEN.test(text.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim());
const isLikeFrag = (f: string) => LIKE_LEAD.test(f) && !restrictionInLike(f.replace(LIKE_LEAD, "").trim());
// "tree nuts only", "just peanuts": an answer naming which allergen group (the allergy question's answer).
const groupOnly = (f: string) => /\b(?:only|just)\b/.test(f) && groupWordsIn(f.replace(/\b(?:only|just)\b/g, " ").replace(/\s+/g, " ").trim()).length > 0;

// The note's pieces: sentences split on commas and full stops, then on "and", "or", "but" and the like, each piece in plain lower-case words. A hyphen is a space, so "gluten-free"
// reads as "gluten free". What comes after "except" / "other than" / "but not" is marked as out, and so is a bare food in a list after a restricting lead.
function fragmentsOf(text: string | null | undefined): Fragment[] {
  const out: Fragment[] = [];
  const pieces = requestPieces(text);
  pieces.forEach((p, i) => {
    const [head, ...rest] = p.text.toLowerCase().split(EXCEPT);
    const parts = (s: string) => s.split(/\band\b|&|\/|\bor\b|\bbut\b|\bplus\b/).map(clean).filter(Boolean);
    // Inside a piece too, a bare food takes the wording of the one before it: "no nuts and eggs" (eggs out), "likes chicken and rice" (rice liked).
    let inherit: "out" | "like" | null = p.carried ? "out" : p.carriedLike ? "like" : null;
    for (const text of parts(head)) {
      if (isBareWords(text)) {
        if (inherit === "out") out.push({ text, exception: true, chunk: i, bare: false, positive: !!p.positive });
        else if (inherit === "like") out.push({ text: `likes ${text}`, exception: false, chunk: i, bare: false, positive: !!p.positive });
        // an allergen group named on its own is a restriction in every reader, the retry included
        else out.push({ text, exception: false, chunk: i, bare: !BARE_ALLERGEN.test(text), positive: !!p.positive });
        continue;
      }
      out.push({ text, exception: false, chunk: i, bare: false, positive: !!p.positive });
      inherit = LIKE_LEAD.test(text) && !restrictionInLike(text.replace(LIKE_LEAD, "")) ? "like" : LEAD.test(text) ? "out" : isTolerance(text) ? null : inherit;
    }
    for (const r of rest) for (const text of parts(r)) out.push({ text, exception: true, chunk: i, bare: false, positive: !!p.positive });
  });
  return out;
}

const PRONOUN = /^(?:it|them|that|those|these|this|that food|those foods|either|both)$/;

// The food a fragment names, with every wording around it taken off ("not allergic to dairy" -> "dairy", "fine with eggs" -> "eggs", "dairy is fine" -> "dairy"), or null.
function foodOf(fragment: string): string | null {
  let f = fragment
    .replace(/^(?:not|isn'?t|is not|aren'?t|are not|never been) (?:\w+ )?(?:intolerant|allergic|sensitive) (?:to|of)\s+/, "")
    .replace(/^(?:no (?:problems?|issues?|trouble) with|(?:fine|ok|okay|alright|good|happy) (?:with|eating|to eat)|(?:doesn'?t|does not|don'?t|do not|dont|doesnt) mind|tolerates|can (?:have|eat|do|tolerate))\s+/, "")
    .replace(/(?:\s+(?:is|are)|'s)\s+(?:totally |completely |perfectly )?(?:fine|ok|okay|alright|all right|good)$/, "")
    .replace(/\s+(?:fine|ok|okay|good)$/, "");
  for (let i = 0; i < 3; i++) {
    f = f.replace(SUBJECT, "").replace(LEAD, "").replace(LIKE_LEAD, "").replace(LIKE_VERB, "").trim();
    f = f.replace(TRAIL, "").replace(/^(?:any|all|the|a|an)\s+/, "").trim();
  }
  return f && !FILLER.test(f) && !PRONOUN.test(f) && !GOAL.test(f) ? f : null;
}

// One comma piece's fragments (no list carry: that is requestPieces' job).
function pieceFragments(piece: string): string[] {
  const [head, ...rest] = piece.toLowerCase().replace(KEEP_OUT, "no $1").replace(LABEL_OUT, "no $1").split(EXCEPT);
  const parts = (s: string) => s.split(/\band\b|&|\/|\bor\b|\bbut\b|\bplus\b/).map(clean).filter(Boolean);
  return [...parts(head), ...rest.flatMap((r) => parts(r).map((t) => `no ${t}`))];
}

// The pieces as text (an exception, or a bare food carried in a restricting list, reads "no <food>").
export function typedFragments(text: string | null | undefined): string[] {
  return fragmentsOf(text).map((f) => (f.exception ? `no ${f.text}` : f.text));
}

// Like-wording around a restriction ("prefers no dairy", "needs to avoid shellfish", "wants meals without dairy"): read as the restriction, never filed as a like (the unsafe direction).
const restrictionInLike = (liked: string) => LEAD.test(liked) || NEG_CUE.test(liked);

// Does this piece of a client's request RESTRICT what they eat anywhere in it ("no fish", "more chicken and no fish", "has to avoid peanuts", "dairy makes her sick", "epipen for
// peanuts", "dairy-free", "celiac", "vegetarian", "kosher")? Any word that says a food is out counts. A piece that only names foods ("salmon", "Mexican") or asks for more of one
// ("more chicken and rice") does not. Used to keep a client's restrictions out of the favorites box.
export function isRestrictionFragment(piece: string): boolean {
  return requestPieces(piece).some((p) => p.restricts);
}

function restricts(frag: string): boolean {
  if (isTolerance(frag) || GOAL.test(frag)) return false;
  if (LEAD.test(frag) || NEG_CUE.test(frag)) return true;
  // "tree nuts only", "just peanuts": an answer naming which allergen group (the allergy question's answer)
  if (groupOnly(frag) || BARE_ALLERGEN.test(frag)) return true;
  if (DIET_WORDS.some(([re]) => re.test(frag)) || /^animal products?$/.test(frag)) return true;
  return CONDITIONS.some((c) => c.re.test(frag.replace(TRAIL, "").trim()));
}

// The allergen groups a piece of text names: the group words and aliases, the foods of each group (with its safe phrases), and "seafood" for fish and shellfish.
function groupsNamed(text: string): string[] {
  // Oats are gluten for a celiac rule, but a note that only names oats ("no oats", "loves oatmeal") is about oats, not the whole gluten group: it stays a food (a dislike or a like).
  const onlyOats = (k: string) => k === "wheat or gluten" && allergenWordsIn(text, "wheat or gluten").every((w) => /^(?:oats?|oatmeal|oatmilks?|muesli|porridges?|flapjacks?|steel cut|steelcut|oatcakes?|oatbran|oatly|groats?)$/.test(w));
  const keys = new Set<string>([...allergyKeysOf([text]), ...ALLERGEN_KEYS.filter((k) => textHasAllergen(text, k) !== null && !onlyOats(k))]);
  if (/\bsea ?foods?\b/.test(text)) ["fish", "shellfish"].forEach((k) => keys.add(k));
  if (/\bcrustaceans?\b/.test(text)) keys.add("shellfish");
  return [...keys];
}

// A longer piece that still names a group word ("keep it dairy", "dairy is a problem for her"): that group. Not inside "non dairy" or a "free" phrase.
function groupWordsIn(text: string): string[] {
  if (/\bnon\b|\bfree\b/.test(text)) return [];
  const words = text.split(" ");
  const found = new Set<string>();
  for (let i = 0; i < words.length; i++) {
    for (const w of [words[i], `${words[i]} ${words[i + 1] ?? ""}`.trim()]) if (GROUP_WORDS.includes(w)) allergyKeysOf([w]).forEach((k) => found.add(k));
  }
  return [...found];
}

// How a free-text NOTE is read (the default; the week planner's note). Only explicit avoid wording makes a food a dislike (live audit Dec 4, M3: "plays basketball", "Cooks on
// Sundays" and "eats chicken and rice most days" were read as dislikes): "no", "avoid", "allergic", "hates", "can't eat", "gave up", "would rather not", "-free", "makes her sick",
// "is off the table", "keep pork out", a list after one of those, an exception. A food named on its own that is no allergen ("rice") makes no rule: the note still reaches the AI
// as context. A food named on its own that IS an allergen ("eggs", "salmon", "peanut butter") is that allergy (the safe side), unless its sentence says what the client does eat
// ("eats eggs every morning"). A condition ("celiac", "kosher") and a diet word stay rules.
// `bareFoods`:
// - "out" (RESTRICTIONS_FIELD): ONLY for a field that asks for what to avoid, the one-day builder's "Dietary restrictions / diet type / disliked foods" (in the browser and in the
//   meal-plan route's own read of the same field). Every food named on its own is out ("mushrooms, olives"), as before Dec 4 (Spot Commander, Dec 4).
// - "ignore" (RETRY_BOX): the client's retry box, whose rules are SAVED on their preferences. A food named on its own is not understood there (as before Dec 4), never saved as
//   something they avoid; they are asked to say it again.
export const RESTRICTIONS_FIELD = { bareFoods: "out" } as const;
export const RETRY_BOX = { bareFoods: "ignore" } as const;
export function rulesFromTypedText(text: string | null | undefined, opts: { bareFoods?: "out" | "ignore" } = {}): TypedRules {
  const out: TypedRules = { allergies: [], dislikes: [], dietType: null, likes: [] };
  if (!(text ?? "").trim()) return out;
  const allergies = new Set<string>();
  const dislikes = new Set<string>();
  const likes = new Set<string>();
  // The allergen groups each sentence LIKES ("likes fish", "loves seafood"): one food of that group named as out in the same sentence ("but not salmon", "except shrimp") is that food
  // only, not the whole group they just said they eat.
  const likedGroups = new Map<number, Set<string>>();
  const setDiet = (diet: string) => {
    if (strictness(diet) > strictness(out.dietType) || out.dietType === null) out.dietType = diet;
  };
  // One shellfish named as out also leaves out its other names ("shrimp" and "prawn"), each in the singular so its plural matches too.
  const addDislike = (d: string) => (SHELLFISH_SAME[d] ?? [d]).forEach((x) => dislikes.add(x));
  // The last food each piece named, so "it" / "them" later in the same piece is that food ("not allergic to dairy but avoids it").
  const lastFood = new Map<number, string>();
  for (const piece of fragmentsOf(text)) {
    let frag = piece.text;
    let negated = piece.exception;
    const food = foodOf(frag);
    if (food) lastFood.set(piece.chunk, food);
    // "fine with eggs", "no longer vegetarian", "high protein": no food rule from this piece.
    if (isTolerance(frag) || GOAL.test(frag)) continue;
    // "likes eggs, loves cheese, more chicken" is wording about what they enjoy: it boosts, it never restricts.
    if (!negated && LIKE_LEAD.test(frag)) {
      let liked = frag;
      for (let i = 0; i < 2; i++) liked = liked.replace(LIKE_LEAD, "").replace(LIKE_VERB, "").trim();
      // "prefers no dairy", "needs to avoid shellfish": a restriction wearing like-wording is read as the restriction, never filed as a like (the unsafe direction).
      if (restrictionInLike(liked)) frag = liked;
      else {
        for (let i = 0; i < 2; i++) liked = liked.replace(TRAIL, "").trim();
        const groups = likedGroups.get(piece.chunk) ?? new Set<string>();
        groupsNamed(liked).forEach((g) => groups.add(g));
        likedGroups.set(piece.chunk, groups);
        if (liked.length >= 3 && liked.length <= 40 && !FILLER.test(liked)) likes.add(liked);
        continue;
      }
    }
    // A diet word (not inside a "likes ..." fragment): the stricter one wins if several are named.
    for (const [re, diet] of DIET_WORDS) {
      if (re.test(frag)) {
        setDiet(diet);
        break;
      }
    }
    // "eats no meat", "doesn't eat meat": a vegetarian (the safe side), not only the meat group.
    if (/^(?:eats? no|doesn'?t eat|does not eat|dont eat|don'?t eat|do not eat|won'?t eat|will not eat|never eats?) meat$/.test(frag)) {
      setDiet("vegetarian");
      continue;
    }
    // A leading word can repeat ("no no dairy", "she is allergic to"); strip until nothing more comes off.
    for (let i = 0; i < 3; i++) {
      const before = frag;
      frag = frag.replace(SUBJECT, "").replace(LEAD, "");
      if (frag !== before) negated = true;
    }
    // A time at the end ("no dairy at night", "nothing sweet after 8pm") is taken off: the food is the rule.
    for (let i = 0; i < 2; i++) frag = frag.replace(TIME_TRAIL, "").trim();
    // An ending that says the food is out ("mushrooms make her sick", "dairy free", "shrimp is out") is avoid wording too.
    const avoided = negated || AVOID_TRAIL.test(frag);
    for (let i = 0; i < 2; i++) frag = frag.replace(TRAIL, "").trim();
    frag = frag.replace(/^(?:any|all|the|a|an|just|only)\s+/, "").trim();
    // "avoids it", "stays away from them": the food named earlier in the same piece.
    if (PRONOUN.test(frag)) {
      const earlier = lastFood.get(piece.chunk);
      if (!negated || !earlier) continue;
      frag = earlier;
    }
    if (!frag || FILLER.test(frag) || GOAL.test(frag)) continue;
    // "eats anything apart from eggs": the "eats anything" half names no food.
    if (!negated && /\b(?:anything|everything)\b/.test(frag)) continue;
    // "gluten free oats only", "GF bread": the client needs gluten-free food, so the gluten rule applies (a line labelled gluten-free still passes it).
    if (/\b(?:gluten free|gf)\b/.test(frag)) {
      allergies.add("wheat or gluten");
      continue;
    }
    const condition = CONDITIONS.find((c) => c.re.test(frag));
    if (condition) {
      condition.allergies?.forEach((a) => allergies.add(a));
      condition.dislikes?.forEach(addDislike);
      continue;
    }
    // "no animal products" is a vegan diet; "no meat" is the meat group (poultry and red meat, not fish), handled below as a group dislike.
    if (/^animal products?$/.test(frag)) {
      setDiet("vegan");
      continue;
    }
    // A fragment that is only a diet word ("vegan", "plant based") was handled above.
    if (DIET_WORDS.some(([re]) => frag.replace(re, "").trim() === "")) continue;
    // A food named with no word around it, in a note: an allergen food ("eggs", "salmon", "peanut butter") is that allergy, the safe side (Assistant review of Part 2, C), unless its
    // sentence says what the client does eat ("eats eggs every morning"); anything else ("rice", "plays basketball") is context for the AI, not a rule. The retry box reads none.
    if (piece.bare && opts.bareFoods !== "out") {
      if (opts.bareFoods === "ignore" || piece.positive) continue;
      const groups = groupsNamed(frag);
      groups.forEach((k) => allergies.add(k));
      continue;
    }
    const keys = groupsNamed(frag);
    // "likes fish but not salmon": salmon is out, the fish they like is not. Only for one food of a group the same sentence likes; a group named itself ("but no fish") stays the group.
    const liked = likedGroups.get(piece.chunk);
    if (negated && liked && keys.length > 0 && keys.every((k) => liked.has(k)) && allergyKeysOf([frag]).size === 0 && frag.length >= 3 && frag.length <= 40) {
      addDislike(frag);
      continue;
    }
    const named = keys.length > 0 ? keys : groupWordsIn(frag);
    if (named.length > 0) {
      named.forEach((k) => allergies.add(k));
      continue;
    }
    // In a note, a dislike needs avoid wording, and a food: "no time to cook", "no breakfast", "can't do mornings" are about the client's day, not a food. (The restrictions field
    // reads every food it names as out, as before.)
    // In every reader, the restrictions field included, a dislike is a food: not the client's day ("off season", "off days she eats less") or what follows "quit" / "gave up" when it
    // is no food ("quit her job", "gave up on dieting").
    // What a food does to the client ("mushrooms give her a rash", "gets bloated from onions every time"): the food is a dislike (an allergen food was read above).
    const reaction = REACTION.test(frag);
    if (reaction) frag = reactionFood(frag);
    if (!frag || NOT_FOOD.test(frag) || JUNK_START.test(frag)) continue;
    if ((opts.bareFoods === "out" || avoided || reaction) && frag.length >= 3 && frag.length <= 40) addDislike(frag);
  }
  out.allergies = [...allergies];
  out.dislikes = [...dislikes];
  // A like the same note also rules out ("likes fish but avoids it") is not kept: the restriction wins, and a client's saved likes never name what they avoid.
  out.likes = [...likes].filter((l) => checkLines([l], { allergies: out.allergies, dislikes: out.dislikes }).length === 0);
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
