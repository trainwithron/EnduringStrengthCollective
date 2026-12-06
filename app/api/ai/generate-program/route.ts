import { readHealthAnswers, HEALTH_READ_FAILED_MESSAGE } from "@/lib/health-answers";
import { loadClientPlanBlock } from "@/lib/client-plan-context";
import { freeTierUseOrRefuse } from "@/lib/free-tier-server";
import { safeErrorDetail } from "@/lib/safe-error";
import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { callClaude, extractJson, isAiConfigured, AiNotConfiguredError, AiTruncatedError, AiTimeoutError } from "@/lib/anthropic-client";
import { AiRateLimitedError } from "@/lib/ai-usage";
import type { ParsedImportRow } from "@/lib/workout-import-parser";
import { normalizeTimedRow } from "@/lib/timed-exercise";
import { hasFlaggedMusculoskeletalConcern } from "@/lib/athlete-injury-flag";
import { checkAndSpendCoachCredits, canRunAiAction } from "@/lib/coach-credits";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { matchExercise, nearestPlainSubstitute, type LibraryExercise } from "@/lib/exercise-matching";
import { scanConstraints } from "@/lib/constraint-scan";
import { clampAiRow } from "@/lib/ai-row-clamps";
import { athleteAgeStatus, clampYouthRows, effectiveAgeStatus, requestNamesMinors } from "@/lib/youth-block";
import { buildProgramSystemPrompt, plainProgramRow, plainProgramText, readProgramRowExtras } from "@/lib/ai-program-prompt";
import { methodGuidance, usesTrainingMax } from "@/lib/program-methods";
import { loadLearnedLines } from "@/lib/learned-for-prompt";
import { loadClientNotes } from "@/lib/client-notes-server";
import { CLIENT_READ_FAILED_MESSAGE, resolveCoachedClient, resolveProgramClient, type ProgramClient } from "@/lib/program-client";
import { buildProgrammingProfile, libraryContext, mentionsExercise, rankLibrary, type LibraryItem } from "@/lib/builder-context";

// The longest description the builder will read. A longer one is almost certainly pasted text, not a request.
const MAX_BRIEF_CHARS = 4000;

// Generates a full draft program from a coach's plain-English description
// — "the bones" of an AI program builder, deliberately built as a
// generation source for the EXISTING import review pipeline
// (ImportWizard.prepareImport) rather than a parallel program-creation
// path. That pipeline already does the real work this needs: matching
// generated exercise names against the coach's real library, flagging
// ambiguous guesses for review, and only writing to the database once
// the coach confirms. Nothing here is "trained" on the coach's data in
// the machine-learning sense — it's the same grounded-generation
// approach as the AI photo importer, just fed the coach's real exercise
// list as context so it prefers reusing what they already have.
function isValidRow(row: any): row is ParsedImportRow {
  return (
    row &&
    typeof row.week === "string" &&
    typeof row.day === "string" &&
    typeof row.exerciseName === "string" &&
    row.exerciseName.trim().length > 0 &&
    typeof row.sets === "number"
  );
}

// AI generation can take well over the platform default; without this the request is cut off mid-way.
export const maxDuration = 300;

