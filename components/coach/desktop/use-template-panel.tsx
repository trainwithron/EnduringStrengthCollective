"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { createBrowserClient } from "@/lib/supabase/client";
import { useDialogA11y } from "@/lib/use-dialog-a11y";
import { loadAssignableClients, type AssignClient } from "@/lib/assign-clients";
import { assignProgramToClient, duplicateProgram, isImportRefusal } from "@/lib/program-duplication";
import { localDateKey } from "@/lib/timezone";
import { trackedFieldsAfterRename } from "@/lib/exercise-fields";
import type { LadderRung, Level, Side, SlotTier } from "@/lib/slot-templates";
import { readAiJson } from "@/lib/ai-fetch";
import { LikeClientSuggestion } from "@/components/coach/desktop/like-client";
import { PastAiNotes } from "@/components/coach/desktop/past-ai-notes";
import { NOTHING_FITS_MESSAGE, PICK_FAILED_MESSAGE, TEMPLATE_PICK_MAX_TEXT, YOUR_REQUEST_TAG, type TemplatePick } from "@/lib/ai-from-template";
import { LEVELS, MAKE_FAILED_MESSAGE, NO_LADDER_MESSAGE, TAILORED_MARK, buildReview, dayHeading, defaultProgramName, everySlotFilled, isTailored, madeMessage, stepRung, type TemplateSlot } from "@/lib/use-template";

const field = "h-11 w-full bg-graphite border border-steel/30 text-chalk px-2 font-body text-sm focus:outline-none focus:border-rust";

