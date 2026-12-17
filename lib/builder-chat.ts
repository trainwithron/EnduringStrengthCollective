// The AI Program Builder as ONE conversation (Ron, Nov 24: "The program builder should really act as more like a chatbot instead of the what you ask for and ask why"; approved
// mockup reports/program-builder-chat-mockup.html). The pure parts: the messages, how they are saved with the program, the plan-first turn and its questions, and what a message
// from the coach is asking for. The conversation itself is components/coach/desktop/program-builder-chat.tsx; the building underneath is the same routes as before.
import { isNewRequest, parseBuildRequest, weekDaysFor, type ExistingDay } from "@/lib/ai-day-request";
import { mobilityDayPlan, mobilityDaysWanted, namedMobilityDays } from "@/lib/ai-day-rules";
import { isEditRequest } from "@/lib/ai-week-edit";
import { detectImportKind } from "@/lib/import-input-kind";

// ---- the messages ----

export type QuestionKey = "weeks" | "session" | "equipment";
export interface PlanQuestion {
  key: QuestionKey;
  ask: string;
  options: { label: string; adds: string }[];
}
export interface RebuildTarget {
  week: number;
  day: number | null;
}
export interface ProgressItem {
  week: number;
  day: number;
  title: string | null;
  state: "done" | "now";
}

type Base = { id: string; historic?: boolean; done?: boolean };
export type ChatMsg = Base &
  (
    | { kind: "coach"; text: string }
    // the plan line from the deterministic parsers, the client's goal sheet line, the questions still missing, and (for "rebuild week 1") what it replaces
    // for a rebuild, `request` is the run's own request and `said` the rebuild words, which go along as a change (review of b60a390f)
    | { kind: "plan"; request: string; line: string; sheetLine: string | null; questions: PlanQuestion[]; rebuild: (RebuildTarget & { replaces: string; said?: string | null }) | null }
    // `request`: what the run was built from (the words with the tapped answers), so a rebuild after a reload still knows it
    | { kind: "progress"; items: ProgressItem[]; ended: "done" | "paused" | "stopped" | null; request?: string }
    | { kind: "say"; text: string; tone?: "info" | "error" }
    | { kind: "warn"; lines: string[] }
    | { kind: "offer_week"; week: number }
    | { kind: "answer"; question: string; text: string; change: string | null }
    | { kind: "preview"; lines: string[]; skipped: string[]; flags: string[]; plan: unknown[] }
    | { kind: "learn"; correction: string }
    | { kind: "import"; text: string }
  );

// What is kept with the program (coach_chat_threads / coach_chat_messages with its program_id): the coach's words as they are, everything else as a small JSON object. A message
// read back is history: its buttons are not offered again (an old preview is never applied from an old screen). The interactive one-offs (the learning question, the import
// choice, the next-week offer) are not kept.
export const KEPT_KINDS: ReadonlySet<ChatMsg["kind"]> = new Set(["coach", "plan", "progress", "say", "warn", "answer", "preview"]);

export function encodeMsg(m: ChatMsg): { role: "coach" | "assistant"; body: string } | null {
  if (!KEPT_KINDS.has(m.kind)) return null;
  if (m.kind === "coach") return { role: "coach", body: m.text.slice(0, 4000) };
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, historic, done, ...rest } = m;
  return { role: "assistant", body: JSON.stringify({ v: 1, ...rest }) };
}

// Words fixed after they were sent (Ron, Dec 17: voice typing heard "two" for "too"): the newest of these that has the old words gets the new ones in their place; none has them = unchanged.
export function fixNewest(list: string[], from: string, to: string): string[] {
  const at = from ? list.map((t) => t.includes(from)).lastIndexOf(true) : -1;
  return at === -1 ? list : list.map((t, i) => (i === at ? t.replace(from, () => to) : t));
}

