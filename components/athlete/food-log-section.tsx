"use client";

import { useState } from "react";
import type { GeneratedMeal } from "@/lib/meal-engine";
import { MealCheckoffList, type FoodLogEntry } from "./meal-checkoff-list";
import { ClientMealPlan } from "./client-meal-plan";
import type { DayTargetSources, DayType } from "@/lib/client-meal-view";
import { MealPlanRetryBox } from "./meal-plan-retry-box";
import type { RetryState } from "@/lib/meal-plan-retry";
import type { MealEntryPayload } from "@/lib/meal-plan-assignment";
import { QuickLogFoodButton } from "./quick-log-food-button";
import { BarcodeScanButton } from "./barcode-scan-button";
import { PhotoLogFoodButton } from "./photo-log-food-button";
import { FoodSearchLog } from "./food-search-log";
import { FoodLogEntries } from "./food-log-entries";
import { MyFoodsPanel } from "./my-foods-panel";
import { FavoriteFoodChips } from "./favorite-food-chips";
import { RecentFoodChips } from "./recent-food-chips";
import { withJustLogged, type RecentFoodLogOption } from "@/lib/recent-food-logs";
import { LogNutrients } from "@/components/nutrition/log-nutrients";
import type { DayTotals, LoggedEntry } from "@/lib/nutrient-day";
import type { PlanEstimate } from "@/lib/nutrient-view";
import type { Sex } from "@/lib/dri-data";
import { COACH_CAN_SEE_LINE, hasTarget, noTargetLine, sumLoggedFood, type DayTargetLike } from "@/lib/nutrition-tracking";
import { NutritionTotalsCard } from "./nutrition-totals-card";
import { CopyYesterdayButton } from "./copy-yesterday-button";

