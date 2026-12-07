import { readHealthAnswers, type HealthRead } from "@/lib/health-answers";
import { isEmailConfigured } from "@/lib/email";
import { mergeLoggedList } from "@/lib/logged-list";
import { hindsightPrs, importedWorkouts, parseRollup } from "@/lib/imported-prs";
import { ProgressStats } from "@/components/coach/progress/progress-stats";
import { TrainingMaxCards } from "@/components/coach/progress/training-max-cards";
import { testedByName, type TestedMaxRow } from "@/lib/tested-max";
import { loadLiftUnit } from "@/lib/lift-unit-server";
import { BodyOverlayChart } from "@/components/coach/progress/body-overlay-chart";
import { LoggedSearch } from "@/components/coach/progress/logged-search";
import { MakePrCountButton } from "@/components/coach/progress/make-pr-count-button";
import { InbodyScansSection } from "@/components/body/inbody-scans-section";
import { coachControlFor } from "@/lib/pr-promotion";
import { dateKeyInZone, type StatEvent } from "@/lib/progress-periods";
import { defaultMetric, planCards, summarizeExercises, type LadderInput } from "@/lib/progress-cards";
import { isSearching, matchesLoggedSearch, namesBySessionFrom, readSearchWords } from "@/lib/logged-search";
import { sorenessShown } from "@/lib/wellness";
import { ClientAssessmentsSection } from "@/components/coach/desktop/client-assessments-section";
import { ViewAsClientLink } from "@/components/coach/desktop/view-as-client-label";
import { ViewAsClientButton } from "@/components/coach/view-as-client-button";
import { SendSignInLinkButton } from "@/components/coach/send-signin-link-button";
import { ClientProfileTabs } from "@/components/coach/desktop/client-profile-tabs";
import { ClientProgramsSection } from "@/components/coach/desktop/client-programs-section";
import { isClientProfileTab, SELF_HIDDEN_TABS } from "@/lib/client-profile-tabs";
import Link from "next/link";
import { BackLink } from "@/components/coach/back-link";
import { MessageClientButton } from "@/components/coach/desktop/message-client-button";
import { prefersAthleteStyleView } from "@/lib/pwa-server";
import { PHONE_SPOTLIGHT } from "@/lib/phone-coach-routes";
import { NoAccess } from "@/components/shared/no-access";
import { calorieSeriesWithStanding } from "@/lib/macro-resolution";
import { fetchStandingHistory } from "@/lib/standing-macros";
import { ClientNutrition } from "@/components/coach/nutrition/client-nutrition";
import { ClientFoodLogOnly } from "@/components/coach/nutrition/client-food-log-only";
import { NutritionHistoryUploader } from "@/components/coach/nutrition/nutrition-history-uploader";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SectionLoading } from "@/components/coach/desktop/section-loading";
import { createServerClient } from "@/lib/supabase/server";
import { CoachDesktopShell } from "@/components/coach/coach-desktop-shell";
import { getActiveAnchor } from "@/lib/active-anchor";
import { AthleteNotesEditor } from "@/components/coach/athlete-notes-editor";
import { SessionCreditsControl } from "@/components/coach/session-credits-control";
import { buildCreditPicture, fetchBookingCounts } from "@/lib/credit-picture";
import { coachCreditSentence } from "@/lib/credit-sentence";
import { currentPackageTotals } from "@/lib/credit-ledger-totals";
import { pageAll } from "@/lib/page-all";
import { AssignSessionsControl } from "@/components/coach/assign-sessions-control";
import { SessionLedgerList } from "@/components/coach/session-ledger-list";
import { ClientSeriesPanel, type SeriesView } from "@/components/coach/client-series-panel";
import { addDaysToKey, dateKeyInZone as todayKeyInZone, getGroupCoachTimezone } from "@/lib/timezone";
import { getViewerDisplayTimezone } from "@/lib/display-timezone-server";
import type { LedgerEntry } from "@/lib/session-ledger";
import { GoalConfirmationControl } from "@/components/coach/goal-confirmation-control";
import { GoalsCard } from "@/components/coach/goals-card";
import { foodLoggedDays } from "@/lib/goals-all-in-one";
import { GOAL_SHEET_COLUMNS, type GoalSheetRow } from "@/lib/goal-sheet";
import type { SubGoalStatus, SubGoalView } from "@/lib/sub-goals";
import { GoalWaitingOnClient } from "@/components/coach/goal-waiting-on-client";
import { GoalProposalForm } from "@/components/athlete/goal-proposal-form";
import { findHelpAnswer } from "@/lib/help-answer";
import { PackageAssignmentControl } from "@/components/coach/package-assignment-control";
import { ClientBillingFacts } from "@/components/coach/client-billing-facts";
import { PrivateFromOrgToggle } from "@/components/coach/private-from-org-toggle";
import { ClientTagAssignmentControl } from "@/components/coach/client-tag-assignment-control";
import { DeleteClientControl } from "@/components/coach/delete-client-control";
import { SetAsideControl } from "@/components/coach/set-aside-control";
import { AddSocialOnlyMembershipControl } from "@/components/coach/add-social-only-membership-control";
import { ClientProgramActions } from "@/components/coach/client-program-actions";
import { OverviewMessageBox } from "@/components/coach/desktop/overview-message-box";
import { ParqFlagNotice } from "@/components/coach/desktop/parq-flag-notice";
import { asDecision, decisionLine } from "@/lib/par-q-outcome";
import { parqNoticeNeeded } from "@/lib/parq-notice";
import { ClientCalendarSection } from "@/components/coach/desktop/client-calendar-section";
import { GuardianConsentStatus, type GuardianStateInfo } from "@/components/coach/guardian-consent-status";
import { AdultConfirmToggle } from "@/components/coach/adult-confirm-toggle";
import { isMinorDob, loadConfirmedAdults } from "@/lib/youth-block";
import { ageBand } from "@/lib/guardian-consent";
import { ClientSignInPanel } from "@/components/coach/client-signin-panel";
import { GetStartedCard } from "@/components/coach/get-started-card";
import { getStartedSteps, HIDE_GET_STARTED_KEY, showGetStarted, SIGN_IN_OPTIONS_ANCHOR } from "@/lib/get-started-checklist";
import { ScrollToHash } from "@/components/shared/scroll-to-hash";
import { ADD_SESSIONS_ANCHOR } from "@/lib/add-sessions-link";
import { GOAL_SHEET_ANCHOR } from "@/lib/goal-review";
import { PaymentHoldControl, PAYMENT_HOLD_ANCHOR } from "@/components/coach/payment-hold-control";
import { ClientNameControl } from "@/components/coach/client-name-control";
import { CorrectClientEmail } from "@/components/coach/correct-client-email";
import { claimStatus, isPlaceholderEmail } from "@/lib/client-claim";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { claimLinkDetail } from "@/lib/invite-state";
import { SettingsGroup } from "@/components/shared/settings-group";
import { InjuryStatusToggle } from "@/components/coach/injury-status-toggle";
import { VideoCheckinRecorder } from "@/components/coach/video-checkin-recorder";
import { ParQAnswersPanel, ParQHiddenNotice } from "@/components/coach/par-q-answers-panel";
import { WaiverStatusLine } from "@/components/coach/waiver-status-line";
import { RosterSection } from "@/components/coach/desktop/roster-section";
import { isUnder13 } from "@/lib/coppa";
import { LoggedWorkoutCard } from "@/components/coach/logged-workout-card";
import { TrendChart } from "@/components/coach/desktop/trend-chart";
import { isHabitDueOn, computeCompliancePct } from "@/lib/habits";
import { computeQuietTier } from "@/lib/quiet-client-tier";
import { isLowReadiness } from "@/lib/wellness";
import { deriveEventWindow, weeksUntilEvent, isWithinTaperWindow, daysUntilEvent } from "@/lib/event-window";
import { currentTaperMultiplier } from "@/lib/endurance-taper";
import { computeStrengthTaperWeek, computeHeavySingleWeight } from "@/lib/strength-meet-taper";
import { MainLiftPicker } from "@/components/coach/main-lift-picker";

export const metadata = { title: "Client profile" };

