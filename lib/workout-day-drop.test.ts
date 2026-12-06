import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ALREADY_LOGGED_CONFIRM, droppedWorkoutRow } from "./workout-day-drop";
import { buildCalendarDays, calendarDoneLookupIds } from "./client-calendar";
import type { AssignedWorkout, ProgramDayContext } from "./program-day-contexts";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const grid = read("components/coach/desktop/client-calendar-grid.tsx");

// Dec 6 workflow audit: a workout dragged onto a client's day.
describe("a workout dropped on a client's day", () => {
  it("is written with an empty note, so the note of the workout that was there before does not stay on the new one", () => {
    const row = droppedWorkoutRow({ athleteId: "a", groupId: "g", dateKey: "2026-12-07", workoutId: "w2", createdBy: "coach" });
    expect(row).toEqual({ athlete_id: "a", group_id: "g", scheduled_date: "2026-12-07", workout_id: "w2", note: null, created_by: "coach" });
    expect("note" in row).toBe(true);
    expect(grid).toContain('.upsert(droppedWorkoutRow({ athleteId, groupId, dateKey, workoutId: workout.workoutId, createdBy: user.id }), { onConflict: "athlete_id,scheduled_date" })');
  });
  it("the open day's form starts again from what was saved, so the old note is not left in the box to be saved back", () => {
    expect(grid).toContain("key={`${expandedData.dateKey}:${expandedData.assignmentWorkoutId ?? \"\"}:${expandedData.assignmentNote}`}");
  });
  it("the coach is asked first when the client already logged that workout, and saying no changes nothing", () => {
    expect(ALREADY_LOGGED_CONFIRM).toBe("This client already logged this workout. Put it on this day anyway?");
    const drop = grid.slice(grid.indexOf("async function handleDropWorkout"), grid.indexOf("return (", grid.indexOf("async function handleDropWorkout")));
    const ask = drop.indexOf("const { doneAt } = await loadDoneAt(supabase, athleteId, [workout.workoutId]);");
    const confirm = drop.indexOf("if (doneAt.has(workout.workoutId) && !(await confirmDialog({ message: ALREADY_LOGGED_CONFIRM");
    const write = drop.indexOf('.from("workout_assignments")');
    expect(ask).toBeGreaterThan(-1);
    expect(confirm).toBeGreaterThan(ask);
    expect(write).toBeGreaterThan(confirm);
    // "no": the dimmed cell is cleared and nothing is written or refreshed
    expect(drop.slice(confirm, write)).toContain("setAssigning(null);\n        return;");
  });
});

describe("Home and the client's calendar agree on a workout the coach put on a day", () => {
  const day = (d: number) => new Date(2026, 11, d);
  const TODAY = day(6);
  const assigned = new Map<string, AssignedWorkout>([["2026-12-03", { workoutId: "u7", title: "Undated Day 7", note: null }]]);
  it("the calendar asks whether the assigned workout is done, also when its program has no dates", () => {
    const dated = [{ unscheduled: false, scheduled: [{ workoutId: "d1" }, { workoutId: "d2" }], all: [] }] as unknown as ProgramDayContext[];
    expect(calendarDoneLookupIds(dated, assigned).sort()).toEqual(["d1", "d2", "u7"]);
    expect(calendarDoneLookupIds([], assigned)).toEqual(["u7"]);
    // a workout that is both in a dated program and put on a day is asked about once
    expect(calendarDoneLookupIds(dated, new Map([["2026-12-03", { workoutId: "d1", title: "x", note: null }]])).sort()).toEqual(["d1", "d2"]);
    expect(read("lib/client-calendar.ts")).toContain("assignedRead.then((a) => loadDoneAt(supabase, athleteId, calendarDoneLookupIds(dated, a)))");
  });
  it("logged: done on its day, not missed; not logged and the day has passed: missed", () => {
    const dates = [day(3)];
    const done = buildCalendarDays({ dated: [], loggedIds: new Set(["u7"]), assigned, logged: [], bookings: [] }, dates, TODAY);
    expect(done.get("2026-12-03")!.workouts.map((w) => [w.workoutId, w.status])).toEqual([["u7", "done"]]);
    const missed = buildCalendarDays({ dated: [], loggedIds: new Set(), assigned, logged: [], bookings: [] }, dates, TODAY);
    expect(missed.get("2026-12-03")!.workouts.map((w) => [w.workoutId, w.status])).toEqual([["u7", "missed"]]);
  });
});
