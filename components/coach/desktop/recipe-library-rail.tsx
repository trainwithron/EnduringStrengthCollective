"use client";

import { useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@/lib/supabase/client";
import { railMatches, railMeals, type RailCoachRecipeRow, type RailMeal } from "@/lib/recipe-rail";
import { SLOTS, type DietType, type Slot } from "@/lib/meal-templates/types";
import { DraggableRecipe } from "./draggable-recipe";

const SLOT_LABEL: Record<Slot, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };

const SLOT_FILTERS: { value: Slot | "all"; label: string }[] = [{ value: "all", label: "All" }, ...SLOTS.map((s) => ({ value: s, label: SLOT_LABEL[s] }))];

// The drag SOURCE for the meal-slot drop zones: the coach's own saved recipes, then the starter library (the same USDA-checked meals the meal planner builds from), grouped
// by meal (lib/recipe-rail.ts). Sits in the month page's right rail next to ProgramDayDragList, its workout-drag sibling.
// Only what can go on this client's plan is listed: meals made for their diet (diet, worked out on the server; null when their preferences could not be read: everything is
// listed and the drop still checks) and, on the single-day page, not the starter meals that can't be sized to that day's targets (leaveOut).
export function RecipeLibraryRail({ coachId, diet = null, leaveOut }: { coachId: string; diet?: DietType | null; leaveOut?: string[] }) {
  const [own, setOwn] = useState<RailCoachRecipeRow[]>([]);
  const [filter, setFilter] = useState<Slot | "all">("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    createBrowserClient()
      .from("recipes")
      .select("id, name, slot, keywords, archetypes")
      .eq("created_by", coachId)
      .then(({ data }) => {
        if (!cancelled) setOwn((data ?? []) as RailCoachRecipeRow[]);
      });
    return () => {
      cancelled = true;
    };
  }, [coachId]);

  const groups = useMemo(() => {
    const visible = railMeals(own, { diet, leaveOut }).filter((r) => (filter === "all" || r.slot === filter || r.slot === "any") && railMatches(r, query));
    const out: { label: string; meals: RailMeal[] }[] = [];
    const yours = visible.filter((r) => r.kind === "coach");
    if (yours.length > 0) out.push({ label: "Your recipes", meals: yours });
    for (const s of SLOTS) {
      const meals = visible.filter((r) => r.kind === "starter" && r.slot === s);
      if (meals.length > 0) out.push({ label: SLOT_LABEL[s], meals });
    }
    return out;
  }, [own, filter, query, diet, leaveOut]);

  return (
    <div className="border border-steel/20 p-3">
      <p className="font-body text-xs text-steel uppercase tracking-wide font-bold mb-2">
        Recipe library
      </p>
      <p className="font-body text-xs text-steel mb-2">
        Drag a meal onto a meal slot in an expanded day. It is sized to that meal&apos;s target.
      </p>
      <input aria-label="Search recipes"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search recipes"
        className="w-full h-8 bg-graphite border border-steel/30 text-chalk px-2 font-body text-xs mb-2 focus:outline-none focus:border-rust"
      />
      <div className="flex flex-wrap gap-1 mb-2">
        {SLOT_FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => setFilter(f.value)}
            className={`font-body text-xs uppercase tracking-wide px-2 py-0.5 border ${
              filter === f.value ? "border-rust text-rust-ink" : "border-steel/30 text-steel"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>
      <div className="max-h-[360px] overflow-y-auto space-y-2 pr-1">
        {groups.length === 0 ? (
          <p className="font-body text-xs text-steel">No recipes match.</p>
        ) : (
          groups.map((g) => (
            <div key={g.label} className="space-y-1">
              <p className="font-body text-xs text-steel uppercase tracking-wide">{g.label}</p>
              {g.meals.map((r) => (
                <DraggableRecipe key={`${r.kind}:${r.recipeId}`} recipe={r} className="border border-steel/20 px-2 py-1.5 hover:border-steel/50">
                  <p className="font-body text-xs text-chalk leading-tight">{r.recipeName}</p>
                  {r.kind === "coach" && <p className="font-body text-xs text-steel">{r.slot === "any" ? "any meal" : r.slot}</p>}
                </DraggableRecipe>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
