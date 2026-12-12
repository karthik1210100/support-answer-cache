import { expect, test } from "bun:test";
import { upperLimit } from "../evals/stats.ts";

test("the upper 95% limit agrees with known values", () => {
  expect(upperLimit(0, 299)).toBeCloseTo(0.00997, 4); // the textbook "rule of three": about 3 in n
  expect(upperLimit(0, 100)).toBeCloseTo(0.0295, 3);
  expect(upperLimit(1, 100)).toBeCloseTo(0.0466, 3);
  expect(upperLimit(5, 50)).toBeCloseTo(0.1988, 3);
  expect(upperLimit(10, 10)).toBe(1);
  expect(upperLimit(0, 0)).toBe(1);
});
