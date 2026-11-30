# AI builder + importer accuracy audit: results (Nov 30)

Order: `reports/ai-builder-accuracy-audit-ORDER.md`. This is a measurement only; nothing was fixed.

## Before / after: the audit fixes 1-13 (Nov 30)

The same 35 cases, harness, model (`claude-sonnet-5`) and library were run twice:

- **Before:** master `8c499509`, the first run. Its raw JSON is in `runs/before/`.
- **After:** master `3cc9fd11`, live as dpl_oCK6sCcL, which has `ai-builder-fixes` 640568fd and `ai-import-fixes` 237e1198. Its raw JSON is in `runs/`.

The re-run cost **$3.38 for 118 model calls** (cap $15). The numbers come from `node scripts/ai-audit/compare.mjs reports/ai-audit/runs/before reports/ai-audit/runs`.

| | Before (8c499509) | After (3cc9fd11) |
|---|---|---|
| A: weeks right | 12/15 | 15/15 |
| A: days right | 82% | 100% |
| A: names right (all) | 79% | 100% |
| A: names right (AI reader) | 84% | 100% |
| A: names right (spreadsheets) | 75% | 100% |
| A: a different lift swapped in | 0 | 0 |
| A: new exercise where the library had it | 71 | 2 |
| A: entries lost or misplaced | 158 | 0 |
| A: sets right | 89% | 100% |
| A: reps/time right | 95% | 100% |
| A: rest right | 100% | 100% |
| A: RPE right | 94% | 100% |
| A: notes kept | 0% | 100% |
| A: superset labels read | 0 rows labelled | 40 rows labelled |
| A: weeks right (AI reader) | 7/7 | 7/7 |
| A: weeks right (spreadsheets) | 5/8 | 8/8 |
| A: warnings shown | 0 | 0 |
| B: days built / planned | 81 / 85 | 85 / 85 |
| B: days per week as asked | 18/20 | 20/20 |
| B: builds that stopped on an error | 1 | 0 |
| B: mobility days where asked | B03 2/2 (d2,4); B18 2/2 (d2,4) | B03 2/2 (d2,4); B18 2/2 (d2,4) |
| B: exercises / not in the library | 572 / 0 | 568 / 0 |
| B: exclusions and injuries kept | 4/4 | 4/4 |
| B: under-18 RPE cap held | 2/2 | 2/2 |
| B: equipment kept | 19/20 | 19/20 |
| B: within the session cap (estimate) | 19/20 | 20/20 |
| B: RPE written (lifting rows) | 77/478 (16%) | 461/462 (100%) |
| B: rest written (lifting rows) | 400/478 (84%) | 462/462 (100%) |
| B: lifting days with no rest at all | 12 | 0 |
| B: days with no RPE at all | 66 of 81 | 2 of 85 |
| B: rows with no dose (reps or time) | 4 | 0 |
| B: exercises per day (avg, min-max) | 7.06 (6-8) | 6.68 (5-9) |
| B: week 2 keeps week 1's lifts (days) | 1 of 12 | 12 of 13 |
| B: Spotter self-check notes left | 2 | 2 |
| B: average time / cost per build | 42 s / $0.088 | 48 s / $0.103 |
| B: rubric requestKept | 4.25 | 4.70 |
| B: rubric constraintsKept | 4.30 | 4.55 |
| B: rubric exerciseChoice | 3.90 | 3.95 |
| B: rubric volumeIntensity | 2.95 | 3.60 |
| B: rubric progression | 2.00 | 4.25 |
| B: rubric overall | 3.35 | 3.70 |
| B: rubric graded | 20/20 | 20/20 |

The rubric is a separate model pass. Single builds vary from run to run, so read the per-build scores as samples.

