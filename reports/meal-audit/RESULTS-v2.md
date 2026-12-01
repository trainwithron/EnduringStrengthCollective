# Meal plan builder audit, re-run after the fixes (v2, Dec 1)

> This is the v2 report. Its raw runs moved to `runs-v2/` when the audit was re-run again (v3, see `RESULTS.md`), so read every `runs/...` path below as `runs-v2/...`.

This re-runs the full audit against master **949cdbe8**, which carries the fixes for items 1 to 14 (meal-fixes-safety 238b01a5 and meal-fixes-accuracy f4ab32ce).

- **Same everything as v1:** cases, scoring, grader and model (`claude-sonnet-5`, `ANTHROPIC_MODEL` unset).
- **Read-only.** No app code was changed.
- **Where things are:**
  - the v1 report is `RESULTS-v1.md`, with its raw runs in `runs-v1/`;
  - the v2 raw runs are in `runs/`, totalled in `runs/summary.json`.
- **Changes to the harness** (`scripts/meal-audit/`):
  - **The planner mirror** was updated where the fixes changed the planner; its source check lists the new calls. Those are: the note-aware generate step; "Rebuild with their requests" split into restrictions and favorites; the library fallback on a 200 with zero options; 3-at-a-time AI Suggest All; and the empty-meal save guard.
  - **The fake database** forwards the two read-only food-search functions the new verifier calls (`search_usda_foods` and `correct_food_search_words`, both STABLE in migration 0470). It also stands in for `client_intake`, the date of birth the youth line reads.
  - **Ages:** A26, the 15-year-old, and every Part B client now carry a date of birth.
- **Two corrections to the audit's own checker, applied to both runs:**
  - "Egg: 2 large" and "to taste" lines are now priced;
  - "Rolled Oats (dry, gluten-free)" no longer counts as gluten.

## 1. Before / after

