"use client";

import { useEffect, useState } from "react";
import type { PrepTask, Weekday } from "@/lib/meal-week/types";
import type { WeightUnit } from "@/lib/units";
import { WEEKDAY_LONG, nextCookDay, prepDoneKey, portionsFor, prepListByCookDay, prepTaskId, prepTaskText } from "@/lib/meal-prep/view";

// The client's prep list (Ron, Dec 2: the AI meal planner, mockup screen 3): one cook day at a time, "Prep list · Sunday", what it covers and about how long, then "Cook in bulk",
// "Season" and "Pack and store" as rows to tick, the store line, and the next prep. Ticks are kept on this device per client and week (never sent anywhere). Grams, plus pounds or
// ounces for a client who uses pounds.
export function MealPrepList({
  athleteId,
  weekId,
  tasks,
  weightUnit,
  openOn,
  summaries = {},
}: {
  athleteId: string;
  weekId: string;
  tasks: PrepTask[];
  weightUnit: WeightUnit;
  openOn: Weekday;
  // One food line per cook day for the next-prep box ("Ground turkey, rice and potatoes for Thu–Sat": the engine's prepSummariesFor).
  summaries?: Partial<Record<Weekday, string>>;
}) {
  const lists = prepListByCookDay(tasks);
  const [day, setDay] = useState<Weekday>(lists.some((l) => l.cookDay === openOn) ? openOn : (lists[0]?.cookDay ?? openOn));
  const [done, setDone] = useState<Set<string>>(new Set());
  const storageKey = prepDoneKey(athleteId, weekId);
  useEffect(() => {
    setDone(readDone(storageKey));
  }, [storageKey]);

  function toggle(id: string) {
    setDone((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      writeDone(storageKey, next);
      return next;
    });
  }

  const list = lists.find((l) => l.cookDay === day) ?? null;
  const next = nextCookDay(lists.map((l) => l.cookDay), day);
  const nextList = next != null && next !== day ? lists.find((l) => l.cookDay === next) ?? null : null;

  return (
    <section aria-labelledby="prep-list-title" className="space-y-4" data-meal-prep-list>
      <div>
        <h1 id="prep-list-title" tabIndex={-1} className="font-display font-semibold text-3xl leading-none focus:outline-none">
          Prep list · {WEEKDAY_LONG[day]}
        </h1>
        {list && (list.covers || list.minutes) && (
          <p className="font-body text-[15px] text-chalk mt-2" data-prep-covers>
            {[list.covers, list.minutes ? `about ${list.minutes} minutes` : null].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>

      {lists.length > 1 && (
        <div role="group" aria-label="Cook day" className="flex flex-wrap gap-2">
          {lists.map((l) => (
            <button
              key={l.cookDay}
              type="button"
              onClick={() => setDay(l.cookDay)}
              aria-pressed={l.cookDay === day}
              className={`min-h-11 px-4 rounded-token-pill font-body text-sm border ${l.cookDay === day ? "bg-rust/10 text-chalk border-rust/40" : "text-chalk border-steel/30"}`}
            >
              {WEEKDAY_LONG[l.cookDay]}
            </button>
          ))}
        </div>
      )}

      {list?.sections.map((s) => (
        <section key={s.kind} aria-labelledby={`prep-${s.kind}`} className="bg-surface rounded-card p-4" data-prep-section={s.kind}>
          <h2 id={`prep-${s.kind}`} className="font-body text-sm font-semibold uppercase tracking-wide text-steel mb-1">
            {s.title}
          </h2>
          <ul className="divide-y divide-steel/15">
            {s.tasks.map((t) => {
              const id = prepTaskId(t);
              const checked = done.has(id);
              return (
                <li key={id}>
                  <label className="flex items-start gap-3 min-h-11 py-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(id)}
                      className="mt-0.5 h-6 w-6 shrink-0 accent-moss"
                      data-prep-task
                    />
                    <span className={`font-body text-base leading-snug break-words ${checked ? "text-steel line-through" : "text-chalk"}`}>{prepTaskText(t, weightUnit, portionsFor(t))}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          {s.kind === "pack" &&
            list.storeLines.map((t) => (
              <p key={prepTaskId(t)} className="font-body text-base text-chalk mt-2" data-prep-store>
                {prepTaskText(t, weightUnit)}
              </p>
            ))}
        </section>
      ))}
      {list && !list.sections.some((s) => s.kind === "pack") && list.storeLines.length > 0 && (
        <section aria-label="Pack and store" className="bg-surface rounded-card p-4">
          {list.storeLines.map((t) => (
            <p key={prepTaskId(t)} className="font-body text-base text-chalk" data-prep-store>
              {prepTaskText(t, weightUnit)}
            </p>
          ))}
        </section>
      )}

      {next != null && (
        <div className="rounded-card border border-steel/30 p-4" data-next-prep>
          {next !== day ? (
            // another cook day this week: opens its list
            // (a11y audit Dec 5) the whole list above changes: focus goes to its title, which names the new day
            <button
              type="button"
              onClick={() => {
                setDay(next);
                document.getElementById("prep-list-title")?.focus();
              }}
              className="w-full text-left min-h-11"
            >
              <span className="block font-body text-base font-semibold text-chalk">Next prep · {WEEKDAY_LONG[next]}</span>
              {(summaries[next] ?? nextList?.covers) && <span className="block font-body text-sm text-chalk mt-1" data-next-prep-foods>{summaries[next] ?? nextList?.covers}</span>}
            </button>
          ) : (
            // one cook day a week: the same day next week
            <p className="font-body text-base font-semibold text-chalk">Next prep · {WEEKDAY_LONG[next]}</p>
          )}
        </div>
      )}
    </section>
  );
}

function readDone(key: string): Set<string> {
  try {
    const raw = typeof window === "undefined" ? null : window.localStorage.getItem(key);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}
function writeDone(key: string, done: Set<string>) {
  try {
    window.localStorage.setItem(key, JSON.stringify([...done]));
  } catch {
    // Not kept on this device (private browsing, storage full); the ticks still work until the page is closed.
  }
}
