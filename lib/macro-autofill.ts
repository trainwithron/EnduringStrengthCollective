// Ron, Oct 21 (setting Johann's target): "it needs to automatically fill in the last blank. So I don't have to sit there and do the math." When a coach has typed three of calories, protein, carbs and
// fat, the fourth is worked out from them (4 kcal a gram of protein or carbs, 9 of fat), shown in a muted style, and recomputed as they type; typing into it makes it theirs. With all four typed and not adding
// up (more than 25 kcal apart), one quiet line says what they add up to. Nothing is blocked.
//
// Ron, Dec 6: "if I have my calories set to 2,400 and I hit my protein number in there as 180 ... and then my carbs ... say 300. It should auto-calculate the remaining macro, which would be fats ... and
// vice versa. So if I do protein and fat, then the carbs that are left over should autofill." So with calories set and no blank, once the coach types in this sitting the REMAINING macro is recomputed from
// calories minus the other two, even when it already held a number (a saved 2400 / 180 / 250 / 75 with carbs changed to 300: fat becomes 53). The remaining macro is the one of protein, carbs and fat typed
// into least recently; ones not touched this sitting are oldest, fat first, then carbs, protein last. Typing over the worked-out number makes it theirs, and the next-oldest is worked out on the next edit.
export type MacroKey = "calories" | "protein" | "carbs" | "fat";
export type MacroPart = Exclude<MacroKey, "calories">;
export type MacroDraft = Record<MacroKey, string>;

export const MACRO_KEYS: readonly MacroKey[] = ["calories", "protein", "carbs", "fat"];
const KCAL_PER_GRAM: Record<MacroPart, number> = { protein: 4, carbs: 4, fat: 9 };
// Not typed into this sitting: fat is worked out before carbs, protein last.
const UNTOUCHED_FIRST: readonly MacroPart[] = ["fat", "carbs", "protein"];
export const MISMATCH_KCAL = 25;
export const WORKED_OUT_NOTE = "worked out";

export interface MacroAutofill {
  /** The field that was worked out (the one blank, or the remaining macro), or null. */
  key: MacroKey | null;
  value: number | null;
  /** All four in and more than 25 kcal apart: what protein, carbs and fat add up to. */
  mismatchTotal: number | null;
}

/** One sitting at a target form: what is in the four fields, the fields typed into (oldest first), and whether the latest typing was over the worked-out number (it is theirs until the next edit). */
export interface MacroSitting {
  draft: MacroDraft;
  edited: readonly MacroKey[];
  own: boolean;
}

function num(raw: string): number | null {
  const t = raw.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const kcalOf = (p: number, c: number, f: number) => p * 4 + c * 4 + f * 9;

/** Of protein, carbs and fat, the one typed into least recently this sitting. */
export function remainderKey(edited: readonly MacroKey[]): MacroPart {
  const typed = edited.filter((k): k is MacroPart => k !== "calories");
  return UNTOUCHED_FIRST.find((k) => !typed.includes(k)) ?? typed[0];
}

export function macroAutofill(draft: MacroDraft, edited: readonly MacroKey[] = [], own = false): MacroAutofill {
  const blanks = MACRO_KEYS.filter((k) => draft[k].trim() === "");
  const values = Object.fromEntries(MACRO_KEYS.map((k) => [k, num(draft[k])])) as Record<MacroKey, number | null>;
  const none: MacroAutofill = { key: null, value: null, mismatchTotal: null };
  if (blanks.length > 1) return none;
  // The one blank; with no blank, the remaining macro once the coach has typed this sitting (not while a number they typed over the worked-out one stands).
  const key: MacroKey | null = blanks[0] ?? (edited.length > 0 && !own ? remainderKey(edited) : null);
  // a field the coach has just emptied stays empty while they are still in it
  if (blanks.length === 1 && key === edited[edited.length - 1]) return none;
  // the other three must be real numbers
  if (MACRO_KEYS.some((k) => k !== key && values[k] == null)) return none;
  const v = values as Record<MacroKey, number>;
  const mismatch = (protein: number, carbs: number, fat: number) => {
    const total = Math.round(kcalOf(protein, carbs, fat));
    return Math.abs(total - v.calories) > MISMATCH_KCAL ? total : null;
  };
  if (key == null) return { ...none, mismatchTotal: mismatch(v.protein, v.carbs, v.fat) };
  if (key === "calories") return { ...none, key, value: Math.round(kcalOf(v.protein, v.carbs, v.fat)) };
  const others = MACRO_KEYS.filter((k): k is MacroPart => k !== "calories" && k !== key).reduce((sum, k) => sum + v[k] * KCAL_PER_GRAM[k], 0);
  const value = Math.max(0, Math.round((v.calories - others) / KCAL_PER_GRAM[key]));
  // 0 because the other two already pass the calories: the line says what they add up to
  const parts = { ...v, [key]: value };
  return { key, value, mismatchTotal: mismatch(parts.protein, parts.carbs, parts.fat) };
}

/** The four values with the worked-out one filled in: what is saved. */
export function withAutofill(draft: MacroDraft, fill: MacroAutofill = macroAutofill(draft)): MacroDraft {
  return fill.key && fill.value != null ? { ...draft, [fill.key]: String(fill.value) } : draft;
}

/** "These add up to 2,160 calories", or null. */
export function mismatchLine(fill: MacroAutofill): string | null {
  return fill.mismatchTotal == null ? null : `These add up to ${fill.mismatchTotal.toLocaleString("en-US")} calories`;
}

export const startSitting = (draft: MacroDraft): MacroSitting => ({ draft, edited: [], own: false });

export const sittingAutofill = (s: MacroSitting): MacroAutofill => macroAutofill(s.draft, s.edited, s.own);

/** The coach typed into a field: it becomes the most recently edited. */
export function typeMacro(s: MacroSitting, key: MacroKey, value: string): MacroSitting {
  const fill = sittingAutofill(s);
  const last = s.edited[s.edited.length - 1];
  const own = fill.key === key || (s.own && last === key);
  // moving on to another field keeps a number worked out over an older one (a blank stays blank: it is still the one worked out)
  const keep = key !== last && fill.key != null && s.draft[fill.key].trim() !== "";
  const draft = keep ? withAutofill(s.draft, fill) : s.draft;
  return { draft: { ...draft, [key]: value }, edited: [...s.edited.filter((k) => k !== key), key], own };
}

/** The coach left a field: one they emptied counts as untouched again, so it is the one worked out. */
export function leaveMacro(s: MacroSitting, key: MacroKey): MacroSitting {
  if (s.draft[key].trim() !== "" || s.edited[s.edited.length - 1] !== key) return s;
  return { ...s, edited: s.edited.filter((k) => k !== key), own: false };
}

/** Numbers put in by a button (the calculator, a carb fill, a saved target): what is shown stays, the new numbers go in, and a new sitting starts. */
export function fillMacros(s: MacroSitting, values: Partial<MacroDraft>): MacroSitting {
  return startSitting({ ...withAutofill(s.draft, sittingAutofill(s)), ...values });
}