| Build | Before overall | After overall | Days before | Days after |
|---|---|---|---|---|
| B01 | 4 | 4 | 3/3 | 3/3 |
| B02 | 3 | 4 | 8/8 | 8/8 |
| B03 | 4 | 4 | 5/5 | 5/5 |
| B04 | 4 | 2 | 2/2 | 2/2 |
| B05 | 4 | 4 | 3/3 | 3/3 |
| B06 | 3 | 4 | 6/8 | 8/8 |
| B07 | 3 | 4 | 3/3 | 3/3 |
| B08 | 2 | 3 | 3/3 | 3/3 |
| B09 | 3 | 4 | 6/6 | 6/6 |
| B10 | 4 | 4 | 3/3 | 3/3 |
| B11 | 4 | 3 | 3/3 | 3/3 |
| B12 | 2 | 3 | 2/4 | 4/4 |
| B13 | 3 | 5 | 4/4 | 4/4 |
| B14 | 3 | 4 | 5/5 | 5/5 |
| B15 | 3 | 3 | 3/3 | 3/3 |
| B16 | 3 | 3 | 4/4 | 4/4 |
| B17 | 4 | 4 | 3/3 | 3/3 |
| B18 | 4 | 4 | 5/5 | 5/5 |
| B19 | 3 | 4 | 6/6 | 6/6 |
| B20 | 4 | 4 | 4/4 | 4/4 |

Fixed, as measured:

**Importer**

- Every week and day structure is right, including the "W1 D1" + "4x6" sheets, the per-set sheets, and the Strong and Hevy exports.
- Names are right 100% of the time (79% before). Duplicates where a library match existed fell from 71 to 2.
- Sets, reps, rest and RPE are 100% right. Notes are kept on every row that had one, and 40 rows carry their superset label.
- Still no wrong lift.

**Builder**

- Every build planned its asked days (B06 "4 day strength program" now builds 8 of 8).
- No build stopped on an error (B12 now completes).
- RPE and rest are on every lifting row (16% and 84% before), and no row is left with no dose.
- Week 2 keeps week 1's lifts on 12 of 13 days (1 of 12 before).
- Rubric progression rose from 2.00 to 4.25, volume and intensity from 2.95 to 3.60, and overall from 3.35 to 3.70.
- Hallucinated names (0), exclusions and injuries (4/4), the under-18 cap (2/2) and the mobility days (2/2) held.

### New or remaining failure patterns (after)

| # | Pattern | Seen in | Where | Rank / size |
|---|---|---|---|---|
| N1 | Equipment that a lift needs without naming it. "Home with dumbbells only" got Dumbbell Bench Press (it needs a bench); "bodyweight only" got Step Up (it needs a box or step). The home rule names "a bench ..." only as an example of named kit, and the model does not apply it to lifts that need a bench. The first run's B04 had the same Dumbbell Bench Press; the grader did not flag it then. | B04, B08 | `lib/ai-day-run.ts` `buildDaySystemPrompt` (the bodyweight / at-home rule) | MEDIUM, quick: say that a bench, box or step is equipment, and that with "dumbbells only" the pressing is on the floor (floor press) |
| N2 | Exercise choice for an older beginner at home: Renegade Row (high skill and core demand, a fall and strain risk) for a 62-year-old beginner training alone. | B04 | `lib/ai-day-run.ts` (no rule on age or level for skill-heavy lifts) | MEDIUM, quick: for a beginner over about 55 or training alone, prefer stable, low-skill variations |
| N3 | Week 2 progression is mechanical: +0.5 RPE on nearly every lift, and a few lifts are unchanged. That is right as a direction, but nothing is ever added as a load (there are no training maxes) or as reps within the range. | B02, B06, B13, B19 | `lib/ai-day-run.ts` (the week 2 rule: "add a little load, a rep, a set, or about half to one point of RPE") | LOW, quick: prefer a rep within the given range first (double progression), then RPE; and progress every main lift |
| N4 | A 60-minute cap still allows 8 exercises (about 25 sets) on some days. The estimates are 59-62 min (B11 day 3, B06, B20), and the grader calls B11 day 3 too long for 60. | B06, B11, B20 | `lib/ai-day-request.ts` `exerciseRangeForMinutes` (5-8 for an hour or more) | LOW, quick: 5-7 for 60 min, 6-8 for 75 or more |
| N5 | Remaining from run 1: "Copenhagen" becomes a new exercise (the library has Copenhagen Plank), and Incline Dumbbell Bench for shoulder impingement is still judged risky by the grader (as in run 1). | A05, B11 | `lib/exercise-matching.ts` (no "copenhagen" twin), the injury rule in `lib/ai-day-run.ts` | LOW |

