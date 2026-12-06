"use client";

import type { MealWeekProgress, MealWeekStage } from "@/lib/meal-week/types";

// The build's progress (it takes 1-2 minutes): the stages in order, the current one with the engine's own line ("Checking 14 meals against Dana's food rules").
export const BUILD_STAGES: { stage: Exclude<MealWeekStage, "done">; label: string }[] = [
  { stage: "designing", label: "Designing the week" },
  { stage: "checking", label: "Checking every meal" },
  { stage: "fixing", label: "Fixing any meal that failed a check" },
  { stage: "portions", label: "Setting portions to the targets" },
  { stage: "prep", label: "Writing the prep plan" },
];

export function BuildProgress({ firstName, progress, onStop }: { firstName: string; progress: MealWeekProgress | null; onStop: () => void }) {
  const current = progress?.stage === "done" ? BUILD_STAGES.length : Math.max(0, BUILD_STAGES.findIndex((s) => s.stage === progress?.stage));
  const pct = Math.round(((current + (progress?.total ? (progress.done ?? 0) / progress.total : 0)) / BUILD_STAGES.length) * 100);
  return (
    <section aria-label={`Building ${firstName}'s week`} className="bg-surface rounded-card p-5 space-y-4" data-ai-week-progress>
      <h3 tabIndex={-1} className="font-display font-bold text-3xl uppercase tracking-wide leading-none text-chalk focus:outline-none">Building {firstName}&apos;s week</h3>
      <div role="progressbar" aria-label="Build progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-2 rounded-token-pill bg-surface-2 overflow-hidden">
        <div className="h-full bg-rust transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${pct}%` }} />
      </div>
      <ol className="space-y-1.5 font-body text-sm">
        {BUILD_STAGES.map((s, i) => {
          const state = i < current ? "done" : i === current ? "now" : "next";
          return (
            <li key={s.stage} className={`flex items-start gap-2 ${state === "next" ? "text-steel" : "text-chalk"}`} aria-current={state === "now" ? "step" : undefined}>
              <span aria-hidden="true" className="w-4 shrink-0">{state === "done" ? "✓" : state === "now" ? "›" : ""}</span>
              <span>
                {s.label}
                {state === "done" && <span className="sr-only"> (done)</span>}
                {state === "now" && progress?.message && <span className="block text-steel">{progress.message}</span>}
              </span>
            </li>
          );
        })}
      </ol>
      {/* (a11y audit Dec 5) the stage the build is on is read out when it moves on (the old live region was on a sentence that never changes) */}
      <p role="status" className="sr-only">
        {current < BUILD_STAGES.length ? `${BUILD_STAGES[current].label}…` : "Done."}
      </p>
      <p className="font-body text-sm text-steel">
        About 1–2 minutes. Every meal is checked against USDA food data, {firstName}&apos;s allergies and portion limits before you see it.
      </p>
      <button type="button" onClick={onStop} className="min-h-11 px-4 rounded-token-md border border-steel/30 font-body text-sm font-medium text-chalk">
        Stop
      </button>
    </section>
  );
}
