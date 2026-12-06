"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ALLERGY_LABELS, DIET_LABELS } from "@/lib/nutrition-preferences";
import { DIET_TYPES, type DietType } from "@/lib/meal-templates/types";
import { WEEKDAY_SHORT, type WeekBases, type WeekStyle, type WeekTargets, type Weekday } from "@/lib/meal-week/types";
import { ALLERGY_WORD, MENTION_NAME, pendingMentions, withDismissed } from "./note-mentions";
import { dayLabel, MAX_TRAINING_DAYS, MIN_TRAINING_DAYS, targetLines, weekTargetsFor } from "./view";

// Screen 1 of the AI meal planner (Ron's approved mockup, Dec 2): the client's targets (never changed by the plan), what they want, and how to build the week. Prefilled from
// the client's saved preferences; the saved allergies stay (a build can add foods to avoid, never drop one the client gave).
export interface WeekFormValues {
  // Main meals, 2-6 (the snack is separate).
  mealsPerDay: number;
  includeSnack: boolean;
  diet: DietType;
  // Foods to avoid added for this week only (the saved allergies, intolerances and dislikes always apply).
  extraAvoid: string[];
  likes: string[];
  // Context for the AI only: never a rule by itself. The allergen groups it mentions are asked about under it (note-mentions.ts).
  notes: string;
  // The groups the coach answered "No, it's fine" for, each with the note text it was answered for.
  dismissedMentions?: Record<string, string>;
  style: WeekStyle;
  simpleAndCheap: boolean;
  useMyRecipesFirst: boolean;
  cookDays: Weekday[];
  bases: WeekBases;
  // High carb training / low carb rest days (as the per-meal builder offers), and which weekdays are training days.
  carbCycling: boolean;
  trainingDays: Weekday[];
}

// Carb cycling is never used on a carnivore diet (the per-meal builder does the same).
export const cyclingOn = (v: Pick<WeekFormValues, "carbCycling" | "diet">): boolean => v.carbCycling && v.diet !== "carnivore";

export const DEFAULT_COOK_DAYS: Weekday[] = [0, 3];

