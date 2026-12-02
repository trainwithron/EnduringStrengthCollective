import Link from "next/link";
import type { NoPlanCase } from "@/lib/client-meal-view";

const longDate = (key: string) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
const shortDate = (key: string) => new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// No meal plan for the day shown (spec C7, Ron's approved mockup, Dec 1): one card with the first case that fits and a next step, so the screen is never blank.
export function NoPlanTodayCard({
  noPlan,
  dayLabel,
  previewHref,
  nextDayHref,
  nextDayLabel,
  messagesHref,
  logFoodHref,
}: {
  noPlan: NoPlanCase;
  // "today", "tomorrow", "Mon, Dec 7": the day shown.
  dayLabel: string;
  previewHref: string | null;
  nextDayHref: string | null;
  nextDayLabel: string | null;
  messagesHref: string;
  // Where the food log is (null with food tracking off).
  logFoodHref: string | null;
}) {
  const button = "inline-flex items-center min-h-11 px-4 rounded-token-pill border border-steel/40 font-body text-sm text-chalk";
  let line: string;
  const actions: { href: string; label: string }[] = [];
  switch (noPlan.kind) {
    case "starts_later":
      line = `Your meal plan starts ${longDate(noPlan.startKey)}.`;
      if (previewHref) actions.push({ href: previewHref, label: "Preview it" });
      actions.push({ href: messagesHref, label: "Message coach" });
      break;
    case "free_day": {
      const aim = noPlan.aim;
      const aimText =
        aim && aim.calories != null && aim.proteinG != null
          ? ` Aim for about ${aim.calories.toLocaleString("en-US")} calories and ${aim.proteinG} g protein.`
          : aim && aim.proteinG != null
            ? ` Aim for about ${aim.proteinG} g protein.`
            : aim && aim.calories != null
              ? ` Aim for about ${aim.calories.toLocaleString("en-US")} calories.`
              : "";
      line = `No set meals ${dayLabel}.${aimText}`;
      if (logFoodHref) actions.push({ href: logFoodHref, label: "Log what you eat" });
      if (nextDayHref && nextDayLabel) actions.push({ href: nextDayHref, label: `See ${nextDayLabel}'s plan` });
      break;
    }
    case "ended":
      line = `Your last plan ended ${shortDate(noPlan.lastKey)}.`;
      actions.push({ href: messagesHref, label: "Ask your coach for the next one" });
      break;
    default:
      line = logFoodHref ? "Your coach hasn't shared a meal plan yet. You can still log meals." : "Your coach hasn't shared a meal plan yet.";
      if (logFoodHref) actions.push({ href: logFoodHref, label: "Log a meal" });
  }
  return (
    <div className="bg-surface rounded-card p-4" data-no-plan={noPlan.kind}>
      <p className="font-body text-base text-chalk">{line}</p>
      {actions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {actions.map((a) =>
            a.href.startsWith("#") ? (
              <a key={a.label} href={a.href} className={button}>
                {a.label}
              </a>
            ) : (
              <Link key={a.label} href={a.href} className={button}>
                {a.label}
              </Link>
            )
          )}
        </div>
      )}
    </div>
  );
}
