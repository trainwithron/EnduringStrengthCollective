"use client";

import { useEffect, useState } from "react";
import type { LoggedByExercise } from "@/lib/day-logged";
import { asWeightUnit, type WeightUnit } from "@/lib/units";

// For the coach's builder, on a CLIENT'S OWN program: what the client logged on one day (a day already done) or the gray weight suggestions for a day not done yet. Read on demand when
// a day is open, one day at a time, so a long program never loads every logged set. Nothing is read for a shared group program (no single client) or a closed day.
// `unit` is the client's lb or kg: a kilogram client's suggestion shows in kilograms.
type DayLogged = { logged: LoggedByExercise; suggestions: Record<string, number>; unit: WeightUnit };

export function useDayLogged(workoutId: string, enabled: boolean): DayLogged {
  const [state, setState] = useState<DayLogged>({ logged: {}, suggestions: {}, unit: "lb" });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/coach/day-logged?workoutId=${encodeURIComponent(workoutId)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setState({ logged: data.logged ?? {}, suggestions: data.suggestions ?? {}, unit: asWeightUnit(data.unit) });
      } catch {
        // Soft: the builder simply shows the prescription, as before.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workoutId, enabled]);

  return state;
}
