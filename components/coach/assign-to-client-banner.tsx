"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createBrowserClient } from "@/lib/supabase/client";
import { assignProgramToClient, isImportRefusal } from "@/lib/program-duplication";
import { startNewAddress } from "@/lib/client-draft";
import { loadAssignNotices } from "@/lib/assign-notice-load";

// A program started from a client's page belongs to the coach until they assign it. While it is nobody's, one line says so and one button gives that client their own copy (the same
// assign the client's profile uses; the program stays in the coach's list). Shown only while the program has no client and the client came from the address of a page the coach built it from.
export function AssignToClientBanner({
  programId,
  clientId,
  clientGroupId,
  firstName,
  alreadyAssigned,
  aiDraft,
  reopened = false,
}: {
  programId: string;
  clientId: string;
  clientGroupId: string;
  firstName: string;
  alreadyAssigned: boolean;
  aiDraft: boolean;
  // Build program opened this draft instead of making a new one (step 229).
  reopened?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(alreadyAssigned);
  const [error, setError] = useState<string | null>(null);
  // What is on file now for this client (under 18, no birthdate, a flagged screening, on hold), the same notes the Assign screen shows before a program goes (workflow audit, Dec 6).
  const [notices, setNotices] = useState<string[]>([]);
  useEffect(() => {
    if (done) return;
    let cancelled = false;
    void loadAssignNotices(createBrowserClient(), [{ id: clientId, name: firstName }]).then((next) => {
      if (!cancelled) setNotices(next);
    });
    return () => {
      cancelled = true;
    };
  }, [clientId, firstName, done]);

  async function assign() {
    setBusy(true);
    setError(null);
    const result = await assignProgramToClient(createBrowserClient(), { sourceProgramId: programId, destinationGroupId: clientGroupId, athleteId: clientId });
    setBusy(false);
    if ("error" in result) {
      setError(isImportRefusal(result.error) ? result.error : "Couldn't assign it. Try again.");
      return;
    }
    setDone(true);
    router.refresh();
  }

  return (
    <div className="mb-4 border border-steel/25 bg-surface/40 p-3 flex flex-wrap items-center gap-3" role="region" aria-label={`Assign to ${firstName}`}>
      {done ? (
        <p className="font-body text-sm text-positive" role="status">
          Assigned to {firstName}.
        </p>
      ) : (
        <>
          <p className="font-body text-sm text-steel">
            Not assigned yet. {firstName} can&apos;t see this.
            {aiDraft && " Sign it off first."}
          </p>
          <button
            type="button"
            onClick={assign}
            disabled={busy || aiDraft}
            className="inline-flex items-center justify-center min-h-11 px-4 font-body text-sm bg-rust text-graphite disabled:opacity-50"
          >
            {busy ? "Assigning…" : `Assign to ${firstName}`}
          </button>
          {notices.length > 0 && (
            <div className="w-full border border-rust/40 bg-rust/5 p-3" role="note" data-assign-notices>
              {notices.map((n, i) => (
                <p key={i} className="font-body text-xs text-chalk leading-snug">
                  {n}
                </p>
              ))}
            </div>
          )}
          {reopened && (
            <p className="font-body text-sm text-steel w-full">
              This is the draft you started for {firstName}.{" "}
              <Link href={startNewAddress({ id: clientId, groupId: clientGroupId })} prefetch={false} className="text-rust-ink underline underline-offset-2">
                Start a new one instead
              </Link>
            </p>
          )}
        </>
      )}
      {error && (
        <p className="font-body text-sm text-rust-ink w-full" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
