import { readHealthAnswers, HEALTH_READ_FAILED_MESSAGE } from "@/lib/health-answers";
import { loadClientPlanBlock } from "@/lib/client-plan-context";
import { giveBackFreeTierUse, takeFreeTierUse } from "@/lib/free-tier-server";
import { NextResponse } from "next/server";
import { isBadExerciseName, cleanExerciseName, exerciseNameProblem } from "@/lib/exercise-name-guard";
import { existingLibraryName } from "@/lib/exercise-search";
import { createServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { callClaude, extractJson, isAiConfigured, AiNotConfiguredError, AiTruncatedError, AiTimeoutError } from "@/lib/anthropic-client";
import { AiRateLimitedError } from "@/lib/ai-usage";
import { checkAndSpendCoachCredits, canRunAiAction } from "@/lib/coach-credits";
import { hasFlaggedMusculoskeletalConcern } from "@/lib/athlete-injury-flag";
import { athleteAgeStatus, clampYouthRows, effectiveAgeStatus, requestNamesMinors, UNKNOWN_AGE_BANNER_TEXT, YOUTH_PROMPT_BLOCK } from "@/lib/youth-block";
import { libraryContext, rankLibrary, type LibraryItem } from "@/lib/builder-context";
import { scanConstraints } from "@/lib/constraint-scan";
import { exerciseRangeForMinutes, parseBuildRequest, sessionMinutesFrom } from "@/lib/ai-day-request";
import { parseRestSpan } from "@/lib/rest-time";
import { defaultTrackedFieldsFor } from "@/lib/exercise-fields";
import type { TrackedField } from "@/lib/exercise-fields";
import { learnedBlock, linesFor, loadApplicableRules, toApplied } from "@/lib/learned-for-prompt";
import { loadNotesBlock } from "@/lib/client-notes-server";
import { loadReferenceBlock } from "@/lib/reference-context";
import { resolveAiExerciseName, exercisesWanted, allowsRepeats, applyTimedConsistency, dedupeDay, isMobilityTitle, longDayFlag, mobilityDayPlan, mobilityDaysWanted, mobilityInstruction, mobilityRole, namedMobilityDays, planRole, plainLibraryName, ruleKey } from "@/lib/ai-day-rules";
import { clientProfileLine, DAY_MAX_TOKENS, TOO_LONG_MESSAGE, TRUNCATED_RETRY_NOTE, UNUSABLE_RETRY_NOTE, buildDaySystemPrompt, fillCarryTimes, buildDayUserText, checkRunToken, issueRunToken, parseDayAnswer, runFromLog, truncatedRetryTimeoutMs, type BuiltDay } from "@/lib/ai-day-run";
import { claimRun, findCountedRun, readRunKey, releaseRun, restartRun } from "@/lib/ai-program-run-server";
import { FOLLOWED_PROGRAM_MESSAGE, readProgramIsFollowed } from "@/lib/ai-live-program";
import { dayNotes, keptLine, repairNote, takeRetry, type DayLookups } from "@/lib/builder-spotter";
import type { SpotterCategory, SpotterTier } from "@/lib/programming-spotter";
import { describeSets, methodGuidance, methodKeys, usesTrainingMax } from "@/lib/program-methods";
import { loadProgramMethodRequest, methodWordsFor } from "@/lib/program-method-memory";
import { setTypeForTargetReps } from "@/lib/set-types";
import { CLIENT_READ_FAILED_MESSAGE, resolveProgramClient } from "@/lib/program-client";
import { fillSameMovementTags, tagLookupNames } from "@/lib/exercise-demo";

// ONE workout per call (about 10 to 20 seconds), so a long program is many short calls and none of them can hit a time limit.
export const maxDuration = 60;

const MAX_TEXT_CHARS = 2000;
// The answer (a 409) for a day that has exercises: before the AI work, and again right before the day is written. The builder chat reads these words and goes on to the next day.
const DAY_ALREADY_BUILT = "That day already has exercises, so it was left as it is.";

// The AI Program Builder, one day at a time. Writes the day straight into the program (the builder saves as it goes, nothing reaches the client until the program is assigned) and returns
// where it went. In "build" mode it only fills a day that has no exercises (it never wipes a day); in "fix" mode it replaces the one day the coach pointed at.
export async function POST(request: Request) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!isAiConfigured()) return NextResponse.json({ error: "The AI program builder isn't available yet." }, { status: 503 });

  const body = await request.json().catch(() => ({}));
  const programId = typeof body.programId === "string" ? body.programId : "";
  const week = Number(body.week);
  const day = Number(body.day);
  const mode = body.mode === "fix" ? "fix" : "build";
  const instruction = typeof body.instruction === "string" ? body.instruction.slice(0, MAX_TEXT_CHARS) : "";
  // Spotter notes this run already kept on purpose (said once in the chat): not tried again on later days.
  const keptKeys: string[] = Array.isArray(body.keptKeys) ? body.keptKeys.filter((k: unknown) => typeof k === "string").map((k: string) => k.slice(0, 120)).slice(0, 20) : [];
  const corrections: string[] = Array.isArray(body.corrections) ? body.corrections.filter((c: unknown) => typeof c === "string").map((c: string) => c.slice(0, 500)).slice(0, 20) : [];
  if (!programId || !Number.isInteger(week) || !Number.isInteger(day) || week < 1 || week > 52 || day < 1 || day > 14) {
    return NextResponse.json({ error: "Missing or invalid program, week or day." }, { status: 400 });
  }

  const { data: program } = await supabase.from("programs").select("id, group_id, athlete_id, for_client_id, name, training_days").eq("id", programId).maybeSingle();
  if (!program) return NextResponse.json({ error: "Program not found." }, { status: 404 });
  const groupId = program.group_id as string;
  const { data: membership } = await supabase.from("group_memberships").select("role").eq("group_id", groupId).eq("profile_id", user.id).maybeSingle();
  if (membership?.role !== "coach") return NextResponse.json({ error: "Only coaches can build programs." }, { status: 403 });

  // A program clients are already training on is not changed by the AI (it would reach them with no sign-off): the coach makes a copy and uses the AI on the copy. Checked before anything is charged.
  if (await readProgramIsFollowed(supabase, programId)) {
    return NextResponse.json({ error: FOLLOWED_PROGRAM_MESSAGE, code: "program_followed" }, { status: 409 });
  }

  // A run is charged once, on its first day. Later days carry the signed token instead. A token is also checked against the log: calls logged since the run began that the token does not count (a
  // day whose answer never reached the browser after a reload, or the token used again after a newer one was issued) are taken off the run's days, one day each, and the run goes on without a
  // second charge; once that reaches the day cap the token is refused and the run is charged as a new one (lib/ai-day-run.ts runFromLog).
  // No token (a reload while the FIRST day was being built): the run is known by the id the browser gave it, once it was charged (lib/ai-program-run-server.ts; Ron, Dec 7).
  const startedAt = Date.now();
  let run = checkRunToken(typeof body.runToken === "string" ? body.runToken : null, user.id, programId);
  const runKey = readRunKey(user.id, programId, body.runId);
  if (!run.ok) run = await findCountedRun(createServiceRoleClient(), runKey, startedAt);
  const callsLoggedSince = async (since: number): Promise<number> => {
    const { count } = await createServiceRoleClient()
      .from("ai_usage_log")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("feature", "program_day")
      .neq("status", "error")
      // A day that came back cut off was never built, so it is not a day under this token.
      .neq("status", "truncated")
      .gte("created_at", new Date(since).toISOString());
    return count ?? 0;
  };
  // a run already counted when this request began (it may be used up, and then a new one is counted)
  const knownRun = run.ok;
  if (run.ok) run = runFromLog(run, await callsLoggedSince(run.issuedAt));
  if (!run.ok) {
    const canRun = await canRunAiAction(supabase, user.id, "program_generation");
    if (!canRun.ok) return NextResponse.json({ error: canRun.error }, { status: 402 });
  }

  // The days already in the program (so a new day knows them and does not repeat them).
  const { data: workoutRows } = await supabase
    .from("workouts")
    .select("id, title, week_number, day_index, group_workout_exercises ( id, exercise_name, exercise_order, group_workout_exercise_sets ( set_order, target_reps, target_time_seconds, target_rpe, target_rest_seconds, target_weight, target_pct_max ), notes )")
    .eq("program_id", programId)
    .order("week_number", { ascending: true })
    .order("day_index", { ascending: true });
  const built: BuiltDay[] = [];
  const knownTimes = new Map<string, number>();
  let target: { id: string; title: string; hasExercises: boolean } | null = null;
  let targetBuilt: BuiltDay | null = null;
  for (const w of (workoutRows ?? []) as any[]) {
    const exs = ((w.group_workout_exercises ?? []) as any[]).slice().sort((a, b) => a.exercise_order - b.exercise_order);
    const entry: BuiltDay = {
      workoutId: w.id,
      week: w.week_number,
      day: w.day_index,
      title: w.title,
      // each set's reps and percent when they differ (a wave: "5 @58.5%, 5 @67.5%, 5+ @76.5%"), never "sets x the first set's reps" (workflow audit, Dec 6)
      exercises: exs.map((e) => {
        const sets = ((e.group_workout_exercise_sets ?? []) as any[]).slice().sort((a, b) => (a.set_order ?? 0) - (b.set_order ?? 0));
        const differ = sets.some((s) => s.target_reps !== sets[0].target_reps || s.target_pct_max !== sets[0].target_pct_max);
        if (differ) return `${e.exercise_name} ${describeSets(sets.map((s) => ({ reps: (s.target_reps as string | null) ?? null, pctMax: s.target_pct_max == null ? null : Number(s.target_pct_max) })))}`;
        return `${e.exercise_name} ${sets.length || ""}${sets[0]?.target_reps ? "x" + sets[0].target_reps : ""}`.trim();
      }),
    };
    if (!(w.week_number === week && w.day_index === day)) {
      for (const e of exs) {
        const t = ((e.group_workout_exercise_sets ?? [])[0]?.target_time_seconds as number | null | undefined) ?? null;
        if (t && t > 0 && !knownTimes.has(ruleKey(e.exercise_name))) knownTimes.set(ruleKey(e.exercise_name), t);
      }
    }
    if (w.week_number === week && w.day_index === day) {
      target = { id: w.id, title: w.title, hasExercises: exs.length > 0 };
      targetBuilt = entry;
    }
    if (exs.length > 0 && !(w.week_number === week && w.day_index === day)) built.push(entry);
  }
  // Week 2 on: the same day of the week before (its role and the week's size are checked below, once they are known).
  const dayBefore = week > 1 ? ((workoutRows ?? []) as any[]).find((w) => w.week_number === week - 1 && w.day_index === day && (w.group_workout_exercises ?? []).length > 0) : null;
  const dayBeforeLine: string | null = dayBefore
    ? `Week ${week - 1}, Day ${day} (${dayBefore.title}): ${((dayBefore.group_workout_exercises ?? []) as any[])
        .slice()
        .sort((a, b) => a.exercise_order - b.exercise_order)
        .map((e) => {
          const sets = ((e.group_workout_exercise_sets ?? []) as any[]).slice().sort((a, b) => (a.set_order ?? 0) - (b.set_order ?? 0));
          const s0 = sets[0] ?? {};
          const dose = s0.target_time_seconds ? `${s0.target_time_seconds}s` : s0.target_reps ?? "";
          // each set's reps and percent when they differ (a wave: "5 @58.5%, 5 @67.5%, 5+ @76.5%"), so next week's day sees the method's structure, not just the first set (AI audit, Dec 5)
          const perSet = s0.target_time_seconds ? null : describeSets(sets.map((st) => ({ reps: (st.target_reps as string | null) ?? null, pctMax: st.target_pct_max == null ? null : Number(st.target_pct_max) })));
          return [perSet ? `${e.exercise_name} ${perSet}` : `${e.exercise_name} ${sets.length || 1}x${dose}`, e.notes ? `note: ${String(e.notes).slice(0, 120)}` : null, s0.target_rpe != null ? `RPE ${s0.target_rpe}` : null, s0.target_rest_seconds != null ? `rest ${s0.target_rest_seconds}s` : null, s0.target_weight != null ? `${s0.target_weight} lb` : null].filter(Boolean).join(", ");
        })
        .join("; ")}`
    : null;
  if (mode === "build" && target?.hasExercises) {
    return NextResponse.json({ error: DAY_ALREADY_BUILT }, { status: 409 });
  }
  if (mode === "fix" && !targetBuilt?.exercises.length) {
    return NextResponse.json({ error: "There is nothing in that day to change yet." }, { status: 409 });
  }

  // How many of this week's days the coach wants as mobility days, and WHICH ones (Ron, Nov 24: Full Body, Mobility, Full Body, Mobility, Full Body, never the model's choice).
  const sayings = `${instruction}. ${corrections.join(". ")}`;
  const weekRowsAll = ((workoutRows ?? []) as any[]).filter((w) => w.week_number === week);
  // The week's days: what the coach said, else the week the builder planned (sent with each day), else the program's training days, else the days this week has.
  const sentDays = Number(body.daysInWeek);
  const trainingDays = Array.isArray(program.training_days) ? (program.training_days as number[]) : null;
  const daysInWeek: number | null =
    parseBuildRequest(sayings).daysPerWeek ??
    (Number.isInteger(sentDays) && sentDays >= 1 && sentDays <= 7 ? sentDays : null) ??
    (trainingDays && trainingDays.length > 0 ? trainingDays.length : null) ??
    (weekRowsAll.length || null);
  // a count not less than the week's days is a misheard number, not believed; days the coach named ("mobility Tuesday and Thursday") win, and count when no number was said
  const namedMobility = daysInWeek ? namedMobilityDays(sayings, daysInWeek, trainingDays) : null;
  const wantedMobility = mobilityDaysWanted(sayings, daysInWeek) ?? (namedMobility ? namedMobility.length : null);
  // With the count and the week's size known, the mobility days are planned up front (the main days first and last, mobility between) and every day knows its role; the same
  // every week and after Pause / Resume. Without them, the old rule (only the days still needed are forced).
  const mobilityPlan = daysInWeek && wantedMobility != null ? mobilityDayPlan(daysInWeek, wantedMobility, namedMobility) : null;
  const builtMobility = weekRowsAll.filter((w) => !(w.day_index === day) && (w.group_workout_exercises ?? []).length > 0 && isMobilityTitle(w.title ?? "")).length;
  const daysLeft = weekRowsAll.filter((w) => w.day_index !== day && (w.group_workout_exercises ?? []).length === 0).length + 1;
  const role = mobilityPlan ? planRole(day, mobilityPlan) : mobilityRole({ wanted: wantedMobility, builtMobility, daysLeft });
  const mobilityNote = mobilityInstruction(role, mobilityPlan ? mobilityPlan.length : wantedMobility, mobilityPlan);
  // The session length the coach gave, and how many exercises fit it (a mobility day is not held to it).
  const sessionMinutes = sessionMinutesFrom(sayings);
  const fits = exerciseRangeForMinutes(sessionMinutes);
  const sessionNote = fits && role !== "must" ? `Session length: ${sessionMinutes} minutes, so about ${fits.min} to ${fits.max} exercises in this day.` : null;
  // Week 2 on: the same day of the week before, in full, to progress rather than replace (AI audit, Nov 30: week 2 swapped every lift instead of progressing them). Only when it is the same
  // kind of day (a mobility day for a mobility day, a lifting day for a lifting day) in a week of the same size: a different shape is a different plan (review of ee32d2c1).
  const daysWeekBefore = ((workoutRows ?? []) as any[]).filter((w) => w.week_number === week - 1 && (w.group_workout_exercises ?? []).length > 0).length;
  const sameRole = dayBefore ? (role === "must") === isMobilityTitle(dayBefore.title ?? "") : false;
  const sameWeekSize = daysInWeek == null || daysWeekBefore === daysInWeek;
  const progressFrom: string | null = dayBeforeLine && sameRole && sameWeekSize ? dayBeforeLine : null;

  // The client's injury and age context, the same rules the whole-program builder follows.
  let injuryContext: string | null = null;
  let youthBlock: string | null = null;
  let youthUnknownAge = false;
  let clientLine: string | null = null;
  // The client: the program's own (athlete_id), or the client it was started for from their page (for_client_id) while this coach coaches them, read in the group where they are coached (workflow audit, Dec 6).
  const client = await resolveProgramClient(supabase, program as { group_id: string; athlete_id: string | null; for_client_id: string | null }, user.id);
  if (client === "error") return NextResponse.json({ error: CLIENT_READ_FAILED_MESSAGE }, { status: 503 });
  const athleteId = client?.clientId ?? null;
  const clientGroupId = client?.groupId ?? groupId;
  if (athleteId) {
    const [parQ, { data: noteRow }] = await Promise.all([
      readHealthAnswers(supabase, athleteId),
      supabase.from("athlete_notes").select("body").eq("athlete_id", athleteId).eq("group_id", clientGroupId).maybeSingle(),
    ]);
    // A screening that could not be read is not "no concern": nothing is generated.
    if (parQ.kind === "error") return NextResponse.json({ error: HEALTH_READ_FAILED_MESSAGE }, { status: 503 });
    const flagged = hasFlaggedMusculoskeletalConcern(parQ.kind === "ok" ? parQ.answers : []);
    const noteText = noteRow?.body?.trim() || null;
    if (flagged || noteText) {
      injuryContext = `This client has flagged a musculoskeletal or health concern${flagged ? " on their intake screening" : ""}.${noteText ? ` The coach's own note: "${noteText}"` : ""}`;
    }
    // Under 18, or no birthdate on file: the youth protections apply (an unknown age is never treated as an adult).
    const ageStatus = effectiveAgeStatus(await athleteAgeStatus(supabase, athleteId), athleteId === user.id);
    if (ageStatus !== "adult") youthBlock = YOUTH_PROMPT_BLOCK;
    if (ageStatus === "unknown") youthUnknownAge = true;
    // The client's training level for the day (a beginner gets stable, low-skill lifts). Never their age or date of birth (the privacy notice). A failed read just leaves the line out.
    const { data: seatRow } = await supabase.from("group_memberships").select("training_level").eq("profile_id", athleteId).eq("group_id", clientGroupId).maybeSingle();
    clientLine = clientProfileLine((seatRow as { training_level?: string | null } | null)?.training_level);
  }

  // A request that says the program is for under-18s gets the youth protections too, with or without a client attached (AI audit, Dec 5).
  if (!youthBlock && requestNamesMinors(sayings)) youthBlock = YOUTH_PROMPT_BLOCK;

  // What the coach has taught the AI that fits THIS client (the client's notes, level and age band decide which rules reach it).
  const taughtRules = await loadApplicableRules(supabase, user.id, athleteId);
  const taught = learnedBlock(linesFor(taughtRules));
  // The client's own notes for the AI, then what they said about the plan on their goal sheet (lib/client-plan-context.ts).
  const notes = [await loadNotesBlock(supabase, user.id, athleteId), await loadClientPlanBlock(supabase, athleteId, clientGroupId)].filter(Boolean).join("\n\n") || null;
  const referenceId = typeof body.referenceClientId === "string" && /^[0-9a-f-]{36}$/i.test(body.referenceClientId) ? body.referenceClientId : null;
  const reference = await loadReferenceBlock(supabase, user.id, referenceId, groupId);
  const [{ data: libraryRows }, { data: aliasRows }, { data: dismissalRows }] = await Promise.all([
    supabase.from("exercise_library").select("name, category").eq("created_by", user.id).order("name").limit(3000),
    supabase.from("exercise_aliases").select("raw_name, exercise_name").eq("coach_id", user.id),
    // what the coach already said no to in the Spotter on this program is never raised or "fixed" by the builder
    supabase.from("programming_spotter_dismissals").select("check_kind, pattern_key").eq("program_id", programId),
  ]);
  const skipNotes = new Set([...((dismissalRows ?? []) as { check_kind: string; pattern_key: string }[]).map((d) => `${d.check_kind}::${d.pattern_key}`), ...keptKeys]);
  const categoryByName = new Map<string, SpotterCategory | null>(((libraryRows ?? []) as { name: string; category: string | null }[]).map((r) => [r.name, (r.category as SpotterCategory | null) ?? null]));
  // The Spotter's facts for the day's exercises: the coach's movement pattern and tier, and the prime-mover tags. A failed read just means no notes (the day is still built).
  async function lookups(names: string[]): Promise<DayLookups> {
    const info: DayLookups = { patternByName: new Map(), tagsByName: new Map(), categoryByName };
    if (names.length === 0) return info;
    const [{ data: patternRows }, { data: tagRows }] = await Promise.all([
      supabase.from("movement_pattern_exercises").select("exercise_name, movement_pattern_id, tier, movement_patterns!inner ( created_by )").eq("movement_patterns.created_by", user!.id).in("exercise_name", names),
      supabase.from("exercise_biomech_tags").select("exercise_name, biomech_tags!inner ( key, joint )").eq("role", "prime_mover").in("exercise_name", tagLookupNames(names)),
    ]);
    for (const r of (patternRows ?? []) as any[]) if (!info.patternByName.has(r.exercise_name)) info.patternByName.set(r.exercise_name, { id: r.movement_pattern_id as string, tier: (r.tier ?? null) as SpotterTier | null });
    for (const r of (tagRows ?? []) as any[]) {
      if (!r.biomech_tags?.key) continue;
      const t = info.tagsByName.get(r.exercise_name) ?? { keys: [], joints: [] };
      t.keys.push(r.biomech_tags.key as string);
      t.joints.push((r.biomech_tags.joint as string | null) ?? null);
      info.tagsByName.set(r.exercise_name, t);
    }
    fillSameMovementTags(names, info.tagsByName); // an older spelling reads the tags of the final name (lib/exercise-demo.ts)
    return info;
  }
  const libraryItems: LibraryItem[] = (libraryRows ?? []).filter((r: any) => !isBadExerciseName(r.name as string)).map((r: any) => ({ name: r.name as string, category: (r.category as string | null) ?? null, pattern: null, tier: null }));
  const shown = rankLibrary(libraryItems, `${instruction} ${corrections.join(" ")}`);
  const libraryText = libraryContext(shown, libraryItems.length);

  // Names are snapped to the coach's library when they match (to its plainest name for the movement); a name the coach typed that is not in the library stays as written.
  const libraryList = libraryItems.map((i) => ({ name: i.name }));
  const libraryNames = libraryItems.map((i) => i.name);
  const aliases = (aliasRows ?? []).map((a: any) => ({ rawName: a.raw_name as string, exerciseName: a.exercise_name as string }));
  const allowRepeat = allowsRepeats(sayings);
  // The real structure of a training method the coach named (lib/program-methods.ts), so each week is that week of the method (AI audit, Dec 5: a 5/3/1 week 2 came back as 3x6). A request
  // that names none ("make it 8 weeks") goes on with the method of this program's own earlier build request: its guidance, training-max percents and wave RPE rule (workflow audit, Dec 6).
  const methodWords = methodWordsFor(sayings, methodKeys(sayings).length > 0 ? null : await loadProgramMethodRequest(supabase, user.id, programId));
  const methodBlock = methodGuidance(methodWords);
  const trainingMaxMethod = usesTrainingMax(methodWords);

  // The AI calls this request made that the usage log counts (it leaves out errors and cut-off answers): carried on the run token, so a retried day is not "another run".
  let calls = 0;
  // Requests that reached the model at all (Ron, Oct 17, lib/ai-usage.ts: a failed or cut-off attempt counts too, so retrying cannot spend money for free).
  let sent = 0;
  async function attempt(retryNote: string | null, timeoutMs: number) {
    let text: string;
    try {
      text = await callClaude({ retryOnTruncation: false,
      meta: { feature: "program_day", userId: user!.id },
      system: buildDaySystemPrompt({ youthBlock, hasInjury: injuryContext !== null }),
      userText: buildDayUserText({ slot: { week, day }, instruction, corrections, built, fixing: mode === "fix" ? targetBuilt : null, youthBlock, injuryContext, libraryText, mobilityNote, retryNote, learnedBlock: taught, notesBlock: notes, referenceBlock: reference, progressFrom, sessionNote, clientLine, methodBlock }),
      maxTokens: DAY_MAX_TOKENS,
      timeoutMs,
      });
    } catch (err) {
      // a request that was sent (cut off, timed out, or an error from the provider) still counts; the gate's refusals are thrown before anything is sent
      if (!(err instanceof AiRateLimitedError) && !(err instanceof AiNotConfiguredError)) sent++;
      throw err;
    }
    sent++;
    // the call came back (logged "ok"), whatever is done with its answer
    calls++;
    // a training-max method's percents become one-rep-max percents in code (Commander, Dec 5); a youth build keeps the wave's RPE, for the youth clamp (review, Dec 6)
    const parsed = parseDayAnswer(text, `Day ${day}`, extractJson, { trainingMaxMethod, youth: youthBlock !== null });
    if (!parsed) return null;
    // An exercise the coach named stays exactly as named (the library never renames it); only the ones the AI chose are snapped to the library, and only on a confident match.
    const snapped = parsed.exercises
      .map((e) => {
        const r = resolveAiExerciseName(e, sayings, libraryList, aliases, (n) => plainLibraryName(n, libraryNames));
        // No control characters in a name, spaces tidied; a name that is empty, only numbers or carrying sets and reps is not an exercise and is left out (it would be refused when saved).
        return { ...e, exerciseName: cleanExerciseName(r.name.replace(/[\u0000-\u001f\u007f]/g, " ")), coachNamed: r.coachNamed };
      })
      .filter((e) => !exerciseNameProblem(e.exerciseName));
    // a carry with no reps and no time takes the time it has elsewhere in the program, else 30 s; after the program's own times, so a known time is never overwritten
    const timed = fillCarryTimes(applyTimedConsistency(dedupeDay(snapped, allowRepeat).rows, knownTimes), (name) => knownTimes.get(ruleKey(name)));
    // A young client (or one with no birthdate on file) never gets more than RPE 8 whatever the model wrote; reps outside the moderate range are noted for the coach.
    const youthPass = youthBlock ? clampYouthRows(timed) : { rows: timed, flags: [] as string[] };
    const tidy = youthPass.rows;
    if (tidy.length === 0) return null;
    // The coach's own named exercises are never flagged or replaced by the "worth a look" checks.
    const scan = scanConstraints(sayings, tidy.filter((r) => !r.coachNamed).map((r) => ({ week: `Week ${week}`, day: `Day ${day}`, exerciseName: r.exerciseName, sets: r.sets, reps: r.reps, weight: r.weight, rpe: r.rpe, rest: r.rest, timeSeconds: r.timeSeconds }) as never), { weekCount: false });
    // The Spotter's checks on this day as written (never on a mobility day: several drills for one joint are the point of it).
    const mobilityDay = role === "must" || isMobilityTitle(parsed.title);
    const spotter = mobilityDay ? [] : dayNotes(tidy, await lookups([...new Set(tidy.map((r) => r.exerciseName))]).catch(() => ({ patternByName: new Map(), tagsByName: new Map(), categoryByName })), skipNotes);
    return { result: { ...parsed, exercises: tidy }, rows: tidy, scan, youthFlags: youthPass.flags, spotter };
  }
  // A day that fails after AI calls were logged under a run that was already charged: the answer still carries a token that counts those calls, so Resume carries on the same run and is not
  // charged again (review of ee32d2c1). A run not charged yet gets none: its first day that is written is the one that charges it.
  const failToken = () => (run.ok && calls > 0 ? { runToken: issueRunToken(user!.id, programId, run.days, Date.now(), run.issuedAt, run.calls + calls) } : {});
  // A new run is one big use for a free-tier coach (later days of the same run carry the token and are not counted again). It is taken here, right before the AI work, after every check that
  // refuses without AI (a followed program, the allowance, a health screening that cannot be read, a day already built), so those never use it.
  let freeUseId: string | null = null;
  if (!run.ok) {
    const take = await takeFreeTierUse(createServiceRoleClient(), user.id, "program");
    if (!take.ok) return NextResponse.json({ error: take.error }, { status: 402 });
    freeUseId = take.useId ?? null;
  }
  // Every answer that does not write the day: the token counts the calls (a run already charged). The free use goes back ONLY when no request reached the model (the gate refused before
  // anything was sent: `gate`); once one was sent it counts, as every other big use does (Ron, Oct 17: a failed attempt counts too, so retrying cannot spend money for free).
  // It also goes back when this turns out to be a run another request already counted (Resume pressed while the request a reload cut off was still building): one build, one use.
  const failDay = async (error: string, status: number, gate = false) => {
    if (freeUseId && ((gate && sent === 0) || (!knownRun && (await findCountedRun(createServiceRoleClient(), runKey)).ok))) {
      await giveBackFreeTierUse(createServiceRoleClient(), freeUseId);
      freeUseId = null;
    }
    return NextResponse.json({ error, ...failToken() }, { status });
  };
  // A flag that says a chosen exercise breaks something the coach said to leave out (not the softer "check this" notes).
  const isHard = (flag: string) => /conflicts with "no |which your description said to leave out/.test(flag);

  try {
    let first;
    try {
      first = await attempt(null, 50_000);
    } catch (err) {
      // Cut off at the length limit: write the day once more, shorter (never charged; the coach is charged only after a day really comes back).
      if (!(err instanceof AiTruncatedError)) throw err;
      const retryTimeout = truncatedRetryTimeoutMs(Date.now() - startedAt);
      if (retryTimeout === null) return failDay(TOO_LONG_MESSAGE, 502);
      first = await attempt(TRUNCATED_RETRY_NOTE, retryTimeout);
    }
    // An answer that could not be used (not JSON, no exercises, more than 14): written ONCE more with a short note, in the time left. It is the same run, so it is not charged again; the
    // run token counts the call like any other (AI audit, Nov 30: a youth build stopped on this and the coach had to press Resume).
    if (!first) {
      const retryTimeout = truncatedRetryTimeoutMs(Date.now() - startedAt);
      if (retryTimeout !== null) {
        try {
          first = await attempt(UNUSABLE_RETRY_NOTE, retryTimeout);
        } catch (err) {
          if (!(err instanceof AiTruncatedError) && !(err instanceof AiTimeoutError)) throw err;
        }
      }
    }
    if (!first) return failDay("Couldn't build that day. Try Resume, or tell it what to change.", 502);
    // One automatic retry when the day breaks something the coach said to leave out, or stacks work the Spotter would question (the one repair try), if there is time left in this request.
    const hard = first.scan.filter(isHard);
    const elapsed = Date.now() - startedAt;
    const retryNote = [hard.length > 0 ? `Your last try for this day broke what the coach said to leave out: ${hard.join(" ")} Write the day again without those.` : null, repairNote(first.spotter)].filter(Boolean).join(" ");
    if (retryNote && elapsed <= 28_000) {
      try {
        const second = await attempt(retryNote, Math.max(15_000, 55_000 - elapsed - 4_000));
        if (second && takeRetry({ hard: hard.length, notes: first.spotter.length }, { hard: second.scan.filter(isHard).length, notes: second.spotter.length })) first = second;
      } catch {
        // the first try stands, with its notes
      }
    }
    const result = first.result;
    const rows = first.rows;
    const dayTitle = role === "must" && !isMobilityTitle(result.title) ? "Mobility" : result.title;

    // The day is read again right before it is written (Dec 6): the AI work took 10 to 20 seconds, and a Resume pressed while the request a reload cut off was still building this same day
    // would write its exercises a second time. A day that has exercises by now is left as it is, with the same answer as the check before the AI work, so the run goes on to the next day.
    // Nothing is written or charged here; the calls already made stay logged and the token handed back counts them (failDay), so the log and the token agree.
    if (mode === "build") {
      const { data: nowRows, error: nowError } = await supabase.from("workouts").select("id, group_workout_exercises ( id )").eq("program_id", programId).eq("week_number", week).eq("day_index", day);
      // a read that failed is not "still empty": nothing is written
      if (nowError) return failDay("Couldn't build that day. Try Resume, or tell it what to change.", 500);
      const builtMeanwhile = ((nowRows ?? []) as { group_workout_exercises: { id: string }[] | null }[]).some((w) => (w.group_workout_exercises ?? []).length > 0);
      if (builtMeanwhile) return failDay(DAY_ALREADY_BUILT, 409);
    }

    // Write the day: an empty day is filled, a missing day is made, a day being fixed has its exercises replaced.
    let workoutId = target?.id ?? null;
    let madeWorkout = false;
    if (!workoutId) {
      const { data: created, error: createError } = await supabase
        .from("workouts")
        .insert({ program_id: programId, group_id: groupId, title: dayTitle, week_number: week, day_index: day })
        .select("id")
        .single();
      if (createError || !created) return failDay("Couldn't build that day. Try Resume, or tell it what to change.", 500);
      workoutId = created.id as string;
      madeWorkout = true;
    }
    // An empty day that already exists with a placeholder name ("Day 2") takes the purpose name the day was given.
    if (target && mode === "build" && /^(day\s*\d*)?$/i.test((target.title ?? "").trim()) && !/^day\s*\d*$/i.test(dayTitle.trim())) {
      await supabase.from("workouts").update({ title: dayTitle }).eq("id", workoutId);
    }
    // A day being fixed keeps its old exercises until the new ones are safely in; only then are the old ones removed (so a failed write never leaves the day empty).
    const oldIds: string[] =
      mode === "fix" && target
        ? (((await supabase.from("group_workout_exercises").select("id").eq("workout_id", workoutId)).data ?? []) as { id: string }[]).map((r) => r.id)
        : [];
    const newIds: string[] = [];

    let failed = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const usesTime = r.timeSeconds != null;
      const usesReps = r.reps != null && r.reps !== "";
      const restSpan = parseRestSpan(r.rest);
      const usesRest = restSpan != null;
      // The name's default (a carry or loaded walk: weight + distance, cardio: time + distance, lib/exercise-fields.ts), keeping reps when the plan wrote reps for it.
      const base = defaultTrackedFieldsFor(r.exerciseName);
      const named: TrackedField[] = usesReps && !base.includes("reps") ? ["reps", ...base] : base;
      const trackedFields: TrackedField[] = [
        ...(usesTime && !usesReps ? named.filter((f) => f !== "reps") : named),
        ...(usesTime && !named.includes("time") ? (["time"] as TrackedField[]) : []),
        ...(usesRest ? (["rest"] as TrackedField[]) : []),
      ];
      const { data: ex, error: exError } = await supabase
        .from("group_workout_exercises")
        .insert({ workout_id: workoutId, group_id: groupId, exercise_name: r.exerciseName, exercise_order: i, tracked_fields: trackedFields, ...(r.note ? { notes: r.note } : {}) })
        .select("id")
        .single();
      if (exError || !ex) {
        failed++;
        continue;
      }
      newIds.push(ex.id as string);
      const sets = Array.from({ length: Math.max(1, r.sets) }, (_, setOrder) => ({
        group_workout_exercise_id: ex.id,
        set_order: setOrder,
        // each set's own reps and percent when the AI wrote a set plan, else the row's; a percent only when no fixed weight was given
        target_reps: r.setPlan?.[setOrder]?.reps ?? r.reps,
        // a "5+" set is saved as an AMRAP set (lib/set-types.ts setTypeForTargetReps)
        set_type: setTypeForTargetReps(r.setPlan?.[setOrder]?.reps ?? r.reps),
        target_weight: r.weight,
        target_pct_max: r.weight == null ? (r.setPlan?.[setOrder]?.pctMax ?? r.pctMax ?? null) : null,
        target_rpe: r.rpe,
        target_time_seconds: r.timeSeconds,
        target_rest_seconds: restSpan?.low ?? null,
        target_rest_max_seconds: restSpan?.high ?? null,
      }));
      const { error: setError } = await supabase.from("group_workout_exercise_sets").insert(sets);
      if (setError) failed++;
    }
    // Put the day back the way it was: what this try wrote is removed, and a day this try made is removed too. The old exercises of a day being fixed are never touched until everything new is in.
    // `keepDay`: only this try's own exercises are removed (by their ids); the day itself stays, because another request's exercises are in it.
    const undoWrite = async (keepDay = false) => {
      if (newIds.length > 0) await supabase.from("group_workout_exercises").delete().in("id", newIds);
      if (madeWorkout && workoutId && !keepDay) await supabase.from("workouts").delete().eq("id", workoutId);
    };
    if (failed > 0) {
      await undoWrite();
      return failDay("Couldn't build that day. Try Resume, or tell it what to change.", 500);
    }
    // Two requests building the same empty day can both pass the read above in the moment before either has saved a row. So the day is read once more now that this try's rows are in:
    // the request whose exercise was saved first (by time saved, then id: the same order for both, whichever reads) keeps the day. The other removes its own rows, never the first one's,
    // and answers as above: the same 409, the token counting its calls, nothing charged (this is before the credit is spent). A read that fails leaves the day as written.
    if (mode === "build" && newIds.length > 0) {
      const { data: firstSaved } = await supabase.from("group_workout_exercises").select("id").eq("workout_id", workoutId).order("created_at", { ascending: true }).order("id", { ascending: true }).limit(1);
      const firstId = ((firstSaved ?? []) as { id: string }[])[0]?.id;
      if (firstId && !newIds.includes(firstId)) {
        await undoWrite(true);
        return failDay(DAY_ALREADY_BUILT, 409);
      }
    }
    // The run's row is made first: when another request of this same run made it meanwhile (the one a reload cut off), that run goes on and this day is not charged. Its days are the
    // calls logged since it began, less the ones this request made (the token below counts those). Only a run that began before this request: a later one would not count this request's calls.
    const claim = !run.ok && runKey ? await claimRun(createServiceRoleClient(), runKey, startedAt) : null;
    if (claim === "exists") {
      const counted = await findCountedRun(createServiceRoleClient(), runKey);
      if (counted.ok && counted.issuedAt <= startedAt) run = runFromLog(counted, Math.max(0, (await callsLoggedSince(counted.issuedAt)) - calls));
      if (run.ok && freeUseId) await giveBackFreeTierUse(createServiceRoleClient(), freeUseId);
    }
    // The credit is spent once per run, only now that the whole day is really written.
    if (!run.ok) {
      const spend = await checkAndSpendCoachCredits(createServiceRoleClient(), user.id, "program_generation");
      if (!spend.ok) {
        if (runKey && claim === "new") await releaseRun(createServiceRoleClient(), runKey);
        await undoWrite();
        return failDay(spend.error ?? "Couldn't build that day.", 402);
      }
      if (runKey && claim === "exists") await restartRun(createServiceRoleClient(), runKey, startedAt);
    }
    // the day is written (and a new run charged): the free use is final, whatever happens after
    freeUseId = null;
    if (oldIds.length > 0) await supabase.from("group_workout_exercises").delete().in("id", oldIds);

    const longDay = longDayFlag(week, day, rows.length, exercisesWanted(sayings));
    const flags = scanConstraints(`${instruction}. ${corrections.join(". ")}`, rows.filter((r) => !r.coachNamed).map((r) => ({ week: `Week ${week}`, day: `Day ${day}`, exerciseName: r.exerciseName, sets: r.sets, reps: r.reps, weight: r.weight, rpe: r.rpe, rest: r.rest, timeSeconds: r.timeSeconds }) as never), { weekCount: false });
    if (longDay) flags.push(longDay);
    flags.push(...(first.youthFlags ?? []));
    // Exercises the AI chose that are not in the coach's library are said so (they are kept as written; the coach decides).
    for (const r of rows) {
      if (!r.coachNamed && !existingLibraryName(r.exerciseName, libraryNames)) flags.push(`${r.exerciseName} is not in your library.`);
    }
    if (youthUnknownAge) flags.push(UNKNOWN_AGE_BANNER_TEXT);
    return NextResponse.json({
      workoutId,
      week,
      day,
      title: dayTitle,
      exerciseCount: rows.length,
      flags,
      // The rules used for this day, shown to the coach with their reason and an Undo.
      applied: toApplied(taughtRules),
      // What the Spotter would still question in this day after the one repair try: why it was kept, or that it is worth a look (one line each, coach-only, shown in the builder chat).
      // onPurpose: kept with a reason (later days of the run leave it alone); a "worth a look" note still gets its one repair try on a later day.
      kept: first.spotter.map((n) => ({ key: n.key, line: keptLine(n, { week, day }, result.kept ?? null), onPurpose: !!result.kept })),
      runToken: issueRunToken(user.id, programId, (run.ok ? run.days : 0) + 1, Date.now(), run.ok ? run.issuedAt : startedAt, (run.ok ? run.calls : 0) + calls),
    });
  } catch (err) {
    if (err instanceof AiRateLimitedError) return failDay(err.message, 429, true);
    if (err instanceof AiNotConfiguredError) return failDay(err.message, 503, true);
    if (err instanceof AiTimeoutError) return failDay("Couldn't build that day. Try Resume, or tell it what to change.", 504);
    if (err instanceof AiTruncatedError) return failDay(TOO_LONG_MESSAGE, 502);
    return failDay("Couldn't build that day. Try Resume, or tell it what to change.", 502);
  }
}
