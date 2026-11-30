import { findLibraryVariant, normalizeName, type AliasEntry, type MatchConfidence } from "@/lib/exercise-matching";
import { canonicalKey } from "@/lib/exercise-normaliser";
import { existingLibraryName } from "@/lib/exercise-search";

// The import review's guessed exercises (Ron, Oct 26: "not all of these are 100percent matches"). A name the coach matched in an earlier import (their saved alias) is not a guess
// with a score: it says so, plainly. A guess the matcher is less than 90% sure of is never picked for the coach: they choose. Pure, so it is tested.
export const PRESELECT_AT = 0.9;

// The starting choice for a review row: false = use the match, null = nothing picked yet (the coach must choose).
export function preselectUseRaw(confidence: MatchConfidence, score: number): boolean | null {
  if (confidence === "alias") return false;
  return score >= PRESELECT_AT ? false : null;
}

export function matchLabel(row: { fromAlias?: boolean; score: number }): string {
  return row.fromAlias ? "you matched this before" : `${Math.round(row.score * 100)}% match`;
}

// The saved alias a name was matched by (as it is stored, so it can be removed when the coach turns the match down).
export function aliasRawNameFor(rawName: string, aliases: AliasEntry[]): string | null {
  const key = normalizeName(rawName);
  return aliases.find((a) => normalizeName(a.rawName) === key)?.rawName ?? null;
}

// A row is chosen when the coach picked the match, their own new exercise, or a name of their own (customName).
export function allMatchesChosen(rows: { useRaw: boolean | null; custom?: CustomName | null }[]): boolean {
  return rows.every((r) => r.useRaw !== null || !!r.custom);
}

// The coach's own name for a suggestion (Ron, Nov 30: "click into the suggestions and customize the names from there"): an exercise of the library (picked, or typed as one is
// spelled), else a new exercise under the typed name. Saved as the coach's match for the name in the import, so it is used next time. Null for an empty or unusable name.
export interface CustomName {
  name: string;
  isNew: boolean;
}
export function customName(typed: string, libraryNames: string[]): CustomName | null {
  const name = typed.replace(/\s+/g, " ").trim();
  if (!name || name.length > 120 || !/[a-z]/i.test(name)) return null;
  const existing = existingLibraryName(name, libraryNames);
  return existing ? { name: existing, isNew: false } : { name, isNew: true };
}

// Enter in the name box: the library exercise the text is, else the top one in the list; never a new exercise (a half-typed "Dumb" must not become one; adding is a deliberate tap).
export function enterChoice(typed: string, libraryNames: string[], topResult: string | null): CustomName | null {
  const c = customName(typed, libraryNames);
  if (c && !c.isNew) return c;
  return topResult ? { name: topResult, isNew: false } : null;
}

// What the import does with one reviewed suggestion: the exercise name it uses, whether that is a new library exercise, and the alias to save (the coach's own match for the name).
export function reviewedChoice(row: { key: string; rawName: string; matchedTo: string; useRaw: boolean | null; twin: string | null; custom?: CustomName | null }): {
  exerciseName: string;
  isNew: boolean;
  alias: { rawName: string; exerciseName: string } | null;
} {
  if (row.custom) return { exerciseName: row.custom.name, isNew: row.custom.isNew, alias: { rawName: row.key, exerciseName: row.custom.name } };
  if (row.useRaw) {
    const trimmed = row.rawName.trim();
    return { exerciseName: row.twin ?? trimmed, isNew: !row.twin, alias: null };
  }
  return { exerciseName: row.matchedTo, isNew: false, alias: { rawName: row.key, exerciseName: row.matchedTo } };
}

// The exercise already in the library that a typed name IS (case, spacing, a plural, word order or a known abbreviation aside), so "Add it as its own new exercise" never makes a second
// copy of it (Ron, Oct 26: "suggesting that we add a different one that's a replica of the one we already have"): that choice then reads "Use your <name>" and uses that row.
export function libraryTwin(rawName: string, libraryNames: string[]): string | null {
  const key = normalizeName(rawName);
  const canon = canonicalKey(rawName);
  return findLibraryVariant(rawName, libraryNames) ?? libraryNames.find((n) => normalizeName(n) === key) ?? (canon ? libraryNames.find((n) => canonicalKey(n) === canon) ?? null : null);
}
