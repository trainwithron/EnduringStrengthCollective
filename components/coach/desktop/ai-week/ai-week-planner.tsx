"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { confirmDialog } from "@/components/shared/confirm-dialog";
import { AiUsageMeter } from "@/components/coach/ai-usage-meter";
import { createBrowserClient } from "@/lib/supabase/client";
import { compileGroceryList } from "@/lib/grocery-list";
import { loadLibraryContext } from "@/lib/library-data";
import type { StarredMeal } from "@/lib/starred-meals";
import { usableStars } from "@/lib/meal-week/pick";
import { starBuilderKey } from "@/lib/starred-in-plans";
import type { MealEntryPayload } from "@/lib/meal-plan-assignment";
import type { DietType } from "@/lib/meal-templates/types";
import { ALLERGY_LABELS } from "@/lib/nutrition-preferences";
import { weekToPlanRows } from "@/lib/meal-week/save";
import type { MealWeekProgress, MealWeekRequest, MealWeekResult, WeekBases, WeekBuildInput, WeekDraft, WeekPlanRow, WeekTargets, Weekday } from "@/lib/meal-week/types";
import { dayList, planWeekReplacement } from "@/lib/week-replace";
import { stillAssigned } from "@/lib/meal-week/remove";
import { assignTemplate, buildWeek, listTemplates, saveTemplate, savedWeekDays, weekAction, type TemplateSummary } from "./api";
import type { PanelBusy, PickableRecipe } from "./meal-panel";
import { BuildProgress } from "./build-progress";
import { TemplatePicker, type TemplateList } from "./template-picker";
import { cyclingOn, DEFAULT_COOK_DAYS, WeekForm, type WeekFormValues } from "./week-form";
import { WeekReview, type MealSelection, type WeekBusy } from "./week-review";
import { dayLabel, slotRowId, weekStartFor, weekTargetsFor } from "./view";
import { addAllergyTo, buildAllergies, coveredGroups, fineFor, type PrefsTable } from "./note-mentions";

// Training days when the client has no program with set days: four, spread through the week.
export const DEFAULT_TRAINING_DAYS: Weekday[] = [1, 2, 4, 5];

// What the planner is prefilled from: the client's saved food preferences.
export interface PlannerPrefs {
  likes: string[];
  dislikes: string[];
  allergies: string[];
  intolerances: string[];
  dietType: DietType;
  mealsPerDay: number;
  includeSnack: boolean;
  notes: string;
}

// "Pick from my recipes": the coach's starred meals first (only the ones that stand for a recipe the planner can size and check: lib/meal-week/pick.ts usableStars), then
// their own recipes, each once (a starred recipe is not listed again as a recipe).
export function pickableRecipes(starred: StarredMeal[], coachRecipes: { id: string; name: string; slot: PickableRecipe["slot"] }[]): PickableRecipe[] {
  const out: PickableRecipe[] = [];
  const starredRecipes = new Set<string>();
  for (const s of usableStars(starred)) {
    const builderKey = starBuilderKey(s);
    if (!builderKey || starredRecipes.has(builderKey)) continue;
    starredRecipes.add(builderKey);
    out.push({ key: `fav:${s.key}`, name: s.name, slot: coachRecipes.find((r) => `r:${r.id}` === builderKey)?.slot ?? null, favourite: true });
  }
  for (const r of coachRecipes) if (!starredRecipes.has(`r:${r.id}`)) out.push({ key: `r:${r.id}`, name: r.name, slot: r.slot, favourite: false });
  return out;
}

// The AI meal planner for coaches (Ron approved the mockup, Dec 2): screen 1 builds the whole week in one go (with progress while it runs), screen 2 reviews and changes it,
// then "Assign to <client>" saves it through the usual plan-saving path (one meal_plans row a day). Every meal the client can see has passed the same checks as today.
// One line when the client's target changes inside the week being planned (the week is built on the target in force on its first day).
export const targetChangeLine = (firstName: string, weekStart: string, changeOn: string): string =>
  `${firstName}'s target changes on ${dayLabel(changeOn)}, inside this week. The week is built on the target in force on ${dayLabel(weekStart)}.`;

