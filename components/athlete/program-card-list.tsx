"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LayoutGrid } from "lucide-react";
import { createBrowserClient } from "@/lib/supabase/client";
import { ProgramCardVisual } from "@/components/coach/desktop/program-card-visual";
import type { ProgramCardVisualData } from "@/lib/program-card-data";
import { useProgramCharts } from "@/components/coach/desktop/program-charts-loader";

export interface AthleteProgramCard {
  id: string;
  name: string;
  workoutCount: number;
  coverImagePath: string | null;
}

export function ProgramCardList({
  groupId,
  programs,
  visualsByProgramId: givenVisuals = {},
  chartProgramIds = [],
  coachId,
}: {
  groupId: string;
  programs: AthleteProgramCard[];
  visualsByProgramId?: Record<string, ProgramCardVisualData>;
  // The cards whose charts are asked for after the page has shown (Dec 17); they appear when they arrive.
  chartProgramIds?: string[];
  coachId?: string | null;
}) {
  const fetchedVisuals = useProgramCharts(chartProgramIds, coachId);
  const visualsByProgramId = { ...givenVisuals, ...fetchedVisuals };
  return (
    <div className="grid grid-cols-2 gap-3">
      {programs.map((p) => (
        <ProgramCard key={p.id} groupId={groupId} program={p} visual={visualsByProgramId[p.id]} />
      ))}
    </div>
  );
}

// Also the cards above a client's Calendar for programs with no dates (components/athlete/undated-program-cards.tsx): there the line under the name says where they pick up.
export function ProgramCard({
  groupId,
  program,
  visual,
  subline,
  className = "",
}: {
  groupId: string;
  program: AthleteProgramCard;
  visual?: ProgramCardVisualData;
  subline?: string;
  className?: string;
}) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!program.coverImagePath) return;
    const supabase = createBrowserClient();
    supabase.storage
      .from("program-covers")
      .createSignedUrl(program.coverImagePath, 3600)
      .then(({ data }) => {
        if (!cancelled) setSignedUrl(data?.signedUrl ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [program.coverImagePath]);

  return (
    <Link
      href={`/groups/${groupId}/programs/${program.id}`}
      className={`border border-steel/20 bg-surface/40 rounded-token-lg flex flex-col overflow-hidden active:bg-surface/60 transition-colors ${className}`}
    >
      <div className="relative h-24 bg-graphite shrink-0">
        {signedUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={signedUrl} alt="" className="w-full h-full object-cover" />
        ) : visual ? (
          <ProgramCardVisual repsSeries={visual.repsSeries} weightSeries={visual.weightSeries} categorySplit={visual.categorySplit} />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-surface to-graphite">
            <LayoutGrid className="w-6 h-6 text-steel" strokeWidth={1.5} />
          </div>
        )}
      </div>
      <div className="p-2.5">
        <p className="font-body font-medium text-sm text-chalk truncate">{program.name}</p>
        <p className="font-body text-xs text-steel mt-0.5">
          {subline ?? `${program.workoutCount} ${program.workoutCount === 1 ? "workout" : "workouts"}`}
        </p>
      </div>
    </Link>
  );
}
