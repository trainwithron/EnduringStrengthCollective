"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@/lib/supabase/client";
import type { MealSlot } from "@/lib/meal-engine";
import { libraryDietFor } from "@/lib/library-meal-plan";
import { readCoachRecipe } from "@/lib/library-data";
import { rowToPreferences } from "@/lib/nutrition-preferences";
import { railDropRow } from "@/lib/recipe-rail";
import type { MealPlanRow } from "@/lib/meal-plan-assignment";
import { standingForDate } from "@/lib/macro-resolution";
import { fetchStandingHistory } from "@/lib/standing-macros";
import { RECIPE_DRAG_MIME, type DraggedRecipe } from "./draggable-recipe";

const SLOTS: { slot: Exclude<MealSlot, "any">; label: string }[] = [
  { slot: "breakfast", label: "Breakfast" },
  { slot: "lunch", label: "Lunch" },
  { slot: "dinner", label: "Dinner" },
  { slot: "snack", label: "Snack" },
];

// Four always-visible drop targets in the expanded day panel
// (training_block_aware_nutrition_and_dragdrop_meal_planner_sept16.md).
// Dropping a recipe calls the SAME mergeMealIntoPlan() the generator's
// checkbox-based day picker already calls — drag is a second front door
// onto proven merge logic, not new merge behavior. Fetches the existing
// meal_plans row fresh at drop time (the month grid only carries a
// meal-count summary per day), so the merge always runs against real
// current data and never clobbers other slots already saved that day.
export function MealSlotDropZones({
  athleteId,
  groupId,
  coachId,
  date,
  assignedBySlot,
  youthWording,
}: {
  athleteId: string;
  groupId: string;
  coachId: string;
  date: string; // "YYYY-MM-DD"
  assignedBySlot: Partial<Record<Exclude<MealSlot, "any">, string[]>>;
  // The client gets the meal planners' youth wording (worked out on the server: lib/youth-block.ts mealYouthWording).
  youthWording: boolean;
}) {
  const router = useRouter();
  const [dragOverSlot, setDragOverSlot] = useState<string | null>(null);
  const [savingSlot, setSavingSlot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleDrop(slot: Exclude<MealSlot, "any">, dragged: DraggedRecipe) {
    setSavingSlot(slot);
    setError(null);
    const fail = (message: string) => {
      setError(message);
      setSavingSlot(null);
    };
    const supabase = createBrowserClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail("You're signed out. Sign in again, then try.");

    // The client's food rules, read now, the same way the planner and Favorite meals' Add to plan read them: a read that failed, or no answer to the allergy
    // question yet, adds nothing. A coach recipe is read exactly as the planner reads it (with the real food each line was matched to, so the rules are checked on it too).
    const [{ data: existingRow, error: existingError }, { data: dailyMacrosRow, error: dailyMacrosError }, standingTarget, prefsRes, coachRecipe] = await Promise.all([
      supabase
        .from("meal_plans")
        .select("archetype, meal_count, include_snack, carb_cycling, rationale, macros, meals")
        .eq("athlete_id", athleteId)
        .eq("log_date", date)
        .maybeSingle(),
      supabase
        .from("daily_macros")
        .select("calories, protein_g, carbs_g, fat_g")
        .eq("athlete_id", athleteId)
        .eq("log_date", date)
        .maybeSingle(),
      fetchStandingHistory(supabase as never, athleteId),
      supabase.from("client_nutrition_preferences").select("*").eq("athlete_id", athleteId).maybeSingle(),
      dragged.kind === "coach" ? readCoachRecipe(supabase as never, dragged.recipeId, coachId) : Promise.resolve(null),
    ]);
    // The day's plan (or its own target) could not be read: saving now would write a one-meal day over whatever is there, so nothing is saved (audit, Dec 6).
    if (existingError || dailyMacrosError) return fail("Couldn't read this day's plan, so nothing was added. Try again.");
    if (prefsRes.error) return fail("Couldn't read this client's food preferences, so nothing was added. Try again.");
    if (!prefsRes.data) return fail("This client hasn't answered the allergy question yet, so nothing can be added. Enter it under About on their Nutrition page.");
    if (coachRecipe === "unreadable") return fail("Couldn't check that recipe against this client's food preferences just now, so nothing was added. Try again.");
    const prefs = rowToPreferences(prefsRes.data as Record<string, unknown>);
    const existing = (existingRow as unknown as MealPlanRow | null) ?? null;

    // Sized to the meal's own target and checked the way the planner does it, then merged into the menu the day's plan really uses (lib/recipe-rail.ts railDropRow: a bare
    // drop on a day with no full plan inherits the day's real macro target, and a carb-cycling day takes the meal in its training-day or rest-day menu).
    const result = railDropRow({
      day: { plan: existing, dailyMacros: dailyMacrosRow ?? null, standing: standingForDate(standingTarget, date) },
      meal: dragged,
      slot,
      diet: libraryDietFor(prefs.dietType, existing?.archetype ?? "omnivore"),
      rules: { allergies: prefs.allergies, intolerances: prefs.intolerances, dislikes: prefs.dislikes, dietType: prefs.dietType },
      youth: youthWording,
      coachRecipe,
    });
    if (!result.ok) return fail(result.reason);
    const merged = result.row;

    const { error: saveError } = await supabase.from("meal_plans").upsert(
      {
        athlete_id: athleteId,
        group_id: groupId,
        log_date: date,
        archetype: merged.archetype,
        meal_count: merged.meal_count,
        include_snack: merged.include_snack,
        carb_cycling: merged.carb_cycling,
        rationale: merged.rationale,
        macros: merged.macros,
        meals: merged.meals,
        created_by: user.id,
      },
      { onConflict: "athlete_id,log_date" }
    );
    setSavingSlot(null);
    if (saveError) {
      setError("Couldn't save that meal — try again.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-1.5">
      {SLOTS.map(({ slot, label }) => {
        const assigned = assignedBySlot[slot] ?? [];
        const isOver = dragOverSlot === slot;
        return (
          <div
            key={slot}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(RECIPE_DRAG_MIME)) return;
              e.preventDefault();
              setDragOverSlot(slot);
            }}
            onDragLeave={() => setDragOverSlot((s) => (s === slot ? null : s))}
            onDrop={(e) => {
              e.preventDefault();
              setDragOverSlot(null);
              const raw = e.dataTransfer.getData(RECIPE_DRAG_MIME);
              if (!raw) return;
              try {
                handleDrop(slot, JSON.parse(raw) as DraggedRecipe);
              } catch {
                // Malformed drag payload — ignore rather than crash the panel.
              }
            }}
            className={`border px-2 py-1.5 min-h-[36px] transition-colors ${
              isOver ? "border-rust bg-rust/10" : "border-dashed border-steel/30"
            } ${savingSlot === slot ? "opacity-50" : ""}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-body text-xs text-steel uppercase tracking-wide">{label}</span>
              {assigned.length === 0 && (
                <span className="font-body text-xs text-steel">drop a recipe</span>
              )}
            </div>
            {assigned.map((name) => (
              <p key={name} className="font-body text-xs text-chalk truncate">
                {name}
              </p>
            ))}
          </div>
        );
      })}
      {error && <p className="font-body text-xs text-rust-ink">{error}</p>}
    </div>
  );
}
