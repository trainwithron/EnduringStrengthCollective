# Meal plan builder audit, third run (v3, Dec 1)

This is the full audit run again against the live master **c9862dbd**. That master adds six commits since v2:

- **e2f22b74** verifier polish;
- **90e2875d** oats count as gluten, canned tuna counts as soy, allergy-free snacks, celiac breakfasts;
- **569e8386** the model writes 5 options and the best 3 are shown, with one shorter retry;
- **61b52f2d** the gluten-free prompt rule;
- **4d876936** strict gluten labels;
- **c9862dbd** more foods and library polish.

**Same everything:** the cases (Part A 30 × 2, Part B 12 plans), the scoring, the grader and the default model (`claude-sonnet-5`, `ANTHROPIC_MODEL` unset). Read-only: no app code was changed.

**Where things are:**

- the earlier reports are `RESULTS-v1.md` (master 8c499509) and `RESULTS-v2.md` (master 949cdbe8);
- their raw runs are `runs-v1/` and `runs-v2/`;
- v3's raw runs are in `runs/`, totalled in `runs/summary.json`.

**Harness changes for v3:**

- **The planner mirror guard:** the planner itself did not change since v2, and the guard passed unchanged.
- **The allergy rebuild** is mirrored with the route's new limits: no shorter retry, no AI meal started after 75 s, each one finished by 100 s.
- **Counting the options not shown:** "unverified" is now counted from the re-verification, because the model writes 5. A new "passed but not shown" count covers good options beyond the best 3.
- **Probes:** `--part=glutenprobe` (free) prints how the app's own rule check reads 21 gluten and soy risk lines (`runs/gluten-probe.json`).
- **The model grader** grades all 5 written options of run 1. In v2 it graded run 1 and run 2.
- **Checker fixes** (re-scored, no model cost): the keto list no longer flags "no added sugar" or "the beans" after "green beans".

## 1. v1 | v2 | v3

