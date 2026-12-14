/**
 * Runs the judge. Uses quota, so it is run by hand. A second run only does what is missing.
 *   bun evals/run-judge.ts --check        answers whose verdict is already known
 *   bun evals/run-judge.ts --set log      every answer that any floor would have served, and the model's own answers
 *   bun evals/run-judge.ts --again        reads the similar-question answers of the log once more, with more effort
 *   bun evals/run-judge.ts --near         answers that are nearly right, whose verdict is known (added after the review)
 */
import { parseArgs } from "node:util";
import { claudeCli } from "../src/assistant/claude-cli.ts";
import { FLOOR } from "../src/cache/answer-cache.ts";
import { JUDGE_CASES } from "./judge-cases.ts";
import { NEAR_MISSES } from "./judge-near-misses.ts";
import { BATCH, type Case, caseId, judge, type Verdict } from "./judge.ts";
import { FLOORS, loadTape, openBench, planOf, replay, type Tape } from "./replay.ts";
import { readLines, runAndSave, type SetName } from "./sets.ts";

export interface Judged { case: string; verdict: Verdict; reason: string; costUsd: number }

const { values } = parseArgs({ options: { check: { type: "boolean" }, set: { type: "string" }, again: { type: "boolean" }, near: { type: "boolean" } } });

const toCases = (tape: Tape, pairs: { id: number; from: number }[]): Case[] => pairs.map(({ id, from }) => {
  const q = tape.log.find((logged) => logged.id === id)!;
  return { question: q.text, plan: planOf(q), answer: tape.answers.get(from)!.text };
});

/** Every (question, plan, answer) that a replay serves at any floor, plus what the model said when asked directly. */
async function served(set: SetName) {
  const bench = await openBench(), tape = await loadTape(set);
  const pairs = tape.log.filter((q) => !tape.answers.get(q.id)!.used.length).map((q) => ({ id: q.id, from: q.id }));
  for (const floor of FLOORS) {
    pairs.push(...(await replay(bench, tape, floor)).filter((row) => row.source !== "model" && row.source !== "own answer"));
  }
  bench.close();
  return toCases(tape, pairs);
}

async function similarAnswers() {
  const bench = await openBench(), tape = await loadTape("log");
  const rows = (await replay(bench, tape, FLOOR)).filter((row) => row.source === "similar question");
  bench.close();
  return toCases(tape, rows);
}

const path = `recorded/verdicts-${values.check ? "check" : values.near ? "near" : values.again ? "again" : values.set}.jsonl`;
const cases = values.check ? JUDGE_CASES : values.near ? NEAR_MISSES : values.again ? await similarAnswers() : await served(values.set as SetName);
const done = new Set((await readLines<Judged>(path)).map((row) => row.case));
const todo = [...new Map(cases.map((c) => [caseId(c), c])).values()].filter((c) => !done.has(caseId(c)));
// Neighbours in a batch would give the judge hints, so cases are mixed. The id is a hash, so this order is random but repeatable.
todo.sort((a, b) => (caseId(a) < caseId(b) ? -1 : 1));

const model = claudeCli("claude-haiku-5-5", values.again ? "high" : "medium");
const batches = Array.from({ length: Math.ceil(todo.length / BATCH) }, (_, i) => todo.slice(i * BATCH, (i + 1) * BATCH));
await runAndSave(path, batches, async (batch): Promise<Judged[]> => {
  const { verdicts, costUsd } = await judge(model, batch);
  return batch.map((c, i) => ({ case: caseId(c), ...verdicts[i]!, costUsd: costUsd / batch.length }));
});
