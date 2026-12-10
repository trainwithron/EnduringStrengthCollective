import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isTemplateProgram, programsForTab, tabCounts } from "@/lib/programs-filter";
import { startOnce } from "@/components/coach/create-and-open-program";
import { keepTemplateMark } from "@/lib/org-programs";

// "New template" on the Templates tab (reports/new-template-button-ORDER.md, Ron Nov 30: "i also need to be able to build from the template page not just start from a program").
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

describe("a template before its first slot is listed under Templates", () => {
  const p = (o: Partial<{ id: string; athleteId: string | null; slotCount: number; isTemplate: boolean; sourceProgramId: string | null }>) => ({ id: "p", athleteId: null as string | null, athleteName: null, slotCount: 0, sourceProgramId: null as string | null, ...o });
  it("started as a template (is_template), no slot yet: Templates, not Programs", () => {
    const fresh = p({ id: "new", isTemplate: true });
    expect(isTemplateProgram(fresh)).toBe(true);
    expect(programsForTab([fresh], "templates").map((x) => x.id)).toEqual(["new"]);
    expect(programsForTab([fresh], "programs")).toEqual([]);
    expect(tabCounts([fresh, p({ id: "plain" })])).toEqual({ programs: 1, templates: 1 });
  });
  it("a template with slots is still one without the mark (today's templates); a client's program never is", () => {
    expect(isTemplateProgram(p({ slotCount: 2 }))).toBe(true);
    expect(isTemplateProgram(p({ slotCount: 0 }))).toBe(false);
    expect(isTemplateProgram(p({ isTemplate: true, athleteId: "client" }))).toBe(false);
  });
  it("the Programs page reads the mark on its own (a database without step 232 lists everything as before) and the card says it", () => {
    const page = read("app/(coach)/programs/page.tsx");
    expect(page).toContain('supabase.from("programs").select("id").eq("is_template", true).in("group_id", g).is("archived_at", null).order("id").range(from, to)');
    expect(page).toContain(").catch(() => ({ data: [] as { id: string }[] }));");
    expect(page).toContain("isTemplate: templateIds.has(p.id),");
    expect(read("components/coach/desktop/program-card-grid.tsx")).toContain('"Template, no slots yet"');
  });
});

describe("the button", () => {
  const list = read("components/coach/desktop/programs-list.tsx");
  const page = read("app/(coach)/programs/page.tsx");
  it("on the Templates tab, top right, and in the empty state (which no longer sends the coach to a program first); never on a phone", () => {
    expect(list).toContain('{tab === "templates" && newTemplateHref && (');
    expect(list).toContain('className="ml-auto mb-1 hidden md:inline-flex items-center h-11 px-5 bg-rust text-graphite font-body text-sm font-semibold" data-new-template');
    expect(list).toContain("data-new-template-empty");
    expect(list).toContain('<p className="font-body text-sm text-steel">No templates yet.</p>');
    expect(list).not.toContain("Open a program and choose Make a template.");
    // and not the program grid's own "No programs yet" above it (Commander's live look, Nov 30): the grid is not drawn on an empty Templates tab
    expect(list).toContain('{mode !== "removed" && !(tab === "templates" && shown.length === 0) && <ProgramCardGrid');
    expect(read("components/coach/desktop/program-card-grid.tsx")).toContain("No programs yet. Tap Build program.");
    expect(page).toContain("newTemplateHref={`/groups/${anchor.id}/programs/new?library=1&template=1`}");
    // the phone's own list (Spotlight > Program) has no such button
    expect(read("components/coach/mobile/programs-phone-list.tsx")).not.toContain("template=1");
  });
});

describe("making it: the new-program path, as a template", () => {
  const make = read("components/coach/create-and-open-program.tsx");
  it("named New template, marked a template, with Week 1 Day 1, opened in the builder with the slot adder", () => {
    expect(make).toContain('const name = asTemplate ? "New template"');
    expect(make).toContain("const marked: Record<string, unknown> = { ...row, is_template: true };");
    expect(make).toContain('await checked(supabase.from("workouts").insert({ program_id: made.id, group_id: groupId, title: "Day 1", week_number: 1, day_index: 1 }));');
    expect(make).toContain("router.replace(`/groups/${groupId}/programs/${id}?edit=1&addSlot=1`);");
    // before step 232: made as before
    expect(make).toContain('if (madeError && /is_template/.test(madeError.message ?? ""))');
    // a library program in the organization being worked in
    expect(read("app/(coach)/groups/[groupId]/programs/new/page.tsx")).toContain('template={searchParams.template === "1" && !athleteId}');
  });
  it("a double tap makes one template (startOnce, keyed with the template choice)", async () => {
    expect(make).toContain("JSON.stringify([groupId, createdBy, athleteId, forClient?.id ?? null, orgProgram, asTemplate])");
    let made = 0;
    const key = JSON.stringify(["g-tpl", "coach", null, null, true, true]);
    const a = startOnce(key, async () => (made++, "t1"), 1_000);
    const b = startOnce(key, async () => (made++, "t2"), 1_400);
    expect(await a).toBe("t1");
    expect(await b).toBe("t1");
    expect(made).toBe(1);
  });
  it("the builder opens the slot adder on Week 1 Day 1, once", () => {
    const prog = read("app/(coach)/groups/[groupId]/programs/[programId]/page.tsx");
    expect(prog).toContain('addSlot={searchParams.addSlot === "1"}');
    expect(prog).toContain("openSlotOnFirstDay={data.canAddSlot && addSlot}");
    expect(read("components/coach/desktop/week-grid.tsx")).toContain("openSlotFormOnMount={openSlotOnFirstDay && day.weekNumber === 1 && day.dayIndex === 1}");
    const day = read("components/coach/desktop/day-card.tsx");
    expect(day).toContain("if (!openSlotFormOnMount || !canAddSlot || openedSlotForm.current) return;");
    expect(day).toContain("void openSlotForm();");
  });
});

