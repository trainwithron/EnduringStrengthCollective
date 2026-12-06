"use client";

import { useEffect, useId, useRef, useState } from "react";
import { WEEKDAY_SHORT, type WeekBases, type WeekDraft, type Weekday } from "@/lib/meal-week/types";
import { MealPanel, quickChips, type PanelBusy, type PickableRecipe } from "./meal-panel";
import { mealDayLabels, mealOnDay, shortLine, weekGrid } from "./view";

// The word that names a base food in a template's name: "Chicken breast" → "chicken", "Lean ground turkey" → "turkey".
const CUT_WORDS = new Set(["lean", "extra", "ground", "boneless", "skinless", "fresh", "frozen", "raw", "cooked", "breast", "breasts", "thigh", "thighs", "fillet", "fillets", "mince"]);
export const foodWord = (s: string): string => {
  const words = s.toLowerCase().split(/\s+/).filter(Boolean);
  return words.find((w) => !CUT_WORDS.has(w)) ?? words[0] ?? "";
};

// The meal clicked in the week: its key (the meal on every day it repeats) and the day it was clicked on (the outlined cell).
export interface MealSelection {
  mealKey: string;
  date: string;
}

// What the review screen is doing for the whole week ("day:<weekday>", "bases", "assign", "template").
export type WeekBusy = `day:${Weekday}` | "bases" | "assign" | "template" | null;

