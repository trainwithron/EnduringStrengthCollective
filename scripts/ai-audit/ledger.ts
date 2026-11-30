// Every model call the audit makes, priced with the app's own table (lib/ai-budget.ts). The audit stops before a call once the spend passes the cap.
import { priceFor } from "@/lib/ai-budget";

export interface CallRecord {
  feature: string;
  tag: string;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  status: string;
  costUsd: number;
  ms: number;
  // the size of what was sent (system + user text), as a check on the token counts and an estimate when a call failed
  requestChars: number;
  maxTokens: number;
  // the model's own answer, kept only with --raw (diagnosis)
  raw?: string;
}

export const ledger = {
  calls: [] as CallRecord[],
  capUsd: 15,
  tag: "",
  lastRequest: { chars: 0, maxTokens: 0 },
  keepRaw: false,
  lastRaw: "",
  total(): number {
    return this.calls.reduce((s, c) => s + c.costUsd, 0);
  },
  since(mark: number): { calls: number; inputTokens: number; outputTokens: number; costUsd: number; ms: number } {
    const part = this.calls.slice(mark);
    return {
      calls: part.length,
      inputTokens: part.reduce((s, c) => s + c.inputTokens, 0),
      outputTokens: part.reduce((s, c) => s + c.outputTokens, 0),
      costUsd: part.reduce((s, c) => s + c.costUsd, 0),
      ms: part.reduce((s, c) => s + c.ms, 0),
    };
  },
};

export class BudgetExceeded extends Error {
  constructor(spent: number) {
    super(`The audit's spend reached $${spent.toFixed(2)}, past the $${ledger.capUsd} cap: stopped before the next call.`);
  }
}

export function costOf(model: string | null | undefined, inputTokens: number, outputTokens: number): number {
  const p = priceFor(model ?? null);
  return (inputTokens * p.inputPerMTok + outputTokens * p.outputPerMTok) / 1_000_000;
}
