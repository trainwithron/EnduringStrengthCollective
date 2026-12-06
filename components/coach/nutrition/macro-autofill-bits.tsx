import { mismatchLine, WORKED_OUT_NOTE, type MacroAutofill } from "@/lib/macro-autofill";

// The shared look of the worked-out field (lib/macro-autofill.ts, wired by lib/use-macro-draft.ts) in the target forms: its number in a muted style and a small "worked out" next to its label.
export function WorkedOutTag({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span className="ml-1 font-body text-[11px] normal-case tracking-normal text-steel" data-worked-out>
      ({WORKED_OUT_NOTE})
    </span>
  );
}

export function MacroMismatchLine({ fill }: { fill: MacroAutofill }) {
  const line = mismatchLine(fill);
  if (!line) return null;
  return (
    <p className="font-body text-xs text-steel" data-macro-mismatch>
      {line}
    </p>
  );
}