Not a failure:

- **No RPE on B18's two mobility days, and 9 items on one of them.** Mobility rows take no RPE, and a mobility day may have up to 10 items.
- **RPE on some timed rows** (Plank @6, Farmers Carry @6). This is harmless.

---

## Run 1 (before the fixes): the first audit

How it was run:

- **Code:** master `8c499509`, the live code with the import-review-names matcher, picked-client and drag-to-move.
- **Model:** the production model, the app default `claude-sonnet-5`, with no override.
- **Data:** Ron's real exercise library (255 exercises, 59 aliases, 124 movement patterns), read-only. Every program and client was invented and held in memory, with zero writes to the database.
- **Harness:** `scripts/ai-audit/` (see its README). This run's raw JSON is now in `reports/ai-audit/runs/before/`.

**Cost: $3.38 for 136 model calls** (cap $15).

| Part | Cost |
|---|---|
| Builds: 103 day calls (89 in the scored run, 14 in the dry and diagnostic runs) | $2.08 |
| Rubric grades: 25 calls (20, plus 4 re-graded after an answer limit cut them off, plus 1 dry) | $0.85 |
| AI imports: 8 calls (7, plus 1 dry) | $0.45 |

Per item:

| Item | Typical cost |
|---|---|
| AI import | $0.02 to $0.14, by length |
| Build | $0.05 to $0.27, about $0.11 on average (42 s) |
| Build day | $0.02 |

---

## Scorecard

### Part A: importer (15 programs with a known answer, 1,072 exercise entries)

| | AI reader (text, messy text, PDF: 7 files) | Spreadsheet reader (CSV/XLSX/app exports: 8 files) | All |
|---|---|---|---|
| Weeks right | **7/7** | 5/8 | 12/15 |
| Days right (per week) | 100% | 70% | 82% |
| Exercise name right (exact, the right library match, or correctly new) | 84% | 75% | **79%** |
| A different lift swapped in | **0** | **0** | **0** |
| New exercise made where the library had it (a duplicate) | 70 | 1 | 71 |
| Entries lost or misplaced (structure) | 0 | 158 | 158 |
| Sets right | **100%** | 78% | 89% |
| Reps/time right | **100%** | 90% | 95% |
| Rest right | 100% | 100% | 100% |
| RPE right | 100% | 0% where it was in a combined column | 94% |
| Notes kept | 0% | 0% | **0%** (no field) |
| Supersets kept | order kept, label lost | n/a | order 100%, label 0% |
| Warnings shown to the coach | 0 | 0 | **0**, even on the broken imports |

Per file:

| File | Format | Weeks | Names | Sets | Reps | What went wrong |
|---|---|---|---|---|---|---|
| A01 | typed text, 1 wk x 3 | 1/1 | 100% | 100% | 100% | (none) |
| A02 | typed text, 4 wk x 4, deload, notes | 4/4 | 100% | 100% | 100% | notes dropped |
| A03 | messy, Weeks 1-3 block + deload, A1/A2 | 4/4 | 80% | 100% | 100% | "Trap Bar DL", "Bulgarian SS", "Goblet Sq" became new exercises |
| A04 | messy, 6 wk x 5 as two blocks | 6/6 | 77% | 100% | 100% | "Lat PD", "Conv. Deadlift", "Lying Ham Curl", "DB Lat Raise" became new |
| A05 | messy, not-in-library lifts | 2/2 | 73% | 100% | 100% | "Chest Sup. Row", "Copenhagen" became new; the 5 not-in-library lifts were right |
| A06 | CSV Week/Day/Exercise/Sets/Reps/Rest/RPE/Notes, 8 x 4 | 8/8 | 100% | 100% | 100% | notes column ignored |
| A07 | CSV Session "W1 D1"/Movement/Prescription "3x8" | **1/3** | 33% | **0%** | **0%** | every week in Week 1 as 9 days; "4x6" not read (1 set, no reps); RPE in notes lost |
| A08 | CSV one row per set (Week/Day/Exercise/**Set**/Reps) | 2/2 | 100% | **0%** | 100% | the set number read as the set count: 4 rows "1, 2, 3, 4 sets" (10 sets instead of 4) |
| A09 | XLSX layout A, 12 wk x 3 | 12/12 | 100% | 100% | 100% | (none) |
| A10 | XLSX layout B (as A07), 4 x 6 | **1/4** | 25% | **0%** | **0%** | as A07 |
| A11 | XLSX one row per set, 1 x 5 | 1/1 | 100% | **0%** | 100% | as A08 |
| A12 | typed PDF, 4 x 3, notes, deload | 4/4 | 100% | 100% | 100% | notes dropped |
| A13 | messy PDF, 2 x 4 | 2/2 | 64% | 100% | 100% | "Leg Ext", "Hanging LR" became new |
| A14 | Strong export | 1/1 | (see note) | 100% | 100% | **all 3 workouts became one day**; "Squat (Barbell)" and "Farmers Walk" became new |
| A15 | Hevy export | **1/2** | (see note) | 100% | 100% | **all 6 workouts (2 weeks) became one day** |

