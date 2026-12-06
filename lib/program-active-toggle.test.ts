import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const toggle = readFileSync(join(__dirname, "..", "components/coach/program-active-toggle.tsx"), "utf8").replace(/\r\n/g, "\n");
const handler = toggle.slice(toggle.indexOf("async function handleToggle"), toggle.indexOf("if (aiDraft) {"));

// Dec 6 workflow audit: the Active switch failed silently (the label flipped back with no word, and a save the database refused without an error looked saved).
describe("the program Active switch tells the coach when the save fails", () => {
  it("the save is checked: an error, or no row coming back, is a failure", () => {
    expect(handler).toContain('const saved = await checked(supabase.from("programs").update({ is_active: nextActive }).eq("id", programId).select("id"), { expectRows: true });');
    expect(handler).not.toContain("const { error } = await supabase");
  });
  it("on a failure the switch goes back, a plain message is shown, and the page is not refreshed as if it had saved", () => {
    const failed = handler.slice(handler.indexOf("if (!saved.ok) {"), handler.indexOf("router.refresh();"));
    expect(failed).toContain("setOptimisticActive(!nextActive);");
    expect(failed).toContain('await confirmDialog({ message: nextActive ? ACTIVATE_FAILED : DEACTIVATE_FAILED, confirmLabel: "OK" });');
    expect(failed).toContain("return;");
    expect(toggle).toContain('const ACTIVATE_FAILED = "Couldn\'t make this program active. It is still not active. Try again.";');
    expect(toggle).toContain('const DEACTIVATE_FAILED = "Couldn\'t turn this program off. It is still active. Try again.";');
  });
});
