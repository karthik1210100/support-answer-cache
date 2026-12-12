import type { Source } from "./cache/answer-cache.ts";

/** One answered question. It holds no text and no customer, so the dashboard cannot leak either. */
export interface Entry { source: Source; ms: number; costUsd: number; savedUsd: number }

/** The wait that `p` percent of customers did not exceed. */
export function percentile(values: readonly number[], p: number): number {
  return values.toSorted((a, b) => a - b)[Math.ceil((values.length * p) / 100) - 1] ?? 0;
}

export function summarise(entries: readonly Entry[]) {
  const bySource: Record<Source, number> = { "same question": 0, "own answer": 0, "similar question": 0, "same moment": 0, model: 0 };
  let costUsd = 0, savedUsd = 0;
  for (const entry of entries) {
    bySource[entry.source]++;
    costUsd += entry.costUsd;
    savedUsd += entry.savedUsd;
  }
  const waits = entries.map((e) => e.ms);
  return {
    questions: entries.length, reused: entries.length - bySource.model, bySource,
    costUsd, withoutUsd: costUsd + savedUsd, p50: percentile(waits, 50), p95: percentile(waits, 95),
  };
}
export type Summary = ReturnType<typeof summarise>;