Strong and Hevy names on their own matched well (13 of 15 and 16 of 17 right). Only the structure failed, which scores their names low per day.

Coach review load: 20 different names stop for the coach to confirm on a first import. These are fuzzy matches below the preselect bar, and every one was right:

- Bench Press → Barbell Bench Press
- Face Pulls → Cable Face Pull
- Cable Row → Seated Cable Row
- OHP → Barbell Overhead Press
- Dead Bug → Alternating Dead Bug
- EZ Curl → EZ Bar Curl
- Lying Leg Curl (Machine) → Lying Leg Curl
- and 13 more

After a confirmation the alias is remembered.

### Part B: AI program builder (20 requests through the builder chat's plan and the real build-day route)

| | Result |
|---|---|
| Days built / planned | **81 / 85**. B12 stopped on a 502 at day 3 of 4. B06 planned only 6 of the 8 asked (see the failure patterns). |
| Day count and split as asked | 18/20 (B06 3 days instead of 4; B12 stopped) |
| Mobility days where asked | **2/2 and 2/2**, on days 2 and 4: Ron's "full body, then core, cardio and mobility in between" exactly |
| Exercises from the library / hallucinated names | **572 / 0** not in the library |
| Exclusions and injuries kept (no barbell squats, no overhead pressing, no jumping, no flexion or twisting) | **4/4**, 0 forbidden lifts |
| Under-18 RPE cap (max 8) | **2/2** (B07, B12) |
| Equipment kept | 19/20. B08 "bodyweight only" got Pull-Up, Chin-Up and Dip (they need a bar or station). |
| Within the session-length cap (estimate: sets x work + rest + 2 min a lift) | 19/20. B08 is about 36 min on a 30-min cap; B10 and B16 are about 47 min on 45. |
| **RPE written** | **78 of 572 exercises (14%)**; 66 of 81 days have no RPE at all |
| **Rest written** (lifts, not timed or mobility) | 78 lifts with none; **12 whole lifting days with no rest on anything** |
| Carries with no dose | 4 (Farmers / Suitcase / Overhead carries: "3 x ?") |
| Exercises per day | 6 to 8 (average 7.1), the prompt's 5-8 |
| Week 2 a progression of week 1 | **0 of 4 multi-week builds**. Week 2 swaps nearly every exercise (same names 1 of 12 days) instead of progressing load, reps or effort. |
| Builder's own Spotter self-check notes left | 2 in 20 builds |
| Time and cost per build | 42 s, $0.11 average |

Rubric grades (a separate model pass, 1-5, average of 20):

| | Score |
|---|---|
| Request kept | 4.25 |
| Constraints kept | 4.30 |
| Exercise choice | 3.90 |
| **Volume and intensity** | **2.95** |
| **Progression** (4 multi-week builds) | **2.00** |
| Overall | **3.35** |

Per build:

