import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BUILDER_CHAT_COLLAPSED_KEY, builderGridClass, isNewOutput, readChatCollapsed, spotterNotesKey, writeChatCollapsed } from "@/lib/builder-chat-collapse";

// "Build with AI" folds to a slim tab on the left (reports/builder-chat-collapse-ORDER.md, Ron Nov 30: "the ai builder either needs to stay at the top of the page or be
// collapsible on the left").
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };

describe("the folded choice is remembered on this device", () => {
  it("open by default; folded and unfolded are kept", () => {
    const s = memory();
    expect(readChatCollapsed(s)).toBe(false);
    writeChatCollapsed(s, true);
    expect(s.getItem(BUILDER_CHAT_COLLAPSED_KEY)).toBe("1");
    expect(readChatCollapsed(s)).toBe(true);
    writeChatCollapsed(s, false);
    expect(readChatCollapsed(s)).toBe(false);
  });
  it("blocked or missing storage: open, and folding still works for the visit without an error", () => {
    expect(readChatCollapsed(broken)).toBe(false);
    expect(readChatCollapsed(null)).toBe(false);
    expect(() => writeChatCollapsed(broken, true)).not.toThrow();
    expect(() => writeChatCollapsed(undefined, true)).not.toThrow();
  });
  it("the builder reads it after the page is up (no server/browser mismatch) and writes it on each fold", () => {
    const d = read("components/coach/desktop/program-builder-desktop.tsx");
    expect(d).toContain("const [chatCollapsed, setChatCollapsed] = useState(false);");
    expect(d).toContain("setChatCollapsed(readChatCollapsed(typeof window === \"undefined\" ? null : window.localStorage));");
    expect(d).toContain("writeChatCollapsed(typeof window === \"undefined\" ? null : window.localStorage, next);");
  });
});

describe("folded, the weeks get the width", () => {
  it("a 44px tab column when folded, the 26rem chat when open; only on a wide screen", () => {
    expect(builderGridClass(true)).toContain("@5xl:grid-cols-[2.75rem_minmax(0,1fr)]");
    expect(builderGridClass(false)).toContain("@5xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]");
    for (const c of [builderGridClass(true), builderGridClass(false)]) for (const cls of c.split(" ")) expect(cls.startsWith("@5xl:")).toBe(true);
  });
  it("the tab says AI with a chevron, shows only on a wide screen, and opens the chat again", () => {
    const d = read("components/coach/desktop/program-builder-desktop.tsx");
    expect(d).toContain('className="hidden @5xl:flex relative w-11');
    expect(d).toContain("onClick={() => setCollapsed(false)}");
    expect(d).toContain('[writing-mode:vertical-rl]">AI</span>');
    const chat = read("components/coach/desktop/program-builder-chat.tsx");
    expect(chat).toContain('aria-label="Hide Build with AI"');
    expect(chat).toContain('className="hidden @5xl:inline-flex');
  });
});

