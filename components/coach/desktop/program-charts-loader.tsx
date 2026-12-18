"use client";

import { useEffect, useState } from "react";
import type { ProgramCardVisualData } from "@/lib/program-card-data";

// The card charts, asked for once after the Programs page has shown (SPEED, Oct 19): the page finishes with the list, and the charts appear when they arrive. A failed read just leaves the plain cards.
// Home and Calendar ask for them the same way (Dec 17: a page that waited on them took up to 20 seconds); there the coach whose exercise library names the categories is passed.
export function useProgramCharts(programIds: string[], coachId?: string | null): Record<string, ProgramCardVisualData> {
  const [visuals, setVisuals] = useState<Record<string, ProgramCardVisualData>>({});
  const key = programIds.join(",");
  const coach = coachId ?? "";
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    fetch(`/api/coach/program-charts?ids=${encodeURIComponent(key)}${coach ? `&coach=${encodeURIComponent(coach)}` : ""}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (!cancelled && body?.visuals) setVisuals(body.visuals as Record<string, ProgramCardVisualData>);
      })
      .catch(() => {
        // the plain cards stay
      });
    return () => {
      cancelled = true;
    };
  }, [key, coach]);
  return visuals;
}