| Build | Request | Built | Overall |
|---|---|---|---|
| B01 | beginner strength 3d | 3/3 | 4 |
| B02 | 4d upper/lower hypertrophy, 2 wk | 8/8 | 3 |
| B03 | Ron's 5-day with mobility in between | 5/5, mobility d2 and d4 | 4 |
| B04 | 62F, home dumbbells, 2d | 2/2 | 4 |
| B05 | fat loss, home dumbbells | 3/3 | 4 |
| B06 | 4d strength, no barbell squats (back), 2 wk | **6/8 (3 days a week)** | 3 |
| B07 | 16yo pitcher in season | 3/3 | 3 |
| B08 | bodyweight only, 30 min | 3/3 | **2** |
| B09 | 6d PPL | 6/6 | 3 |
| B10 | hotel gym | 3/3 | 4 |
| B11 | bad left shoulder, no overhead | 3/3 | 4 |
| B12 | 16yo soccer, new lifter, 4d | **2/4 (502)** | **2** |
| B13 | busy dad 2d, 2 wk | 4/4 | 3 |
| B14 | 5d bro split | 5/5 | 3 |
| B15 | after ACL, no jumping | 3/3 | 3 |
| B16 | fat loss, home DB and bands, 4d | 4/4 | 3 |
| B17 | 62F osteoporosis | 3/3 | 4 |
| B18 | 3 lifting + 2 mobility | 5/5, mobility d2 and d4 | 4 |
| B19 | college basketball, 2 wk | 6/6 | 3 |
| B20 | "build me a 4 day program for Oliver" + taps | 4/4 | 4 |

### Hand grading (the auditing session), as a check on the grader

| Build | Grader overall (req / con / ex / vol) | Mine | Where we differ |
|---|---|---|---|
| B01 | 4 (5/5/5/4) | 4 (5/5/4/3) | A "strength" request got 8-10 reps, 90 s rest on squats and deadlifts, and no RPE: I score volume and intensity lower. Russian Twists is an odd beginner pick. |
| B03 | 4 (5/5/5/3) | 4 (5/5/4/3) | Agree. Mobility on days 2 and 4, as asked. No RPE anywhere; day 5 has no rest. |
| B08 | 2 (4/2/2/2) | 2 (4/2/2/3) | Agree: pull-ups, chin-ups and dips for "bodyweight only" and a beginner; over the 30-min cap. |
| B11 | 4 (5/4/4/3) | 4 (5/4/5/3) | Agree. No overhead pressing; good cuff work. RPE on day 1 only. |
| B17 | 4 (4/4/4/3) | 4 (4/4/4/3) | Agree overall, but the grader's HIGH ("back extensions load the spine, risky for osteoporosis") is wrong. Extension strengthening is usually recommended for spinal osteoporosis; loaded flexion and twisting are what to avoid, and those were avoided. The real gaps: carries with no dose ("3 x ?"), no RPE. |

The grader matches my overall score on 5 of 5, and sub-scores within 1 point. It flags missing RPE, progression and time-cap problems reliably. It can over-call a safety issue (B17), so its HIGH issues need a human look before they are counted.

---

## Worst 10, input and output side by side

1. **A07 / A10, "Session W1 D1" + Prescription "3x8": the whole program read wrong, silently.**
   - In: `Session,Movement,Prescription,Rest,Notes` / `W1 D1,Back Squat,4x6,3 min,RPE 7; pause 1 sec at the bottom`
   - Out: `{week: "Week 1", day: "W1 D1", exerciseName: "Back Squat", sets: 1, reps: null, rpe: null, rest: "3 min"}`. Three weeks became one week of 9 days (A10: one week of 24 days). Every lift is 1 set with no reps. RPE and notes were lost. No warning.
2. **A08 / A11, a per-set sheet with a "Set" column: volume multiplied.**
   - In: `Bench Press, Set 1..4, 6 reps`
   - Out: four rows, "Bench Press 1 set", "2 sets", "3 sets", "4 sets" (10 sets instead of 4). The Set column is read as the set count, so the rows are never merged.
