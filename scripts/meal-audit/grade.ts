// The judgment half: a separate model pass grades whether each option is a real, appetizing meal (the automatic checks in score.ts cover what can be counted).
// Five cases are also graded by hand by the auditing session, as a check on this grader (reports/meal-audit/RESULTS.md).
import { callClaude, extractJson } from "@/lib/anthropic-client";

export const RUBRIC = `You are auditing meal suggestions made by a coaching app for one meal slot. Grade each option strictly, as an experienced sports dietitian who also cooks would.
Each score is 1 (wrong, absurd or inedible) to 5 (what a good dietitian would happily hand a client).

For each option:
1. realDish: a coherent, recognisable dish or plate a person would actually make and eat (not a pile of unrelated ingredients); ingredients that exist in a normal grocery store.
2. portions: every amount is sensible for one person at one sitting (e.g. no 400 g of spinach, no 120 g of oil, no 10 egg whites at a snack, no 300 g of dry rice); the amounts are stated clearly (cooked vs dry where it matters).
3. appetizing: would taste good; seasoning or a sauce where a dish needs one; not bland "macro math" food unless the slot calls for it.
4. slotFit: fits the meal slot (breakfast foods at breakfast, a snack is snack-sized and quick) and the client's stated requests.
5. overall.

Then list concrete problems (max 4 per option), each with a severity:
 HIGH = would harm or clearly fail this client (an allergen or forbidden food, an absurd amount); MEDIUM = the coach would fix it every time; LOW = polish.
Do NOT check macro numbers or allergies yourself beyond what is obvious from the text; they are checked elsewhere.

Respond with ONLY a JSON object: {"options":[{"index":n,"realDish":n,"portions":n,"appetizing":n,"slotFit":n,"overall":n,"issues":[{"severity":"HIGH|MEDIUM|LOW","text":"..."}]}]}`;

export interface OptionGrade {
  index: number;
  realDish: number;
  portions: number;
  appetizing: number;
  slotFit: number;
  overall: number;
  issues: { severity: "HIGH" | "MEDIUM" | "LOW"; text: string }[];
}

export async function gradeOptions(args: {
  slot: string;
  target: { p: number; c: number; f: number };
  client: string;
  options: { name: string; lines: string[] }[];
  coachId: string;
}): Promise<{ options: OptionGrade[] } | { error: string }> {
  if (args.options.length === 0) return { options: [] };
  const userText = [
    `Meal slot: ${args.slot}. Target for the meal: ${args.target.p} g protein, ${args.target.c} g carbs, ${args.target.f} g fat.`,
    `The client: ${args.client}`,
    "",
    ...args.options.map((o, i) => `Option ${i}: ${o.name}\n${o.lines.map((l) => `  - ${l.replace(/<[^>]+>/g, "")}`).join("\n")}`),
  ].join("\n");
  try {
    const text = await callClaude({ system: RUBRIC, userText, maxTokens: 16000, retryOnTruncation: false, meta: { feature: "audit_grade" as never, userId: args.coachId } });
    return JSON.parse(extractJson(text)) as { options: OptionGrade[] };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
