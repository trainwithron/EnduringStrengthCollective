"use client";

import { useState } from "react";
import { MealPlanGenerator, type PlanTarget } from "@/components/coach/desktop/meal-plan-generator";
import { AiWeekPlanner, type PlannerPrefs } from "@/components/coach/desktop/ai-week/ai-week-planner";
import type { Weekday } from "@/lib/meal-week/types";
import type { FoodRules } from "@/lib/allergen-check";
import type { SavedWeek } from "@/lib/meal-week/remove";
import { RemoveWeeks } from "@/components/coach/desktop/ai-week/remove-week";

interface SavedPlanShape {
  archetype: string;
  meal_count: number;
  include_snack: boolean;
  carb_cycling: boolean;
  rationale: string | null;
  macros: Record<string, unknown>;
  meals: Record<string, unknown>;
}

// The meal planner, built from the client's standing target (Ron, Oct 21: the calculator now lives in the standing target card, and the planner's own check-in step "is a direct repeat of
// weekly check-in ... that should be condensed down"). The weekly check-in has its own section; nothing here asks for weights or ratings again.
export function NutritionTools({
  athleteId,
  groupId,
  date,
  latestBodyWeight,
  existingPlan,
  target,
  weekTarget,
  weekTargetChangeOn = null,
  defaultDietaryRestrictions,
  proteinGPerLb,
  foodRules,
  rulesReadable = true,
  allergiesAsked = true,
  clientName,
  plannerPrefs = null,
  metric = false,
  trainingWeekdays = null,
  youthWording = false,
  savedWeeks = [],
}: {
  athleteId: string;
  groupId: string;
  date: string;
  latestBodyWeight: number | null;
  existingPlan: SavedPlanShape | null;
  // The standing target in force today; the plan is built from it.
  target: PlanTarget | null;
  // The standing target in force on the first day of the week the AI planner plans (the coming week); not given: today's. And the date the target changes inside that week.
  weekTarget?: PlanTarget | null;
  weekTargetChangeOn?: string | null;
  defaultDietaryRestrictions?: string | null;
  // This client's own protein target in g per pound (their preferences).
  proteinGPerLb?: number;
  // This client's food rules; the generator never offers an option that breaks them.
  foodRules?: FoodRules;
  // False when the client's saved food rules could not be read: the planner builds nothing then.
  rulesReadable?: boolean;
  allergiesAsked?: boolean;
  // Only so the client's name is kept out of meals saved to the coach's library.
  clientName?: string;
  // The client's saved food preferences, which prefill the AI week planner (null: the planner is not offered).
  plannerPrefs?: PlannerPrefs | null;
  metric?: boolean;
  // The weekdays the client trains on (their active programs), for a carb-cycling week.
  trainingWeekdays?: Weekday[] | null;
  // A youth plan (under 18, or age unknown and not confirmed 18 or older): the day-by-day library planner keeps diet wording off it.
  youthWording?: boolean;
  // The current week and the AI planner's coming week, each with the days saved for this client in this group: "Remove this week" (Ron, Dec 6).
  savedWeeks?: SavedWeek[];
}) {
  // Ron, Dec 2: the AI meal planner builds the whole week first; the per-meal builder stays one tap away ("Build one day").
  const [mode, setMode] = useState<"week" | "day">(plannerPrefs ? "week" : "day");
  const planned = weekTarget !== undefined ? weekTarget : target;
  const weekTargets =
    planned && planned.calories != null && planned.protein != null && planned.carbs != null && planned.fats != null
      ? { daily: { calories: planned.calories, protein: planned.protein, carbs: planned.carbs, fats: planned.fats } }
      : null;
  const fullName = (clientName ?? "").trim();
  return (
    <div className="space-y-4">
      {plannerPrefs && (
        <div role="group" aria-label="How to build the plan" className="flex flex-wrap gap-2">
          {([
            ["week", "Build a week"],
            ["day", "Build one day"],
          ] as const).map(([m, label]) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`min-h-11 px-4 rounded-token-md font-body text-sm ${mode === m ? "bg-rust text-graphite font-semibold" : "border border-steel/40 text-chalk"}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <RemoveWeeks weeks={savedWeeks} athleteId={athleteId} groupId={groupId} firstName={fullName.split(/\s+/)[0] || "your client"} clientName={fullName || "your client"} />
      {plannerPrefs && mode === "week" ? (
        <AiWeekPlanner
          athleteId={athleteId}
          groupId={groupId}
          todayKey={date}
          clientName={clientName ?? ""}
          targets={weekTargets}
          prefs={plannerPrefs}
          rulesReadable={rulesReadable}
          allergiesAsked={allergiesAsked}
          metric={metric}
          trainingWeekdays={trainingWeekdays}
          targetChangeOn={weekTargetChangeOn}
          savedDates={savedWeeks.flatMap((w) => w.dates)}
        />
      ) : (
      <MealPlanGenerator
        athleteId={athleteId}
        groupId={groupId}
        date={date}
        latestBodyWeight={latestBodyWeight}
        existingPlan={existingPlan}
        target={target}
        defaultDietaryRestrictions={defaultDietaryRestrictions}
        proteinGPerLb={proteinGPerLb}
        foodRules={foodRules}
        rulesReadable={rulesReadable}
        allergiesAsked={allergiesAsked}
        clientName={clientName}
        youthWording={youthWording}
      />
      )}
    </div>
  );
}
