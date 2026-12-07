"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { validDateOfBirth } from "@/lib/dob-gate";
import { birthdayText, CHECK_THE_YEAR, yearLooksWrong } from "@/lib/client-birthday";
import { confirmDialog } from "@/components/shared/confirm-dialog";

// The client's birthday on their page, with a way for the coach to correct it (Ron, Dec 7). The client cannot change it once it is saved, so a wrong year used to stop them for good.
export function ClientBirthday({ athleteId, date, clientName }: { athleteId: string; date: string | null; clientName: string }) {
  const router = useRouter();
  const inputId = useId();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(date ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (busy) return;
    setError(null);
    if (!validDateOfBirth(value)) return setError("Enter a real date of birth.");
    if (yearLooksWrong(value)) return setError(CHECK_THE_YEAR);
    if (value === date) return setEditing(false);
    if (date && !(await confirmDialog({ message: `Change ${clientName}'s birthday from ${birthdayText(date)} to ${birthdayText(value)}? The app treats them as that age from now on.`, confirmLabel: "Change birthday" }))) return;
    setBusy(true);
    try {
      const res = await fetch("/api/clients/birthday", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ athleteId, date: value }) });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) setError(d.error ?? "That didn't save. Try again.");
      else {
        setEditing(false);
        router.refresh();
      }
    } catch {
      setError("That didn't save. Try again.");
    }
    setBusy(false);
  }

  if (!editing) {
    return (
      <p className="font-body text-sm text-chalk" data-client-birthday>
        Birthday: {date ? birthdayText(date) : "not on file"}{" "}
        <button
          type="button"
          onClick={() => {
            setValue(date ?? "");
            setError(null);
            setEditing(true);
          }}
          className="min-h-11 px-2 text-rust-ink underline"
        >
          {date ? "Change" : "Add"}
        </button>
      </p>
    );
  }
  return (
    <div data-client-birthday>
      <label htmlFor={inputId} className="font-body text-sm text-chalk block mb-1">
        Birthday
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input id={inputId} type="date" value={value} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setValue(e.target.value)} className="h-11 bg-surface border border-steel/30 text-chalk px-3 font-body focus:outline-none focus:border-rust" />
        <button type="button" onClick={save} disabled={!value || busy} className="h-11 px-4 bg-rust text-graphite font-body text-sm font-medium disabled:opacity-40">
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => setEditing(false)} disabled={busy} className="h-11 px-3 font-body text-sm text-steel underline">
          Cancel
        </button>
      </div>
      {error && (
        <p className="font-body text-xs text-rust-ink mt-1" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
