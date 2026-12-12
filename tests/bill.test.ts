import { expect, test } from "bun:test";
import { billed, withoutPrefixCache } from "../evals/bill.ts";

const usage = { input: 2, cacheWrite: 356, cacheRead: 7_046, output: 415, costUsd: 0.00034936, ms: 2_498 };

test("the price list reproduces what the provider reported for a real request", () => {
  expect(billed(usage)).toBeCloseTo(usage.costUsd, 9);
});

test("without prefix caching every input token costs the full price", () => {
  // The same question with caching switched off was billed $0.0009436 for 7,406 input and 406 output tokens.
  expect(withoutPrefixCache({ ...usage, input: 7_406, cacheWrite: 0, cacheRead: 0, output: 406 })).toBeCloseTo(0.0009436, 9);
  expect(withoutPrefixCache(usage)).toBeCloseTo((7_404 * 0.1 + 415 * 0.5) / 1e6, 9);
});
