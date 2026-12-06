import Link from "next/link";
import { createServerClient } from "@/lib/supabase/server";
import { NutritionTools } from "@/components/coach/desktop/nutrition-tools";
import { getActivePrograms } from "@/lib/active-programs";
import type { Weekday } from "@/lib/meal-week/types";
import { WeeklyCheckinPanel } from "@/components/coach/desktop/weekly-checkin-panel";
import { NutritionCheckinSuggestionsList } from "@/components/coach/desktop/nutrition-checkin-suggestions-list";
import { NutritionSpotterPanel, type NutritionSpotterFinding } from "@/components/coach/desktop/nutrition-spotter-panel";
import { StandingMacroTargetCard } from "@/components/coach/desktop/standing-macro-target-card";
import { CalorieFloorWarning } from "@/components/coach/nutrition/calorie-floor-warning";
import { NutritionGlance } from "@/components/coach/nutrition/nutrition-glance";
import { TargetsCard } from "@/components/coach/nutrition/targets-card";
import { ClientAnswersSection } from "@/components/coach/nutrition/client-answers-section";
import { checkinCountdown, dayNutrientBars, glanceDays, weekAverage, weightSeries, type DayTargetFull, type NutrientBar } from "@/lib/nutrition-glance";
import { fetchAgeAndSex, fetchNutrientLog } from "@/lib/nutrient-data";
import { estimateRealMaintenance, maintenanceSentenceFor } from "@/lib/real-maintenance";
import { dailyCaloriesFromLog } from "@/lib/nutrition-tracking";
import { NOT_IMPORTED } from "@/lib/imported-food";
import { emptyMealsOf } from "@/lib/allergy-conflict-rebuild";
import { GroceryListSection } from "@/components/coach/nutrition/grocery-list-section";
import { FoodTrackingSwitch } from "@/components/coach/nutrition/food-tracking-switch";
import { MacrosOffSwitch } from "@/components/coach/nutrition/macros-off-switch";
import { AutoSuggestOffSwitch } from "@/components/coach/nutrition/auto-suggest-off-switch";
import { FoodCheckinsSwitch } from "@/components/coach/nutrition/food-checkins-switch";
import { FoodCheckinPanel, type CoachFoodCheckin } from "@/components/coach/nutrition/food-checkin-panel";
import { ClientAnswersPanel } from "@/components/coach/nutrition/client-answers-panel";
import { PlanTriesPanel, type PlanTryView } from "@/components/coach/nutrition/plan-tries-panel";
import { FoldSection } from "@/components/coach/nutrition/fold-section";
import { choicesOfSnapshots } from "@/lib/starred-meals";
import type { RecalcAnswer } from "@/lib/recalc-prompt";
import { computeWeeklyWeightTrend } from "@/lib/weight-trend";
import { computeReadinessAverage } from "@/lib/wellness";
import type { NutritionPhase } from "@/lib/nutrition-checkin";
import {
  classifyNutritionTrend,
  isTrendAligned,
  milestoneTagToNutritionPhase,
  type MilestonePhaseTag,
} from "@/lib/nutrition-trend-classifier";
import { calorieSeriesWithStanding, resolveDayMacros, standingForDate, weekTargetFor } from "@/lib/macro-resolution";
import { fetchStandingHistory } from "@/lib/standing-macros";
import { dateKeyInZone, getGroupCoachTimezone } from "@/lib/timezone";
import { addDaysToKey, daysBetweenKeys } from "@/lib/date-key";
import { buildFoodWeek, type FoodEntryRow } from "@/lib/food-week";
import { ageOnDate, asBiologicalSex, estimateBmr, estimateMaintenance } from "@/lib/nutrition-profile";
import { calorieFloor, floorBasisNote } from "@/lib/calorie-floor";
import {
  detectStaleMealPlan,
  detectMacroSumMismatch,
  detectRestrictedIngredientSlips,
  detectProteinTooLow,
  detectInjuredActiveDeficit,
} from "@/lib/nutrition-spotter";
import { hasFoodRules, proteinGramsForWeight, restrictionsTextFromPreferences, rowToPreferences } from "@/lib/nutrition-preferences";
import { checkPlanAgainstPreferences, describeFlagged, flaggedDays } from "@/lib/plan-preference-check";
import { shortDateLabel } from "@/lib/apply-from";
import { BodyProfileEditor } from "@/components/coach/nutrition/body-profile-editor";
import { BaselinePrompt } from "@/components/coach/nutrition/baseline-prompt";
import { PhaseOfRecordCard } from "@/components/coach/nutrition/phase-of-record-card";
import { readDateOfBirth, rowToBodyProfile } from "@/lib/client-body-profile";
import { minorSafetyLine } from "@/lib/minor-safety";
import { loadConfirmedAdults } from "@/lib/youth-block";
import { coachMealYouthWording } from "@/lib/meal-youth-server";
import { savedWeeks } from "@/lib/meal-week/remove";
import { getWeekDates } from "@/lib/meal-plan-assignment";
import { weekStartFor } from "@/components/coach/desktop/ai-week/view";
import { rowToPhasePlan, resolvePhaseOfRecord, reviewIsDue } from "@/lib/phase-plan";
import { chooseBaselinePhase, computeBaseline } from "@/lib/nutrition-baseline";
import { PhaseReviewCard, type PhaseReviewCardProps } from "@/components/coach/nutrition/phase-review-card";
import { buildPhaseReview, pathAssessment, reviewWindowStart } from "@/lib/phase-review";
import { factsFromReview, draftsFor } from "@/lib/phase-review-drafts";
import { resultLines, stanceLine, verdictLine } from "@/lib/phase-review-view";
import { FoodRecallNote, type FoodRecall } from "@/components/coach/nutrition/food-recall-note";

const PHASE_TAG_LABEL: Record<MilestonePhaseTag, string> = { reverse_diet: "Reverse diet", cut: "Cut", bulk: "Bulk" };

