"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@/lib/supabase/client";
import { confirmDialog } from "@/components/shared/confirm-dialog";
import { signOffProgram } from "@/components/coach/ai-draft-banner";
import { SLOT_ACTIVE_BLOCKED } from "@/lib/slot-templates";
import { checked } from "@/lib/checked-write";

const ACTIVATE_FAILED = "Couldn't make this program active. It is still not active. Try again.";
const DEACTIVATE_FAILED = "Couldn't turn this program off. It is still active. Try again.";

// Activation is per program. A coach can run several programs for the same
// client at once (their main programming, a mobility program for off days,
// a warm-up flow), so activating or deactivating this one never touches any
// other program — shared or personal.
export function ProgramActiveToggle({
  programId,
  isActive,
  aiDraft = false,
  programName = "this program",
  unassigned = false,
}: {
  programId: string;
  isActive: boolean;
  // An AI-built program that is not signed off yet: the switch becomes "Draft: sign off", which makes it active in one step (a draft can never be made active any other way).
  aiDraft?: boolean;
  programName?: string;
  // Not for one client: while it is not active it is simply in the coach's library (nobody sees it), not "inactive".
  unassigned?: boolean;
}) {
  const [optimisticActive, setOptimisticActive] = useState(isActive);
  const router = useRouter();

  async function handleSignOff() {
    if (!(await confirmDialog({ message: `Sign off "${programName}" and make it active? Clients it is assigned to will see it.`, confirmLabel: "Sign off" }))) return;
    if (await signOffProgram(programId)) router.refresh();
  }

  async function handleToggle() {
    const nextActive = !optimisticActive;
    const supabase = createBrowserClient();
    // A template with slots is a placeholder, not a program anyone can follow: it is never made active (a team would see "Slot: Hinge" as an exercise).
    if (nextActive) {
      const { count } = await supabase
        .from("group_workout_exercises")
        .select("id, workouts!inner ( program_id )", { count: "exact", head: true })
        .eq("is_slot", true)
        .eq("workouts.program_id", programId);
      if ((count ?? 0) > 0) {
        await confirmDialog({ message: SLOT_ACTIVE_BLOCKED, confirmLabel: "OK" });
        return;
      }
    }
    // Flip the label instantly. If the save fails (an error, or a save the database quietly refused: no row came back), the label goes back and the coach is told.
    setOptimisticActive(nextActive);
    const saved = await checked(supabase.from("programs").update({ is_active: nextActive }).eq("id", programId).select("id"), { expectRows: true });
    if (!saved.ok) {
      setOptimisticActive(!nextActive);
      await confirmDialog({ message: nextActive ? ACTIVATE_FAILED : DEACTIVATE_FAILED, confirmLabel: "OK" });
      return;
    }
    router.refresh();
  }

  if (aiDraft) {
    return (
      <button type="button" onClick={handleSignOff} className="font-body text-xs shrink-0 text-rust-ink underline underline-offset-2">
        AI draft: sign off
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      className={`font-body text-xs shrink-0 transition-colors ${
        optimisticActive ? "text-moss active:text-steel" : "text-steel active:text-rust-ink"
      }`}
    >
      {optimisticActive ? "Active" : unassigned ? "In your library" : "Set active"}
    </button>
  );
}
