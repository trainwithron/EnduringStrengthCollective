import { CARDIO_TRACKED_FIELDS, DEFAULT_TRACKED_FIELDS, defaultTrackedFieldsFor, isCardioName, type TrackedField } from "@/lib/exercise-fields";

// Cardio in the workout logger (Ron, Dec 7: "Can we add a cardio button [to] the cardio exercises on the app workout logger": an Assault Bike asked for reps and pounds). Cardio is logged as
// time and distance (which names, and what they start with: lib/exercise-fields.ts), and every cardio exercise has a Cardio button that switches it (a program may still ask for reps or pounds).

const same = (a: readonly string[], b: readonly string[]) => new Set(a).size === new Set(b).size && a.every((f) => b.includes(f));

// An exercise swapped during a workout: its fields follow the new name while they are still a starting set for the old one; fields someone chose stay (null).
export function loggerFieldsAfterSwap(oldName: string | null | undefined, newName: string | null | undefined, current: readonly string[] | null | undefined): TrackedField[] | null {
  const now = current ?? [];
  const untouched = [defaultTrackedFieldsFor(oldName), ...(isCardioName(oldName) ? [CARDIO_TRACKED_FIELDS, DEFAULT_TRACKED_FIELDS] : [])].some((start) => same(now, start));
  const next = defaultTrackedFieldsFor(newName);
  return untouched && !same(now, next) ? next : null;
}

// Logged as cardio now: a time or a distance, and no reps or pounds to fill in.
export const loggedAsCardio = (fields: readonly string[]): boolean => fields.some((f) => f === "time" || f === "distance") && !fields.includes("reps") && !fields.includes("weight");

// The Cardio button: on gives time and distance, off gives reps and weight; anything else tracked (RPE, pace, rest) stays.
export function cardioSwitched(fields: readonly TrackedField[]): TrackedField[] {
  const [from, to]: TrackedField[][] = loggedAsCardio(fields) ? [CARDIO_TRACKED_FIELDS, ["reps", "weight"]] : [["reps", "weight"], CARDIO_TRACKED_FIELDS];
  return [...to, ...fields.filter((f) => !from.includes(f) && !to.includes(f))];
}

// A cardio time reads as minutes and seconds (1200 is 20:00), and is typed on the number pad like a kitchen timer: 2000 is 20:00, 130 is 1:30, 45 is 0:45.
export const CLOCK_LABEL = "Min:sec";
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
export function clockTyped(text: string): string {
  const digits = text.replace(/\D/g, "").replace(/^0+/, "").slice(0, 5);
  return digits === "" ? "" : `${digits.slice(0, -2) || "0"}:${digits.slice(-2).padStart(2, "0")}`;
}
// "" for an empty box, else the seconds as text (checked like any other time).
export function clockSeconds(text: string): string {
  const m = text.trim().match(/^(\d+):(\d{2})$/);
  return m ? String(Number(m[1]) * 60 + Number(m[2])) : "";
}