// One client's whole Nutrition area, used by BOTH the Nutrition hub and the client's own profile Nutrition tab, so the two can never drift apart again. Server-fed:
// it reads what it needs for this one client, then lays it out in four folding sections, in the order a coach checks them (Ron, Nov 19 revamp): This week (the glance, the weekly
// check-in, the client's answers, the Spotter's findings), Targets (the suggestion, the standing target with Calculate targets inside, the phase), Meal plan (the planner, past tries,
// the grocery list) and About (their food preferences).
//
// `variant="hub"` adds a sticky header (name, target, phase, floor warning); `variant="profile"` is the same content inline, with a link to open it in Nutrition.
export async function ClientNutrition({
  athleteId,
  groupId,
  coachId,
  clientName,
  variant = "hub",
}: {
  athleteId: string;
  groupId: string;
  coachId: string;
  clientName: string;
  variant?: "hub" | "profile";
}) {
  const supabase = await createServerClient();
  const timezone = await getGroupCoachTimezone(supabase, groupId);
  const todayKey = dateKeyInZone(timezone);
  // The weekdays the client trains on (every active program's), read as the client's own meal-plan screen reads them, for a carb-cycling week.
  let trainingWeekdays: Weekday[] | null = null;
  try {
    const days = [...new Set((await getActivePrograms(supabase, groupId, athleteId)).flatMap((p) => p.trainingDays ?? []))].filter((d): d is Weekday => Number.isInteger(d) && d >= 0 && d <= 6);
    trainingWeekdays = days.length > 0 ? days.sort((a, b) => a - b) : null;
  } catch {
    trainingWeekdays = null;
  }
  const weekStartKey = addDaysToKey(todayKey, -6);
  const sixWeeksAgoKey = addDaysToKey(todayKey, -42);
  const firstName = clientName.split(" ")[0] || "this client";

  const standingHistory = await fetchStandingHistory(supabase, athleteId, groupId);
  // The target in force TODAY (what the editor shows and edits); a target scheduled for a later date is listed separately and is not mistaken for the current one.
  const standingTarget = standingForDate(standingHistory, todayKey);
  const scheduledTargets = standingHistory.filter((r) => r.effective_from > todayKey).map((r) => ({ date: r.effective_from, calories: r.calories }));
  // The AI week planner plans the COMING week, so it is given the target in force on that week's first day (not today's), and told when the target changes inside that week.
  const plannerWeek = weekTargetFor(standingHistory, weekStartFor(todayKey));
  // The goal sheet's 3-day eating recall: shown under This week only when nothing is logged this week (Nov 23). Read alongside everything below; a failed read shows nothing.
  const recallRead = Promise.resolve(
    supabase.from("client_goal_sheets").select("food_day_1, food_day_2, food_day_3, filled_at").eq("athlete_id", athleteId).eq("group_id", groupId).maybeSingle()
  ).then(({ data }) => (data as FoodRecall | null) ?? null, () => null);
  // The latest food check-in still for the coach to see (Nov 24): sent, answered or gone unanswered, not yet marked handled, in the last 30 days. A failed read (the step 227 paste
  // is pending) shows nothing.
  const checkinRead = Promise.resolve(
    supabase
      .from("client_food_checkins")
      .select("id, trigger, avg_diff_kcal, days_logged, sent_at, status, reasons, note, answered_at")
      .eq("athlete_id", athleteId)
      .eq("group_id", groupId)
      .neq("status", "handled")
      .gte("sent_at", new Date(Date.now() - 30 * 86400000).toISOString())
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  ).then(({ data, error }) => (error ? null : ((data as CoachFoodCheckin | null) ?? null)), () => null);
  // The last 30 days of the food log with each food's vitamins and minerals (the day bars), and what the client really burns; read alongside everything below.
  const nutrientReads = Promise.all([fetchNutrientLog(supabase, athleteId, todayKey), fetchAgeAndSex(supabase, athleteId, todayKey)]).catch(() => null);

  const [
    { data: weightLogs },
    { data: existingPlan },
    { data: dayRows },
    { data: wellnessRows },
    { data: lastCheckinRow },
    { data: pendingSuggestionRows },
    { data: foodRows },
    { data: weekPlanRows },
    { data: prefsRow, error: prefsReadError },
    { data: upcomingPlanRows },
    { data: injuryStatusRow },
    { data: bodyDetails },
    { data: intakeDob },
    { data: phaseRow },
    { data: phasePlanRow },
    { data: goalRows },
  ] = await Promise.all([
    supabase
      .from("body_weight_logs")
      .select("id, logged_date, weight")
      .eq("athlete_id", athleteId)
      .eq("group_id", groupId)
      .order("logged_date", { ascending: false })
      .limit(60),
    supabase
      .from("meal_plans")
      .select("archetype, meal_count, include_snack, carb_cycling, rationale, macros, meals")
      .eq("athlete_id", athleteId)
      .eq("log_date", todayKey)
      .maybeSingle(),
    supabase
      .from("daily_macros")
      .select("log_date, calories, protein_g, carbs_g, fat_g")
      .eq("athlete_id", athleteId)
      .eq("group_id", groupId)
      .not("calories", "is", null)
      .order("log_date", { ascending: true }),
    supabase
      .from("wellness_checkins")
      .select("sleep_quality, soreness, energy")
      .eq("athlete_id", athleteId)
      .eq("group_id", groupId)
      .gte("log_date", weekStartKey),
    supabase
      .from("nutrition_checkins")
      .select("phase, consecutive_surplus_spikes, dietary_restrictions, adjustment_pct, new_calories, created_at")
      .eq("athlete_id", athleteId)
      .eq("group_id", groupId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("nutrition_checkin_suggestions")
      .select(
        "id, kind, below_floor, phase, prev_weight_lbs, curr_weight_lbs, current_calories, adherence_days, recovery_rating, consecutive_surplus_spikes, new_calories, rationale, protein_g, carbs_g, fat_g, adjustment_pct, generated_at"
      )
      .eq("athlete_id", athleteId)
      .eq("group_id", groupId)
      .eq("status", "pending")
      .order("generated_at", { ascending: false }),
    // The 7-day food view counts the days they logged (the check-in's default and the protein check): history brought in from another app is not logging.
    supabase
      .from("food_log_entries")
      .select("log_date, meal_slot, status, description, calories, protein_g, carbs_g, fat_g")
      .eq("athlete_id", athleteId)
      .gte("log_date", weekStartKey)
      .lte("log_date", todayKey)
      .or(NOT_IMPORTED),
    // Meal plans assigned in the last 7 days: a day's target is the client's own target, else the plan assigned to it, else the standing target (the order the client sees).
    supabase.from("meal_plans").select("log_date, macros, meals").eq("athlete_id", athleteId).gte("log_date", weekStartKey).lte("log_date", todayKey),
    // The client's food preferences and protein rules (one row per CLIENT; a missing row, or a database without the table yet, is the defaults).
    supabase.from("client_nutrition_preferences").select("*").eq("athlete_id", athleteId).maybeSingle(),
    // The plans assigned for the next two weeks, checked again against those preferences (an allergy added after a plan was assigned).
    supabase.from("meal_plans").select("log_date, meals").eq("athlete_id", athleteId).gte("log_date", todayKey).lte("log_date", addDaysToKey(todayKey, 13)).order("log_date", { ascending: true }),
    // A real client-safety input: the check-in engine floors an injured client's calories at maintenance whatever the phase.
    supabase.from("athlete_injury_status").select("is_injured, surplus_pct").eq("athlete_id", athleteId).maybeSingle(),
    supabase.from("athlete_profile_details").select("*").eq("athlete_id", athleteId).maybeSingle(),
    supabase.from("client_intake").select("date_of_birth").eq("athlete_id", athleteId).maybeSingle(),
    supabase.from("nutrition_phases").select("phase, started_at").eq("athlete_id", athleteId).eq("group_id", groupId).maybeSingle(),
    // The phase of record (coach-only) and the goals the client and coach have agreed or proposed.
    supabase.from("client_phase_plans").select("*").eq("athlete_id", athleteId).eq("group_id", groupId).maybeSingle(),
    supabase.from("client_goals").select("goal_type, status, nutrition_phase, created_at").eq("athlete_id", athleteId).eq("group_id", groupId),
  ]);
  // What the client answered to "are you happy with your meal plan?" after a new target (newest first; a failed read is no answers, never a failed page).
  const { data: answerRows, error: answersError } = await supabase
    .from("client_nutrition_feedback")
    .select("id, target_effective_from, happy, change_text, requests_text, boring, status, created_at")
    .eq("athlete_id", athleteId)
    .eq("group_id", groupId)
    .order("created_at", { ascending: false })
    .limit(10);
  if (answersError) console.error("[client-nutrition] could not read the client's answers:", answersError.message);
  const answers: RecalcAnswer[] = (answerRows ?? []).map((r) => ({
    id: r.id as string,
    happy: !!r.happy,
    changeText: (r.change_text as string | null) ?? "",
    requestsText: (r.requests_text as string | null) ?? "",
    boring: !!r.boring,
    status: r.status === "handled" ? "handled" : "new",
    targetEffectiveFrom: r.target_effective_from as string,
    createdAt: r.created_at as string,
  }));
  // When the client asked for a different meal plan ("Not feeling it?"): the latest tries, newest first. A failed read (or a database without the table yet) is no tries, never a failed page.
  const { data: tryRows, error: triesError } = await supabase
    .from("meal_plan_tries")
    .select("id, try_number, note, summary, dates, requested_at, restored_at, source, previous_plan")
    .eq("athlete_id", athleteId)
    .eq("group_id", groupId)
    .order("requested_at", { ascending: false })
    .limit(6);
  if (triesError) console.error("[client-nutrition] could not read the plan tries:", triesError.message);
  const planTries: PlanTryView[] = triesError
    ? []
    : (tryRows ?? []).map((r) => ({
        id: r.id as string,
        tryNumber: Number(r.try_number),
        note: (r.note as string | null) ?? "",
        summary: (r.summary as string | null) ?? "",
        dates: (r.dates as string[] | null) ?? [],
        requestedAt: r.requested_at as string,
        restored: !!r.restored_at,
        source: r.source === "allergy" ? ("allergy" as const) : ("client" as const),
        // The meals they had before this change, each once, so one can be starred.
        previousMeals: choicesOfSnapshots((r as { previous_plan?: unknown }).previous_plan),
      }));
  // The target in force today as whole numbers, when all four are set (scaling a plan needs every one).
  const scaleTarget =
    standingTarget && standingTarget.calories != null && standingTarget.protein_g != null && standingTarget.carbs_g != null && standingTarget.fat_g != null
      ? { calories: Math.round(standingTarget.calories), protein: Math.round(standingTarget.protein_g), carbs: Math.round(standingTarget.carbs_g), fats: Math.round(standingTarget.fat_g) }
      : null;
  const bodyProfile = rowToBodyProfile(bodyDetails as Record<string, unknown> | null, intakeDob as Record<string, unknown> | null);
  const phasePlan = rowToPhasePlan(phasePlanRow as Record<string, unknown> | null);

  // A client with no row simply has no saved rules. A row that could not be READ is different: the planner builds nothing then (it would be made without their allergies).
  if (prefsReadError) console.error("[client-nutrition] could not read food rules:", prefsReadError.message);
  const prefs = rowToPreferences(prefsRow as Record<string, unknown> | null);
  // No saved row at all: allergies were never asked (a failed read is a different case, handled above). Until the coach confirms none or enters some, no plan is built.
  const allergiesAsked = !!prefsRow || !!prefsReadError;
  const foodRules = { allergies: prefs.allergies, intolerances: prefs.intolerances, dislikes: prefs.dislikes, dietType: prefs.dietType };
  const rulesText = hasFoodRules(prefs) ? restrictionsTextFromPreferences(prefs) : "";
  let updatedByName: string | null = null;
  if (prefs.updatedBy) {
    const { data: who } = await supabase.from("profiles").select("full_name").eq("id", prefs.updatedBy).maybeSingle();
    updatedByName = who?.full_name ?? null;
  }
  const flaggedAssigned = hasFoodRules(prefs) ? flaggedDays((upcomingPlanRows ?? []) as { log_date: string; meals: unknown }[], foodRules) : [];
  const weightTrend = computeWeeklyWeightTrend(
    (weightLogs ?? []).map((w) => ({ loggedDate: w.logged_date, weight: w.weight })),
    todayKey
  );

  // ---- Targets: what the client has now, and the soft floor ----
  const explicitRows = (dayRows ?? []).map((r) => ({
    log_date: r.log_date as string,
    calories: r.calories as number,
    protein_g: (r.protein_g as number | null) ?? null,
    carbs_g: (r.carbs_g as number | null) ?? null,
    fat_g: (r.fat_g as number | null) ?? null,
  }));
  const upcomingOverrides = explicitRows.filter((r) => r.log_date >= todayKey).slice(0, 14).map((r) => ({ date: r.log_date, calories: r.calories }));
  const latestExplicit = explicitRows.length > 0 ? explicitRows[explicitRows.length - 1] : null;

  const profileInput = {
    weightLbs: weightLogs?.[0]?.weight ?? null,
    heightCm: bodyProfile.heightCm,
    sex: bodyProfile.sex,
    // One reader for the date of birth: the intake's, else the profile's own.
    dateOfBirth: readDateOfBirth(bodyProfile),
    bodyFatPct: bodyProfile.bodyFatPct,
    todayKey,
    activity: bodyProfile.activity,
  };
  const bmr = estimateBmr(profileInput);
  const maintenanceCalories = estimateMaintenance(profileInput);
  const floor = calorieFloor({ sex: asBiologicalSex(profileInput.sex), bmr });
  // The floor is shown only as a warning; with no sex or no BMR on file it still falls back to the base floor, never silently to nothing.
  const floorCalories = floor;
  const latestWeightDate = (weightLogs?.[0]?.logged_date as string | undefined) ?? null;
  const missingForFloor = [
    ...(profileInput.heightCm == null ? ["height"] : []),
    ...(asBiologicalSex(profileInput.sex) ? [] : ["sex"]),
    ...(profileInput.dateOfBirth ? [] : ["date of birth"]),
    ...(profileInput.weightLbs == null ? ["a weight"] : []),
  ];
  const floorNote = floorBasisNote({ bmr, weightAgeDays: latestWeightDate ? daysBetweenKeys(latestWeightDate, todayKey) : null, missing: missingForFloor, floor });

  // ---- The 7-day food view, against each day's own target (the order the client sees: the day's own target, else its meal plan, else the standing target) ----
  const fullTargetFor = (dateKey: string): DayTargetFull | null => {
    const explicit = explicitRows.find((r) => r.log_date === dateKey);
    const plan = (weekPlanRows ?? []).find((p) => p.log_date === dateKey);
    const resolved = resolveDayMacros(
      explicit ? { calories: explicit.calories, protein_g: explicit.protein_g, carbs_g: explicit.carbs_g, fat_g: explicit.fat_g } : null,
      (plan?.macros ?? null) as Parameters<typeof resolveDayMacros>[1],
      (plan?.meals ?? null) as Parameters<typeof resolveDayMacros>[2],
      standingForDate(standingHistory, dateKey)
    );
    return resolved.target?.calories != null ? { calories: resolved.target.calories, proteinG: resolved.target.proteinG, carbsG: resolved.target.carbsG, fatG: resolved.target.fatG } : null;
  };
  const week = buildFoodWeek({
    entries: (foodRows ?? []) as FoodEntryRow[],
    todayKey,
    targetFor: (dateKey) => {
      const t = fullTargetFor(dateKey);
      return t ? { calories: t.calories, proteinG: t.proteinG } : null;
    },
  });

  // ---- Recovery and adherence defaults for the check-in (the coach can still edit them) ----
  let defaultRecoveryRating: number | null = null;
  if (wellnessRows && wellnessRows.length > 0) {
    const avg =
      wellnessRows.reduce(
        (sum, w) => sum + computeReadinessAverage({ sleepQuality: w.sleep_quality, soreness: w.soreness, energy: w.energy }),
        0
      ) / wellnessRows.length;
    defaultRecoveryRating = Math.min(5, Math.max(1, Math.round(avg)));
  }
  const defaultAdherenceDays = week.loggedDays;

  const isInjured = injuryStatusRow?.is_injured ?? false;
  const injurySurplusPct = injuryStatusRow?.surplus_pct ?? 0;
  const lastCheckin = lastCheckinRow
    ? {
        phase: lastCheckinRow.phase as NutritionPhase,
        consecutiveSurplusSpikes: lastCheckinRow.consecutive_surplus_spikes,
        dietaryRestrictions: lastCheckinRow.dietary_restrictions ?? "",
        adjustmentPct: lastCheckinRow.adjustment_pct,
      }
    : null;

  // ---- Phase tag and whether the trend matches it ----
  const phaseTag = (phaseRow?.phase as MilestonePhaseTag | undefined) ?? null;
  let trendAlignment: { trend: string; aligned: boolean } | null = null;
  if (phaseTag) {
    const calorieSeries = calorieSeriesWithStanding(
      explicitRows.filter((r) => r.log_date >= sixWeeksAgoKey).map((r) => ({ date: r.log_date, value: r.calories })),
      standingHistory,
      "0000-01-01",
      todayKey
    );
    const weightSeries = (weightLogs ?? [])
      .filter((w) => (w.logged_date as string) >= sixWeeksAgoKey)
      .map((w) => ({ date: w.logged_date as string, value: w.weight as number }));
    const classification = classifyNutritionTrend(calorieSeries, weightSeries, new Date());
    if (classification) trendAlignment = { trend: classification.trend, aligned: isTrendAligned(classification, phaseTag) };
  }

  // ---- The spotter's plain-language findings (no AI) ----
  const findings: NutritionSpotterFinding[] = [];
  const stale = existingPlan && lastCheckinRow ? detectStaleMealPlan(existingPlan.macros as any, lastCheckinRow.new_calories) : null;
  if (stale?.isStale && stale.planCalories !== null) {
    const direction = stale.targetCalories > stale.planCalories ? "higher" : "lower";
    findings.push({
      id: "stale-plan",
      message: `Today's saved meal plan targets ${stale.planCalories} kcal, but the most recent check-in set ${stale.targetCalories} kcal, ${stale.diffKcal} kcal ${direction} than the plan. Worth regenerating the plan to match, or confirming this gap is intentional.`,
    });
  }
  const planMacros = existingPlan?.macros as { daily?: unknown; train?: unknown; rest?: unknown } | undefined;
  const planMeals = existingPlan?.meals as { daily?: unknown[]; train?: unknown[]; rest?: unknown[] } | undefined;
  if (planMacros && planMeals) {
    const buckets: { key: "daily" | "train" | "rest"; label: string }[] = planMacros.daily
      ? [{ key: "daily", label: "day" }]
      : [
          { key: "train", label: "training day" },
          { key: "rest", label: "rest day" },
        ];
    for (const b of buckets) {
      const bucketMacros = (planMacros as any)[b.key];
      const bucketMeals = (planMeals as any)[b.key];
      if (!bucketMacros || !Array.isArray(bucketMeals) || bucketMeals.length === 0) continue;
      const result = detectMacroSumMismatch(bucketMeals, bucketMacros);
      if (result.isMismatched) {
        findings.push({
          id: `macro-sum-${b.key}`,
          message: `Today's ${b.label} meals sum to ${result.summedProtein}g protein / ${result.summedCarbs}g carbs / ${result.summedFat}g fat, but the plan's own target is ${result.targetProtein}g / ${result.targetCarbs}g / ${result.targetFat}g. Worth checking what changed.`,
        });
      }
    }
    if (hasFoodRules(prefs)) {
      for (const f of checkPlanAgainstPreferences(existingPlan?.meals as Record<string, never[]> | null, foodRules).slice(0, 5)) {
        findings.push({ id: `pref-${f.bucket}-${f.mealId}-${f.choiceIndex}`, message: `Today's plan: ${describeFlagged(f)}. ${f.safety ? "The client does not see it." : ""}`.trim() });
      }
    } else if (lastCheckinRow?.dietary_restrictions) {
      const all = [...(planMeals.daily ?? []), ...(planMeals.train ?? []), ...(planMeals.rest ?? [])] as any[];
      for (const slip of detectRestrictedIngredientSlips(all, lastCheckinRow.dietary_restrictions)) {
        findings.push({
          id: `restricted-${slip.mealId}-${slip.matchedRestriction}`,
          message: `${slip.recipeName ?? slip.mealTitle} may contain "${slip.matchedRestriction}", flagged as a dietary restriction for this client.`,
        });
      }
    }
  }
  const proteinByDay = week.days.filter((d) => d.logged).map((d) => d.proteinG);
  const proteinGrams = weightLogs?.[0]?.weight ? proteinGramsForWeight(prefs, weightLogs[0].weight) : { targetG: 0, floorG: 0 };
  const proteinTooLow = detectProteinTooLow(proteinByDay, proteinGrams.targetG, proteinGrams.floorG);
  if (proteinTooLow.isLow) {
    findings.push({
      id: "protein-too-low",
      message: `Logged protein has averaged ${proteinTooLow.avgLoggedProtein}g/day over the last ${proteinTooLow.daysWithData} logged days. That is below their protein floor of ${proteinTooLow.floorProtein}g (the target is ${proteinTooLow.targetProtein}g): ${proteinTooLow.daysBelowTarget} of ${proteinTooLow.daysWithData} days were under the floor.`,
    });
  }
  if (detectInjuredActiveDeficit(isInjured, lastCheckinRow?.phase ?? null).isFlagged) {
    findings.push({
      id: "injured-active-deficit",
      message: "Marked as currently injured, but their most recent check-in still has them in a fat-loss phase. Run a new check-in to apply the maintenance floor, or confirm this is intentional.",
    });
  }

  const pendingSuggestions = (pendingSuggestionRows ?? []).map((s) => ({
    id: s.id,
    kind: (s.kind === "baseline" ? "baseline" : "weekly") as "weekly" | "baseline",
    belowFloor: !!s.below_floor,
    phase: s.phase,
    prevWeightLbs: s.prev_weight_lbs,
    currWeightLbs: s.curr_weight_lbs,
    currentCalories: s.current_calories,
    adherenceDays: s.adherence_days,
    recoveryRating: s.recovery_rating,
    consecutiveSurplusSpikes: s.consecutive_surplus_spikes,
    newCalories: s.new_calories,
    rationale: s.rationale,
    proteinG: s.protein_g,
    carbsG: s.carbs_g,
    fatG: s.fat_g,
    adjustmentPct: s.adjustment_pct,
    generatedAt: s.generated_at,
  }));

  const currentCalories = standingTarget?.calories ?? latestExplicit?.calories ?? null;

  // The phase of record (the saved plan, else the latest check-in's phase, else the milestone tag), and the starting target the calculator would suggest for a client with
  // no target yet. The baseline's phase comes from the saved plan, else the goal they and their coach agreed (or proposed), else maintenance.
  const derivedPhase = phasePlan ? null : resolvePhaseOfRecord({ plan: null, latestCheckinPhase: lastCheckinRow?.phase ?? null, milestoneTag: phaseTag });
  const chosenBaseline = chooseBaselinePhase(phasePlan, (goalRows ?? []) as { goal_type: string; status: string; nutrition_phase?: string | null; created_at?: string | null }[]);
  const baselinePhase = chosenBaseline.phase;
  const baselinePhaseNote = chosenBaseline.note;
  const baselineOutcome = computeBaseline({
    weightLbs: weightLogs?.[0]?.weight != null ? Number(weightLogs[0].weight) : null,
    heightCm: bodyProfile.heightCm,
    sex: bodyProfile.sex,
    dateOfBirth: readDateOfBirth(bodyProfile),
    bodyFatPct: bodyProfile.bodyFatPct,
    activity: bodyProfile.activity,
    phase: baselinePhase,
    todayKey,
    proteinGPerLb: prefs.proteinGPerLb,
    carbSplit: prefs.carbSplit,
    dietType: prefs.dietType,
  });
  const baselineArchetype = prefs.dietType === "keto" ? "keto" : prefs.dietType === "carnivore" ? "carnivore" : "standard";
  const ageYears = readDateOfBirth(bodyProfile) ? ageOnDate(readDateOfBirth(bodyProfile) as string, todayKey) : null;
  // No birthday on file but a coach confirmed 18 or older (step 230): an adult, so no "age unknown" line.
  const confirmedAdult = ageYears == null && (await loadConfirmedAdults(supabase, [athleteId])).has(athleteId);
  const minorLine = minorSafetyLine({ ageYears, phase: phasePlan?.phase ?? derivedPhase?.phase ?? milestoneTagToNutritionPhase(phaseTag), clientName: firstName, confirmedAdult });
  const dobLabel = readDateOfBirth(bodyProfile) ? shortDateLabel(readDateOfBirth(bodyProfile) as string) : null;
  // The day-by-day library planner keeps diet wording off a youth plan (Ron, Dec 6): under 18, or no date on file and not confirmed 18 or older; the coach's own food with no
  // date is an adult. A read that failed is youth. Wording only: the targets above do not use it. Read as the week planner reads it (lib/meal-youth-server.ts).
  const youthWording = await coachMealYouthWording(coachId, athleteId);
  // The weeks the coach can take back ("Remove this week"): the current Sunday-to-Saturday week (what "Build one day" writes) and the AI planner's coming week, once when
  // they are the same; read through the coach's own session, so every save's page refresh updates them. Only today and later: a day that has passed is never removed.
  const savedWeekList = await savedWeeks(supabase, athleteId, groupId, [getWeekDates(todayKey)[0], weekStartFor(todayKey)], todayKey);

  // The phase review: on the review date the coach sees what actually happened over the phase. It only raises a prompt; nothing changes until the coach picks a choice.
  let reviewCard: PhaseReviewCardProps | null = null;
  if (phasePlan && reviewIsDue(phasePlan, todayKey)) {
    const lastReviewedOn = phasePlan.lastReviewedAt ? phasePlan.lastReviewedAt.slice(0, 10) : null;
    const windowStart = reviewWindowStart(phasePlan.startedOn, lastReviewedOn, todayKey);
    const { data: loggedRows } = await supabase.from("food_log_entries").select("log_date").eq("athlete_id", athleteId).neq("status", "skipped").gte("log_date", windowStart).lte("log_date", todayKey).or(NOT_IMPORTED);
    const review = buildPhaseReview({
      phase: phasePlan.phase,
      startedOn: phasePlan.startedOn,
      lastReviewedOn,
      todayKey,
      weights: (weightLogs ?? []).map((w) => ({ loggedDate: w.logged_date as string, weight: Number(w.weight) })),
      daysLogged: new Set((loggedRows ?? []).map((r) => r.log_date as string)).size,
      calories: currentCalories,
      floorCalories,
    });
    const next = phasePlan.plannedNextPhase;
    const assessment = next ? pathAssessment({ review, target: next, bodyFatPct: bodyProfile.bodyFatPct, sex: asBiologicalSex(bodyProfile.sex) }) : null;
    const facts = factsFromReview(review, firstName, bodyProfile.weightUnit);
    reviewCard = {
      athleteId,
      groupId,
      coachId,
      clientFirst: firstName,
      todayKey,
      phase: phasePlan.phase,
      plan: phasePlan,
      headline: `Review ${phasePlan.reviewOn && phasePlan.reviewOn < todayKey ? "was due" : "is due"} ${shortDateLabel(phasePlan.reviewOn as string)}`,
      results: resultLines(review, bodyProfile.weightUnit),
      verdictLine: verdictLine(review, firstName),
      verdict: review.verdict,
      next,
      stance: assessment?.stance ?? null,
      stanceLine: assessment && next ? stanceLine(assessment, phasePlan.phase, next) : null,
      factors: assessment?.factors ?? [],
      // The starting target for the NEXT phase, worked out the way the Starting target card does it, so moving can prepare it for the coach to review.
      nextBaseline: (() => {
        if (!next || next === phasePlan.phase) return null;
        const outcome = computeBaseline({
          weightLbs: weightLogs?.[0]?.weight != null ? Number(weightLogs[0].weight) : null,
          heightCm: bodyProfile.heightCm,
          sex: bodyProfile.sex,
          dateOfBirth: readDateOfBirth(bodyProfile),
          bodyFatPct: bodyProfile.bodyFatPct,
          activity: bodyProfile.activity,
          phase: next,
          todayKey,
          proteinGPerLb: prefs.proteinGPerLb,
          carbSplit: prefs.carbSplit,
          dietType: prefs.dietType,
        });
        return outcome.ok ? outcome : null;
      })(),
      nextArchetype: baselineArchetype,
      pendingBaselinePhase: (pendingSuggestions.find((x) => x.kind === "baseline")?.phase as NutritionPhase | undefined) ?? null,
      drafts: draftsFor(review, facts, assessment?.stance ?? null, next),
    };
  }

  // ---- This week at a glance (the top of the page) ----
  const glance = glanceDays(week, fullTargetFor);
  const nutrientData = await nutrientReads;
  const recall = await recallRead;
  const foodCheckin = await checkinRead;
  const nutrientsByDay: Record<string, NutrientBar[]> = {};
  if (nutrientData) {
    const [{ entries }, { age, sex }] = nutrientData;
    for (const d of glance) if (d.logged) nutrientsByDay[d.dateKey] = dayNutrientBars(entries, d.dateKey, age, sex);
  }
  const burnResult = nutrientData
    ? estimateRealMaintenance({
        weights: (weightLogs ?? []).map((w) => ({ date: w.logged_date as string, weight: Number(w.weight) })),
        eatenDays: dailyCaloriesFromLog(nutrientData[0].entries.map((e) => ({ log_date: e.logDate, status: e.status, calories: e.calories }))),
        todayKey,
        calorieFloor: floorCalories,
      })
    : null;
  const burn = burnResult?.ready ? { calories: burnResult.maintenance, sentence: maintenanceSentenceFor(burnResult, firstName) } : null;

  // ---- The weekly check-in: when the next one runs and what the last one did ----
  const countdown = checkinCountdown(todayKey);
  const weeklyWaiting = pendingSuggestions.some((p) => p.kind === "weekly");
  const lastCheckinLine = lastCheckinRow
    ? `Last check-in ${shortDateLabel(String(lastCheckinRow.created_at ?? "").slice(0, 10))}${lastCheckinRow.new_calories != null ? `: ${Number(lastCheckinRow.new_calories).toLocaleString("en-US")} kcal` : ""}.`
    : "No check-in yet.";

  // Meals an automatic allergy rebuild could not fill (nothing safe in the library, and no AI option): the client sees "your coach will update this"; the coach is asked here.
  const allergyDates = new Set(planTries.filter((t) => t.source === "allergy").flatMap((t) => t.dates));
  const rebuiltEmpty = emptyMealsOf(((upcomingPlanRows ?? []) as { log_date: string; meals: unknown }[]).filter((r) => allergyDates.has(r.log_date)));

  // The Details line under Targets says when something there needs a look (the phase review). The Spotter's findings are in This week.
  const detailsFlags = reviewCard ? ["Phase review due"] : [];
  const mealPlanNeedsLook = flaggedAssigned.length > 0 || rebuiltEmpty.length > 0;

  return (
    <div className="space-y-6">
      <div className={variant === "hub" ? "sticky top-0 z-10 bg-graphite/95 backdrop-blur border-b border-steel/20 -mx-1 px-1 pb-3 pt-1" : "border-b border-steel/20 pb-3"}>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="font-display font-bold text-2xl uppercase leading-none">{clientName}</h2>
          {standingTarget?.calories != null || standingTarget?.protein_g != null ? (
            // Calories and protein lead; carbs and fat follow when they are set.
            <p className="font-body text-sm text-chalk [font-variant-numeric:tabular-nums]" data-header-target>
              {standingTarget?.calories != null ? `${standingTarget.calories.toLocaleString("en-US")} kcal` : "– kcal"}
              {standingTarget?.protein_g != null ? ` · ${standingTarget.protein_g} g protein` : ""}
              {standingTarget?.carbs_g != null || standingTarget?.fat_g != null ? (
                <span className="text-xs text-steel">
                  {standingTarget?.carbs_g != null ? ` · ${standingTarget.carbs_g} g carbs` : ""}
                  {standingTarget?.fat_g != null ? ` · ${standingTarget.fat_g} g fat` : ""}
                </span>
              ) : null}
            </p>
          ) : (
            <p className="font-body text-sm text-steel">No standing target yet</p>
          )}
          {phaseTag && (
            <span className="font-body text-xs text-rust-ink border border-rust/40 px-2 py-0.5">Phase: {PHASE_TAG_LABEL[phaseTag]}</span>
          )}
          {pendingSuggestions.length > 0 && (
            <a href="#targets" className="inline-flex items-center min-h-11 font-body text-xs text-chalk">
              <span className="bg-rust px-2 py-0.5">{pendingSuggestions.length === 1 ? "Suggestion waiting" : `${pendingSuggestions.length} suggestions waiting`}</span>
            </a>
          )}
          {variant === "profile" && (
            <Link href={`/groups/${groupId}/nutrition?athleteId=${athleteId}`} className="inline-flex items-center min-h-11 font-body text-xs text-rust-ink ml-auto">
              Open in Nutrition &rarr;
            </Link>
          )}
        </div>
        <div className="mt-1.5">
          <CalorieFloorWarning calories={currentCalories} floor={floorCalories} who={firstName} note={floorNote} />
          {minorLine && (
            <p className="font-body text-xs text-rust-ink mt-1" role="note">
              {minorLine}
            </p>
          )}
        </div>
        <nav aria-label="Nutrition sections" className="mt-1 flex flex-wrap gap-x-4 font-body text-xs text-steel">
          <a href="#this-week" className="inline-flex items-center min-h-11 hover:text-chalk">This week</a>
          <a href="#targets" className="inline-flex items-center min-h-11 hover:text-chalk">Targets</a>
          <a href="#meal-plan" className="inline-flex items-center min-h-11 hover:text-chalk">Meal plan</a>
          <a href="#about" className="inline-flex items-center min-h-11 hover:text-chalk">About</a>
        </nav>
      </div>

      {/* Four folding sections, in the order a coach checks them (Ron, Nov 19 revamp): This week, Targets, Meal plan, About. */}
      <div>
        <FoldSection
          id="this-week"
          title="This week"
          note="What they ate against each day's target. Tap a day for what they logged and its vitamins and minerals."
          flag={findings.length > 0 ? (findings.length === 1 ? "1 thing to look at" : `${findings.length} things to look at`) : null}
          defaultOpen
        >
          <NutritionGlance
            days={glance}
            average={weekAverage(glance)}
            rangeLabel={`${shortDateLabel(weekStartKey)} – ${shortDateLabel(todayKey)}`}
            nutrientsByDay={nutrientsByDay}
            weight={weightSeries((weightLogs ?? []) as { logged_date: string; weight: number }[], todayKey)}
            weightUnit={bodyProfile.weightUnit}
            burn={burn}
            clientName={firstName}
          />
          {week.loggedDays === 0 && <FoodRecallNote recall={recall} firstName={firstName} />}

          <div id="check-in" className="scroll-mt-24">
            <h3 className="font-display font-bold text-lg uppercase leading-none mb-2">Weekly check-in</h3>
            <div className="border border-steel/20">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
                <p className="font-body text-sm text-chalk" data-checkin-countdown>
                  {weeklyWaiting ? "Check-in done: its suggestion is waiting in Targets" : countdown.label}
                </p>
                <p className="font-body text-xs text-steel">{lastCheckinLine}</p>
              </div>
              <details className="border-t border-steel/15">
                <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden min-h-[44px] flex items-center px-4 font-body text-sm text-rust-ink">Run a check-in now</summary>
                <div className="px-4 pb-4 pt-2 border-t border-steel/15">
                  <WeeklyCheckinPanel
                    athleteId={athleteId}
                    groupId={groupId}
                    weekAvgWeight={weightTrend.currentAvg}
                    lastWeekAvgWeight={weightTrend.previousAvg}
                    // The most recently set number: the standing target if it was saved after the last per-day row, otherwise that row.
                    defaultCurrentCalories={
                      standingTarget?.calories != null && (!latestExplicit || standingTarget.effective_from > latestExplicit.log_date)
                        ? standingTarget.calories
                        : latestExplicit?.calories ?? standingTarget?.calories ?? null
                    }
                    defaultRecoveryRating={defaultRecoveryRating}
                    defaultAdherenceDays={defaultAdherenceDays}
                    lastCheckin={lastCheckin}
                    isInjured={isInjured}
                    maintenanceCalories={maintenanceCalories}
                    injurySurplusPct={injurySurplusPct}
                    defaultPhase={phasePlan?.phase ?? derivedPhase?.phase ?? milestoneTagToNutritionPhase(phaseTag)}
                    todayKey={todayKey}
                    floorCalories={floorCalories}
                    floorNote={floorNote}
                    clientName={firstName}
                    proteinGPerLb={prefs.proteinGPerLb}
                    defaultDietaryRestrictions={rulesText}
                    weightUnit={bodyProfile.weightUnit}
                    ageYears={ageYears}
                  />
                </div>
              </details>
            </div>
          </div>

          {answers.length > 0 && (
            <div id="answers" className="scroll-mt-24">
              <h3 className="font-display font-bold text-lg uppercase leading-none mb-2">{firstName}&apos;s answers</h3>
              <ClientAnswersPanel
                athleteId={athleteId}
                clientName={firstName}
                answers={answers}
                variety={prefs.variety}
                currentTarget={scaleTarget}
                todayKey={todayKey}
                metric={bodyProfile.weightUnit === "kg"}
              />
            </div>
          )}

          <NutritionSpotterPanel findings={findings} />
          {foodCheckin && <FoodCheckinPanel checkin={foodCheckin} groupId={groupId} athleteId={athleteId} clientFirstName={firstName} />}
        </FoldSection>

        <FoldSection
          id="targets"
          title="Targets"
          note="Calories and protein first; carbs and fat if you want them. Calculate targets works them out from their numbers."
          flag={pendingSuggestions.length > 0 ? (pendingSuggestions.length === 1 ? "Suggestion waiting" : `${pendingSuggestions.length} suggestions waiting`) : null}
          defaultOpen={pendingSuggestions.length > 0 || standingTarget?.calories == null}
        >
          <TargetsCard
            suggestion={
              <>
                <BaselinePrompt
                  athleteId={athleteId}
                  groupId={groupId}
                  clientName={firstName}
                  outcome={baselineOutcome}
                  phaseNote={baselinePhaseNote}
                  archetype={baselineArchetype}
                  hasStanding={standingTarget?.calories != null}
                  hasPendingBaseline={pendingSuggestions.some((p) => p.kind === "baseline")}
                />
                <NutritionCheckinSuggestionsList
                  athleteId={athleteId}
                  groupId={groupId}
                  initialSuggestions={pendingSuggestions}
                  todayKey={todayKey}
                  floorCalories={floorCalories}
                  floorNote={floorNote}
                  clientName={firstName}
                  ageKnown={ageYears != null || confirmedAdult}
                />
              </>
            }
            standing={
              <StandingMacroTargetCard
                athleteId={athleteId}
                groupId={groupId}
                initial={
                  standingTarget
                    ? { calories: standingTarget.calories, proteinG: standingTarget.protein_g, carbsG: standingTarget.carbs_g, fatG: standingTarget.fat_g }
                    : null
                }
                latestExplicit={latestExplicit ? { date: latestExplicit.log_date, calories: latestExplicit.calories } : null}
                upcomingOverrides={upcomingOverrides}
                calendarHref={`/groups/${groupId}/athletes/${athleteId}/calendar`}
                floorCalories={floorCalories}
                floorNote={floorNote}
                clientName={firstName}
                todayKey={todayKey}
                scheduled={scheduledTargets}
                setByClient={standingTarget?.set_by === "self"}
                calculator={{
                  initialWeight: weightLogs?.[0]?.weight != null ? Number(weightLogs[0].weight) : null,
                  initialGoal: phasePlan?.phase ?? derivedPhase?.phase ?? milestoneTagToNutritionPhase(phaseTag),
                  weightUnit: bodyProfile.weightUnit,
                  initialActivity: bodyProfile.activity,
                }}
              />
            }
            phase={
              <div>
                <PhaseOfRecordCard
                  athleteId={athleteId}
                  groupId={groupId}
                  coachId={coachId}
                  clientName={firstName}
                  plan={phasePlan}
                  derived={derivedPhase && derivedPhase.source !== "plan" ? { phase: derivedPhase.phase, source: derivedPhase.source } : null}
                  todayKey={todayKey}
                />
                {trendAlignment && (
                  <p className={`font-body text-xs mt-2 ${trendAlignment.aligned ? "text-positive" : "text-rust-ink"}`}>
                    {trendAlignment.aligned
                      ? "✓ Trending as expected for this phase"
                      : `⚠ Trend reads as "${trendAlignment.trend.replace("_", " ")}", which doesn't match the tagged goal yet. Worth a look.`}
                  </p>
                )}
              </div>
            }
            detailsFlags={detailsFlags}
            details={
              <>
                {reviewCard && <PhaseReviewCard {...reviewCard} />}
                <div className="space-y-3">
                  <FoodTrackingSwitch athleteId={athleteId} groupId={groupId} clientName={clientName} />
                  <MacrosOffSwitch athleteId={athleteId} groupId={groupId} clientName={clientName} />
                  <AutoSuggestOffSwitch athleteId={athleteId} groupId={groupId} clientName={clientName} />
                  <FoodCheckinsSwitch athleteId={athleteId} groupId={groupId} clientName={clientName} />
                </div>
                <BodyProfileEditor
                  athleteId={athleteId}
                  groupId={groupId}
                  clientName={firstName}
                  initial={{ heightCm: bodyProfile.heightCm, sex: bodyProfile.sex, bodyFatPct: bodyProfile.bodyFatPct, activity: bodyProfile.activity, weightUnit: bodyProfile.weightUnit }}
                  dateOfBirthLabel={dobLabel}
                  latestWeightLbs={weightLogs?.[0]?.weight != null ? Number(weightLogs[0].weight) : null}
                  latestWeightDate={latestWeightDate}
                />
              </>
            }
          />
        </FoldSection>

        <FoldSection id="meal-plan" title="Meal plan" note="Built from the standing target: a whole week with the AI, or one day with three options for every meal; star one to keep it in Favorite meals." flag={mealPlanNeedsLook ? "Needs a look" : null}>
          <div>
            {flaggedAssigned.length > 0 && (
              <div role="status" className="mb-4 border border-amber-400/40 bg-amber-400/5 p-3 space-y-1.5">
                <p className="font-body text-sm text-amber-400 font-medium">
                  {firstName}&apos;s food preferences conflict with {flaggedAssigned.length === 1 ? "an assigned day" : `${flaggedAssigned.length} assigned days`}. They don&apos;t see the flagged options; build a new plan for these days.
                </p>
                {flaggedAssigned.slice(0, 4).map((d) => (
                  <p key={d.date} className="font-body text-xs text-chalk">
                    <span className="text-steel">{shortDateLabel(d.date)}:</span> {d.flagged.slice(0, 2).map(describeFlagged).join("; ")}
                    {d.flagged.length > 2 ? ` (and ${d.flagged.length - 2} more)` : ""}
                  </p>
                ))}
                {flaggedAssigned.length > 4 && <p className="font-body text-xs text-steel">…and {flaggedAssigned.length - 4} more days.</p>}
              </div>
            )}
            {rebuiltEmpty.length > 0 && (
              <div role="status" className="mb-4 border border-amber-400/40 bg-amber-400/5 p-3 space-y-1" data-rebuilt-empty>
                <p className="font-body text-sm text-amber-400 font-medium">
                  {rebuiltEmpty.length === 1 ? "1 meal" : `${rebuiltEmpty.length} meals`} had no safe option after {firstName}&apos;s allergy update. {firstName} sees &ldquo;your coach will update this&rdquo;; build {rebuiltEmpty.length === 1 ? "it" : "them"} below.
                </p>
                <p className="font-body text-xs text-chalk">{rebuiltEmpty.slice(0, 6).map((m) => `${shortDateLabel(m.log_date)}: ${m.title}`).join("; ")}{rebuiltEmpty.length > 6 ? "; and more" : ""}</p>
              </div>
            )}
            <NutritionTools
              athleteId={athleteId}
              groupId={groupId}
              date={todayKey}
              latestBodyWeight={weightLogs?.[0]?.weight ?? null}
              existingPlan={existingPlan ?? null}
              target={standingTarget ? { calories: standingTarget.calories, protein: standingTarget.protein_g, carbs: standingTarget.carbs_g, fats: standingTarget.fat_g } : null}
              weekTarget={plannerWeek.target ? { calories: plannerWeek.target.calories, protein: plannerWeek.target.protein_g, carbs: plannerWeek.target.carbs_g, fats: plannerWeek.target.fat_g } : null}
              weekTargetChangeOn={plannerWeek.changeOn}
              defaultDietaryRestrictions={rulesText || (lastCheckin?.dietaryRestrictions ?? null)}
              proteinGPerLb={prefs.proteinGPerLb}
              foodRules={foodRules}
              rulesReadable={!prefsReadError}
              allergiesAsked={allergiesAsked}
              clientName={clientName}
              plannerPrefs={{ likes: prefs.likes, dislikes: prefs.dislikes, allergies: prefs.allergies, intolerances: prefs.intolerances, dietType: prefs.dietType, mealsPerDay: prefs.mealsPerDay, includeSnack: prefs.includeSnack, notes: prefs.notes }}
              metric={bodyProfile.weightUnit === "kg"}
              trainingWeekdays={trainingWeekdays}
              youthWording={youthWording}
              savedWeeks={savedWeekList}
            />
          </div>
          {planTries.length > 0 && (
            <div>
              <h3 className="font-display font-bold text-lg uppercase leading-none mb-2">Past tries</h3>
              <PlanTriesPanel clientName={firstName} tries={planTries} athleteId={athleteId} />
            </div>
          )}
          <div>
            <h3 id="grocery-list" className="font-display font-bold text-lg uppercase leading-none mb-2 scroll-mt-24">Shopping list</h3>
            <GroceryListSection athleteId={athleteId} todayKey={todayKey} clientName={firstName} metric={bodyProfile.weightUnit === "kg"} />
          </div>
        </FoldSection>

        <FoldSection id="about" title="About" note={`${firstName}'s allergies, foods they avoid, diet and protein rules.`} flag={allergiesAsked ? null : "Allergies not answered"}>
          <ClientAnswersSection
            athleteId={athleteId}
            prefs={prefs}
            answered={!!prefsRow}
            weightLbs={weightLogs?.[0]?.weight ?? null}
            updatedByName={updatedByName}
            updatedAtLabel={prefs.updatedAt ? shortDateLabel(prefs.updatedAt.slice(0, 10)) : null}
            clientName={firstName}
            checkinRestrictions={lastCheckinRow?.dietary_restrictions?.trim() || null}
          />
        </FoldSection>
      </div>
    </div>
  );
}
