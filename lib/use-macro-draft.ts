"use client";

import { useState, type ChangeEvent, type FocusEvent } from "react";
import { fillMacros, leaveMacro, sittingAutofill, startSitting, typeMacro, withAutofill, type MacroDraft, type MacroKey } from "@/lib/macro-autofill";

// The four fields of one target form (calories, protein, carbs, fat) and the order the coach typed into them this sitting, so every form works out the remaining macro with the same code
// (lib/macro-autofill.ts). `filled` is what is shown and what is saved.
export function useMacroDraft(initial: MacroDraft) {
  const [sitting, setSitting] = useState(() => startSitting(initial));
  const fill = sittingAutofill(sitting);
  const filled = withAutofill(sitting.draft, fill);
  const type = (key: MacroKey, value: string) => setSitting((s) => typeMacro(s, key, value));
  return {
    fill,
    filled,
    type,
    /** Numbers put in by a button: nothing is recomputed until the coach types again. */
    fillIn: (values: Partial<MacroDraft>) => setSitting((s) => fillMacros(s, values)),
    /** One field's input props; the worked-out one is muted (`auto`) and selected on focus so typing replaces it. */
    field: (key: MacroKey) => {
      const auto = fill.key === key && fill.value != null;
      return {
        value: filled[key],
        auto,
        onFocus: auto ? (e: FocusEvent<HTMLInputElement>) => e.currentTarget.select() : undefined,
        onChange: (e: ChangeEvent<HTMLInputElement>) => type(key, e.target.value),
        onBlur: () => setSitting((s) => leaveMacro(s, key)),
      };
    },
  };
}
