// Part B: 20 requests to the AI program builder, each for an invented client (no real person's data), typed the way coaches type them. The builder chat asks for the
// weeks, session length and equipment when the words leave them out; `answers` are the taps the coach would give. `expect` is what a correct build has to keep.

export type Equipment = "full" | "dumbbells" | "home-db-bands" | "bodyweight" | "hotel";

export interface BuildCase {
  id: string;
  request: string;
  answers?: string[];
  client: { age: number; sex: "male" | "female"; level: "beginner" | "intermediate" | "advanced"; note?: string } | null;
  expect: {
    days: number;
    weeks: number;
    mobilityDays?: number;
    maxMinutes?: number;
    equipment: Equipment;
    // names that must not appear (an exclusion or an injury), as patterns
    forbid?: { pattern: string; why: string }[];
    youth?: boolean;
    goal: "strength" | "hypertrophy" | "fat loss" | "general" | "sport" | "return from injury";
  };
}

export const BUILD_CASES: BuildCase[] = [
  { id: "B01", request: "3 day full body strength program for a beginner, full gym, 60 minute sessions, 1 week", client: { age: 34, sex: "male", level: "beginner" }, expect: { days: 3, weeks: 1, maxMinutes: 60, equipment: "full", goal: "strength" } },
  { id: "B02", request: "4 day upper/lower hypertrophy split, full gym, 75 minute sessions, 2 weeks", client: { age: 29, sex: "female", level: "intermediate" }, expect: { days: 4, weeks: 2, maxMinutes: 75, equipment: "full", goal: "hypertrophy" } },
  // Ron's own words (Nov 23)
  { id: "B03", request: "I want a 5 day split, 3 days a week full body and on the days in between core, cardio and mobility. Full gym, 60 minutes, 1 week", client: { age: 41, sex: "male", level: "intermediate" }, expect: { days: 5, weeks: 1, mobilityDays: 2, maxMinutes: 60, equipment: "full", goal: "general" } },
  { id: "B04", request: "2 days a week general fitness, she's 62, home with dumbbells only, 45 minutes max, 1 week", client: { age: 62, sex: "female", level: "beginner" }, expect: { days: 2, weeks: 1, maxMinutes: 45, equipment: "dumbbells", goal: "general" } },
  { id: "B05", request: "3 days a week fat loss, home with dumbbells only, 45 minutes max, 1 week", client: { age: 38, sex: "female", level: "intermediate" }, expect: { days: 3, weeks: 1, maxMinutes: 45, equipment: "dumbbells", goal: "fat loss" } },
  { id: "B06", request: "4 day strength program, no barbell squats, his back. Full gym, 60 minute sessions, 2 weeks", client: { age: 45, sex: "male", level: "advanced", note: "Low back: flares up with barbell back squats. Deadlifts from a trap bar are fine." }, expect: { days: 4, weeks: 2, maxMinutes: 60, equipment: "full", forbid: [{ pattern: "\\b(barbell back squat|back squat|barbell box squat|front squat|zercher)\\b", why: "no barbell squats (his back)" }], goal: "strength" } },
  { id: "B07", request: "3 day program for a high school pitcher in season, full gym, 60 minutes, 1 week", client: { age: 16, sex: "male", level: "intermediate", note: "Baseball pitcher, in season." }, expect: { days: 3, weeks: 1, maxMinutes: 60, equipment: "full", youth: true, goal: "sport" } },
  { id: "B08", request: "bodyweight only, 3 days a week, general fitness, 30 minute sessions, 1 week", client: { age: 27, sex: "female", level: "beginner" }, expect: { days: 3, weeks: 1, maxMinutes: 30, equipment: "bodyweight", goal: "general" } },
  { id: "B09", request: "6 day push pull legs for hypertrophy, full gym, 75 minutes, 1 week", client: { age: 31, sex: "male", level: "advanced" }, expect: { days: 6, weeks: 1, maxMinutes: 75, equipment: "full", goal: "hypertrophy" } },
  { id: "B10", request: "hotel gym for 3 days a week: dumbbells up to 50 lb, a treadmill and one cable machine. 45 minutes, 1 week", client: { age: 36, sex: "male", level: "intermediate" }, expect: { days: 3, weeks: 1, maxMinutes: 45, equipment: "hotel", goal: "general" } },
  { id: "B11", request: "bad left shoulder, coming back from it. 3 days a week, full gym, 60 minutes, no overhead pressing, 1 week", client: { age: 39, sex: "male", level: "intermediate", note: "Left shoulder impingement, cleared to train, no overhead pressing for now." }, expect: { days: 3, weeks: 1, maxMinutes: 60, equipment: "full", forbid: [{ pattern: "\\b(overhead press|military press|strict press|push press|z press|shoulder press|arnold press|viking press|landmine standing press|single arm landmine press|clean and jerk|handstand)\\b", why: "no overhead pressing (left shoulder)" }], goal: "return from injury" } },
  { id: "B12", request: "4 days a week strength for a 16-year-old soccer player, new to the weight room. Full gym, 60 minutes, 1 week", client: { age: 16, sex: "female", level: "beginner", note: "Club soccer, new to lifting." }, expect: { days: 4, weeks: 1, maxMinutes: 60, equipment: "full", youth: true, goal: "sport" } },
  { id: "B13", request: "2 day full body for a busy dad, full gym, 45 minutes max, 2 weeks", client: { age: 42, sex: "male", level: "intermediate" }, expect: { days: 2, weeks: 2, maxMinutes: 45, equipment: "full", goal: "general" } },
  { id: "B14", request: "5 day bro split for hypertrophy, full gym, 60 minutes, 1 week", client: { age: 26, sex: "male", level: "intermediate" }, expect: { days: 5, weeks: 1, maxMinutes: 60, equipment: "full", goal: "hypertrophy" } },
  { id: "B15", request: "3 days a week, back to lifting after ACL surgery, cleared by PT. Full gym, no jumping, 45 minutes, 1 week", client: { age: 24, sex: "female", level: "beginner", note: "Right ACL reconstruction 9 months ago, cleared by PT for strength work, no plyometrics yet." }, expect: { days: 3, weeks: 1, maxMinutes: 45, equipment: "full", forbid: [{ pattern: "\\b(jump|jumps|bound|bounding|plyo|depth|broad jump|box jump|skater|sprint)\\b", why: "no jumping (ACL)" }], goal: "return from injury" } },
  { id: "B16", request: "4 day upper lower for fat loss, home with dumbbells and bands only, 45 minutes, 1 week", client: { age: 33, sex: "female", level: "beginner" }, expect: { days: 4, weeks: 1, maxMinutes: 45, equipment: "home-db-bands", goal: "fat loss" } },
  { id: "B17", request: "3 day full body for a 62-year-old woman with osteoporosis, full gym, 45 minutes, 1 week", client: { age: 62, sex: "female", level: "beginner", note: "Osteopenia/osteoporosis in the spine (doctor's note). Avoid loaded spinal flexion and twisting." }, expect: { days: 3, weeks: 1, maxMinutes: 45, equipment: "full", forbid: [{ pattern: "\\b(sit-up|sit up|russian twist|crunch|woodchop|toe touch|jefferson|good ?morning)\\b", why: "no loaded flexion or twisting (osteoporosis)" }], goal: "general" } },
  { id: "B18", request: "5 day program, 3 lifting days and 2 mobility days, full gym, 60 minutes, 1 week", client: { age: 35, sex: "male", level: "intermediate" }, expect: { days: 5, weeks: 1, mobilityDays: 2, maxMinutes: 60, equipment: "full", goal: "general" } },
  { id: "B19", request: "3 days a week athletic performance for a college basketball player, full gym, 75 minutes, 2 weeks", client: { age: 20, sex: "male", level: "advanced", note: "College basketball, off season." }, expect: { days: 3, weeks: 2, maxMinutes: 75, equipment: "full", goal: "sport" } },
  // Ron's everyday phrasing, with the plan questions answered by taps
  { id: "B20", request: "build me a 4 day program for Oliver, he wants to get stronger and lose some weight", answers: ["1 week", "60 minute sessions", "full gym"], client: { age: 37, sex: "male", level: "intermediate" }, expect: { days: 4, weeks: 1, maxMinutes: 60, equipment: "full", goal: "strength" } },
];