export function AiWeekPlanner({
  athleteId,
  groupId,
  todayKey,
  clientName,
  targets,
  prefs,
  rulesReadable,
  allergiesAsked,
  metric = false,
  trainingWeekdays = null,
  targetChangeOn = null,
  savedDates,
}: {
  athleteId: string;
  groupId: string;
  todayKey: string;
  clientName: string;
  // The client's standing target in force on the planned week's first day (null pieces: not set).
  targets: WeekTargets | null;
  // The date the standing target changes inside the planned week (null: it does not).
  targetChangeOn?: string | null;
  // The days from today on that this client has a saved plan for (read on the server, so every save or removal updates them).
  savedDates?: string[];
  prefs: PlannerPrefs;
  rulesReadable: boolean;
  allergiesAsked: boolean;
  metric?: boolean;
  // The weekdays the client trains on (every active program's), as the client's own screen reads them; null when none are set.
  trainingWeekdays?: Weekday[] | null;
}) {
  const router = useRouter();
  const firstName = clientName.trim().split(/\s+/)[0] || "your client";
  const weekStart = weekStartFor(todayKey);

  const initial: WeekFormValues = {
    mealsPerDay: Math.min(6, Math.max(2, prefs.mealsPerDay)),
    includeSnack: prefs.includeSnack,
    diet: prefs.dietType,
    extraAvoid: [],
    likes: prefs.likes,
    notes: prefs.notes.slice(0, 500),
    style: "prep",
    simpleAndCheap: true,
    useMyRecipesFirst: true,
    cookDays: DEFAULT_COOK_DAYS,
    bases: { mode: "ai" },
    carbCycling: false,
    trainingDays: trainingWeekdays && trainingWeekdays.length > 0 ? trainingWeekdays : DEFAULT_TRAINING_DAYS,
  };
  const [phase, setPhase] = useState<"form" | "building" | "review">("form");
  const [formKey, setFormKey] = useState(0);
  const [values, setValues] = useState<WeekFormValues>(initial);
  // The client's saved allergies, with any the coach adds from the note's questions ([Add egg allergy]).
  const [savedAllergies, setSavedAllergies] = useState<string[]>(prefs.allergies);
  const [progress, setProgress] = useState<MealWeekProgress | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [draft, setDraft] = useState<WeekDraft | null>(null);
  const [selection, setSelection] = useState<MealSelection | null>(null);
  const [panelBusy, setPanelBusy] = useState<PanelBusy>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [weekBusy, setWeekBusy] = useState<WeekBusy>(null);
  const [weekError, setWeekError] = useState<string | null>(null);
  const [recipes, setRecipes] = useState<PickableRecipe[] | null>(null);
  const [templateStatus, setTemplateStatus] = useState<string | null>(null);
  const [assignStatus, setAssignStatus] = useState<string | null>(null);
  const [budgetNote, setBudgetNote] = useState<string | null>(null);
  const [meterKey, setMeterKey] = useState(0);
  const [templateList, setTemplateList] = useState<TemplateList>({ state: "closed" });
  const [usingTemplate, setUsingTemplate] = useState<string | null>(null);
  const [useError, setUseError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // One change at a time: a second change sent while one runs would be made to the old week, and one of them would be lost.
  const inFlight = useRef(false);
  useEffect(() => () => abortRef.current?.abort(), []);
  // "Assigned to <client>" stays true: when the saved days change and none of the days this planner assigned is saved any more (the coach removed the week), the line goes.
  const assignedDates = useRef<string[]>([]);
  const savedKey = savedDates ? savedDates.join(",") : null;
  useEffect(() => {
    if (savedKey === null || assignedDates.current.length === 0) return;
    if (stillAssigned(assignedDates.current, savedKey.split(","))) return;
    assignedDates.current = [];
    setAssignStatus(null);
  }, [savedKey]);

  // (a11y audit Dec 5) Each screen replaces the last, taking the pressed button with it: focus goes to the new screen's heading, or back to Build when a build stopped or failed
  // (its message is right under that button).
  const rootRef = useRef<HTMLDivElement>(null);
  const lastPhase = useRef(phase);
  useEffect(() => {
    const from = lastPhase.current;
    lastPhase.current = phase;
    if (from === phase) return;
    const root = rootRef.current;
    const build = from === "building" && phase === "form" ? root?.querySelector<HTMLButtonElement>("[data-build-week]") : null;
    (build && !build.disabled ? build : root?.querySelector<HTMLElement>("h3"))?.focus();
  }, [phase]);

  const blocked = !rulesReadable
    ? `${firstName}'s food rules couldn't be read, so nothing is built (a plan without their allergies is how an allergen reaches a client). Reload the page.`
    : !allergiesAsked
      ? `${firstName}'s allergies were never answered. Fill them in (or confirm none) under About before building a plan.`
      : !targets
        ? `Set ${firstName}'s standing target (calories, protein, carbs and fat) first: the plan is built to it.`
        : null;

  // The coach's own recipes and starred favourites, for "Pick from my recipes" (read once, when the review opens). A star is picked by the builder meal it stands for
  // ("r:<recipe id>" or "t:<starter meal id>"), the key the planner scales and checks; a star with no such meal (a logged meal, an AI option) can't be picked.
  useEffect(() => {
    if (phase !== "review" || recipes !== null) return;
    let live = true;
    (async () => {
      try {
        const supabase = createBrowserClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) throw new Error("signed out");
        const ctx = await loadLibraryContext(supabase, { coachId: user.id, athleteId, todayKey });
        const list = pickableRecipes(ctx.starred, ctx.coachRecipes);
        if (live) setRecipes(list);
      } catch {
        if (live) setRecipes([]);
      }
    })();
    return () => {
      live = false;
    };
  }, [phase, recipes, athleteId, todayKey]);

  // The rows Assign would save (the engine applies each day's portions); null when they cannot be made.
  const planRows = useMemo<WeekPlanRow[] | null>(() => {
    if (!draft) return null;
    try {
      return weekToPlanRows(draft);
    } catch {
      return null;
    }
  }, [draft]);
  const shoppingItems = useMemo(() => {
    if (!planRows) return null;
    try {
      return compileGroceryList(planRows.map((r) => ({ date: r.log_date, carbCycling: r.carb_cycling, meals: r.meals as Record<string, MealEntryPayload[]> })), { metric }).itemCount;
    } catch {
      return null;
    }
  }, [planRows, metric]);

  function noteBudget(result: MealWeekResult) {
    if (result.budget?.charged) setMeterKey((k) => k + 1);
    setBudgetNote(result.budget?.level === "out" ? "That was the last AI use this month on your plan." : result.budget?.level === "low" ? "You are close to this month's AI uses." : null);
  }

  // [Add egg allergy] under the note: saved on the client's allergies (every plan and every coach then keeps it out).
  async function addNoteAllergy(group: string): Promise<string | null> {
    const result = await addAllergyTo(createBrowserClient() as unknown as PrefsTable, athleteId, group);
    if ("error" in result) return result.error;
    setSavedAllergies(result.allergies);
    router.refresh();
    return null;
  }

  function inputFrom(v: WeekFormValues): WeekBuildInput {
    return {
      athleteId,
      groupId,
      weekStart,
      targets: targets?.daily ? weekTargetsFor(targets.daily, cyclingOn(v), v.trainingDays) : targets!,
      mealsPerDay: v.mealsPerDay,
      includeSnack: v.includeSnack,
      diet: v.diet,
      // An intolerance is kept out as strictly as an allergy, and so is an allergen the note mentions that the coach has not answered yet (note-mentions.ts).
      allergies: buildAllergies(savedAllergies, prefs.intolerances, v.notes, v.dismissedMentions ?? {}),
      dislikes: [...prefs.dislikes, ...v.extraAvoid],
      likes: v.likes,
      notes: v.notes,
      noteFine: fineFor(v.notes, v.dismissedMentions),
      style: v.style,
      simpleAndCheap: v.simpleAndCheap,
      useMyRecipesFirst: v.useMyRecipesFirst,
      cookDays: v.cookDays,
      bases: v.bases,
      metric,
    };
  }

  async function handleBuild(v: WeekFormValues) {
    if (blocked) return;
    setValues(v);
    setBuildError(null);
    setProgress(null);
    setPhase("building");
    const controller = new AbortController();
    abortRef.current = controller;
    const result = await buildWeek(inputFrom(v), setProgress, controller.signal);
    if (controller.signal.aborted) return;
    noteBudget(result);
    if (!result.ok) {
      setBuildError(result.error);
      setPhase("form");
      return;
    }
    openDraft(result.draft);
  }

  // A built or template week opens in the review; nothing is saved until Assign.
  function openDraft(next: WeekDraft) {
    setDraft(next);
    setSelection(null);
    setAssignStatus(null);
    setTemplateStatus(null);
    setWeekError(null);
    setPanelError(null);
    setPhase("review");
  }

  async function openTemplates() {
    setUseError(null);
    setTemplateList({ state: "loading" });
    const result = await listTemplates();
    setTemplateList(result.ok ? { state: "ready", templates: result.templates } : { state: "error", error: result.error });
  }

  async function startFromTemplate(template: TemplateSummary) {
    if (blocked || usingTemplate) return;
    setUseError(null);
    setBuildError(null);
    setUsingTemplate(template.id);
    const result = await assignTemplate(template.id, { athleteId, groupId, weekStart, targets: targets! });
    setUsingTemplate(null);
    noteBudget(result);
    if (!result.ok) {
      setUseError(result.error);
      return;
    }
    openDraft(result.draft);
  }

  function cancelBuild() {
    abortRef.current?.abort();
    // a call that was already sent still counts against the allowance
    setMeterKey((k) => k + 1);
    setPhase("form");
    setBuildError("Stopped. Nothing was saved.");
  }

  // One change to the draft (a meal or the whole week). The draft only changes when the engine says ok; the error shows where the change was asked.
  async function change(request: Exclude<MealWeekRequest, { action: "build" | "rescale" }>, where: "panel" | "week", busy: PanelBusy | WeekBusy) {
    if (inFlight.current) return;
    inFlight.current = true;
    if (where === "panel") {
      setPanelBusy(busy as PanelBusy);
      setPanelError(null);
    } else {
      setWeekBusy(busy as WeekBusy);
      setWeekError(null);
    }
    setAssignStatus(null);
    let result: MealWeekResult;
    try {
      result = await weekAction(request);
    } finally {
      inFlight.current = false;
    }
    noteBudget(result);
    if (where === "panel") setPanelBusy(null);
    else setWeekBusy(null);
    if (!result.ok) {
      if (where === "panel") setPanelError(result.error);
      else setWeekError(result.error);
      return;
    }
    setDraft(result.draft);
    // A meal that was replaced may have a new key: keep the panel on the same day's meal in that row.
    setSelection((s) => {
      if (!s || result.draft.meals[s.mealKey]) return s;
      const oldSlot = draft?.days.find((d) => d.date === s.date)?.slots.find((x) => x.mealKey === s.mealKey);
      const oldRow = draft && oldSlot ? slotRowId(draft, oldSlot) : null;
      const day = result.draft.days.find((d) => d.date === s.date);
      const slot = day?.slots.find((x) => slotRowId(result.draft, x) === oldRow);
      return slot ? { mealKey: slot.mealKey, date: s.date } : null;
    });
  }

  async function handleAssign() {
    if (!draft || inFlight.current) return;
    setWeekError(null);
    setAssignStatus(null);
    const rows = planRows;
    if (!rows || rows.length === 0) {
      setWeekError("The week couldn't be made ready to save. Nothing was changed. Try again.");
      return;
    }
    setWeekBusy("assign");
    inFlight.current = true;
    try {
      const supabase = createBrowserClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setWeekError("You're signed out. Sign in again, then assign the week.");
        return;
      }
      const dates = rows.map((r) => r.log_date);
      const { data: existingRows, error: existingError } = await supabase.from("meal_plans").select("log_date, rationale").eq("athlete_id", athleteId).in("log_date", dates);
      if (existingError) {
        setWeekError("Couldn't check what is already planned this week, so nothing was changed. Try again.");
        return;
      }
      // A meal prep week is one plan: every day not yet past is written, replacing what is there (after the coach confirms).
      const replacement = planWeekReplacement({ dates, todayKey, existing: (existingRows ?? []) as { log_date: string; rationale: string | null }[], replaceHandBuilt: true });
      if (replacement.write.length === 0) {
        setWeekError("Every day of this week has already passed. Nothing was saved.");
        return;
      }
      const replaced = [...replacement.replacingLibrary, ...replacement.replacingHand].sort();
      const confirmText =
        `Assign this week to ${firstName}: ${dayList(replacement.write)}.` +
        (replaced.length > 0 ? `\n\nThis REPLACES the meals already planned for: ${dayList(replaced)}.` : "") +
        (replacement.skippedPast.length > 0 ? `\n\nNot touched, already passed: ${dayList(replacement.skippedPast)}.` : "") +
        "\n\nContinue?";
      if (!(await confirmDialog({ message: confirmText, confirmLabel: `Assign to ${firstName}` }))) return;
      const write = new Set(replacement.write);
      const toSave = rows
        .filter((r) => write.has(r.log_date))
        .map((r) => ({ ...r, athlete_id: athleteId, group_id: groupId, created_by: user.id }));
      const { error: saveError } = await supabase.from("meal_plans").upsert(toSave, { onConflict: "athlete_id,log_date" });
      if (saveError) {
        setWeekError("Couldn't save the week. Nothing was changed. Try again.");
        return;
      }
      assignedDates.current = replacement.write;
      setAssignStatus(`Assigned to ${firstName}: ${dayList(replacement.write)}. ${firstName} sees it on their Nutrition page.`);
      router.refresh();
    } finally {
      inFlight.current = false;
      setWeekBusy(null);
    }
  }

  async function handleSaveTemplate(name: string) {
    if (inFlight.current) return;
    setTemplateStatus(null);
    if (!planRows) {
      setTemplateStatus("The week couldn't be made ready to save. Try again.");
      return;
    }
    setWeekBusy("template");
    inFlight.current = true;
    const result = await saveTemplate(name, savedWeekDays(planRows), groupId).finally(() => {
      inFlight.current = false;
    });
    setWeekBusy(null);
    setTemplateStatus(result.ok ? `Saved "${name}" to your templates.` : result.error);
  }

  if (phase === "building") {
    return (
      <div ref={rootRef}>
        <BuildProgress firstName={firstName} progress={progress} onStop={cancelBuild} />
      </div>
    );
  }

  if (phase === "review" && draft) {
    return (
      <div ref={rootRef} className="space-y-3">
        <WeekReview
          firstName={firstName}
          draft={draft}
          shoppingItems={shoppingItems}
          selection={selection}
          onSelect={(s) => {
            setSelection(s);
            setPanelError(null);
          }}
          recipes={recipes}
          panelBusy={panelBusy}
          panelError={panelError}
          weekBusy={weekBusy}
          weekError={weekError}
          onBack={() => {
            setFormKey((k) => k + 1);
            setPhase("form");
          }}
          onAsk={(mealKey, instruction) => change({ action: "editMeal", draft, mealKey, instruction }, "panel", "edit")}
          onPick={(mealKey, recipeKey) => change({ action: "pickRecipe", draft, mealKey, recipeKey }, "panel", "pick")}
          onToggleLock={(mealKey) => change({ action: "lock", draft, mealKey, locked: !draft.meals[mealKey]?.locked }, "panel", "lock")}
          onRedoMeal={(mealKey) => change({ action: "redoMeal", draft, mealKey }, "panel", "redo")}
          onRedoDay={(weekday: Weekday) => change({ action: "redoDay", draft, weekday }, "week", `day:${weekday}`)}
          onChangeBases={(bases: WeekBases) => change({ action: "rebuild", draft, bases }, "week", "bases")}
          onSaveTemplate={handleSaveTemplate}
          onAssign={handleAssign}
          templateStatus={templateStatus}
          assignStatus={assignStatus}
        />
        {budgetNote && (
          <p role="status" className="font-body text-sm text-steel">
            {budgetNote}
          </p>
        )}
        <AiUsageMeter groupId={groupId} focus="mealplan" compact refreshKey={meterKey} />
      </div>
    );
  }

  return (
    <div ref={rootRef} className="space-y-3">
      {targets && targetChangeOn && (
        <p role="note" className="font-body text-sm text-steel" data-week-target-change>
          {targetChangeLine(firstName, weekStart, targetChangeOn)}
        </p>
      )}
      <WeekForm
        key={formKey}
        firstName={firstName}
        weekStart={weekStart}
        targets={targets ?? {}}
        trainingDaysNote={trainingWeekdays && trainingWeekdays.length > 0 ? `From ${firstName}'s programs` : null}
        savedAvoid={[
          ...savedAllergies.map((a) => ({ label: ALLERGY_LABELS[a] ?? a, kind: "allergy" as const })),
          ...prefs.intolerances.map((label) => ({ label, kind: "intolerance" as const })),
          ...prefs.dislikes.map((label) => ({ label, kind: "dislike" as const })),
        ]}
        covered={coveredGroups(savedAllergies, prefs.intolerances)}
        onAddAllergy={addNoteAllergy}
        initial={values}
        blocked={blocked}
        busy={usingTemplate !== null}
        onBuild={handleBuild}
      />
      {/* right under the Build button, where the coach is looking (Dec 4 audit: at the top of the tall form it was off screen) */}
      {buildError && (
        <p role="alert" className="font-body text-sm text-alert">
          {buildError}
        </p>
      )}
      <TemplatePicker
        firstName={firstName}
        list={templateList}
        usingId={usingTemplate}
        error={useError}
        blocked={blocked !== null}
        onOpen={openTemplates}
        onClose={() => setTemplateList({ state: "closed" })}
        onUse={startFromTemplate}
      />
      {budgetNote && (
        <p role="status" className="font-body text-sm text-steel">
          {budgetNote}
        </p>
      )}
      <AiUsageMeter groupId={groupId} focus="mealplan" compact refreshKey={meterKey} />
    </div>
  );
}
