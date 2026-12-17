// The coach's own Home shows ONE workout to start (Ron, Dec 17: every program had its own Start button in Today, then sat again in two lists under it). It is the one from the program trained last; the others are
// one tap away in "Your programs" right under it, which opens the same page their Start button did. What is already done today stays, and so does anything put on today with a note.
// A client's Home is not touched by this: what their coach has on today all stays.
export function ownTodaySessions<T extends { programId: string; status: string; note?: string | null }>(sessions: T[], workouts: readonly { id: string; program_id: string }[], doneAt: ReadonlyMap<string, string>): T[] {
  const planned = sessions.filter((s) => s.status === "planned" && !s.note);
  if (planned.length < 2) return sessions;
  const last = new Map<string, string>();
  for (const w of workouts) {
    const at = doneAt.get(w.id);
    if (at && at > (last.get(w.program_id) ?? "")) last.set(w.program_id, at);
  }
  const lead = planned.reduce((best, s) => ((last.get(s.programId) ?? "") > (last.get(best.programId) ?? "") ? s : best));
  return sessions.filter((s) => s === lead || !planned.includes(s));
}
