"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { confirmDialog } from "@/components/shared/confirm-dialog";
import { createBrowserClient } from "@/lib/supabase/client";
import { removeSavedWeek, type SavedWeek } from "@/lib/meal-week/remove";
import { dayList } from "@/lib/week-replace";

// The confirm step's words (plain, and the same every time).
export const removeWeekMessage = (clientName: string): string => `Remove this week's meal plan for ${clientName}? This can't be undone.`;

// "Remove this week" on the coach's meal plan section (Ron, Dec 6): one line for a week the client has a saved plan for in this group (`saved`: its saved days, read on the
// server, so the page refresh after every save or removal updates it). The coach confirms, the rows are deleted through the coach's own session (lib/meal-week/remove.ts), and
// the page is read again, so the shopping list and the week show no plan.
export function RemoveWeek({ athleteId, groupId, weekStart, saved, firstName, clientName }: { athleteId: string; groupId: string; weekStart: string; saved: string[]; firstName: string; clientName: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (busy) return;
    setError(null);
    setStatus(null);
    if (!(await confirmDialog({ message: removeWeekMessage(clientName || firstName), confirmLabel: "Remove this week", destructive: true }))) return;
    setBusy(true);
    try {
      const result = await removeSavedWeek(createBrowserClient(), { athleteId, groupId, weekStart });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setStatus(`This week's meal plan was removed. ${firstName} has no plan for it now.`);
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
            {busy ? "Removing…" : "Remove this week"}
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

// Every week the coach can take back (each line shows only when that week has saved days).
export function RemoveWeeks({ weeks, ...rest }: { weeks: SavedWeek[]; athleteId: string; groupId: string; firstName: string; clientName: string }) {
  return (
    <>
      {weeks.map((w) => (
        <RemoveWeek key={w.weekStart} {...rest} weekStart={w.weekStart} saved={w.dates} />
      ))}
    </>
  );
}
