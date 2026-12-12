import { expect, test } from "bun:test";
import { percentile, summarise } from "../src/ledger.ts";

test("a percentile is a wait that really happened, not an average of two", () => {
  expect(percentile([100, 1, 50, 2], 50)).toBe(2);
  expect(percentile([100, 1, 50, 2], 95)).toBe(100);
  expect(percentile([], 50)).toBe(0);
});

test("the summary counts each source and what the bill would have been without saved answers", () => {
  const summary = summarise([
    { source: "model", ms: 2_000, costUsd: 0.002, savedUsd: 0 },
    { source: "same question", ms: 2, costUsd: 0, savedUsd: 0.001 },
    { source: "similar question", ms: 8, costUsd: 0, savedUsd: 0.001 },
  ]);
  expect(summary).toMatchObject({ questions: 3, reused: 2, bySource: { model: 1, "same question": 1, "similar question": 1, "own answer": 0, "same moment": 0 }, p50: 8, p95: 2_000 });
  expect(summary.costUsd).toBeCloseTo(0.002);
  expect(summary.withoutUsd).toBeCloseTo(0.004);
});
