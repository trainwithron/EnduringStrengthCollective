// Correlating-week weight suggestion — NOT "show last session's number."
// Looks back through real logged history for the most recent PAST set on
// the same exercise whose own TARGET rep count (ideally target RPE/RIR
// too) matches this set's target, and suggests that session's real
// logged weight — so an undulating cycle correctly reaches back past the
// intervening different-rep-target weeks to the last time this exact rep
// scheme was actually trained, rather than the immediately prior session.

export interface LoggedSetForSuggestion {
  loggedAt: string; // ISO — used only to pick the most recent match
  weight: number | null;
  targetReps: number | null;
  targetRpe: number | null;
  targetRir: number | null;
}

// Most recent entry whose target reps match exactly, preferring one whose
// target RPE/RIR also match (when the current set actually has an
// RPE/RIR target to compare against) over one that only matches on reps.
export function findCorrelatingWeightSuggestion(
  history: LoggedSetForSuggestion[],
  currentTargetReps: number | null,
  currentTargetRpe: number | null = null,
  currentTargetRir: number | null = null
): number | null {
  // A set logged with no weight (bodyweight: 0 or blank) suggests no weight: never a grey "0", and never an older weighted session in its place.
  const weight = findCorrelatingEntry(history, currentTargetReps, currentTargetRpe, currentTargetRir)?.weight ?? null;
  return weight != null && weight > 0 ? weight : null;
}

// The logged set that match is: the default progression (lib/default-progression.ts) reads that session's sets, so "last time at this rep scheme" is found the one same way.
export function findCorrelatingEntry<T extends LoggedSetForSuggestion>(
  history: T[],
  currentTargetReps: number | null,
  currentTargetRpe: number | null = null,
  currentTargetRir: number | null = null
): T | null {
  if (currentTargetReps == null) return null;

  // every set at this rep scheme, with a weight or not: the most recent one is "last time", even when it was done at bodyweight
  const repMatches = history.filter((h) => h.targetReps === currentTargetReps);
  if (repMatches.length === 0) return null;

  const wantsRpeOrRir = currentTargetRpe != null || currentTargetRir != null;
  if (wantsRpeOrRir) {
    const tightMatches = repMatches.filter(
      (h) =>
        (currentTargetRpe == null || h.targetRpe === currentTargetRpe) &&
        (currentTargetRir == null || h.targetRir === currentTargetRir)
    );
    if (tightMatches.length > 0) return mostRecent(tightMatches);
  }

  return mostRecent(repMatches);
}

function mostRecent<T extends LoggedSetForSuggestion>(entries: T[]): T {
  return entries.reduce((latest, e) => (e.loggedAt > latest.loggedAt ? e : latest));
}

// Reconciles the history-based suggestion above with an explicit
// coach/generator-set target_weight for THIS set (e.g. a linear
// progression's computed next step, or a manually typed number). The
// explicit target wins only when it represents real forward progression
// beyond what history shows — a linear program's "105" beats a stale
// "100" from last time at this same rep target — but a lower or equal
// explicit number (a generator's percentage guess for a wave's repeat
// week, for instance) never overrides genuine logged history, since the
// real number an athlete actually lifted is more trustworthy than a
// guess once one exists.
export function resolveWeightSuggestion(
  correlatingMatch: number | null,
  explicitTarget: number | null
): number | null {
  if (explicitTarget != null && (correlatingMatch == null || explicitTarget > correlatingMatch)) {
    return explicitTarget;
  }
  return correlatingMatch ?? explicitTarget;
}
