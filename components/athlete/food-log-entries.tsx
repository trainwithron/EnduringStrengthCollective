"use client";

import { confirmDialog } from "@/components/shared/confirm-dialog";
import { foodMacroLine } from "@/lib/client-meal-view";
import { useState } from "react";
import { createBrowserClient } from "@/lib/supabase/client";
import { bestEffort } from "@/lib/saved";
import type { FoodLogEntry } from "./meal-checkoff-list";
import { FavoriteStar } from "./favorite-star";
import {
  MEAL_SLOTS,
  MEAL_SLOT_LABEL,
  copyRows,
  deleteEntry,
  insertCopies,
  rescaleEntryPatch,
  updateEntry,
  type MealSlot,
} from "@/lib/food-entry";
import { servingText } from "@/lib/food-serving";
import { FoodNutrientPanel } from "@/components/nutrition/food-nutrient-panel";
import { itemInsertRow, itemsFromEntries } from "@/lib/saved-meal";
import { checkMacros, parseNumberField } from "@/lib/food-validation";
import { addDaysToKey } from "@/lib/date-key";
import { CopyYesterdayButton } from "./copy-yesterday-button";

// What the client logged today, by meal: each entry can be edited (the number of servings for a searched food; the name and numbers for anything else) or deleted, and a meal
// can be copied from yesterday or to another day. Planned meals ticked off from the coach's plan stay on the plan cards above; this list is the free-form log.
const isFreeForm = (e: FoodLogEntry) => e.status === "quick_log";
const slotKey = (e: FoodLogEntry): MealSlot | "other" => ((MEAL_SLOTS as readonly string[]).includes(e.mealSlot ?? "") ? (e.mealSlot as MealSlot) : "other");

