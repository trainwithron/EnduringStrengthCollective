"use client";

import { useEffect, useId, useRef, useState } from "react";
import { IngredientLine } from "@/components/shared/ingredient-line";
import { foodMacroLine } from "@/lib/client-meal-view";
import type { WeekMeal, WeekOption } from "@/lib/meal-week/types";
import { checkedLine, checkNote, shortTitle, shownOption, type Numbers } from "./view";

// One of the coach's own recipes or starred favourites for "Pick from my recipes": key is the one the engine resolves ("r:<recipe id>", "fav:<star key>").
export interface PickableRecipe {
  key: string;
  name: string;
  slot: string | null;
  favourite: boolean;
}

export type PanelBusy = "edit" | "redo" | "pick" | "lock" | null;

// The selected meal, beside the week (mockup screen 2): its lines, its numbers in plain words, what it was checked against, an ask-the-AI box with quick chips, "Pick from my
// recipes", Lock and "Redo this meal". Every change goes to this meal on every day it repeats, and is checked again before the coach sees it.
export function MealPanel({
  meal,
  option,
  numbers: n,
  portionNote = null,
  days,
  chips,
  recipes,
  busy,
  disabled = false,
  error,
  onAsk,
  onPick,
  onToggleLock,
  onRedo,
}: {
  meal: WeekMeal;
  // The meal at the portions of the day the coach clicked (its lines and its numbers agree); the meal as built when not given.
  option?: WeekOption | null;
  numbers: Numbers;
  // Said when other days have other portions.
  portionNote?: string | null;
  // The days this meal is on ("Mon, Tue, Wed, Sun").
  days: string[];
  // Quick asks for this meal ("Cheaper", "More protein", "Dairy-free", a swap).
  chips: string[];
  // The coach's own recipes for "Pick from my recipes" (null while loading or unreadable).
  recipes: PickableRecipe[] | null;
  busy: PanelBusy;
  // A change to the whole week is running: nothing here can be pressed until it is done (two changes at once would lose one).
  disabled?: boolean;
  error: string | null;
  onAsk: (instruction: string) => void;
  onPick: (recipeKey: string) => void;
  onToggleLock: () => void;
  onRedo: () => void;
}) {
  const [ask, setAsk] = useState("");
  const [picking, setPicking] = useState(false);
  const ids = useId();
  const opt = option === undefined ? shownOption(meal) : option;
  const locked = !!meal.locked;
  const working = busy != null || disabled;
  const note = checkNote(meal.check);

  // (a11y audit Dec 5) A change can give the meal a new key, and the panel is drawn again without the button that was pressed: focus then goes to the meal's name here, not
  // to the top of the page. A meal opened from the week keeps focus on the week (the coach may be looking through the meals).
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (typeof document !== "undefined" && (!document.activeElement || document.activeElement === document.body)) headingRef.current?.focus();
  }, []);

  function submit(text: string) {
    const t = text.trim();
    if (!t || working || locked) return;
    onAsk(t.slice(0, 300));
  }

  // Favourites first, then recipes for this meal's slot (or any slot), then the rest.
  const rank = (r: PickableRecipe) => (r.favourite ? 0 : r.slot === meal.slot || r.slot === "any" ? 1 : 2);
  const ordered = recipes ? [...recipes].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)) : null;

  return (
    <aside aria-label="Selected meal" className="flex-[1_1_360px] min-w-0 bg-surface rounded-card p-[18px] flex flex-col gap-3.5" data-meal-panel>
      <div className="flex flex-col gap-1">
        <span className="font-body text-xs font-semibold uppercase tracking-wider text-steel">
          {shortTitle(meal.spec.title)} · {days.join(", ")}
        </span>
        <h4 ref={headingRef} tabIndex={-1} className="font-body text-xl font-semibold text-chalk break-words focus:outline-none">{opt?.recipeName ?? meal.spec.title}</h4>
        <span className="font-body text-sm text-steel [font-variant-numeric:tabular-nums]">{foodMacroLine(n)}</span>
      </div>

      {portionNote && <p className="font-body text-[13px] text-steel">{portionNote}</p>}

      {opt && opt.ingredients.length > 0 && (
        <ul className="flex flex-col gap-1.5 font-body text-[15px] leading-snug text-chalk">
          {opt.ingredients.map((line, i) => (
            <li key={i} className="break-words">
              <IngredientLine text={line} />
            </li>
          ))}
        </ul>
      )}

      <p className="font-body text-[13px] text-positive flex items-center gap-1.5">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
          <path d="M20 6L9 17l-5-5" />
        </svg>
        {checkedLine(meal.check)}
      </p>
      {note && <p className="font-body text-[13px] text-steel">{note}</p>}

      {locked ? (
        <p className="font-body text-sm text-steel" role="status">Locked: this meal stays as it is when you redo the day or change the bases. Unlock it to change it.</p>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit(ask);
            }}
            className="flex flex-col gap-1.5"
          >
            <label htmlFor={`${ids}-ask`} className="font-body text-sm text-steel">
              Ask the AI to change this meal
            </label>
            <span className="flex gap-2">
              <input
                id={`${ids}-ask`}
                value={ask}
                maxLength={300}
                onChange={(e) => setAsk(e.target.value)}
                placeholder="Make it work cold, no microwave on Fridays"
                className="flex-1 min-w-0 min-h-11 rounded-token-md border border-steel/60 bg-surface-2 text-chalk font-body text-[15px] px-3"
              />
              <button type="submit" disabled={working || !ask.trim()} className="min-h-11 px-4 rounded-token-md bg-rust text-graphite font-body text-sm font-bold disabled:opacity-40">
                {busy === "edit" ? "Changing…" : "Change"}
              </button>
            </span>
          </form>
          <div className="flex flex-wrap gap-2" aria-label="Quick changes" role="group">
            {chips.map((c) => (
              <button key={c} type="button" disabled={working} onClick={() => submit(c)} className="min-h-11 px-3 rounded-token-pill border border-steel/40 font-body text-[13px] font-medium text-chalk disabled:opacity-40">
                {c}
              </button>
            ))}
          </div>
          <p className="font-body text-[13px] text-steel">Changes go to this meal on every day it repeats, and are checked again before you see them.</p>
        </>
      )}

      {error && (
        <p role="alert" className="font-body text-sm text-alert">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2 pt-1 border-t border-steel/30">
        <button
          type="button"
          onClick={() => setPicking((p) => !p)}
          disabled={working || locked}
          aria-expanded={picking}
          className="min-h-11 px-3.5 rounded-token-md border border-steel/30 bg-surface-2 font-body text-sm font-medium text-chalk disabled:opacity-40"
        >
          Pick from my recipes
        </button>
        <button type="button" onClick={onToggleLock} disabled={working} aria-pressed={locked} className="min-h-11 px-3.5 rounded-token-md border border-steel/30 bg-surface-2 font-body text-sm font-medium text-chalk disabled:opacity-40">
          {locked ? "Unlock" : "Lock"}
        </button>
        <button type="button" onClick={onRedo} disabled={working || locked} className="min-h-11 px-3.5 rounded-token-md border border-steel/30 bg-surface-2 font-body text-sm font-medium text-chalk disabled:opacity-40">
          {busy === "redo" ? "Redoing…" : "Redo this meal"}
        </button>
      </div>

      {picking && !locked && (
        <div className="flex flex-col gap-1.5" data-recipe-picker>
          {ordered == null ? (
            <p className="font-body text-sm text-steel">Loading your recipes…</p>
          ) : ordered.length === 0 ? (
            <p className="font-body text-sm text-steel">You have no recipes saved yet.</p>
          ) : (
            <ul className="max-h-64 overflow-y-auto flex flex-col gap-1" aria-label="Your recipes">
              {ordered.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    disabled={working}
                    onClick={() => {
                      setPicking(false);
                      // the list closes with this button in it: focus goes to the meal's name (the Pick button is off while the recipe goes in)
                      headingRef.current?.focus();
                      onPick(r.key);
                    }}
                    className="w-full min-h-11 text-left px-3 rounded-token-md bg-surface-2 font-body text-sm text-chalk disabled:opacity-40"
                  >
                    {r.favourite && <span className="sr-only">Favourite: </span>}
                    {r.favourite && <span aria-hidden="true" className="text-rust-ink">★ </span>}
                    {r.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="font-body text-[13px] text-steel">The recipe is sized to this meal and checked against the client&apos;s allergies before it goes in.</p>
        </div>
      )}
    </aside>
  );
}

// The quick asks for a meal: three fixed ones and, on a meal prep week, a swap of one base carb for the other when the meal has one of them.
export function quickChips(meal: WeekMeal, carbs: string[]): string[] {
  const chips = ["Cheaper", "More protein", "Dairy-free"];
  const opt = shownOption(meal);
  const text = `${opt?.recipeName ?? ""} ${(opt?.ingredients ?? []).join(" ")}`.toLowerCase();
  if (carbs.length >= 2) {
    const [a, b] = carbs.map((c) => c.toLowerCase());
    if (text.includes(a)) chips.push(`Swap ${a} for ${b}`);
    else if (text.includes(b)) chips.push(`Swap ${b} for ${a}`);
  }
  return chips;
}
