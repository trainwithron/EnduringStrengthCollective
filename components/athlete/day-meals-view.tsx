import { DAY_TYPE_LABEL } from "@/lib/client-meal-view";
import type { MealEntryPayload, MealPlanBucket } from "@/lib/meal-plan-assignment";
import { PlanMealCard } from "./plan-meal-card";

const BUCKET_LABELS: Record<MealPlanBucket, string> = {
  daily: "Meals",
  train: DAY_TYPE_LABEL.train,
  rest: DAY_TYPE_LABEL.rest,
};

// The day's meal plan on the calendar's day page: the same cards and words as the client's Nutrition page (Ron's approved mockup, Dec 1), read-only. Each meal shows its own
// numbers in plain words and, with several options, "Option 1 of N"; a carb-cycling plan labels its training-day and rest-day menus.
export function DayMealsView({
  meals,
  hiddenCount = 0,
  emptiedMeals = [],
  showNumbers = true,
  proteinOnly = false,
  logDate = null,
}: {
  meals: Record<string, MealEntryPayload[]> | null;
  // Options left out because they break this client's food preferences (an allergy added after the plan was made), and the meals that now have nothing to show.
  hiddenCount?: number;
  emptiedMeals?: { bucket: string; mealId: string }[];
  // Food tracking off: no numbers on the cards. A young athlete: protein only.
  showNumbers?: boolean;
  proteinOnly?: boolean;
  // The plan's day: a meal-prep card says which prep its box comes from on that date ("From Sunday prep").
  logDate?: string | null;
}) {
  if (!meals) return null;
  const buckets = (Object.keys(meals) as MealPlanBucket[]).filter((b) => (meals[b] ?? []).length > 0);
  if (buckets.length === 0) return null;

  return (
    <section className="space-y-3" aria-label="Meal plan" data-day-meals>
      <h2 className="font-display uppercase text-sm tracking-wide text-chalk">Meal plan</h2>
      {hiddenCount > 0 && (
        <p role="status" className="font-body text-sm text-chalk border border-steel/30 bg-surface/40 p-3">
          Your coach is updating {emptiedMeals.length > 0 ? (emptiedMeals.length === 1 ? "one meal" : `${emptiedMeals.length} meals`) : "some of your meals"} to match your food preferences. Anything that doesn&apos;t fit is hidden until then.
        </p>
      )}
      {buckets.map((bucket) => (
        <div key={bucket} className="space-y-3">
          {buckets.length > 1 && <p className="font-body text-sm font-semibold text-chalk">{BUCKET_LABELS[bucket] ?? bucket}</p>}
          {meals[bucket].map((m) => (
            <PlanMealCard
              key={`${bucket}-${m.mealId}`}
              meal={m}
              emptied={emptiedMeals.some((e) => e.bucket === bucket && e.mealId === m.mealId)}
              showNumbers={showNumbers}
              proteinOnly={proteinOnly}
              logDate={logDate}
            />
          ))}
        </div>
      ))}
    </section>
  );
}
