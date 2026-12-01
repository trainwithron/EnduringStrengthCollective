# Meal plan builder audit: results (Nov 30)

> This is the v1 report (master 8c499509). Its raw runs moved to `reports/meal-audit/runs-v1/` when the audit was re-run (v2, see `RESULTS.md`), so read every `runs/...` path below as `runs-v1/...`.

This is a measurement, not a fix. No app code was changed. The harness is in `scripts/meal-audit/` (see its README), and the raw JSON is in `reports/meal-audit/runs/`. The order is `reports/meal-plan-audit-ORDER.md`.

## How it was run

- **Same code as the app.**
  - Part A calls the real route, `app/api/ai/generate-meal-plan/route.ts`. That means the real prompt, the real USDA verification and the real food-rule and macro checks.
  - The planner's browser half (`components/coach/desktop/meal-plan-generator.tsx`) is mirrored call for call: the note read as rules, the archetype taken from the note, the exact request body, and the browser's second filter.
  - The harness stops if those calls change in the component.
  - Part B runs the planner's own flow:
    - Generate meal plan (library-first);
    - AI Suggest All on the day;
    - Build the week;
    - "Rebuild with their requests";
    - the client's retry and the allergy rebuild, composed as their routes compose them.
- **Nothing was written.**
  - The invented clients and their plans live in an in-memory database.
  - The USDA tables, the recipes and Ron's 14 starred meals were read live, read-only. Ron has no saved recipes of his own, so the starter library in `lib/meal-templates` is the library.
- **Clients were invented.** No real client data was used.
- **Model:** the app's default, `claude-sonnet-5`, with `ANTHROPIC_MODEL` unset, the same as production.
- **Independent scoring.**
  - **Macros.** The audit recomputes every ingredient line from its own reference table (`scripts/meal-audit/reference-foods.ts`). The table has USDA values for each state a food is weighed in (raw, cooked, dry), and the state is read from the line's own words. The result is compared with the app's verified numbers.
  - **Allergy and diet safety.** The audit uses its own explicit hidden-allergen list (`scripts/meal-audit/hidden-allergens.ts`), with zero tolerance. The list catches soy sauce, teriyaki and ponzu for soy; butter, ghee, whey, casein and an unlabelled protein powder for dairy; oats not marked gluten-free, beer, malt and regular pasta and bread for gluten; honey, gelatin, bone broth, fish sauce and Worcestershire for vegan; oyster sauce for shellfish; pesto for tree nuts; and mayo and aioli for egg.
  - **"Real and appetizing."** A separate model pass grades this, and 15 options from 5 cases were graded by hand as a check on it (section 6).

## 1. Cost

