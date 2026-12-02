"use client";

import { useState } from "react";
import { foodMacroLine } from "@/lib/client-meal-view";
import { createBrowserClient } from "@/lib/supabase/client";
import type { GeneratedMeal } from "@/lib/meal-engine";
import { FavoriteStar } from "./favorite-star";
import { FOOD_DATABASE_SOURCE, FOOD_ESTIMATE_SOURCE, type QuickLogFoodSource } from "@/lib/food-estimate-source";

export interface FoodLogEntry {
  id: string;
  mealSlot: string | null;
  status: "ate_it" | "modified" | "skipped" | "quick_log";
  description: string | null;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  // The detail of a searched, custom or saved food (migration 0300); absent on entries logged any other way.
  foodSource?: string | null;
  fdcId?: number | null;
  amountG?: number | null;
  servingLabel?: string | null;
  servingQty?: number | null;
  nutrients?: Record<string, number> | null;
  barcode?: string | null;
}

// The flagship piece of real food logging (calorie_tracking_ux_research_
// and_plan.md, V1) — checking off a coach-prescribed meal instead of
// searching a food database, which is the actual competitive edge no
// consumer tracker can offer. "Ate it" logs the meal's own already-known
// target macros — zero typing, zero AI call, the fastest possible log.
// "Modified"/quick-log route through the AI estimate-then-confirm flow
// instead (see FreeTextFoodLog below) since only then is there real
// uncertainty to resolve.
export function MealCheckoffList({
  athleteId,
  groupId,
  logDate,
  meals,
  initialEntries,
  onEntryLogged,
}: {
  athleteId: string;
  groupId: string;
  logDate: string;
  meals: GeneratedMeal[];
  initialEntries: FoodLogEntry[];
  // Reports every newly-created entry back up so a parent tracking a
  // running daily total (food-log-section.tsx) stays accurate — this
  // component owns its own per-meal display state, but isn't the source
  // of truth for anything aggregated across the whole day.
  onEntryLogged?: (entry: FoodLogEntry) => void;
}) {
  const [entries, setEntries] = useState(initialEntries);
  const [savingSlot, setSavingSlot] = useState<string | null>(null);
  const [modifyingSlot, setModifyingSlot] = useState<string | null>(null);
  // "I ate this" / "Skip" that did not save says so (it used to do nothing).
  const [logError, setLogError] = useState<string | null>(null);

  // Free-form logged foods (status quick_log) can carry a meal name like "snack" too; only entries ticked off against the plan count as the plan's meal being logged.
  const entryBySlot = new Map(entries.filter((e) => e.mealSlot && e.status !== "quick_log").map((e) => [e.mealSlot as string, e]));

  async function logMeal(meal: GeneratedMeal, status: "ate_it" | "skipped") {
    setSavingSlot(meal.spec.id);
    const { proteinTarget, carbsTarget, fatTarget } = meal.spec;
    const calories =
      status === "ate_it" ? Math.round(proteinTarget * 4 + carbsTarget * 4 + fatTarget * 9) : 0;
    const payload = {
      athlete_id: athleteId,
      group_id: groupId,
      log_date: logDate,
      meal_slot: meal.spec.id,
      status,
      calories: status === "ate_it" ? calories : 0,
      protein_g: status === "ate_it" ? proteinTarget : 0,
      carbs_g: status === "ate_it" ? carbsTarget : 0,
      fat_g: status === "ate_it" ? fatTarget : 0,
    };
    const supabase = createBrowserClient();
    setLogError(null);
    const { data, error: logSaveError } = await supabase.from("food_log_entries").insert(payload).select("id").single();
    if (logSaveError || !data) setLogError("That didn't save. Check your connection and tap again.");
    if (data) {
      const newEntry: FoodLogEntry = {
        id: data.id,
        mealSlot: meal.spec.id,
        status,
        description: null,
        calories: payload.calories,
        proteinG: payload.protein_g,
        carbsG: payload.carbs_g,
        fatG: payload.fat_g,
      };
      setEntries((prev) => [...prev.filter((e) => e.mealSlot !== meal.spec.id || e.status === "quick_log"), newEntry]);
      onEntryLogged?.(newEntry);
    }
    setSavingSlot(null);
  }

  function handleModifiedLogged(meal: GeneratedMeal, entry: FoodLogEntry) {
    setEntries((prev) => [...prev.filter((e) => e.mealSlot !== meal.spec.id || e.status === "quick_log"), entry]);
    onEntryLogged?.(entry);
    setModifyingSlot(null);
  }

  // No plan yet: nothing here (CL3, Nov 21: the old placeholder promised a plan that might never come, for a coach who sets macros but no plan).
  if (meals.length === 0) return null;

  return (
    <div className="space-y-2">
      {logError && (
        <p className="font-body text-xs text-rust-ink" role="alert">
          {logError}
        </p>
      )}
      {meals.map((meal) => {
        const logged = entryBySlot.get(meal.spec.id);
        const primaryOption = meal.options[0];
        const saving = savingSlot === meal.spec.id;

        return (
          <div key={meal.spec.id} className="border border-steel/20 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-body text-sm text-chalk truncate">{meal.spec.title}</p>
                {primaryOption && (
                  <p className="font-body text-xs text-steel truncate">{primaryOption.recipeName}</p>
                )}
                <p className="font-body text-xs text-steel mt-0.5">
                  {meal.spec.proteinTarget}p / {meal.spec.carbsTarget}c / {meal.spec.fatTarget}f
                </p>
              </div>
            </div>

            {logged ? (
              <p className="font-body text-xs mt-2 flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    logged.status === "skipped" ? "bg-steel" : "bg-moss"
                  }`}
                />
                {logged.status === "ate_it" && "Logged as eaten"}
                {logged.status === "modified" && `Logged (modified): ${logged.description ?? ""}`}
                {logged.status === "skipped" && "Skipped"}
                {logged.status === "ate_it" && (
                  <span className="ml-2">
                    <FavoriteStar profileId={athleteId} entry={logged} fallbackLabel={primaryOption?.recipeName ?? meal.spec.title} />
                  </span>
                )}
              </p>
            ) : modifyingSlot === meal.spec.id ? (
              <FreeTextFoodLog
                athleteId={athleteId}
                groupId={groupId}
                logDate={logDate}
                mealSlot={meal.spec.id}
                status="modified"
                placeholder="What did you actually have instead?"
                onLogged={(entry) => handleModifiedLogged(meal, entry)}
                onCancel={() => setModifyingSlot(null)}
              />
            ) : (
              <div className="flex items-center gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => logMeal(meal, "ate_it")}
                  disabled={saving}
                  className="h-11 px-3 bg-rust text-graphite font-body text-xs font-medium disabled:opacity-40"
                >
                  Ate it
                </button>
                <button
                  type="button"
                  onClick={() => setModifyingSlot(meal.spec.id)}
                  disabled={saving}
                  className="h-11 px-3 border border-steel/30 text-steel font-body text-xs active:border-rust active:text-rust-ink transition-colors disabled:opacity-40"
                >
                  Modified
                </button>
                <button
                  type="button"
                  onClick={() => logMeal(meal, "skipped")}
                  disabled={saving}
                  className="h-11 px-3 font-body text-xs text-steel disabled:opacity-40"
                >
                  Skip
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Shared AI-estimate-then-confirm flow — used both for "Modified" (tied
// to a specific planned meal) and the standalone quick-log entry point
// below. Always shows the estimate back before saving anything; never
// silently writes an AI guess.
export function FreeTextFoodLog({
  athleteId,
  groupId,
  logDate,
  mealSlot,
  status,
  placeholder,
  onLogged,
  onCancel,
  showNumbers = true,
  proteinOnly = false,
}: {
  athleteId: string;
  groupId: string;
  logDate: string;
  mealSlot: string | null;
  status: "modified" | "quick_log";
  placeholder: string;
  onLogged: (entry: FoodLogEntry) => void;
  onCancel?: () => void;
  // False with food tracking off: the food is saved with its numbers, but none are shown. A young athlete sees protein only.
  showNumbers?: boolean;
  proteinOnly?: boolean;
}) {
  const [text, setText] = useState("");
  const [estimating, setEstimating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<{
    description: string;
    calories: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    // USDA's numbers when every food was found, else an estimate (app/api/ai/parse-food-log, Nov 23); saved with the entry, never shown as a word.
    foodSource?: QuickLogFoodSource;
  } | null>(null);
  const fromDatabase = estimate?.foodSource === FOOD_DATABASE_SOURCE;

  async function handleEstimate() {
    if (!text.trim()) return;
    setEstimating(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/parse-food-log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Couldn't estimate that.");
        return;
      }
      setEstimate(data);
    } finally {
      setEstimating(false);
    }
  }

  async function handleConfirm() {
    if (!estimate) return;
    setSaving(true);
    setError(null);
    const supabase = createBrowserClient();
    const { data, error: saveError } = await supabase
      .from("food_log_entries")
      .insert({
        athlete_id: athleteId,
        group_id: groupId,
        log_date: logDate,
        meal_slot: mealSlot,
        status,
        description: estimate.description,
        calories: estimate.calories,
        protein_g: estimate.proteinG,
        carbs_g: estimate.carbsG,
        fat_g: estimate.fatG,
        food_source: fromDatabase ? FOOD_DATABASE_SOURCE : FOOD_ESTIMATE_SOURCE,
      })
      .select("id")
      .single();
    setSaving(false);
    // A save that did not land keeps the estimate on screen and says so (it used to do nothing at all).
    if (saveError || !data) {
      setError("That didn't save. Your estimate is still here: check your connection and tap Confirm & log again.");
      return;
    }
    if (data) {
      onLogged({
        id: data.id,
        mealSlot,
        status,
        description: estimate.description,
        calories: estimate.calories,
        proteinG: estimate.proteinG,
        carbsG: estimate.carbsG,
        fatG: estimate.fatG,
      });
    }
  }

  return (
    <div className="mt-2 space-y-2">
      {!estimate ? (
        <>
          {/* It only opens on a tap (Modify, Snack or ate out), so the box is ready to type in (audit C18). */}
          <textarea aria-label={placeholder}
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={placeholder}
            rows={2}
            className="w-full bg-graphite border border-steel/30 text-chalk px-2 py-1.5 font-body text-sm focus:outline-none focus:border-rust resize-none"
          />
          {error && <p className="font-body text-xs text-rust-ink">{error}</p>}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleEstimate}
              disabled={estimating || !text.trim()}
              className="h-11 px-3 bg-rust text-graphite font-body text-xs font-medium disabled:opacity-40"
            >
              {estimating ? "Estimating…" : "Estimate"}
            </button>
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[44px] px-2 font-body text-xs text-steel"
              >
                Cancel
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="border border-rust/40 bg-rust/5 p-3">
          <p className="font-body text-sm text-chalk">{estimate.description}</p>
          {showNumbers && (
            <>
              <p className="font-body text-xs text-steel mt-1 [font-variant-numeric:tabular-nums]">{foodMacroLine(estimate, proteinOnly)}</p>
              <p className="font-body text-xs text-steel mt-1" data-quick-log-basis>
                {fromDatabase ? "From the USDA food database, for the amounts you gave." : "Rough estimate — not lab-precise."}
              </p>
            </>
          )}
          {error && (
            <p className="font-body text-xs text-rust-ink mt-1" role="alert">
              {error}
            </p>
          )}
          <div className="flex items-center gap-2 mt-2">
            <button
              type="button"
              onClick={handleConfirm}
              disabled={saving}
              className="h-11 px-3 bg-rust text-graphite font-body text-xs font-medium disabled:opacity-40"
            >
              {saving ? "Saving…" : "Confirm & log"}
            </button>
            <button
              type="button"
              onClick={() => setEstimate(null)}
              disabled={saving}
              className="min-h-[44px] px-2 font-body text-xs text-steel disabled:opacity-40"
            >
              Try again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