export function decodeMsg(id: string, role: string, body: string): ChatMsg | null {
  if (role === "coach") return { id, kind: "coach", text: body, historic: true };
  try {
    const o = JSON.parse(body) as { v?: number; kind?: string };
    if (o && o.v === 1 && typeof o.kind === "string" && KEPT_KINDS.has(o.kind as ChatMsg["kind"])) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { v, ...rest } = o as Record<string, unknown>;
      return { ...(rest as object), id, historic: true, done: true } as ChatMsg;
    }
  } catch {
    // an older answer from the program chat: plain words
  }
  return { id, kind: "say", text: body, historic: true };
}

// ---- the plan-first turn ----

export const PLAN_QUESTIONS: Record<QuestionKey, PlanQuestion> = {
  weeks: { key: "weeks", ask: "How many weeks?", options: [{ label: "Just week 1", adds: "1 week" }, { label: "4 weeks", adds: "4 weeks" }, { label: "6 weeks", adds: "6 weeks" }] },
  session: { key: "session", ask: "How long can each session be?", options: [{ label: "45 min", adds: "45 minute sessions" }, { label: "60 min", adds: "60 minute sessions" }, { label: "75 min", adds: "75 minute sessions" }] },
  equipment: {
    key: "equipment",
    ask: "What equipment?",
    options: [{ label: "Full gym", adds: "full gym" }, { label: "Dumbbells only", adds: "dumbbells only" }, { label: "Home, bands only", adds: "at home with bands only" }],
  },
};

const SESSION_SAID = /\b\d{2,3}\s*-?\s*(?:min|mins|minutes?)\b|\b(?:an?|one|1|1\.5|half an?|two|2)\s*(?:hours?|hrs?)\b/i;
const EQUIPMENT_SAID = /\b(?:gym|dumbbells?|db|barbells?|bands?|kettlebells?|kb|machines?|cables?|bodyweight|body weight|equipment|at home|home gym|garage)\b/i;

// The questions still missing (at most 3), in a fixed order and with tap answers: the number of weeks, the session length and the equipment, each only when the words do not say it.
export function missingQuestions(text: string): PlanQuestion[] {
  const parsed = parseBuildRequest(text);
  const out: PlanQuestion[] = [];
  if (parsed.weeks == null && !parsed.finishWeek) out.push(PLAN_QUESTIONS.weeks);
  if (!SESSION_SAID.test(text)) out.push(PLAN_QUESTIONS.session);
  if (!EQUIPMENT_SAID.test(text)) out.push(PLAN_QUESTIONS.equipment);
  return out.slice(0, 3);
}

// A reply typed while a plan is still open goes with it, so what the request already said is never asked again (Ron, Dec 6: a reply that gave the days, "4 days a week, 60 minutes",
// was taken as a new request, which dropped the request's "4-week cycle" and its method and asked "How many weeks?" again). It replaces the plan only when it asks to build
// something ("build me ...") or says again what the plan's request already says (other days or another length: "make it a 3 day full body" after "4 days a week").
export function isReplyToPlan(planRequest: string, said: string): boolean {
  if (!isNewRequest(said)) return true;
  if (/\b(?:build|create|write|make me)\b/i.test(said)) return false;
  const was = parseBuildRequest(planRequest);
  const now = parseBuildRequest(said);
  return !((now.daysPerWeek != null && was.daysPerWeek != null) || (now.weeks != null && was.weeks != null));
}

