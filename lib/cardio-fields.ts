import { defaultTrackedFieldsFor, isCarryName, type TrackedField } from "@/lib/exercise-fields";

// Cardio in the workout logger (Ron, Dec 7: "Can we add a cardio button [to] the cardio exercises on the app workout logger": an Assault Bike asked for reps and pounds). Cardio is logged as
// time and distance: an exercise added or swapped in during a workout starts that way, and every cardio exercise has a Cardio button that switches it (a program may still ask for reps or pounds).
export const CARDIO_FIELDS: TrackedField[] = ["time", "distance"];

const CARDIO =
  /\b(?:bikes?|biking|cycling|airdyne|peloton|spin(?:ning)? class|rowers?|rowing(?: machine)?|row ?ergs?|bike ?ergs?|ski ?ergs?|ergs?|ergometers?|treadmills?|ellipticals?|arc trainer|stair ?(?:master|climbers?|climb(?:ing)?|stepper|mill)|stairs|step ?mill|versa ?climber|jacob['’]?s ladder|(?:jump|skipping) rope|battle ropes?|runs?|running|jog(?:s|ging)?|sprints?|swim(?:ming)?|walks?|walking|hik(?:e|es|ing)|ruck(?:s|ing)?|cardio|conditioning|zone 2)\b/i;
// Names that hold one of those words and are a lift, a drill or a band walk.
const NOT_CARDIO =
  /\b(?:lunges?|squats?|press(?:es)?|curls?|raises?|crunch(?:es)?|kicks?|planks?|deadlifts?|rdls?|push[- ]?ups?|pull[- ]?ups?|step[- ]?ups?|rows|drills?|skips?|starts?|sled|band(?:ed)?|monster|lateral|crab|bear|duck|wall|hand walks?|inchworm|stretch(?:es)?|mobility|cars?|(?:heel|toe|tip ?toe) walks?|walk[- ]?outs?|t-?bar|barbell|dumbbell|kettlebell|cable|seated row(?:ing)?|chest[- ]supported|plate|hammer)\b/i;

export function isCardioName(name: string | null | undefined): boolean {
  const n = (name ?? "").trim();
  return n !== "" && CARDIO.test(n) && !NOT_CARDIO.test(n) && !isCarryName(n);
}

// "Rowing Machine" is also what some coaches call a seated row (it has been logged as 8 reps at 180 lb), so it starts as it always has and the button switches it.
const startsAsCardio = (name: string | null | undefined) => isCardioName(name) && !/\browing machine\b/i.test(name ?? "");

// What an exercise added during a workout starts with.
export const loggerFieldsFor = (name: string | null | undefined): TrackedField[] => (startsAsCardio(name) ? CARDIO_FIELDS.slice() : defaultTrackedFieldsFor(name));

const same = (a: readonly string[], b: readonly string[]) => new Set(a).size === new Set(b).size && a.every((f) => b.includes(f));

// An exercise swapped during a workout: its fields follow the new name while they are still a starting set for the old one; fields someone chose stay (null).
export function loggerFieldsAfterSwap(oldName: string | null | undefined, newName: string | null | undefined, current: readonly string[] | null | undefined): TrackedField[] | null {
  const now = current ?? [];
  const untouched = [defaultTrackedFieldsFor(oldName), ...(isCardioName(oldName) ? [CARDIO_FIELDS] : [])].some((start) => same(now, start));
  const next = loggerFieldsFor(newName);
  return untouched && !same(now, next) ? next : null;
}

// Logged as cardio now: a time or a distance, and no reps or pounds to fill in.
export const loggedAsCardio = (fields: readonly string[]): boolean => fields.some((f) => f === "time" || f === "distance") && !fields.includes("reps") && !fields.includes("weight");

// The Cardio button: on gives time and distance, off gives reps and weight; anything else tracked (RPE, pace, rest) stays.
export function cardioSwitched(fields: readonly TrackedField[]): TrackedField[] {
  const [from, to]: TrackedField[][] = loggedAsCardio(fields) ? [CARDIO_FIELDS, ["reps", "weight"]] : [["reps", "weight"], CARDIO_FIELDS];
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
