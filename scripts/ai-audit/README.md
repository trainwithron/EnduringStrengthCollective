# AI builder + importer accuracy audit

The harness for `reports/ai-builder-accuracy-audit-ORDER.md`. It is never shipped into the app and is never part of `npm test`, because it makes real model calls.

## What it runs

- **Part A (imports, 15 cases, `cases/import-cases.ts`).** Each program has a known answer: weeks, days, exercises, sets, reps, rest, RPE, notes and supersets.
  - Each one is written out the way coaches send it (`render.ts`): typed text, messy shorthand, CSV and Excel in three layouts, a typed PDF, and Strong and Hevy exports.
  - It then goes through the app's own path for that format:
    - text and PDF go through the real `/api/ai/parse-workout` route;
    - spreadsheets go through the browser reader calls (`detectColumns`, `parseImportRows`, `mergeIdenticalSetRows`).
  - Then comes the wizard's matching step against Ron's real library and aliases.
  - `prepareImport` lives inside the wizard component, so it is mirrored. `wizardMirror()` reads the wizard's source and stops the audit if the mirrored calls change.
- **Part B (builds, 20 cases, `cases/build-cases.ts`).** Each request goes through the builder exactly as the chat sends it:
  - the plan questions (`missingQuestions` / `withAnswers`);
  - the days planned from the words (`planSlots` / `weekDaysFor`);
  - one call per day to the real `/api/ai/build-day` route, carrying the run token and the Spotter keys.
  - Clients are invented: an age (date of birth), a level and a coach's note.
- **Scoring.** What can be counted is counted automatically (`import-audit.ts`, `build-audit.ts`). A separate model pass grades each build against `grade.ts`'s rubric. Five builds are graded by hand in `reports/ai-audit/RESULTS.md` as a check on that grader.

## Nothing is written anywhere

`run.mjs` loads the app code through Vite with five modules swapped (`stubs/`):

- Both Supabase clients become `fake-db.ts`:
  - the program and the invented client live in memory;
  - the library, aliases, movement patterns, biomech tags and learned rules are read from the live database, read-only;
  - a write to one of those throws before anything is sent;
  - any table it doesn't know throws too.
- The AI usage log becomes a local token ledger (`ledger.ts`), priced with the app's own `lib/ai-budget.ts` table. It stops before a call once the spend passes the cap.
- The credit and free-tier checks are always allowed, and nothing is spent.

## Running

From the repo root. The keys come from the main folder's `.env.local` and are never printed.

```
node --env-file="../Enduring Strength Collective/.env.local" scripts/ai-audit/run.mjs --dry
node --env-file="../Enduring Strength Collective/.env.local" scripts/ai-audit/run.mjs --part=all --cap=15
```

Options:

- `--part=import|build|grade|all`
- `--only=A01,B03`
- `--cap=15`

`--dry` runs A01 and B01, plus B01's grade. With `--only` it runs those cases instead, and the output still goes to `runs/dry/`.

Every run's raw JSON is written to `reports/ai-audit/runs/`, and the token totals go to `runs/ledger.json`.
