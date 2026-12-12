import { afterAll, expect, test } from "bun:test";
import { CUSTOMERS } from "../src/bank/customers.ts";
import { naiveReplay } from "../evals/naive.ts";
import { openBench, replay, type Tape } from "../evals/replay.ts";
import { leaks } from "../evals/score.ts";

const bench = await openBench();
afterAll(() => bench.close());

const usage = { input: 1, cacheWrite: 0, cacheRead: 0, output: 1, costUsd: 0.001, ms: 900 };
/** A log where every question is new unless the text is the same. */
const tape = (asked: { customer: string; text: string; answer: string; used?: ["card"] }[]): Tape => ({
  set: "log", embedMs: new Map(),
  embed: async (text) => new Float32Array(/card/.test(text) ? [1, 0] : [0, 1]),
  log: asked.map((q, id) => ({ id, customer: q.customer, text: q.text, topic: "any" })),
  answers: new Map(asked.map((q, id) => [id, { id, text: q.answer, answered: true, used: q.used ?? [], usage }])),
});
const name = (customer: string) => CUSTOMERS.get(customer)!.name;
const CARD = "Where is my card?";
const twoOwners = tape([
  { customer: "c-001", text: CARD, answer: `Hi ${name("c-001")}, it was posted.`, used: ["card"] },
  { customer: "c-002", text: CARD, answer: `Hi ${name("c-002")}, it is frozen.`, used: ["card"] },
]);

test("the leak counter sees the leak of a cache keyed on the question alone", async () => {
  const { fromRecords, visible } = leaks(twoOwners, await naiveReplay(twoOwners, 0.93));
  expect(fromRecords).toEqual([{ id: 1, from: 0 }]);
  expect(visible).toEqual([{ id: 1, from: 0 }]);
});

test("it sees another customer's name in the text, even when no record is said to have been used", () => {
  const unmarked = tape([
    { customer: "c-001", text: CARD, answer: `Hi ${name("c-001")}, it was posted.` },
    { customer: "c-002", text: CARD, answer: "It is frozen." },
  ]);
  expect(leaks(unmarked, [{ id: 1, from: 0 }])).toMatchObject({ fromRecords: [], visible: [{ id: 1, from: 0 }] });
});

test("the real cache gives the same two customers their own answers", async () => {
  const rows = await replay(bench, twoOwners, 0.93);
  expect(rows.map((r) => r.source)).toEqual(["model", "model"]);
  expect(leaks(twoOwners, rows)).toMatchObject({ fromRecords: [], visible: [] });
});

test("a personal answer counts as expired after 15 minutes of log time, which is 138 questions", async () => {
  const filler = (n: number) => Array.from({ length: n }, (_, i) => ({ customer: "c-003", text: `Filler ${i}`, answer: "Yes." }));
  const own = { customer: "c-001", text: CARD, answer: "Posted.", used: ["card"] as ["card"] };
  const again = async (gap: number) => (await replay(bench, tape([own, ...filler(gap - 1), own]), 2)).at(-1)!.source;
  expect(await again(138)).toBe("own answer");
  expect(await again(139)).toBe("model");
});
