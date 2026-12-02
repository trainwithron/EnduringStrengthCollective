import Link from "next/link";
import { DAY_TYPE_LABEL, caloriesProteinLine, type WeekRow } from "@/lib/client-meal-view";

// The week (spec C8, kept simple as ordered): seven rows, each with the day, its type on a carb-cycling plan, "N meals · X cal · Y g protein" and the meals done ("3/5").
// Tapping a row opens that day.
export function MealPlanWeek({
  rows,
  todayKey,
  dayHref,
  showNumbers = true,
  proteinOnly = false,
}: {
  rows: WeekRow[];
  todayKey: string;
  // Null for a day too far ahead to open.
  dayHref: (key: string) => string | null;
  showNumbers?: boolean;
  proteinOnly?: boolean;
}) {
  return (
    <ul className="divide-y divide-steel/15 bg-surface rounded-card" data-meal-plan-week>
      {rows.map((r) => {
        const isToday = r.dateKey === todayKey;
        const day = new Date(`${r.dateKey}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
        const count = r.mealsMax !== r.meals ? `${r.meals}–${r.mealsMax} meals` : `${r.meals} meal${r.meals === 1 ? "" : "s"}`;
        // A carb-cycling day whose type is not known: the meal count only (the numbers depend on the menu), and the question the day itself asks.
        const summary =
          r.mealsMax === 0
            ? r.updating > 0
              ? "Your coach is updating these meals"
              : "No set meals"
            : `${count}${showNumbers && r.totals && !r.askType ? ` · ${proteinOnly ? `${r.totals.proteinG} g protein` : caloriesProteinLine(r.totals).replace(" calories", " cal")}` : ""}`;
        const href = dayHref(r.dateKey);
        const rowClass = `flex items-center justify-between gap-3 px-4 py-3 min-h-11 ${isToday ? "bg-rust/10" : ""}`;
        const body = (
          <>
              <span className="min-w-0">
                <span className="block font-body text-base font-semibold text-chalk">
                  {isToday ? `Today · ${day}` : day}
                </span>
                {(r.dayType || r.askType) && (
                  <span className="mt-1 inline-flex items-center px-2 rounded-token-pill border border-steel/40 font-body text-xs text-chalk">
                    {r.dayType ? DAY_TYPE_LABEL[r.dayType] : "Training or rest day?"}
                  </span>
                )}
                <span className="block font-body text-sm text-chalk mt-0.5 [font-variant-numeric:tabular-nums]">{summary}</span>
              </span>
              {r.meals > 0 && !r.askType && (
                <span className="shrink-0 font-body text-sm text-chalk [font-variant-numeric:tabular-nums]" aria-label={`${r.done} of ${r.meals} meals done`}>
                  {r.done}/{r.meals}
                </span>
              )}
              {r.askType && r.done > 0 && (
                <span className="shrink-0 font-body text-sm text-chalk [font-variant-numeric:tabular-nums]">{r.done} done</span>
              )}
          </>
        );
        return (
          <li key={r.dateKey}>
            {href ? (
              <Link href={href} aria-current={isToday ? "date" : undefined} className={rowClass}>
                {body}
              </Link>
            ) : (
              <div className={rowClass}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