// "Use this template…": pick a level (and a client if you like), look over the exercise chosen for every slot, change any, and make a normal library program with real exercises. The template is never changed.
export function UseTemplatePanel({
  programId,
  programName,
  groupId,
  onClose,
  onChanged,
  initialText = "",
  initialClientId = "",
}: {
  programId: string;
  programName: string;
  groupId: string;
  onClose: () => void;
  onChanged: () => void;
  // Opened from a typed request ("the 30-year-old mom of two template"): the words and the client named in them come with it.
  initialText?: string;
  initialClientId?: string;
}) {
  const [slots, setSlots] = useState<TemplateSlot[] | null>(null);
  const [ladders, setLadders] = useState<Record<string, LadderRung[]>>({});
  const [clients, setClients] = useState<AssignClient[]>([]);
  const [level, setLevel] = useState<Level>("intermediate");
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [clientId, setClientId] = useState("");
  // The chosen client's stored level (null = none yet). It pre-fills the Level, and is stored for them the first time a template is used for them.
  const [storedLevel, setStoredLevel] = useState<Level | null>(null);
  const [changed, setChanged] = useState<Record<string, string>>({});
  // The slots the coach moved by hand (Easier, Harder or the dropdown): marked "changed" while they differ from what the level or Pick for me chose.
  const [moved, setMoved] = useState<Record<string, true>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // "Pick for me": who it is for, the AI's picks with their reasons, and any "worth a look" notes. Nothing is saved until the coach makes the program.
  const [aiText, setAiText] = useState(initialText);
  const [picking, setPicking] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiPicks, setAiPicks] = useState<Record<string, TemplatePick>>({});
  const [aiFlags, setAiFlags] = useState<string[]>([]);
  // "Like Rob": the client the AI should look at as a reference for this request.
  const [referenceId, setReferenceId] = useState<string | null>(null);
  // (a11y audit Dec 5) a real dialog: focus moves in, Tab stays inside, Escape closes (not while a program is being made or picked), focus goes back to what opened it
  const dialogRef = useDialogA11y(true, onClose, undefined, { guard: () => (busy || picking ? "block" : "close") });

  useEffect(() => {
    const supabase = createBrowserClient();
    void (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const { data: rows } = await supabase
        .from("workouts")
        .select("week_number, day_index, group_workout_exercises!inner ( id, exercise_order, movement_pattern_id, slot_side, slot_tier )")
        .eq("program_id", programId)
        .eq("group_workout_exercises.is_slot", true);
      const found: TemplateSlot[] = [];
      for (const w of (rows ?? []) as any[]) {
        for (const e of w.group_workout_exercises ?? []) {
          if (e.movement_pattern_id) found.push({ rowId: e.id, week: w.week_number, day: w.day_index, order: e.exercise_order, patternId: e.movement_pattern_id, patternName: "", side: (e.slot_side as Side | null) ?? null, tier: (e.slot_tier as SlotTier | null) ?? null });
        }
      }
      const patternIds = [...new Set(found.map((s) => s.patternId))];
      const [{ data: patternRows }, { data: rungRows }, assignable] = await Promise.all([
        patternIds.length ? supabase.from("movement_patterns").select("id, name").in("id", patternIds) : Promise.resolve({ data: [] as any[] }),
        patternIds.length ? supabase.from("movement_pattern_exercises").select("movement_pattern_id, exercise_name, difficulty_rank, tier, is_unilateral").in("movement_pattern_id", patternIds) : Promise.resolve({ data: [] as any[] }),
        loadAssignableClients(supabase, user.id, groupId),
      ]);
      const nameById = new Map<string, string>(((patternRows ?? []) as any[]).map((p) => [p.id as string, p.name as string]));
      const byPattern: Record<string, LadderRung[]> = {};
      for (const r of (rungRows ?? []) as any[]) {
        (byPattern[r.movement_pattern_id] ??= []).push({ exerciseName: r.exercise_name, rank: Number(r.difficulty_rank) || 0, tier: (r.tier as SlotTier | null) ?? null, unilateral: !!r.is_unilateral });
      }
      setLadders(byPattern);
      setClients(assignable);
      setSlots(found.map((s) => ({ ...s, patternName: nameById.get(s.patternId) ?? "Pattern" })));
    })();
  }, [programId, groupId]);

  const review = useMemo(() => (slots ? buildReview(slots, ladders, level) : []), [slots, ladders, level]);
  const pickOf = (rowId: string, fallback: string | null) => changed[rowId] ?? fallback;
  const picks = Object.fromEntries(review.map((r) => [r.rowId, pickOf(r.rowId, r.pick)]));
  const shownName = nameTouched ? name : defaultProgramName(programName, level);
  const client = clients.find((c) => c.id === clientId) ?? null;
  const firstName = client ? client.fullName.trim().split(/\s+/)[0] : null;
  const ready = everySlotFilled(review, picks) && shownName.trim() !== "";

  function selectClient(id: string) {
    setClientId(id);
    setStoredLevel(null);
    const picked = clients.find((c) => c.id === id);
    if (!picked) return;
    void createBrowserClient()
      .from("group_memberships")
      .select("training_level")
      .eq("group_id", picked.destinationGroupId)
      .eq("profile_id", picked.id)
      .maybeSingle()
      .then(({ data }) => {
        const stored = ((data as { training_level?: Level | null } | null)?.training_level ?? null) as Level | null;
        setStoredLevel(stored);
        if (stored) {
          setLevel(stored);
          setChanged({});
          setMoved({});
        }
      });
  }

  // Opened with a client already named in the words: that client is chosen once the clients are loaded.
  useEffect(() => {
    if (initialClientId && clients.some((c) => c.id === initialClientId) && !clientId) selectClient(initialClientId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clients]);

  async function pickForMe() {
    if (picking || aiText.trim() === "") return;
    setPicking(true);
    setAiError(null);
    try {
      const response = await fetch("/api/ai/pick-template", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ programId, text: aiText, level, clientId: clientId || null, referenceClientId: referenceId }),
      });
      const data = await readAiJson(response);
      if (!response.ok || !data || !Array.isArray(data.picks)) {
        setAiError(typeof data?.error === "string" ? data.error : PICK_FAILED_MESSAGE);
        return;
      }
      const next: Record<string, string> = {};
      const byRow: Record<string, TemplatePick> = {};
      for (const p of data.picks as TemplatePick[]) {
        byRow[p.rowId] = p;
        // A pick the AI made (or the coach asked for) replaces the level's default; an empty one means nothing on that ladder is safe; no choice from the AI keeps the default.
        if (p.exercise !== null) next[p.rowId] = p.exercise;
      }
      // What was said about this client is kept as a few short notes (nothing is shown or asked).
      if (client) void fetch("/api/learning/notes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "learn", groupId: client.destinationGroupId, athleteId: client.id, text: aiText, corrections: [] }) }).catch(() => {});
      setLevel(data.level as Level);
      setChanged(next);
      setMoved({});
      setAiPicks(byRow);
      setAiFlags(Array.isArray(data.flags) ? (data.flags as string[]) : []);
    } catch {
      setAiError(PICK_FAILED_MESSAGE);
    } finally {
      setPicking(false);
    }
  }

  // One rung down (Easier) or up (Harder) the slot's ladder; the exercise changes at once.
  function choose(rowId: string, exercise: string) {
    setChanged((prev) => ({ ...prev, [rowId]: exercise }));
    setMoved((prev) => ({ ...prev, [rowId]: true }));
  }

  async function make() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const supabase = createBrowserClient();
    let copyId: string | null = null;
    // Once the client has their own copy, nothing is taken back: removing the library copy then would leave the client's copy with its source gone.
    let clientHasCopy = false;
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("not signed in");
      const copy = await duplicateProgram(supabase, { sourceProgramId: programId, destinationGroupId: groupId, createdBy: user.id });
      if ("error" in copy) throw new Error(copy.error);
      copyId = copy.programId;
      // The copy keeps the template's slots; each one is now replaced by the exercise chosen for it (found by its week, day and place in the day), pattern kept.
      const { data: copyRows } = await supabase
        .from("workouts")
        .select("week_number, day_index, group_workout_exercises!inner ( id, exercise_order, exercise_name, tracked_fields )")
        .eq("program_id", copyId)
        .eq("group_workout_exercises.is_slot", true);
      const copyIdByPlace = new Map<string, string>();
      const copySlotById = new Map<string, { name: string; fields: string[] | null }>();
      for (const w of (copyRows ?? []) as any[]) {
        for (const e of w.group_workout_exercises ?? []) {
          copyIdByPlace.set(`${w.week_number}:${w.day_index}:${e.exercise_order}`, e.id as string);
          copySlotById.set(e.id as string, { name: (e.exercise_name as string | null) ?? "", fields: (e.tracked_fields as string[] | null) ?? null });
        }
      }
      for (const r of review) {
        const target = copyIdByPlace.get(`${r.week}:${r.day}:${r.order}`);
        const exercise = picks[r.rowId];
        if (!target || !exercise) throw new Error("slot not found in the copy");
        // A slot filled with a carry or loaded walk logs weight + distance while its fields are still the slot's default (lib/exercise-fields.ts).
        const slot = copySlotById.get(target);
        const fields = slot ? trackedFieldsAfterRename(slot.name, exercise, slot.fields) : null;
        const { error: updateError } = await supabase
          .from("group_workout_exercises")
          .update({ exercise_name: exercise, is_slot: false, slot_side: null, slot_tier: null, display_name: null, ...(fields ? { tracked_fields: fields } : {}) })
          .eq("id", target);
        if (updateError) throw updateError;
      }
      const { error: nameError } = await supabase.from("programs").update({ name: shownName.trim() }).eq("id", copyId);
      if (nameError) throw nameError;
      if (client) {
        const assigned = await assignProgramToClient(supabase, { sourceProgramId: copyId, destinationGroupId: client.destinationGroupId, athleteId: client.id, startDate: localDateKey() });
        if ("error" in assigned) throw new Error(assigned.error);
        clientHasCopy = true;
        // The first time a template is used for this client, the level chosen becomes theirs (change it any time on their profile).
        if (!storedLevel) await supabase.from("group_memberships").update({ training_level: level }).eq("group_id", client.destinationGroupId).eq("profile_id", client.id);
      }
      setDone(madeMessage(shownName.trim()));
      onChanged();
    } catch (err) {
      if (clientHasCopy) {
        // Made and assigned; only the closing steps failed.
        setDone(madeMessage(shownName.trim()));
        onChanged();
      } else {
        // Nothing is kept: the half-made copy is removed again.
        if (copyId) await supabase.from("programs").delete().eq("id", copyId);
        const why = err instanceof Error ? err.message : null;
        setError(isImportRefusal(why) ? (why as string) : MAKE_FAILED_MESSAGE);
      }
    }
    setBusy(false);
  }

  let lastHeading = "";
  return createPortal(
    // data-spot-keep-open: a tap on this backdrop closes the template, not Spotlight behind it (audit P10)
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60" onClick={onClose} data-spot-keep-open>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Use this template" className="w-full sm:max-w-xl bg-graphite border-t sm:border border-steel/30 p-5 max-h-[90dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display font-bold uppercase text-lg leading-none">Use this template</h2>
          <button type="button" onClick={onClose} className="min-h-11 px-2 font-body text-xs text-steel uppercase tracking-wide">
            Close
          </button>
        </div>
        <p className="font-body text-sm text-steel mt-2">Pick a level and the exercises are chosen from your ladders. Look them over, change any, then make the program.</p>

        {done ? (
          <p className="font-body text-sm text-chalk mt-4" role="status">
            {done}
          </p>
        ) : slots === null ? (
          <p className="font-body text-sm text-steel mt-4" role="status">One moment…</p>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
              <label className="font-body text-xs text-steel">
                Level
                <select
                  value={level}
                  onChange={(e) => {
                    setLevel(e.target.value as Level);
                    // A new level re-picks every slot.
                    setChanged({});
                    setMoved({});
                  }}
                  className={`${field} mt-1`}
                >
                  {LEVELS.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="font-body text-xs text-steel">
                For a client (optional)
                <select
                  value={clientId}
                  onChange={(e) => selectClient(e.target.value)}
                  className={`${field} mt-1`}
                >
                  <option value="">No one yet (keep it in my library)</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName}
                    </option>
                  ))}
                </select>
              </label>
              <div className="sm:col-span-2">
                <label className="font-body text-xs text-steel">
                  Who is it for? Anything to work around?
                  <textarea
                    value={aiText}
                    onChange={(e) => setAiText(e.target.value)}
                    maxLength={TEMPLATE_PICK_MAX_TEXT}
                    rows={2}
                    placeholder="e.g. 30-year-old mom of two, limited overhead range of motion, no jumping"
                    className="w-full mt-1 bg-graphite border border-steel/30 text-chalk px-2 py-2 font-body text-sm focus:outline-none focus:border-rust"
                  />
                </label>
                {clientId && client && <PastAiNotes athleteId={clientId} groupId={client.destinationGroupId} />}
                <LikeClientSuggestion text={aiText} groupId={groupId} athleteId={clientId || null} onUse={setReferenceId} />
                <button type="button" onClick={pickForMe} disabled={picking || aiText.trim() === ""} className="mt-2 min-h-11 px-4 border border-rust text-rust-ink font-body text-sm disabled:opacity-40">
                  {picking ? "Picking…" : "Pick for me"}
                </button>
                {aiError && (
                  <p className="font-body text-xs text-rust-ink mt-2" role="alert">
                    {aiError}
                  </p>
                )}
                {aiFlags.length > 0 && (
                  <ul className="mt-2 space-y-1" aria-label="Worth a look">
                    {aiFlags.map((f) => (
                      <li key={f} className="font-body text-xs text-steel">
                        Worth a look: {f}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <label className="font-body text-xs text-steel sm:col-span-2">
                Program name
                <input
                  type="text"
                  value={shownName}
                  onChange={(e) => {
                    setName(e.target.value);
                    setNameTouched(true);
                  }}
                  className={`${field} mt-1`}
                />
              </label>
            </div>

            <div className="mt-4 space-y-1">
              {review.map((r) => {
                const heading = dayHeading(r.week, r.day);
                const showHeading = heading !== lastHeading;
                lastHeading = heading;
                const value = picks[r.rowId] ?? "";
                const ai = aiPicks[r.rowId];
                const easier = stepRung(r.choices, value, -1, ladders[r.patternId] ?? []);
                const harder = stepRung(r.choices, value, 1, ladders[r.patternId] ?? []);
                const tailored = isTailored(!!moved[r.rowId], value, ai?.exercise ?? r.pick);
                return (
                  <div key={r.rowId}>
                    {showHeading && <p className="font-display uppercase text-xs tracking-wide text-steel pt-3 pb-1">{heading}</p>}
                    <div className="border border-steel/20 p-2.5">
                      <p className="font-body text-xs text-steel">
                        {r.label}
                        {tailored && <span className="ml-2 text-rust-ink" data-tailored>{TAILORED_MARK}</span>}
                      </p>
                      {r.choices.length === 0 ? (
                        <p className="font-body text-xs text-rust-ink mt-1" role="alert">
                          {NO_LADDER_MESSAGE}
                        </p>
                      ) : (
                        <div className="flex items-stretch gap-1.5 mt-1">
                          <select value={value} onChange={(e) => choose(r.rowId, e.target.value)} aria-label={`Exercise for ${r.label}`} className={`${field} flex-1 min-w-0`}>
                            {value === "" && (
                              <option value="" disabled>
                                Choose…
                              </option>
                            )}
                            {ai?.source === "request" && ai.exercise && !r.choices.some((c) => c.exerciseName === ai.exercise) && (
                              <option value={ai.exercise}>
                                {ai.exercise} ({YOUR_REQUEST_TAG})
                              </option>
                            )}
                            {r.choices.map((c) => (
                              <option key={c.exerciseName} value={c.exerciseName}>
                                {c.exerciseName}
                              </option>
                            ))}
                          </select>
                          <button type="button" onClick={() => easier && choose(r.rowId, easier)} disabled={!easier} aria-label={`Easier: ${r.label}`} className="min-h-11 px-2.5 border border-steel/30 font-body text-xs text-chalk disabled:opacity-30">
                            Easier
                          </button>
                          <button type="button" onClick={() => harder && choose(r.rowId, harder)} disabled={!harder} aria-label={`Harder: ${r.label}`} className="min-h-11 px-2.5 border border-steel/30 font-body text-xs text-chalk disabled:opacity-30">
                            Harder
                          </button>
                        </div>
                      )}
                      {ai && ai.source === "request" && value === ai.exercise && <p className="font-body text-xs text-rust-ink mt-1">{YOUR_REQUEST_TAG}</p>}
                      {ai && (ai.source === "ai" || ai.source === "request") && value === ai.exercise && ai.reason && <p className="font-body text-xs text-steel mt-1">{ai.reason}</p>}
                      {ai && ai.source === "none" && value === "" && r.choices.length > 0 && (
                        <p className="font-body text-xs text-rust-ink mt-1" role="alert">
                          {NOTHING_FITS_MESSAGE}
                        </p>
                      )}
                      {r.fallback && <p className="font-body text-xs text-steel mt-1">{r.fallback}</p>}
                    </div>
                  </div>
                );
              })}
            </div>

            {error && (
              <p className="font-body text-xs text-rust-ink mt-3" role="alert">
                {error}
              </p>
            )}
            <div className="flex items-center gap-3 mt-4">
              <button type="button" onClick={make} disabled={!ready || busy} className="min-h-12 px-5 bg-rust text-graphite font-body text-sm font-medium disabled:opacity-40">
                {busy ? "Making…" : firstName ? `Make and assign to ${firstName}` : "Make the program"}
              </button>
              <button type="button" onClick={onClose} className="min-h-12 px-3 font-body text-sm text-steel">
                Cancel
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
