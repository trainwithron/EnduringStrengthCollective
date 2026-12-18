import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { newestLogOfEachDay } from "@/lib/progressions";

// Ron, Dec 17: a client did one day, missed the rest of the week, and the coach starts the week over, so a day already done can be logged again.
const root = path.resolve(__dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

const set = (sessionId: string, workoutId: string, name: string, at: string, reps = 5) => ({
  reps,
  completed_at: at,
  session_exercises: { exercise_name: name, session_id: sessionId, athlete_sessions: { workout_id: workoutId } },
});

describe("next-weight suggestions read only the newest log of a day", () => {
  it("drops the older log of the same day and exercise", () => {
    const rows = [
      set("old", "day1", "Squat", "2026-12-01T10:00:00Z", 3),
      set("old", "day1", "Squat", "2026-12-01T10:05:00Z", 3),
      set("new", "day1", "Squat", "2026-12-15T10:00:00Z", 5),
      set("new", "day1", "Squat", "2026-12-15T10:05:00Z", 5),
    ];
    const kept = newestLogOfEachDay(rows);
    expect(kept).toHaveLength(2);
    expect(kept.every((r) => r.session_exercises.session_id === "new")).toBe(true);
  });

  it("keeps other days and an exercise the newer log did not have", () => {
    const rows = [
      set("old", "day1", "Bench", "2026-12-01T10:00:00Z"),
      set("new", "day1", "Squat", "2026-12-15T10:00:00Z"),
      set("old", "day1", "Squat", "2026-12-01T10:00:00Z"),
      set("other", "day2", "Squat", "2026-12-03T10:00:00Z"),
    ];
    const kept = newestLogOfEachDay(rows).map((r) => `${r.session_exercises.session_id}:${r.session_exercises.exercise_name}`);
    expect(kept.sort()).toEqual(["new:Squat", "old:Bench", "other:Squat"]);
  });

  it("a day logged once is untouched, and rows without a session are kept", () => {
    const rows = [set("a", "day1", "Squat", "2026-12-01T10:00:00Z"), { reps: 5, completed_at: null, session_exercises: { exercise_name: "Squat" } }];
    expect(newestLogOfEachDay(rows as never[])).toHaveLength(2);
  });

  it("both progression reads pass through it, with the session read", () => {
    const src = read("lib/progressions.ts");
    expect(src).toContain("newestLogOfEachDay((t1Query.data ?? []) as any[])");
    expect(src).toContain("newestLogOfEachDay((priorSets ?? []) as any[])");
    expect((src.match(/exercise_name, session_id,\s*\n\s*athlete_sessions!inner \( athlete_id, workout_id/g) ?? []).length).toBe(3); // the two above, plus the recent-history read that already had it
  });
});

describe("a finished day shows View workout and Log it again", () => {
  const view = read("components/logging/workout-overview-view.tsx");
  it("offers Log it again under View workout on a finished day", () => {
    expect(view).toContain('const doneBefore = existingSession?.status === "completed"');
    expect(view).toContain("{(!existingSession || doneBefore) && (");
    expect(view).toContain('label={doneBefore ? "Log it again" : undefined}');
  });
  it("never starts it by itself", () => {
    expect(view).toContain("autoStart={autoStart && !loggedByCoach && !doneBefore}");
  });
  it("an unfinished day still only offers Resume", () => {
    expect(view).toContain('{doneBefore ? "View workout" : "Resume workout"}');
  });
  it("the Start button takes the label and the quieter look", () => {
    const btn = read("components/logging/start-workout-button.tsx");
    expect(btn).toContain('label = "Start workout"');
    expect(btn).toContain('{starting ? "Starting…" : label}');
    expect(btn).toMatch(/className=\{secondary/);
  });
});

describe("paste 248 (0492)", () => {
  const sql = read("supabase/migrations/0492_log_a_day_again.sql");
  it("drops the one-session-per-day rule", () => {
    expect(sql).toContain("drop constraint if exists athlete_sessions_workout_id_athlete_id_key");
  });
  it("still allows only one unfinished session per client per day", () => {
    expect(sql).toMatch(/create unique index if not exists athlete_sessions_one_open_per_day\s+on public\.athlete_sessions \(workout_id, athlete_id\)\s+where status = 'in_progress'/);
  });
  it("start_workout_session already reuses only an unfinished session, so a finished day gets a new one", () => {
    // The live function (read Dec 17) picks `status = 'in_progress'` before inserting; nothing here changes it.
    expect(sql).not.toContain("start_workout_session");
  });
});

describe("logging a finished day again starts from its newest log", () => {
  it("the day's own session is left out of the goals only while unfinished", () => {
    expect(read("lib/workout-overview-data.ts")).toContain('excludeSessionId: existingSessionRow && existingSessionRow.status !== "completed" ? existingSessionRow.id : null');
  });
});