export async function POST(request: Request) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!isAiConfigured()) {
    return NextResponse.json(
      { error: "The AI program builder isn't available yet." },
      { status: 503 }
    );
  }

  const { prompt, groupId, athleteId, programId } = await request.json();
  if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
    return NextResponse.json({ error: "Describe the program you want first." }, { status: 400 });
  }
  if (!groupId) {
    return NextResponse.json({ error: "Missing groupId." }, { status: 400 });
  }
  if (prompt.length > MAX_BRIEF_CHARS) {
    return NextResponse.json({ error: "Keep the description under 4,000 characters." }, { status: 400 });
  }

  const { data: membership } = await supabase
    .from("group_memberships")
    .select("role")
    .eq("group_id", groupId)
    .eq("profile_id", user.id)
    .maybeSingle();
  if (membership?.role !== "coach") {
    return NextResponse.json({ error: "Only coaches can generate programs." }, { status: 403 });
  }

  // Read-only pre-check so a coach fails fast before any expensive work:
  // this month's included generations, then credits (migration 0226/0227).
  // The real spend happens only on a genuine success below, never here.
  const canRun = await canRunAiAction(supabase, user.id, "program_generation");
  if (!canRun.ok) {
    return NextResponse.json({ error: canRun.error }, { status: 402 });
  }

  // Injury-awareness (injury_pain_science_research_and_ai_gap_sept15.md)
  // — real gap this closes: until now, nothing about a specific client's
  // stated injury/health history ever reached generation at all. Only
  // trusted when the athlete is actually a real athlete in a group this
  // coach coaches (never take an arbitrary id at face value for a coach-only
  // action like this).
  let injuryContextText: string | null = null;
  // What this client said about the plan (goal sheet + goals, lib/client-plan-context.ts): only for a real client of this group.
  let clientPlanText: string | null = null;
  let isYouth = false;
  let ageStatus: "minor" | "adult" | "unknown" = "adult";
  // The client: the one the import names, else the one the program it fills was started for (programs.for_client_id, workflow audit, Dec 6); either only while this coach coaches
  // them, read in the group where they are coached.
  let client: ProgramClient | null | "error" = null;
  if (typeof athleteId === "string" && athleteId) client = await resolveCoachedClient(supabase, user.id, athleteId, groupId);
  else if (typeof programId === "string" && programId) {
    const { data: openProgram } = await supabase.from("programs").select("group_id, athlete_id, for_client_id").eq("id", programId).maybeSingle();
    if (openProgram && openProgram.group_id === groupId) client = await resolveProgramClient(supabase, openProgram as { group_id: string; athlete_id: string | null; for_client_id: string | null }, user.id);
  }
  if (client === "error") return NextResponse.json({ error: CLIENT_READ_FAILED_MESSAGE }, { status: 503 });
  const clientId = client?.clientId ?? null;
  if (client) {
    const clientGroupId = client.groupId;
    const [parQ, { data: noteRow }, planText] = await Promise.all([
      readHealthAnswers(supabase, client.clientId),
      supabase.from("athlete_notes").select("body").eq("athlete_id", client.clientId).eq("group_id", clientGroupId).maybeSingle(),
      loadClientPlanBlock(supabase, client.clientId, clientGroupId),
    ]);
    clientPlanText = planText;
    // Under 18, or no birthdate on file: the youth protections apply (an unknown age is never treated as an adult).
    ageStatus = effectiveAgeStatus(await athleteAgeStatus(supabase, client.clientId), client.clientId === user.id);
    isYouth = ageStatus !== "adult";
    // A screening that could not be read is not "no concern": nothing is generated.
    if (parQ.kind === "error") return NextResponse.json({ error: HEALTH_READ_FAILED_MESSAGE }, { status: 503 });
    const flagged = hasFlaggedMusculoskeletalConcern(parQ.kind === "ok" ? parQ.answers : []);
    const noteText = noteRow?.body?.trim() || null;
    if (flagged || noteText) {
      injuryContextText =
        `This client has flagged a musculoskeletal/health concern on their intake screening` +
        (flagged ? " (PAR-Q+: yes to the bone/joint/soft-tissue question)" : "") +
        `.\n` +
        (noteText
          ? `The coach's own note about this client: "${noteText}"`
          : `No further detail was provided by the coach — treat this as a general caution, not a specific exclusion you can target.`);
    }
  }
  // A request that says the program is for under-18s gets the youth protections too, with or without a client attached (AI audit, Dec 5).
  if (!isYouth && requestNamesMinors(prompt)) isYouth = true;
  const hasInjuryContext = injuryContextText !== null;

  // ai_output_validation_audit_findings_sept30.md's hard constraint: an
  // exercise the AI picks autonomously must be a real exercise in the
  // coach's library — never a hallucinated name. (A video requirement
  // was tried and dropped at Ron's direction: he's building out the
  // library's videos himself, so missing video is not a violation.) A
  // coach's own explicitly-named exercise is exempt (checked
  // post-generation below, not here).
  const { data: libraryRows } = await supabase.from("exercise_library").select("name, category").eq("created_by", user.id).order("name").limit(3000);
  const { data: patternRows } = await supabase
    .from("movement_pattern_exercises")
    .select("exercise_name, tier, movement_patterns!inner ( name, created_by )")
    .eq("movement_patterns.created_by", user.id)
    .limit(5000);
  const patternByName = new Map<string, { pattern: string; tier: string | null }>();
  for (const row of (patternRows ?? []) as any[]) {
    if (row.movement_patterns?.name && !patternByName.has(row.exercise_name)) patternByName.set(row.exercise_name, { pattern: row.movement_patterns.name, tier: row.tier ?? null });
  }
  // How this coach builds a session, from their own most recent programs that are not unsigned AI drafts (week one of each).
  const { data: recentPrograms } = await supabase.from("programs").select("id").eq("created_by", user.id).eq("ai_draft", false).order("created_at", { ascending: false }).limit(12);
  const recentIds = (recentPrograms ?? []).map((p: any) => p.id as string);
  const { data: recentWorkouts } = recentIds.length
    ? await supabase
        .from("workouts")
        .select("program_id, group_workout_exercises ( exercise_name, exercise_order, group_workout_exercise_sets ( target_reps ) )")
        .in("program_id", recentIds)
        .eq("week_number", 1)
    : { data: [] as any[] };
  const categoryByName = new Map((libraryRows ?? []).map((r: any) => [r.name as string, (r.category as string | null) ?? null]));
  const sessions = ((recentWorkouts ?? []) as any[]).map((w) => ({
    exercises: ((w.group_workout_exercises ?? []) as any[])
      .slice()
      .sort((a, b) => a.exercise_order - b.exercise_order)
      .map((e) => ({ name: e.exercise_name as string, sets: (e.group_workout_exercise_sets ?? []).length, reps: (e.group_workout_exercise_sets ?? [])[0]?.target_reps ?? null })),
  }));
  const usedCounts = new Map<string, number>();
  for (const s of sessions) for (const e of s.exercises) usedCounts.set(e.name.toLowerCase(), (usedCounts.get(e.name.toLowerCase()) ?? 0) + 1);
  const libraryItems: LibraryItem[] = (libraryRows ?? []).map((r: any) => ({
    name: r.name as string,
    category: (r.category as string | null) ?? null,
    pattern: patternByName.get(r.name)?.pattern ?? null,
    tier: patternByName.get(r.name)?.tier ?? null,
  }));
  // Every library name is kept for checking the AI's picks; only the most relevant are shown to the AI when the library is large.
  const libraryNames = libraryItems.map((i) => i.name);
  const shownLibrary = rankLibrary(libraryItems, prompt, usedCounts);
  const programmingProfile = buildProgrammingProfile(sessions, (name) => patternByName.get(name)?.pattern ?? categoryByName.get(name) ?? null);

  // Learned from past corrections via the "Ask the AI why" chat
  // (ai_program_builder_conversational_learning_idea.md) — plain prompt
  // injection, same pattern as the library names above. A coach's total
  // rule count is realistically tens, not thousands, so the full list
  // fits directly here every time; no retrieval layer needed.
  const { data: prefRows } = await supabase
    .from("coach_program_preferences")
    .select("condition_text, preference_text")
    .eq("coach_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);

  // spotter_feedback_learning_loop_research_sept19.md, Part 4: a
  // preference extracted from a Programming Spotter "Edit" decision
  // flows into this exact same injection point, tagged by source so it
  // reads distinctly from a conversation-derived rule.
  const { data: spotterPrefRows } = await supabase
    .from("spotter_coach_preferences")
    .select("condition_text, preference_text")
    .eq("coach_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);

  // Rules the coach taught that fit this client (the client's notes, level and age band decide which reach it).
  const taughtLines = await loadLearnedLines(supabase, user.id, clientId);
  const preferenceLines = [
    ...(prefRows ?? []).map((p) => `- When ${p.condition_text}: ${p.preference_text}`),
    ...taughtLines.map((l) => `- ${l} (taught by this coach)`),
    ...(await loadClientNotes(supabase, user.id, clientId)).bullets.map((b) => `- Past AI build note for this client: ${b.text} (${b.date})`),
    ...(spotterPrefRows ?? []).map(
      (p) => `- When ${p.condition_text}: ${p.preference_text} (from Programming Spotter feedback)`
    ),
  ];
  const preferencesText = preferenceLines.length > 0 ? preferenceLines.join("\n") : "(none yet)";

  // Gap A (spotter_gap_audit_and_ai_quality_bar_research_sept15.md): the
  // real, persisted, RPE-aware training-max estimate (lib/rpe-training-
  // max.ts, athlete_training_maxes) already exists but never reached this
  // prompt — every percentage-based ask ("write a 5/3/1 block for Sarah")
  // had no real number to compute from and either left weights null or
  // invented one. This route has no single athleteId (a generated draft
  // isn't assigned to a specific client until the review step) — so
  // rather than requiring one, every athlete on this roster's real
  // current maxes are listed by name, same "dump the coach's own real
  // data as context, let the model use what's relevant" pattern already
  // used for the exercise library and learned preferences above.
  const { data: athleteRows } = await supabase
    .from("group_memberships")
    .select("profile_id, profiles ( full_name )")
    .eq("group_id", groupId)
    .eq("role", "athlete");
  const roster = (athleteRows ?? []) as { profile_id: string; profiles: { full_name?: string | null } | null }[];
  // the client a draft was started for is coached in their own group, not this one: their maxes are read too (workflow audit, Dec 6)
  if (client && !roster.some((r) => r.profile_id === client.clientId)) {
    const { data: who } = await supabase.from("profiles").select("full_name").eq("id", client.clientId).maybeSingle();
    roster.unshift({ profile_id: client.clientId, profiles: { full_name: (who as { full_name?: string | null } | null)?.full_name ?? null } });
  }
  // Only the clients the request is about: the one it is attached to and any the description names (first or full name), at most ten. A whole roster's training maxes are never put in a prompt.
  const requestLower = String(prompt ?? "").toLowerCase();
  const namedRows = roster
    .filter((r: any) => {
      if (clientId && r.profile_id === clientId) return true;
      const full = String(r.profiles?.full_name ?? "").trim().toLowerCase();
      const first = (full.split(/\s+/)[0] ?? "").replace(/[^a-z0-9]/g, "");
      return (full.length >= 3 && requestLower.includes(full)) || (first.length >= 3 && new RegExp("\\b" + first + "\\b").test(requestLower));
    })
    .slice(0, 10);
  const athleteIds = namedRows.map((r) => r.profile_id);
  const { data: trainingMaxRows } =
    athleteIds.length > 0
      ? await supabase
          .from("athlete_training_maxes")
          .select("athlete_id, exercise_name, estimated_max")
          .in("athlete_id", athleteIds)
      : { data: [] as { athlete_id: string; exercise_name: string; estimated_max: number }[] };
  const nameByAthleteId = new Map(
    namedRows.map((r: any) => [r.profile_id, r.profiles?.full_name ?? "Client"])
  );
  const maxesByAthlete = new Map<string, string[]>();
  for (const row of trainingMaxRows ?? []) {
    const name = nameByAthleteId.get(row.athlete_id) ?? "Client";
    const list = maxesByAthlete.get(name) ?? [];
    list.push(`${row.exercise_name}: ${row.estimated_max}`);
    maxesByAthlete.set(name, list);
  }
  const trainingMaxesText =
    maxesByAthlete.size > 0
      ? [...maxesByAthlete.entries()].map(([name, lifts]) => `- ${name} — ${lifts.join(", ")}`).join("\n")
      : "(no logged sets yet for anyone on this roster)";

  // A free-tier coach has FREE_TIER_AI_USES of these a month (nothing happens while billing is not enforced).
  const noFreeUse = await freeTierUseOrRefuse(user.id, "program");
  if (noFreeUse) return noFreeUse;

  const methodText = methodGuidance(prompt);
  const trainingMaxMethod = usesTrainingMax(prompt);
  try {
    const text = await callClaude({
      meta: { feature: "program_generation", userId: user.id },
      system: buildProgramSystemPrompt(hasInjuryContext, isYouth),
      userText:
        `Coach's exercise library, grouped by movement pattern (use the exact exercise names; the pattern and tier labels in parentheses are not part of a name):\n${libraryContext(shownLibrary, libraryItems.length)}\n\n` +
        (programmingProfile ? `How this coach programs (learned from their own programs):\n${programmingProfile}\n\n` : "") +
        `This coach's standing preferences, learned from past corrections:\n${preferencesText}\n\n` +
        `Real current training maxes for this roster (RPE-estimated from actual logged sets — only use one of these if the description names that specific athlete or is clearly for them):\n${trainingMaxesText}\n\n` +
        (injuryContextText ? `Athlete injury/health context:\n${injuryContextText}\n\n` : "") +
        (clientPlanText ? `${clientPlanText}\n\n` : "") +
        // The real structure of a training method the description names (5/3/1, a 10s wave, GZCLP, a meet peak...), so the program is that method, not generic sets and reps (AI audit, Dec 5).
        (methodText ? `${methodText}\n\n` : "") +
        `Program description: ${prompt.trim()}`,
      // 8192 truncated mid-JSON on a routine request (8 weeks x 3 days,
      // ~130+ exercise rows) — a program's row count scales with
      // duration x frequency x exercises/day, easily exceeding a budget
      // sized for a single day's worth of content. 16384 still wasn't
      // enough for the same request.
      maxTokens: 32000,
      // Our own limit, a little under the platform's 300 seconds, so a very long program ends with a message instead of the platform's plain-text error page.
      timeoutMs: 280_000,
    });

    const parsed = JSON.parse(extractJson(text));
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.rows)) {
      return NextResponse.json(
        { error: "AI response wasn't in the expected shape — try rephrasing your description." },
        { status: 502 }
      );
    }

    // The output-side guard (injury_pain_science_research_and_ai_gap_
    // sept15.md) — same "reject non-compliant output, never silently
    // pass it through" philosophy as coach-briefing-numeral-guard.ts,
    // scoped honestly: this checks that the model actually ENGAGED with
    // the flagged constraint, not that the resulting program is
    // clinically correct (nothing in this codebase, or a keyword guard,
    // could verify that without the LLM classifier already flagged
    // elsewhere as a separate, materially bigger, deferred project).
    if (hasInjuryContext && (typeof parsed.injuryConsiderations !== "string" || !parsed.injuryConsiderations.trim())) {
      return NextResponse.json(
        {
          error:
            "This client has a flagged health/injury concern, and the AI's response didn't address it — try again, or add more detail to their coach notes first.",
        },
        { status: 502 }
      );
    }

    // Each row's week and day labels in plain words (never a method's brand name), and a wave's percent and AMRAP sets with no RPE (Ron, Dec 6: lib/ai-program-prompt.ts plainProgramRow).
    const rows: ParsedImportRow[] = parsed.rows.filter(isValidRow).map((r: any) =>
      plainProgramRow(clampAiRow(normalizeTimedRow({
      week: r.week,
      day: r.day,
      exerciseName: r.exerciseName,
      sets: Math.max(1, Math.round(r.sets)),
      reps: r.reps != null ? String(r.reps) : null,
      weight: typeof r.weight === "number" ? r.weight : null,
      rpe: typeof r.rpe === "number" ? r.rpe : null,
      rest: r.rest != null ? String(r.rest) : null,
      timeSeconds: typeof r.timeSeconds === "number" ? r.timeSeconds : null,
      // a percent of max, each set's own reps and percent, and the client's cue (a set plan decides the sets and the reps)
      // a training-max method's percents are converted to the one-rep max in code, never trusted to the model (Commander, Dec 5)
      ...readProgramRowExtras(r, { trainingMaxMethod }),
      })), { trainingMaxMethod, youth: isYouth, pctOf: r.pctOf })
    );

    if (rows.length === 0) {
      return NextResponse.json(
        { error: "Couldn't generate a program from that description — try adding more detail." },
        { status: 422 }
      );
    }

    // The name and notes the program is saved with, in plain words: a method's brand name the model wrote ("5/3/1 Boring But Big") never reaches what is saved (Ron, Dec 6).
    const { programName, sequencingNotes, injuryConsiderations } = plainProgramText({
      programName: typeof parsed.programName === "string" && parsed.programName.trim()
        ? parsed.programName.trim()
        : "AI-Generated Program",
      sequencingNotes:
        typeof parsed.sequencingNotes === "string" && parsed.sequencingNotes.trim()
          ? parsed.sequencingNotes.trim()
          : null,
      injuryConsiderations:
        typeof parsed.injuryConsiderations === "string" && parsed.injuryConsiderations.trim()
          ? parsed.injuryConsiderations.trim()
          : null,
    });

    // Real, self-reported-and-then-cross-checked prompt-adherence —
    // ai_output_validation_audit_findings_sept30.md found zero post-
    // generation check existed for equipment/exclusion/split adherence.
    // Never auto-rejects (the suggestive-only/coach-is-QA principle) —
    // surfaced on the review screen so the coach sees it and decides.
    const rawAdherence = parsed.adherenceCheck && typeof parsed.adherenceCheck === "object" ? parsed.adherenceCheck : {};
    const adherenceCheck = {
      equipmentLimits: typeof rawAdherence.equipmentLimits === "string" ? rawAdherence.equipmentLimits.trim() || null : null,
      exclusions: typeof rawAdherence.exclusions === "string" ? rawAdherence.exclusions.trim() || null : null,
      requestedSplit: typeof rawAdherence.requestedSplit === "string" ? rawAdherence.requestedSplit.trim() || null : null,
      violations: Array.isArray(rawAdherence.violations)
        ? rawAdherence.violations.filter((v: unknown) => typeof v === "string" && v.trim()).map((v: string) => v.trim())
        : [],
    };

    // The hard, enforced half of the same finding: an AI-autonomous pick
    // must resolve to a real exercise in the coach's library. Never
    // trusts the prompt alone — every row is checked here regardless of
    // what the model claims it did. A coach's own explicitly-named
    // exercise (detected by literal substring match against their own
    // prompt text) is exempt and is backfilled into the library by the
    // existing import flow. Video presence is deliberately not checked.
    const libraryForMatching: LibraryExercise[] = libraryNames.map((name) => ({ name }));
    const libraryFlags: { exerciseName: string; flaggedReason: string }[] = [];

    // An empty library gives nothing to match against — the prompt
    // already told the model to invent sensible names in that case.
    const enforcedRowsRaw =
      libraryForMatching.length === 0
        ? rows
        : rows.map((row) => {
            const coachNamed = mentionsExercise(prompt, row.exerciseName);
            if (coachNamed) return row;

            // Any exact/alias/fuzzy match is a real library entry — fuzzy
            // ones already get arbitrated by the existing review step.
            const match = matchExercise(row.exerciseName, libraryForMatching, []);
            if (match.exerciseName) return row;

            // A genuine hallucination: nearest real library match where
            // one is close enough, otherwise flagged — never silently
            // created as a new library row.
            // Never a different lift in its place: a name that adds a word but an implement or a plain extra, or leaves out a typed one, is passed over (Nov 30).
            const nearest = nearestPlainSubstitute(row.exerciseName, libraryForMatching, 0.4);
            if (nearest) {
              libraryFlags.push({
                exerciseName: nearest,
                flaggedReason: `Substituted for "${row.exerciseName}" — that name isn't in your library.`,
              });
              return { ...row, exerciseName: nearest };
            }

            libraryFlags.push({
              exerciseName: row.exerciseName,
              flaggedReason: "Not in your library, and no close match was found — review before using.",
            });
            return row;
          });

    // A young client (or one with no birthdate on file) never gets more than RPE 8, whatever the model wrote; reps outside the moderate range are flagged for the coach.
    const youthClamp = isYouth ? clampYouthRows(enforcedRowsRaw) : { rows: enforcedRowsRaw, flags: [] as string[] };
    const enforcedRows = youthClamp.rows;

    // Spend happens only now, on a genuine success — a failed/truncated/
    // empty-rows generation above never reaches here and never costs a
    // credit (coach_output_foolproofing's own "a bad output inside a
    // directly-priced purchase is a real, specific loss" principle).
    const spend = await checkAndSpendCoachCredits(createServiceRoleClient(), user.id, "program_generation");
    if (!spend.ok) {
      return NextResponse.json({ error: spend.error }, { status: 402 });
    }

    return NextResponse.json({
      rows: enforcedRows,
      programName,
      sequencingNotes,
      injuryConsiderations,
      libraryFlags,
      adherenceCheck,
      // A second, deterministic look at the description against the rows (independent of the AI's own self-report), and whether the client is a minor.
      constraintFlags: [...scanConstraints(prompt, enforcedRows), ...youthClamp.flags],
      youth: isYouth,
      // Under 18 is stated as a fact; no birthdate on file is stated as exactly that.
      youthUnknownAge: isYouth && ageStatus === "unknown",
    });
  } catch (err) {
    if (err instanceof AiRateLimitedError) {
      return NextResponse.json({ error: err.message }, { status: 429 });
    }
    if (err instanceof AiNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (err instanceof AiTimeoutError) {
      return NextResponse.json({ error: err.message }, { status: 504 });
    }
    if (err instanceof AiTruncatedError) {
      return NextResponse.json(
        {
          error:
            "That description generated too much content for one request. Try a shorter duration, fewer days per week, or fewer exercises per day — or split a long program into phases and generate each separately.",
        },
        { status: 502 }
      );
    }
    const message = safeErrorDetail(err);
    return NextResponse.json({ error: `Couldn't generate a program: ${message}` }, { status: 502 });
  }
}
