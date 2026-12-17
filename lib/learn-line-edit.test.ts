import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fixNewest } from "@/lib/builder-chat";
import { proposeRule } from "@/lib/learning-rule";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

// Ron, Dec 17: "I should be able to edit the text if voice to text doesn't pick up quite right, because that was supposed to be TOO leg heavy, not TWO leg heavy."
const HEARD = "this is a little bit two leg heavy for full body";
const MEANT = "this is a little bit too leg heavy for full body";

describe("fixing words that were already sent", () => {
  it("the newest one with the old words is fixed, the others are left", () => {
    expect(fixNewest(["less volume", HEARD], HEARD, MEANT)).toEqual(["less volume", MEANT]);
    expect(fixNewest([HEARD, "less volume", HEARD], HEARD, MEANT)).toEqual([HEARD, "less volume", MEANT]);
  });
  it("words inside a longer message are fixed in their place, and a $ is kept as typed", () => {
    expect(fixNewest([`week 2 only. ${HEARD}`], HEARD, "$& less legs")).toEqual(["week 2 only. $& less legs"]);
  });
  it("nothing to fix: the same list comes back", () => {
    const list = ["less volume"];
    expect(fixNewest(list, HEARD, MEANT)).toBe(list);
    expect(fixNewest(list, "", MEANT)).toBe(list);
  });
  it("what is remembered is read again from the fixed words", () => {
    expect(proposeRule({ correction: MEANT })!.summary).toBe("I'll remember: this is a little bit too leg heavy for full body.");
  });
  it("the card has Edit, reads and saves with the fixed words, and the chat passes them on to the run and the message", () => {
    const line = read("components/coach/desktop/learn-line.tsx");
    expect(line).toContain("body: JSON.stringify({ correction: words, groupId, athleteId, programId, ...payload }),");
    expect(line).toContain('await post({ action: "propose", correction: next,');
    expect(line).toContain("onEdited?.(words, next);");
    const chat = read("components/coach/desktop/program-builder-chat.tsx");
    expect(chat).toContain("onEdited={fixWords}");
    expect(chat).toContain("corrections.current = fixed;");
  });
});