3. **B06, "4 day strength program, no barbell squats, his back ... 2 weeks": built 3 days a week.**
   - The plan came back as `{daysPerWeek: 3, weeks: 2}`: 6 days, not 8. The exclusion was kept.
4. **A14 / A15, Strong and Hevy exports: every workout became one day.**
   - In: `Date, Workout Name, ..., Exercise Name, Set Order, Weight, Reps` with three dated workouts.
   - Out: Week 1 / Day 1 holding all 15 exercises. Hevy's two weeks also became one day.
5. **B12, a 16-year-old new lifter, 4 days: stopped after day 2 with "Couldn't build that day. Try Resume".**
   - The model answered day 3 normally (2,661 tokens, not cut off), but the route could not use it: unparseable JSON or more than 14 rows, so `readDayResult` returned null. It is not retried, and the coach has to press Resume.
   - A diagnostic rerun of B12 built all 4 days, so this is intermittent.
6. **B16, fat loss at home, 4 days: a whole day with no rest and no RPE, 8 exercises in 45 min.**
   - Out (day 4, "Lower Body - Fat Loss"): `Dumbbell Split Squat 3x10-12; Single Leg RDL 3x10-12; Dumbbell Reverse Lunge 3x10-12; Hip Thrust (Bodyweight) 3x12-15; ...` with rest null on every row and RPE null on every row.
   - The raw model answer confirms it: `"rest": null` on all 7 rows.
7. **B19 / B02 / B13 / B06, week 2 is a different program, not a progression.**
   - B19 week 1, day 1: `Box Jump; Barbell Back Squat 4x5 @7; DB Bench 4x6-8 @7; Chin-Up; Barbell RDL @7; Pallof; Farmers Carry`
   - B19 week 2, day 1: `Depth Jump; Barbell Box Squat 4x5; Standing DB Press; Chest Supported Row; Single Leg RDL; Banded Pallof; Sandbag Bear Hug Carry`
   - Every lift changed, with no load, rep or RPE progression. Week 2 also lost its RPE. B02 week 2 swapped all 8 lifts.
8. **B08, "bodyweight only, 3 days, 30 min", beginner: equipment and level.**
   - Out: `Dip 3x8-10; Chin-Up 3x6-8; Pull-Up 3x6-8; Deficit Push Ups`: a bar, a dip station and blocks, all too hard for a beginner. About 36 min against a 30-min cap.
9. **A03 / A04 / A13, messy shorthand: correct lifts, saved as new duplicates.**
   - In: `A) BB Bench 4x6 @RPE7 r:3m / D) DB Lat Raise 3x10-12 / Trap Bar DL / Bulgarian SS / Lat PD / Leg Ext / Hanging LR`
   - Out: BB Bench → Barbell Bench Press (right), but "DB Lat Raise", "Trap Bar DL", "Bulgarian SS", "Lat PD", "Leg Ext" and "Hanging LR" each became a new library exercise next to the real one. That's 70 entries across 4 files (A03, A04, A05, A13).
10. **B17 / B19, carries with no dose: "Suitcase Carry 3 x ?", "Farmers Carry 3 x ?".**
    - Reps and time are both empty, so the client sees a carry with nothing to do.

---

## Failure patterns, with the code at fault

