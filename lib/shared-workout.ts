import { publicDisplayName } from "@/lib/public-name";
import { resolveShowName } from "@/lib/share-name";
import { loadConfirmedAdults } from "@/lib/youth-block";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { estimateOneRepMax } from "@/lib/one-rep-max";
import { parseNumericPaceSecondsPerUnit, formatPaceSecondsToClock } from "@/lib/progression-models";
import { computeWeekStreak } from "@/lib/consistency-streak";
import { splitPrsByBaseline } from "@/lib/pr-fatigue";
import { computeHabitCompliance, computeCompliancePct, type HabitLogRow } from "@/lib/habits";
import { shouldShowCompoundCelebration, buildCompoundCelebrationText } from "@/lib/compound-celebration";
import { computeRelativeStrengthMilestone } from "@/lib/relative-strength-milestone";
import { believableDurationSeconds } from "@/lib/share-image";
import { loadSharedSource } from "@/lib/shared-workout-source";
import { parseShareParam, verifyShareSignature } from "@/lib/share-token";
import { readLoggedSets } from "@/lib/read-logged-sets";
import { countsForProgress } from "@/lib/set-types";
import { bestEstimatedSet, isBetterSet, pickRecordSet } from "@/lib/record-set";
import { prRepNote } from "@/lib/pr-wording";