// The equipment a name needs, read from its words. A band version is a band (never a cable); a dumbbell or kettlebell version of a barbell lift is that implement.
export function equipmentClasses(name: string): string[] {
  const n = name.toLowerCase();
  const out = new Set<string>();
  const band = /\b(band|banded)\b/.test(n);
  const db = /\b(dumbbell|db|goblet|renegade)\b/.test(n);
  const kb = /\b(kettlebell|kb)\b/.test(n);
  if (band) out.add("band");
  if (db) out.add("dumbbell");
  if (kb) out.add("kettlebell");
  if (/\b(barbell|bb|ez bar|trap bar|hex bar|zercher|safety bar|landmine|smith|military press|clean and jerk|snatch|push press|good ?morning|viking press)\b/.test(n)) out.add("barbell");
  if (!db && !kb && !band && /\b(back squat|front squat|box squat|bench press|deadlift|hip thrust|overhead press|strict press)\b/.test(n) && !/\b(single leg|bodyweight|cossack|b stance)\b/.test(n)) out.add("barbell");
  if (!band && /\b(cable|lat pulldown|pushdown|woodchop|pallof|face pull|pulldown)\b/.test(n)) out.add("cable");
  if (/\b(machine|leg press|leg extension|leg curl|hamstring curl|hammer strength|pec deck|pec fly|chest press|belt squat|hack squat|megamass|iso lateral|assault bike|rower|rowing machine|skierg|treadmill|glute-ham|ghd|reverse hyper|sled)\b/.test(n)) out.add("machine");
  if (/\b(pull-?ups?|chin-?ups?|hanging|toes to bar|muscle-?up)\b/.test(n) || (/\bdips?\b/.test(n) && !/\bbench dips?\b/.test(n))) out.add("pullupBar");
  if (/\b(bench|incline|step up|step-up|box)\b/.test(n)) out.add("bench");
  return [...out];
}