describe("the chat stays mounted while folded (the typed draft and the conversation survive)", () => {
  it("folding only hides it on a wide screen; it is never taken off the page", () => {
    const d = read("components/coach/desktop/program-builder-desktop.tsx");
    expect(d).toContain('<div className={chatCollapsed ? "@5xl:hidden" : ""}>\n            <ProgramBuilderChat');
    // the one ProgramBuilderChat sits under the embedded check only, never under chatCollapsed
    const at = d.indexOf("<ProgramBuilderChat");
    const before = d.slice(d.lastIndexOf("{!embedded && (", at), at);
    expect(before).not.toMatch(/\{\s*!chatCollapsed\s*&&/);
    expect(before).not.toMatch(/chatCollapsed\s*\?\s*null/);
    expect(d.split("<ProgramBuilderChat").length - 1).toBe(1);
  });
});

describe("a dot on the tab for new output while folded", () => {
  it("built days, answers, questions and warnings count; the coach's own words, a pasted program and earlier messages do not", () => {
    for (const kind of ["say", "progress", "warn", "answer", "preview", "plan", "learn", "offer_week"]) expect(isNewOutput({ kind })).toBe(true);
    expect(isNewOutput({ kind: "coach" })).toBe(false);
    expect(isNewOutput({ kind: "import" })).toBe(false);
    expect(isNewOutput({ kind: "say", historic: true })).toBe(false);
    expect(isNewOutput(undefined)).toBe(false);
  });
  it("only while folded; opening the chat clears it", () => {
    const d = read("components/coach/desktop/program-builder-desktop.tsx");
    expect(d).toContain("if (chatCollapsed) setChatHasNew(true);");
    expect(d).toContain("if (!next) setChatHasNew(false);");
    expect(d).toContain("{chatHasNew && <span");
    const chat = read("components/coach/desktop/program-builder-chat.tsx");
    expect(chat).toContain("if (isNewOutput(msgs[msgs.length - 1])) onNewOutput?.();");
  });
});

describe("review of b9767c48", () => {
  it("folding stops a listening microphone (it would go on recording in the hidden panel)", () => {
    const chat = read("components/coach/desktop/program-builder-chat.tsx");
    const hide = chat.slice(chat.lastIndexOf("<button", chat.indexOf('aria-label="Hide Build with AI"')), chat.indexOf('aria-label="Hide Build with AI"'));
    expect(hide).toMatch(/onClick=\{\(\) => \{\n\s+stopAllMics\(\);\n\s+onCollapse\(\);/);
  });
  it("the same Spotter notes read again (a refresh hands over a new array) are not new output; different notes are", () => {
    const a = [{ checkKind: "redundancy", patternKey: "hinge", headline: "Two hinges on Day 1" }];
    const again = a.map((n) => ({ ...n, promptStopSuggesting: false }));
    expect(spotterNotesKey(again)).toBe(spotterNotesKey(a));
    expect(spotterNotesKey([...a, { checkKind: "missing_pattern", patternKey: "pull", headline: "No pull on Day 2" }])).not.toBe(spotterNotesKey(a));
    expect(spotterNotesKey(null)).toBe("");
    expect(spotterNotesKey([])).toBe("");
    const chat = read("components/coach/desktop/program-builder-chat.tsx");
    expect(chat).toContain("const notesKey = spotterNotesKey(spotterNotes);");
    expect(chat).toContain("    if (notesKey) onNewOutput?.();\n    // eslint-disable-next-line react-hooks/exhaustive-deps\n  }, [notesKey]);");
    expect(chat).not.toContain("}, [spotterNotes]);");
  });
});

describe("open, the whole panel stays in view while the weeks scroll", () => {
  it("sticky under the shell's 56px top bar, never taller than the view; the conversation scrolls inside it", () => {
    const d = read("components/coach/desktop/program-builder-desktop.tsx");
    expect(d).toContain("@5xl:sticky @5xl:top-[4.5rem]");
    expect(d).not.toContain("@5xl:top-4");
    expect(read("components/coach/coach-desktop-shell.tsx")).toContain('<header data-phone-back-host className="sticky top-0 z-30 h-[calc(3.5rem+env(safe-area-inset-top))]');
    const chat = read("components/coach/desktop/program-builder-chat.tsx");
    expect(chat).toContain("flex flex-col min-w-0 @5xl:max-h-[calc(100dvh-5.5rem)]");
    expect(chat).toContain("@5xl:flex-1 @5xl:min-h-0 @5xl:overflow-y-auto");
    expect(chat).not.toContain("@5xl:max-h-[70vh]");
  });
  it("no ancestor between the page and the chat clips or scrolls (an overflow there turns sticky off)", () => {
    const page = read("app/(coach)/groups/[groupId]/programs/[programId]/page.tsx");
    const d = read("components/coach/desktop/program-builder-desktop.tsx");
    const shell = read("components/coach/coach-desktop-shell.tsx");
    const mainTag = shell.slice(shell.indexOf('<main id="main-content" tabIndex={-1}'), shell.indexOf(">", shell.indexOf('<main id="main-content" tabIndex={-1}')));
    for (const [name, src] of [["page", page], ["builder", d.slice(0, d.indexOf("data-builder-chat-column"))], ["shell main", mainTag]] as const) {
      expect(src, name).not.toMatch(/overflow-(hidden|auto|scroll|clip|x-|y-)/);
    }
  });
});