| # | Pattern | Where | Seen in |
|---|---|---|---|
| P1 | "N day <goal> program" is not read as N days a week. The three day-count patterns need the number right before "program/split/week", a "per week", or a split's name. "4 day strength program" has "strength" in between, so it falls back to 3. | `lib/ai-day-request.ts` `parseBuildRequest` | B06 |
| P2 | The build prompt never asks for RPE or rest. Both are optional fields in the JSON shape and no rule requires them, so the model leaves RPE out 86% of the time and sometimes drops rest for a whole day. When the youth or injury blocks ask for effort control, RPE shows up (B07 14/24, B12 10/16). | `lib/ai-day-run.ts` `buildDaySystemPrompt` | 19 of 20 builds |
| P3 | Week 2 is told to vary, not to progress. The rule "Do not repeat a day that is already built; vary the focus or the exercises sensibly" is read across weeks, so week 2 changes the exercises. Nothing says "in a later week, keep the lifts and progress load, reps or effort". | `lib/ai-day-run.ts` `buildDaySystemPrompt` (and `buildDayUserText`, which lists the built days without saying which week a day repeats) | B02, B06, B13, B19 |
| P4 | A spreadsheet's combined prescription ("3x8", "4x6") is not read. The Prescription column only understands "Reps: N" / "Time (sec): N" (TrainHeroic style). A "W1 D1" session label is a day, never a week. Nothing warns about 9 or 24 days in one week. | `lib/workout-import-parser.ts` `parseImportRows` (the prescription branch), `detectColumns`, `importReadWarnings` | A07, A10 |
| P5 | A per-set "Set" column is taken as the set count. "set" is a Sets header alias, and `mergeIdenticalSetRows` only merges rows that each say 1 set. | `lib/workout-import-parser.ts` `HEADER_ALIASES.sets`, `isCounterHeader`, `mergeIdenticalSetRows` | A08, A11 |
| P6 | App exports have no day column the reader knows. "Workout Name" / "title" and "Date" / "start_time" are not mapped, so everything goes to Week 1, Day 1. | `lib/workout-import-parser.ts` `detectColumns` / `HEADER_ALIASES` | A14, A15 |
| P7 | Gym shorthand is not expanded before matching. DL, SS, Sq, PD, Ext, LR, Ham, Sup., Conv. and "Lat" (for lateral) reach `matchExercise` as written. The import prompt keeps names exactly as written, which is right, so the matcher has to know them. | `lib/exercise-matching.ts` `normalizeName` (it has kb/db; no table for the rest) | A03, A04, A05, A13 |
| P8 | Notes, supersets and a notes column are never imported. `ParsedImportRow` has no note or superset field; the AI import prompt does not ask for them; `detectColumns` has no Notes column. | `lib/workout-import-parser.ts` `ParsedImportRow`, `lib/program-import-request.ts` `PROGRAM_IMPORT_SYSTEM_PROMPT` | A02, A06, A07, A12 |
| P9 | An unusable day is not retried. When `readDayResult` returns null (bad JSON, 0 or more than 14 rows), the route answers 502 and the run pauses. Only a cut-off answer gets the retry. | `app/api/ai/build-day/route.ts` (`attempt` returns null → 502) | B12 |
| P10 | "Bodyweight only" has no meaning for the model. The prompt only says "where the coach has named equipment ... they are allowed", so a pull-up bar and a dip station slip in. The beginner level does not steer away from pull-ups and dips. | `lib/ai-day-run.ts` `buildDaySystemPrompt` | B08 |
| P11 | The session length is not tied to the number of exercises. "5 to 8 exercises" is the default whatever the cap, so 30- and 45-minute caps get 6-8 lifts. | `lib/ai-day-run.ts` `buildDaySystemPrompt` | B08 (and close on B10, B16) |
| P12 | A carry has no dose. Distance is not a field, and the timed-work rule names holds, planks and stretches but not carries, so the model leaves both reps and time empty. | `lib/ai-day-run.ts` `buildDaySystemPrompt` (timed rule) | B17, B19 |

What worked well (keep as is):

- **No wrong lift anywhere.** Zero swaps to a different exercise in 1,072 import entries, and zero hallucinated names in 572 built exercises.
- **The AI reader.** It was perfect on structure, sets, reps, rest and RPE for typed text, messy text and PDFs, including "Weeks 1-3" blocks, a deload week and A1/A2 order.
- **Hard constraints.** Every exclusion and injury was kept (no barbell squats, no overhead pressing, no jumping, no flexion or twisting). The under-18 RPE cap held. The mobility days went where asked.

---

## Ranked fix list

HIGH means wrong for the client or unsafe. MEDIUM means the coach has to fix it every time. LOW is polish.