describe("which copies are templates (Commander, Nov 30)", () => {
  it("a plain Duplicate (and a copy to another group) of a template stays one", () => {
    const menu = read("components/coach/desktop/program-card-menu.tsx");
    expect(menu.split("await keepTemplateMark(supabase, programId, result.programId);")).toHaveLength(2);
    expect(read("lib/duplicate-to-library.ts")).toContain("await keepTemplateMark(supabase, programId, result.programId);");
  });
  it("Use this template makes a normal program; assigning and the AI builder's drafts never carry the mark", () => {
    expect(read("components/coach/desktop/use-template-panel.tsx")).not.toMatch(/keepTemplateMark|is_template/);
    expect(read("lib/program-duplication.ts")).not.toContain("is_template");
    expect(read("app/api/ai/generate-program/route.ts")).not.toContain("is_template");
    expect(read("app/api/ai/build-day/route.ts")).not.toContain("is_template");
    // the database's copy (duplicate_program) names its columns, and is_template is not one of them: every copy starts at the default, false
    expect(read("supabase/migrations/0476_program_is_template.sql")).toContain("add column if not exists is_template boolean not null default false;");
  });
  it("Make a template marks its template, without ever failing the make", () => {
    const mt = read("lib/make-template.ts");
    expect(mt).toContain('await supabase.from("programs").update({ is_template: true }).eq("id", copy.programId);');
  });
  it("keepTemplateMark marks the copy only when the source is a template, and does nothing when the mark cannot be read", async () => {
    const updates: string[] = [];
    const fake = (source: { data: unknown; error: unknown }) =>
      ({
        from: () => ({
          select: () => ({ eq: () => ({ maybeSingle: async () => source }) }),
          update: (v: Record<string, unknown>) => ({ eq: async (_: string, id: string) => (updates.push(`${id}:${JSON.stringify(v)}`), { error: null }) }),
        }),
      }) as never;
    await keepTemplateMark(fake({ data: { is_template: true }, error: null }), "src", "copy1");
    await keepTemplateMark(fake({ data: { is_template: false }, error: null }), "src", "copy2");
    await keepTemplateMark(fake({ data: null, error: { message: "column programs.is_template does not exist" } }), "src", "copy3");
    expect(updates).toEqual(['copy1:{"is_template":true}']);
  });
  it("step 232 is in the plan and the rehearsal", () => {
    expect(read("scripts/sql-tests/harness.mjs")).toContain('"0475", "0476",');
    expect(read("supabase/REHEARSAL.md")).toContain("| 0476 | yes | applies only | 0 | - |");
    expect(JSON.parse(read("package.json")).scripts["test:sql"]).toContain("node scripts/sql-tests/program-is-template.test.mjs");
    expect(read("supabase/apply/apply-step232-0476.sql")).toContain(read("supabase/migrations/0476_program_is_template.sql").trimEnd());
  });
});

describe("an empty New template gets the template menu, never Assign (Commander, Nov 30)", () => {
  it("the card menu's template rule is the Templates tab's: started as a template, or a slot", () => {
    const menu = read("components/coach/desktop/program-card-menu.tsx");
    expect(menu).toContain("const isTemplate = startedAsTemplate || slotCount > 0;");
    // a template: Use this template, and no Assign
    expect(menu).toContain("{showAssignButton && !isTemplate && (");
    expect(menu).toContain("{isTemplate && !hideAssignAndDuplicate && (");
    expect(read("components/coach/desktop/program-card-grid.tsx")).toContain("startedAsTemplate={!program.athleteId && program.isTemplate === true}");
  });
  it("the builder hides its own Assign for a template (an empty one too) and passes the mark to its menu; the mark is read on its own", () => {
    const builder = read("components/coach/desktop/program-builder-desktop.tsx");
    expect(builder).toContain('{!(!athleteId && (startedAsTemplate || days.some((d) => d.items.some((i) => i.kind === "exercise" && !!i.slot)))) && (');
    expect(builder).toContain("startedAsTemplate={startedAsTemplate && !athleteId}");
    const page = read("app/(coach)/groups/[groupId]/programs/[programId]/page.tsx");
    expect(page).toContain('Promise.resolve(supabase.from("programs").select("is_template").eq("id", programId).maybeSingle()).catch(() => ({ data: null })),');
    expect(page).toContain("startedAsTemplate={(templateMark as { is_template?: boolean | null } | null)?.is_template === true}");
  });
});
