import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assignProgramToClient, COPY_TOO_SLOW, duplicateProgram } from "@/lib/program-duplication";

const dir = join(process.cwd(), "supabase/migrations");
// The newest migration that writes the whole function (a later step that rebuilds it must keep these rules; what each rule does is proven in scripts/sql-tests/rehearsal/0486.test.mjs).
function newest(fn: string): string {
  const start = `create or replace function public.${fn}(`;
  const file = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().reverse().find((f) => readFileSync(join(dir, f), "utf8").includes(start));
  const sql = readFileSync(join(dir, file ?? ""), "utf8").replace(/\r\n/g, "\n");
  const body = sql.slice(sql.indexOf(start));
  return body.slice(0, body.indexOf("\n$$;"));
}

describe("a coach assigning or duplicating a program (Ron, Dec 7)", () => {
  it("the newest assign function lets a coach assign to themselves (0424 rebuilt it from an older copy and lost the rule)", () => {
    const sql = newest("assign_program_to_client");
    expect(sql).toContain("and not (p_athlete_id = auth.uid() and public.is_group_coach(p_destination_group_id)) then");
    // and it kept what came later
    expect(sql).toContain("not src.org_program");
  });

  it("the newest copy function never goes one exercise at a time (a large program ran past the time limit)", () => {
    const sql = newest("duplicate_program");
    expect(sql).not.toMatch(/\bloop\b/);
    for (const col of ["superset_next", "progression_slot", "target_pct_max", "set_type", "is_header", "target_rest_max_seconds"]) expect(sql).toContain(col);
  });

  it("running out of time is said in plain words, and any other refusal keeps its own", async () => {
    const client = (message: string) => {
      const answer = { data: null, error: { message } };
      return {
        from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { importing: false }, error: null }) }) }) }),
        rpc: vi.fn(() => Object.assign(Promise.resolve(answer), { single: async () => answer })),
      } as unknown as SupabaseClient;
    };
    const slow = "canceling statement due to statement timeout";
    expect(await duplicateProgram(client(slow), { sourceProgramId: "p", destinationGroupId: "g", createdBy: "c" })).toEqual({ error: COPY_TOO_SLOW });
    expect(await assignProgramToClient(client(slow), { sourceProgramId: "p", destinationGroupId: "g", athleteId: "a" })).toEqual({ error: COPY_TOO_SLOW });
    expect(await assignProgramToClient(client("That client is not in that group."), { sourceProgramId: "p", destinationGroupId: "g", athleteId: "a" })).toEqual({ error: "That client is not in that group." });
  });
});