export function FoodLogEntries({
  athleteId,
  groupId,
  logDate,
  entries,
  onAdded,
  onChanged,
  onDeleted,
  isToday = true,
  showCopyYesterday = true,
  proteinOnly = false,
}: {
  athleteId: string;
  groupId: string;
  logDate: string;
  entries: FoodLogEntry[];
  onAdded: (added: FoodLogEntry[]) => void;
  onChanged: (entry: FoodLogEntry) => void;
  onDeleted: (id: string) => void;
  // Whether the day shown is today (the day switcher can show another): the copy button then says "Copy the day before".
  isToday?: boolean;
  // The client Nutrition page shows Copy yesterday with the ways to log instead (food-log-section.tsx); elsewhere it heads this list.
  showCopyYesterday?: boolean;
  // A young athlete: each food shows its protein only (no calorie framing).
  proteinOnly?: boolean;
}) {
  const mine = entries.filter(isFreeForm);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copyFor, setCopyFor] = useState<MealSlot | "other" | null>(null);
  const [copyDate, setCopyDate] = useState(addDaysToKey(logDate, 1));
  const [saveFor, setSaveFor] = useState<MealSlot | "other" | null>(null);
  const [mealName, setMealName] = useState("");

  // Saves what is in one meal as a named meal to log again in one tap (my-foods-panel.tsx).
  async function saveAsMeal(group: FoodLogEntry[]) {
    const name = mealName.trim();
    if (busy) return;
    if (name === "") {
      setNotice("Give the meal a name.");
      return;
    }
    const items = itemsFromEntries(group);
    if (items.length === 0) {
      setNotice("There is nothing with numbers in this meal to save.");
      return;
    }
    setBusy(true);
    setNotice(null);
    const supabase = createBrowserClient();
    const { data: meal, error: mealError } = await supabase.from("saved_meals").insert({ athlete_id: athleteId, name: name.slice(0, 120) }).select("id").single();
    if (mealError || !meal) {
      setBusy(false);
      setNotice(mealError?.message?.includes("limit of 300") ? "You have reached the limit of 300 saved meals. Delete some you no longer use." : "That didn't save. Try again.");
      return;
    }
    const { error: itemsError } = await supabase.from("saved_meal_items").insert(items.map((i) => itemInsertRow(meal.id as string, i)));
    if (itemsError) {
      // Do not leave an empty meal behind.
      await bestEffort(supabase.from("saved_meals").delete().eq("id", meal.id));
      setBusy(false);
      setNotice("That didn't save. Try again.");
      return;
    }
    setBusy(false);
    setSaveFor(null);
    setMealName("");
    setNotice(`Saved "${name}". Find it under My foods and saved meals.`);
  }

  async function copyMeal(slot: MealSlot | "other", group: FoodLogEntry[]) {
    if (busy) return;
    if (!copyDate) return;
    setBusy(true);
    setNotice(null);
    const rows = copyRows(group, { athleteId, groupId, toDate: copyDate });
    const added = await insertCopies(createBrowserClient(), rows);
    setBusy(false);
    setCopyFor(null);
    if (!added) {
      setNotice("That didn't copy. Try again.");
      return;
    }
    if (copyDate === logDate) onAdded(added);
    setNotice(`Copied ${slot === "other" ? "these" : MEAL_SLOT_LABEL[slot].toLowerCase()} entries to ${copyDate}.`);
  }

  const groups: { slot: MealSlot | "other"; label: string; items: FoodLogEntry[] }[] = [
    ...MEAL_SLOTS.map((s) => ({ slot: s as MealSlot | "other", label: MEAL_SLOT_LABEL[s], items: mine.filter((e) => slotKey(e) === s) })),
    { slot: "other" as const, label: "Other", items: mine.filter((e) => slotKey(e) === "other") },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="space-y-3" data-testid="food-log-entries">
      {(showCopyYesterday || notice) && (
        <div className="flex flex-wrap items-center gap-2">
          {showCopyYesterday && <CopyYesterdayButton athleteId={athleteId} groupId={groupId} logDate={logDate} isToday={isToday} onAdded={onAdded} />}
          {notice && <p className="font-body text-xs text-steel" role="status">{notice}</p>}
        </div>
      )}

      {groups.length > 0 && <h2 className="font-body text-[15px] font-semibold text-chalk">{isToday ? "Today's log" : "Logged"}</h2>}
      {groups.map((g) => (
        <section key={g.slot} className="bg-surface rounded-card p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-body text-[13px] font-semibold text-steel">{g.label}</h3>
            <div className="flex items-center">
              <button type="button" onClick={() => { setSaveFor(saveFor === g.slot ? null : g.slot); setCopyFor(null); setMealName(g.label === "Other" ? "" : g.label); }} className="min-h-[44px] px-2 font-body text-xs text-steel underline">
                Save as a meal
              </button>
              <button type="button" onClick={() => { setCopyFor(copyFor === g.slot ? null : g.slot); setSaveFor(null); }} className="min-h-[44px] px-2 font-body text-xs text-steel underline">
                Copy to another day
              </button>
            </div>
          </div>
          {saveFor === g.slot && (
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <input type="text" value={mealName} onChange={(e) => setMealName(e.target.value)} maxLength={120} placeholder="Name this meal" aria-label="Meal name" className="flex-1 min-w-[10rem] min-h-[44px] bg-surface border border-steel/30 px-3 font-body text-sm text-chalk" />
              <button type="button" onClick={() => saveAsMeal(g.items)} disabled={busy} className="min-h-[44px] px-3 bg-rust text-graphite font-body text-xs font-medium disabled:opacity-40">
                Save meal
              </button>
            </div>
          )}
          {copyFor === g.slot && (
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <input type="date" value={copyDate} onChange={(e) => setCopyDate(e.target.value)} aria-label="Copy to day" className="min-h-[44px] bg-surface border border-steel/30 px-2 font-body text-sm text-chalk" />
              <button type="button" onClick={() => copyMeal(g.slot, g.items)} disabled={busy || !copyDate} className="min-h-[44px] px-3 bg-rust text-graphite font-body text-xs font-medium disabled:opacity-40">
                Copy
              </button>
            </div>
          )}
          <ul className="space-y-1.5">
            {g.items.map((e) => (
              <EntryRow key={e.id} entry={e} athleteId={athleteId} onChanged={onChanged} onDeleted={onDeleted} proteinOnly={proteinOnly} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function EntryRow({
  entry,
  athleteId,
  onChanged,
  onDeleted,
  proteinOnly = false,
}: {
  entry: FoodLogEntry;
  athleteId: string;
  onChanged: (entry: FoodLogEntry) => void;
  onDeleted: (id: string) => void;
  proteinOnly?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // a searched food: its amount can be changed. A drink logged by volume has no gram amount, only its serving (step 223).
  const searched = !!entry.nutrients && !!entry.servingQty && (!!entry.amountG || !!entry.servingLabel);
  const [qty, setQty] = useState(String(entry.servingQty ?? 1));
  const [name, setName] = useState(entry.description ?? "");
  const [cal, setCal] = useState(String(entry.calories ?? ""));
  const [pro, setPro] = useState(String(entry.proteinG ?? ""));
  const [carb, setCarb] = useState(String(entry.carbsG ?? ""));
  const [fat, setFat] = useState(String(entry.fatG ?? ""));
  const [warning, setWarning] = useState<string | null>(null);

  async function save() {
    if (busy) return;
    setError(null);
    const supabase = createBrowserClient();
    if (searched) {
      const n = Number(qty);
      const patch = rescaleEntryPatch(entry, n);
      if (!patch) {
        setError("Enter an amount greater than zero.");
        return;
      }
      setBusy(true);
      const ok = await updateEntry(supabase, entry.id, patch);
      setBusy(false);
      if (!ok) {
        setError("That didn't save. Try again.");
        return;
      }
      onChanged({ ...entry, amountG: patch.amount_g, servingQty: patch.serving_qty, calories: patch.calories, proteinG: patch.protein_g, carbsG: patch.carbs_g, fatG: patch.fat_g, nutrients: patch.nutrients });
      setEditing(false);
      return;
    }
    const nums = { calories: parseNumberField(cal), proteinG: parseNumberField(pro), carbsG: parseNumberField(carb), fatG: parseNumberField(fat) };
    if ([nums.calories, nums.proteinG, nums.carbsG, nums.fatG].some((v) => v != null && Number.isNaN(v))) {
      setError("Use numbers only.");
      return;
    }
    const check = checkMacros(nums);
    if (check.errors.length > 0) {
      setError(check.errors[0]);
      return;
    }
    // A warning is shown once; saving again confirms it.
    if (check.warnings.length > 0 && warning !== check.warnings[0]) {
      setWarning(check.warnings[0]);
      return;
    }
    if (name.trim() === "") {
      setError("Give it a name.");
      return;
    }
    setBusy(true);
    const patch = { description: name.trim().slice(0, 160), calories: nums.calories, protein_g: nums.proteinG, carbs_g: nums.carbsG, fat_g: nums.fatG };
    const ok = await updateEntry(supabase, entry.id, patch);
    setBusy(false);
    if (!ok) {
      setError("That didn't save. Try again.");
      return;
    }
    onChanged({ ...entry, description: patch.description, calories: nums.calories, proteinG: nums.proteinG, carbsG: nums.carbsG, fatG: nums.fatG });
    setWarning(null);
    setEditing(false);
  }

  async function remove() {
    if (busy) return;
    if (!await confirmDialog(`Delete "${entry.description ?? "this entry"}" from your log?`)) return;
    setBusy(true);
    const ok = await deleteEntry(createBrowserClient(), entry.id);
    setBusy(false);
    if (!ok) {
      setError("That didn't delete. Try again.");
      return;
    }
    onDeleted(entry.id);
  }

  if (editing) {
    return (
      <li className="border border-steel/25 p-2.5 space-y-2">
        {searched ? (
          <label className="block">
            <span className="block font-body text-xs text-steel mb-1">
              {entry.amountG
                ? `Number of servings of ${entry.servingLabel} (${servingText({ servingLabel: entry.servingLabel ?? null, servingQty: 1, amountG: entry.amountG / (entry.servingQty ?? 1) })})`
                : entry.servingLabel === "ml"
                  ? "Amount in ml"
                  : `Number of servings of ${entry.servingLabel}`}
            </span>
            <input type="number" inputMode="decimal" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Servings" className="w-28 min-h-[44px] bg-surface border border-steel/30 px-3 font-body text-sm text-chalk" />
          </label>
        ) : (
          <>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" maxLength={160} className="w-full min-h-[44px] bg-surface border border-steel/30 px-3 font-body text-sm text-chalk" />
            <div className="grid grid-cols-2 gap-2">
              {[
                ["Calories", cal, setCal],
                ["Protein (g)", pro, setPro],
                ["Carbs (g)", carb, setCarb],
                ["Fat (g)", fat, setFat],
              ].map(([label, value, set]) => (
                <label key={label as string} className="block">
                  <span className="block font-body text-xs text-steel mb-1">{label as string}</span>
                  <input type="text" inputMode="decimal" value={value as string} onChange={(e) => (set as (v: string) => void)(e.target.value)} aria-label={label as string} className="w-full min-h-[44px] bg-surface border border-steel/30 px-3 font-body text-sm text-chalk" />
                </label>
              ))}
            </div>
          </>
        )}
        {warning && <p className="font-body text-xs text-amber-400" role="alert">{warning}</p>}
        {error && <p className="font-body text-xs text-rust-ink" role="alert">{error}</p>}
        <div className="flex items-center gap-2">
          <button type="button" onClick={save} disabled={busy} className="min-h-[44px] px-4 bg-rust text-graphite font-body text-xs font-medium disabled:opacity-40">
            {warning ? "Save anyway" : "Save"}
          </button>
          <button type="button" onClick={() => { setEditing(false); setError(null); setWarning(null); }} className="min-h-[44px] px-3 font-body text-xs text-steel">
            Cancel
          </button>
        </div>
      </li>
    );
  }

  return (
    <li className="border border-steel/15 p-2.5">
      <p className="font-body text-sm text-chalk">{entry.description}</p>
      {searched && <p className="font-body text-xs text-steel mt-0.5">{servingText({ servingLabel: entry.servingLabel ?? null, servingQty: entry.servingQty ?? null, amountG: entry.amountG ?? null })}</p>}
      <p className="font-body text-xs text-steel mt-0.5 [font-variant-numeric:tabular-nums]">
        {foodMacroLine(entry, proteinOnly)}
      </p>
      <FoodNutrientPanel nutrients={entry.nutrients} />
      <div className="flex flex-wrap items-center gap-1 mt-1">
        <FavoriteStar profileId={athleteId} entry={entry} />
        <button type="button" onClick={() => setEditing(true)} aria-label={`Edit ${entry.description ?? "this entry"}`} className="min-h-[44px] px-2 font-body text-xs text-steel underline">
          Edit
        </button>
        <button type="button" onClick={remove} disabled={busy} aria-label={`Delete ${entry.description ?? "this entry"}`} className="min-h-[44px] px-2 font-body text-xs text-steel underline disabled:opacity-50">
          Delete
        </button>
      </div>
      {error && <p className="font-body text-xs text-rust-ink" role="alert">{error}</p>}
    </li>
  );
}