// The request with the tapped answers added, so the parsers and the builder read them like typed words.
export function withAnswers(request: string, answers: string[]): string {
  const extra = answers.map((a) => a.trim()).filter(Boolean);
  if (extra.length === 0) return request;
  return `${request.trim().replace(/[.\s]+$/, "")}. ${extra.join(". ")}.`;
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function listWords(items: string[]): string {
  return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export interface PlanSummary {
  daysInWeek: number;
  weeks: number | null;
  mobilityDays: number[] | null;
  line: string;
}

// The plan in one line, from the SAME parsers the builder uses (lib/ai-day-request.ts, lib/ai-day-rules.ts), so what it says and what gets built never disagree:
// "5 days a week: full body Mon, Wed and Fri, mobility Tue and Thu. 4 weeks." A weekday name is used when the program has exactly that many training days on its schedule,
// else day numbers. This is what catches a misheard number ("to mobility days") before anything is built.
export function planSummary(text: string, opts: { existing: ExistingDay[]; trainingDaysCount: number | null; trainingDays: number[] | null }): PlanSummary {
  const parsed = parseBuildRequest(text);
  const d = weekDaysFor(opts.existing, parsed, opts.trainingDaysCount);
  const named = namedMobilityDays(text, d, opts.trainingDays);
  const m = mobilityDaysWanted(text, d) ?? (named ? named.length : null);
  const mobility = m != null ? mobilityDayPlan(d, m, named) : null;
  const schedule = opts.trainingDays && opts.trainingDays.length === d ? [...new Set(opts.trainingDays)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)) : null;
  const dayNames = (days: number[]) => (schedule ? listWords(days.map((n) => WEEKDAY_SHORT[schedule[n - 1]])) : `day${days.length === 1 ? "" : "s"} ${listWords(days.map(String))}`);
  const mainWord = /\bfull[\s-]*body\b/i.test(text) ? "full body" : "training";
  let line = `${d} day${d === 1 ? "" : "s"} a week`;
  if (mobility && mobility.length > 0 && mobility.length < d) {
    const mains = Array.from({ length: d }, (_, i) => i + 1).filter((n) => !mobility.includes(n));
    line += `: ${mainWord} ${dayNames(mains)}, mobility ${dayNames(mobility)}`;
  } else if (mobility && mobility.length === d) {
    line += ": all mobility";
  }
  line += ".";
  if (parsed.weeks != null) line += ` ${parsed.weeks} week${parsed.weeks === 1 ? "" : "s"}.`;
  return { daysInWeek: d, weeks: parsed.weeks, mobilityDays: mobility, line };
}

// ---- what a message from the coach is asking for ----

export type Intent = "why" | "rebuild" | "edit" | "correction" | "request" | "pasted";

export function isWhyQuestion(text: string): boolean {
  const t = text.trim();
  return /^(why|how come|what'?s the (reason|point|idea)|what is the (reason|point)|explain)\b/i.test(t) || (/\bwhy\b/i.test(t) && /\?\s*$/.test(t));
}

// "rebuild week 1 ...", "redo week 2", "start over", "redo day 2": what to replace (the whole week, or one day). Null when the words do not ask for it.
export function rebuildTargetFrom(text: string): RebuildTarget | null {
  const t = text.toLowerCase();
  const oneDay = /\b(?:re-?do|re-?build|replace)\s+day\s*(\d)\b/.exec(t);
  if (oneDay) {
    const w = /\bweek\s*(\d{1,2})\b/.exec(t);
    return { week: w ? Number(w[1]) : 1, day: Number(oneDay[1]) };
  }
  // the whole week or program, never one exercise ("redo the squats lighter" is a change, not a rebuild)
  const whole =
    /\bstart(?:ing)? (?:it |this |that )?over\b|\bfrom scratch\b/.test(t) ||
    /\b(?:re-?build|re-?do|scrap)\s+(?:(?:the\s+)?week\s*\d{1,2}|the (?:whole )?(?:week|program|thing|plan)|(?:it|this|that)(?: all)?(?=\s*(?:$|[,.!?;:]))|everything)/.test(t);
  if (!whole) return null;
  const w = /\bweek\s*(\d{1,2})\b/.exec(t);
  return { week: w ? Number(w[1]) : 1, day: null };
}

export function messageIntent(text: string, ctx: { phase: "idle" | "building" | "paused" | "done"; hasBuilt: boolean; editOpen: boolean }): Intent {
  const busy = ctx.phase === "building" || ctx.phase === "paused";
  if (!busy && detectImportKind({ text }).kind === "pasted_program") return "pasted";
  if (isWhyQuestion(text)) return "why";
  if (ctx.hasBuilt && rebuildTargetFrom(text)) return "rebuild";
  if (busy) return "correction";
  if (ctx.editOpen) return "edit";
  if (isEditRequest(text, ctx.hasBuilt)) return "edit";
  return "request";
}

// The slots a rebuild replaces and builds again: the whole week (its planned days), or one day.
export function rebuildSlots(target: RebuildTarget, daysInWeek: number): { week: number; day: number }[] {
  if (target.day != null) return [{ week: target.week, day: target.day }];
  return Array.from({ length: Math.max(1, daysInWeek) }, (_, i) => ({ week: target.week, day: i + 1 }));
}

// "This replaces Week 1's 5 days." / "This replaces Week 1, Day 2."
export function replacesLine(target: RebuildTarget, builtDaysInWeek: number): string {
  if (target.day != null) return `This replaces Week ${target.week}, Day ${target.day}.`;
  return `This replaces Week ${target.week}'s ${builtDaysInWeek} ${builtDaysInWeek === 1 ? "day" : "days"}.`;
}

// A rebuild keeps what the program was built from (review of b60a390f: "rebuild week 1" alone planned 5 plain days, losing the 3 + 2 split and the focus words; "redo day 2"
// could turn a mobility day into full body). The run's request stays the request and the rebuild words go along as a change, unless, without the rebuild words, they are a request in
// their own right ("rebuild week 1 as a 4 day upper lower"), or there is nothing to keep.
const REBUILD_WORDS = /\b(?:re-?build|re-?do|scrap|replace|start(?:ing)? (?:it |this |that )?over|from scratch)\b|\b(?:week|day)\s*\d{1,2}\b/gi;
export function rebuildRequest(base: string | null | undefined, said: string): { request: string; keep: string | null } {
  const own = said.replace(REBUILD_WORDS, " ").replace(/\s+/g, " ").trim();
  if (!base?.trim() || isNewRequest(own)) return { request: said, keep: null };
  return { request: base, keep: said };
}

// The words the plan line and the build read: the request with a rebuild's words added.
export function withKeep(request: string, keep: string | null | undefined): string {
  return keep ? withAnswers(request, [keep]) : request;
}

// ---- a paused build comes back after a reload (Ron, Dec 6) ----
// Before, a reload lost the run: the builder came back idle, so the next words were a new request and it asked again what had been answered ("3 days a week"). Now the run's
// state is kept in this browser (localStorage, per coach and program) every time the run moves, and read back when the builder opens: the run comes back PAUSED (a run cut off by
// the reload too), with its request, corrections, planned weeks, the days it built and its run token, so Resume or a change carries on with the days still to build and is not
// charged again while the token is good. Cleared when the run finishes. A plan still waiting on its questions (the newest message in the thread) comes back open, with its buttons.
export const RUN_MEMORY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export interface RunMemory {
  at: number;
  request: string;
  corrections: string[];
  plan: { weeks: number[]; daysPerWeek: number } | null;
  built: { week: number; day: number }[];
  lastBuilt: { week: number; day: number } | null;
  daysPerWeek: number | null;
  keptKeys: string[];
  saidKeys: string[];
  referenceId: string | null;
  token: string | null;
  // The run's own id, given before its first day: with no token yet (a reload during the first day) it is how the server knows the run was already counted (lib/ai-program-run-server.ts).
  runId: string | null;
  items: ProgressItem[];
  // The day being built when the page went (the server may have finished it anyway): when Resume reaches it, it is this run's own day, not the coach's (builtDayAction).
  building: { week: number; day: number } | null;
}

// A day the run reaches that already has exercises (Commander, Dec 6: after a reload during "Week 1, Day 2 · building" the server finished Day 2 anyway, and Resume said "already has
// exercises" and stopped there, every time). Which of three:
//  * "take": the run's own day the reload cut off, and the server finished it (every exercise has its sets, and as many exercises as the fewest in a day this run finished, or 4
//    when it finished none): it counts as built, ticked with its title, and the run goes on;
//  * "rebuild": the run's own day, only partly saved (an exercise with no sets, or fewer exercises than that): it is cleared and built again, then the run goes on;
//  * "skip": a day the run did not build (the coach's own work): it is left as it is with the usual line ("say redo day 2"), and the run goes on to the next day.
export const FINISHED_DAY_MIN_EXERCISES = 4;
export function builtDayAction(input: { slot: { week: number; day: number }; interrupted: { week: number; day: number } | null; setsPerExercise: number[]; finishedCounts: number[] }): "take" | "rebuild" | "skip" {
  const own = input.interrupted != null && input.interrupted.week === input.slot.week && input.interrupted.day === input.slot.day;
  if (!own) return "skip";
  const fewest = input.finishedCounts.length > 0 ? Math.min(...input.finishedCounts) : FINISHED_DAY_MIN_EXERCISES;
  const finished = input.setsPerExercise.length > 0 && input.setsPerExercise.every((n) => n > 0) && input.setsPerExercise.length >= fewest;
  return finished ? "take" : "rebuild";
}

// The run's own day that reads as only partly saved may still be being written: the request the reload cut off is saving its rows while the "already has exercises" answer arrives, and
// clearing the day then would leave half of it (Dec 6). So a partly saved day is not cleared straight away: it is read again after DAY_SETTLE_WAIT_MS, and again while its saved rows
// (exercises and sets) are still changing, for DAY_SETTLE_LIMIT_MS at most, and only then decided as above. A day that reads whole is taken at once, with no wait; a day the run did
// not build is left without a read. A read that fails decides nothing ("stop": the run pauses and nothing is cleared). `read` and `sleep` are handed in, so this can be tested.
export const DAY_SETTLE_WAIT_MS = 2000;
export const DAY_SETTLE_LIMIT_MS = 10_000;
export interface DayLook {
  dayId: string;
  setsPerExercise: number[];
  finishedCounts: number[];
}
export async function settledDayAction(input: {
  slot: { week: number; day: number };
  interrupted: { week: number; day: number } | null;
  read: () => Promise<DayLook | null>;
  sleep: (ms: number) => Promise<void>;
}): Promise<{ action: "take" | "rebuild" | "skip" | "stop"; look: DayLook | null }> {
  const decide = (look: DayLook) => builtDayAction({ slot: input.slot, interrupted: input.interrupted, setsPerExercise: look.setsPerExercise, finishedCounts: look.finishedCounts });
  if (decide({ dayId: "", setsPerExercise: [], finishedCounts: [] }) === "skip") return { action: "skip", look: null };
  const saved = (look: DayLook) => look.setsPerExercise.length + look.setsPerExercise.reduce((sum, n) => sum + n, 0);
  let look = await input.read();
  if (!look) return { action: "stop", look: null };
  let action = decide(look);
  for (let waited = 0; action === "rebuild" && waited < DAY_SETTLE_LIMIT_MS; waited += DAY_SETTLE_WAIT_MS) {
    await input.sleep(DAY_SETTLE_WAIT_MS);
    const next = await input.read();
    if (!next) return { action: "stop", look: null };
    const still = saved(next) === saved(look);
    look = next;
    action = decide(look);
    if (still) break;
  }
  return { action, look };
}

export const RUN_MEMORY_PREFIX = "builder-run:";
export function runMemoryKey(coachId: string, programId: string): string {
  return `${RUN_MEMORY_PREFIX}${coachId}:${programId}`;
}

// Signing out clears every kept run on this device (review, Dec 6: they hold the coach's request, which can name a client's injury, and a run token).
export function clearAllRunMemory(storage: { length: number; key(i: number): string | null; removeItem(k: string): void } | null): void {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(RUN_MEMORY_PREFIX)) keys.push(k);
    }
    for (const k of keys) storage.removeItem(k);
  } catch {
    // Storage blocked: nothing to clear.
  }
}

