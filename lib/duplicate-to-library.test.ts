import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("@/lib/active-org-groups", () => ({ activeOrgGroupsFor: vi.fn() }));
vi.mock("@/lib/program-duplication", () => ({ duplicateProgram: vi.fn() }));
vi.mock("@/lib/org-programs", () => ({ keepTemplateMark: vi.fn() }));

import { activeOrgGroupsFor } from "@/lib/active-org-groups";
import { duplicateProgram } from "@/lib/program-duplication";
import { copyName, duplicateToLibrary, libraryGroupFor, NO_LIBRARY_MESSAGE } from "@/lib/duplicate-to-library";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

// Ron, Dec 10: "If I click duplicate program, it should just make a standalone new program in the program list that's not assigned to anyone that I can go in and edit and change the name and assign it
// to a new client." (A copy of a client's program used to land in that client's own space, assigned to them again and hidden from the Programs list.)
describe("Duplicate makes a standalone program in the library", () => {
  const groups = [
    { id: "sawyer", kind: "one_on_one" as const },
    { id: "team", kind: "social" as const },
  ];
  it("a client's program is copied to the organization's library; a team program stays in its group", () => {
    expect(libraryGroupFor("sawyer", groups)).toBe("team");
    expect(libraryGroupFor("team", groups)).toBe("team");
    // the coach's own space (no organization): the library of the organization they are working in
    expect(libraryGroupFor("own-space", groups)).toBe("team");
    expect(libraryGroupFor("sawyer", [groups[0]])).toBeNull();
  });
  it("named so it is told apart, assigned to nobody, a library program", async () => {
    expect(copyName("Saywer Steele turns 12 and 1/2 ")).toBe("Saywer Steele turns 12 and 1/2 (copy)");
    vi.mocked(activeOrgGroupsFor).mockResolvedValue(groups as never);
    vi.mocked(duplicateProgram).mockResolvedValue({ programId: "new" });
    const updates: unknown[] = [];
    const supabase = { from: () => ({ update: (v: unknown) => ({ eq: async () => (updates.push(v), { error: null }) }) }) } as never;
    expect(await duplicateToLibrary(supabase, { programId: "p", programName: "Split", groupId: "sawyer", coachId: "ron" })).toEqual({ programId: "new", groupId: "team" });
    expect(vi.mocked(duplicateProgram).mock.calls[0][1]).toEqual({ sourceProgramId: "p", destinationGroupId: "team", createdBy: "ron" });
    expect(updates).toEqual([{ name: "Split (copy)", org_program: true }]);
    vi.mocked(activeOrgGroupsFor).mockResolvedValue([groups[0]] as never);
    expect(await duplicateToLibrary(supabase, { programId: "p", programName: "Split", groupId: "sawyer", coachId: "ron" })).toEqual({ error: NO_LIBRARY_MESSAGE });
  });
  it("one tap, no submenu; the list stays put and shows it, the builder goes to the list", () => {
    const menu = read("components/coach/desktop/program-card-menu.tsx");
    expect(menu).toContain('{duplicating ? "Duplicating…" : "Duplicate"}');
    expect(menu).toContain("onClick={() => void handleDuplicate()}");
    expect(menu).not.toContain("In my library");
    expect(menu).toContain("if (assignOnPage) router.push(\"/programs\");\n    else router.refresh();");
  });
});