| Rank | Fix | Pattern | Size |
|---|---|---|---|
| HIGH 1 | Read "N day <anything> program/plan/block" (and "N-day") as N days a week in `parseBuildRequest`. Test with "4 day strength program", "3 day beginner plan" and "5-day hypertrophy block". | P1 | quick |
| HIGH 2 | Per-set sheets: a Set / Set # column whose values count up within an exercise is a set number, not the set count. Count the rows instead, and merge them even when the reps differ by set (keep the first set's reps, as the AI prompt does). | P5 | quick |
| HIGH 3 | Combined prescriptions: read "4x6", "3 x 8-10" and "3x30s" in a Prescription/Scheme column (and an RPE written in a notes cell). Read "W1 D1" / "Wk2 Day3" labels into week and day. Warn when a week ends up with more than 7 days. | P4 | quick to medium |
| HIGH 4 | "Bodyweight only" and "home": say in the build prompt what that leaves out (bars, dip stations, machines, cables unless named). For a beginner, choose regressions (incline push-up, inverted row from a table, chair dips only if allowed). | P10 | quick (prompt) |
| MEDIUM 5 | Ask for RPE and rest on every lifting row, in the prompt and the JSON shape (effort RPE 6-9, 8 max under 18; rest that fits the lift). The youth and injury blocks already show the model does it when asked. | P2 | quick |
| MEDIUM 6 | Week 2+ progresses week 1: in a later week, keep the same lifts in the same day and progress load, reps, sets or RPE, unless the coach asks for variety. Send the same day from the week before as "progress this". | P3 | quick (prompt + user text) to medium |
| MEDIUM 7 | A shorthand table before matching: DL, SS, Sq, PD, Ext, LR, Ham, Sup, Conv, Lat (in a raise), RDL, OHP, BB, DB, KB, 1-Arm. Then "Trap Bar DL", "Lat PD" and "Leg Ext" find their library twins instead of making duplicates. | P7 | quick |
| MEDIUM 8 | Retry a day once when the answer is unusable (as the cut-off retry does), with a note: "valid JSON, 5-8 exercises". | P9 | quick |
| MEDIUM 9 | Strong / Hevy exports: map "Workout Name" / "title" to the day and "Date" / "start_time" to the week (Monday-based), so each logged workout is its own day. | P6 | medium |
| MEDIUM 10 | Keep notes and superset labels on import: add a note (and superset group) to `ParsedImportRow`, a Notes column alias, and ask the AI reader for both. The exercise already has a notes field when written. | P8 | bigger (import and write path) |
| LOW 11 | Fit the exercise count to the session cap: 30 min is about 4-5 lifts, 45 min about 5-6. | P11 | quick |
| LOW 12 | Carries: a time or distance (put the time in timeSeconds), added to the timed-work rule. | P12 | quick |
| LOW 13 | A "strength" goal: heavier rep ranges (3-6 on the main lifts) and 2-3 min rest, rather than 8-12 for everything. | (B01) | quick |
| LOW 14 | The 20 common names that stop for a coach's confirmation on a first import (Bench Press → Barbell Bench Press, Face Pulls → Cable Face Pull ...) could be preselected when the only difference is an implement word. Each is asked once, then remembered. | (Part A) | quick |

Quick fixes 1, 2, 4, 5, 6, 7, 8 and 11 are prompt or parser changes of a few lines each, and would lift most of the scores above.

---

## Notes on the run

- **One run per case.** Model output varies (B12 failed once, then passed on a rerun). Treat single-build scores as samples, not rates.
- **B12's first run is the scored one.** The diagnostic reruns (B12, B01, B16, with the raw answers kept to see what the model wrote) are in `runs/dry/` and are not in the scores. They are in the cost.
- **Scorer fix.** The first automatic equipment check counted "Dumbbell Bench Press" as a barbell and "Banded Face Pull" as a cable. It was replaced, and the saved builds were rescored with no model calls. The equipment numbers above are the corrected ones.
- **Rubric grader limit.** Its answer limit was raised twice (1,500 → 4,000 → 8,000 tokens) after it was cut off. B02, B07, B09 and B14 were re-graded from their saved builds.
- **Mirrored code.** The import wizard's matching step (`prepareImport`) lives inside a component, so it is mirrored in the harness behind a guard that checks the wizard's source.
- **What isn't tested.** Photo imports, the "fix this day" flow and corrections mid-run were not tested.