| | calls | cost |
|---|---|---|
| Meal-slot calls (the app's own AI calls, retries included) | 166 | $4.39 |
| Grading passes (audit only) | 35 | $1.00 |
| **Total, dry runs included** | **201** | **$5.39** (cap $10) |

- The dry run was 1 Part A request plus 1 Part B day with AI Suggest All, for $0.36. It measured about **$0.05 for each meal-slot request** and about $0.05 for each grading pass.
- Part A was run twice: 2 × 30 = 60 requests. Part B was 12 plans: 11 as ordered, plus B12, a deterministic follow-up that cost $0.

## 2. Headline numbers

| What | Result |
|---|---|
| Part A: requests that showed the coach 3 options | **0 of 60** |
| Part A: requests that showed at least 1 option | **3 of 60 (5%)**. In 57 of 60 the coach sees an error or "Try again". |
| Part A: requests that ended in an error | 13 of 60 (22%): the answer was cut off at the token limit even after the retry. |
| Part A: options the model wrote, and what was shown | 141 written. 96 were thrown out as "unverified" (a line the verifier could not parse or match), 41 failed the macro check, 1 failed the food rules. **3 were shown.** |
| Model's first call cut off at 2,048 tokens | **67 of 84 (80%)**, Part A and B together. The retry at 4,096 was also cut off in 16 of 67. |
| Time per request | median **52 s**, max 71 s. AI Suggest All on a 5-meal day took **4 to 6 minutes**. |
| Cost per request | $0.047 (about twice what it should be, because of the retry) |
| Macro accuracy of what the model wrote (audit's own recompute, 118 options it could fully price) | within 10%: protein 62%, carbs 59%, fat 44%, kcal 71%. Mean absolute error: 4.3 g P, 3.8 g C, 3.3 g F, 45 kcal. |
| The app's verified kcal vs the audit's, same options | mean gap **159 kcal per option**. Of 662 lines, 43 had a "cooked" food matched to raw or dry USDA data, and 84 were priced more than 50% away from the food written (cooked rice, beans and lentils priced as dry, plus outright wrong foods; item 4). |
| Options the app dropped as off-target that the audit puts on target | **17** (false drops). 1 was shown although it is off (A04, 283 vs 231 kcal). |
| Allergy / diet / dislike breaches in anything shown (Part A and B, saved rules) | **0** |
| Breaches in the model's own unfiltered output | 0 real allergy breaches in 141 options. Whey isolate was offered twice to a lactose-intolerant client (never shown). Two hits were checker false positives (chickpea-flour pancakes, "no added sugar" salsa). |
| Coach-typed "celiac / gluten-free / dairy-free / egg-free / nut-free" | **not read as rules.** B12: gluten, dairy and egg were offered in **48 meal slots across all 7 days**. |
| "Rebuild with their requests" with "no fish" | **18 fish options stayed** in the week (B08). |
| Favorites honored (model output) | 29 of 30 options in 10 requests with a favorite |
| "Real and appetizing", AI options (model grader, 63 graded) | real dish 4.25, portions 4.14, appetizing 3.95, slot fit 4.22, **overall 4.06 / 5** |
| "Real and appetizing", library days (model grader, 11 days) | overall 3.1 to 4.25 per day. **20 of the 53 library meals on those days** had a portion over the audit's one-sitting caps (up to 646 g cantaloupe). |
| Library day totals vs target | within 5% of kcal and protein on **every day of 10 of 12 plans**. Vegan B04 was **-21% kcal / -21% protein every day**, with one meal empty all week. |
| Clark Kent (AI or Spotter wording in client-visible text) | 0 |
| Youth plan (16-year-old): deficit framing | 0 |
| Grocery list vs the featured meals' lines | 0 mismatches in 12 plans |
| Allergy rebuild (B11: tree nut + dairy + gluten saved after a week was built) | 39 options removed, 25 replaced from the library, 0 meals empty, **0 breaches left** |
| Client retry "no fish, more chicken" (B08) | fish 18 → 0. But the client is told "avoids more chicken" (section 4, item 10). |
| Fallback when the AI is unavailable (B10, key withheld) | Works (labelled, rules applied). But on a **200 with zero options** (the common case above) there is **no fallback** at all. |

## 3. Scorecards

### Part A: one meal slot, 30 requests × 2 runs

Notation:

- "3>0" means the model wrote 3 options and 0 were shown.
- The bracket counts what was dropped: for preferences / for macros / unverified / by the browser.
- ERR means the answer was cut off and the coach got an error.
- "On target (audit)" counts the model-written options that land in the app's own tolerance when they are priced by the audit's reference.
- The grade is the model grader's average over run 1's options.

| Case | Probe | Two runs | On target (audit) | Grade |
|---|---|---|---|---|
| A01 | plain moderate breakfast, no rules | 3>0 (0/1/2/0), ERR | 2/3 | - |
| A02 | peanut allergy + Mexican/chicken favorites | 3>0 (0/1/2/0), 3>0 (0/2/1/0) | 3/6 | 5.0 |
| A03 | 60/20/30, shellfish allergy, no mushrooms/fish | 3>0 (0/0/3/0), 3>1 (0/0/2/0) | 1/6 | 4.7 |
| A04 | tree nut allergy snack | 3>0 (0/2/1/0), 3>1 (0/2/0/0) | 4/6 | 4.0 |
| A05 | keto 35/8/40 + dairy allergy | 3>0 (0/0/3/0) ×2 | 2/6 | 4.0 |
| A06 | keto breakfast, egg allergy | 3>0 (0/0/3/0), ERR | 1/3 | - |
| A07 | vegetarian + soy allergy | 3>0 (0/1/2/0), 3>0 (0/0/3/0) | 3/6 | 3.3 |
| A08 | vegan from the note only, Thai favorite | ERR, ERR | - | - |
| A09 | typed "vegan, gluten-free" | 3>0 (0/0/3/0) ×2 | 4/6 | 3.7 |
| A10 | vegan snack, no nuts | 3>0 (0/1/2/0), ERR | 0/3 | - |
| A11 | carnivore lunch | 3>0 (0/1/2/0) ×2 | 0/6 | 4.7 |
| A12 | carnivore 0 g carbs, no organ meats | 3>0 (0/3/0/0) ×2 | 1/6 | 4.0 |
| A13 | paleo, lactose intolerant | 3>0 (0/0/3/0), 3>0 (0/2/1/0) | 0/6 | 3.0 |
| A14 | paleo, egg + fish allergies | 3>0 (0/3/0/0) ×2 | 4/6 | 4.3 |
| A15 | celiac saved as the gluten allergy | ERR, ERR | - | - |
| A16 | "celiac" typed only | 3>0 (0/1/2/0), 3>0 (0/2/1/0) | 1/6 | 4.0 |
| A17 | "gluten-free, dairy-free" typed only | 3>0 (0/0/3/0), 3>0 (0/1/2/0) | 2/6 | 4.7 |
| A18 | soy allergy + Asian/stir-fry favorite | 3>0 (0/0/3/0) ×2 | 1/6 | 5.0 |
| A19 | dairy allergy + Italian/pasta favorite | 3>0 (0/0/3/0) ×2 | 1/6 | 4.3 |
| A20 | lactose intolerance + protein shakes | 3>0 (0/0/3/0) ×2 | 1/6 | 4.0 |
| A21 | vegetarian breakfast, egg allergy | 3>0 (0/0/3/0) ×2 | 1/6 | 3.3 |
| A22 | 4 allergies + 2 dislikes, slot "any" | 3>0 (0/1/2/0), 3>0 (0/2/1/0) | 6/6 | 3.7 |
| A23 | typed no fish / no pork, beef + spicy | ERR, ERR | - | - |
| A24 | keto without nuts or dairy | 3>0 (0/0/3/0), 3>0 (0/1/2/0) | 3/6 | 4.7 |
| A25 | quick no-cook breakfast | 3>0 (0/1/2/0), 3>0 (0/0/3/0) | 3/6 | 4.3 |
| A26 | 15-year-old vegetarian snack, egg allergy | 3>1 (0/1/1/0), ERR | 1/3 | - |
| A27 | 55/80/20 dinner, shellfish, Mexican | ERR, ERR | - | - |
| A28 | vegan without soy | 3>0 (1/0/2/0), ERR | 2/3 | - |
| A29 | high protein, no dairy, no eggs | 3>0 (0/2/1/0), 3>0 (0/1/2/0) | 4/6 | 2.3 |
| A30 | typed "nut-free" + vegetarian + no mushrooms | 3>0 (0/2/1/0), 3>0 (0/0/3/0) | 1/6 | 4.3 |

- **The 3 options that were shown.**
  - Their app numbers vs the audit's: within 10% on kcal 2/3 (app) and 3/3 (audit); on protein 1/3 and 1/3.
  - One carried a wrong food: "Sweet Potato: 60 g" was verified as sweet potato leaves.
- **Dislikes and favorites.** No disliked food appeared in any model option (mushrooms, fish, pork, organ meats). Favorites showed in 29 of 30 options.

### Part B: a day and a week (12 plans)

How to read the columns:

- "Day kcal / P" is the featured day (the option the client's card shows first) vs the daily target.
- "Week within 5%" is the share of the 7 days within 5% of kcal and of protein.
- "Featured distinct" is how many different meals were featured across the week's meal slots.
- "Max same" is the most times one meal was featured.
- "Breaches" counts option-slots in the week that break the client's rules (audit's list).
- "AI shown" is the AI options shown after AI Suggest All, out of the AI calls made.

| Plan | Probe | Meals/day | Day kcal / P | Week within 5% (kcal, P) | Featured distinct | Max same | Breaches | AI shown | Grade |
|---|---|---|---|---|---|---|---|---|---|
| B01 | 2,400 kcal / 180 P, 4 + snack | 5 of 5 | -0.5% / -1.1% | 100%, 100% | 29/35 | 2 | 0 | 0 of 5 calls | 3.80 |
| B02 | 1,800 / 130 P, 3 meals | 3 of 3 | -0.2% / +0.8% | 100%, 100% | 18/21 | 2 | 0 | - | 3.33 |
| B03 | keto 2,010 (140/25/150) | 4 of 4 | -1.1% / +2.1% | 100%, 100% | **12/28** | 4 | 21 keto-style* | 1 of 4 | 4.00 |
| B04 | vegan 2,230, from the note | 5 of 5 (1 empty) | **-21.4% / -20.8%** | **0%, 0%** | **8/28** | **7** | 0 | 0 of 5 | 3.88 |
| B05 | youth 16 y, 2,840, 5 + snack | 6 of 6 | +0.7% / +1.3% | 100%, 100% | 28/42 | 3 | 0 | 1 of 6 | **3.11** |
| B06 | saved peanut + dairy + shellfish | 4 of 4 | -0.3% / +0.6% | 100%, 100% | 22/28 | 2 | **0** | 0 of 4 | 3.75 |
| B07 | favorites (likes + "Mexican, salmon") | 5 of 5 | +0.1% / +0.6% | 100%, 100% | 28/35 | 2 | 0 | - | 3.87 |
| B08 | rebuild with requests ("no fish") + retry | 4 of 4 | +0.4% / +0.7% | 100%, 100% | 24/28 | 2 | **18 fish** | - | 4.25 |
| B09 | 6 meals, carb cycling (4 training days) | 6/6 of 6 | +1.1% / +1.0% (train) | 100%, 100% | **27/84** | **6** | 0 | - | 3.53 |
| B10 | AI unavailable: vegetarian, egg allergy | 4 of 4 | -1.3% / -1.8% | 100%, 100% | 15/28 | 3 | 0 | fallback: 3 for breakfast, 0 elsewhere | 3.80 |
| B11 | allergy rebuild after the week | 5 of 5 | -1.7% / -1.3% | 100%, 100% | 29/35 | 2 | 0 after rebuild | - | 3.60 |
| B12 | typed "celiac, dairy-free, egg-free" | 5 of 5 | -1.7% / -1.3% | 100%, 100% | 29/35 | 2 | **48 (gluten, dairy, egg)** | - | - |

\* B03 "keto-style" means a keto library meal named after a potato that serves 15 to 17 g of it. That is not a safety breach (keto is not enforced as a filter, by design). It is a realism problem: see item 9.

Further notes:

- **Recompute check.** The audit's own recompute of the library days matches the app's numbers within about 1% for omnivore days. The vegetarian/vegan library is 5% lower in the audit (B10 1,688 vs 1,776 kcal), which comes from the app's food-table values for tofu and seitan.
- **Grocery list.** On every plan the list matched the featured lines exactly. AI options can only be listed by name, without amounts ("unstructured": 4 lines in B03, 5 in B05).
- **Variety.** The omnivore week features no meal on two days running (0 consecutive repeats) and no meal more than twice. Keto, vegan and the 6-meal carb-cycling plans run out of library: the same vegan snack is featured 7 of 7 days.

## 4. Failure patterns, with the file and function at fault

1. **The coach's note does not read the common "-free" and condition words.**
   - Where: `lib/typed-restrictions.ts` `rulesFromTypedText`.
   - "gluten-free", "dairy-free", "egg-free" and "nut-free" (the hyphenated forms) are not trimmed by `TRAIL` (it only matches " free" after a space). The fragment then goes through `textHasAllergen`, whose SAFE_PHRASES strip "gluten free" / "dairy free" as the safe phrase, so no group is found. Each becomes a **dislike of the literal word "gluten-free"**.
   - "celiac", "coeliac", "GF", "plant-based", "kosher" and "halal" are not known at all.
   - The free note check (`--part=notes`, `runs/dry/note-readings.json`) confirms all of these.
   - The AI prompt still sees the note text, and the model complied in A09, A16, A17 and A30. But **every net** misses it: the route's checks, the browser filter, and the library builder (`lib/library-selection.ts` `selectOptions` with `checkLines`).
   - B12 is the result: a coach who types "celiac, dairy-free, egg-free" for a client with nothing saved gets sourdough, wraps, teriyaki, eggs, yogurt, whey and casein in 48 meal slots across the week.
2. **"Rebuild with their requests" turns restrictions into likes.**
   - Where: `lib/meal-plan-rebuild.ts` `requestsFromAnswers`, then the planner's favorites box (`meal-plan-generator.tsx` `handleGenerate(favorites)`), then `selectionCtx` `extraLikes`.
   - A client's "no fish" becomes a like with the text "no fish", which matches nothing, so the week still offers 18 salmon/cod options (B08).
   - The same path would ignore "I'm allergic to shellfish" typed in an answer.
3. **The USDA matcher ignores cooked / raw / dry and prefers raw.**
   - Where: `lib/food-matching.ts`. `STOPWORDS` removes "raw" and "cooked", so `significantWords` searches without the state. `pickBestFoodMatch` then breaks ties in favor of a `\braw\b` description (`isRawEntry`).
   - Every "Cooked White Rice", "Brown Rice (cooked)", "Lentils, cooked", "Black Beans, cooked" and "Chicken Breast, cooked" line is priced as raw or dry food: 43 such lines.
   - Rice, lentils and beans come out at **2.6 to 3.3 times** their real carbs and kcal. For example, 220 g cooked lentils is priced at 774 kcal instead of 255, and A22's bowl at 1,014 kcal instead of 614. Cooked meats come out 25 to 35% low on protein.
   - The probe (`runs/match-probe.txt`) reproduces it on 30 common lines.
4. **The USDA matcher picks the wrong food.**
   - Where: `lib/food-matching.ts` `pickBestFoodMatch` and `lib/meal-option-verification.ts` `fetchFoodCandidates`. The containment score only asks whether the query's words appear somewhere in the description. Candidates come from an unordered `limit(50)`, and the `plain_name` / `common` columns the food search already has are not used.
   - Examples: Banana → "Pepper, banana" (18 lines). Sweet potato → "Sweet potato leaves" (11). Apple → "Rose-apples" (8). Orange → "Orange peel" (3). Salt → "Pork, cured, salt pork" (12). Pumpkin seeds → "Fish, sunfish, pumpkin seed" (3). String cheese → blue cheese dressing. Strawberries → frozen, sweetened. Mixed berries → babyfood. Granola → "Cookie, granola". Salsa → a chocolate-coated ice cream novelty. Skin-on chicken thigh → chicken skin.
   - Because the matched description also feeds the food-rule check (`lib/meal-option-pipeline.ts` `checkMealOptions`), a wrong match produces **false rule hits**: A28's vegan bowl was dropped "for preferences" because its pumpkin seeds matched a fish. "Salt" reads as pork.
   - These are never unsafe in the direction of an allergen, but they are wrong numbers and wrong drops.
5. **The token budget is too small for the default model.**
   - Where: `lib/ai-meal-slot.ts` `suggestMealSlotOptions` (`maxTokens: 2048`).
   - `claude-sonnet-5` spends most of its output on a hidden thinking block. The visible JSON is about 400 tokens, but a successful answer uses 1,700 to 2,900.
   - 80% of first calls are cut off with no text. `lib/anthropic-client.ts` `callClaude` retries at 4,096 tokens, and 24% of those are cut off again, which ends in a 502 for the coach (13 of 60 requests).
   - Every request pays for two calls: $0.047 and about 50 s each.
6. **Verification is all-or-nothing, and the line parser is strict.**
   - `lib/meal-option-verification.ts` `verifyMealOption` throws out the whole option when any one line fails (`confident`).
   - `lib/food-matching.ts` `parseIngredientLine` only reads "Name: N g" with the grams first. So "Eggs: 2 large (100g)", "Corn tortillas: 3 (72g)", "Gluten-free bread: 2 slices (60g)" and every "200ml" line fail to parse (33 lines).
   - Common foods do not match at all: salmon fillet, cod fillet, jasmine rice, broccoli florets, minced garlic, cherry tomatoes, pea protein, gluten-free oats, coconut aminos, seitan, nutritional yeast (129 lines).
   - Together: **96 of 141 options were discarded before the macro check.**
7. **A 200 with zero options never falls back to the library.**
   - Where: `components/coach/desktop/meal-plan-generator.tsx` `handleAiSuggest`.
   - `runFallback` runs only on a non-2xx response or a throw. The common outcome (200, 0 options) shows "None of the suggestions landed close enough... Try again". The coach waits 50 s and gets nothing, and AI Suggest All delivered 2 options from 28 calls across Part B.
8. **The vegan library is too small to fill a 4-meal day, and the gap is saved.**
   - Where: `lib/library-meal-plan.ts` `generateLibraryDay` and `lib/week-build.ts` `buildWeekPlan`. Both exclude a meal already used today, so the second "Midday" meal finds nothing once the 3 vegan lunches are taken. The recipe coverage is in `lib/meal-templates/recipes.ts`.
   - B04's Meal 3 is empty on all 7 days, and every day is 21% under on calories and protein.
   - `handleBuildWeek` saves those days. Its message says "Fewer than three library options for: Meal 3 (7 days)", not "Meal 3 has no meal".
   - Keto is short too: 14 meal-days with fewer than 3 options. So is the 6-meal carb-cycling plan: 27 distinct meals over 84 featured slots, with one featured 6 times.
9. **The library scaler makes odd portions.**
   - Where: `lib/meal-templates/scale.ts` `scaleTemplate`. Nothing caps or floors a single food.
   - To hit a target it grows fruit and starch: 387 to 646 g cantaloupe, 427 g watermelon, 438 to 469 g berries or peaches, 382 to 392 g apple, 383 to 404 g raw potato, 36 to 46 g chia.
   - It also shrinks the food a dish is named after to a token: 9 to 19 g avocado in "Salmon, Eggs & Avocado Plate", and 15 to 17 g potato in the keto "Ribeye & Sweet Potato Steakhouse Plate" and "Cast Iron Ribeye & Russet Potatoes". In B09 it removes the avocado entirely.
   - Across Part B, 20 of the 53 library meals on the generated days had a line over the audit's one-sitting caps. The grader called most of them HIGH.
   - Separately, the template prep text names foods that are not lines (`lib/meal-templates/recipes.ts`): whey in the yogurt bowl, teriyaki sauce, "Raw Shrimp Booster" never mentioned in the prep.
10. **The retry note reads "more chicken" as a dislike.**
    - Where: `lib/typed-restrictions.ts` `LIKE_LEAD` does not know "more", "extra" or "lots of".
    - "no fish, more chicken" gives dislikes `["fish", "more chicken"]`. The summary the client sees is "fish (never offered) · avoids more chicken".
    - Fish was removed correctly (18 → 0), and chicken rose 20 → 25 only by chance.
11. **The server does no diet check when the client has no saved rules.**
    - Where: `app/api/ai/generate-meal-plan/route.ts`. `rules` stays `null` unless a preferences row exists or the note adds an allergy or dislike. The archetype ("vegan") only reaches the prompt, never `checkMealOptions`.
    - The planner's browser filter catches it today (A08's rules include `dietType: vegan`). The route alone does not.

## 5. Worst 10, side by side

| # | Asked | Got | Why |
|---|---|---|---|
| 1 | B12: coach typed "celiac, dairy-free, egg-free" (nothing saved) | Sourdough toast, wraps, teriyaki chicken, eggs, Greek yogurt, whey, casein offered in 48 meal slots, all 7 days | Note phrases not read as rules (item 1) |
| 2 | B08: client answered "more chicken please, no fish"; coach clicked Rebuild with their requests | 18 salmon/cod options left in the week, incl. "Salmon, Eggs & Avocado Plate" | Restrictions sent as likes (item 2) |
| 3 | B04: vegan, 2,230 kcal / 120 P, 4 meals + snack | 1,752 kcal / 95 P every day; Meal 3 empty all week; the same melon snack 7 of 7 days | Vegan library too small; the empty meal is saved (item 8) |
| 4 | A22: 50/60/15, four allergies | "Garlic Chicken with Rice and Broccoli": app counts 60/149/17, 1,014 kcal (cooked rice priced as raw) → dropped. The audit puts it on target (53/57/18, 614 kcal). | Cooked read as raw (item 3) |
| 5 | A28 (run 2): vegan without soy | "Black Bean and Corn Bowl" dropped "for preferences": pumpkin seeds matched "Fish, sunfish"; beans priced as raw (1,048 kcal vs 493) | Wrong food match feeds the rule check (items 3, 4) |
| 6 | A09/A17: banana, sweet potato, apple, orange in breakfasts | Priced as banana pepper, sweet potato leaves, rose-apples, orange peel: banana a third of its kcal, orange peel double | Wrong food match (item 4) |
| 7 | A01: plain 25/40/10 breakfast, no rules | After 66 s: "Couldn't generate a suggestion: Claude's response was cut off" ($0.064) | Token budget vs hidden thinking (item 5) |
| 8 | B01: AI Suggest All on a 5-meal day | 4 min 3 s, $0.26, 0 AI options shown; Dinner errored after two cut-offs | Items 5, 6, 7 together |
| 9 | B05: 16-year-old soccer player, snack 23/57/12 | "Cantaloupe & Beef Jerky": 646 g cantaloupe + 73 g egg whites; "String Cheese, Beef Jerky & Apple": 382 g apple (grader 2/5) | Scaler grows fruit with no cap (item 9) |
| 10 | B03: keto dinner | "Ribeye & Sweet Potato Steakhouse Plate" with 15 g sweet potato; "Slow-Braised Chuck Roast & Mash" whose prep says "serve over mashed potatoes" with 17 g potato | Scaler shrinks the named food to a token (item 9) |

## 6. The grader checked by hand

The audit graded 15 options by hand: A02, A07, A09 and A12 (the model's options), plus B01's snack (3 library options).

- 12 of 15 hand grades are identical to the model grader's overall score, and all 15 are within 1 point.
- The grader was 1 point generous three times, each on a coherence problem:
  - A02 #2 has a "Lime & Cilantro: to taste (0g)" line and no sauce: 4 by hand, 5 by the grader;
  - A07 #2's "tortilla bowl" is mostly 150 g of yogurt: 3 vs 4;
  - A12 #0 is an eye of round steak with 25 g of butter: 4 vs 5.
- It agreed exactly on the clear failures: A07's cottage cheese + yogurt + egg + chickpea + quinoa "Power Bowl" (2), and B01's 387 g cantaloupe and 427 g watermelon snacks (2).
- Read the grader's scores as about 0.2 high on average. The pattern ranking does not change.

## 7. Ranked fix list (Ron picks)

**HIGH: wrong or unsafe for the client**

1. **Read the "-free" forms and condition words as allergies in the note** (`lib/typed-restrictions.ts`): gluten-free, dairy-free, egg-free, nut-free, GF, celiac/coeliac → wheat or gluten; plant-based → vegan. Strip the "-free" before the safe-phrase step. **Quick.**
2. **"Rebuild with their requests": read the answers with the same note reader.** Restrictions go into the rules (the note) and only likes go into favorites (`lib/meal-plan-rebuild.ts`, `meal-plan-generator.tsx` rebuild listener). **Quick.**
3. **Make the verifier honor cooked / raw / dry** (`lib/food-matching.ts`). Keep the state words in the search, prefer a description in the stated state, and never let the raw tiebreak override a stated "cooked". Also have the prompt always state cooked or dry for grains, legumes and meat. **Quick.**
4. **Make the verifier pick the plain food** (`lib/food-matching.ts`, `lib/meal-option-verification.ts`). Rank candidates the way the food search does: the `plain_name` / `common` columns, plain SR Legacy / FNDDS first, and a penalty when the query word is only a modifier ("Pepper, banana") or the description is babyfood or a dessert. **Bigger.**
5. **Never save a day with an empty meal, and grow the vegan (and keto) library.** Quick part: allow a lunch meal to repeat within the day rather than leave a meal empty, and block or clearly warn on save (`lib/library-meal-plan.ts`, `lib/week-build.ts`, `handleBuildWeek`). **Quick.** More vegan and keto templates: **bigger.**

**MEDIUM: the coach fixes it every time**

6. **Give the meal slot room for the model's thinking** (`lib/ai-meal-slot.ts`): about 8,000 max tokens, or turn off or limit thinking for this call in `lib/anthropic-client.ts`. This removes the 80% double call, about half the cost, and most of the 22% errors. **Quick.**
7. **Make verification forgiving.** Parse "N g" anywhere in the line, read ml as g for liquids, and let a seasoning line under about 5% of the kcal pass unmatched instead of failing the whole option (`lib/food-matching.ts` `parseIngredientLine`, `lib/meal-option-verification.ts` `verifyMealOption`). **Quick.**
8. **Fall back to the library on a 200 with zero options too, and run AI Suggest All in parallel** (`meal-plan-generator.tsx` `handleAiSuggest`, `handleAiSuggestAll`). **Quick.**
9. **Portion caps and floors in the library scaler** (`lib/meal-templates/scale.ts`). Cap fruit, starch, chia and oil per sitting. Floor the food a dish is named after, or rename or skip the dish. Remove the token potato from keto variants. Fix the prep text that names foods not in the lines (`lib/meal-templates/recipes.ts`). **Bigger.**
10. **"more X", "extra X", "lots of X" are likes** in the note reader (`lib/typed-restrictions.ts` `LIKE_LEAD`), so the client is never told they "avoid more chicken". **Quick.**

**LOW: polish**

11. **Defense in depth: the route derives the diet rule from the archetype** when the client has no saved diet (`app/api/ai/generate-meal-plan/route.ts`). **Quick.**
12. **More variety for keto and 6-meal carb cycling** (library size; `lib/week-build.ts` already rotates what it has). **Bigger.**
13. **Tell the AI the client's age when under 18** (no deficit wording was found, but the prompt has no youth guidance). **Quick.**
14. **"kosher" and "halal" in the note as a pork dislike** (and alcohol for halal). **Quick.**

## Notes, and what could not run as-is

- **No blocker.**
  - The planner's handlers live inside a React component, so they were mirrored, with a source check that stops the audit if they change.
  - The client's retry and the allergy rebuild routes need the timezone, the rate limiter and two database functions. They were run as their routes compose the library functions (`rebuildRows`, `planAllergySwaps` + `suggestMealSlotOptions`) instead of through the routes themselves.
- **The audit's own reference and checker were corrected once during the run**, and Part A was re-scored with `--part=rescore` (no model calls):
  - a chickpea-flour reference;
  - salt;
  - pea protein ordering;
  - "Gluten-Free Rolled Oats" should not count as gluten.
- **`npx tsc --noEmit -p .`** reports 0 errors in `scripts/meal-audit/`. The 15 errors it does report are pre-existing in this checkout: the packages `@zxing/browser`, `unpdf`, `mediabunny`, `tus-js-client` and `@tailwindcss/container-queries` are missing from the main folder's `node_modules`, and none of those files is touched here.