export default async function AthleteProfilePage(
  props: {
    params: Promise<{ groupId: string; athleteId: string }>;
    searchParams?: Promise<{ tab?: string; month?: string; draft?: string; q?: string; from?: string; to?: string }>;
  }
) {
  const params = await props.params;
  const searchParamsResolved = await props.searchParams;
  const tabParam = searchParamsResolved?.tab;
  const monthParam = searchParamsResolved?.month;
  // The Logged workouts search on Overview (exercise or date, and between two dates).
  const searchWords = readSearchWords(searchParamsResolved);
  // A drafted note (an expiry check-in, a come-back note) opens in the Messages box for the coach to edit; capped.
  const draftParam = (searchParamsResolved?.draft ?? "").slice(0, 600);
  // The conversation is a small box on Overview now. An old ?tab=messages address, or a drafted note, opens it.
  const openMessages = (tabParam as string | undefined) === "messages" || draftParam !== "";
  const requestedTab = isClientProfileTab(tabParam) ? tabParam : "overview";
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // The coach's own profile (their personal space): the same page every client has, without the parts that only make sense for someone else (messages to yourself, billing, set aside, delete).
  const selfView = !!user && params.athleteId === user.id;
  const initialTab = selfView && SELF_HIDDEN_TABS.includes(requestedTab) ? "overview" : requestedTab;
  if (!user) {
    redirect("/login");
  }

  // Phone speed (B9): the client's address on the account is asked for now, alongside wave 1, instead of after it (for anyone but the coach themself it is always needed). It is only
  // used below, once the viewer is known to coach this client; a failure still fails as it did when it was awaited there.
  const signInUserPromise = !selfView ? createServiceRoleClient().auth.admin.getUserById(params.athleteId) : null;
  signInUserPromise?.catch(() => {});

  // Wave 1 — every one of these queries depends only on `params`/
  // `user.id`, not on each other, so they run as one batch instead of
  // 23 sequential round trips. This page had grown to the worst
  // sequential-query count in the whole app (a client profile a coach
  // opens constantly, right before/after logging a session); this is
  // the real fix, same pattern already proven on the Calendar and
  // session-logging pages. `existingPlan` can't join this batch — it's
  // gated on `macrosEnabled`, which itself depends on this batch's own
  // `athleteMembership` result — so it moves to wave 2 below.
  const [
    { data: membership },
    { data: athleteMembership },
    { data: group },
    { data: personalProgram },
    { data: sharedProgramRaw },
    { data: allLogs },
    { data: noteRow },
    { data: creditsRow },
    { data: latestGoalRow },
    { data: sharedPhotoRows },
    { data: intake },
    { data: profileDetails },
    { data: privatePackageRows },
    { data: habitRows },
    { data: weightLogs },
    { data: calorieRows },
    { data: ouraConnection },
    { data: withingsConnection },
    { data: wellnessRows },
    { data: trainingMaxRows },
    { data: latestConfirmedEventGoal },
    { data: injuryStatusRow },
    { data: smsConsentRow },
    latestInviteFirst,
    { data: viewerProfile },
    { data: ledgerRows },
    ledgerAll,
    profileBookingCounts,
    seriesFirst,
    scheduleTimezone,
    displayZone,
    { data: threadRows },
    { data: coachMovementPatterns },
    { data: importedSessions, count: importedTotal },
    { data: rollupRows },
    { data: progressPrefs },
    { data: pinRows },
    { data: intakeRows },
    { data: promotionRows },
    { data: parqAckRow },
    { data: subGoalRows },
    { data: goalSheetRow },
    { data: foodLogRows },
    openAnchor,
  ] = await Promise.all([
    supabase
      .from("group_memberships")
      .select("role")
      .eq("group_id", params.groupId)
      .eq("profile_id", user.id)
      .maybeSingle(),
    supabase
      .from("group_memberships")
      .select(
        "role, joined_at, client_tier, private_from_org, profiles ( id, full_name, avatar_url, claimed_at, timezone )"
      )
      .eq("group_id", params.groupId)
      .eq("profile_id", params.athleteId)
      .maybeSingle(),
    supabase.from("groups").select("name, organization_id, group_kind").eq("id", params.groupId).single(),
    // This client's own personal program wins over the group's shared
    // one — same precedence as lib/todays-workout.ts. Both queries run
    // unconditionally rather than fetching shared only when personal
    // comes back empty — at most one extra, cheap row in the common
    // case, in exchange for removing a real sequential round trip.
    supabase
      .from("programs")
      .select("id, name, training_intent")
      .eq("group_id", params.groupId)
      .eq("athlete_id", params.athleteId)
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("programs")
      .select("id, name, training_intent")
      .eq("group_id", params.groupId)
      .is("athlete_id", null).eq("org_program", false)
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // Stats (total count, volume, PRs) need every logged workout to
    // stay accurate, and the displayed history below is just the first
    // 50 of this same, already-descending-ordered list — one query
    // serves both instead of fetching workout_logs twice.
    supabase
      .from("workout_logs")
      .select(
        "id, session_id, total_volume, total_sets_completed, total_duration_seconds, new_prs, created_at, logged_by_coach, workouts ( title, week_number, day_index )"
      )
      .eq("athlete_id", params.athleteId)
      .eq("group_id", params.groupId)
      .order("created_at", { ascending: false }),
    supabase
      .from("athlete_notes")
      .select("id, body")
      .eq("athlete_id", params.athleteId)
      .eq("group_id", params.groupId)
      .maybeSingle(),
    supabase
      .from("session_credits")
      .select("balance")
      .eq("athlete_id", params.athleteId)
      .eq("group_id", params.groupId)
      .maybeSingle(),
    // Goal-date-aware nutrition/programming — the client always
    // proposes, the coach confirms. Only the most recent goal matters
    // here — an older one is history, shown on the client's own /goal
    // page, not repeated on this profile.
    supabase
      .from("client_goals")
      .select("id, goal_type, custom_label, target_date, priority_note, status, created_by, main_lift_movement_pattern_id, event_type, event_priority, weight_class_flag")
      .eq("athlete_id", params.athleteId)
      .eq("group_id", params.groupId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // Transformation Cards — only the specific photos this athlete has
    // explicitly chosen to share, never the full private journal. RLS
    // already enforces this, this query just matches that same filter.
    supabase
      .from("progress_photos")
      .select("id, storage_path, taken_date")
      .eq("athlete_id", params.athleteId)
      .eq("group_id", params.groupId)
      .eq("shared_with_coach", true)
      .order("taken_date", { ascending: false }),
    // The form row (whether it is done, the birthdate, the signed name) and, in the same wave, the answers through the database's health_answers door (null when this viewer may not read them).
    (async () => {
      const rowRequest = supabase.from("client_intake").select("date_of_birth, waiver_accepted, waiver_signed_name, completed_at").eq("athlete_id", params.athleteId).maybeSingle();
      const answersRequest = readHealthAnswers(supabase, params.athleteId);
      const row = await rowRequest;
      const answers = await answersRequest;
      return { data: row.data ? { ...row.data, health: answers } : row.data, error: row.error };
    })(),
    // Self-reported by the athlete in their own Settings — RLS already
    // scopes this to "self or a coach who actually coaches them."
    supabase
      .from("athlete_profile_details")
      .select(
        "bio, birthday, phone, emergency_contact_name, emergency_contact_phone, height_cm, biological_sex, body_fat_pct"
      )
      .eq("athlete_id", params.athleteId)
      .maybeSingle(),
    // Published packages need no assignment — every client already
    // sees them — so only private ones are relevant to assign here.
    supabase
      .from("coach_packages")
      .select("id, name, sessions_per_week, rate_cents, sessions_granted")
      .eq("group_id", params.groupId)
      .eq("is_active", true)
      .eq("is_public", false)
      .order("sessions_per_week", { ascending: true }),
    supabase
      .from("client_habits")
      .select("id, title, weekdays")
      .eq("athlete_id", params.athleteId)
      .eq("group_id", params.groupId)
      .eq("active", true),
    supabase
      .from("body_weight_logs")
      .select("id, logged_date, weight")
      .eq("athlete_id", params.athleteId)
      .eq("group_id", params.groupId)
      .order("logged_date", { ascending: false })
      .limit(1000),
    // Coach-set calorie targets over time (the target; what the client logged to eat is client_daily_intake below).
    supabase
      .from("daily_macros")
      .select("log_date, calories")
      .eq("athlete_id", params.athleteId)
      .eq("group_id", params.groupId)
      .not("calories", "is", null)
      .order("log_date", { ascending: true }),
    supabase
      .from("wearable_connections")
      .select("id")
      .eq("profile_id", params.athleteId)
      .eq("provider", "oura")
      .maybeSingle(),
    supabase
      .from("wearable_connections")
      .select("id")
      .eq("profile_id", params.athleteId)
      .eq("provider", "withings")
      .maybeSingle(),
    supabase
      .from("wellness_checkins")
      .select("log_date, sleep_quality, soreness, energy")
      .eq("athlete_id", params.athleteId)
      .eq("group_id", params.groupId)
      .gte("log_date", (() => {
        const d = new Date();
        d.setDate(d.getDate() - 30);
        return d.toISOString().slice(0, 10);
      })())
      .order("log_date", { ascending: true }),
    // AI Program Builder methodology grounding — real, persisted
    // training maxes, auto-estimated from logged sets. Read-only here.
    supabase
      .from("athlete_training_maxes")
      .select("exercise_name, estimated_max, updated_at")
      .eq("athlete_id", params.athleteId)
      .order("updated_at", { ascending: false }),
    // Peaking & Tapering — the shared event_window object, read here
    // just to surface a real "you're in taper" notice.
    supabase
      .from("client_goals")
      .select(
        "id, status, target_date, event_type, event_expected_duration_minutes, event_priority, weight_class_flag, goal_type, main_lift_movement_pattern_id"
      )
      .eq("athlete_id", params.athleteId)
      .eq("group_id", params.groupId)
      .eq("status", "confirmed")
      .not("target_date", "is", null)
      .not("event_type", "is", null)
      .order("confirmed_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // coach_em_up_finley_funston_transcript.md — real client-safety gap:
    // a manually-set "currently injured" flag that floors the nutrition
    // check-in engine's calorie target at maintenance, overriding any
    // active deficit phase.
    supabase
      .from("athlete_injury_status")
      .select("is_injured, surplus_pct, marked_at")
      .eq("athlete_id", params.athleteId)
      .maybeSingle(),
    // The client's own text-message consent (they set it in their
    // Settings; RLS lets their coach read it). Shown so the coach knows
    // what a text would actually reach before relying on it.
    supabase
      .from("athlete_sms_consent")
      .select("appointments, announcements, opted_out_at")
      .eq("athlete_id", params.athleteId)
      .maybeSingle(),
    // The latest sign-in link for a client who has not signed in (ignored below once they have). revoked_at comes from a later
    // database update: if that select errors it is retried without it below.
    supabase
      .from("client_invites")
      .select("created_at, expires_at, used_at, revoked_at")
      .eq("athlete_id", params.athleteId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // The coach's own first name signs the text message they send the client.
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
    // The session ledger (migration 0246). Until it exists the select errors and the list is simply empty.
    supabase
      .from("session_credit_ledger")
      .select("id, kind, amount, balance_after, note, created_at")
      .eq("athlete_id", params.athleteId)
      .eq("group_id", params.groupId)
      .order("created_at", { ascending: false })
      .limit(40),
    // The current package comes from the whole history, oldest first (the list above shows only the latest).
    pageAll((from, to) =>
      supabase.from("session_credit_ledger").select("id, kind, amount, balance_after, booking_id").eq("athlete_id", params.athleteId).eq("group_id", params.groupId).order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, to)
    ),
    fetchBookingCounts(supabase, { athleteId: params.athleteId, groupId: params.groupId }),
    // Weekly schedules for this client (recurring_booking_series, 0210 + 0259). If the newer columns are not there yet this errors
    // and is retried with the original columns below.
    supabase
      .from("recurring_booking_series")
      .select("id, mode, status, weekday, start_time, duration_minutes, occurrences_total")
      .eq("athlete_id", params.athleteId)
      .eq("group_id", params.groupId)
      .order("created_at", { ascending: false })
      .limit(20),
    getGroupCoachTimezone(supabase, params.groupId),
    getViewerDisplayTimezone(supabase, user.id),
    // What the client said they need the most help with: found in the real conversation, never stored separately and never shown to the client.
    supabase
      .from("direct_messages")
      .select("id, sender_id, recipient_id, body, created_at, read_at")
      .eq("group_id", params.groupId)
      .or(`and(sender_id.eq.${user.id},recipient_id.eq.${params.athleteId}),and(sender_id.eq.${params.athleteId},recipient_id.eq.${user.id})`)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase.from("movement_patterns").select("id, name, movement_pattern_exercises ( exercise_name, tier )").eq("created_by", user.id).order("name"),
    // Imported past history (the History page's uploads) is plain history: listed with the logged workouts, marked Imported. It has no workout_logs row, so it never counts in the Workouts, Volume or PRs numbers.
    supabase
      .from("athlete_sessions")
      .select("id, started_at, session_exercises(count)", { count: "exact" })
      .eq("athlete_id", params.athleteId)
      .eq("group_id", params.groupId)
      .eq("is_historical", true)
      .eq("status", "completed")
      .order("started_at", { ascending: false })
      .limit(300),
    // Every counted set, rolled up to one row per workout and exercise (an unclear imported point is never in it): imported history counts in the totals and records below.
    supabase.rpc("client_exercise_rollup", { p_athlete: params.athleteId, p_group: params.groupId }),
    // This coach's own Progress choices (cards or list, weight or volume), kept on their account, and the exercises they pinned for this client.
    supabase.from("coach_progress_prefs").select("view_mode, metric").eq("coach_id", user.id).maybeSingle(),
    supabase.from("client_progress_pins").select("exercise_name, pinned_at").eq("coach_id", user.id).eq("athlete_id", params.athleteId).eq("group_id", params.groupId).order("pinned_at", { ascending: true }),
    // What the client logged to eat, a total for each day (skipped meals and entries without calories left out).
    supabase.rpc("client_daily_intake", { p_athlete: params.athleteId, p_group: params.groupId }),
    // The records this coach asked the client to count as real ones (private to the coach who asked).
    supabase.from("pr_promotions").select("session_id, exercise_name, status, answered_at").eq("athlete_id", params.athleteId).eq("group_id", params.groupId).eq("requested_by", user.id),
    // What this coach has acknowledged of the client's health screening: the number of flagged answers they had seen (athlete_injury_flag_acknowledgements.flagged_count).
    supabase.from("athlete_injury_flag_acknowledgements").select("flagged_count, decision, acknowledged_at").eq("coach_id", user.id).eq("athlete_id", params.athleteId).maybeSingle(),
    // Smaller goals under this client's goal (both sides see them).
    selfView
      ? Promise.resolve({ data: [] as any[] })
      : supabase.from("client_sub_goals").select("id, title, target_date, proposed_by, status").eq("athlete_id", params.athleteId).eq("group_id", params.groupId).order("created_at", { ascending: true }),
    // Their goal sheet (Ron, Nov 2): the coach reads it, fills it in with them, or sends it.
    selfView
      ? Promise.resolve({ data: null })
      : supabase.from("client_goal_sheets").select(GOAL_SHEET_COLUMNS).eq("athlete_id", params.athleteId).eq("group_id", params.groupId).maybeSingle(),
    // The days the client logged food lately ("Food logged: X/7 days"): a little more than a week, so the client's own last 7 days are inside it whatever their time zone.
    supabase.from("food_log_entries").select("log_date, status, food_source").eq("athlete_id", params.athleteId).eq("group_id", params.groupId).gte("log_date", addDaysToKey(new Date().toISOString().slice(0, 10), -8)).limit(2000),
    // The coach's own profile lives in their personal space, which is in no organization: the page around it is the normal coach page of the organization they have open.
    selfView ? getActiveAnchor(supabase, user.id) : Promise.resolve(null),
  ]);

  if (membership?.role !== "coach") {
    return (
      <NoAccess>Only coaches can view client profiles.</NoAccess>
    );
  }

  if (!athleteMembership) {
    return (
      <NoAccess>This client isn&apos;t in this group.</NoAccess>
    );
  }

  const profile = athleteMembership.profiles as any;

  // A client the coach created before they ever signed in: the sign-in
  // checklist (and whether an invite link already exists) shows on top.
  // revoked_at comes from a later database update; without it the "cancelled" state just can't be told
  // apart from "used".
  const fetchLatestInvite = async (columns: string) =>
    profile?.claimed_at
      ? { data: null, error: null }
      : await supabase
          .from("client_invites")
          .select(columns)
          .eq("athlete_id", params.athleteId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
  let latestInviteResult: { data: unknown; error: unknown } = profile?.claimed_at ? { data: null, error: null } : latestInviteFirst;
  if (latestInviteResult.error) latestInviteResult = await fetchLatestInvite("created_at, expires_at, used_at");
  const latestInviteRow = latestInviteResult.data as unknown as {
    created_at: string;
    expires_at: string;
    used_at: string | null;
    revoked_at?: string | null;
  } | null;
  const signInDetail = claimLinkDetail({
    claimedAt: profile?.claimed_at ?? null,
    latestInvite: latestInviteRow
      ? {
          createdAt: latestInviteRow.created_at,
          expiresAt: latestInviteRow.expires_at,
          usedAt: latestInviteRow.used_at,
          revokedAt: latestInviteRow.revoked_at ?? null,
        }
      : null,
  });
  const signInStatus = claimStatus({
    claimedAt: profile?.claimed_at ?? null,
    latestInvite: latestInviteRow
      ? { expiresAt: latestInviteRow.expires_at, usedAt: latestInviteRow.used_at, revokedAt: latestInviteRow.revoked_at ?? null }
      : null,
  });
  const coachFirstName = (viewerProfile?.full_name ?? "").split(" ")[0] || null;
  // The client's address on the account: shown to the coach for a client who has signed in too (so they can see what is on file before correcting it), and used to email a not-yet-signed-in client their link.
  let signInEmailOnFile: string | null = null;
  // Only a CLIENT's address: a co-coach opened on this page is not shown theirs (a coach's email is for an organization owner or admin, on the Coaches page; Dec 5 audit).
  if ((signInStatus !== "active" || !selfView) && (selfView || athleteMembership.role === "athlete")) {
    const { data: signInTarget } = await (signInUserPromise ?? createServiceRoleClient().auth.admin.getUserById(params.athleteId));
    const signInEmail = signInTarget?.user?.email ?? null;
    signInEmailOnFile = signInEmail && !isPlaceholderEmail(signInEmail) ? signInEmail : null;
  }
  // Same gate used everywhere else this tier's feature set is hidden —
  // group-tier clients don't get macro/meal-plan programming at all.
  const macrosEnabled = athleteMembership.client_tier !== "group";

  // A one-on-one space has no shared program: a program with no client on it is the coach's template, not what this client follows.
  const sharedProgram = personalProgram || group?.group_kind === "one_on_one" ? null : sharedProgramRaw;
  const activeProgram = personalProgram ?? sharedProgram;
  const isMinor = !!intake?.date_of_birth && isUnder13(intake.date_of_birth, new Date());
  // 13 to 17: a parent or guardian's permission (Release V1) stands between the client and the app.
  const isTeen = !!intake?.date_of_birth && ageBand(intake.date_of_birth) === "teen";
  const todayKeyForWave2 = new Date().toISOString().slice(0, 10);
  // A strength-meet goal with a linked main-lift movement pattern (used by the taper notice below).
  const isStrengthMeetGoal = latestConfirmedEventGoal?.goal_type === "powerbuilding_strongman";
  const mainLiftPatternId = isStrengthMeetGoal
    ? (latestConfirmedEventGoal?.main_lift_movement_pattern_id as string | null) ?? null
    : null;

  // Wave 2 — each of these depends on a wave-1 result (or a pure JS
  // value derived from one), but not on each other, so they run as one
  // more batch instead of ~8 more sequential round trips.
  const [
    { data: activeProgramSchedule },
    { data: guardianStateRow },
    { data: assignmentRows },
    { data: habitLogRows },
    signedPhotoResults,
    { data: wearableMetrics },
    { data: withingsMetrics },
    { data: orgClientTagRows },
    { data: clientTagAssignmentRows },
    standingHistory,
    { data: mainLiftExerciseRows },
    seriesReads,
    testedRead,
    coachLiftUnit,
  ] = await Promise.all([
    activeProgram
      ? supabase.from("programs").select("training_days").eq("id", activeProgram.id).maybeSingle()
      : Promise.resolve({ data: null }),
    isTeen ? supabase.rpc("guardian_consent_state", { p_athlete: params.athleteId }) : Promise.resolve({ data: null }),
    supabase
      .from("package_assignments")
      .select("coach_package_id")
      .eq("athlete_id", params.athleteId)
      .in("coach_package_id", (privatePackageRows ?? []).map((p) => p.id)),
    supabase
      .from("habit_logs")
      .select("habit_id, log_date, completed_at")
      .in("habit_id", (habitRows ?? []).map((h) => h.id))
      .gte(
        "log_date",
        (() => {
          const d = new Date();
          d.setDate(d.getDate() - 6);
          return d.toISOString().slice(0, 10);
        })()
      )
      .lte("log_date", todayKeyForWave2),
    Promise.all(
      (sharedPhotoRows ?? []).map(async (p) => {
        const { data: signed } = await supabase.storage
          .from("progress-photos")
          .createSignedUrl(p.storage_path, 3600);
        return { id: p.id, takenDate: p.taken_date, signedUrl: signed?.signedUrl ?? null };
      })
    ),
    ouraConnection
      ? supabase
          .from("wearable_daily_metrics")
          .select("metric_date, metric_type, value")
          .eq("connection_id", ouraConnection.id)
          .gte(
            "metric_date",
            (() => {
              const d = new Date();
              d.setDate(d.getDate() - 30);
              return d.toISOString().slice(0, 10);
            })()
          )
      : Promise.resolve({ data: null }),
    withingsConnection
      ? supabase
          .from("wearable_daily_metrics")
          .select("metric_date, value")
          .eq("connection_id", withingsConnection.id)
          .eq("metric_type", "weight")
          .gte(
            "metric_date",
            (() => {
              const d = new Date();
              d.setDate(d.getDate() - 30);
              return d.toISOString().slice(0, 10);
            })()
          )
      : Promise.resolve({ data: null }),
    // organizational_only_group_kind_idea_sept16.md — every tag defined
    // for this group's own organization, for the assignment control
    // below. No org at all (a group not part of any organization) just
    // means no tags to offer, not an error.
    group?.organization_id
      ? supabase.from("client_tags").select("id, name").eq("organization_id", group.organization_id).order("name")
      : Promise.resolve({ data: null }),
    supabase.from("client_tag_assignments").select("tag_id").eq("athlete_id", params.athleteId),
    macrosEnabled ? fetchStandingHistory(supabase, params.athleteId, params.groupId) : Promise.resolve([]),
    mainLiftPatternId
      ? supabase
          .from("movement_pattern_exercises")
          .select("exercise_name")
          .eq("movement_pattern_id", mainLiftPatternId)
          .eq("tier", "A")
          .order("exercise_name")
          .limit(1)
      : Promise.resolve({ data: null }),
    // What is still booked ahead for each weekly schedule. If the newer columns were not there yet the first select errored and is retried here with the original columns.
    (async () => {
      let seriesResult = seriesFirst;
      if (seriesResult.error) {
        seriesResult = (await supabase
          .from("recurring_booking_series")
          .select("id, status, weekday, start_time, duration_minutes, occurrences_total")
          .eq("athlete_id", params.athleteId)
          .eq("group_id", params.groupId)
          .order("created_at", { ascending: false })
          .limit(20)) as unknown as typeof seriesResult;
      }
      const rows = (seriesResult.data ?? []) as unknown as {
        id: string;
        mode?: string;
        status: string;
        weekday: number;
        start_time: string;
        duration_minutes: number;
        occurrences_total: number | null;
      }[];
      if (rows.length === 0) return { rows, upcomingRows: [] as unknown[], frozenRows: [] as unknown[] };
      // The day a frozen schedule starts again (0297) is read apart from the main query so the page works before that update is applied.
      const [{ data: upcomingRows }, { data: frozenRows }] = await Promise.all([
        supabase
          .from("bookings")
          .select("id, recurring_series_id, start_at")
          .in("recurring_series_id", rows.map((r) => r.id))
          .eq("status", "confirmed")
          .gt("start_at", new Date().toISOString())
          .order("start_at", { ascending: true })
          .limit(400),
        supabase.from("recurring_booking_series").select("id, frozen_until").in("id", rows.map((r) => r.id)),
      ]);
      return { rows, upcomingRows: (upcomingRows ?? []) as unknown[], frozenRows: (frozenRows ?? []) as unknown[] };
    })(),
    // Tested maxes the coach typed and locked (wave 2 T2): read on their own, so a database without them yet still shows the estimates.
    supabase.from("athlete_training_maxes").select("exercise_name, estimated_max, locked, tested_at").eq("athlete_id", params.athleteId).eq("locked", true),
    // the coach's own unit, for typing and reading a tested max
    loadLiftUnit(supabase, user.id),
  ]);
  // The database's answer leaves out a coach's tick when a parent or guardian's signature stands. The card needs it, to say that unticking would not stop the client (only Cancel does).
  // Read only when the database answered this coach above (a coach of a live group where the client trains): the tick table is server-only.
  let guardianInfo = (guardianStateRow as GuardianStateInfo | null) ?? null;
  if (!selfView && guardianInfo?.state === "signed" && guardianInfo.signed_at && !guardianInfo.coach_confirmed) {
    const admin = createServiceRoleClient();
    const { data: tick } = await admin.from("guardian_coach_confirmations").select("confirmed_at, confirmed_by").eq("athlete_id", params.athleteId).maybeSingle();
    if (tick) {
      const t = tick as { confirmed_at: string; confirmed_by: string | null };
      const { data: ticker } = t.confirmed_by ? await admin.from("profiles").select("full_name").eq("id", t.confirmed_by).maybeSingle() : { data: null };
      guardianInfo = { ...guardianInfo, coach_confirmed: true, confirmed_at: t.confirmed_at, confirmed_by_name: (ticker as { full_name?: string | null } | null)?.full_name ?? null };
    }
  }
  // A teen not yet let in (no signed permission and no coach tick): the checkbox is shown first, above the tabs.
  const guardianWaiting = isTeen && !!guardianInfo && guardianInfo.state !== "signed";

  const sharedPhotos = signedPhotoResults;
  const subGoals: SubGoalView[] = ((subGoalRows ?? []) as any[]).map((r: any) => ({ id: r.id as string, title: r.title as string, targetDate: (r.target_date as string | null) ?? null, proposedBy: r.proposed_by as string, status: r.status as SubGoalStatus }));
  // The answers are read through the database's health_answers door (migration 0399): the client, their coach and an owner or admin the owner has granted get them; anyone else gets null and sees only whether
  // the form is done.
  const health: HealthRead = (intake as { health?: HealthRead } | null)?.health ?? { kind: "none" };
  const parQAnswers = health.kind === "ok" ? health.answers : [];
  // The form exists but this viewer may not read the answers (an owner or admin without the owner's say-so): they see only whether it is done.
  const answersHidden = !!intake && health.kind === "none";
  // A failed read is said out loud, never shown as "no health screening answers on file".
  const answersFailed = health.kind === "error";
  const parQFlaggedCount = parQAnswers.filter((a) => a.answer).length;
  // The health screening line on Overview: only while there are more flagged answers than this coach has acknowledged.
  const parqNotice = !selfView && parqNoticeNeeded(parQFlaggedCount, (parqAckRow as { flagged_count?: number | null } | null)?.flagged_count);
  // The small message box: the latest messages the page already read (nothing is marked read by loading them) and how many from the client are still unread.
  const messageRows = (threadRows ?? []) as { id: string; sender_id: string; recipient_id: string; body: string; created_at: string; read_at: string | null }[];
  const messagePreview = messageRows.slice(0, 4).reverse().map((m) => ({ id: m.id, sender_id: m.sender_id, body: m.body, created_at: m.created_at }));
  const unreadMessages = messageRows.filter((m) => m.sender_id === params.athleteId && m.read_at == null).length;
  // "18 or older (no birthday on file)" (step 230): for the coach only, while no birthday is on file (and no profile birthday says under 18, which would decide instead).
  const showAdultConfirm = !selfView && !intake?.date_of_birth && !(profileDetails?.birthday && isMinorDob(profileDetails.birthday));
  const adultConfirmed = showAdultConfirm ? (await loadConfirmedAdults(supabase, [params.athleteId])).has(params.athleteId) : false;
  const hasAboutInfo = !!(
    profileDetails?.bio ||
    profileDetails?.birthday ||
    profileDetails?.phone ||
    profileDetails?.emergency_contact_name
  );
  const assignedPackageIds = (assignmentRows ?? []).map((a) => a.coach_package_id);

  // Logged workouts, plus imported history (which has no workout log). A record in imported history is found in hindsight, in date order, and is never celebrated or announced.
  const rollup = parseRollup(rollupRows);
  const importedList = importedWorkouts(rollup);
  const statEvents: StatEvent[] = [
    ...(allLogs ?? []).map((l) => ({ date: dateKeyInZone(l.created_at as string, displayZone), volume: (l.total_volume as number | null) ?? 0 })),
    ...importedList.map((w) => ({ date: dateKeyInZone(w.at, displayZone), volume: w.volume })),
  ];

  const prEntries: { exerciseName: string; date: string; sessionId?: string }[] = [];
  for (const log of allLogs ?? []) {
    for (const name of log.new_prs ?? []) {
      prEntries.push({ exerciseName: name, date: log.created_at });
    }
  }
  for (const pr of hindsightPrs(rollup)) prEntries.push({ exerciseName: pr.exerciseName, date: pr.date, sessionId: pr.sessionId });
  prEntries.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const prDateKeys = prEntries.map((p) => dateKeyInZone(p.date, displayZone));
  const progressToday = dateKeyInZone(new Date().toISOString(), displayZone);

  const RECENT_LOGS_LIMIT = 50;
  const namesBySession = namesBySessionFrom(rollup.map((r) => ({ sessionId: r.sessionId, exerciseName: r.exerciseName })));
  const searching = isSearching(searchWords);
  const logsForList = (allLogs ?? []).filter((l: any) => matchesLoggedSearch({ sessionId: l.session_id as string, dateKey: dateKeyInZone(l.created_at as string, displayZone) }, namesBySession, searchWords));
  // An imported workout the client agreed to count has a workout log now: it is listed once, as that log.
  const loggedSessionIds = new Set((allLogs ?? []).map((l: any) => l.session_id as string));
  const promotedAmongImported = (importedSessions ?? []).filter((x: any) => loggedSessionIds.has(x.id as string)).length;
  const importedForList = (importedSessions ?? []).filter((x: any) => !loggedSessionIds.has(x.id as string)).filter((x: any) => matchesLoggedSearch({ sessionId: x.id as string, dateKey: dateKeyInZone(x.started_at as string, displayZone) }, namesBySession, searchWords));
  const loggedList = mergeLoggedList<any>(
    logsForList as any[],
    importedForList.map((x: any) => ({ id: x.id as string, started_at: x.started_at as string, exercises: (x.session_exercises?.[0]?.count as number | undefined) ?? 0 })),
    RECENT_LOGS_LIMIT
  );
  const loggedListTotal = logsForList.length + (searching ? importedForList.length : Math.max(0, (importedTotal ?? importedSessions?.length ?? 0) - promotedAmongImported));

  // The Progress cards: pinned first, then the big five by most logged, then the rest (lib/progress-cards.ts).
  const ladders: LadderInput[] = ((coachMovementPatterns ?? []) as any[]).map((p) => ({
    patternName: p.name as string,
    exercises: ((p.movement_pattern_exercises ?? []) as any[]).map((e) => ({ name: e.exercise_name as string, tier: (e.tier as "A" | "B" | "C" | null) ?? null })),
  }));
  const pinnedNames = (pinRows ?? []).map((p: any) => p.exercise_name as string);
  const cardPlan = planCards(summarizeExercises(rollup), ladders, pinnedNames);
  const maxByName = new Map((trainingMaxRows ?? []).map((r: any) => [String(r.exercise_name).trim().toLowerCase(), r.estimated_max as number]));
  const trainingIntent = ((personalProgram ?? sharedProgramRaw) as { training_intent?: string | null } | null)?.training_intent ?? null;
  const cardMetric = defaultMetric(trainingIntent, ((progressPrefs?.metric as "weight" | "volume" | null | undefined) ?? null));
  const testedMaxes = testedByName(testedRead.error ? [] : (testedRead.data as TestedMaxRow[]));
  const cardNames = new Set(cardPlan.cards.map((c) => c.name.trim().toLowerCase()));
  const testedOnly = [...testedMaxes.entries()].filter(([key]) => !cardNames.has(key)).map(([, t]) => t);
  const cardData = cardPlan.cards.map((c) => ({
    name: c.name,
    sessions: c.sessions,
    // the estimate is worked out from every counted set (imported history included), the same sets the stored training max is built from
    bestE1rm: c.bestE1rm ?? maxByName.get(c.name.trim().toLowerCase()) ?? null,
    bestWeight: c.bestWeight,
    weightSeries: c.weightSeries,
    volumeSeries: c.volumeSeries,
    pinned: pinnedNames.some((n) => n.trim().toLowerCase() === c.name.trim().toLowerCase()),
    tested: testedMaxes.get(c.name.trim().toLowerCase()) ?? null,
  }));
  const overlayWeight = (weightLogs ?? []).map((w: any) => ({ date: w.logged_date as string, value: Number(w.weight) })).sort((a, b) => a.date.localeCompare(b.date));
  const overlayIntake = (intakeRows ?? []).map((r: any) => ({ date: String(r.log_date), value: Number(r.calories) }));

  // Last-7-days habit compliance, and the days the client logged food (Goals all in one, Nov 23: this used to count "days with a macro target set", from before
  // clients logged what they ate).
  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
  const todayKey = new Date().toISOString().slice(0, 10);
  const last7Dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(sevenDaysAgo);
    d.setDate(d.getDate() + i);
    return d;
  });

  const activeHabits = habitRows ?? [];

  const completedSet = new Set(
    (habitLogRows ?? []).filter((l) => l.completed_at).map((l) => `${l.habit_id}:${l.log_date}`)
  );

  const habitCompliance = activeHabits.map((h) => {
    const dueDates = last7Dates.filter((d) => isHabitDueOn(h.weekdays, d));
    const completed = dueDates.filter((d) =>
      completedSet.has(`${h.id}:${d.toISOString().slice(0, 10)}`)
    ).length;
    return { title: h.title, completed, due: dueDates.length };
  });
  const totalHabitsDue = habitCompliance.reduce((sum, h) => sum + h.due, 0);
  const totalHabitsCompleted = habitCompliance.reduce((sum, h) => sum + h.completed, 0);

  // Coach-set calorie targets over time (the target; the client's logged intake is overlayIntake above). Reads clean because daily_macros is one row per real calendar
  // day (upserted, never duplicated) — clearing a day via the new "Clear
  // this day" control removes it here too, so a coach testing numbers
  // doesn't leave a fake point behind.
  const calorieTrend = calorieSeriesWithStanding(
    (calorieRows ?? []).map((r) => ({ date: r.log_date as string, value: r.calories as number })),
    standingHistory,
    "0000-01-01",
    todayKey
  );
  // "Food logged: X/7 days": days among the client's own last 7 (their time zone, else the business's) they logged food (not skipped, not imported history: lib/food-log-adherence.ts).
  const clientZone = ((profile?.timezone as string | null | undefined) ?? "").trim() || scheduleTimezone;
  const foodLoggedCount = foodLoggedDays((foodLogRows ?? []) as { log_date: string; status: string | null; food_source: string | null }[], todayKeyInZone(clientZone));

  const thirtyDaysAgoKey = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  })();

  const stepsTrend = (wearableMetrics ?? [])
    .filter((m) => m.metric_type === "steps")
    .map((m) => ({ date: m.metric_date, value: m.value }));
  const sleepScoreTrend = (wearableMetrics ?? [])
    .filter((m) => m.metric_type === "sleep_score")
    .map((m) => ({ date: m.metric_date, value: m.value }));

  const withingsWeightTrend = (withingsMetrics ?? []).map((m) => ({ date: m.metric_date, value: m.value }));

  const eventWindow = latestConfirmedEventGoal
    ? deriveEventWindow({
        status: latestConfirmedEventGoal.status,
        targetDate: latestConfirmedEventGoal.target_date,
        eventType: latestConfirmedEventGoal.event_type,
        eventExpectedDurationMinutes: latestConfirmedEventGoal.event_expected_duration_minutes,
        eventPriority: latestConfirmedEventGoal.event_priority as "A" | "B" | "C" | null,
        weightClassFlag: latestConfirmedEventGoal.weight_class_flag,
      })
    : null;
  const ENDURANCE_TAPER_WEEKS = 2;
  const todayDate = new Date();
  const weeksOut = eventWindow ? weeksUntilEvent(eventWindow, todayDate) : null;
  const inTaperWindow = eventWindow ? isWithinTaperWindow(eventWindow, todayDate, ENDURANCE_TAPER_WEEKS) : false;
  const taperMultiplier =
    eventWindow && weeksOut !== null ? currentTaperMultiplier(weeksOut, ENDURANCE_TAPER_WEEKS) : null;

  // Strength Meet Week Taper — the structural analog of the above, for
  // a powerbuilding/strongman goal with a linked main-lift movement
  // pattern. Only ever computed for that specific goal_type; an
  // endurance_event goal never reaches this branch, same as above never
  // reaching an endurance number for a strength goal.
  const strengthTaperWeek =
    isStrengthMeetGoal && eventWindow
      ? computeStrengthTaperWeek(daysUntilEvent(eventWindow, todayDate))
      : null;
  const mainLiftExerciseName = (mainLiftExerciseRows ?? [])[0]?.exercise_name as string | undefined;
  const mainLiftTrainingMax = mainLiftExerciseName
    ? (trainingMaxRows ?? []).find((r) => r.exercise_name === mainLiftExerciseName)?.estimated_max
    : undefined;
  const heavySingleWeight =
    strengthTaperWeek?.heavySinglePct != null && mainLiftTrainingMax != null
      ? computeHeavySingleWeight(mainLiftTrainingMax, strengthTaperWeek.heavySinglePct)
      : null;

  const sleepQualityTrend = (wellnessRows ?? []).map((r) => ({ date: r.log_date, value: r.sleep_quality }));
  // Shown the way the check-in asks it: 1 = Fresh ... 5 = Very sore (stored the other way round, so it is flipped here).
  const sorenessTrend = (wellnessRows ?? []).map((r) => ({ date: r.log_date, value: sorenessShown(r.soreness) }));
  const energyTrend = (wellnessRows ?? []).map((r) => ({ date: r.log_date, value: r.energy }));

  // The plain sentence about where their sessions stand: totals from the whole history (the list shows only the latest), booked and waiting-to-mark from the calendar.
  const profileCounts = profileBookingCounts.get(`${params.athleteId}:${params.groupId}`);
  const ledgerSums = currentPackageTotals(ledgerAll.rows as { kind: string; amount: number; balance_after: number | null; booking_id: string | null }[], { prepaidAhead: profileCounts?.prepaidAhead ?? 0 });
  // The same sentence in Billing and on the calendar tab.
  const sessionsSentence = coachCreditSentence(
    buildCreditPicture({
      balance: creditsRow?.balance ?? 0,
      booked: profileCounts?.booked ?? 0,
      toMark: profileCounts?.toMark ?? 0,
      bought: ledgerAll.failed ? null : ledgerSums.bought,
      done: ledgerAll.failed ? null : ledgerSums.done,
      carriedOver: ledgerAll.failed ? null : ledgerSums.carriedOver,
    }),
    profile?.full_name ?? "This client"
  );
  // "Get <Name> started": each step from what is really there (lib/get-started-checklist.ts).
  const getStarted = getStartedSteps(
    {
      hasProgram: !!activeProgram,
      hasSessions: (creditsRow?.balance ?? 0) > 0 || (!ledgerAll.failed && (ledgerSums.bought ?? 0) > 0) || assignedPackageIds.length > 0,
      onCalendar: (profileCounts?.booked ?? 0) > 0,
      signInSent: signInStatus === "active" || !!latestInviteRow,
    },
    params.groupId,
    params.athleteId
  );
  const getStartedShown = showGetStarted({
    selfView,
    loggedWorkouts: allLogs?.length ?? 0,
    hiddenForAll: user.user_metadata?.[HIDE_GET_STARTED_KEY] === true,
    steps: getStarted,
  });
  const ledgerEntries: LedgerEntry[] = (ledgerRows ?? []).map((r) => ({
    id: r.id as string,
    kind: r.kind as LedgerEntry["kind"],
    amount: r.amount as number,
    balanceAfter: r.balance_after as number,
    note: (r.note as string | null) ?? null,
    createdAt: r.created_at as string,
  }));

  // What is still booked ahead for each weekly schedule (read in wave 2).
  const seriesRows = seriesReads.rows;
  const upcomingBySeries = new Map<string, { bookingId: string; startIso: string }[]>();
  const frozenUntilById = new Map<string, string | null>();
  for (const f of seriesReads.frozenRows as { id: string; frozen_until: string | null }[]) frozenUntilById.set(f.id, f.frozen_until ?? null);
  for (const b of seriesReads.upcomingRows as { id: string; recurring_series_id: string; start_at: string }[]) {
    const list = upcomingBySeries.get(b.recurring_series_id) ?? [];
    list.push({ bookingId: b.id, startIso: b.start_at });
    upcomingBySeries.set(b.recurring_series_id, list);
  }
  const scheduleViews: SeriesView[] = seriesRows.map((r) => ({
    frozenUntil: frozenUntilById.get(r.id) ?? null,
    id: r.id,
    mode: r.mode === "ongoing" ? "ongoing" : "fixed",
    status: r.status as SeriesView["status"],
    weekday: r.weekday,
    startTime: String(r.start_time).slice(0, 5),
    durationMinutes: r.duration_minutes,
    occurrencesTotal: r.occurrences_total,
    upcoming: upcomingBySeries.get(r.id) ?? [],
  }));
  // What the client said they need the most help with: found in the real conversation (the question the coach sent and the client's first reply), never
  // stored separately and never shown to the client. Soft: if the lookup fails nothing is shown.
  const helpAnswer = findHelpAnswer(
    ((threadRows ?? []) as { sender_id: string; body: string; created_at: string }[]).map((r) => ({ senderId: r.sender_id, body: r.body, createdAt: r.created_at })),
    user.id,
    params.athleteId
  );
  const initials = (profile?.full_name ?? "?")
    .split(" ")
    .map((p: string) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  // Single-athlete flag banner — same signals/priority as Home's hero
  // (readiness > quiet tier > habits), scoped to just this one client.
  const todaysWellnessRow = (wellnessRows ?? []).find((r) => r.log_date === todayKey);
  const lastLoggedAt = allLogs?.[0]?.created_at ?? null;
  const quietTier = computeQuietTier({
    lastLoggedAt: lastLoggedAt ? new Date(lastLoggedAt) : null,
    now: new Date(),
    trainingDays: activeProgramSchedule?.training_days ?? null,
  });
  const habitCompliancePct = computeCompliancePct(totalHabitsCompleted, totalHabitsDue);

  let profileFlag: string | null = null;
  if (
    todaysWellnessRow &&
    isLowReadiness({
      sleepQuality: todaysWellnessRow.sleep_quality,
      soreness: todaysWellnessRow.soreness,
      energy: todaysWellnessRow.energy,
    })
  ) {
    profileFlag = "Logged low readiness today.";
  } else if (!selfView && signInStatus === "active" && quietTier === "strong") {
    // Not for someone who has not signed in yet: a client added a minute ago has not "gone quiet".
    profileFlag = "Has gone quiet — worth a personal check-in.";
  } else if (!selfView && signInStatus === "active" && quietTier === "mild") {
    profileFlag = "Hasn't logged in a while.";
  } else if (habitCompliancePct != null && habitCompliancePct < 50) {
    profileFlag = `Missed ${totalHabitsDue - totalHabitsCompleted} habit${totalHabitsDue - totalHabitsCompleted === 1 ? "" : "s"} this week.`;
  }

  // The coach's own profile lives in their personal space, which is in no organization: the coach rail around it stays on the organization they have open.
  // The coach's own profile lives in their personal space, which is in no organization: the page around it is the normal coach page of the organization they have open.
  // ONE session control (clutter pass, Nov 21: Billing had Add sessions, then −/+ and an editable number under it, and the Calendar tab a third copy): the balance with − and +,
  // and Add sessions (an amount, a note) beside it. On Overview, at the top of Calendar and first on Billing & settings; all three are the same control.
  const sessionsControl = (where: "overview" | "calendar" | "billing") => (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3" data-sessions-control={where}>
      <SessionCreditsControl key={`${where}-credits-${creditsRow?.balance ?? 0}`} athleteId={params.athleteId} groupId={params.groupId} initialBalance={creditsRow?.balance ?? 0} />
      <AssignSessionsControl
        key={`${where}-assign-${creditsRow?.balance ?? 0}`}
        compact
        athleteId={params.athleteId}
        groupId={params.groupId}
        clientName={profile?.full_name ?? "this client"}
        initialBalance={creditsRow?.balance ?? 0}
      />
    </div>
  );

  // Where "Back" goes when there is no step back to take: Spotlight (which holds the client list) on a phone, the Clients page on a computer.
  // The same device rule decides whether "View as client" (act-as) is offered: act-as is honoured only in the phone view.
  const phoneView = await prefersAthleteStyleView();
  const backFallback = phoneView ? PHONE_SPOTLIGHT : "/clients";

  let shellGroupId = params.groupId;
  let shellGroupName = group?.name ?? "Coaching";
  if (selfView) {
    const open = openAnchor;
    if (open?.anchor) {
      shellGroupId = open.anchor.id;
      shellGroupName = open.anchor.name;
    }
  }

  return (
    <CoachDesktopShell groupId={shellGroupId} groupName={shellGroupName} active="clients">
      <div className="pb-6 border-b border-steel/20 mb-6">
        {/* Back to where the coach came from (Spotlight, the calendar, the Clients page); opened straight from a link, the Clients page, or Spotlight's list on a phone. */}
        <BackLink fallbackHref={backFallback} data-old-back className="inline-flex items-center min-h-11 -mt-3 font-body text-xs text-steel uppercase tracking-wide">
          &larr; Back
        </BackLink>
        <div className="flex items-center gap-3 mt-3">
          {profile?.avatar_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={profile.avatar_url}
              alt=""
              className="w-14 h-14 rounded-full object-cover shrink-0"
            />
          ) : (
            <div className="w-14 h-14 rounded-full bg-surface border border-steel/30 flex items-center justify-center shrink-0">
              <span className="font-display text-lg text-chalk">{initials}</span>
            </div>
          )}
          <div>
            <h1 className="font-display font-bold text-2xl leading-none uppercase">
              {profile?.full_name ?? "Unknown"}
            </h1>
            <p className="font-body text-xs text-steel mt-1">
              {!selfView && <>Joined {new Date(athleteMembership.joined_at).toLocaleDateString("en-US", { timeZone: displayZone })}</>}
              {activeProgram && (
                <>
                  {!selfView && " · "}
                  <Link href={`/groups/${params.groupId}/programs/${activeProgram.id}`} className="hover:text-chalk underline underline-offset-2">
                    {activeProgram.name}
                  </Link>
                </>
              )}
            </p>
          </div>
          {/* On a computer, the everyday jobs beside the name (clutter pass, Nov 21): book them, message them. Logging stays phone-only (decided Oct 24). */}
          {!selfView && (
            <div className="hidden lg:flex items-center gap-2 ml-auto" data-profile-header-actions>
              <Link href={`/groups/${params.groupId}/calendar?client=${params.athleteId}&scheduleFor=${params.athleteId}`} className="min-h-11 px-4 inline-flex items-center border border-steel/40 text-chalk font-body text-sm">
                Schedule
              </Link>
              {/* Opens the message box on Overview from any tab, with no address change and no step for Back (lib/open-client-messages.ts). */}
              <MessageClientButton className="min-h-11 px-4 inline-flex items-center border border-steel/40 text-chalk font-body text-sm" />
            </div>
          )}
        </div>
        {/* On the phone, the first thing under the name on every tab (it sits above the tabs): logging their workout, on the Log page that has Wing it.
            The desktop profile does not offer it. */}
        {!selfView && (
          <Link
            href={`/groups/${params.groupId}/athletes/${params.athleteId}/log`}
            className="lg:hidden mt-4 w-full min-h-12 flex items-center justify-center bg-rust text-graphite font-display uppercase text-base font-bold text-center px-3"
            data-log-their-workout
          >
            Log their workout
          </Link>
        )}
        {profileFlag && (
          <p className="font-body text-xs text-rust-ink border border-rust/40 bg-rust/5 px-3 py-1.5 mt-3 inline-block">
            {profileFlag}
          </p>
        )}
        {/* Upload exercise history is a one-time setup job: it lives in the Programs tab now (clutter pass, Nov 21). */}
        {!selfView && (
          <div className="flex flex-wrap items-center gap-2 mt-4">
            <VideoCheckinRecorder athleteId={params.athleteId} groupId={params.groupId} coachId={user.id} />
            {/* The one place "View as client" lives on a phone (PH11: it came off every Spotlight client row). Phone view only, by the same rule act-as honours: the computer
                has no act-as (3a34e6d4); its Program tab keeps the read-only preview. Never on the coach's own profile. */}
            {phoneView && <ViewAsClientButton athleteId={params.athleteId} groupId={params.groupId} name={profile?.full_name ?? "this client"} />}
          </div>
        )}
      </div>

      {getStartedShown && <GetStartedCard athleteId={params.athleteId} firstName={(profile?.full_name ?? "").trim().split(/\s+/)[0] || "them"} steps={getStarted} />}

      {/* A teen still waiting on a parent: the checkbox comes first, on every tab (Ron, Nov 5: "I'm not seeing a place to allow Sawyer access to the app"). */}
      {guardianWaiting && (
        <section className="mb-6 rounded-lg border border-rust/40 p-4" data-guardian-waiting>
          <GuardianConsentStatus athleteId={params.athleteId} info={guardianInfo} />
        </section>
      )}

      <div id="client-profile-body" data-active-tab={initialTab}>
        {/* A link to a section ("#sign-in-options", "#add-sessions", "#goal-sheet") lands on it once its tab shows (audit, Nov 21). */}
        <ScrollToHash ids={[SIGN_IN_OPTIONS_ANCHOR, ADD_SESSIONS_ANCHOR, GOAL_SHEET_ANCHOR, PAYMENT_HOLD_ANCHOR]} />
        <ClientProfileTabs groupId={params.groupId} athleteId={params.athleteId} initial={initialTab} hide={selfView ? SELF_HIDDEN_TABS : []} />
        {/* Under Log their workout, Overview opens with how many sessions they have and the one control that changes it (clutter pass, Nov 21: adding a package meant a tab
            switch). The same control is at the top of Calendar and first on Billing & settings. */}
        {!selfView && (
          <div data-tab="overview" className="mb-6" data-overview-sessions>
            <p className="font-body text-sm text-chalk mb-3">{sessionsSentence}</p>
            {sessionsControl("overview")}
          </div>
        )}
        <div data-tab="calendar" className="mb-8">
          {/* Sessions can be added right here too (Ron, Oct 19: "it would be nice to be able to do it from the calendar also. That's where I'd be looking at it most likely"): the same
              sentence as Billing and the same session control (links still point at the Billing copy). */}
          <div className="mb-4 flex flex-col lg:flex-row lg:items-center gap-2 lg:gap-6" data-calendar-add-sessions>
            <p className="font-body text-sm text-chalk lg:flex-1">{sessionsSentence}</p>
            {sessionsControl("calendar")}
          </div>
          {initialTab === "calendar" && (
            <Suspense fallback={<SectionLoading />}>
            <ClientCalendarSection
              groupId={params.groupId}
              athleteId={params.athleteId}
              coachId={user.id}
              athleteName={profile?.full_name ?? "Client"}
              macrosEnabled={athleteMembership.client_tier !== "group"}
              monthParam={monthParam}
              monthHref={(key) => `/groups/${params.groupId}/athletes/${params.athleteId}?tab=calendar&month=${key}`}
            />
            </Suspense>
          )}
        </div>
        <div data-tab="program" className="mb-8 max-w-3xl">
          <Suspense fallback={<SectionLoading />}>
          <ClientProgramsSection
            groupId={params.groupId}
            athleteId={params.athleteId}
            timeZone={displayZone}
            actions={
              <div className="mb-4">
                <ClientProgramActions
                  groupId={params.groupId}
                  athleteId={params.athleteId}
                  athleteFullName={profile?.full_name ?? "Client"}
                  extra={
                    <>
                      <span className="hidden lg:inline-flex">
                        <ViewAsClientLink href={selfView ? "/my-space/home" : `/groups/${params.groupId}/athletes/${params.athleteId}/view`} />
                      </span>
                    </>
                  }
                />
              </div>
            }
          />
          </Suspense>
          {/* A one-time setup job, so it sits with their programs, not above every tab (clutter pass, Nov 21). */}
          <Link
            href={`/groups/${params.groupId}/athletes/${params.athleteId}/history`}
            className="mt-4 min-h-11 inline-flex items-center font-body text-sm text-rust-ink underline underline-offset-2"
            title="Backfill training history from before this client joined. It grounds the AI program builder."
            data-upload-history
          >
            Upload exercise history
          </Link>
        </div>

      <div className="profile-grid grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-6 lg:gap-10 items-start">
        <div className="space-y-8 min-w-0">
          <div data-tab="overview" className="space-y-4">
          {!selfView && (
            <OverviewMessageBox
              groupId={params.groupId}
              viewerId={user.id}
              viewerName={(viewerProfile as { full_name?: string | null } | null)?.full_name ?? "You"}
              athleteId={params.athleteId}
              clientName={profile?.full_name ?? "Client"}
              preview={messagePreview}
              unread={unreadMessages}
              initialOpen={openMessages}
              initialDraft={draftParam}
            />
          )}
          {!selfView && signInStatus !== "active" && (
            <p className="font-body text-sm text-steel">
              Hasn&apos;t signed in yet.{" "}
              <Link href={`/groups/${params.groupId}/athletes/${params.athleteId}?tab=settings#${SIGN_IN_OPTIONS_ANCHOR}`} className="text-rust-ink underline underline-offset-2">
                Sign-in options
              </Link>
            </p>
          )}
          {injuryStatusRow?.is_injured && (
            <p>
              <span className="inline-block font-body text-xs border border-rust text-rust-ink px-2 py-0.5">Injured</span>
            </p>
          )}
          {parqNotice && <ParqFlagNotice athleteId={params.athleteId} coachId={user.id} flagged={parQFlaggedCount} />}
          </div>
          {/* Billing comes first on Billing & settings (clutter pass, Nov 21: sign-in, name and personal info sat above it). */}
          <div data-tab="settings">
            <SettingsGroup label="Billing">
              {/* A failed card payment, how to pause them today, and their card payments with Evidence for a dispute (Ron, Nov 20). */}
              {!selfView && <ClientBillingFacts groupId={params.groupId} athleteId={params.athleteId} timeZone={displayZone} />}
              {/* On hold (Needs payment's Hold): said here, with the way to take it off (audit, Nov 21). Shows nothing when they are not on hold. */}
              {!selfView && <PaymentHoldControl groupId={params.groupId} athleteId={params.athleteId} clientName={profile?.full_name ?? "this client"} />}
              <p className="font-body text-sm text-chalk mb-3">{sessionsSentence}</p>
              {/* The session control sits right under the sentence (FIX 3): every "out of sessions" and "running low" link lands here (lib/add-sessions-link.ts). */}
              <div id="add-sessions" className="scroll-mt-24 mb-4">
                {sessionsControl("billing")}
              </div>
            </SettingsGroup>
          </div>
          {!selfView && (
            <div data-tab="settings" className="mb-4">
              {/* Fix how their name is spelled: on the account and the space for a client who has not signed in; for one who has, only the space's label can be made to match the name they use. */}
              <ClientNameControl groupId={params.groupId} athleteId={params.athleteId} profileName={profile?.full_name ?? ""} spaceName={group?.name ?? ""} oneOnOne={group?.group_kind === "one_on_one"} signedIn={signInStatus === "active"} />
            </div>
          )}
          <div data-tab="settings" id={SIGN_IN_OPTIONS_ANCHOR} className="scroll-mt-24">
          {!selfView && signInStatus !== "active" && (
            <>
              <ClientSignInPanel
                groupId={params.groupId}
                athleteId={params.athleteId}
                clientName={profile?.full_name ?? "Client"}
                status={signInStatus}
                linkDetail={signInDetail}
                coachFirstName={coachFirstName}
                emailOnFile={signInEmailOnFile}
              />
              {/* Resend is always there, whatever state the person is in (a client who has not signed in gets a fresh sign-in link; the old one stops working). */}
              <SendSignInLinkButton groupId={params.groupId} athleteId={params.athleteId} clientName={profile?.full_name ?? "this client"} />
            </>
          )}
          </div>
          <div data-tab="settings">
          {!selfView && signInStatus === "active" && (
            <>
              {/* Off until the email sender is set up (Oct 7): the safeguard for this tool is a notice to the OLD address, and mail is not on yet, so a coach
                  could otherwise change a signed-in client's login with nobody told. The client changes their own email in their Settings. */}
              {isEmailConfigured() ? (
                <CorrectClientEmail
                  groupId={params.groupId}
                  athleteId={params.athleteId}
                  clientName={profile?.full_name ?? "Client"}
                  currentEmail={signInEmailOnFile}
                />
              ) : (
                <>
                  {signInEmailOnFile && <p className="font-body text-xs text-steel mt-4">Sign-in email on file: {signInEmailOnFile}</p>}
                  <p className="font-body text-xs text-steel mt-4">To change their email, ask {profile?.full_name ?? "the client"} to change it in their own Settings.</p>
                </>
              )}
              <SendSignInLinkButton groupId={params.groupId} athleteId={params.athleteId} clientName={profile?.full_name ?? "this client"} />
            </>
          )}
          </div>
          <div data-tab="settings">
          {(
            <RosterSection
              title="Personal Info"
              summary={
                parQFlaggedCount > 0
                  ? `Bio, contact & health screening (${parQFlaggedCount} flagged)`
                  : "Bio, contact & health screening"
              }
              needsAttentionCount={parqNotice ? parQFlaggedCount : 0}
              defaultExpanded={parqNotice}
            >
              <div className="space-y-4">
                {showAdultConfirm && <AdultConfirmToggle athleteId={params.athleteId} initial={adultConfirmed} />}
                {hasAboutInfo && (
                  <div>
                    {profileDetails?.bio && (
                      <p className="font-body text-sm text-chalk mb-2">{profileDetails.bio}</p>
                    )}
                    <div className="font-body text-xs text-steel space-y-0.5">
                      {profileDetails?.birthday && (
                        <p>Birthday: {new Date(`${profileDetails.birthday}T00:00:00`).toLocaleDateString()}</p>
                      )}
                      {profileDetails?.phone && <p>Phone: {profileDetails.phone}</p>}
                      {profileDetails?.emergency_contact_name && (
                        <p>
                          Emergency contact: {profileDetails.emergency_contact_name}
                          {profileDetails?.emergency_contact_phone && ` · ${profileDetails.emergency_contact_phone}`}
                        </p>
                      )}
                    </div>
                  </div>
                )}
                <p className="font-body text-xs text-steel">
                  Text messages:{" "}
                  {!smsConsentRow || (!smsConsentRow.appointments && !smsConsentRow.announcements)
                    ? "not opted in"
                    : smsConsentRow.opted_out_at
                      ? "opted out (replied STOP)"
                      : [
                          smsConsentRow.appointments ? "appointments" : null,
                          smsConsentRow.announcements ? "check-ins and announcements" : null,
                        ]
                          .filter(Boolean)
                          .join(" + ")}
                </p>
                {answersFailed ? (
                  <p className="font-body text-sm text-rust-ink" role="alert">
                    Couldn&apos;t load this client&apos;s health screening. Reload the page to try again.
                  </p>
                ) : answersHidden ? (
                  <ParQHiddenNotice done={!!intake?.completed_at} />
                ) : (
                <ParQAnswersPanel answers={parQAnswers} reviewLine={decisionLine(asDecision((parqAckRow as { decision?: string | null } | null)?.decision), (parqAckRow as { acknowledged_at?: string | null } | null)?.acknowledged_at ?? null)} />
                )}
                {intake && (
                  <WaiverStatusLine
                    waiverAccepted={!!intake.waiver_accepted}
                    waiverSignedName={intake.waiver_signed_name}
                    completedAt={intake.completed_at}
                  />
                )}
              </div>
            </RosterSection>
          )}
          </div>
          <div data-tab="overview progress">
          <section>
            <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
              Stats
            </h2>
            <ProgressStats events={statEvents} prDates={prDateKeys} todayKey={progressToday} />

            {prEntries.length > 0 && (
              <div className="py-4 border-b border-steel/15">
                <h3 className="font-body text-xs text-steel uppercase tracking-wide mb-2">
                  Recent PRs
                </h3>
                <div className="space-y-1">
                  {prEntries.slice(0, 8).map((pr, i) => (
                    <p key={i} className="font-body text-sm">
                      {pr.exerciseName}{" "}
                      <span className="text-steel text-xs">
                        &middot; {new Date(pr.date).toLocaleDateString("en-US", { timeZone: displayZone })}
                      </span>
                      {pr.sessionId && !selfView ? (
                        <>
                          {" "}
                          <MakePrCountButton
                            sessionId={pr.sessionId}
                            exerciseName={pr.exerciseName}
                            clientName={(profile?.full_name as string | undefined)?.split(" ")[0] ?? "the client"}
                            control={coachControlFor(
                              (promotionRows ?? [])
                                .filter((r: any) => r.session_id === pr.sessionId && r.exercise_name === pr.exerciseName)
                                .map((r: any) => ({ status: r.status as "asked" | "agreed" | "declined", answeredAt: (r.answered_at as string | null) ?? null }))[0],
                              new Date()
                            )}
                          />
                        </>
                      ) : null}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </section>
          </div>

          <div data-tab="progress">
          {sharedPhotos.length > 0 && (
            <section>
              <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
                Progress Photos Shared With You
              </h2>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {sharedPhotos.map((photo) => (
                  <div key={photo.id}>
                    {photo.signedUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={photo.signedUrl}
                        alt=""
                        className="w-full aspect-square object-cover"
                      />
                    )}
                    <p className="font-body text-xs text-steel mt-1">
                      {new Date(`${photo.takenDate}T00:00:00`).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}
          </div>

          <div data-tab="overview">
          {(activeHabits.length > 0 || foodLoggedCount > 0) && (
            <section>
              <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
                Last 7 Days
              </h2>
              <div className="pb-4 border-b border-steel/15 space-y-3">
                {activeHabits.length > 0 && (
                  <div>
                    <p className="font-body text-sm">
                      Habits:{" "}
                      <span className="font-medium">
                        {totalHabitsCompleted}/{totalHabitsDue}
                      </span>{" "}
                      check-ins
                      {totalHabitsDue > 0 && (
                        <span className="text-steel">
                          {" "}
                          ({Math.round((totalHabitsCompleted / totalHabitsDue) * 100)}%)
                        </span>
                      )}
                    </p>
                    <div className="mt-1 space-y-0.5">
                      {habitCompliance.map((h) => (
                        <p key={h.title} className="font-body text-xs text-steel">
                          {h.title}: {h.completed}/{h.due}
                        </p>
                      ))}
                    </div>
                  </div>
                )}
                <p className="font-body text-sm text-steel" data-food-logged>
                  Food logged: {foodLoggedCount}/7 days
                </p>
              </div>
            </section>
          )}
          </div>

          <div data-tab="progress">
          <TrainingMaxCards
            cards={cardData}
            visible={cardPlan.visible}
            label={cardPlan.label}
            athleteId={params.athleteId}
            groupId={params.groupId}
            coachId={user.id}
            initialView={progressPrefs?.view_mode === "list" ? "list" : "cards"}
            initialMetric={cardMetric}
            canPin={!selfView}
            canEditTested={!selfView && !testedRead.error}
            testedOnly={testedOnly}
            liftUnit={coachLiftUnit}
          />
          </div>

          <div data-tab="program">
          {eventWindow && inTaperWindow && !isStrengthMeetGoal && (
            <section>
              <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
                Event Taper
              </h2>
              <div className="border border-rust/30 bg-surface px-4 py-3">
                <p className="font-body text-sm text-chalk">
                  {weeksOut === 0
                    ? `Race week for ${eventWindow.sportType ?? "their event"} — target date ${eventWindow.targetDate}.`
                    : `${weeksOut} week${weeksOut === 1 ? "" : "s"} out from ${eventWindow.sportType ?? "their event"} (${eventWindow.targetDate}).`}
                </p>
                <p className="font-body text-xs text-steel mt-1">
                  Recommended training volume this week: {Math.round((taperMultiplier ?? 1) * 100)}% of normal —
                  intensity/pace stays exactly where it is, only volume comes down.
                </p>
                <p className="font-body text-xs text-steel mt-1">
                  Nutrition note: don&apos;t cut calories to match the lower training volume this week — carb intake
                  should stay level or increase, not fall with it.
                </p>
                {eventWindow.weightClassFlag && (
                  <p className="font-body text-xs text-rust-ink mt-2">
                    ⚠ Flagged as also cutting weight for a weight class — peaking and cutting at the same time has
                    no real evidence base to automate. Worth a direct conversation, not an automatic plan.
                  </p>
                )}
              </div>
            </section>
          )}
          </div>

          <div data-tab="program">
          {isStrengthMeetGoal && eventWindow && (
            <section>
              <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
                Strength Meet Taper
              </h2>
              <div className="border border-rust/30 bg-surface px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-body text-sm text-chalk">
                    {eventWindow.sportType ?? "Meet"} — target date {eventWindow.targetDate}
                  </p>
                  <MainLiftPicker
                    goalId={latestConfirmedEventGoal!.id ?? ""}
                    movementPatterns={coachMovementPatterns ?? []}
                    currentPatternId={mainLiftPatternId}
                  />
                </div>
                {!mainLiftPatternId && (
                  <p className="font-body text-xs text-steel">
                    Link a main lift above to see taper guidance here once this client is within 2 weeks of the
                    meet.
                  </p>
                )}
                {mainLiftPatternId && !strengthTaperWeek && (
                  <p className="font-body text-xs text-steel">
                    More than 2 weeks out — this client&apos;s program stays exactly as you&apos;ve authored it
                    until taper guidance appears here.
                  </p>
                )}
                {strengthTaperWeek && (
                  <>
                    <p className="font-body text-xs text-steel">
                      {strengthTaperWeek.daysUntilMeet} day{strengthTaperWeek.daysUntilMeet === 1 ? "" : "s"} out
                      ({strengthTaperWeek.label === "t-1" ? "taper week" : "meet week"}).
                    </p>
                    <p className="font-body text-xs text-steel">
                      Recommended volume-load this week: {strengthTaperWeek.volumeLoadPctRange[0]}-
                      {strengthTaperWeek.volumeLoadPctRange[1]}% of your most recently authored week — scale it
                      down by hand, this doesn&apos;t touch the program itself.
                    </p>
                    {strengthTaperWeek.heavySinglePct != null && mainLiftExerciseName && (
                      <p className="font-body text-xs text-steel">
                        Keep one real heavy single at ~{strengthTaperWeek.heavySinglePct}% of current training max on{" "}
                        {mainLiftExerciseName}
                        {heavySingleWeight != null
                          ? ` — about ${heavySingleWeight} lbs.`
                          : " — no logged training max yet to compute a real number from."}
                      </p>
                    )}
                    {strengthTaperWeek.heavySinglePct != null && mainLiftPatternId && !mainLiftExerciseName && (
                      <p className="font-body text-xs text-steel">
                        Keep one real heavy single around 90-95% of current training max — the linked pattern has no
                        tier-A exercise set yet, so this can&apos;t compute a specific lift or weight.
                      </p>
                    )}
                    {strengthTaperWeek.label === "t-0" && (
                      <p className="font-body text-xs text-steel">
                        Assistance work to zero. Competition-lift practice only, at opener weights — no new PRs
                        attempted this week.
                      </p>
                    )}
                  </>
                )}
              </div>
            </section>
          )}
          </div>

          <div data-tab="overview forms">
          {isMinor && (
            <section className="space-y-2">
              <p className="font-body text-xs text-steel uppercase tracking-wide">Under 13</p>
              <p className="font-body text-sm text-rust-ink">Spotlight Coaching is for people 13 and older, so this client is stopped at the start and nothing more is collected. No consent from a parent lets them in.</p>
            </section>
          )}
          {isTeen && !guardianWaiting && (
            <section>
              <GuardianConsentStatus athleteId={params.athleteId} info={guardianInfo} />
            </section>
          )}
          </div>

          <div data-tab="overview forms">
          {selfView && latestGoalRow?.status === "proposed" && latestGoalRow.created_by !== params.athleteId && (
            <section>
              <GoalWaitingOnClient
                clientName={profile?.full_name ?? "the client"}
                goal={{
                  id: latestGoalRow.id,
                  goalType: latestGoalRow.goal_type,
                  customLabel: latestGoalRow.custom_label,
                  targetDate: latestGoalRow.target_date,
                  priorityNote: latestGoalRow.priority_note,
                }}
              />
            </section>
          )}
          </div>

          <div data-tab="overview forms">
          {helpAnswer && (
            <section className="border border-steel/20 p-3">
              <h2 className="font-body text-xs text-steel uppercase tracking-wide font-bold">
                What {(profile?.full_name ?? "they").split(" ")[0]} said they need most help with
              </h2>
              {helpAnswer.answer ? (
                <>
                  <p className="font-body text-sm text-chalk mt-2 whitespace-pre-wrap">{helpAnswer.answer}</p>
                  <p className="font-body text-xs text-steel mt-1">
                    Their reply on {new Date(helpAnswer.answeredAt as string).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: displayZone })}. Only you see this card.
                  </p>
                  {latestGoalRow?.status !== "proposed" && (
                    <details className="mt-3">
                      <summary className="font-body text-sm text-rust-ink cursor-pointer">Turn this into a goal</summary>
                      <div className="mt-3">
                        <GoalProposalForm athleteId={params.athleteId} groupId={params.groupId} suggestedBy={user.id} fromWords={helpAnswer.answer} />
                      </div>
                    </details>
                  )}
                </>
              ) : (
                <p className="font-body text-xs text-steel mt-2">
                  You asked on {new Date(helpAnswer.askedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: displayZone })}. No reply yet, and there is no need to chase it.
                </p>
              )}
            </section>
          )}
          </div>

          <div data-tab="overview forms">
          {selfView && latestGoalRow?.status !== "proposed" && (
            <section>
              <details className="border border-steel/20 p-3">
                <summary className="font-body text-xs text-steel uppercase tracking-wide font-bold cursor-pointer">{selfView ? "Set a goal" : "Suggest a goal"}</summary>
                <div className="mt-3">
                  <GoalProposalForm athleteId={params.athleteId} groupId={params.groupId} suggestedBy={user.id} />
                </div>
              </details>
            </section>
          )}
          </div>

          <div data-tab="overview forms">
          {/* Goals, all in one (Ron, Nov 23): the main goal, the smaller goals and the goal sheet in one card, one status, one send. */}
          {!selfView && user && (
            <div id={GOAL_SHEET_ANCHOR} className="scroll-mt-24">
              <GoalsCard
                groupId={params.groupId}
                athleteId={params.athleteId}
                viewerId={user.id}
                clientFirstName={(profile?.full_name ?? "").trim().split(/\s+/)[0] || "your client"}
                timeZone={displayZone}
                sheet={(goalSheetRow as GoalSheetRow | null) ?? null}
                goal={
                  latestGoalRow
                    ? {
                        goalType: latestGoalRow.goal_type,
                        customLabel: latestGoalRow.custom_label,
                        targetDate: latestGoalRow.target_date,
                        eventType: (latestGoalRow.event_type as string | null) ?? null,
                        eventPriority: (latestGoalRow.event_priority as string | null) ?? null,
                        weightClassFlag: !!latestGoalRow.weight_class_flag,
                        status: latestGoalRow.status,
                        createdBy: latestGoalRow.created_by,
                      }
                    : null
                }
                subGoals={subGoals}
                goalControl={
                  latestGoalRow?.status === "proposed" ? (
                    latestGoalRow.created_by === params.athleteId ? (
                      <GoalConfirmationControl
                        goal={{
                          id: latestGoalRow.id,
                          goalType: latestGoalRow.goal_type,
                          customLabel: latestGoalRow.custom_label,
                          targetDate: latestGoalRow.target_date,
                          priorityNote: latestGoalRow.priority_note,
                        }}
                      />
                    ) : (
                      <GoalWaitingOnClient
                        clientName={profile?.full_name ?? "the client"}
                        goal={{
                          id: latestGoalRow.id,
                          goalType: latestGoalRow.goal_type,
                          customLabel: latestGoalRow.custom_label,
                          targetDate: latestGoalRow.target_date,
                          priorityNote: latestGoalRow.priority_note,
                        }}
                      />
                    )
                  ) : undefined
                }
              />
            </div>
          )}
          {selfView && latestGoalRow?.status === "proposed" && latestGoalRow.created_by === params.athleteId && (
            <section>
              <GoalConfirmationControl
                goal={{
                  id: latestGoalRow.id,
                  goalType: latestGoalRow.goal_type,
                  customLabel: latestGoalRow.custom_label,
                  targetDate: latestGoalRow.target_date,
                  priorityNote: latestGoalRow.priority_note,
                }}
              />
            </section>
          )}
          </div>

          <section className="space-y-4">
            <div data-tab="program">
            <SettingsGroup label="Weekly schedule">
              <ClientSeriesPanel
                groupId={params.groupId}
                athleteId={params.athleteId}
                athleteName={profile?.full_name ?? "this client"}
                timezone={scheduleTimezone}
                series={scheduleViews}
              />
            </SettingsGroup>
            </div>

            <div data-tab="settings">
            <SettingsGroup label="Session ledger">
              <SessionLedgerList balance={creditsRow?.balance ?? 0} entries={ledgerEntries.slice(0, 10)} />
            </SettingsGroup>
            </div>

            <div data-tab="settings">
            <SettingsGroup label="Packages">
              <PackageAssignmentControl
                athleteId={params.athleteId}
                groupId={params.groupId}
                privatePackages={(privatePackageRows ?? []).map((p) => ({
                  id: p.id,
                  name: p.name,
                  sessionsPerWeek: p.sessions_per_week,
                  rateCents: p.rate_cents,
                  sessionsGranted: p.sessions_granted,
                }))}
                initialAssignedIds={assignedPackageIds}
              />
            </SettingsGroup>
            </div>

            <div data-tab="settings">
            <SettingsGroup label="Privacy">
              <PrivateFromOrgToggle
                athleteId={params.athleteId}
                groupId={params.groupId}
                initialValue={athleteMembership.private_from_org ?? false}
              />
            </SettingsGroup>
            </div>

            <div data-tab="settings">
            {(orgClientTagRows ?? []).length > 0 && (
              <SettingsGroup label="Tags">
                <ClientTagAssignmentControl
                  athleteId={params.athleteId}
                  orgTags={(orgClientTagRows ?? []).map((t) => ({ id: t.id, name: t.name }))}
                  initialAssignedTagIds={(clientTagAssignmentRows ?? [])
                    .map((a) => a.tag_id)
                    .filter((tagId) => (orgClientTagRows ?? []).some((t) => t.id === tagId))}
                />
              </SettingsGroup>
            )}
            </div>
          </section>

          {/* "Move client" is hidden for now (Release F, Oct 7): move_client_to_group moves the balance but leaves the ledger, series, requests and waiting list behind
              (r2_03a M5), so the books stop adding up. components/coach/change-client-group-control.tsx is kept; put it back once the function is completed. */}

          <div data-tab="settings">
          <section>
            <AddSocialOnlyMembershipControl
              athleteId={params.athleteId}
              athleteName={profile?.full_name ?? "This client"}
              currentGroupId={params.groupId}
            />
          </section>
          </div>

          <div data-tab="settings">
          <section>
            <SetAsideControl athleteId={params.athleteId} groupId={params.groupId} />
          </section>
          </div>

          <div data-tab="settings">
          <section>
            <DeleteClientControl groupId={params.groupId} athleteId={params.athleteId} athleteName={profile?.full_name ?? "This client"} />
          </section>
          </div>

          <div data-tab="forms">
          <section>
            <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
              Coach notes
            </h2>
            <AthleteNotesEditor
              athleteId={params.athleteId}
              groupId={params.groupId}
              noteId={noteRow?.id ?? null}
              initialBody={noteRow?.body ?? ""}
            />
          </section>
          <section className="mt-8">
            <ClientAssessmentsSection groupId={params.groupId} athleteId={params.athleteId} />
          </section>
          </div>

          <div data-tab="progress">
          {ouraConnection && (
            <section>
              <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
                Sleep &amp; Steps
              </h2>
              <div className="space-y-4 pb-2">
                <div>
                  <p className="font-body text-xs text-steel uppercase tracking-wide mb-2">Steps</p>
                  <TrendChart points={stepsTrend} emptyLabel="No steps synced yet." />
                </div>
                <div>
                  <p className="font-body text-xs text-steel uppercase tracking-wide mb-2">
                    Sleep score
                  </p>
                  <TrendChart points={sleepScoreTrend} emptyLabel="No sleep data synced yet." />
                </div>
              </div>
            </section>
          )}
          </div>

          <div data-tab="progress">
          {withingsConnection && (
            <section>
              <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
                Weight (Withings)
              </h2>
              <p className="font-body text-xs text-steel mb-2">
                Auto-synced from a connected scale — separate from the manually-logged weight above.
              </p>
              <div className="pb-2">
                <TrendChart points={withingsWeightTrend} emptyLabel="No weight synced yet." />
              </div>
            </section>
          )}
          </div>
        </div>

        <div>
          <div data-tab="overview">
          <section>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 mb-2">
          <h2 className="font-display uppercase text-sm tracking-wide text-steel">
            Logged workouts
            {loggedListTotal > RECENT_LOGS_LIMIT && (
              <span className="normal-case text-steel">
                {" "}
                — most recent {RECENT_LOGS_LIMIT} of {loggedListTotal}
              </span>
            )}
          </h2>
          <Link href={`/groups/${params.groupId}/athletes/${params.athleteId}/history`} className="min-h-11 inline-flex items-center font-body text-xs text-rust-ink underline underline-offset-2">
            Import or add past history
          </Link>
          </div>
          <LoggedSearch action={`/groups/${params.groupId}/athletes/${params.athleteId}`} q={searchWords.q} from={searchWords.from} to={searchWords.to} />
          {loggedList.length === 0 ? (
            <p className="font-body text-sm text-steel py-2">{searching ? "No workouts match that search." : "No completed workouts yet."}</p>
          ) : (
            <div>
              {loggedList.map(({ key, date, imported, log }) =>
                imported ? (
                  <div key={key} className="py-3">
                    <Link href={`/sessions/${imported.id}`} className="block hover:bg-surface/40 transition-colors">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-body font-medium text-[15px] flex items-center gap-2">
                          Past workout
                          <span className="font-body text-xs text-steel border border-steel/30 px-1.5 py-0.5">Imported</span>
                        </span>
                        <span className="font-body text-xs text-steel shrink-0">
                          {new Date(date).toLocaleDateString("en-US", { timeZone: displayZone })}
                        </span>
                      </div>
                      <p className="font-body text-xs text-steel mt-0.5">
                        {imported.exercises} {imported.exercises === 1 ? "exercise" : "exercises"}
                      </p>
                    </Link>
                  </div>
                ) : log ? (
                <div key={key} className="py-1.5">
                  <LoggedWorkoutCard
                    title={log.workouts?.title ?? "Workout"}
                    dateLabel={new Date(log.created_at).toLocaleDateString("en-US", { timeZone: displayZone })}
                    sessionId={log.session_id ?? null}
                    loggedByCoach={!!log.logged_by_coach}
                    volume={log.total_volume ?? null}
                    sets={log.total_sets_completed ?? null}
                    durationSeconds={log.total_duration_seconds ?? null}
                    prs={log.new_prs ?? []}
                    exerciseNames={log.session_id ? [...new Set(namesBySession.get(log.session_id) ?? [])] : []}
                  />
                </div>
                ) : null
              )}
            </div>
          )}
          </section>
          </div>
        </div>
      </div>

      {/* Real layout feedback from Ron: too much vertical scroll, wasted
          screen space. Wellness and the Body Weight Log are kept
          together (moved out of the long narrow left-column stack
          above), and Nutrition — previously its own full-width block at
          the very bottom of the page, after everything else — now sits
          alongside them instead, turning that wasted scroll into real
          horizontal use of the page. */}
      <div data-tab="progress" className="profile-grid border-t border-steel/20 pt-6 mt-8">
        <div className="space-y-8">
          {(wellnessRows ?? []).length > 0 && (
            <RosterSection title="Wellness" summary="Sleep, soreness & energy trends" defaultExpanded>
              <div className="space-y-4 pb-2">
                <div>
                  <p className="font-body text-xs text-steel uppercase tracking-wide mb-2">
                    Sleep quality
                  </p>
                  <TrendChart
                    points={sleepQualityTrend}
                    emptyLabel="Only checked in once so far — needs a second check-in to chart a trend."
                  />
                </div>
                <div>
                  <p className="font-body text-xs text-steel uppercase tracking-wide mb-2">
                    Soreness (higher = more sore)
                  </p>
                  <TrendChart
                    points={sorenessTrend}
                    emptyLabel="Only checked in once so far — needs a second check-in to chart a trend."
                  />
                </div>
                <div>
                  <p className="font-body text-xs text-steel uppercase tracking-wide mb-2">Energy</p>
                  <TrendChart
                    points={energyTrend}
                    emptyLabel="Only checked in once so far — needs a second check-in to chart a trend."
                  />
                </div>
              </div>
            </RosterSection>
          )}

          <div data-tab="progress">
            <BodyOverlayChart weight={overlayWeight} target={calorieTrend} intake={overlayIntake} todayKey={progressToday} />
          </div>
          <div data-tab="progress" className="mt-8">
            <InbodyScansSection athleteId={params.athleteId} groupId={params.groupId} viewerId={user.id} athleteName={(profile?.full_name as string | undefined)?.split(" ")[0] ?? "the client"} />
          </div>
        </div>
      </div>

      <div data-tab="nutrition" className="border-t border-steel/20 pt-6 mt-8">
        <Suspense fallback={<SectionLoading />}>
          {macrosEnabled ? (
            <ClientNutrition
              athleteId={params.athleteId}
              groupId={params.groupId}
              coachId={user.id}
              clientName={profile?.full_name ?? "Client"}
              variant="profile"
            />
          ) : (
            <ClientFoodLogOnly athleteId={params.athleteId} groupId={params.groupId} clientName={profile?.full_name ?? "Client"} />
          )}
        </Suspense>
        {/* The rare tools come after the daily view (clutter pass, Nov 21: they opened the tab, above the targets and food log). */}
        <div className="mt-8 space-y-6" data-nutrition-rare-tools>
          {/* It only changes nutrition check-ins and meal plans (calories are held at maintenance), so it lives here; an Injured tag shows on Overview while it is on. */}
          <div className="max-w-xl">
            <InjuryStatusToggle
              athleteId={params.athleteId}
              groupId={params.groupId}
              coachId={user.id}
              initialIsInjured={injuryStatusRow?.is_injured ?? false}
              initialSurplusPct={injuryStatusRow?.surplus_pct ?? 0}
            />
          </div>
          {/* A client's food diary from another app, brought in as history only (never counted as days logged). */}
          {!selfView && <NutritionHistoryUploader athleteId={params.athleteId} groupId={params.groupId} clientName={profile?.full_name ?? "Client"} />}
        </div>
      </div>
      </div>
    </CoachDesktopShell>
  );
}
