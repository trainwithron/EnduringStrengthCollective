import { describe, it, expect, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  fillMacros,
  leaveMacro,
  macroAutofill,
  mismatchLine,
  remainderKey,
  sittingAutofill,
  startSitting,
  typeMacro,
  withAutofill,
  type MacroDraft,
  type MacroKey,
  type MacroSitting,
} from "./macro-autofill";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }) }));

// Ron, Oct 21: "it needs to automatically fill in the last blank ... I shouldn't have to add them up."
const d = (calories: string, protein: string, carbs: string, fat: string): MacroDraft => ({ calories, protein, carbs, fat });
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const FORMS = ["components/coach/desktop/standing-macro-target-card.tsx", "components/coach/desktop/daily-macros-form.tsx", "components/coach/desktop/bulk-macro-range-form.tsx"];

describe("the one blank is worked out from the other three", () => {
  it("protein (Ron's example: 2645 kcal, carbs 180, fat 160 -> 121 g)", () => {
    expect(macroAutofill(d("2645", "", "180", "160"))).toEqual({ key: "protein", value: 121, mismatchTotal: null });
  });
  it("carbs, fat and calories", () => {
    expect(macroAutofill(d("2645", "121", "", "160"))).toEqual({ key: "carbs", value: 180, mismatchTotal: null });
    expect(macroAutofill(d("2645", "121", "180", ""))).toEqual({ key: "fat", value: 160, mismatchTotal: null });
    expect(macroAutofill(d("", "121", "180", "160"))).toEqual({ key: "calories", value: 2644, mismatchTotal: null });
  });
  it("rounds to whole grams (and whole calories)", () => {
    // 2000 - 4*150 - 4*200 = 600 / 9 = 66.67
    expect(macroAutofill(d("2000", "150", "200", "")).value).toBe(67);
    // 2001 - 4*150 - 9*60 = 861 / 4 = 215.25
    expect(macroAutofill(d("2001", "150", "", "60")).value).toBe(215);
    expect(macroAutofill(d("", "150.5", "200", "60")).value).toBe(1942);
  });
  it("never below 0 when the other three already pass the calories, and the line says what they add up to", () => {
    // 4*300 + 9*100 = 2100
    expect(macroAutofill(d("1500", "", "300", "100"))).toEqual({ key: "protein", value: 0, mismatchTotal: 2100 });
    expect(macroAutofill(d("1000", "200", "200", "")).value).toBe(0);
    // 0 with the rest within 25 kcal of the calories: no line
    expect(macroAutofill(d("1620", "180", "", "100"))).toEqual({ key: "carbs", value: 0, mismatchTotal: null });
  });
  it("nothing with two or more blanks, or when one of the other three is not a number", () => {
    expect(macroAutofill(d("2645", "", "", "160")).key).toBeNull();
    expect(macroAutofill(d("", "", "", "")).key).toBeNull();
    expect(macroAutofill(d("abc", "", "180", "160")).key).toBeNull();
    expect(macroAutofill(d("2645", "", "-5", "160")).key).toBeNull();
  });
  it("what is saved is what is shown: the worked-out number fills the blank, a typed one is never changed", () => {
    expect(withAutofill(d("2645", "", "180", "160"))).toEqual(d("2645", "121", "180", "160"));
    expect(withAutofill(d("2645", "130", "180", "160"))).toEqual(d("2645", "130", "180", "160"));
  });
});

describe("all four typed and not adding up", () => {
  it("more than 25 kcal apart: one quiet line with what they add up to", () => {
    // 4*150 + 4*200 + 9*80 = 2120
    const fill = macroAutofill(d("2500", "150", "200", "80"));
    expect(fill).toEqual({ key: null, value: null, mismatchTotal: 2120 });
    expect(mismatchLine(fill)).toBe("These add up to 2,120 calories");
  });
  it("within 25 kcal: nothing", () => {
    expect(mismatchLine(macroAutofill(d("2645", "121", "180", "160")))).toBeNull();
    expect(mismatchLine(macroAutofill(d("2145", "150", "200", "80")))).toBeNull();
    expect(mismatchLine(macroAutofill(d("2146", "150", "200", "80")))).toBe("These add up to 2,120 calories");
  });
});

