// Audit stand-in (scripts/meal-audit/run.mjs aliases the app module to this file). Nothing here touches the database.
import type { AiCallMeta } from "@/lib/ai-usage";
import { BudgetExceeded, costOf, ledger } from "../ledger";

export interface UsageHandle {
  complete: (result: { model?: string; inputTokens?: number; outputTokens?: number; status: "ok" | "truncated" | "error"; errorClass?: string }) => Promise<void>;
}

// Instead of a row in ai_usage_log per call: a line in the audit ledger, and the spend cap checked before the call goes out.
export async function reserveAiCall(meta: AiCallMeta): Promise<UsageHandle> {
  if (ledger.total() >= ledger.capUsd) throw new BudgetExceeded(ledger.total());
  const started = Date.now();
  return {
    complete: async (r) => {
      ledger.calls.push({
        feature: String(meta.feature),
        tag: ledger.tag,
        model: r.model ?? null,
        inputTokens: r.inputTokens ?? 0,
        outputTokens: r.outputTokens ?? 0,
        status: r.status,
        costUsd: costOf(r.model ?? null, r.inputTokens ?? 0, r.outputTokens ?? 0),
        ms: Date.now() - started,
        requestChars: ledger.lastRequest.chars,
        maxTokens: ledger.lastRequest.maxTokens,
        ...(ledger.keepRaw ? { raw: ledger.lastRaw } : {}),
      });
    },
  };
}
