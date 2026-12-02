"use client";

import { useEffect, useState } from "react";
import type { DayType } from "@/lib/client-meal-view";
import { DAY_TYPE_EVENT, readDayType } from "./client-meal-plan";

export interface YouthTargetNumbers {
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
}

// A young athlete's targets on Nutrition (youth mode: protein first, no calories). On a carb-cycling day whose type the client picks on this device, the numbers are that
// type's plan totals once it is picked (the same totals as the plan line); before the pick, the day's own target.
export function YouthTargets({
  athleteId,
  dateKey,
  targets,
  byType = null,
  className = "",
}: {
  athleteId: string;
  dateKey: string;
  targets: YouthTargetNumbers | null;
  byType?: Record<DayType, YouthTargetNumbers> | null;
  className?: string;
}) {
  const [picked, setPicked] = useState<DayType | null>(null);
  useEffect(() => {
    if (!byType) return;
    const read = () => setPicked(readDayType(athleteId, dateKey));
    read();
    window.addEventListener(DAY_TYPE_EVENT, read);
    return () => window.removeEventListener(DAY_TYPE_EVENT, read);
  }, [athleteId, dateKey, byType]);
  const shown = (picked && byType?.[picked]) || targets;
  if (shown?.proteinG == null) {
    // No day target and no pick yet: both days' protein.
    if (!byType || byType.train.proteinG == null || byType.rest.proteinG == null) return null;
    return (
      <div className={className} data-youth-targets>
        <p className="font-body text-base text-chalk [font-variant-numeric:tabular-nums]">
          Protein target: {byType.train.proteinG} g on a training day, {byType.rest.proteinG} g on a rest day
        </p>
      </div>
    );
  }
  return (
    <div className={className} data-youth-targets>
      <div className="text-center pb-3 mb-3 border-b border-steel/15">
        <p className="font-display text-4xl leading-none">{shown.proteinG}g</p>
        <p className="font-body text-xs text-steel mt-1">Protein target</p>
      </div>
      <div className="grid grid-cols-2 gap-2 text-center">
        <div>
          <p className="font-display text-lg leading-none">{shown.carbsG ?? "--"}</p>
          <p className="font-body text-xs text-steel mt-1">Carbs</p>
        </div>
        <div>
          <p className="font-display text-lg leading-none">{shown.fatG ?? "--"}</p>
          <p className="font-body text-xs text-steel mt-1">Fat</p>
        </div>
      </div>
    </div>
  );
}
