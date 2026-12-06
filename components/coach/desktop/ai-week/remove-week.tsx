"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { confirmDialog } from "@/components/shared/confirm-dialog";
import { createBrowserClient } from "@/lib/supabase/client";
import { removeSavedWeek, savedPlanDates } from "@/lib/meal-week/remove";
import { dayList } from "@/lib/week-replace";

// The confirm step's words (plain, and the same every time).
export const removeWeekMessage = (clientName: string): string => `Remove this week's meal plan for ${clientName}? This can't be undone.`;

// "Remove this week" on the coach's meal planner (Ron, Dec 6): shown only when the client has a saved plan for the planner's week in this group. The coach confirms, the
// rows are deleted through the coach's own session (lib/meal-week/remove.ts), and the page is read again, so the shopping list and the week show no plan.
// refreshKey: changed by the planner after it saves a week, so the saved days are read again.
export function RemoveWeek({ athleteId, groupId, weekStart, firstName, clientName, refreshKey = 0 }: { athleteId: string; groupId: string; weekStart: string; firstName: string; clientName: string; refreshKey?: number }) {
  const router = useRouter();
  const [saved, setSaved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    savedPlanDates(createBrowserClient(), athleteId, groupId, weekStart)
      .then((dates) => {
        if (live) setSaved(dates ?? []);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [athleteId, groupId, weekStart, refreshKey]);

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
      setSaved([]);
      setStatus(`This week's meal plan was removed. ${firstName} has no plan for it now.`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (saved.length === 0 && !status && !error) return null;
  return (
    <div className="space-y-1" data-remove-week>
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
