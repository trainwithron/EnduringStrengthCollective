import { estimateOneRepMax } from "@/lib/one-rep-max";

// A personal record is per number of reps: a set is a record when no earlier set was at least as heavy for at least as many reps. For the share card, which set of the session "earned" a record: among
// the session's sets, those no earlier set matched, and of those the strongest by estimated 1RM (the heavier one if tied). With no earlier sets, every set qualifies. Null when no set qualifies.
export interface WeightedSet {
  weight: number;
  reps: number;
}

// The best set of a lift on the card: the heaviest, and at the same weight the one with more reps (Ron, Dec 8: 55 x 8, 8, 5 showed as 55 x 5).
export function isBetterSet(a: WeightedSet, b: WeightedSet): boolean {
  return a.weight > b.weight || (a.weight === b.weight && a.reps > b.reps);
}

// The strongest set by estimated 1RM; null when no set can be estimated (more than 8 reps).
export function bestEstimatedSet(sets: WeightedSet[]): (WeightedSet & { estimate: number }) | null {
  let best: (WeightedSet & { estimate: number }) | null = null;
  for (const s of sets) {
    const estimate = estimateOneRepMax(s.weight, s.reps);
    if (estimate != null && (!best || estimate > best.estimate)) best = { weight: s.weight, reps: s.reps, estimate };
  }
  return best;
}

export function pickRecordSet(sessionSets: WeightedSet[], priorSets: WeightedSet[]): WeightedSet | null {
  const earned = sessionSets.filter((s) => s.weight > 0 && !priorSets.some((p) => p.weight >= s.weight && p.reps >= s.reps));
  if (earned.length === 0) return null;
  const score = (s: WeightedSet) => estimateOneRepMax(s.weight, s.reps) ?? s.weight;
  return earned.reduce((best, s) => (score(s) > score(best) || (score(s) === score(best) && s.weight > best.weight) ? s : best));
}