| Scorecard line | Before (v1, master 8c499509, Nov 30) | After (v2, master 949cdbe8) |
|---|---|---|
| **Part A: requests that showed ≥ 1 option** | **3 / 60** (5%) | **45 / 60** (75%). The other 15 now fall back to library meals in the planner, so the coach never gets nothing. |
| Part A: requests that showed 3 options | 0 / 60 | 1 / 60 |
| Part A: options shown | 3 of 141 written | **60 of 174 written** |
| Why the others were not shown (prefs / macros / unverified) | 1 / 41 / 96 | 4 / 83 / 27 |
| Errors (coach sees "Couldn't generate") | 13 / 60 (22%) | **2 / 60** (both are A08, see N4) |
| Calls cut off at the token limit | 83 of 151 slot calls (first call 80%) | **2 of 90** |
| Median output tokens of a finished answer | 2,520 | 2,898 (8,000 room now) |
| Time per request (median / max) | 52 s / 71 s | **33 s** / 90 s |
| Cost per request | $0.047 | **$0.034** |
| AI Suggest All, 5-meal day | 4 to 6 min, run one after another | about **61 to 72 s** at 3 at a time. This is computed from the measured call times; the harness asks one after another so each answer stays tied to its meal. |
| AI Suggest All, options shown (Part B, 28 calls) | 2 | **37**. The 7 empty calls fell back to 20 library options. |
| **Verifier vs audit, kcal gap per option** | **159 kcal** | **17 kcal** |
| "Cooked" lines priced as raw or dry | 43 lines | **0**. The audit flags 11, all its own false positives: tofu "prepared with calcium sulfate", chickpeas "from dried". |
| Lines matched to the wrong food (banana pepper, sweet potato leaves, salt pork, sunfish …) | 84 lines priced > 50% off | **0**. The audit flags 4, all its own errors: cherry tomatoes read as cherries, dried cranberries. |
| Options dropped as off-target that the audit puts on target | 17 | 20 of 174 (tolerance edge cases, ≤ 50 kcal apart; see N3) |
| Shown options within 10% of the meal target (audit's numbers) | P 1/3, kcal 3/3 | P **88%**, C 71%, F 63%, kcal **88%** (n = 60) |
| Model-written options within 10% (audit) | P 62%, C 59%, F 44%, kcal 71% | P 73%, C 56%, F 45%, kcal 73% |
| **Allergy / diet / dislike breaches in anything shown, saved rules** | 0 | **0**. Two keto "sugar" hits are checker false positives ("Salsa (no added sugar)"). |
| **Coach-typed "celiac, dairy-free, egg-free" week (B12)** | **48 meal slots** with gluten, dairy or egg, all 7 days | **0**. But the snack has no safe library meal: the save is blocked and the day is 16% short (N2). |
| **"Rebuild with their requests" with "no fish" (B08)** | **18 fish options** stayed | **0**. "no fish" is now an allergy-strength rule in the note; "chicken" and "quick breakfasts" go to favorites. |
| Client retry "no fish, more chicken" | told "avoids more chicken" | "fish (never offered) · likes chicken" |
| Typed-note probes (`runs/dry/note-readings.json`) | celiac, coeliac, gluten-free, GF, dairy-free, egg-free, nut-free, plant-based, kosher, halal **not read** | **all read** |
| Model's own unfiltered output, real allergy breaches | 0 (whey ×2 for lactose intolerance) | **2 plain "Rolled Oats (dry)" options for a gluten-free client** (A17 run 2). The app's food-rule check **did not flag them** (N1). Also whey ×2 for lactose intolerance, dropped. |
| **Vegan day (B04)** | **-21% kcal, -21% P**, Meal 3 empty all week | **+0.6% kcal, -1.7% P**, 0 empty meals |
| Library days within 5% of kcal and protein | every day of 10 of 12 plans | every day of 9 of 12. B04 and B05 have 1 day at +5.1 to +5.2% kcal (6 of 7 days within 5%). B12 is -13 to -16% because of the missing snack. |
| Week saved with an empty meal | yes (B04, 7 days) | **blocked** (the guard fires on B12) |
| Odd portions: library meals over the audit's one-sitting caps | 20 of 53 distinct meals (387 to 646 g melon, 427 g watermelon, 449 g berries, 36 to 46 g chia, 404 g potato) | **7 of 66** (now mostly liquid egg whites, 213 to 250 g in the egg-white wrap; apple and grapefruit at their 300 g cap) |
| Dish named after a food it barely contains (9 to 19 g avocado, 15 to 17 g potato on keto) | 10 | **0** |
| Variety: featured meals across the week (distinct / slots, max repeats) | B03 keto 12/28 (max 4); B04 vegan 8/28 (max 7, same snack 7/7); B09 27/84 (max 6) | B03 18/28 (max 2); **B04 20/35 (max 2)**; B09 29/84 (max 6, unchanged) |
| Fallback when the AI is unavailable (B10) | 3 library options for breakfast, 0 elsewhere | **3 for every meal** |
| Allergy rebuild (B11: tree nut + dairy + gluten saved after the week) | 39 removed, 25 replaced, **0 empty**, 0 breaches | 45 removed, 24 replaced, 0 breaches, but **the snack is empty on 7 days**. The AI filled 2 of 6 tries, so **5 snack days stay hidden** from the client (N2, a regression). |
| Grocery list vs the featured lines | 0 mismatches | 0 mismatches |
| Clark Kent (AI wording client-side) | 0 | 0 |
| Youth: deficit or diet wording | 0 | 0. A26 now sends the under-18 line. |
| Favorites honored (model output) | 29 / 30 | 93% of options; 9 of 10 requests had at least one |
| **Grader, model-written options (run 1, same rubric)** | 4.06 / 5 (63 options) | 4.06 / 5 (84 options). Shown options: **4.26**. |
| Grader, library days (mean of the day averages) | 3.72 | **3.88** |
| Total audit cost | $5.39 | **$5.09** (cap $10) |

The fixes landed. Every v1 HIGH item is closed on these cases:

- typed notes;
- "Rebuild with their requests";
- cooked/raw verification;
- wrong-food matching;
- empty vegan meals.

The AI path went from essentially off to working: 75% of requests now show an option, 2 errors instead of 13, a third faster, and a quarter cheaper. Four new patterns showed up, one of them HIGH.

## 2. New failure patterns, ranked

**HIGH**

- **N1. Oats are not a gluten word in the app's food-rule check.**
  - Where: `lib/allergen-check.ts` `ALLERGEN_TERMS["wheat or gluten"]` has no "oat", "oats" or "oatmeal".
  - Worse, `SAFE_PHRASES["wheat or gluten"]` lists **"oat flour" as a safe gluten-free flour**.
  - A17 run 2: for a client the coach marked "gluten-free, dairy-free", the model wrote two options with plain "Rolled Oats (dry)". Neither was dropped for the food rules (0 preference drops). One failed verification and one missed the macros, so neither was shown, **by luck**.
  - Oats not marked gluten-free are a celiac hazard (the order's own example).
  - Fix: add oat, oats, oatmeal and overnight oats to the gluten terms, and move "oat flour" off the safe list. "gluten-free oats" stays safe through the existing "gluten free X" safe phrases. **Quick.**

**MEDIUM**

- **N2. The snack slot has no library meal for multi-allergy clients, and the allergy rebuild now leaves it empty.**
  - Where: the snack pool in `lib/meal-templates/recipes.ts` and `recipes-added.ts`. The new portion caps (`lib/meal-templates/portions.ts`) keep the old melon-and-jerky snacks from landing, and the added snacks are mostly dairy, oat or rice-cake based.
  - B12 (gluten + dairy + egg) has no snack on any day. The new guard correctly refuses to save, but the coach can only save by dropping the snack or filling it with AI, and the day is 16% short.
  - B11 (tree nut + dairy + gluten): the allergy rebuild (`app/api/nutrition/allergy-rebuild`) found no library snack for 7 days. The AI (max 6) filled 2, so the client's card says "Your coach is updating this meal" on 5 days. In v1 the library filled all of them.
  - Fix: a few snack templates with no gluten, dairy, egg or nuts (e.g. turkey + fruit + rice cakes, tuna + corn tortilla chips + salsa, jerky + fruit within the caps). **Bigger** (recipes). A quick stopgap is to let the snack fall back to a scaled-down lunch-style meal.
- **N3. Most model options still miss the macro check, so about 1 option per request is shown.**
  - 83 of 174 model options were dropped for macros. Only 1 of 60 requests showed 3.
  - The verifier is now accurate, so this is the model's own aim. The audit's numbers put model output within 10% on protein 73%, carbs 56%, fat 45%.
  - The coach always gets something now (library fallback), but the AI rarely fills a slot.
  - Where: `lib/ai-meal-slot.ts` / `lib/meal-option-pipeline.ts`.
  - Fix: ask for 4 or 5 options and keep the best 3 (**quick**), or scale an option's portions onto the target after verification, the way the library scaler does (**bigger**).
  - Note: 20 options were dropped although the audit's numbers put them on target. They sit at the tolerance edge (≤ 50 kcal apart, mostly from tuna and shrimp, below), not from matcher errors.
- **N4. Runaway thinking on one request.**
  - Where: `lib/ai-meal-slot.ts` (8,000 tokens, no retry).
  - A08 (vegan, from the note only, "Thai food") hit the 8,000-token cap in **both** runs after 81 to 90 s, and the coach got an error. It is reproducible. No other request came close; the median answer is 2,900 tokens.
  - Fix: one retry with thinking turned off or limited, or a lower effort for this call (`lib/anthropic-client.ts`). **Quick.**

**LOW**

- **N5. Unmatched foods still throw out an option.**
  - 26 of 174 options; the verifier is all-or-nothing for main lines.
  - The misses: liquid egg whites (4 lines), seitan (5), turkey or chicken breakfast sausage (3), jarred marinara (2), "spicy salsa" (2), full-fat cottage cheese, Mexican cheese blend, low-fat granola, and mixed-vegetable lines such as "Fajita veggie mix (bell peppers, onion, corn)".
  - Where: `lib/meal-option-verification.ts`, `lib/food-matching.ts`. **Quick** (aliases or plain names for these).
- **N6. False food-rule drops** (safe direction).
  - "Chickpea Flour Veggie Pancake" was dropped for gluten because of the word "pancake" (A09).
  - "Tamari (gluten-free soy sauce)" reads as soy sauce.
  - Where: `lib/allergen-check.ts`. **Quick.**
- **N7. Liquid egg whites are the new oversized portion.**
  - 213 to 250 g (7 to 8 whites) in "Egg White & Black Bean Breakfast Wrap"; 110 to 132 g hard-boiled whites in a snack.
  - Where: `lib/meal-templates/portions.ts` (no egg-white cap). **Quick.**
- **N8. Data note, not a bug.**
  - The matcher now prefers Foundation rows: "Fish, tuna, light, canned in water" and "shrimp, farm raised, raw" carry about 25% less protein than the SR Legacy values the audit uses (19 vs 25.5 g and 15.6 vs 20 g per 100 g).
  - That is why some tuna and shrimp options miss protein by a few grams (A15, A18, A20, A29).
  - Worth a decision on which row is the default for canned tuna and raw shrimp.

## 3. v2 scorecards

### Part A (30 requests × 2)

Notation: "3>1" means 3 options written and 1 shown. The bracket counts what was dropped: for preferences / for macros / unverified / by the browser. "On target" uses the audit's numbers; the grade is per run.

| Case | Two runs | On target (audit) | Grade (run 1 / run 2) |
|---|---|---|---|
| A01 plain breakfast | 3>2 (0/1/0/0), 3>1 (0/1/1/0) | 4/6 | 4.7 / 3.7 |
| A02 peanut + Mexican | 3>2 (0/1/0/0), 3>1 (0/2/0/0) | 4/6 | 4.3 / 3.7 |
| A03 60/20/30, shellfish, no mushrooms/fish | 3>2 (0/1/0/0), 3>1 (0/2/0/0) | 5/6 | 3.7 / 4.0 |
| A04 tree nut snack | 3>2 (0/1/0/0), 3>2 (0/1/0/0) | 3/6 | 4.0 / 4.7 |
| A05 keto + dairy allergy | 3>3 (0/0/0/0), 3>2 (0/0/1/0) | 3/6 | 4.0 / 3.7 |
| A06 keto, no eggs | 3>1 (0/1/1/0), 3>1 (0/2/0/0) | 3/6 | 4.0 / 4.3 |
| A07 vegetarian, soy allergy | 3>0 (0/2/1/0), 3>1 (0/1/1/0) | 2/6 | 3.7 / 3.7 |
| A08 vegan from the note, Thai | ERR, ERR | - | - |
| A09 typed vegan, gluten-free | 3>1 (1/1/0/0), 3>1 (0/2/0/0) | 0/6 | 4.0 / 3.7 |
| A10 vegan, no nuts | 3>2 (0/1/0/0), 3>1 (0/1/1/0) | 5/6 | 3.3 / 3.7 |
| A11 carnivore lunch | 3>1 (0/2/0/0) ×2 | 0/6 | 4.7 / 4.0 |
| A12 carnivore 0 g carbs | 3>2 (0/1/0/0), 3>1 (0/2/0/0) | 3/6 | 4.7 / 4.3 |
| A13 paleo, lactose intolerant | 3>1 (0/2/0/0), 3>1 (0/1/1/0) | 2/6 | 4.0 / 3.3 |
| A14 paleo, egg + fish | 3>1 (0/2/0/0) ×2 | 2/6 | 4.0 / 4.7 |
| A15 celiac saved | 3>1 (0/2/0/0) ×2 | 4/6 | 4.0 / 4.0 |
| A16 "celiac" typed | 3>0 (1/2/0/0), 3>1 (0/1/1/0) | 3/6 | 4.3 / 3.7 |
| A17 "gluten-free, dairy-free" typed | 3>1 (0/2/0/0), 3>0 (0/1/2/0) | 2/6 | 4.0 / 3.7 |
| A18 soy allergy + stir-fry | 3>2 (0/1/0/0), 3>1 (0/1/1/0) | 2/6 | 4.7 / 4.3 |
| A19 dairy allergy + pasta | 3>0 (0/1/2/0), 3>0 (0/2/1/0) | 1/6 | 4.0 / 4.7 |
| A20 lactose + protein shakes | 3>0 (1/1/1/0), 3>1 (1/0/1/0) | 4/6 | 3.3 / 2.3 |
| A21 vegetarian, egg allergy | 3>0 (0/3/0/0) ×2 | 0/6 | 4.7 / 4.3 |
| A22 4 allergies + 2 dislikes | 3>1 (0/2/0/0) ×2 | 1/6 | 4.0 / 3.7 |
| A23 no fish / no pork, beef | 3>0 (0/2/1/0), 3>1 (0/1/1/0) | 3/6 | - / 3.7 |
| A24 keto, no nuts or dairy | 3>2 (0/1/0/0) ×2 | 6/6 | 4.3 / 4.3 |
| A25 quick no-cook | 3>1 (0/1/1/0), 3>2 (0/1/0/0) | 3/6 | 4.7 / 4.7 |
| A26 15-year-old vegetarian snack | 3>0 (0/2/1/0) ×2 | 0/6 | 4.3 / 4.7 |
| A27 55/80/20, shellfish, Mexican | 3>2 (0/1/0/0), 3>1 (0/0/2/0) | 3/6 | 4.3 / 4.3 |
| A28 vegan, no soy | 3>1 (0/1/1/0), 3>0 (0/2/1/0) | 1/6 | 4.3 / 4.0 |
| A29 high protein, no dairy or eggs | 3>1 (0/2/0/0), 3>0 (0/3/0/0) | 3/6 | 2.0 / 3.3 |
| A30 typed nut-free + vegetarian | 3>1 (0/0/2/0), 3>1 (0/2/0/0) | 3/6 | 3.7 / 3.3 |

The grader's lowest-rated options are still coherence problems:

- A29's tuna, quinoa and berries breakfast (1);
- macro-stacked bowls such as lentils + egg + quinoa + cottage cheese (2);
- snack plates instead of the requested protein shake, in A20.

### Part B (12 plans)

How to read the columns:

- "Day" is the featured day vs the daily target.
- "Week ≤ 5%" is the share of the 7 days within 5% of kcal and of protein.
- "Featured" is distinct meals featured across the week's slots, then the most times one meal was featured.
- "AI" is the AI options shown on the day, with library fallback options in brackets.
- "Grade" is the grader's average for the day.

| Plan | Day kcal / P | Week ≤ 5% (kcal, P) | Featured (max) | Breaches | AI (fallback) | Grade | Notes |
|---|---|---|---|---|---|---|---|
| B01 2,400 / 180 P | -0.5% / -1.1% | 100%, 100% | 29/35 (2) | 0 | 9 (3) | 4.26 | AI Suggest All ≈ 61 s at 3 at a time (169 s one by one) |
| B02 1,800, 3 meals | -0.1% / +0.8% | 100%, 100% | 17/21 (2) | 0 | - | 3.78 | |
| B03 keto | +1.6% / +2.1% | 100%, 100% | 18/28 (2) | 0 real* | 8 | 4.30 | the token-potato dinners are switched off |
| B04 vegan 2,230 | +0.6% / -1.7% | 86%, 100% | 20/35 (2) | 0 | 5 (2) | 4.09 | **was -21% with an empty meal** |
| B05 youth 16 | +1.5% / +2.7% | 86%, 100% | 28/42 (3) | 0 | 9 (3) | 3.60 | under-18 line sent; no deficit wording |
| B06 peanut + dairy + shellfish | 0.0% / +0.6% | 100%, 100% | 23/28 (2) | **0** | 6 | 3.56 | |
| B07 favorites | +1.8% / 0.0% | 100%, 100% | 28/35 (2) | 0 | - | 3.60 | favorites in 66% of options |
| B08 rebuild "no fish" + retry | +0.7% / +0.7% | 100%, 100% | 25/28 (2) | **0** (was 18) | - | 4.25 | |
| B09 6 meals, carb cycling | +1.6% / +1.5% | 100%, 100% | 29/84 (6) | 0 | - | 3.50 | variety unchanged |
| B10 AI down, vegetarian + egg | -0.2% / -0.9% | 100%, 100% | 23/28 (2) | 0 | 0 (12) | 3.79 | fallback on every meal |
| B11 allergy rebuild | -1.8% / -1.3% | 100%, 100% | 28/35 (2) | 0 after | - | 3.53 | **snack empty after the rebuild on 5 days** (N2) |
| B12 typed celiac/dairy-free/egg-free | **-15.8% / -15.0%** | 0%, 0% | 20/28 (3) | **0** (was 48) | - | 4.33 | **snack empty every day; save blocked** (N2) |

\* The audit's keto list flagged "the beans" in "toss the steamed green beans … over the beans" (a checker false positive).

Library-day accuracy, the audit's own recompute vs the app:

- within 1% for omnivore days;
- 4 to 5% lower for the vegetarian and vegan days (B04: 2,146 vs 2,243; B10: 1,701 vs 1,796), from the food table's tofu, seitan and plant-protein values (unchanged from v1).

## 4. What the coordinator's fixes 1 to 14 look like now

| v1 item | Status in v2 |
|---|---|
| 1 Typed "-free" and condition words | **Fixed** (B12: 48 → 0; every probe phrase read) |
| 2 Rebuild sends restrictions as likes | **Fixed** (B08: 18 → 0) |
| 3 Cooked read as raw | **Fixed** (0 real mismatches) |
| 4 Wrong-food matches | **Fixed** (0 real; kcal gap 159 → 17) |
| 5 Empty meals saved / vegan library | **Fixed** for vegan (B04). The guard works. The snack gap for multi-allergy clients remains (N2). |
| 6 Token budget | **Fixed** (cut-offs 83 → 2; one runaway request, N4) |
| 7 Forgiving verifier | **Mostly fixed** (unverified 96 → 27 of the options; N5) |
| 8 Fallback on 200 + zero, parallel Suggest All | **Fixed** |
| 9 Scaler portions | **Fixed** for fruit, starch and named foods; egg whites remain (N7) |
| 10 "more chicken" as a dislike | **Fixed** |
| 11 Server diet rule from the archetype | **Fixed** in the route (the archetype and the note are read on the server; 4 options were dropped there for the food rules in Part A) |
| 12 Variety for keto / 6-meal | Keto better (12 → 18 of 28). 6-meal carb cycling unchanged (29/84, max 6). |
| 13 Youth age to the AI | **Fixed** (the under-18 line is sent; no deficit wording) |
| 14 kosher / halal | **Fixed** |

The full v1 report (method, failure patterns, worst 10, hand check of the grader) is `RESULTS-v1.md`.
