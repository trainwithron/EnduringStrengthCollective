import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ClientProgramMenu } from "@/components/coach/client-program-menu";
import type { HomeProgramCard } from "@/lib/home-programs";
import type { MyProgramRow } from "@/lib/my-training";

// "Your programs" on Home, under today's workout: the ONE list of the person's programs (Ron, Dec 17: the same programs were listed twice, here and in a "Your other programs" card). Each row has the name, where they
// are up to and how many are done, and opens the whole program: every week, pick the week and the day. Programs they can no longer pick up (finished) come last.
// `mine` is the person's own programs from every group they train in (lib/my-training.ts): it adds the ones from their other groups, with the group's name, and the three-dot menu ("Remove from my profile") on the ones
// they may take off their list: a copy made for them where they are the coach. Removing never deletes the template, anyone else's copy or a logged workout.
export function MyProgramsBlock({ groupId, programs, mine = [] }: { groupId: string; programs: HomeProgramCard[]; mine?: MyProgramRow[] }) {
  const removable = new Set(mine.filter((m) => m.canRemove).map((m) => m.programId));
  const here = new Set(programs.map((p) => p.id));
  const finished = (p: HomeProgramCard) => p.upNext === "Program complete";
  const rows = [
    ...[...programs]
      .sort((a, b) => Number(finished(a)) - Number(finished(b)))
      .map((p) => ({
        id: p.id,
        name: p.name,
        href: `/groups/${groupId}/programs/${p.id}`,
        // at the last workout with earlier ones skipped, it is not complete (the Today card says the same, Dec 5)
        line: `${finished(p) && p.done < p.total ? "Reached the end" : p.upNext}${p.total > 0 ? ` · ${p.done} of ${p.total} done` : ""}`,
      })),
    ...mine.filter((m) => !here.has(m.programId)).map((m) => ({ id: m.programId, name: m.programName, href: `/groups/${m.groupId}/programs/${m.programId}`, line: m.groupName })),
  ];
  return (
    <section aria-label="Your programs">
      <h2 className="font-body text-[13px] font-semibold text-steel mb-2">{rows.length === 1 ? "Your program" : "Your programs"}</h2>
      {rows.length === 0 ? (
        <p className="font-body text-sm text-steel py-2">Your coach is setting up your program. It will show up here as soon as it is ready.</p>
      ) : (
        <ul className="bg-surface rounded-card divide-y divide-steel/15">
          {rows.map((p) => (
            <li key={p.id} className="flex items-center pr-2">
              <Link href={p.href} className="flex flex-1 min-w-0 items-center gap-3 min-h-14 pl-4 pr-1 py-2.5 active:bg-surface-2">
                <span className="min-w-0 flex-1">
                  <span className="block font-body text-base font-semibold leading-tight break-words">{p.name}</span>
                  <span className="block font-body text-sm text-steel mt-0.5">{p.line}</span>
                </span>
                {!removable.has(p.id) && <ChevronRight className="w-5 h-5 mr-1 text-steel shrink-0" aria-hidden="true" />}
              </Link>
              {removable.has(p.id) && <ClientProgramMenu programId={p.id} programName={p.name} clientName="" isActive aiDraft self />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
