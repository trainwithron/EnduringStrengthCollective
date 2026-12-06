"use client";

import { useState } from "react";
import { foodMacroLine } from "@/lib/client-meal-view";
import { createBrowserClient } from "@/lib/supabase/client";
import { FOOD_DATABASE_SOURCE, FOOD_ESTIMATE_SOURCE, type QuickLogFoodSource } from "@/lib/food-estimate-source";
import type { FoodLogEntry } from "@/lib/food-entry";

// Shared AI-estimate-then-confirm flow — used both for "Modified" (tied
// to a specific planned meal: the plan card's "Ate something else") and the
// standalone quick-log entry point (quick-log-food-button.tsx). Always shows
// the estimate back before saving anything; never silently writes an AI guess.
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