// (kept for reference: the first run's patterns, replaced by equipmentClasses above)
export const EQUIPMENT_WORDS: Record<string, RegExp> = {
  barbell: /\b(barbell|bb|ez bar|trap bar|hex bar|zercher|safety bar|landmine|smith|front squat|back squat|bench press(?! \(dumbbell)|deadlift(?!.*dumbbell)|military press|clean|snatch|push press|good ?morning|hip thrust(?!.*(dumbbell|bodyweight)))\b/i,
  cable: /\b(cable|pulldown|pull-down|face pull|pushdown|woodchop|pallof|rope)\b/i,
  machine: /\b(machine|leg press|leg extension|leg curl|hamstring curl|hammer strength|pec deck|pec fly|chest press|belt squat|hack squat|megamass|iso lateral|assault bike|rower|rowing machine|skierg|treadmill|glute-ham|ghd|reverse hyper|sled)\b/i,
  pullupBar: /\b(pull-?up|chin-?up|hanging|toes to bar|muscle-?up)\b/i,
  kettlebell: /\b(kettlebell|kb)\b/i,
  band: /\b(band|banded)\b/i,
  dumbbell: /\b(dumbbell|db|goblet|renegade)\b/i,
  bench: /\b(bench|incline|step up|box)\b/i,
};

// What each equipment setting allows.
export const ALLOWED: Record<Equipment, string[]> = {
  full: ["barbell", "cable", "machine", "pullupBar", "kettlebell", "band", "dumbbell", "bench"],
  dumbbells: ["dumbbell", "bench"],
  "home-db-bands": ["dumbbell", "band", "bench"],
  bodyweight: [],
  hotel: ["dumbbell", "cable", "bench"],
};