// Shared by the public /share/[postId] page and the in-feed expanded
// card (fetched via /api/workout-share/[postId]) so both surfaces
// compute "top lifts" / PR list / totals identically from one place.
//
// Public by link: whoever holds the post's (unguessable) id can see the card, and nothing else is readable by the
// public. Reads use the service role on the server so no table needs a public (anon) read policy, which used to let
// anyone with the public key list every shared workout, author and set in the database (migration 0253 removes those
// policies). Only the fields the card shows are returned, with the name shortened to first name and last initial
// unless the caller is a member of the group (fullName).
export async function getSharedWorkout(postId: string, opts: { fullName?: boolean } = {}) {
  const supabase = createServiceRoleClient();

  // The id is a feed post's, or a workout log's when the workout has no feed post (see shared-workout-source.ts).
  // A workout log's card needs the signed form of the link (<log id>.<signature>); a feed post's card is opened by its own id as before.
  const { id: sharedId, signature } = parseShareParam(postId);
  const source = await loadSharedSource(supabase, sharedId, verifyShareSignature(sharedId, signature));
  if (!source) return null;
  const { post, workoutLog } = source;

  const { data: group } = await supabase
    .from("groups")
    .select("name, organization_id, group_kind")
    .eq("id", post.group_id)
    .maybeSingle();

  // Post-workout card v2 (post_workout_card_v1_bevel_and_animation.md) —
  // the org's configured workout-card background, if any. Read here
  // (not a separate query in the page) since this is the one place both
  // consumers of this shared data (the public share page and the in-feed
  // expanded card) already fetch group-scoped context.
  const { data: org } = group?.organization_id
    ? await supabase
        .from("organizations")
        .select("name, workout_card_background_mode, workout_card_background_url")
        .eq("id", group.organization_id)
        .maybeSingle()
    : { data: null };

  // share_card_backgrounds_expansion_scoping_sept19.md — a per-athlete
  // pick (profiles.preferred_share_background) overrides the org-wide
  // default_rotation/custom setting above, when set to a real scenic key.
  // show_name_on_share (0334): a client can keep their first name off their shared pictures. Read with the background so one round trip serves both; before the
  // column exists the read falls back to the background alone and the name shows, as it always did.
  let authorProfile = null as { preferred_share_background?: string | null; show_name_on_share?: boolean | null } | null;
  let nameColumnThere = false;
  {
    const withName = await supabase.from("profiles").select("preferred_share_background, show_name_on_share").eq("id", post.author_id).maybeSingle();
    if (withName.error) {
      const plain = await supabase.from("profiles").select("preferred_share_background").eq("id", post.author_id).maybeSingle();
      authorProfile = plain.data as { preferred_share_background?: string | null } | null;
    } else {
      authorProfile = withName.data as { preferred_share_background?: string | null; show_name_on_share?: boolean | null } | null;
      nameColumnThere = true;
    }
  }
  // No choice made yet (null): the default depends on age (off under 18, on for an adult or an unknown age), from the intake form's date of birth.
  let authorDob: string | null = null;
  if (nameColumnThere && !opts.fullName && (authorProfile?.show_name_on_share === null || authorProfile?.show_name_on_share === undefined)) {
    const { data: intake } = await supabase.from("client_intake").select("date_of_birth").eq("athlete_id", post.author_id).maybeSingle();
    authorDob = (intake as { date_of_birth?: string | null } | null)?.date_of_birth ?? null;
  }
  // The public share page (the card and the picture people post) honors it. The group's own feed card shows names the way the feed always does, but the picture exported from it uses the
  // public values below, so the dob is read for that case too.
  if (nameColumnThere && opts.fullName && (authorProfile?.show_name_on_share === null || authorProfile?.show_name_on_share === undefined)) {
    const { data: intake } = await supabase.from("client_intake").select("date_of_birth").eq("athlete_id", post.author_id).maybeSingle();
    authorDob = (intake as { date_of_birth?: string | null } | null)?.date_of_birth ?? null;
  }
  // No birthday but a coach confirmed 18 or older (step 230); asked only when it matters, and only answered for someone allowed to know (otherwise the name stays off).
  const authorConfirmedAdult =
    nameColumnThere && !authorDob && (authorProfile?.show_name_on_share === null || authorProfile?.show_name_on_share === undefined || authorProfile?.show_name_on_share === true)
      ? (await loadConfirmedAdults(supabase, [post.author_id])).has(post.author_id)
      : false;
  const publicNameHidden = nameColumnThere && !resolveShowName(authorProfile?.show_name_on_share, authorDob, new Date(), authorConfirmedAdult);
  const nameHidden = !opts.fullName && publicNameHidden;

  const broadcastLevel: "full" | "prs_only" | "checkin_only" = post.broadcast_level ?? "full";
  const newPrs: string[] = broadcastLevel === "checkin_only" ? [] : workoutLog.new_prs ?? [];

  // custom_shape_theming_idea.md — a session's "best" per exercise is no
  // longer weight-only (complete_workout_session's PR detection now also
  // covers distance/time/pace), so this tracks all four independently per
  // exercise rather than assuming weight is always present.
  const bestByExercise = new Map<
    string,
    { weight: number; reps: number; distance: number | null; timeSeconds: number | null; holdSeconds: number | null; paceSeconds: number | null }
  >();
  // The session's counted weighted sets per exercise (the card names the set that earned a record, not just the heaviest).
  const weightedSetsByExercise = new Map<string, { weight: number; reps: number }[]>();
  if (workoutLog.session_id && broadcastLevel !== "checkin_only") {
    // Counted sets only, like the database's records: a warm-up or drop set is never on the card as a best.
    const { data: sets } = await readLoggedSets(
      supabase,
      "weight, reps, distance, time_seconds, pace, set_type, status, session_exercises!inner ( session_id, exercise_name )",
      (q) => q.eq("session_exercises.session_id", workoutLog.session_id).eq("status", "completed")
    );

    for (const row of (sets ?? []) as any[]) {
      if (!countsForProgress(row.set_type)) continue;
      const name = row.session_exercises.exercise_name;
      const weight = row.weight ?? 0;
      const existing = bestByExercise.get(name) ?? {
        weight: 0,
        reps: 1,
        distance: null,
        timeSeconds: null,
        holdSeconds: null,
        paceSeconds: null,
      };
      if (isBetterSet({ weight, reps: row.reps ?? 1 }, existing)) {
        existing.weight = weight;
        existing.reps = row.reps ?? 1;
      }
      if (weight > 0) {
        const list = weightedSetsByExercise.get(name) ?? [];
        list.push({ weight, reps: row.reps ?? 1 });
        weightedSetsByExercise.set(name, list);
      }
      if (row.distance != null && (existing.distance == null || row.distance > existing.distance)) {
        existing.distance = row.distance;
      }
      if (row.time_seconds != null && (row.distance != null || row.pace != null)) {
        // a timed distance: the shortest time is the best
        if (existing.timeSeconds == null || row.time_seconds < existing.timeSeconds) existing.timeSeconds = row.time_seconds;
      } else if (row.time_seconds != null) {
        // a hold (time with no distance and no pace): the longest time is the best
        if (existing.holdSeconds == null || row.time_seconds > existing.holdSeconds) existing.holdSeconds = row.time_seconds;
      }
      const paceSeconds = parseNumericPaceSecondsPerUnit(row.pace);
      if (paceSeconds != null && (existing.paceSeconds == null || paceSeconds < existing.paceSeconds)) {
        existing.paceSeconds = paceSeconds;
      }
      bestByExercise.set(name, existing);
    }
  }

  // "Top lifts today" is inherently a weight-based ranking ("today's
  // heaviest lifts") — a pure-cardio exercise (weight never logged) was
  // previously still entering this list at a bogus "0 lbs × 1" once any
  // exercise existed with no weight at all. Excluded here rather than
  // just left to sort last, since 0 was never a real lift to begin with.
  const top5Candidates = Array.from(bestByExercise.entries())
    .map(([name, best]) => ({ name, ...best }))
    .filter((l) => l.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5);

  const topLifts =
    broadcastLevel !== "full"
      ? []
      : post.shared_exercise_names
      ? top5Candidates.filter((l) => post.shared_exercise_names!.includes(l.name))
      : top5Candidates.slice(0, 3);

  // Weight takes display priority when present (the common, established
  // case, unchanged from before this PR-detection widening) — distance,
  // then time, then pace fill in for a cardio exercise that was never
  // going to have a weight at all. An exercise with none of the four
  // (shouldn't happen if it's genuinely in new_prs, but matches the
  // original "no data, skip it" behavior) is filtered out below.
  // For an exercise with a new record, the card shows the set that earned it: among the session's sets, the ones no earlier set matched (as heavy for as many reps), and of those the strongest by estimated 1RM.
  // (A record is per number of reps, so it is not always the heaviest set of the session.)
  if (newPrs.length > 0 && weightedSetsByExercise.size > 0) {
    const prNames = newPrs.filter((n) => weightedSetsByExercise.has(n));
    if (prNames.length > 0) {
      const { data: priorForPrs } = await readLoggedSets(
        supabase,
        "weight, reps, set_type, status, session_exercises!inner ( session_id, exercise_name, athlete_sessions!inner ( athlete_id ) )",
        (q) =>
          q
            .in("session_exercises.exercise_name", prNames)
            .eq("session_exercises.athlete_sessions.athlete_id", post.author_id)
            .neq("session_exercises.session_id", workoutLog.session_id)
            .eq("status", "completed")
      );
      const priorByName = new Map<string, { weight: number; reps: number }[]>();
      for (const row of (priorForPrs ?? []) as any[]) {
        if (!countsForProgress(row.set_type) || row.weight == null) continue;
        const name = row.session_exercises.exercise_name as string;
        const list = priorByName.get(name) ?? [];
        list.push({ weight: row.weight, reps: row.reps ?? 0 });
        priorByName.set(name, list);
      }
      for (const name of prNames) {
        const earned = pickRecordSet(weightedSetsByExercise.get(name) ?? [], priorByName.get(name) ?? []);
        const best = bestByExercise.get(name);
        if (earned && best) {
          best.weight = earned.weight;
          best.reps = earned.reps;
        }
      }
    }
  }

  const prList = newPrs
    .map((name) => {
      const best = bestByExercise.get(name);
      if (!best) return null;
      if (best.weight > 0) {
        return {
          name,
          primary: `${best.weight} lbs × ${best.reps}`,
          // what the record beat, then the estimate (wave 2, P3): "best ever at 5 reps · est. 1RM 262 lbs"
          secondary: estimateOneRepMax(best.weight, best.reps) != null ? `${prRepNote(best.reps)} · est. 1RM ${estimateOneRepMax(best.weight, best.reps)} lbs` : prRepNote(best.reps),
        };
      }
      if (best.distance != null) {
        return { name, primary: `${best.distance}`, secondary: "new distance PR" };
      }
      if (best.timeSeconds != null) {
        return { name, primary: formatPaceSecondsToClock(best.timeSeconds), secondary: "new time PR" };
      }
      if (best.holdSeconds != null) {
        // a hold: the longest is the record
        return { name, primary: formatPaceSecondsToClock(best.holdSeconds), secondary: "new hold PR" };
      }
      if (best.paceSeconds != null) {
        return { name, primary: formatPaceSecondsToClock(best.paceSeconds), secondary: "new pace PR" };
      }
      return null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  // Phase 2 (PR-fatigue reframe) — a "PR" on an exercise this athlete has
  // barely touched before isn't a real achievement yet, it's just the
  // only data point that exists. Split the PR list into genuine,
  // celebration-worthy PRs vs. still-establishing-baseline exercises,
  // based on how many OTHER completed sessions (excluding this one)
  // contain this exact exercise name for this athlete — same
  // "exclude current session" pattern used for the obstacle-unlock
  // mechanic's own priorBest computation.
  const priorSessionCountByName = new Map<string, number>();
  if (prList.length > 0 && workoutLog.session_id) {
    // Service-role client, deliberately — this page is genuinely public
    // (see the service-role file-level comment), and the anon PR-share
    // RLS policies only expose rows belonging to THIS specific session,
    // never the athlete's other sessions. A real baseline check needs
    // exactly that other history, which anon can never see. Only ever
    // feeds small derived counts back out, never raw rows — same
    // reasoning already established for weekStreak below.
    const serviceClientForHistory = createServiceRoleClient();
    const { data: priorSessionExerciseRows } = await serviceClientForHistory
      .from("session_exercises")
      .select(
        "session_id, exercise_name, athlete_sessions!inner ( athlete_id ), set_logs!inner ( status )"
      )
      .in(
        "exercise_name",
        prList.map((p) => p.name)
      )
      .eq("set_logs.status", "completed");

    const sessionIdsByName = new Map<string, Set<string>>();
    for (const row of (priorSessionExerciseRows ?? []) as any[]) {
      if (row.session_id === workoutLog.session_id) continue;
      if (row.athlete_sessions?.athlete_id !== post.author_id) continue;
      const name = row.exercise_name;
      if (!sessionIdsByName.has(name)) sessionIdsByName.set(name, new Set());
      sessionIdsByName.get(name)!.add(row.session_id);
    }
    for (const [name, sessionIds] of sessionIdsByName) {
      priorSessionCountByName.set(name, sessionIds.size);
    }
  }
  const { celebrate: celebratePrs, establishingBaseline: baselinePrs } = splitPrsByBaseline(
    prList,
    priorSessionCountByName
  );

  // Consistency streak — same broadcastLevel === "full" gate as
  // totalVolume, since this is the athlete's own activity pattern, not
  // public-by-default data. Uses the service-role client deliberately:
  // this page is genuinely public (no session to check RLS against —
  // see the file-level comment on lib/supabase/service-role.ts), and the
  // anon RLS policy on workout_logs only exposes rows tied to a public
  // post, which would silently undercount every real streak (most of an
  // athlete's history isn't individually shared). Only ever feeds a
  // small derived integer (a week count) back out, never raw rows.
  let weekStreak = 0;
  let totalWorkoutCount: number | null = null;
  if (broadcastLevel === "full") {
    const twoYearsAgo = new Date(post.created_at);
    twoYearsAgo.setFullYear(twoYearsAgo.getFullYear() - 2);
    const serviceClient = createServiceRoleClient();
    const { data: logRows } = await serviceClient
      .from("workout_logs")
      .select("created_at")
      .eq("athlete_id", post.author_id)
      .eq("group_id", post.group_id)
      .gte("created_at", twoYearsAgo.toISOString());
    const logDates = (logRows ?? []).map((r) => new Date(r.created_at));
    weekStreak = computeWeekStreak(logDates, new Date(post.created_at));

    // Only needed as substitute celebratory content when a real PR is
    // being reframed to a calm baseline message — a plain "workout
    // complete" post has no use for this number, so skip the extra
    // query in the common case.
    if (baselinePrs.length > 0) {
      const { count } = await serviceClient
        .from("workout_logs")
        .select("id", { count: "exact", head: true })
        .eq("athlete_id", post.author_id)
        .eq("group_id", post.group_id);
      totalWorkoutCount = count ?? null;
    }
  }

  // Milestone Celebrations, piece #1 (milestone_celebration_system_scoping.md)
  // — the "everything's clicking" compound card. Purely presentation over
  // three already-computed signals: this month's PR count, 7-day habit
  // compliance (same math as the client-profile page's own "Last 7 Days"
  // block, via the shared lib/habits.ts helper), and the streak already
  // computed above. Same broadcastLevel === "full" gate and service-role
  // reasoning as weekStreak — none of this is anon-visible data.
  let habitCompliancePct: number | null = null;
  let prCountThisMonth = 0;
  let compoundCelebration: string | null = null;
  if (broadcastLevel === "full") {
    const serviceClient = createServiceRoleClient();
    const asOf = new Date(post.created_at);

    const monthStart = new Date(asOf.getFullYear(), asOf.getMonth(), 1);
    // Postgres stores microsecond precision; a JS Date round-trip through
    // `asOf.toISOString()` truncates to milliseconds, which can make a
    // workout_logs row's own `created_at` compare as slightly LATER than
    // `asOf` even when `asOf` was derived from that exact same instant
    // (this genuinely happened in testing — a post and its own workout_log
    // sharing one `now()` value, off by fractional microseconds after the
    // round-trip). A 1-second buffer is comfortably larger than that
    // precision gap while still meaning "as of essentially this moment."
    const asOfBuffered = new Date(asOf.getTime() + 1000);
    const { data: monthLogRows } = await serviceClient
      .from("workout_logs")
      .select("new_prs")
      .eq("athlete_id", post.author_id)
      .eq("group_id", post.group_id)
      .gte("created_at", monthStart.toISOString())
      .lte("created_at", asOfBuffered.toISOString());
    prCountThisMonth = (monthLogRows ?? []).reduce(
      (sum, r) => sum + (r.new_prs?.length ?? 0),
      0
    );

    const sevenDaysAgo = new Date(asOf);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
    const windowDates = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(sevenDaysAgo);
      d.setDate(d.getDate() + i);
      return d;
    });
    const { data: habitRows } = await serviceClient
      .from("client_habits")
      .select("id, weekdays")
      .eq("athlete_id", post.author_id)
      .eq("group_id", post.group_id)
      .eq("active", true);
    const activeHabits = habitRows ?? [];
    const { data: habitLogRowsRaw } = activeHabits.length > 0
      ? await serviceClient
          .from("habit_logs")
          .select("habit_id, log_date, completed_at")
          .in("habit_id", activeHabits.map((h) => h.id))
          .gte("log_date", sevenDaysAgo.toISOString().slice(0, 10))
          .lte("log_date", asOf.toISOString().slice(0, 10))
      : { data: [] as any[] };
    const habitLogRows: HabitLogRow[] = (habitLogRowsRaw ?? []).map((l: any) => ({
      habitId: l.habit_id,
      logDate: l.log_date,
      completed: !!l.completed_at,
    }));
    const { totalDue, totalCompleted } = computeHabitCompliance(
      activeHabits,
      habitLogRows,
      windowDates
    );
    habitCompliancePct = computeCompliancePct(totalCompleted, totalDue);

    const compoundInputs = { habitCompliancePct, prCountThisMonth, weekStreak };
    if (shouldShowCompoundCelebration(compoundInputs)) {
      compoundCelebration = buildCompoundCelebrationText(compoundInputs);
    }
  }

  // Milestone Celebrations, piece #2 — a lift's estimated 1RM crossing a
  // bodyweight-multiple threshold ("2x bodyweight deadlift") for the
  // first time. A threshold crossing, not a trend — reuses this
  // session's strongest set by estimated 1RM (a tied-weight set of more than
  // 8 reps has no estimate and must not hide one that does) and each exercise's
  // prior best estimated 1RM from every OTHER completed session
  // (excluding this one, same discipline as the PR-fatigue baseline
  // check above). Gated to "full" only, not "prs_only" — body weight is
  // more sensitive than a plain PR, so this stays out of the lighter
  // broadcast tiers. Deliberately never surfaces the athlete's literal
  // bodyweight number on this public page — only the multiple and the
  // lift itself.
  const relativeStrengthMilestones: {
    exerciseName: string;
    multiple: number;
    weight: number;
    reps: number;
  }[] = [];
  if (broadcastLevel === "full" && bestByExercise.size > 0) {
    const serviceClient = createServiceRoleClient();
    const asOf = new Date(post.created_at);
    const { data: weightRow } = await serviceClient
      .from("body_weight_logs")
      .select("weight")
      .eq("athlete_id", post.author_id)
      .eq("group_id", post.group_id)
      .lte("logged_date", asOf.toISOString().slice(0, 10))
      .order("logged_date", { ascending: false })
      .limit(1)
      .maybeSingle();
    const bodyweight = weightRow?.weight ?? null;

    if (bodyweight != null) {
      const exerciseNamesThisSession = Array.from(bestByExercise.keys());
      const { data: priorSetRows } = await readLoggedSets(
        serviceClient,
        "weight, reps, set_type, status, session_exercises!inner ( session_id, exercise_name, athlete_sessions!inner ( athlete_id ) )",
        (q) => q.in("session_exercises.exercise_name", exerciseNamesThisSession).eq("status", "completed")
      );

      const priorBestEst1RmByName = new Map<string, number>();
      for (const row of (priorSetRows ?? []) as any[]) {
        const sessionExercise = row.session_exercises;
        if (sessionExercise.session_id === workoutLog.session_id) continue;
        if (sessionExercise.athlete_sessions?.athlete_id !== post.author_id) continue;
        if (!countsForProgress(row.set_type)) continue;
        if (row.weight == null || row.reps == null) continue;
        const est = estimateOneRepMax(row.weight, row.reps);
        if (est == null) continue;
        const name = sessionExercise.exercise_name;
        const current = priorBestEst1RmByName.get(name);
        if (current == null || est > current) priorBestEst1RmByName.set(name, est);
      }

      for (const [name, sets] of weightedSetsByExercise) {
        const best = bestEstimatedSet(sets);
        if (!best) continue;
        const milestone = computeRelativeStrengthMilestone(
          best.estimate,
          priorBestEst1RmByName.get(name) ?? null,
          bodyweight
        );
        if (milestone) {
          relativeStrengthMilestones.push({
            exerciseName: name,
            multiple: milestone.multiple,
            weight: best.weight,
            reps: best.reps,
          });
        }
      }
    }
  }

  // How long the session took, for the card's time stat. Only a believable length is shown: under a minute or over
  // six hours is almost always a forgotten Finish button, not a real workout, and a made-up number would be worse than none.
  let durationSeconds: number | null = null;
  if (workoutLog.session_id && broadcastLevel === "full") {
    const { data: sessionRow } = await supabase
      .from("athlete_sessions")
      .select("started_at, completed_at, duration_seconds")
      .eq("id", workoutLog.session_id)
      .maybeSingle();
    durationSeconds = believableDurationSeconds(
      sessionRow?.duration_seconds as number | null | undefined,
      sessionRow?.started_at as string | null | undefined,
      sessionRow?.completed_at as string | null | undefined
    );
  }

  // The author's faith setting (Read during rest, on unless they turned it off): decides whether the card's light line may be a Bible verse, on the public link too.
  const { data: readRow } = await supabase.from("read_settings").select("faith_track").eq("athlete_id", post.author_id).maybeSingle();
  const authorFaithOn = (readRow as { faith_track?: boolean | null } | null)?.faith_track !== false;

  return {
    authorId: post.author_id as string,
    authorFaithOn,
    groupId: post.group_id,
    // "An athlete" is the placeholder for an unknown name: the card, the picture, the link preview and the mascot's initial all treat it as no name.
    // The name and group name a stranger would see: the same on the public page, and what the in-app "Share as image" picture uses even when the card shows the full names.
    publicAthleteName: publicNameHidden ? "An athlete" : publicDisplayName((post.profiles as any)?.full_name),
    publicGroupName: (group as { group_kind?: string } | null)?.group_kind === "one_on_one" ? ((org as { name?: string } | null)?.name ?? "Spotlight Coaching") : group?.name ?? "Spotlight Coaching",
    athleteName: nameHidden
      ? "An athlete"
      : opts.fullName
        ? (post.profiles as any)?.full_name ?? "An athlete"
        : publicDisplayName((post.profiles as any)?.full_name),
    // A person whose name is hidden does not have their photo shown either (the photo identifies them as surely as the name).
    athleteAvatarUrl: nameHidden ? null : (post.profiles as any)?.avatar_url ?? null,
    // A one-on-one space is named after the client (their full name), so on the PUBLIC card, picture and link preview the business name stands in for it, always.
    groupName: !opts.fullName && (group as { group_kind?: string } | null)?.group_kind === "one_on_one" ? ((org as { name?: string } | null)?.name ?? "Spotlight Coaching") : group?.name ?? "Spotlight Coaching",
    workoutCardBackgroundMode: (org?.workout_card_background_mode as "default_rotation" | "custom" | null) ?? "default_rotation",
    workoutCardBackgroundUrl: org?.workout_card_background_url ?? null,
    preferredShareBackground: authorProfile?.preferred_share_background ?? null,
    broadcastLevel,
    totalVolume: broadcastLevel === "full" ? workoutLog.total_volume ?? 0 : null,
    totalSetsCompleted: broadcastLevel === "full" ? workoutLog.total_sets_completed ?? 0 : null,
    weekStreak,
    totalWorkoutCount,
    habitCompliancePct,
    prCountThisMonth,
    compoundCelebration,
    relativeStrengthMilestones,
    topLifts,
    top5Candidates,
    selectedNames: post.shared_exercise_names ?? top5Candidates.slice(0, 3).map((l) => l.name),
    prList,
    celebratePrs,
    baselinePrs,
    createdAt: post.created_at,
    durationSeconds,
  };
}

export type SharedWorkout = NonNullable<Awaited<ReturnType<typeof getSharedWorkout>>>;
