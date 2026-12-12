/**
 * Runs the judge. Uses quota, so it is run by hand. A second run only does what is missing.
 *   bun evals/run-judge.ts --check        answers whose verdict is already known
 *   bun evals/run-judge.ts --set log      every answer that any floor would have served, and the model's own answers
 */
import { parseArgs } from "node:util";
import { claudeCli } from "../src/assistant/claude-cli.ts";
import { JUDGE_CASES } from "./judge-cases.ts";
import { BATCH, type Case, caseId, judge, type Verdict } from "./judge.ts";
import { FLOORS, loadTape, planOf, replay, type Tape } from "./replay.ts";
import { readLines, runAndSave, type SetName } from "./sets.ts";
import { testRedis } from "./test-redis.ts";

export interface Judged { case: string; verdict: Verdict; reason: string; costUsd: number }

const { values } = parseArgs({ options: { check: { type: "boolean" }, set: { type: "string" }, model: { type: "string", default: "claude-haiku-5-5" }, effort: { type: "string", default: "medium" } } });

/** Every (question, plan, answer) that a replay serves at any floor, plus what the model said when asked directly. */
async function served(tape: Tape): Promise<Case[]> {
  const redis = await testRedis(), byId = new Map(tape.log.map((q) => [q.id, q]));
  const pairs = tape.log.filter((q) => !tape.answers.get(q.id)!.used.length).map((q) => ({ id: q.id, from: q.id }));
  for (const floor of FLOORS) {
    pairs.push(...(await replay(redis.url, tape, floor)).filter((row) => row.source !== "model" && row.source !== "own answer"));
  }
  redis.stop();
  return pairs.map(({ id, from }) => {
    const q = byId.get(id)!;
    return { question: q.text, plan: planOf(q), answer: tape.answers.get(from)!.text };
  });
}

const path = `recorded/verdicts-${values.check ? "check" : values.set}.jsonl`;
const cases = values.check ? JUDGE_CASES : await served(await loadTape(values.set as SetName));
const done = new Set((await readLines<Judged>(path)).map((row) => row.case));
const todo = [...new Map(cases.map((c) => [caseId(c), c])).values()].filter((c) => !done.has(caseId(c)));
// Neighbours in a batch would give the judge hints, so cases are mixed. The id is a hash, so this order is random but repeatable.
todo.sort((a, b) => (caseId(a) < caseId(b) ? -1 : 1));

const model = claudeCli(values.model, values.effort);
const batches = Array.from({ length: Math.ceil(todo.length / BATCH) }, (_, i) => todo.slice(i * BATCH, (i + 1) * BATCH));
await runAndSave(path, batches, async (batch): Promise<Judged[]> => {
  const { verdicts, costUsd } = await judge(model, batch);
  return batch.map((c, i) => ({ case: caseId(c), ...verdicts[i]!, costUsd: costUsd / batch.length }));
});
