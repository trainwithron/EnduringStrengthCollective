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
  dayHref: (key: string) => string;
  showNumbers?: boolean;
  proteinOnly?: boolean;
}) {
  return (
    <ul className="divide-y divide-steel/15 bg-surface rounded-card" data-meal-plan-week>
      {rows.map((r) => {
        const isToday = r.dateKey === todayKey;
        const day = new Date(`${r.dateKey}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
        const summary =
          r.meals === 0
            ? "No set meals"
            : `${r.meals} meal${r.meals === 1 ? "" : "s"}${showNumbers && r.totals ? ` · ${proteinOnly ? `${r.totals.proteinG} g protein` : caloriesProteinLine(r.totals).replace(" calories", " cal")}` : ""}`;
        return (
          <li key={r.dateKey}>
            <Link
              href={dayHref(r.dateKey)}
              aria-current={isToday ? "date" : undefined}
              className={`flex items-center justify-between gap-3 px-4 py-3 min-h-11 ${isToday ? "bg-rust/10" : ""}`}
            >
              <span className="min-w-0">
                <span className="block font-body text-base font-semibold text-chalk">
                  {isToday ? `Today · ${day}` : day}
                </span>
                {r.dayType && <span className="mt-1 inline-flex items-center px-2 rounded-token-pill border border-steel/40 font-body text-xs text-chalk">{DAY_TYPE_LABEL[r.dayType]}</span>}
                <span className="block font-body text-sm text-chalk mt-0.5 [font-variant-numeric:tabular-nums]">{summary}</span>
              </span>
              {r.meals > 0 && (
                <span className="shrink-0 font-body text-sm text-chalk [font-variant-numeric:tabular-nums]" aria-label={`${r.done} of ${r.meals} meals done`}>
                  {r.done}/{r.meals}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
