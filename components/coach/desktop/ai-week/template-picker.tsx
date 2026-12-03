"use client";

import { useId } from "react";
import type { TemplateSummary } from "./api";

// What the picker shows: closed, loading the list, the list (or its error), or one template being fitted to the client.
export type TemplateList = { state: "closed" } | { state: "loading" } | { state: "error"; error: string } | { state: "ready"; templates: TemplateSummary[] };

const savedOn = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

// "Start from a template" on screen 1: a saved week, fitted to this client's targets and checked against their food rules again, then opened in the review. Nothing is saved
// until the coach presses Assign there.
export function TemplatePicker({
  firstName,
  list,
  usingId,
  error,
  blocked,
  onOpen,
  onClose,
  onUse,
}: {
  firstName: string;
  list: TemplateList;
  // The template being fitted right now (its button says so; the others wait).
  usingId: string | null;
  error: string | null;
  blocked: boolean;
  onOpen: () => void;
  onClose: () => void;
  onUse: (template: TemplateSummary) => void;
}) {
  const ids = useId();
  const open = list.state !== "closed";
  return (
    <section aria-labelledby={`${ids}-title`} className="bg-surface rounded-card p-5 flex flex-col gap-3" data-template-picker>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h4 id={`${ids}-title`} className="font-body text-lg font-semibold text-chalk">
            Start from a template
          </h4>
          <p className="font-body text-sm text-steel">A week you saved, fitted to {firstName}&apos;s targets and checked against {firstName}&apos;s food rules again.</p>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${ids}-list`}
          onClick={open ? onClose : onOpen}
          disabled={usingId !== null}
          className="min-h-11 px-4 rounded-token-md border border-steel/40 font-body text-sm text-chalk disabled:opacity-60"
        >
          {open ? "Hide templates" : "Show my templates"}
        </button>
      </div>
      {open && (
        <div id={`${ids}-list`} className="flex flex-col gap-2">
          {list.state === "loading" && (
            <p role="status" className="font-body text-sm text-steel">
              Reading your templates…
            </p>
          )}
          {list.state === "error" && (
            <p role="alert" className="font-body text-sm text-alert">
              {list.error}
            </p>
          )}
          {list.state === "ready" && list.templates.length === 0 && (
            <p className="font-body text-sm text-steel">No saved templates yet. Build a week, then use Save as template in the review.</p>
          )}
          {list.state === "ready" && list.templates.length > 0 && (
            <ul className="flex flex-col gap-2">
              {list.templates.map((t) => {
                const using = usingId === t.id;
                const when = savedOn(t.createdAt);
                return (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 bg-surface-2 rounded-token-md px-3 py-2">
                    <span className="flex flex-col gap-0.5 min-w-0">
                      <strong className="font-body text-[15px] text-chalk break-words">{t.name}</strong>
                      <span className="font-body text-sm text-steel">
                        {[when && `Saved ${when}`, t.mine ? null : "From your organization"].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onUse(t)}
                      disabled={blocked || usingId !== null}
                      aria-label={`Use ${t.name} for ${firstName}`}
                      className="min-h-11 px-4 rounded-token-md bg-rust text-graphite font-body text-sm font-semibold disabled:opacity-60"
                    >
                      {using ? "Fitting it…" : `Use for ${firstName}`}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {usingId && (
            <p role="status" className="font-body text-sm text-steel">
              Fitting the template to {firstName}&apos;s targets and checking every meal. This can take a minute. Nothing is saved until you press Assign.
            </p>
          )}
          {error && (
            <p role="alert" className="font-body text-sm text-alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