export function encodeRunMemory(m: RunMemory): string {
  return JSON.stringify({ v: 1, ...m });
}

const isSlot = (s: unknown): s is { week: number; day: number } => !!s && typeof s === "object" && Number.isInteger((s as { week?: unknown }).week) && Number.isInteger((s as { day?: unknown }).day);
const strings = (a: unknown, max: number): string[] => (Array.isArray(a) ? a.filter((x): x is string => typeof x === "string").slice(0, max) : []);

// What was kept, checked piece by piece; null when there is nothing usable (none kept, another version, older than a week, or no request).
export function readRunMemory(raw: string | null | undefined, now: number): RunMemory | null {
  if (!raw) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!o || o.v !== 1 || typeof o.at !== "number" || now - o.at > RUN_MEMORY_MAX_AGE_MS || typeof o.request !== "string" || !o.request.trim()) return null;
  const p = o.plan as { weeks?: unknown; daysPerWeek?: unknown } | null;
  const plan = p && Array.isArray(p.weeks) && p.weeks.every((w) => Number.isInteger(w)) && Number.isInteger(p.daysPerWeek) ? { weeks: p.weeks as number[], daysPerWeek: p.daysPerWeek as number } : null;
  const items = (Array.isArray(o.items) ? o.items : []).filter((i): i is ProgressItem => isSlot(i) && (typeof (i as ProgressItem).title === "string" || (i as ProgressItem).title === null) && (i as ProgressItem).state === "done");
  return {
    at: o.at,
    request: o.request,
    corrections: strings(o.corrections, 20),
    plan,
    built: (Array.isArray(o.built) ? o.built : []).filter(isSlot).map((s) => ({ week: s.week, day: s.day })),
    lastBuilt: isSlot(o.lastBuilt) ? { week: o.lastBuilt.week, day: o.lastBuilt.day } : null,
    building: isSlot(o.building) ? { week: o.building.week, day: o.building.day } : null,
    daysPerWeek: Number.isInteger(o.daysPerWeek) ? (o.daysPerWeek as number) : null,
    keptKeys: strings(o.keptKeys, 20),
    saidKeys: strings(o.saidKeys, 50),
    referenceId: typeof o.referenceId === "string" ? o.referenceId : null,
    token: typeof o.token === "string" ? o.token : null,
    runId: typeof o.runId === "string" ? o.runId : null,
    items,
  };
}

