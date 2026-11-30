// The weeks an imported block is for, from its week label (Nov 30, Ron's import review: a program written as "Weeks 1-3 / 4-6 / 7-9" came out as weeks 1, 4 and 7, with weeks 2, 3, 5,
// 6, 8 and 9 empty and the sign-off box warning about each one). "Weeks 7-9", "Week 7-9", "Wk 1-3", "W4-6", "Weeks 1 to 3", "Weeks 1–3" or a bare "7-9": every week in the range.
// "Week 2", "Wk 2", "W2", "Phase 1 Week 2" or a bare "2": that one week. Anything else: null (the importer numbers it by order). Pure.
const PREFIX = String.raw`\b(?:weeks?|wks?|w)\.?\s*`;
const DASH = String.raw`\s*(?:-|–|—|to|through|thru)\s*`;
const RANGE = new RegExp(`${PREFIX}(\\d+)${DASH}(?:(?:weeks?|wks?|w)\\.?\\s*)?(\\d+)\\b`, "i");
const BARE_RANGE = new RegExp(`^\\s*(\\d+)${DASH}(\\d+)\\s*$`, "i");
const SINGLE = new RegExp(`${PREFIX}(\\d+)`, "i");

// A range is believed only when it reads forward and is a sensible length (a program is at most two years).
export const MAX_WEEK = 104;

export function weekNumbersOfLabel(label: string): number[] | null {
  const range = RANGE.exec(label) ?? BARE_RANGE.exec(label);
  if (range) {
    const from = Number(range[1]);
    const to = Number(range[2]);
    if (from >= 1 && to > from && to <= MAX_WEEK) return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  }
  const single = SINGLE.exec(label) ?? /^\s*(\d+)\s*$/.exec(label);
  if (single) {
    const n = Number(single[1]);
    if (n >= 1 && n <= MAX_WEEK) return [n];
  }
  return null;
}