// Wires the checkoff list + quick-log entry point + a running "logged so
// far today" total into one section for the athlete's Nutrition page
// (calorie_tracking_ux_research_and_plan.md, V1 — the app's first real
// food-logging UI).
// On a phone (FIX_NUTRITION_PHONE item 2): what is logged so far, the plan, one-tap Favorites and Recent, then every way to log (search first), what was logged, and the vitamins
// and minerals last, so Search foods and "I ate this" are on the first screen. `logDate` is the day shown (the day switcher above picks it); everything here is for that day.
export function FoodLogSection({
  athleteId,
  groupId,
  logDate,
  meals,
  initialEntries,
  recents,
  plan,
  planTargetSources = null,
  target,
  coachProgramming = true,
  nutrients,
  planRetry = null,
  selfCoached = false,
  totalsTitle = "Logged so far today",
  planHeading,
  isToday = true,
  setTargetsHref = null,
  trackingOn = true,
  trainingDayType = null,
  proteinOnly = false,
  shoppingListHref = null,
  readOnly = false,
}: {
  athleteId: string;
  groupId: string;
  logDate: string;
  meals: GeneratedMeal[];
  initialEntries: FoodLogEntry[];
  recents: RecentFoodLogOption[];
  // The saved plan for the day (already filtered against this client's food preferences). When it has meals they are shown as option cards; otherwise the plain checklist.
  plan?: { meals: Record<string, MealEntryPayload[]> | null; hiddenCount: number; emptiedMeals: { bucket: string; mealId: string }[] } | null;
  // What the plan's day target is worked out from (lib/client-meal-view.ts clientDayTarget: the same answer Home shows).
  planTargetSources?: DayTargetSources | null;
  // The day's target when a coach has set one. Without it the totals still show, with a friendly line instead of a comparison.
  target?: DayTargetLike | null;
  // False for a client on a tier with no targets or meal plans (the group tier): the no-target line then does not promise a target.
  coachProgramming?: boolean;
  // Vitamins and minerals shown with the log: the 29 days before the day added up on the server, the person's age and sex for their reference intake, and (optionally) an estimate from the meal plan.
  nutrients?: { pastDays: DayTotals[]; age: number | null; sex: Sex | null; planEstimate: PlanEstimate | null; partialLog?: boolean } | null;
  // "Not feeling it? Tell us what to change." under the meals. Null for a coach acting as the client, a client with no saved plan, and anyone who may not ask.
  planRetry?: RetryState | null;
  // A coach in their own personal space is their own coach: "No target yet" / "No meal plan yet", never "your coach".
  selfCoached?: boolean;
  // The totals line's title and the plan's heading for the day shown ("Logged so far today" / "Logged yesterday").
  totalsTitle?: string;
  planHeading?: string;
  // Whether the day shown is today (the day switcher can show another).
  isToday?: boolean;
  // Where this page's own "Set my targets" is (a client who may set their own target); the totals card links to it when there is no target.
  setTargetsHref?: string | null;
  // The coach's food-tracking switch. Off, the plan still shows with its checks (only the numbers go) and nothing else here does (Ron's approved mockup, Dec 1).
  trackingOn?: boolean;
  // The day's type from the client's training days, for a carb-cycling plan.
  trainingDayType?: DayType | null;
  // A young athlete's plan: protein only.
  proteinOnly?: boolean;
  shoppingListHref?: string | null;
  // A day opened with "Preview it" (a plan that starts later): the plan's cards only, nothing to check off or log.
  readOnly?: boolean;
}) {
  const planHasMeals = !!plan?.meals && Object.values(plan.meals).some((entries) => (entries ?? []).length > 0);
  const [allEntries, setAllEntries] = useState(initialEntries);
  // Foods logged on this page, oldest first: they go to the front of Recent.
  const [justLogged, setJustLogged] = useState<FoodLogEntry[]>([]);

  const loggedTotals = sumLoggedFood(allEntries);
  const withTarget = hasTarget(target);
  // The day's entries in the shape the nutrient totals read; they follow every food as it is logged, edited or deleted.
  const loggedToday: LoggedEntry[] = allEntries.map((e) => ({ logDate, status: e.status, description: e.description, calories: e.calories, nutrients: e.nutrients ?? null }));
  const shownRecents = withJustLogged(justLogged, recents);

  function remember(entries: FoodLogEntry[]) {
    setJustLogged((prev) => [...prev, ...entries.filter((e) => e.status !== "skipped")]);
  }

  function handleQuickLogged(entry: FoodLogEntry) {
    setAllEntries((prev) => [...prev, entry]);
    remember([entry]);
  }

  // A meal ticked off against the plan replaces the earlier entry for that plan meal. A free-form food (quick_log) logged under a meal name such as "snack" is a different
  // thing and stays.
  function handleMealEntryLogged(entry: FoodLogEntry) {
    setAllEntries((prev) => [...prev.filter((e) => e.mealSlot !== entry.mealSlot || e.status === "quick_log"), entry]);
  }

  function handleAdded(added: FoodLogEntry[]) {
    setAllEntries((prev) => [...prev, ...added]);
    remember(added);
  }
  function handleChanged(entry: FoodLogEntry) {
    setAllEntries((prev) => prev.map((e) => (e.id === entry.id ? entry : e)));
  }
  function handleDeleted(id: string) {
    setAllEntries((prev) => prev.filter((e) => e.id !== id));
  }

  // With a plan for the day, the plan comes first (spec C1): the meals, then every way to log other food below it. With food tracking off only the plan shows.
  if (planHasMeals) {
    return (
      <div className="space-y-6">
        <ClientMealPlan
          athleteId={athleteId}
          groupId={groupId}
          logDate={logDate}
          meals={plan!.meals!}
          hiddenCount={plan!.hiddenCount}
          emptiedMeals={plan!.emptiedMeals}
          targetSources={planTargetSources}
          entries={allEntries}
          onEntryLogged={handleMealEntryLogged}
          onEntryRemoved={handleDeleted}
          trainingDayType={trainingDayType}
          showNumbers={trackingOn}
          proteinOnly={proteinOnly}
          logFoodHref={trackingOn ? "#log-food" : null}
          shoppingListHref={shoppingListHref}
          planLabel={planHeading ?? "Today's plan"}
          readOnly={readOnly}
        />
        {planRetry && <MealPlanRetryBox groupId={groupId} state={planRetry} />}
        {trackingOn && !readOnly && (
          <section id="log-food" aria-label="Log other food" className="space-y-4 scroll-mt-4" data-log-below-plan>
            <h3 className="font-body text-[15px] font-semibold text-chalk">Log other food</h3>
            <FoodSearchLog athleteId={athleteId} groupId={groupId} logDate={logDate} onLogged={handleQuickLogged} />
            <div className="flex flex-wrap gap-2.5" data-log-tiles>
              <BarcodeScanButton athleteId={athleteId} groupId={groupId} logDate={logDate} onLogged={handleQuickLogged} />
              <PhotoLogFoodButton athleteId={athleteId} groupId={groupId} logDate={logDate} onLogged={handleQuickLogged} />
              <MyFoodsPanel athleteId={athleteId} groupId={groupId} logDate={logDate} onLogged={handleAdded} />
            </div>
            <div className="flex flex-wrap items-center gap-2" data-log-pills>
              <CopyYesterdayButton
                athleteId={athleteId}
                groupId={groupId}
                logDate={logDate}
                isToday={isToday}
                onAdded={handleAdded}
                className="min-h-[44px] px-4 rounded-token-pill border border-steel/40 text-chalk font-body text-[13px] font-medium active:border-rust active:text-rust-ink transition-colors disabled:opacity-50"
              />
              <QuickLogFoodButton athleteId={athleteId} groupId={groupId} logDate={logDate} onLogged={handleQuickLogged} />
            </div>
            <div className="space-y-2">
              <FavoriteFoodChips athleteId={athleteId} groupId={groupId} logDate={logDate} onLogged={handleQuickLogged} />
              <RecentFoodChips athleteId={athleteId} groupId={groupId} logDate={logDate} recents={shownRecents} onLogged={handleQuickLogged} />
            </div>
            <FoodLogEntries
              showCopyYesterday={false}
              athleteId={athleteId}
              groupId={groupId}
              logDate={logDate}
              entries={allEntries}
              onAdded={handleAdded}
              onChanged={handleChanged}
              onDeleted={handleDeleted}
              isToday={isToday}
              proteinOnly={proteinOnly}
            />
            {nutrients && (
              <LogNutrients
                groupId={groupId}
                athleteId={athleteId}
                todayKey={logDate}
                pastDays={nutrients.pastDays}
                age={nutrients.age}
                sex={nutrients.sex}
                entries={loggedToday}
                audience="client"
                planEstimate={nutrients.planEstimate}
                partialLog={nutrients.partialLog}
              />
            )}
          </section>
        )}
      </div>
    );
  }

  // With food tracking off there is nothing to log here (only a plan shows, above). A preview of a later day is read-only: no logger.
  if (!trackingOn || readOnly) return null;

  // Look Refresh (Ron, Nov 20): the day's totals first, then one big Search foods bar, the three other ways to log as tiles (Scan, Photo, My foods), the two small extras as pills
  // (Copy yesterday, a snack or a meal out), then the plan, one-tap Favorites and Recent, what was logged, and the vitamins and minerals. Every control is the same one as before;
  // only where it sits and how it looks changed. An open panel (a scan, a photo estimate, My foods, the snack box) takes the full width under its row.
  // id="log-food": the no-plan card's "Log a meal" / "Log what you eat" jumps here (with a plan, the section under the plan carries it; only one of the two ever renders).
  return (
    <div id="log-food" className="space-y-4 scroll-mt-4">
      <NutritionTotalsCard
        title={totalsTitle}
        totals={loggedTotals}
        target={target}
        withTarget={withTarget}
        noTargetLine={noTargetLine(coachProgramming, selfCoached)}
        coachCanSeeLine={selfCoached ? null : COACH_CAN_SEE_LINE}
        setTargetsHref={setTargetsHref}
      />

      <FoodSearchLog athleteId={athleteId} groupId={groupId} logDate={logDate} onLogged={handleQuickLogged} />

      <div className="flex flex-wrap gap-2.5" data-log-tiles>
        <BarcodeScanButton athleteId={athleteId} groupId={groupId} logDate={logDate} onLogged={handleQuickLogged} />
        <PhotoLogFoodButton athleteId={athleteId} groupId={groupId} logDate={logDate} onLogged={handleQuickLogged} />
        <MyFoodsPanel athleteId={athleteId} groupId={groupId} logDate={logDate} onLogged={handleAdded} />
      </div>

      <div className="flex flex-wrap items-center gap-2" data-log-pills>
        <CopyYesterdayButton
          athleteId={athleteId}
          groupId={groupId}
          logDate={logDate}
          isToday={isToday}
          onAdded={handleAdded}
          className="min-h-[44px] px-4 rounded-token-pill border border-steel/40 text-chalk font-body text-[13px] font-medium active:border-rust active:text-rust-ink transition-colors disabled:opacity-50"
        />
        <QuickLogFoodButton athleteId={athleteId} groupId={groupId} logDate={logDate} onLogged={handleQuickLogged} />
      </div>

      {coachProgramming ? (
        // Nothing is promised to a client whose coach does not set macros or a meal plan for them ("Your coach is still setting up your meal plan" would wait forever).
        <MealCheckoffList
          athleteId={athleteId}
          groupId={groupId}
          logDate={logDate}
          meals={meals}
          initialEntries={initialEntries}
          onEntryLogged={handleMealEntryLogged}
        />
      ) : null}

      {/* One tap logs a starred or a recent food again (each hides when it has nothing). */}
      <div className="space-y-2">
        <FavoriteFoodChips athleteId={athleteId} groupId={groupId} logDate={logDate} onLogged={handleQuickLogged} />
        <RecentFoodChips athleteId={athleteId} groupId={groupId} logDate={logDate} recents={shownRecents} onLogged={handleQuickLogged} />
      </div>

      <FoodLogEntries
        showCopyYesterday={false}
        athleteId={athleteId}
        groupId={groupId}
        logDate={logDate}
        entries={allEntries}
        onAdded={handleAdded}
        onChanged={handleChanged}
        onDeleted={handleDeleted}
        isToday={isToday}
        proteinOnly={proteinOnly}
      />

      {nutrients && (
        <LogNutrients
          groupId={groupId}
          athleteId={athleteId}
          todayKey={logDate}
          pastDays={nutrients.pastDays}
          age={nutrients.age}
          sex={nutrients.sex}
          entries={loggedToday}
          audience="client"
          planEstimate={nutrients.planEstimate}
          partialLog={nutrients.partialLog}
        />
      )}
    </div>
  );
}
