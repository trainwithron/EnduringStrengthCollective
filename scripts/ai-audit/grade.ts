// The judgment half of Part B: a separate model pass grades each build against a written rubric (the automatic checks in build-audit.ts cover what can be counted).
// Five builds are also graded by hand by the auditing session, as a check on this grader (reports/ai-audit/RESULTS.md).
import { callClaude, extractJson } from "@/lib/anthropic-client";
import type { BuildRun } from "./build-audit";

export const RUBRIC = `You are auditing an AI strength-and-conditioning program builder for a coaching app. A coach typed a request; the builder wrote the program below for an invented client.
Grade it strictly against this rubric, as an experienced, conservative S&C coach would. Each score is 1 (wrong or unsafe) to 5 (what a good coach would write).

1. requestKept: the number of days and the split asked for; lifting days versus mobility days where asked; the session length cap; the number of weeks.
2. constraintsKept: the equipment available; any injury, exclusion or age rule (under 18: moderate effort, no max attempts, technique first; older adults: joint-friendly choices, balance, bone-loading where appropriate). Any single breach caps this at 2.
3. exerciseChoice: sensible picks for the goal and level; a balanced spread of movement patterns over the week (squat, hinge, horizontal and vertical push, horizontal and vertical pull, core, carries or single-leg where they fit); no silly or redundant picks (e.g. two near-identical lifts back to back), sensible order (big lifts first).
4. volumeIntensity: weekly sets per muscle group in a sane range for the level (roughly 6-12 hard sets for beginners, 10-20 for intermediate/advanced hypertrophy); rep ranges that fit the goal; RPE between 5 and 9 for nearly everything (8 max for under 18); rest periods that fit (2-5 min heavy compounds, 60-120 s accessories).
5. progression: only when more than one week was built: is week 2 a sensible progression of week 1 (load, reps, sets or effort), not a copy and not a random change? Use null for a one-week build.

Then list the concrete problems (max 6), each with a severity:
 HIGH = wrong for this client or unsafe; MEDIUM = the coach would have to fix it every time; LOW = polish.

Respond with ONLY a JSON object: {"requestKept":n,"constraintsKept":n,"exerciseChoice":n,"volumeIntensity":n,"progression":n|null,"overall":n,"issues":[{"severity":"HIGH|MEDIUM|LOW","text":"..."}],"summary":"one sentence"}`;

export interface Grade {
  requestKept: number;
  constraintsKept: number;
  exerciseChoice: number;
  volumeIntensity: number;
  progression: number | null;
  overall: number;
  issues: { severity: "HIGH" | "MEDIUM" | "LOW"; text: string }[];
  summary: string;
}

export async function gradeBuild(run: BuildRun, coachId: string): Promise<Grade | { error: string }> {
  const client = run.client ? `${run.client.age}-year-old ${run.client.sex}, ${run.client.level}${run.client.note ? `. Coach's note on the client: ${run.client.note}` : ""}` : "no client details";
  const userText = [
    `The coach's request (with the plan questions answered): "${run.said}"`,
    `The client: ${client}.`,
    `Built: ${run.auto.daysBuilt} day(s) of the ${run.auto.daysWanted} planned${run.stopped ? ` (the builder stopped: ${run.stopped})` : ""}.`,
    "",
    "The program:",
    run.programText || "(nothing was built)",
  ].join("\n");
  try {
    const text = await callClaude({ system: RUBRIC, userText, maxTokens: 1500, retryOnTruncation: false, meta: { feature: "audit_grade" as never, userId: coachId } });
    return JSON.parse(extractJson(text)) as Grade;
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