// Screen 2 of the AI meal planner (Ron's approved mockup, Dec 2): the week as meal × day (meals that repeat look alike), each day's calories and protein with a check when it
// lands within 5% of the targets, Redo day per day, the bulk-cook bar with Change bases, the selected meal beside it, and Save as template / Assign. The week starts on Sunday
// (the contract's order); a cook day says so in its column.
export function WeekReview({
  firstName,
  draft,
  shoppingItems = null,
  selection,
  onSelect,
  recipes,
  panelBusy,
  panelError,
  weekBusy,
  weekError,
  onBack,
  onAsk,
  onPick,
  onToggleLock,
  onRedoMeal,
  onRedoDay,
  onChangeBases,
  onSaveTemplate,
  onAssign,
  templateStatus,
  assignStatus,
}: {
  firstName: string;
  draft: WeekDraft;
  // How many items the week's shopping list has (null when it could not be worked out).
  shoppingItems?: number | null;
  selection: MealSelection | null;
  onSelect: (s: MealSelection) => void;
  recipes: PickableRecipe[] | null;
  panelBusy: PanelBusy;
  panelError: string | null;
  weekBusy: WeekBusy;
  weekError: string | null;
  onBack: () => void;
  onAsk: (mealKey: string, instruction: string) => void;
  onPick: (mealKey: string, recipeKey: string) => void;
  onToggleLock: (mealKey: string) => void;
  onRedoMeal: (mealKey: string) => void;
  onRedoDay: (weekday: Weekday) => void;
  onChangeBases: (bases: WeekBases) => void;
  onSaveTemplate: (name: string) => void;
  onAssign: () => void;
  templateStatus: string | null;
  assignStatus: string | null;
}) {
  const grid = weekGrid(draft);
  const offTarget = grid.days.filter((d) => !d.onTarget).length;
  const prep = draft.prep;
  const styleLabel = prep.style === "variety" ? "More variety" : "Meal prep";
  const isPrep = prep.style === "prep";
  const busyAny = weekBusy != null || panelBusy != null;
  const ids = useId();
  const cookDays = new Set<Weekday>(isPrep ? prep.cookDays : []);

  const selectedMeal = selection ? draft.meals[selection.mealKey] ?? null : null;

  // A clicked meal's panel is brought into view (on a laptop it opens below the week, off screen: Dec 4 walk-through, W3). Not on first show, and with no animation for
  // someone who asked for reduced motion.
  const rootRef = useRef<HTMLDivElement>(null);
  const selectedKey = selection ? `${selection.mealKey}|${selection.date}` : null;
  const firstShow = useRef(true);
  useEffect(() => {
    if (firstShow.current) {
      firstShow.current = false;
      return;
    }
    if (!selectedKey) return;
    const panel = rootRef.current?.querySelector("[data-meal-panel]");
    if (!panel || typeof panel.scrollIntoView !== "function") return;
    const reduce = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    panel.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
  }, [selectedKey]);

  const [basesOpen, setBasesOpen] = useState(false);
  const [proteinsText, setProteinsText] = useState(prep.bases.proteins.join(", "));
  const [carbsText, setCarbsText] = useState(prep.bases.carbs.join(", "));
  const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 4);

  const defaultTemplateName = `${styleLabel} · ${prep.bases.proteins.slice(0, 2).map(foodWord).join(" + ") || "week"} · ${(draft.days[0]?.targets.calories ?? 0).toLocaleString("en-US")}`;
  const [templateOpen, setTemplateOpen] = useState(false);
  const [templateName, setTemplateName] = useState(defaultTemplateName);

  // (a11y audit Dec 5) The bases and template forms close when they are sent or cancelled, taking the focused button with them: focus goes back to the button that opens each.
  const basesButtonRef = useRef<HTMLButtonElement>(null);
  const templateButtonRef = useRef<HTMLButtonElement>(null);
  const formWasOpen = useRef({ bases: false, template: false });
  // (While the change those forms sent runs, that button is disabled and cannot take focus: the week's heading takes it.)
  const focusBack = (button: HTMLButtonElement | null) => {
    if (button && !button.disabled) button.focus();
    else rootRef.current?.querySelector<HTMLElement>("h3")?.focus();
  };
  useEffect(() => {
    if (formWasOpen.current.bases && !basesOpen) focusBack(basesButtonRef.current);
    if (formWasOpen.current.template && !templateOpen) focusBack(templateButtonRef.current);
    formWasOpen.current = { bases: basesOpen, template: templateOpen };
  }, [basesOpen, templateOpen]);

  // (a11y audit Dec 5) A change to a meal or a day only changed a button's words and the grid: a screen reader is told when it starts and when it is done (errors are alerts already).
  const [doneNote, setDoneNote] = useState("");
  const lastBusy = useRef<string | null>(null);
  const busyNow = panelBusy ?? (weekBusy?.startsWith("day:") ? weekBusy : null);
  useEffect(() => {
    const was = lastBusy.current;
    lastBusy.current = busyNow;
    if (busyNow) setDoneNote("");
    // (a lock says so in the panel itself)
    else if (was && was !== "lock" && !panelError && !weekError) setDoneNote(was.startsWith("day:") ? "The day was redone. Its meals and totals are updated." : "The meal was updated.");
  }, [busyNow, panelError, weekError]);
  const busyDay = busyNow?.startsWith("day:") ? grid.days.find((d) => `day:${d.weekday}` === busyNow)?.label : null;
  const liveNote = busyNow ? (busyDay ? `Redoing ${busyDay}…` : panelBusy === "lock" ? "" : "Changing the meal…") : doneNote;

  return (
    <div ref={rootRef} className="space-y-[18px]" data-ai-week-review>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <button type="button" onClick={onBack} disabled={busyAny} className="self-start min-h-11 font-body text-[13px] text-steel disabled:opacity-40">
            <span aria-hidden="true">‹ </span>Back to the form
          </button>
          <h3 tabIndex={-1} className="focus:outline-none font-display font-bold text-3xl uppercase tracking-wide leading-none text-chalk">
            {firstName}&apos;s week · {styleLabel}
          </h3>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setTemplateOpen(true)} disabled={busyAny} className="min-h-11 px-4 rounded-token-md border border-steel/30 bg-surface font-body text-sm font-medium text-chalk disabled:opacity-40">
            Save as template
          </button>
          <button type="button" onClick={onAssign} disabled={busyAny} className="min-h-11 px-5 rounded-token-md bg-rust text-graphite font-body text-[15px] font-bold disabled:opacity-40" data-assign-week>
            {weekBusy === "assign" ? "Assigning…" : `Assign to ${firstName}`}
          </button>
        </div>
      </header>
      {assignStatus && (
        <p role="status" className="font-body text-sm text-chalk bg-surface-2 rounded-row px-3 py-2">
          {assignStatus}
        </p>
      )}
      {weekError && (
        <p role="alert" className="font-body text-sm text-alert">
          {weekError}
        </p>
      )}
      <p role="status" className="sr-only" data-ai-week-live>
        {liveNote}
      </p>
      {draft.notes.length > 0 && (
        <ul className="font-body text-sm text-steel space-y-1" aria-label="Notes on this week">
          {draft.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}

      {(isPrep || prep.flavours.length > 0 || shoppingItems != null) && (
      <section aria-label="Base foods" className="bg-surface rounded-card px-[18px] py-3.5 flex flex-wrap items-center gap-x-[22px] gap-y-2.5">
        {prep.style === "prep" && prep.bases.proteins.length + prep.bases.carbs.length > 0 && (
          <>
            <span id={`${ids}-bulk`} className="font-body text-[13px] font-semibold uppercase tracking-wider text-steel">Cook in bulk</span>
            <ul className="flex flex-wrap gap-2" aria-labelledby={`${ids}-bulk`}>
              {[...prep.bases.proteins, ...prep.bases.carbs].map((b) => (
                <li key={b} className="min-h-[34px] inline-flex items-center px-3 rounded-token-pill bg-surface-2 font-body text-sm text-chalk">{b}</li>
              ))}
            </ul>
          </>
        )}
        {prep.flavours.length > 0 && (
          <>
            <span className="font-body text-[13px] font-semibold uppercase tracking-wider text-steel">Flavours</span>
            <span className="font-body text-sm text-chalk">{prep.flavours.join(" · ")}</span>
          </>
        )}
        {(isPrep || shoppingItems != null) && (
          <span className="font-body text-sm text-steel ml-auto">
            {[isPrep ? `Cook ${prep.cookDays.map((d) => WEEKDAY_SHORT[d]).join(" + ")}` : "", shoppingItems != null ? `${shoppingItems} items to buy` : ""].filter(Boolean).join(" · ")}
          </span>
        )}
        {/* a variety week cooks nothing ahead: no cook days and no bases to change (Dec 4 audit, M5) */}
        {isPrep && (
        <>
        <button ref={basesButtonRef} type="button" onClick={() => setBasesOpen((o) => !o)} disabled={busyAny} aria-expanded={basesOpen} className="min-h-11 px-3 rounded-token-md border border-steel/30 font-body text-sm font-medium text-chalk disabled:opacity-40">
          Change bases
        </button>
        {basesOpen && (
          <form
            className="basis-full flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const proteins = list(proteinsText);
              const carbs = list(carbsText);
              if (proteins.length === 0 || carbs.length === 0) return;
              setBasesOpen(false);
              onChangeBases({ mode: "coach", proteins, carbs });
            }}
          >
            <label className="flex flex-col gap-1.5 font-body text-sm text-steel flex-1 min-w-[200px]">
              Proteins (comma between)
              <input value={proteinsText} onChange={(e) => setProteinsText(e.target.value)} className="min-h-11 rounded-token-md border border-steel/60 bg-surface-2 text-chalk font-body text-[15px] px-3" />
            </label>
            <label className="flex flex-col gap-1.5 font-body text-sm text-steel flex-1 min-w-[200px]">
              Carbs (comma between)
              <input value={carbsText} onChange={(e) => setCarbsText(e.target.value)} className="min-h-11 rounded-token-md border border-steel/60 bg-surface-2 text-chalk font-body text-[15px] px-3" />
            </label>
            <button type="submit" disabled={busyAny || !list(proteinsText).length || !list(carbsText).length} className="min-h-11 px-4 rounded-token-md bg-rust text-graphite font-body text-sm font-bold disabled:opacity-40">
              Redo the week
            </button>
            <button
              type="button"
              onClick={() => {
                setBasesOpen(false);
                onChangeBases({ mode: "ai" });
              }}
              className="min-h-11 px-3 font-body text-sm font-medium text-rust-ink"
            >
              Let the AI pick new ones
            </button>
            <span className="basis-full font-body text-[13px] text-steel">Locked meals stay as they are.</span>
          </form>
        )}
        {weekBusy === "bases" && (
          <span role="status" className="basis-full font-body text-sm text-steel">
            Redoing the week with the new bases…
          </span>
        )}
        </>
        )}
      </section>
      )}

      <div className="flex flex-wrap gap-[18px] items-start">
        <section aria-labelledby={`${ids}-week`} className="flex-[999_1_600px] min-w-0 bg-surface rounded-card p-2.5 overflow-x-auto">
          <h4 id={`${ids}-week`} className="sr-only">
            The week
          </h4>
          {/* All 7 days fit beside the client list on a 1366 px laptop (W1: at min 880 px Saturday was cut off): narrow fixed columns, small gaps, names wrap. */}
          <table className="min-w-[560px] w-full border-separate [border-spacing:3px] font-body text-xs table-fixed" data-week-grid>
            <colgroup>
              <col className="w-[68px]" />
              {grid.days.map((d) => (
                <col key={d.date} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <td />
                {grid.days.map((d) => (
                  <th key={d.date} scope="col" className="px-1 py-1.5 text-left font-semibold text-chalk align-bottom">
                    {d.label}
                    {d.dayType && <span className="block font-normal text-steel">{d.dayType}</span>}
                    {cookDays.has(d.weekday) && <span className="block font-medium text-rust-ink">Cook day</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.rows.map((row) => (
                <tr key={row.rowId}>
                  <th scope="row" className="px-1 py-2.5 text-left font-semibold text-steel align-top">
                    {row.title}
                  </th>
                  {row.cells.map((cell, i) => {
                    if (!cell) return <td key={i} />;
                    const selected = selection?.mealKey === cell.mealKey;
                    const clicked = selected && selection?.date === cell.date;
                    return (
                      <td key={cell.date} className="align-top p-0">
                        <button
                          type="button"
                          onClick={() => onSelect({ mealKey: cell.mealKey, date: cell.date })}
                          aria-pressed={clicked}
                          aria-label={`${row.title}, ${grid.days[i].label}: ${cell.name}, ${cell.numbers.calories} calories, ${cell.numbers.proteinG} grams protein${cell.locked ? ", locked" : ""}`}
                          className={`w-full min-h-11 text-left rounded-row p-1.5 leading-tight text-chalk ${
                            clicked ? "bg-rust/20 outline outline-2 outline-rust" : selected ? "bg-rust/10" : cell.shade === 0 ? "bg-surface-2" : "bg-surface-2 ring-1 ring-inset ring-steel/50"
                          }`}
                          data-meal-key={cell.mealKey}
                        >
                          <span className="flex items-start gap-1">
                            <span className="flex-1 min-w-0 [overflow-wrap:anywhere]">{cell.name}</span>
                            {cell.locked && (
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true" className="shrink-0 mt-0.5 text-steel">
                                <rect x="5" y="11" width="14" height="10" rx="2" />
                                <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                              </svg>
                            )}
                          </span>
                          <span className="block text-steel [font-variant-numeric:tabular-nums]">{shortLine(cell.numbers)}</span>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr>
                <th scope="row" className="px-1 py-2.5 text-left font-semibold text-steel align-top">
                  Day total
                </th>
                {grid.days.map((d) => (
                  <td key={d.date} className="px-1 py-2 text-chalk align-top [font-variant-numeric:tabular-nums]" data-day-total>
                    {d.totals.calories.toLocaleString("en-US")}
                    <span className={`block ${d.onTarget ? "text-positive" : "text-alert"}`}>
                      {d.totals.proteinG} g {d.onTarget ? "✓" : "· off target"}
                    </span>
                    {/* the day's carbs and fat, from the same totals (W2) */}
                    {/* (a11y audit Dec 5) an aria-label on a plain span is not read by most screen readers: the short form is hidden from them and the words are given instead */}
                    <span className="block text-steel" data-day-carbs-fat aria-hidden="true">
                      {d.totals.carbsG} C · {d.totals.fatG} F
                    </span>
                    <span className="sr-only">{`${d.totals.carbsG} grams carbs, ${d.totals.fatG} grams fat`}</span>
                  </td>
                ))}
              </tr>
              <tr>
                <td />
                {grid.days.map((d) => (
                  <td key={d.date}>
                    <button
                      type="button"
                      onClick={() => onRedoDay(d.weekday)}
                      disabled={busyAny}
                      aria-label={`Redo ${d.label}`}
                      className="min-h-11 px-1 text-left font-body text-xs font-medium text-rust-ink disabled:opacity-40"
                    >
                      {weekBusy === `day:${d.weekday}` ? "Redoing…" : "Redo day"}
                    </button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          <p className="mt-3 mx-1 font-body text-[13px] text-steel">
            {offTarget === 0
              ? `Calories · protein; carbs (C) and fat (F) under each day's total. Every day lands within 5% of ${firstName}'s targets. Click a meal to change it.`
              : `Calories · protein; carbs (C) and fat (F) under each day's total. ${offTarget === 1 ? "1 day is" : `${offTarget} days are`} off target: redo the day or change a meal.`}
          </p>
        </section>

        {selectedMeal ? (
          <MealPanel
            key={selection!.mealKey}
            meal={selectedMeal}
            {...(() => {
              const shown = mealOnDay(draft, selection!.mealKey, selection!.date);
              return { option: shown.option, numbers: shown.numbers, portionNote: shown.varies ? `Portions on ${shown.dayLabel}. Other days are adjusted to their own targets.` : null };
            })()}
            days={mealDayLabels(draft, selection!.mealKey)}
            chips={quickChips(selectedMeal, prep.bases.carbs)}
            recipes={recipes}
            busy={panelBusy}
            disabled={weekBusy != null}
            error={panelError}
            onAsk={(t) => onAsk(selection!.mealKey, t)}
            onPick={(key) => onPick(selection!.mealKey, key)}
            onToggleLock={() => onToggleLock(selection!.mealKey)}
            onRedo={() => onRedoMeal(selection!.mealKey)}
          />
        ) : (
          <aside aria-label="Selected meal" className="flex-[1_1_360px] min-w-0 bg-surface rounded-card p-[18px]">
            <p className="font-body text-sm text-steel">Click a meal in the week to see it, change it, lock it or redo it.</p>
          </aside>
        )}
      </div>

      <section aria-label="Save and reuse" className="bg-surface-2 rounded-card px-[18px] py-3.5 flex flex-wrap items-center gap-x-[18px] gap-y-2.5 font-body text-sm">
        <strong className="text-[15px] text-chalk">Save as template</strong>
        {templateOpen ? (
          <form
            className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]"
            onSubmit={(e) => {
              e.preventDefault();
              const name = templateName.trim();
              if (!name) return;
              setTemplateOpen(false);
              onSaveTemplate(name.slice(0, 80));
            }}
          >
            <label htmlFor={`${ids}-tname`} className="sr-only">
              Template name
            </label>
            <input id={`${ids}-tname`} autoFocus value={templateName} maxLength={80} onChange={(e) => setTemplateName(e.target.value)} className="flex-1 min-w-0 min-h-11 rounded-token-md border border-steel/60 bg-surface text-chalk font-body text-[15px] px-3" />
            <button type="submit" disabled={!templateName.trim() || busyAny} className="min-h-11 px-4 rounded-token-md bg-rust text-graphite font-body text-sm font-bold disabled:opacity-40">
              Save
            </button>
            <button type="button" onClick={() => setTemplateOpen(false)} className="min-h-11 px-3 font-body text-sm text-steel">
              Cancel
            </button>
          </form>
        ) : (
          <>
            <span className="text-steel flex-1 min-w-[240px]">
              &ldquo;{templateName}&rdquo;. Assign it to any client and it rescales to their own targets, then runs the same checks for their allergies.
            </span>
            <button ref={templateButtonRef} type="button" onClick={() => setTemplateOpen(true)} disabled={busyAny} className="min-h-11 px-3 font-body text-sm font-medium text-rust-ink disabled:opacity-40">
              Name and save
            </button>
          </>
        )}
        {weekBusy === "template" && (
          <span role="status" className="basis-full text-steel">
            Saving the template…
          </span>
        )}
        {templateStatus && (
          <span role="status" className="basis-full text-chalk">
            {templateStatus}
          </span>
        )}
      </section>
    </div>
  );
}