// Ron, Dec 6: "if I have my calories set to 2,400 and I hit my protein number in there as 180 ... and then my carbs ... say 300. It should auto-calculate the remaining macro, which would be fats ... and
// vice versa. So if I do protein and fat, then the carbs that are left over should autofill."
const typing = (start: MacroDraft, ...steps: [MacroKey, string][]): MacroSitting => steps.reduce((s, [k, v]) => typeMacro(s, k, v), startSitting(start));
const shown = (s: MacroSitting) => withAutofill(s.draft, sittingAutofill(s));
const SAVED = d("2400", "180", "250", "75");
const BLANK = d("", "", "", "");

describe("the remaining macro is worked out from the calories and the other two", () => {
  it("a saved 2400 / 180 / 250 / 75 with carbs changed to 300: fat becomes 53", () => {
    const s = typing(SAVED, ["carbs", "300"]);
    expect(sittingAutofill(s)).toEqual({ key: "fat", value: 53, mismatchTotal: null });
    expect(shown(s)).toEqual(d("2400", "180", "300", "53"));
  });
  it("recomputed on every keystroke", () => {
    expect(shown(typing(SAVED, ["carbs", "3"])).fat).toBe("185");
    expect(shown(typing(SAVED, ["carbs", "3"], ["carbs", "30"])).fat).toBe("173");
    expect(shown(typing(SAVED, ["carbs", "3"], ["carbs", "30"], ["carbs", "300"])).fat).toBe("53");
  });
  it("from blank: calories, protein 180, then carbs 300 -> fat 53", () => {
    expect(shown(typing(BLANK, ["calories", "2400"], ["protein", "180"], ["carbs", "300"]))).toEqual(d("2400", "180", "300", "53"));
  });
  it("from blank: calories, protein 180, then fat 80 -> carbs 240", () => {
    const s = typing(BLANK, ["calories", "2400"], ["protein", "180"], ["fat", "80"]);
    expect(sittingAutofill(s)).toEqual({ key: "carbs", value: 240, mismatchTotal: null });
  });
  it("a saved target nobody has typed into is left alone", () => {
    expect(sittingAutofill(startSitting(SAVED))).toEqual({ key: null, value: null, mismatchTotal: null });
    expect(sittingAutofill(startSitting(d("2500", "150", "200", "80")))).toEqual({ key: null, value: null, mismatchTotal: 2120 });
  });
  it("which one is remaining: the one typed into least recently; untouched ones are oldest, fat first, then carbs, protein last", () => {
    expect(remainderKey([])).toBe("fat");
    expect(remainderKey(["calories"])).toBe("fat");
    expect(remainderKey(["protein"])).toBe("fat");
    expect(remainderKey(["fat"])).toBe("carbs");
    expect(remainderKey(["fat", "carbs"])).toBe("protein");
    expect(remainderKey(["fat", "carbs", "protein"])).toBe("fat");
    expect(remainderKey(["calories", "carbs", "protein", "fat"])).toBe("carbs");
    // a saved target with fat changed to 80: carbs is what is left (2400 - 720 - 720 = 960 / 4)
    expect(sittingAutofill(typing(SAVED, ["fat", "80"]))).toEqual({ key: "carbs", value: 240, mismatchTotal: null });
  });
  it("changing calories recomputes it the same way", () => {
    // 2600 - 720 - 1000 = 880 / 9 = 97.8
    expect(sittingAutofill(typing(SAVED, ["calories", "2600"]))).toEqual({ key: "fat", value: 98, mismatchTotal: null });
    expect(shown(typing(SAVED, ["carbs", "300"], ["calories", "2600"])).fat).toBe("76");
  });
  it("typing into the worked-out field makes it theirs: nothing else moves, and the line shows when it does not add up", () => {
    const s = typing(SAVED, ["carbs", "300"], ["fat", "6"], ["fat", "60"]);
    // 720 + 1200 + 540
    expect(sittingAutofill(s)).toEqual({ key: null, value: null, mismatchTotal: 2460 });
    expect(shown(s)).toEqual(d("2400", "180", "300", "60"));
    // still theirs after leaving the field
    expect(sittingAutofill(leaveMacro(s, "fat")).key).toBeNull();
  });
  it("then the next-oldest is the one worked out on the next edit", () => {
    // carbs, fat (theirs), carbs again: protein was never touched. 2400 - 1120 - 540 = 740 / 4
    expect(sittingAutofill(typing(SAVED, ["carbs", "300"], ["fat", "60"], ["carbs", "280"]))).toEqual({ key: "protein", value: 185, mismatchTotal: null });
    // all three typed (fat over the worked-out number), then calories: protein is the oldest. 2500 - 1200 - 540 = 760 / 4
    expect(sittingAutofill(typing(SAVED, ["protein", "190"], ["carbs", "300"], ["fat", "60"], ["calories", "2500"]))).toEqual({ key: "protein", value: 190, mismatchTotal: null });
  });
  it("calories blank: calories is the one worked out, as before", () => {
    expect(sittingAutofill(typing(BLANK, ["protein", "180"], ["carbs", "300"], ["fat", "60"]))).toEqual({ key: "calories", value: 2460, mismatchTotal: null });
    // typing calories over it makes it theirs
    expect(sittingAutofill(typing(BLANK, ["protein", "180"], ["carbs", "300"], ["fat", "60"], ["calories", "2400"]))).toEqual({ key: null, value: null, mismatchTotal: 2460 });
    // a saved target with its calories emptied and left: 720 + 1000 + 675
    expect(sittingAutofill(leaveMacro(typing(SAVED, ["calories", ""]), "calories"))).toEqual({ key: "calories", value: 2395, mismatchTotal: null });
  });
  it("over budget: the remaining macro is 0 and the line says what the others add up to", () => {
    // 720 + 2000 = 2720
    const s = typing(SAVED, ["carbs", "500"]);
    expect(sittingAutofill(s)).toEqual({ key: "fat", value: 0, mismatchTotal: 2720 });
    expect(mismatchLine(sittingAutofill(s))).toBe("These add up to 2,720 calories");
    expect(shown(s).fat).toBe("0");
  });
  it("a single blank macro is the one worked out, whatever was typed last", () => {
    // 2645 - 800 - 1440 = 405 / 4
    expect(sittingAutofill(typing(d("2645", "", "180", "160"), ["carbs", "200"]))).toEqual({ key: "protein", value: 101, mismatchTotal: null });
    expect(sittingAutofill(typing(d("2645", "", "180", "160"), ["calories", "2700"])).key).toBe("protein");
    // from blank, the worked-out fat stays the blank one as the coach moves between the other fields. 2400 - 800 - 1200 = 400 / 9
    const s = typing(BLANK, ["calories", "2400"], ["protein", "180"], ["carbs", "300"], ["protein", "200"]);
    expect(s.draft.fat).toBe("");
    expect(sittingAutofill(s)).toEqual({ key: "fat", value: 44, mismatchTotal: null });
  });
  it("a field emptied to retype stays empty while they are in it; left empty, it is the one worked out", () => {
    const emptied = typing(SAVED, ["carbs", "25"], ["carbs", "2"], ["carbs", ""]);
    expect(sittingAutofill(emptied).key).toBeNull();
    expect(shown(emptied)).toEqual(d("2400", "180", "", "75"));
    expect(shown(typeMacro(emptied, "carbs", "300"))).toEqual(d("2400", "180", "300", "53"));
    // 2400 - 720 - 675 = 1005 / 4
    expect(sittingAutofill(leaveMacro(emptied, "carbs"))).toEqual({ key: "carbs", value: 251, mismatchTotal: null });
    // the worked-out number deleted and left: worked out again
    const cleared = typing(SAVED, ["carbs", "300"], ["fat", ""]);
    expect(shown(cleared).fat).toBe("");
    expect(shown(leaveMacro(cleared, "fat")).fat).toBe("53");
    // another field emptied after fat was worked out: fat keeps the worked-out 53, it does not go back to the saved 75
    const moved = typing(SAVED, ["carbs", "300"], ["protein", ""]);
    expect(shown(moved)).toEqual(d("2400", "", "300", "53"));
    // 2400 - 1200 - 477 = 723 / 4
    expect(sittingAutofill(leaveMacro(moved, "protein"))).toEqual({ key: "protein", value: 181, mismatchTotal: null });
    // leaving a field that was not emptied changes nothing
    expect(leaveMacro(typing(SAVED, ["carbs", "300"]), "carbs")).toEqual(typing(SAVED, ["carbs", "300"]));
  });
  it("two blanks, or a number that is not one: nothing", () => {
    expect(sittingAutofill(typing(BLANK, ["calories", "2400"], ["protein", "180"])).key).toBeNull();
    expect(sittingAutofill(typing(SAVED, ["carbs", "-5"])).key).toBeNull();
  });
  it("numbers put in by a button keep what is shown and start a new sitting", () => {
    const s = fillMacros(typing(SAVED, ["carbs", "300"]), { calories: "2500" });
    expect(s).toEqual(startSitting(d("2500", "180", "300", "53")));
    expect(sittingAutofill(s).key).toBeNull();
    expect(sittingAutofill(typeMacro(s, "protein", "200")).key).toBe("fat");
  });
});

