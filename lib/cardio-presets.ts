import type { TrackedField } from "@/lib/exercise-fields";

// Starting values for each energy system, from the coach's own stated
// ranges. A single representative value inside each stated range —
// fully editable after applying, same as every other prefilled default
// in this app (e.g. DEFAULT_UNDULATING_WAVE in lib/progression-models.ts).
export interface CardioPreset {
  key: string;
  label: string;
  // What it trains, in plain words: the builder asks "What adaptation are you after?" (Ron, Dec 7).
  goal: string;
  workSeconds: number;
  // null: one steady effort, no rest.
  restSeconds: number | null;
  rounds: number;
}

export const CARDIO_PRESETS: CardioPreset[] = [
  // The steady half of the coach's own "aerobic: continuous or 2-4 min intervals".
  { key: "aerobicBase", label: "Aerobic Base (steady)", goal: "Easy, steady pace. Endurance and recovery.", workSeconds: 1800, restSeconds: null, rounds: 1 },
  { key: "alacticPower", label: "Alactic Power", goal: "All-out bursts, full rest. Top speed and power.", workSeconds: 9, restSeconds: 55, rounds: 8 },
  { key: "alacticCapacity", label: "Alactic Capacity", goal: "Short sprints, short rest. Repeating top speed.", workSeconds: 17, restSeconds: 35, rounds: 10 },
  { key: "glycolytic", label: "Glycolytic", goal: "Hard efforts under a minute. Holding on when it burns.", workSeconds: 45, restSeconds: 90, rounds: 6 },
  { key: "aerobic", label: "Aerobic (intervals)", goal: "Long hard intervals. A bigger engine.", workSeconds: 180, restSeconds: 90, rounds: 4 },
  // High school football's real work:rest ratio is ~1:4 (7s play, 25s
  // between snaps — no TV timeouts, faster tempo than NCAA's ~1:6 or the
  // NFL's ~1:8), and none of the presets above match it. 12 rounds is
  // one series-plus. See football_program_design_and_template memory.
  { key: "hsFootballPlaySim", label: "HS Football Play Sim", goal: "The pace of a drive.", workSeconds: 7, restSeconds: 25, rounds: 12 },
];

// "30:00 steady", "0:45 work / 1:30 rest × 6".
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
export const presetDose = (p: CardioPreset): string => (p.restSeconds == null ? `${clock(p.workSeconds)} steady` : `${clock(p.workSeconds)} work / ${clock(p.restSeconds)} rest × ${p.rounds}`);

// The fields a preset leaves: work and rest, with the distance box kept for cardio (Ron, Dec 7: "default to time and distance").
export const presetFields = (p: CardioPreset, isCardio: boolean): TrackedField[] => ["time", ...(isCardio ? (["distance"] as const) : []), ...(p.restSeconds != null ? (["rest"] as const) : [])];
