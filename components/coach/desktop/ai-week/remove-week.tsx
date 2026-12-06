"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { confirmDialog } from "@/components/shared/confirm-dialog";
import { createBrowserClient } from "@/lib/supabase/client";
import { removeSavedWeek, type SavedWeek } from "@/lib/meal-week/remove";
import { dayList } from "@/lib/week-replace";
import { dayLabel } from "./view";

// The confirm step's words (plain, and the same every time): the days that will be removed, as one date or first to last.
export const removeWeekMessage = (clientName: string, dates: string[]): string => {
  const days = [...dates].sort();
  const range = days.length > 1 ? `${dayLabel(days[0])} to ${dayLabel(days[days.length - 1])}` : dayLabel(days[0] ?? "");
  return `Remove ${clientName}'s meal plan for ${range}? Days already passed are kept. This can't be undone.`;
};

// "Remove this week" on the coach's meal plan section (Ron, Dec 6): one line for a week the client has a saved plan for in this group (`saved`: its saved days from today on,
// read on the server, so the page refresh after every save or removal updates it). The coach confirms, the rows are deleted through the coach's own session
// (lib/meal-week/remove.ts: today and later only, by the server's today), and the page is read again, so the shopping list and the week show no plan. The coming week's line
// says "next week", so the two are told apart when both show.
export function RemoveWeek({
  athleteId,
  groupId,
  weekStart,
  saved,
  todayKey,
  next = false,
  firstName,
  clientName,
}: {
  athleteId: string;
  groupId: string;
  weekStart: string;
  saved: string[];
  todayKey: string;
  next?: boolean;
  firstName: string;
  clientName: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const label = next ? "Remove next week" : "Remove this week";

  async function remove() {
    if (busy) return;
    setError(null);
    setStatus(null);
    if (!(await confirmDialog({ message: removeWeekMessage(clientName || firstName, saved), confirmLabel: label, destructive: true }))) return;
    setBusy(true);
    try {
      const result = await removeSavedWeek(createBrowserClient(), { athleteId, groupId, weekStart, todayKey });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setStatus(`${next ? "Next" : "This"} week's meal plan was removed. ${firstName} has no plan for those days now.`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (saved.length === 0 && !status && !error) return null;
  return (
    <div className="space-y-1" data-remove-week={weekStart}>
      {saved.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="font-body text-sm text-steel">Saved for {firstName}: {dayList(saved)}.</p>
          <button type="button" onClick={remove} disabled={busy} className="min-h-11 px-4 rounded-token-md border border-alert/60 text-alert font-body text-sm disabled:opacity-50">
            {busy ? "Removing…" : label}
          </button>
        </div>
      )}
      {status && (
        <p role="status" className="font-body text-sm text-steel">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="font-body text-sm text-alert">
          {error}
        </p>
      )}
    </div>
  );
}

// Every week the coach can take back (each line shows only when that week has days to remove).
export function RemoveWeeks({ weeks, ...rest }: { weeks: SavedWeek[]; athleteId: string; groupId: string; firstName: string; clientName: string }) {
  return (
    <>
      {weeks.map((w) => (
        <RemoveWeek key={w.weekStart} {...rest} weekStart={w.weekStart} saved={w.dates} todayKey={w.todayKey} next={w.next} />
      ))}
    </>
  );
}