describe("in the coach's target forms", () => {
  it("the standing target shows the worked-out protein muted, with a small note", async () => {
    const { StandingMacroTargetCard } = await import("@/components/coach/desktop/standing-macro-target-card");
    const html = renderToStaticMarkup(
      createElement(StandingMacroTargetCard, {
        athleteId: "a",
        groupId: "g",
        initial: { calories: 2645, proteinG: null, carbsG: 180, fatG: 160 },
        latestExplicit: null,
        upcomingOverrides: [],
        calendarHref: "/x",
        todayKey: "2026-10-21",
      })
    );
    expect(html).toContain('value="121"');
    expect(html).toContain("(worked out)");
    expect(html).toMatch(/value="121"[^>]*text-steel italic|text-steel italic[^>]*value="121"/);
  });
  it("a saved standing target is shown as saved: nothing worked out until the coach types", async () => {
    const { StandingMacroTargetCard } = await import("@/components/coach/desktop/standing-macro-target-card");
    const html = renderToStaticMarkup(
      createElement(StandingMacroTargetCard, {
        athleteId: "a",
        groupId: "g",
        initial: { calories: 2400, proteinG: 180, carbsG: 250, fatG: 75 },
        latestExplicit: null,
        upcomingOverrides: [],
        calendarHref: "/x",
        todayKey: "2026-12-06",
      })
    );
    for (const v of ["2400", "180", "250", "75"]) expect(html).toContain(`value="${v}"`);
    expect(html).not.toContain("(worked out)");
    expect(html).not.toContain("italic");
  });
  it("all three forms that take the four numbers use the one hook, and save the filled values", () => {
    for (const f of FORMS) {
      const s = read(f);
      expect(s, f).toContain("useMacroDraft(");
      // the rule and the edit order live in the hook, never in a form
      expect(s, f).not.toMatch(/macroAutofill\(|typeMacro\(|setCalories|setProtein|setCarbs|setFat/);
      expect(s, f).toContain("<MacroMismatchLine fill={fill} />");
      // the standing card draws its four fields in one loop
      const loop = f.includes("standing");
      expect(s.match(/<WorkedOutTag /g)?.length, f).toBe(loop ? 1 : 4);
      // every field reports typing and leaving, so the edit order is complete
      expect(s.match(loop ? /field\.onChange\(e\)/g : /onChange=\{auto\.(calories|protein|carbs|fat)\.onChange\}/g)?.length, f).toBe(loop ? 1 : 4);
      expect(s.match(loop ? /onBlur=\{field\.onBlur\}/g : /onBlur=\{auto\.(calories|protein|carbs|fat)\.onBlur\}/g)?.length, f).toBe(loop ? 1 : 4);
    }
    expect(read("components/coach/desktop/daily-macros-form.tsx")).toContain("protein_g: filled.protein ? Number(filled.protein) : null,");
    expect(read("components/coach/desktop/bulk-macro-range-form.tsx")).toContain("protein_g: filled.protein ? Number(filled.protein) : null,");
    expect(read("components/coach/desktop/standing-macro-target-card.tsx")).toContain("const raw = filled[f.macro].trim();");
  });
  it("the hook keeps the sitting with the shared rule: typing, leaving, and numbers put in by a button", () => {
    const s = read("lib/use-macro-draft.ts");
    expect(s).toContain("useState(() => startSitting(initial))");
    expect(s).toContain("setSitting((s) => typeMacro(s, key, value))");
    expect(s).toContain("setSitting((s) => leaveMacro(s, key))");
    expect(s).toContain("setSitting((s) => fillMacros(s, values))");
    expect(s).toContain("const filled = withAutofill(sitting.draft, fill);");
    // the worked-out field shows the worked-out number, muted
    expect(s).toContain("value: filled[key],");
    expect(s).toContain("const auto = fill.key === key && fill.value != null;");
  });
  it("body weight sets protein as if typed; the carb fills and the calculator put numbers in without recomputing", () => {
    for (const f of ["components/coach/desktop/daily-macros-form.tsx", "components/coach/desktop/bulk-macro-range-form.tsx"]) {
      const s = read(f);
      expect(s, f).toContain('if (w > 0) macros.type("protein", estimateProteinFromBodyWeight(w).toString());');
      expect(s, f).toContain("macros.fillIn({ carbs: result.carbsG.toString(), fat: result.fatG.toString() });");
      // worked out from the numbers shown
      expect(s, f).toContain("(Number(filled.calories), Number(filled.protein), kind)");
    }
    const standing = read("components/coach/desktop/standing-macro-target-card.tsx");
    expect(standing).toContain("macros.fillIn({ calories: String(m.calories), protein: String(m.protein), carbs: String(m.carbs), fat: String(m.fats) });");
    expect(standing).toContain("macros.fillIn(toDraft(parsed));");
  });
  it("every screen where a calorie and macro target is typed and saved uses the hook", () => {
    // A component with number fields that saves a daily or standing target. The weekly check-in's number fields are the engine's inputs (weights, current calories); its target is computed, not typed.
    const NOT_TYPED = ["components/coach/desktop/weekly-checkin-panel.tsx"];
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const n of readdirSync(join(__dirname, "..", dir))) {
        const rel = `${dir}/${n}`;
        if (statSync(join(__dirname, "..", rel)).isDirectory()) walk(rel);
        else if (n.endsWith(".tsx")) {
          const s = read(rel);
          if (/type="number"/.test(s) && /from\("daily_macros"\)\s*\.upsert\(|applyStandingTarget\(|saveStandingTarget\(/.test(s)) found.push(rel);
        }
      }
    };
    walk("app");
    walk("components");
    expect(found.sort()).toEqual([...FORMS, ...NOT_TYPED].sort());
    for (const f of NOT_TYPED) expect(read(f), f).not.toMatch(/setProtein|setCarbs|setFat/);
  });
});