// The thread as it opens, with what comes back live: a plan that is the newest message (its questions not answered yet) is open again; otherwise a kept run comes back paused,
// in its own progress message (the paused one already in the thread for that run when there is one, else a new one at the end). Pure; the chat does the rest.
export function reopenOnLoad(back: ChatMsg[], memory: RunMemory | null, newId: () => string): { msgs: ChatMsg[]; planId: string | null; planRequest: string | null; progressId: string | null; run: RunMemory | null } {
  const last = back[back.length - 1];
  if (last && last.kind === "plan") {
    const msgs = back.map((m) => (m === last ? ({ ...m, historic: false, done: false } as ChatMsg) : m));
    return { msgs, planId: last.id, planRequest: last.request, progressId: null, run: null };
  }
  if (!memory) return { msgs: back, planId: null, planRequest: null, progressId: null, run: null };
  let at = -1;
  for (let i = back.length - 1; i >= 0; i--) {
    if (back[i].kind === "progress") {
      at = i;
      break;
    }
  }
  const lastProgress = at >= 0 ? (back[at] as Extract<ChatMsg, { kind: "progress" }>) : null;
  const live = { kind: "progress", items: memory.items, ended: "paused", request: memory.request } as const;
  if (lastProgress && lastProgress.ended === "paused" && lastProgress.request === memory.request) {
    const msgs = back.map((m, i) => (i === at ? ({ ...lastProgress, ...live, historic: false, done: false } as ChatMsg) : m));
    return { msgs, planId: null, planRequest: null, progressId: lastProgress.id, run: memory };
  }
  const id = newId();
  return { msgs: [...back, { ...live, id } as ChatMsg], planId: null, planRequest: null, progressId: id, run: memory };
}

// The request a rebuild keeps when nothing is running in this sitting (after a reload): the newest run's request, else the newest plan's.
export function lastRequestIn(msgs: ChatMsg[]): string | null {
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.kind === "progress" && m.request) return m.request;
    if (m.kind === "plan" && m.request) return m.request;
  }
  return null;
}
