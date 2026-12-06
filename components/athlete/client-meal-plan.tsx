"use client";

import { useEffect, useRef, useState } from "react";
import { createBrowserClient } from "@/lib/supabase/client";
import type { MealEntryPayload, MealRecipeChoice } from "@/lib/meal-plan-assignment";
import {
  DAY_TYPE_LABEL,
  bucketsForDay,
  caloriesProteinLine,
  clientDayTarget,
  entryForMeal,
  exactOptionMacros,
  liveMeals,
  loggedChoiceName,
  mealState,
  mealsForDay,
  nextOpenMeal,
  partDescription,
  planMealSlot,
  plainMacroLine,
  planTotals,
  progressAgainstPlan,
  scaledMacros,
  type DayTargetSources,
  type DayType,
  type PlanMeals,
} from "@/lib/client-meal-view";
import { FreeTextFoodLog } from "./free-text-food-log";
import type { FoodLogEntry } from "@/lib/food-entry";
import { PlanMealCard } from "./plan-meal-card";
import { WEEKDAY_LONG, cookDayOn } from "@/lib/meal-prep/view";

// The day's meal plan, first on the client's Nutrition page (spec C1, Ron's approved mockup, Dec 1): the day's type on a carb-cycling plan, one line for the plan and one for
// what is eaten so far (carbs and fat on tap), then the meals in slot order (the next one open), then "Ate something else?" and the shopping list. With a whole day's plan the
// day's target IS the plan's total (C11); a plan for only part of the day shows the day's own target, with no "over the plan" line (lib/client-meal-view.ts clientDayTarget, the
// same answer Home shows). With food tracking off the cards and checks stay and only the numbers go: the line says "3 of 5 meals done".
export function ClientMealPlan({
  athleteId,
  groupId,
  logDate,
  meals,
  hiddenCount = 0,
  emptiedMeals = [],
  targetSources = null,
  entries,
  onEntryLogged,
  onEntryRemoved,
  trainingDayType = null,
  showNumbers = true,
  proteinOnly = false,
  logFoodHref = null,
  shoppingListHref = null,
  planLabel = "Today's plan",
  readOnly = false,
}: {
  athleteId: string;
  groupId: string;
  logDate: string;
  meals: PlanMeals;
  hiddenCount?: number;
  emptiedMeals?: { bucket: string; mealId: string }[];
  // What the day's target is worked out from (the coach's own target for the day, the plan's saved target and meal count, the standing target). Not given: the plan's total.
  targetSources?: DayTargetSources | null;
  entries: FoodLogEntry[];
  onEntryLogged: (entry: FoodLogEntry) => void;
  onEntryRemoved: (id: string) => void;
  // The day's type from the client's training days (null when they are not known: a carb-cycling plan then asks once, remembered on this device).
  trainingDayType?: DayType | null;
  showNumbers?: boolean;
  proteinOnly?: boolean;
  // Where the food log is ("Ate something else?") and the shopping list; null hides the link.
  logFoodHref?: string | null;
  shoppingListHref?: string | null;
  // "Today's plan", "Yesterday's plan", "Plan for Mon, Dec 7".
  planLabel?: string;
  // A plan that starts later, opened with "Preview it": the cards only, nothing to check off yet.
  readOnly?: boolean;
}) {
  const [askedType, setAskedType] = useState<DayType | null>(null);
  useEffect(() => {
    if (!trainingDayType) setAskedType(readDayType(athleteId, logDate));
  }, [athleteId, logDate, trainingDayType]);
  const dayType = trainingDayType ?? askedType;
  // (a11y audit Dec 5) answering "training day or rest day?" takes the question and its buttons away: focus goes to the day's chip that replaces them
  const chipRef = useRef<HTMLButtonElement>(null);
  const answered = useRef(false);
  useEffect(() => {
    if (!answered.current) return;
    answered.current = false;
    chipRef.current?.focus();
  }, [askedType]);
  const { buckets, carbCycling, choose } = bucketsForDay(meals, dayType);
  const dayMeals = mealsForDay(meals, buckets);
  // The meals there is something to eat in: a meal the coach is updating (every option hidden by the client's food rules) has no numbers and is not counted.
  const live = liveMeals(dayMeals, emptiedMeals);

  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elseOpen, setElseOpen] = useState<string | null>(null);
  const [showDetail, setShowDetail] = useState(false);
  // Meals with a save in flight: a second tap before the first returns would add a second row.
  const inFlight = useRef<Set<string>>(new Set());

  // The day's numbers: the same answer Home shows (clientDayTarget). A number it does not have comes from the meals.
  const mealsTotal = planTotals(live);
  const dayTarget = clientDayTarget(targetSources, meals, dayType, emptiedMeals);
  const plan = { calories: dayTarget.target?.calories ?? mealsTotal.calories, proteinG: dayTarget.target?.proteinG ?? mealsTotal.proteinG, carbsG: dayTarget.target?.carbsG ?? mealsTotal.carbsG, fatG: dayTarget.target?.fatG ?? mealsTotal.fatG };
  const eaten = entries.reduce(
    (acc, e) => (e.status === "skipped" ? acc : { calories: acc.calories + (e.calories ?? 0), proteinG: acc.proteinG + (e.proteinG ?? 0), carbsG: acc.carbsG + (e.carbsG ?? 0), fatG: acc.fatG + (e.fatG ?? 0) }),
    { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
  );
  const progress = progressAgainstPlan(eaten.calories, plan.calories);
  // "Over today's plan" is never said of a plan for only part of the day, nor of eating a whole plan as it is written (its meals can add up to a little more than the target).
  const overLine = !dayTarget.partial && eaten.calories > mealsTotal.calories ? progress.overLine : null;
  const proteinShare = plan.proteinG > 0 ? Math.min(1, eaten.proteinG / plan.proteinG) : 0;
  const done = live.filter(({ bucket, meal }) => mealState(entryForMeal(entries, meal.mealId, bucket)) != null).length;
  const openFirst = readOnly ? null : nextOpenMeal(live, entries);
  // A cook day of a meal-prep week: the way to the day's prep list (Ron, Dec 2: the AI meal planner).
  const cookDay = cookDayOn(logDate, meals);

  // A log is saved under the meal's slot with its menu (planMealSlot), so a training-day check does not show on the rest-day menu.
  async function save(bucket: string, meal: MealEntryPayload, status: "ate_it" | "modified" | "skipped", choice: MealRecipeChoice | null, share = 1) {
    const slot = planMealSlot(bucket, meal.mealId);
    if (inFlight.current.has(slot) || entryForMeal(entries, meal.mealId, bucket)) return;
    inFlight.current.add(slot);
    setError(null);
    setSaving(slot);
    const name = choice?.recipeName ?? meal.title;
    const m = status === "skipped" ? { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 } : scaledMacros(exactOptionMacros(meal, choice), share);
    const description = status === "ate_it" ? (choice?.recipeName ?? null) : status === "modified" ? partDescription(share === 0.5 ? 0.5 : 0.75, name) : null;
    const { data, error: insertError } = await createBrowserClient()
      .from("food_log_entries")
      .insert({ athlete_id: athleteId, group_id: groupId, log_date: logDate, meal_slot: slot, status, description, calories: m.calories, protein_g: m.proteinG, carbs_g: m.carbsG, fat_g: m.fatG })
      .select("id")
      .single();
    setSaving(null);
    inFlight.current.delete(slot);
    if (insertError || !data) {
      setError("Couldn't save that. Try again.");
      return;
    }
    onEntryLogged({ id: data.id, mealSlot: slot, status, description, calories: m.calories, proteinG: m.proteinG, carbsG: m.carbsG, fatG: m.fatG });
  }

  // Tapping the check again takes the meal's row back out (C6): the meal is open to log again.
  async function undo(bucket: string, meal: MealEntryPayload) {
    const slot = planMealSlot(bucket, meal.mealId);
    const entry = entryForMeal(entries, meal.mealId, bucket);
    if (!entry || inFlight.current.has(slot)) return;
    inFlight.current.add(slot);
    setError(null);
    setSaving(slot);
    // .select() returns the rows really deleted: none back means nothing was removed (a row the database would not let go), so the check stays and the client is told.
    const { data: removed, error: deleteError } = await createBrowserClient().from("food_log_entries").delete().eq("id", entry.id).select("id");
    setSaving(null);
    inFlight.current.delete(slot);
    if (deleteError || (removed ?? []).length !== 1) {
      setError("Couldn't undo that. Try again.");
      return;
    }
    onEntryRemoved(entry.id);
  }

  return (
    <section aria-label="Meal plan" className="space-y-3" data-client-meal-plan>
      {carbCycling && dayType && (trainingDayType || readOnly ? (
        <p className="inline-flex items-center min-h-8 px-3 rounded-token-pill border border-steel/40 font-body text-sm text-chalk" data-day-type-chip>
          {DAY_TYPE_LABEL[dayType]}
        </p>
      ) : (
        // The client picked the kind of day themself: a tap switches it (a mis-tap is never stuck).
        <button
          ref={chipRef}
          type="button"
          onClick={() => {
            const other: DayType = dayType === "train" ? "rest" : "train";
            setAskedType(other);
            writeDayType(athleteId, logDate, other);
          }}
          aria-label={`${DAY_TYPE_LABEL[dayType]}. Switch to ${DAY_TYPE_LABEL[dayType === "train" ? "rest" : "train"].toLowerCase()}`}
          className="inline-flex items-center gap-2 min-h-11 px-3 rounded-token-pill border border-steel/40 font-body text-sm text-chalk"
          data-day-type-chip
        >
          {DAY_TYPE_LABEL[dayType]}
          <span className="text-steel underline underline-offset-2">Switch</span>
        </button>
      ))}
      {choose && !readOnly && (
        <div className="bg-surface rounded-card p-4">
          <p className="font-body text-base text-chalk mb-2">Is today a training day or a rest day?</p>
          <div className="flex items-center gap-2">
            {(["train", "rest"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  answered.current = true;
                  setAskedType(t);
                  writeDayType(athleteId, logDate, t);
                }}
                className="min-h-11 px-4 rounded-token-pill border border-steel/40 font-body text-sm text-chalk"
              >
                {DAY_TYPE_LABEL[t]}
              </button>
            ))}
          </div>
        </div>
      )}

      {live.length > 0 && (
        <div className="bg-surface rounded-card p-4" data-plan-summary>
          {showNumbers ? (
            <button type="button" onClick={() => setShowDetail((v) => !v)} aria-expanded={showDetail} className="w-full text-left">
              <span className="block font-body text-base font-semibold text-chalk [font-variant-numeric:tabular-nums]">{planLabel}: {caloriesProteinLine(plan, proteinOnly)}</span>
              <span className="block font-body text-[15px] text-chalk mt-1 [font-variant-numeric:tabular-nums]">Eaten so far: {caloriesProteinLine(eaten, proteinOnly)}</span>
              <span className="mt-2 block h-1.5 rounded-full bg-steel/25 overflow-hidden" aria-hidden="true">
                <span className="block h-full bg-moss" style={{ width: `${Math.round((proteinOnly ? proteinShare : progress.share) * 100)}%` }} />
              </span>
              {!proteinOnly && overLine && <span className="block font-body text-sm text-chalk mt-1.5">{overLine}</span>}
              {showDetail && (
                <span className="block font-body text-sm text-chalk mt-2 [font-variant-numeric:tabular-nums]">
                  Plan: {plainMacroLine(plan)}
                  <br />
                  Eaten: {plainMacroLine(eaten)}
                </span>
              )}
              <span className="block font-body text-sm text-steel mt-1.5">{showDetail ? "Hide carbs and fat" : "Carbs and fat"}</span>
            </button>
          ) : (
            <p className="font-body text-base font-semibold text-chalk [font-variant-numeric:tabular-nums]">
              {readOnly ? `${live.length} meal${live.length === 1 ? "" : "s"}` : `${done} of ${live.length} meals done`}
            </p>
          )}
        </div>
      )}

      {cookDay != null && (
        <a
          href={`/groups/${groupId}/nutrition/prep?day=${logDate}&cook=${cookDay}`}
          className="flex items-center justify-between gap-3 min-h-11 px-4 py-3 bg-surface rounded-card border border-moss/50 font-body text-base font-semibold text-chalk"
          data-prep-list-link
        >
          <span>Prep list · {WEEKDAY_LONG[cookDay]}</span>
          <span aria-hidden="true">›</span>
        </a>
      )}

      {hiddenCount > 0 && (
        <p role="status" className="font-body text-sm text-chalk border border-steel/30 bg-surface/40 p-3">
          Your coach is updating {emptiedMeals.length > 0 ? (emptiedMeals.length === 1 ? "one meal" : `${emptiedMeals.length} meals`) : "some of your meals"} to match your food preferences. Anything that doesn&apos;t fit is hidden until then.
        </p>
      )}
      {error && (
        <p role="alert" className="font-body text-sm text-rust-ink">
          {error}
        </p>
      )}

      <div className="space-y-3">
        {dayMeals.map(({ bucket, meal }) => {
          const entry = entryForMeal(entries, meal.mealId, bucket);
          const state = mealState(entry);
          const key = `${bucket}-${meal.mealId}`;
          const slot = planMealSlot(bucket, meal.mealId);
          return (
            <PlanMealCard
              key={key}
              meal={meal}
              logDate={logDate}
              state={state}
              loggedChoiceName={loggedChoiceName(entry)}
              showNumbers={showNumbers}
              proteinOnly={proteinOnly}
              defaultOpen={meal.mealId === openFirst}
              emptied={emptiedMeals.some((e) => e.bucket === bucket && e.mealId === meal.mealId)}
              busy={saving === slot}
              onCheck={readOnly ? undefined : (choice) => void save(bucket, meal, "ate_it", choice)}
              onUndo={readOnly ? undefined : () => void undo(bucket, meal)}
              onPart={readOnly ? undefined : (choice, share) => void save(bucket, meal, "modified", choice, share)}
              onSkip={readOnly ? undefined : () => void save(bucket, meal, "skipped", null)}
              elseSlot={readOnly ? undefined : {
                open: elseOpen === key,
                toggle: () => setElseOpen((k) => (k === key ? null : key)),
                form: (
                  <FreeTextFoodLog
                    athleteId={athleteId}
                    groupId={groupId}
                    logDate={logDate}
                    mealSlot={slot}
                    status="modified"
                    placeholder="What did you have instead?"
                    showNumbers={showNumbers}
                    proteinOnly={proteinOnly}
                    onLogged={(e) => {
                      onEntryLogged(e);
                      setElseOpen(null);
                    }}
                    onCancel={() => setElseOpen(null)}
                  />
                ),
              }}
            />
          );
        })}
      </div>

      {!readOnly && (logFoodHref || shoppingListHref) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {logFoodHref && (
            <a href={logFoodHref} className="inline-flex items-center min-h-11 font-body text-sm text-chalk underline underline-offset-2" data-ate-something-else>
              Ate something else?
            </a>
          )}
          {shoppingListHref && (
            <a href={shoppingListHref} className="inline-flex items-center min-h-11 font-body text-sm text-chalk underline underline-offset-2" data-shopping-list-link>
              Shopping list
            </a>
          )}
        </div>
      )}
    </section>
  );
}

// Which kind of day it is, when the client's training days are not known: remembered for the day on this device only (it never leaves the browser).
const dayTypeKey = (athleteId: string, logDate: string) => `meal-daytype-${athleteId}-${logDate}`;
// Sent when the client picks the day's type, so the youth targets on the same page follow the pick.
export const DAY_TYPE_EVENT = "meal-daytype-change";
export function readDayType(athleteId: string, logDate: string): DayType | null {
  try {
    const v = typeof window === "undefined" ? null : window.localStorage.getItem(dayTypeKey(athleteId, logDate));
    return v === "train" || v === "rest" ? v : null;
  } catch {
    return null;
  }
}
function writeDayType(athleteId: string, logDate: string, v: DayType) {
  try {
    window.localStorage.setItem(dayTypeKey(athleteId, logDate), v);
  } catch {
    // Not remembered; the client is simply asked again next time.
  }
  window.dispatchEvent(new Event(DAY_TYPE_EVENT));
}
