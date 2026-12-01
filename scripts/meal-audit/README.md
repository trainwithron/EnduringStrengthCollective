# Meal plan builder audit

The harness for `reports/meal-plan-audit-ORDER.md`. It is never shipped into the app and is never part of `npm test`, because it makes real model calls. The results are in `reports/meal-audit/RESULTS.md`.

## What it runs

- **Part A (one meal slot, 30 requests, `cases/slot-cases.ts`).** Each request is one "Ask the Nutrition Spot" click:
  - the browser half of the planner is mirrored (`slot-audit.ts`): the restrictions note read as rules (`rulesFromTypedText` + `mergeRules`), the archetype from the note (`detectDietArchetype`), the exact request body, and the browser's second filter on what comes back (`filterOptionsByRules`);
  - the server half is the real route `app/api/ai/generate-meal-plan/route.ts` (the real prompt, the USDA verification, the food-rule and macro checks);
  - `plannerMirror()` reads `components/coach/desktop/meal-plan-generator.tsx` and stops the audit if the mirrored calls change.
- **Part B (a day and a week, 12 plans, `cases/plan-cases.ts`).** The planner's flow (`plan-audit.ts`): Generate meal plan (library-first day, carb cycling), AI Suggest All on the day (the real route per meal, or the library fallback when the AI is unavailable), Build the week, "Rebuild with their requests", the client's retry (`lib/meal-plan-retry.ts`) and the allergy rebuild (`lib/allergy-conflict-rebuild.ts` + `suggestMealSlotOptions`).
- **Scoring (`score.ts`).**
  - Macros are recomputed independently from each ingredient line with the audit's own reference table (`reference-foods.ts`, USDA values by state: raw, cooked, dry) and compared with the app's verified numbers.
  - Allergy, diet and dislike safety uses the audit's own explicit hidden-allergen list (`hidden-allergens.ts`), zero tolerance, independent of `lib/allergen-check.ts`.
  - A separate model pass grades "real and appetizing" (`grade.ts`); five cases are graded by hand in RESULTS.md as a check on it.
  - `--part=notes` (free) reads common coach phrasings through the planner's note reader.

## Nothing is written anywhere

`run.mjs` loads the app code through Vite with five modules swapped (`stubs/`):

- Both Supabase clients become `fake-db.ts`: the invented client, their preferences and their plans live in memory; the USDA tables, recipes and Ron's starred meals are read from the live database read-only (a write throws before anything is sent); any other table throws.
- The AI usage log becomes a local token ledger (`ledger.ts`) priced with `lib/ai-budget.ts`; it stops before a call once the spend passes the cap.
- The credit and free-tier checks are always allowed, and nothing is spent.

## Running

From the repo root. The keys come from the main folder's `.env.local` and are never printed.

```
node --env-file="<main folder>/.env.local" scripts/meal-audit/run.mjs --dry
node --env-file="<main folder>/.env.local" scripts/meal-audit/run.mjs --part=all --cap=10
node scripts/meal-audit/summarize.mjs
```

Options:

- `--part=slot|plan|notes|all`;
- `--part=rescore` re-scores the saved Part A runs with the current checks (no model calls);
- `--part=graderaw` grades every option the model wrote, shown or not;
- `--only=A01,B03`, `--cap=10`, `--suffix=-r2` (a second Part A run, saved beside the first), `--nograde`.

`match-probe.mts` (plain `node --env-file=... scripts/meal-audit/match-probe.mts`, read-only, free) is the v1 probe of the old matcher: how it read 30 common ingredient lines. Its output is `reports/meal-audit/runs-v1/match-probe.txt`. `--part=probe` runs the same 30 lines (`probe-lines.ts`) through the app's current verifier.

## v2 (Dec 1, master 949cdbe8)

The audit was re-run after the fixes, with the same cases, scoring, grader and model. The results are in `reports/meal-audit/RESULTS.md` (before/after at the top), and the v1 report and runs are in `RESULTS-v1.md` and `runs-v1/`. What changed in the harness:

- The planner mirror and its source check were updated for the new calls:
  - the note-aware generate step;
  - "Rebuild with their requests" split into restrictions and favorites;
  - the library fallback on a 200 with zero options;
  - 3-at-a-time AI Suggest All (its wall time is worked out from the measured call times);
  - the empty-meal save guard.
- The fake database forwards the two read-only food-search functions the verifier now calls (`search_usda_foods`, `correct_food_search_words`), and stands in for `client_intake` (a case's date of birth).

## v3 (Dec 1, master c9862dbd)

The audit was run a third time, with the same cases, scoring, grader and model. The results are in `reports/meal-audit/RESULTS.md` (a v1 | v2 | v3 table at the top), and the earlier reports and runs are in `RESULTS-v1.md`, `RESULTS-v2.md`, `runs-v1/` and `runs-v2/`. What changed in the harness:

- The planner did not change, so its mirror guard passed as it was.
- The allergy rebuild mirrors the route's new limits: no shorter retry, no AI meal started after 75 s, each one finished by 100 s.
- The model now writes 5 options and the best 3 are shown, so "unverified" is counted from the audit's re-verification, and a separate "passed but not shown" count covers good options beyond the best 3.
- `--part=glutenprobe` (free) prints the app's own gluten and soy reading of 21 risk lines.
- `--part=graderaw` grades run 1 only by default (`--all-runs` adds the second runs, as v2 did).
