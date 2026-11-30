"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@/lib/supabase/client";
import { detectTrainingIntent } from "@/lib/training-intent";
import { checked } from "@/lib/checked-write";

// "Build program" / "New program": the program is made at once and the builder opens. The name is "[First name]'s program" for a client and "New program" in the library; it is editable at the
// top of the builder. Nothing is asked first. (Made when the page opens in the browser, never by a prefetch.)
// The programs started in the last few seconds, by what was asked for. If this page is mounted twice in a row (a page in a workspace pane could be drawn twice as it opened, which
// made two "Sawyer's program" 5 ms apart on Oct 26), the second mount opens the program the first one is making instead of making another.
const startedRecently = new Map<string, { at: number; made: Promise<string | null> }>();
const SAME_START_MS = 5000;

export function startOnce(key: string, make: () => Promise<string | null>, now: number = Date.now()): Promise<string | null> {
  const recent = startedRecently.get(key);
  if (recent && now - recent.at < SAME_START_MS) return recent.made;
  const made = make().then((id) => {
    if (id === null) startedRecently.delete(key);
    return id;
  });
  startedRecently.set(key, { at: now, made });
  return made;
}

export function CreateAndOpenProgram({
  groupId,
  orgProgram = false,
  createdBy,
  athleteId,
  athleteFirstName,
  forClient,
  template = false,
}: {
  groupId: string;
  createdBy: string;
  athleteId: string | null;
  athleteFirstName: string | null;
  // Started from a client's page: the program has no client on it; the builder offers "Assign to [First]".
  forClient?: { id: string; groupId: string } | null;
  // Made from the program library: the organization's own program (0435), never the group's it is stored in.
  orgProgram?: boolean;
  // "New template" on the Templates tab (Nov 30): named "New template", marked a template (programs.is_template, 0476) so it is listed under Templates before its first slot, with a
  // Week 1 Day 1, and opened with the slot adder ready on that day.
  template?: boolean;
}) {
  const router = useRouter();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const asTemplate = template && !athleteId && !forClient;
      const name = asTemplate ? "New template" : (athleteId || forClient) && athleteFirstName ? `${athleteFirstName}'s program` : "New program";
      const id = await startOnce(JSON.stringify([groupId, createdBy, athleteId, forClient?.id ?? null, orgProgram, asTemplate]), async () => {
        const row = { group_id: groupId, name, created_by: createdBy, athlete_id: athleteId, is_active: athleteId !== null, training_intent: detectTrainingIntent(name), ...(orgProgram && athleteId === null ? { org_program: true } : {}) };
        const supabase = createBrowserClient();
        if (asTemplate) {
          const marked: Record<string, unknown> = { ...row, is_template: true };
          let { data: made, error: madeError } = await supabase.from("programs").insert(marked).select("id").single();
          // before step 232 is pasted the column is not there yet: made as before (it is listed under Templates once it has a slot)
          if (madeError && /is_template/.test(madeError.message ?? "")) ({ data: made, error: madeError } = await supabase.from("programs").insert(row).select("id").single());
          if (madeError || !made) return null;
          // Week 1, Day 1, so the slot adder has a day to open on (a failure here still opens the builder, where a week can be added)
          await checked(supabase.from("workouts").insert({ program_id: made.id, group_id: groupId, title: "Day 1", week_number: 1, day_index: 1 }));
          return made.id as string;
        }
        // A draft started for a client says which client (step 229), so the next Build program for them opens it instead of making another.
        const withClient: Record<string, unknown> = forClient ? { ...row, for_client_id: forClient.id } : row;
        let { data, error: insertError } = await supabase.from("programs").insert(withClient).select("id").single();
        // before step 229 is pasted the column is not there yet: made as before, without the link
        if (insertError && forClient && /for_client_id/.test(insertError.message ?? "")) ({ data, error: insertError } = await supabase.from("programs").insert(row).select("id").single());
        return insertError || !data ? null : (data.id as string);
      });
      if (!id) {
        setError("Couldn't start the program. Try again.");
        started.current = false;
        return;
      }
      if (template && !athleteId && !forClient) {
        router.replace(`/groups/${groupId}/programs/${id}?edit=1&addSlot=1`);
        return;
      }
      router.replace(`/groups/${groupId}/programs/${id}?edit=1${forClient ? `&forClient=${forClient.id}&clientGroup=${forClient.groupId}` : ""}`);
    })();
  }, [groupId, createdBy, athleteId, athleteFirstName, forClient, orgProgram, template, router]);

  return error ? (
    <div className="p-8">
      <p className="font-body text-sm text-rust-ink" role="alert">
        {error}
      </p>
      <button type="button" onClick={() => router.refresh()} className="mt-3 min-h-11 px-4 border border-rust text-rust-ink font-body text-sm">
        Try again
      </button>
    </div>
  ) : (
    <p className="p-8 font-body text-sm text-steel" role="status">
      Setting up your program…
    </p>
  );
}
