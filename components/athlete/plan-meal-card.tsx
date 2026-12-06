"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { IngredientLine } from "@/components/shared/ingredient-line";
import { choicesFeaturedFirst, type MealEntryPayload, type MealRecipeChoice } from "@/lib/meal-plan-assignment";
import { MEAL_STATE_WORD, caloriesProteinLine, optionMacros, plainMacroLine, splitRecipeLines, type MealState } from "@/lib/client-meal-view";
import { fromPrepLine, prepOf } from "@/lib/meal-prep/view";

// One meal of the plan (spec C2, Ron's approved mockup, Dec 1): the slot, the meal's name and its own numbers, and ONE round check on the right. A meal with several options
// shows "Option 1 of 3 ‹ ›" and the check logs the option showing. Tapping the card opens it: Ingredients (full contrast, the amount bold first), "How to make it" as numbered
// steps in their own section, the numbers in plain words, and the other actions. Status is an icon and a word, never colour alone. Without `onCheck` the card is read-only
// (the calendar day page): no check, no actions.
export function PlanMealCard({
  meal,
  state = null,
  loggedChoiceName = null,
  showNumbers = true,
  proteinOnly = false,
  defaultOpen = false,
  emptied = false,
  busy = false,
  onCheck,
  onUndo,
  onPart,
  onSkip,
  elseSlot,
  logDate = null,
}: {
  meal: MealEntryPayload;
  state?: MealState | null;
  // The option that was logged (by name), so the card shows the option that was eaten.
  loggedChoiceName?: string | null;
  // False with food tracking off: no calories or macros anywhere on the card.
  showNumbers?: boolean;
  // A young athlete's plan: protein only, no calorie framing.
  proteinOnly?: boolean;
  defaultOpen?: boolean;
  // Every option of this meal is hidden by the client's food preferences: the coach is updating it.
  emptied?: boolean;
  busy?: boolean;
  onCheck?: (choice: MealRecipeChoice | null) => void;
  onUndo?: () => void;
  onPart?: (choice: MealRecipeChoice | null, share: 0.5 | 0.75) => void;
  onSkip?: () => void;
  // "Ate something else": the free-text log, rendered by the parent when it is open.
  elseSlot?: { open: boolean; toggle: () => void; form: ReactNode };
  // The plan's day (YYYY-MM-DD). The "From <day> prep" line needs it: which cook day feeds this date, and none on a day no prep covers.
  logDate?: string | null;
}) {
  const choices = choicesFeaturedFirst(meal);
  const loggedIndex = loggedChoiceName ? choices.findIndex((c) => c.recipeName === loggedChoiceName) : -1;
  const [index, setIndex] = useState(loggedIndex >= 0 ? loggedIndex : 0);
  const [open, setOpen] = useState(defaultOpen);
  const [partOpen, setPartOpen] = useState(false);
  const choice = choices[index] ?? null;
  const name = choice?.recipeName ?? meal.title;
  const numbers = optionMacros(meal, choice);
  const { ingredients, steps } = splitRecipeLines(choice?.ingredients ?? []);
  const logged = state != null;
  const interactive = !!onCheck;
  // An option from a meal-prep week: which prep it comes from, the portion and the fresh add-ons (Ron, Dec 2: the AI meal planner).
  const prepLine = emptied || !logDate ? null : fromPrepLine(prepOf(choice), meal.title, logDate);
  // Unique on the page (a training-day and a rest-day menu can share a meal id).
  const bodyId = `meal-body-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  // (a11y audit Dec 5) Logging a meal from its actions (part, skipped, something else) takes those buttons away, and the check is off while it saves: when focus was lost that
  // way it goes to the meal's check, which now says what was logged (and undoes it).
  const checkRef = useRef<HTMLButtonElement>(null);
  const wasLogged = useRef(logged);
  useEffect(() => {
    if (wasLogged.current === logged) return;
    wasLogged.current = logged;
    if (!document.activeElement || document.activeElement === document.body) checkRef.current?.focus();
  }, [logged]);

  return (
    <article className="bg-surface rounded-card border border-steel/20" data-plan-meal={meal.mealId}>
      <div className="flex items-start gap-3 p-4">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={open && !emptied ? bodyId : undefined}
          className="flex-1 min-w-0 text-left min-h-11"
        >
          <span className="block font-body text-xs font-semibold uppercase tracking-wide text-steel">{meal.title}</span>
          <span className="block font-body text-[17px] font-semibold text-chalk leading-snug mt-0.5 break-words">{emptied ? "Your coach is updating this meal." : name}</span>
          {showNumbers && !emptied && (
            <span className="block font-body text-[15px] text-steel mt-0.5 [font-variant-numeric:tabular-nums]">{caloriesProteinLine(numbers, proteinOnly)}</span>
          )}
          {state && (
            <span className="mt-1 inline-flex items-center gap-1.5 font-body text-sm text-chalk" data-meal-state={state}>
              <StateIcon state={state} />
              {MEAL_STATE_WORD[state]}
            </span>
          )}
        </button>
        {interactive && !emptied && (
          <button
            ref={checkRef}
            type="button"
            onClick={() => (logged ? onUndo?.() : onCheck?.(choice))}
            disabled={busy}
            aria-pressed={state === "eaten"}
            aria-label={logged ? `Undo: ${meal.title}, ${name}, ${MEAL_STATE_WORD[state!].toLowerCase()}` : `Mark ${meal.title}, ${name}, as eaten`}
            className={`shrink-0 w-11 h-11 rounded-full border-2 flex items-center justify-center disabled:opacity-40 ${
              state === "eaten" ? "bg-moss border-moss text-graphite" : logged ? "border-steel text-chalk" : "border-steel/60 text-transparent"
            }`}
            data-meal-check
          >
            <StateIcon state={state ?? "eaten"} />
          </button>
        )}
      </div>

      {prepLine && (
        <p className="mx-4 -mt-1 mb-3 px-3 py-2 rounded-card border-l-4 border-moss bg-moss/15 font-body text-[15px] text-chalk leading-snug break-words" data-from-prep>
          {prepLine}
        </p>
      )}

      {choices.length > 1 && !emptied && (
        <div className="flex items-center justify-between gap-2 px-4 -mt-2 pb-2" data-option-switcher>
          <button
            type="button"
            onClick={() => setIndex((i) => (i - 1 + choices.length) % choices.length)}
            disabled={logged}
            aria-label="Previous option"
            className="w-11 h-11 flex items-center justify-center font-body text-lg text-chalk disabled:opacity-30"
          >
            ‹
          </button>
          <span className="font-body text-sm text-chalk [font-variant-numeric:tabular-nums]" aria-live="polite">
            Option {index + 1} of {choices.length}
          </span>
          <button
            type="button"
            onClick={() => setIndex((i) => (i + 1) % choices.length)}
            disabled={logged}
            aria-label="Next option"
            className="w-11 h-11 flex items-center justify-center font-body text-lg text-chalk disabled:opacity-30"
          >
            ›
          </button>
        </div>
      )}

      {open && !emptied && (
        <div id={bodyId} className="border-t border-steel/15 px-4 py-3 space-y-4">
          {ingredients.length > 0 && (
            <section>
              <h3 className="font-body text-sm font-semibold text-chalk mb-1.5">Ingredients</h3>
              <ul className="space-y-1">
                {
                  // Always text (only an exact <strong> shows bold): a coach can write any text into a plan a client opens, so a line is never HTML.
                  ingredients.map((line, j) => (
                    <li key={j} className="font-body text-base text-chalk leading-snug break-words">
                      <IngredientLine text={line} />
                    </li>
                  ))
                }
              </ul>
            </section>
          )}
          {steps.length > 0 && (
            <section>
              <h3 className="font-body text-sm font-semibold text-chalk mb-1.5">How to make it</h3>
              <ol className="list-decimal pl-5 space-y-1">
                {steps.map((s, j) => (
                  <li key={j} className="font-body text-base text-chalk leading-snug break-words">
                    {s}
                  </li>
                ))}
              </ol>
            </section>
          )}
          {showNumbers && (
            <p className="font-body text-[15px] text-chalk [font-variant-numeric:tabular-nums]">
              {proteinOnly ? `Protein ${numbers.proteinG} g` : `${plainMacroLine(numbers)} · ${numbers.calories.toLocaleString("en-US")} calories`}
            </p>
          )}
          {interactive && !logged && (
            <div className="flex flex-wrap items-center gap-2" data-meal-actions>
              {partOpen ? (
                <>
                  <span className="font-body text-sm text-chalk">How much?</span>
                  {([0.5, 0.75] as const).map((share) => (
                    <button
                      key={share}
                      type="button"
                      onClick={() => onPart?.(choice, share)}
                      disabled={busy}
                      className="min-h-11 min-w-11 px-3 border border-steel/40 rounded-token-pill font-body text-sm text-chalk disabled:opacity-40"
                    >
                      {share === 0.5 ? "½" : "¾"}
                    </button>
                  ))}
                  <button type="button" onClick={() => setPartOpen(false)} className="min-h-11 px-3 font-body text-sm text-steel">
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => setPartOpen(true)} disabled={busy} className="min-h-11 px-3 border border-steel/40 rounded-token-pill font-body text-sm text-chalk disabled:opacity-40">
                    Ate part of it
                  </button>
                  <button type="button" onClick={() => onSkip?.()} disabled={busy} className="min-h-11 px-3 border border-steel/40 rounded-token-pill font-body text-sm text-chalk disabled:opacity-40">
                    Skipped
                  </button>
                  {elseSlot && (
                    <button type="button" onClick={elseSlot.toggle} disabled={busy} aria-expanded={elseSlot.open} className="min-h-11 px-3 border border-steel/40 rounded-token-pill font-body text-sm text-chalk disabled:opacity-40">
                      Ate something else
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          {elseSlot?.open && !logged && elseSlot.form}
        </div>
      )}
    </article>
  );
}

// The state's icon (always with its word, or as the check itself).
function StateIcon({ state }: { state: MealState }) {
  const path =
    state === "eaten" ? "M5 12.5l4.5 4.5L19 7.5" : state === "skipped" ? "M6 12h12" : state === "part" ? "M12 4a8 8 0 0 1 0 16z" : "M12 6v12M6 12h12";
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill={state === "part" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  );
}