export function WeekForm({
  firstName,
  weekStart,
  targets,
  trainingDaysNote = null,
  savedAvoid,
  covered = [],
  onAddAllergy,
  initial,
  busy = false,
  blocked = null,
  onBuild,
}: {
  firstName: string;
  weekStart: string;
  targets: WeekTargets;
  // Where the training days came from, said under them ("From Sam's programs"); null when they are a default.
  trainingDaysNote?: string | null;
  // The client's saved allergies, intolerances and dislikes, labelled ("Mushrooms (dislikes)").
  savedAvoid: { label: string; kind: "allergy" | "intolerance" | "dislike" }[];
  // The allergen groups the saved allergies and intolerances already keep out (note-mentions.ts coveredGroups): the note is not asked about them.
  covered?: string[];
  // [Add egg allergy]: saves the group on the client's allergies; resolves to null, or the reason it could not be saved.
  onAddAllergy?: (group: string) => Promise<string | null>;
  initial: WeekFormValues;
  busy?: boolean;
  // Why nothing can be built (food rules unreadable, allergies never asked); the button is off and this says why.
  blocked?: string | null;
  onBuild: (values: WeekFormValues) => void;
}) {
  const [v, setV] = useState<WeekFormValues>(initial);
  const [cookOpen, setCookOpen] = useState(false);
  const [basesMine, setBasesMine] = useState(initial.bases.mode === "coach");
  const [proteinsText, setProteinsText] = useState(initial.bases.mode === "coach" ? initial.bases.proteins.join(", ") : "");
  const [carbsText, setCarbsText] = useState(initial.bases.mode === "coach" ? initial.bases.carbs.join(", ") : "");
  const set = <K extends keyof WeekFormValues>(k: K, val: WeekFormValues[K]) => setV((p) => ({ ...p, [k]: val }));
  const ids = useId();
  // The allergens the note mentions that the coach has not answered yet: kept out of this build as allergies until they do.
  const pending = pendingMentions(v.notes, covered, v.dismissedMentions ?? {});
  const [adding, setAdding] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  async function addAllergy(group: string) {
    if (!onAddAllergy || adding) return;
    setAdding(group);
    setAddError(null);
    const problem = await onAddAllergy(group);
    setAdding(null);
    setAddError(problem);
  }
  const dismiss = (group: string) => set("dismissedMentions", withDismissed(v.dismissedMentions, group, v.notes));

  // (a11y audit Dec 5) Controls that take themselves away when pressed hand focus on: an answered note question goes back to the note, and switching who picks the base foods
  // goes to what replaced the button.
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const proteinsRef = useRef<HTMLInputElement>(null);
  const chooseBasesRef = useRef<HTMLButtonElement>(null);
  const basesToggled = useRef(false);
  useEffect(() => {
    if (!basesToggled.current) return;
    basesToggled.current = false;
    (basesMine ? proteinsRef.current : chooseBasesRef.current)?.focus();
  }, [basesMine]);
  const pendingCount = pending.length;
  const lastPending = useRef(pendingCount);
  useEffect(() => {
    if (pendingCount < lastPending.current && (!document.activeElement || document.activeElement === document.body)) notesRef.current?.focus();
    lastPending.current = pendingCount;
  }, [pendingCount]);

  const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 4);
  const basesValid = !basesMine || (list(proteinsText).length > 0 && list(carbsText).length > 0);
  const cycling = cyclingOn(v);
  const trainingOk = !cycling || (v.trainingDays.length >= MIN_TRAINING_DAYS && v.trainingDays.length <= MAX_TRAINING_DAYS);
  const canBuild = !busy && !blocked && v.cookDays.length > 0 && basesValid && trainingOk;
  // The targets the week is built to: the standing one, or its training-day and rest-day split.
  const shownTargets = targets.daily ? weekTargetsFor(targets.daily, cycling, v.trainingDays) : targets;

  function submit() {
    if (!canBuild) return;
    onBuild({ ...v, bases: basesMine ? { mode: "coach", proteins: list(proteinsText), carbs: list(carbsText) } : { mode: "ai" } });
  }

  return (
    <div className="space-y-5" data-ai-week-form>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h3 tabIndex={-1} className="font-display font-bold text-3xl uppercase tracking-wide leading-none text-chalk focus:outline-none">Build a meal plan</h3>
        <span className="font-body text-sm text-steel">Week of {dayLabel(weekStart)}</span>
      </header>

      <section aria-label="Targets" className="bg-surface rounded-card px-5 py-4 flex flex-wrap items-center gap-x-7 gap-y-3 [font-variant-numeric:tabular-nums]">
        <span className="font-body text-[13px] font-semibold uppercase tracking-wider text-steel">{firstName}&apos;s targets</span>
        {targetLines(shownTargets).map(({ label, macros }) => (
          <span key={label ?? "daily"} className="flex flex-wrap items-center gap-x-7 gap-y-1">
            {label && <span className="font-body text-sm text-steel">{label}</span>}
            <span className="font-body text-base text-chalk"><strong>{macros.calories.toLocaleString("en-US")}</strong> calories</span>
            <span className="font-body text-base text-chalk">Protein <strong>{macros.protein} g</strong></span>
            <span className="font-body text-base text-chalk">Carbs <strong>{macros.carbs} g</strong></span>
            <span className="font-body text-base text-chalk">Fat <strong>{macros.fats} g</strong></span>
          </span>
        ))}
        <span className="font-body text-sm text-steel ml-auto">
          {shownTargets.train && !targets.train
            ? `Split from ${firstName}'s standing target · the same calories over the week`
            : `From ${firstName}'s profile · not changed by this plan`}
        </span>
      </section>

      <div className="flex flex-wrap gap-5">
        <section aria-labelledby={`${ids}-wants`} className="flex-[999_1_520px] min-w-0 bg-surface rounded-card p-5 flex flex-col gap-[18px]">
          <h4 id={`${ids}-wants`} className="font-body text-lg font-semibold text-chalk">What {firstName} wants</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="flex flex-col gap-1.5 font-body text-sm text-steel">
              Meals a day
              <select
                value={`${v.mealsPerDay}:${v.includeSnack ? 1 : 0}`}
                onChange={(e) => {
                  const [n, s] = e.target.value.split(":");
                  setV((p) => ({ ...p, mealsPerDay: Number(n), includeSnack: s === "1" }));
                }}
                className="min-h-11 rounded-token-md border border-steel/60 bg-surface-2 text-chalk font-body text-[15px] px-2.5"
              >
                {[2, 3, 4, 5, 6].flatMap((n) => [0, 1].map((s) => (
                  <option key={`${n}:${s}`} value={`${n}:${s}`}>{`${n} meals${s ? " + 1 snack" : ""}`}</option>
                )))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 font-body text-sm text-steel">
              Diet
              <select value={v.diet} onChange={(e) => set("diet", e.target.value as DietType)} className="min-h-11 rounded-token-md border border-steel/60 bg-surface-2 text-chalk font-body text-[15px] px-2.5">
                {DIET_TYPES.map((d) => (
                  <option key={d} value={d}>{DIET_LABELS[d]}</option>
                ))}
              </select>
            </label>
          </div>

          <ChipList
            label="Allergies and foods to avoid"
            fixed={savedAvoid.map((a) => (a.kind === "allergy" ? a.label : `${a.label} (${a.kind === "intolerance" ? "intolerance" : "dislikes"})`))}
            fromNote={pending.map((k) => ({ label: `${ALLERGY_LABELS[k] ?? k} (from your note: tap to confirm)`, onTap: () => void addAllergy(k), busy: adding !== null }))}
            items={v.extraAvoid}
            onChange={(items) => set("extraAvoid", items)}
            addLabel="Add a food to avoid"
          />
          <ChipList label="Likes" items={v.likes} onChange={(items) => set("likes", items)} addLabel="Add a food they like" />

          <label className="flex flex-col gap-1.5 font-body text-sm text-steel">
            Anything else for the AI
            <textarea
              ref={notesRef}
              rows={3}
              maxLength={500}
              value={v.notes}
              onChange={(e) => set("notes", e.target.value)}
              placeholder="Cooks on Sundays. Eats lunch at work. Likes it spicy."
              className="rounded-token-md border border-steel/60 bg-surface-2 text-chalk font-body text-[15px] leading-normal px-3 py-2.5 resize-y"
            />
          </label>
          {pending.length > 0 && (
            <ul className="flex flex-col gap-2 -mt-2" aria-label="Allergens your note mentions" data-note-mentions>
              {pending.map((k) => (
                <li key={k} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 font-body text-sm text-chalk">
                  <span>Your note mentions {MENTION_NAME[k] ?? k}. Is that an allergy?</span>
                  <button
                    type="button"
                    onClick={() => void addAllergy(k)}
                    disabled={adding !== null || !onAddAllergy}
                    className="min-h-11 px-3 rounded-token-md bg-rust text-graphite font-body text-sm font-semibold disabled:opacity-40"
                  >
                    {adding === k ? "Saving…" : `Add ${ALLERGY_WORD[k] ?? k} allergy`}
                  </button>
                  <button type="button" onClick={() => dismiss(k)} disabled={adding === k} className="min-h-11 px-3 rounded-token-md border border-steel/30 font-body text-sm font-medium text-chalk disabled:opacity-40">
                    No, it&apos;s fine
                  </button>
                </li>
              ))}
              <li className="font-body text-[13px] text-steel">Until you answer, it is kept out of this plan.</li>
            </ul>
          )}
          {addError && (
            <p role="alert" className="font-body text-sm text-alert -mt-2">
              {addError}
            </p>
          )}
        </section>

        <section aria-labelledby={`${ids}-how`} className="flex-[1_1_340px] min-w-0 bg-surface rounded-card p-5 flex flex-col gap-4">
          <h4 id={`${ids}-how`} className="font-body text-lg font-semibold text-chalk">How to build it</h4>
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Week style</legend>
            {([
              ["prep", "Meal prep week", "2 proteins and 2 carbs cooked in bulk, a few meals that repeat, short shopping list"],
              ["variety", "More variety", "Different meals most days"],
            ] as const).map(([value, title, note]) => (
              <label key={value} className={`flex gap-3 items-start p-3 rounded-token-md cursor-pointer ${v.style === value ? "bg-rust/10 outline outline-1 outline-rust/50" : "bg-surface-2"}`}>
                <input type="radio" name={`${ids}-style`} checked={v.style === value} onChange={() => set("style", value)} className="w-5 h-5 mt-0.5 accent-rust" />
                <span className="flex flex-col gap-0.5">
                  <strong className="font-body text-[15px] text-chalk">{title}</strong>
                  <span className="font-body text-sm text-steel">{note}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <label className="flex items-center justify-between gap-3 min-h-11 font-body text-[15px] text-chalk">
            Simple and cheap
            <input type="checkbox" checked={v.simpleAndCheap} onChange={(e) => set("simpleAndCheap", e.target.checked)} className="w-[22px] h-[22px] accent-rust" />
          </label>
          <label className="flex items-center justify-between gap-3 min-h-11 font-body text-[15px] text-chalk">
            Use my recipes and favourites first
            <input type="checkbox" checked={v.useMyRecipesFirst} onChange={(e) => set("useMyRecipesFirst", e.target.checked)} className="w-[22px] h-[22px] accent-rust" />
          </label>

          <div className="flex flex-col gap-2">
            <label className="flex items-center justify-between gap-3 min-h-11 font-body text-[15px] text-chalk">
              High carb training / low carb rest days
              <input type="checkbox" checked={v.carbCycling} onChange={(e) => set("carbCycling", e.target.checked)} className="w-[22px] h-[22px] accent-rust" />
            </label>
            {v.carbCycling && v.diet === "carnivore" && <span className="font-body text-sm text-steel">Not used on a carnivore diet: every day gets the same target.</span>}
            {cycling && (
              <>
                <span id={`${ids}-train`} className="font-body text-sm text-steel">
                  Training days{trainingDaysNote ? ` · ${trainingDaysNote}` : ""}
                </span>
                <div role="group" aria-labelledby={`${ids}-train`} className="flex flex-wrap gap-2">
                  {([0, 1, 2, 3, 4, 5, 6] as Weekday[]).map((d) => {
                    const on = v.trainingDays.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        onClick={() => set("trainingDays", on ? v.trainingDays.filter((x) => x !== d) : [...v.trainingDays, d].sort((a, b) => a - b))}
                        className={`min-h-11 min-w-11 px-3 rounded-token-md font-body text-sm ${on ? "bg-rust text-graphite font-semibold" : "border border-steel/40 text-chalk"}`}
                      >
                        {WEEKDAY_SHORT[d]}
                      </button>
                    );
                  })}
                </div>
                {!trainingOk && (
                  <span className="font-body text-sm text-alert" role="status">
                    Pick {MIN_TRAINING_DAYS} to {MAX_TRAINING_DAYS} training days (a week needs at least one rest day).
                  </span>
                )}
              </>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <span id={`${ids}-cook`} className="font-body text-sm text-steel">Cook days</span>
            <div role="group" aria-labelledby={`${ids}-cook`} className="flex flex-wrap gap-2">
              {(cookOpen ? ([0, 1, 2, 3, 4, 5, 6] as Weekday[]) : v.cookDays).map((d) => {
                const on = v.cookDays.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    disabled={!cookOpen}
                    onClick={() => set("cookDays", on ? v.cookDays.filter((x) => x !== d) : [...v.cookDays, d].sort((a, b) => a - b))}
                    className={`min-h-11 min-w-11 px-3.5 rounded-token-md font-body text-sm ${on ? "bg-rust text-graphite font-semibold" : "border border-steel/40 text-chalk"} disabled:cursor-default`}
                  >
                    {WEEKDAY_SHORT[d]}
                  </button>
                );
              })}
              <button type="button" onClick={() => setCookOpen((o) => !o)} aria-expanded={cookOpen} className="min-h-11 px-3.5 rounded-token-md border border-steel/40 font-body text-sm text-chalk">
                {cookOpen ? "Done" : "Change"}
              </button>
            </div>
            {v.cookDays.length === 0 && <span className="font-body text-sm text-alert" role="status">Pick at least one cook day.</span>}
          </div>

          <div className="flex flex-col gap-2">
            <span className="font-body text-sm text-steel">Base foods</span>
            {basesMine ? (
              <div className="flex flex-col gap-2.5">
                <label className="flex flex-col gap-1.5 font-body text-sm text-steel">
                  Proteins (up to 2, comma between)
                  <input ref={proteinsRef} value={proteinsText} onChange={(e) => setProteinsText(e.target.value)} placeholder="Chicken breast, lean ground turkey" className="min-h-11 rounded-token-md border border-steel/60 bg-surface-2 text-chalk font-body text-[15px] px-3" />
                </label>
                <label className="flex flex-col gap-1.5 font-body text-sm text-steel">
                  Carbs (up to 2, comma between)
                  <input value={carbsText} onChange={(e) => setCarbsText(e.target.value)} placeholder="White rice, potatoes" className="min-h-11 rounded-token-md border border-steel/60 bg-surface-2 text-chalk font-body text-[15px] px-3" />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    basesToggled.current = true;
                    setBasesMine(false);
                  }}
                  className="self-start min-h-11 font-body text-sm font-medium text-rust-ink">
                  Let the AI pick them
                </button>
              </div>
            ) : (
              <>
                <span className="font-body text-[15px] text-chalk">Let the AI pick from what {firstName} likes</span>
                <button
                  ref={chooseBasesRef}
                  type="button"
                  onClick={() => {
                    basesToggled.current = true;
                    setBasesMine(true);
                  }}
                  className="self-start min-h-11 font-body text-sm font-medium text-rust-ink">
                  Choose them myself
                </button>
              </>
            )}
          </div>
        </section>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <button type="button" onClick={submit} disabled={!canBuild} className="min-h-[52px] px-7 rounded-token-md bg-rust text-graphite font-body font-bold text-base disabled:opacity-40" data-build-week>
          {busy ? "Building…" : `Build ${firstName}'s week`}
        </button>
        <span className="font-body text-sm text-steel max-w-xl">
          {blocked ?? `About 1–2 minutes. Every meal is checked against USDA food data, ${firstName}'s allergies and portion limits before you see it.`}
        </span>
      </div>
    </div>
  );
}

// A list of foods as chips, with an add box. `fixed` chips (the saved allergies) cannot be removed here. `fromNote` chips are the allergens the note mentions that are kept out
// until the coach answers: tapping one saves it as an allergy.
function ChipList({
  label,
  fixed = [],
  fromNote = [],
  items,
  onChange,
  addLabel,
}: {
  label: string;
  fixed?: string[];
  fromNote?: { label: string; onTap: () => void; busy: boolean }[];
  items: string[];
  onChange: (items: string[]) => void;
  addLabel: string;
}) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const labelId = useId();
  // (a11y audit Dec 5) the add box and a removed chip's × take focus with them: it goes to "+ Add"
  const addRef = useRef<HTMLButtonElement>(null);
  const backToAdd = useRef(false);
  useEffect(() => {
    if (!backToAdd.current || adding) return;
    backToAdd.current = false;
    addRef.current?.focus();
  });
  function close() {
    backToAdd.current = true;
    setAdding(false);
  }
  function add() {
    const t = text.trim().slice(0, 60);
    if (t && !items.some((i) => i.toLowerCase() === t.toLowerCase()) && items.length < 40) onChange([...items, t]);
    setText("");
    close();
  }
  return (
    <div className="flex flex-col gap-2">
      <span id={labelId} className="font-body text-sm text-steel">{label}</span>
      <ul aria-labelledby={labelId} className="flex flex-wrap gap-2">
        {fixed.map((f) => (
          <li key={`f-${f}`} className="min-h-11 inline-flex items-center px-3 rounded-token-pill bg-surface-2 font-body text-sm text-chalk">{f}</li>
        ))}
        {fromNote.map((n) => (
          <li key={`n-${n.label}`}>
            <button type="button" onClick={n.onTap} disabled={n.busy} className="min-h-11 inline-flex items-center px-3 rounded-token-pill border border-dashed border-rust/70 bg-surface-2 font-body text-sm text-chalk disabled:opacity-40">
              {n.label}
            </button>
          </li>
        ))}
        {items.map((i) => (
          <li key={`i-${i}`} className="min-h-11 inline-flex items-center gap-1 pl-3 rounded-token-pill bg-surface-2 font-body text-sm text-chalk">
            {i}
            <button
              type="button"
              onClick={() => {
                backToAdd.current = true;
                onChange(items.filter((x) => x !== i));
              }}
              aria-label={`Remove ${i}`} className="min-w-11 min-h-11 inline-flex items-center justify-center text-steel">
              ×
            </button>
          </li>
        ))}
        <li>
          {adding ? (
            <span className="inline-flex gap-1.5">
              <input
                autoFocus
                aria-label={addLabel}
                value={text}
                maxLength={60}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    add();
                  } else if (e.key === "Escape") close();
                }}
                className="min-h-11 w-44 rounded-token-pill border border-steel/60 bg-surface-2 text-chalk font-body text-sm px-3"
              />
              <button type="button" onClick={add} className="min-h-11 px-3 rounded-token-pill bg-rust text-graphite font-body text-sm font-semibold">Add</button>
            </span>
          ) : (
            <button ref={addRef} type="button" onClick={() => setAdding(true)} aria-label={addLabel} className="min-h-11 px-3 rounded-token-pill border border-dashed border-steel/60 font-body text-sm font-medium text-chalk">
              + Add
            </button>
          )}
        </li>
      </ul>
    </div>
  );
}
