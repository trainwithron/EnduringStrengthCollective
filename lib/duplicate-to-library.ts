import type { SupabaseClient } from "@supabase/supabase-js";
import { activeOrgGroupsFor } from "@/lib/active-org-groups";
import type { CoachedGroup } from "@/lib/coach-groups";
import { duplicateProgram } from "@/lib/program-duplication";
import { keepTemplateMark } from "@/lib/org-programs";

// Duplicate (Ron, Dec 10): "it should just make a standalone new program in the program list that's not assigned to anyone that I can go in and edit and change the name and assign it to a new client."
// The copy goes to the organization's program library (a team or social group), never into a client's one-on-one space: a program there is always that client's (the database makes it so), and a
// client's second copy of a program is not shown on the Programs page, so the copy seemed to vanish.

export const COPY_SUFFIX = " (copy)";

export function copyName(name: string): string {
  return `${name.trim()}${COPY_SUFFIX}`;
}

// The group the copy goes to: the program's own group when it is a team or social group, else the organization's (the one the coach is working in) first team or social group. Null: none.
export function libraryGroupFor(sourceGroupId: string, orgGroups: Pick<CoachedGroup, "id" | "kind">[]): string | null {
  const own = orgGroups.find((g) => g.id === sourceGroupId);
  if (own && own.kind !== "one_on_one") return own.id;
  return orgGroups.find((g) => g.kind !== "one_on_one")?.id ?? null;
}

export const NO_LIBRARY_MESSAGE = "Couldn't find your program library. Make a new program from the Programs page first.";

export async function duplicateToLibrary(
  supabase: SupabaseClient,
  { programId, programName, groupId, coachId }: { programId: string; programName: string; groupId: string; coachId: string }
): Promise<{ programId: string; groupId: string } | { error: string }> {
  const destination = libraryGroupFor(groupId, await activeOrgGroupsFor(supabase, coachId, groupId));
  if (!destination) return { error: NO_LIBRARY_MESSAGE };
  const result = await duplicateProgram(supabase, { sourceProgramId: programId, destinationGroupId: destination, createdBy: coachId });
  if ("error" in result) return result;
  // A library program of the organization (as one made from the Programs page is), with no client, named so it is told apart from the original.
  await supabase.from("programs").update({ name: copyName(programName), org_program: true }).eq("id", result.programId);
  await keepTemplateMark(supabase, programId, result.programId);
  return { programId: result.programId, groupId: destination };
}