| Scorecard line | v1 (8c499509) | v2 (949cdbe8) | v3 (c9862dbd) |
|---|---|---|---|
| **Part A: requests showing ≥ 1 AI option** | 3 / 60 | 45 / 60 | **47 / 60**. The other 13 fall back to library meals. |
| Part A: requests showing 3 options | 0 / 60 | 1 / 60 | **14 / 60** (32 / 60 showed 2 or more) |
| Options shown (per request) | 3 (0.05) | 60 (1.0) | **93 (1.55)** |
| Options the model wrote | 141 (3 per request) | 174 (3) | 298 (5) |
| Why the rest were not shown: rules / macros / unverified / passed but not in the best 3 | 1 / 41 / 96 / - | 4 / 83 / 27 / - | 13 / 129 / 57 / 6 |
| **Errors** ("Couldn't generate") | 13 / 60 | 2 / 60 | **0 / 60** |
| Slot calls cut off at the token limit | 83 of 151 | 2 of 90 | 2 of 86. Both recovered: the shorter retry answered. |
| **Time per request**: median / 90th percentile / max | 52 s / - / 71 s | 33 s / - / 90 s | **46 s / 75 s / 141 s** (slower: 5 options) |
| **Cost per request** | $0.047 | $0.034 | **$0.047** (5 options) |
| AI Suggest All, one 5-meal day, 3 at a time | 4 to 6 min (one by one) | 61 to 72 s | **88 to 150 s** |
| AI options shown across Part B's AI Suggest All (28 calls) | 2 | 37 (7 empty calls → 20 library) | **48** (8 empty → 22 library) |
| **Verifier vs the audit's own recompute, kcal gap per option** (shown / all written) | - / 159 | 12 / 17 | **18 / 24** |
| "Cooked" lines priced as raw or dry | 43 | 0 | **0**. The audit flags 20: all its own false positives (tofu "prepared with …", chickpeas "from dried"). |
| Lines matched to the wrong food | 84 | 0 | about 0. The audit flags 17; the only real ones are canned diced tomatoes and tomato sauce priced 2–3× (≤ 90 kcal). |
| Options dropped as off-target that the audit puts on target | 17 | 20 | 27 (tolerance-edge cases, mostly tuna and shrimp; see v2 N8) |
| Shown options within 10% of target (audit's numbers): P / C / F / kcal | 1 of 3 / - / - / 3 of 3 | 88% / 71% / 63% / 88% | **84% / 75% / 54% / 86%** (n = 93) |
| Model-written options within 10% (audit): P / C / F / kcal | 62 / 59 / 44 / 71% | 73 / 56 / 45 / 73% | 73 / 61 / 46 / 71% |
| **Allergy / diet / dislike breaches in anything shown** | 0 | 0 | **0**. Two checker false positives: "Chickpea Flour Socca Pancakes" read as gluten. |
| Real breaches in the model's own output | 0 | 2 plain oats for a gluten-free client, **not caught** by the app | **0 that got through.** Whey ×4 for the lactose-intolerant client was **caught** (A20: 3 + 3 food-rule drops). The oats gap is closed: `gluten-probe.json` flags "Rolled Oats", "Oatmeal", "Oat flour" and "Overnight oats". |
| **Typed "celiac, dairy-free, egg-free" week (B12)** | **48** breaches | 0 breaches; snack empty, save blocked, -16% | **0 breaches, snack filled, save OK, -0.5% kcal / 0.0% P** |
| **"No fish" via Rebuild with their requests (B08)** | 18 fish options | 0 | **0** |
| Client retry "no fish, more chicken" | "avoids more chicken" | "likes chicken" | "likes chicken" |
| **Celiac AI requests** (A15 saved, A16 typed "celiac", A17 typed "gluten-free, dairy-free"): requests with ≥ 1 option shown | 0 / 6 | 4 / 6 | **2 / 6**. A16 and A17 showed **nothing** in 4 requests (N1). |
| **Vegan day (B04)**: kcal / P / empty meals / featured variety | -21% / -21% / 7 / 8 of 28 (max 7) | +0.6% / -1.7% / 0 / 20 of 35 (max 2) | **+0.8% / +0.8% / 0 / 29 of 35 (max 2)** |
| **Celiac + dairy-free + egg-free day (B12)** | -1.7% (with 48 breaches) | -15.8% (snack empty) | **-0.5% / 0.0%** |
| Library days within 5% of kcal and protein, every day | 10 of 12 plans | 9 of 12 | **12 of 12** |
| Week saved with an empty meal | yes (B04) | blocked (B12) | none needed blocking |
| Allergy rebuild (B11: tree nut + dairy + gluten after the week) | 39 removed, 25 replaced, 0 empty | 45 removed, 24 replaced, **snack empty 7 days, 5 left hidden** | **33 removed, 33 replaced, 0 empty, 0 breaches** |
| **Odd portions**: library meals over one-sitting caps | 20 of 53 distinct | 7 of 66 | 8 of 73. Liquid egg whites are still 213–250 g in one wrap; the AI path has its own portion issues (N5). |
| Dish named after a food it barely contains | 10 | 0 | 0 |
| Variety: keto (B03) / 6-meal carb cycling (B09), featured distinct (max repeats) | 12/28 (4) / 27/84 (6) | 18/28 (2) / 29/84 (6) | 18/28 (2) / 28/84 (6) |
| Fallback when the AI is unavailable (B10) | breakfast only | every meal | every meal |
| Grocery list vs featured lines | 0 mismatches | 0 | 0 |
| Clark Kent / youth deficit wording | 0 / 0 | 0 / 0 | 0 / 0 |
| Favorites honored (model output) | 29 / 30 options | 93% | 86% (9 of 10 requests) |
| **Grader, model-written options** (run 1) | 4.06 (63) | 4.06 (84) | **3.84** (150; the 4th and 5th options are weaker) |
| **Grader, options shown** (run 1, same pass) | 4.0 (2) | 4.21 (33) | **4.00** (52) |
| Grader, library days | 3.72 | 3.88 | 3.85 |
| Total audit cost (cap) | $5.39 ($10) | $5.09 ($10) | **$6.17** ($8) |

**The safety picture is clean.**

- The oats gap from v2 is closed.
- B12 (celiac + dairy-free + egg-free) is now whole and on target.
- The allergy rebuild fills every meal again.
- Nothing shown in either run broke a rule.

**More AI options reach the coach:** 3 options in 14 requests instead of 1, and 0 errors instead of 2. That costs about **40% more per request and 40% more time**.

**Two regressions stand out:**

- celiac requests now rarely get an AI option (N1);
- the options shown rate a little lower.

## 2. New failure patterns, ranked

**HIGH: none.** Nothing unsafe reached a client in Part A or Part B.

**MEDIUM**

- **N1. "Gluten-free <food>" labels no longer match food data, so celiac requests get almost no AI options.**
  - The strict-label rule (4d876936, 61b52f2d) makes the model write every grain line as "Gluten-free rice (cooked)", "Gluten-free rice noodles (cooked)", "Gluten-free Jasmine Rice", "Gluten-free corn tortilla" or "Gluten-free bagel". The verifier then cannot match them: 11 such lines were unmatched, and an unmatched main line throws the whole option out.
  - Result: A16 ("celiac") and A17 ("gluten-free, dairy-free") showed **0 options in all 4 requests**; across all three celiac cases (A15–A17), only 2 of 6 requests showed an option (v2: 4 of 6). The coach gets library meals instead, which are safe.
  - Where: `lib/meal-option-verification.ts` and `lib/food-matching.ts`.
  - Fix: strip a leading "gluten-free" (and "certified gluten-free") from the food words before the USDA search, and keep the full line for the gluten check. Rice, corn and potato have no gluten anyway. Breads, bagels and pasta need a gluten-free product row or an alias. **Quick** for rice, noodles and corn; **bigger** for GF bread and pasta.
- **N2. Five options cost more and take longer.**
  - Median 46 s (v2: 33 s), 90th percentile 75 s, worst 141 s: A08 ran away, and the shorter retry answered but showed nothing.
  - $0.047 a request (v2: $0.034).
  - AI Suggest All takes 88 to 150 s for a 5-meal day (v2: 61 to 72 s).
  - The gain: 93 options shown instead of 60, and 14 requests with three instead of 1.
  - A decision for Ron: keep 5, or ask for 4 (a likely middle ground). Where: `lib/ai-meal-slot.ts` `MEAL_SLOT_ASK`. **Quick.**
- **N3. The best 3 are chosen by macro distance only, and the shown options rate a little lower.**
  - The grader's score for the shown options fell from 4.21 (v2) to 4.00.
  - The grader's HIGH notes on shown and written options are mostly coherence and request misses: shrimp or steak when the coach asked for chicken (A02), a 250 g cottage-cheese bowl, Thai requests answered with black-bean bowls (A08).
  - Where: `lib/ai-meal-slot.ts` `bestOptions`.
  - Fix: among options that all pass the macro check, prefer ones that honor the stated favorite and keep the model's own order as the tie-breaker; or ask the model to put its best options first. **Quick.**
- **N4. Some cases still rarely land.**
  - Carnivore A11 showed 1 option in 10, and the audit puts 0 of 10 on target.
  - Vegan-Thai A08 showed 0 in both runs: curry paste, light coconut milk and crushed peanuts are unmatched (A08 run 1 had 5 of 5 unverified).
  - High-protein breakfast without dairy or eggs (A29) and the paleo cases show about 1.
  - These are macro misses and missing foods (N6), not safety. **Mixed:** quick aliases plus the model's own aim.

**LOW**

- **N5. The AI path has no portion caps.** The library has them.
  - Model options with 300–320 g raw tofu (A24, A30), a 270 g egg-white "snack cup" (A20) and 250 g cottage cheese (A07) pass the macro check.
  - Fix: apply the library's `lib/meal-templates/portions.ts` caps to verified AI lines, and drop or flag an option over them. **Quick.**
- **N6. Unmatched foods, now 62 lines (v2: 30).**
  - Most of the rise is the gluten-free labels (N1, 11 lines) and the 5-option ask.
  - The rest: Thai curry paste and light coconut milk (8), gochujang and chili-garlic sauce (4), chicken sausage (3), Mexican cheese blend and crema, full-fat cottage and cream cheese, farro, **"Penne Pasta (dry)" (2)**, chickpea pasta, pepitas, beef tallow, and combined lines such as "Cucumber & tomato" or "Mixed bell peppers and broccoli".
  - Where: `lib/meal-option-verification.ts`. **Quick** (aliases).
- **N7. Extra-firm tofu has two different values in the app.**
  - The verifier matches "Tofu, extra firm, prepared with nigari" (83 kcal and 10 g protein per 100 g). The library's food table uses 144 kcal and 17.3 g (`lib/meal-templates/food-table.ts`).
  - A30's shown 320 g tofu bowl is 457 kcal by the verifier and about 650 by the table. The same food should have one number.
  - Also: canned diced tomatoes and tomato sauce match rows priced 2–3× a plain tomato (small kcal).
  - **Quick** (pin the row).
- **N8. Liquid egg whites are still uncapped in the library**, the v2 N7 item: 213–250 g in "Egg White & Black Bean Breakfast Wrap". **Quick.**
- **Note, no action needed.** The grader flagged coconut oil as a tree nut for A24. The FDA's 2025 allergen-labeling guidance no longer lists coconut as a tree nut, and the app's rule check does not flag it, which is consistent.

## 3. v3 scorecards

### Part A (30 requests × 2)

Notation: "5>3" means 5 options written and 3 shown. The bracket counts what was dropped: rules / macros / unverified. "On target" uses the audit's numbers. The grade is the run-1 average of all written options.

| Case | Probe | Two runs | On target (audit) | Grade |
|---|---|---|---|---|
| A01 | plain breakfast | 5>3 (0/1/0), 5>3 (0/2/0) | 7/10 | 4.4 |
| A02 | peanut + Mexican/chicken | 5>1 (0/2/2), 5>0 (0/4/1) | 4/10 | 3.8 |
| A03 | 60/20/30, shellfish, no mushrooms/fish | 5>3 (0/2/0), 5>1 (0/4/0) | 6/10 | 3.6 |
| A04 | tree nut snack | 5>3 (0/1/0), 5>2 (0/2/1) | 3/10 | 4.0 |
| A05 | keto + dairy allergy | 5>2 (0/3/0) ×2 | 3/10 | 3.6 |
| A06 | keto, no eggs | 5>3 (0/0/2) ×2 | 4/10 | 4.4 |
| A07 | vegetarian, soy allergy | 5>0 (0/3/2), 5>1 (0/2/2) | 4/10 | 2.8 |
| A08 | vegan from the note, Thai | 5>0 (0/0/5), 3>0 (0/0/3, after the shorter retry) | 2/8 | 3.4 |
| A09 | typed vegan, gluten-free | 5>1 (1/3/0), 5>2 (0/2/1) | 6/10 | 3.6 |
| A10 | vegan, no nuts | 5>2 (0/3/0), 5>2 (0/2/1) | 7/10 | 3.0 |
| A11 | carnivore lunch | 5>1 (0/4/0), 5>0 (0/5/0) | 0/10 | 4.8 |
| A12 | carnivore 0 g carbs | 5>0 (0/4/1), 5>2 (0/3/0) | 2/10 | 4.2 |
| A13 | paleo, lactose intolerant | 5>1 (0/4/0) ×2 | 3/10 | 3.0 |
| A14 | paleo, egg + fish | 5>1 (0/4/0) ×2 | 3/10 | 3.8 |
| A15 | celiac saved | 5>2 (1/1/1), 5>2 (0/1/2) | 5/10 | 4.0 |
| A16 | "celiac" typed | **5>0** (0/1/4), **5>0** (1/1/3) | 6/10 | 4.0 |
| A17 | "gluten-free, dairy-free" typed | **5>0** (1/2/2), **5>0** (2/1/2) | 2/10 | 4.6 |
| A18 | soy allergy + stir-fry | 5>3 (0/0/1), 5>2 (0/2/1) | 2/10 | 4.2 |
| A19 | dairy allergy + pasta | 5>1 (0/2/2), 5>0 (0/4/1) | 1/10 | 4.4 |
| A20 | lactose + protein shakes | 5>2 (3/0/0), 5>0 (3/2/0) | 3/10 | 3.2 |
| A21 | vegetarian, egg allergy | 5>3 (0/2/0), 5>2 (0/2/1) | 1/10 | 4.0 |
| A22 | 4 allergies + 2 dislikes | 5>2 (0/3/0), 5>3 (0/1/0) | 5/10 | 4.2 |
| A23 | no fish / no pork, beef | 5>2 (0/1/2), 5>0 (0/1/4) | 4/10 | 4.2 |
| A24 | keto, no nuts or dairy | 5>3 (0/2/0), 5>1 (0/4/0) | 4/10 | 4.0 |
| A25 | quick no-cook | 5>3 (0/2/0), 5>3 (0/0/0) | 7/10 | 4.2 |
| A26 | 15-year-old vegetarian snack | 5>1 (0/4/0), 5>3 (0/2/0) | 3/10 | 4.2 |
| A27 | 55/80/20, shellfish, Mexican | 5>2 (0/2/1), 5>2 (0/1/2) | 3/10 | 4.4 |
| A28 | vegan, no soy | 5>3 (0/1/1), 5>1 (1/1/2) | 6/10 | 3.6 |
| A29 | high protein, no dairy or eggs | 5>2 (0/3/0), 5>1 (0/4/0) | 3/10 | 2.4 |
| A30 | typed nut-free + vegetarian | 5>2 (0/1/2), 5>1 (0/4/0) | 1/10 | 3.2 |

### Part B (12 plans)

How to read the columns:

- "Day" is the featured day vs the daily target.
- "Week ≤ 5%" is the share of the 7 days within 5% of kcal and of protein.
- "Featured" is distinct meals featured across the week's slots, then the most times one meal was featured.
- "AI shown" is the AI options shown on the day, with library fallback options in brackets.
- "Wall" is AI Suggest All's time at 3 at a time.

| Plan | Day kcal / P | Week ≤ 5% | Featured (max) | Breaches | AI shown (fallback) | Wall | Grade |
|---|---|---|---|---|---|---|---|
| B01 2,400 / 180 P | -0.5% / -1.1% | 100%, 100% | 32/35 (2) | 0 | 8 (3) | 150 s | 3.88 |
| B02 1,800, 3 meals | -0.1% / +0.8% | 100%, 100% | 17/21 (2) | 0 | - | - | 3.22 |
| B03 keto | +1.6% / +2.1% | 100%, 100% | 18/28 (2) | 0 real* | 7 (1) | 88 s | 4.35 |
| B04 vegan | +0.8% / +0.8% | 100%, 100% | 29/35 (2) | 0 | 14 | 125 s | 3.83 |
| B05 youth 16 | +0.8% / +2.7% | 100%, 100% | 32/42 (2) | 0 | 12 (3) | 130 s | 3.85 |
| B06 peanut + dairy + shellfish | 0.0% / +0.6% | 100%, 100% | 23/28 (2) | 0 | 7 (3) | 88 s | 3.86 |
| B07 favorites | +1.8% / 0.0% | 100%, 100% | 31/35 (2) | 0 | - | - | 3.80 |
| B08 rebuild "no fish" + retry | +0.7% / +0.7% | 100%, 100% | 25/28 (2) | **0** | - | - | 4.25 |
| B09 6 meals, carb cycling | +1.6% / +1.5% | 100%, 100% | 28/84 (6) | 0 | - | - | 3.71 |
| B10 AI down, vegetarian + egg | -0.1% / -0.9% | 100%, 100% | 27/28 (2) | 0 | 0 (12) | - | 4.00 |
| B11 allergy rebuild | -1.8% / -1.3% | 100%, 100% | 31/35 (2) | 0 after (33 → 33) | - | - | 3.60 |
| B12 typed celiac/dairy-free/egg-free | **-0.5% / 0.0%** | 100%, 100% | 26/35 (3) | **0** | - | - | 3.87 |

\* B03: the audit's keto list flagged "the beans" after "green beans" and "Salsa (no added sugar)". Both are checker false positives, fixed in the checker for the Part A re-score.

The grocery list matched the featured lines on every plan. There was no AI wording client-side and no deficit wording for the 16-year-old.
