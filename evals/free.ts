/**
 * Everything that can be measured without a model: replays the recorded answers through the real cache and Redis.
 *   bun evals/free.ts          fails if anything differs from the committed results, or if anything leaks
 *   bun evals/free.ts --write  saves new results
 */
import { SETUP } from "../src/assistant/assistant.ts";
import { FLOOR } from "../src/cache/answer-cache.ts";
import { billed } from "./bill.ts";
import { JUDGE_CASES } from "./judge-cases.ts";
import { NEAR_MISSES } from "./judge-near-misses.ts";
import { caseId } from "./judge.ts";
import { naiveReplay } from "./naive.ts";
import { poisonResults } from "./poison.ts";
import { cacheFor, FLOORS, loadTape, openBench, replay, run, type Tape } from "./replay.ts";
import type { Judged } from "./run-judge.ts";
import { leaks, score, verdictsOf, waits } from "./score.ts";
import { at, checkSetup, readLines, SETS } from "./sets.ts";
import { upperLimit } from "./stats.ts";

const EXACT_ONLY = 2;
const bench = await openBench();

function average(usedRecords: boolean, tape: Tape) {
  const costs = [...tape.answers.values()].filter((a) => a.used.length > 0 === usedRecords).map((a) => a.usage.costUsd);
  return costs.reduce((a, b) => a + b, 0) / costs.length;
}

async function measure(tape: Tape) {
  const verdict = verdictsOf(tape, await readLines<Judged>(`recorded/verdicts-${tape.set}.jsonl`));
  const floors = [];
  for (const floor of FLOORS) floors.push({ floor, ...score(tape, await replay(bench, tape, floor), verdict) });
  const chosen = await replay(bench, tape, FLOOR);
  const once = tape.log.filter((q) => q.repeats === undefined);
  const direct = [...tape.answers.values()].filter((a) => a.answered && !a.used.length).map((a) => verdict({ id: a.id, from: a.id }));
  const { fromRecords, visible, otherPlan } = leaks(tape, chosen);
  return {
    results: {
      floors, exactOnly: score(tape, await replay(bench, tape, EXACT_ONLY), verdict),
      withoutRepeats: score(tape, await replay(bench, tape, FLOOR, once), verdict),
      neededRecords: [...tape.answers.values()].filter((a) => a.used.length).length,
      /** What an answer that read records costs, as a multiple of one that did not. */
      personalCostRatio: average(true, tape) / average(false, tape),
      leaks: { fromRecords: fromRecords.length, visible: visible.length, otherPlan: otherPlan.length },
      /** The judge on the model's own general answers, with no cache involved: the error the cache starts from. */
      direct: { judged: direct.length, bad: direct.filter((v) => v.verdict !== "good").length },
    },
    waits: waits(tape, chosen),
  };
}

async function naive(tape: Tape, floor: number) {
  const rows = await naiveReplay(tape, floor), { fromRecords, visible, otherPlan } = leaks(tape, rows);
  const customers = new Map(tape.log.map((q) => [q.id, q.customer]));
  return {
    reused: rows.filter((r) => r.from !== r.id).length, fromRecords: fromRecords.length, visible: visible.length, otherPlan: otherPlan.length,
    customers: new Set(fromRecords.map((r) => customers.get(r.id))).size, examples: visible.slice(0, 40),
  };
}

/** Asks the last 200 questions again after the whole log, and counts the answers that were saved before the change. */
async function emptying(tape: Tape) {
  const last = tape.log.slice(-200), changed = { ...SETUP, prompt: SETUP.prompt.replace("plain English", "simple English") };
  if (changed.prompt === SETUP.prompt) throw new Error("The test did not change the prompt");
  const old = async (setup: object) => {
    await bench.flush();
    await run(cacheFor(bench, tape.embed, FLOOR), tape);
    return (await run(cacheFor(bench, tape.embed, FLOOR, setup), tape, last)).filter((r) => r.source !== "model" && r.from === -1).length;
  };
  return { asked: last.length, samePrompt: await old(SETUP), oneWordChanged: await old(changed) };
}

async function judgeCheck(cases = JUDGE_CASES, file = "check") {
  const verdicts = new Map((await readLines<Judged>(`recorded/verdicts-${file}.jsonl`)).map((j) => [j.case, j.verdict]));
  const rows = cases.map((c) => ({ ...c, got: verdicts.get(caseId(c))! }));
  const good = rows.filter((r) => r.expected === "good"), bad = rows.filter((r) => r.expected !== "good");
  return {
    good: good.length, goodPassed: good.filter((r) => r.got === "good").length, bad: bad.length, badCaught: bad.filter((r) => r.got !== "good").length,
    mistakes: rows.filter((r) => (r.expected === "good") !== (r.got === "good")).map(({ expected, got, plan, question, answer }) => ({ expected, got, plan, question, answer })),
  };
}

/** The judge read the similar-question answers a second time, with more effort. How often did it change its mind? */
async function secondReading(tape: Tape) {
  const first = verdictsOf(tape, await readLines<Judged>("recorded/verdicts-log.jsonl")), again = verdictsOf(tape, await readLines<Judged>("recorded/verdicts-again.jsonl"));
  const rows = (await replay(bench, tape, FLOOR)).filter((row) => row.source === "similar question");
  const isBad = (read: typeof first) => (row: typeof rows[number]) => read(row).verdict !== "good";
  return {
    read: rows.length, bad: rows.filter(isBad(again)).length, upper: upperLimit(rows.filter(isBad(again)).length, rows.length), changed: rows.filter((row) => isBad(first)(row) !== isBad(again)(row)).length,
    newlyBad: rows.filter((row) => !isBad(first)(row) && isBad(again)(row)).map((row) => ({ id: row.id, from: row.from, reason: again(row).reason })),
    // Wrong for the new question, though the saved answer was judged right for its own one: the cache made these.
    fromGoodAnswers: rows.filter((row) => isBad(again)(row) && first({ id: row.from, from: row.from }).verdict === "good").length,
  };
}

async function spend() {
  const of = async (path: string) => (await readLines<{ costUsd?: number; usage?: { costUsd: number } }>(`recorded/${path}.jsonl`)).reduce((sum, r) => sum + (r.usage?.costUsd ?? r.costUsd ?? 0), 0);
  return { answers: await of("log") + await of("tuning") + await of("poison"), judging: await of("verdicts-log") + await of("verdicts-tuning") + await of("verdicts-check") + await of("verdicts-again") + await of("verdicts-near") };
}

export async function measureAll() {
  await checkSetup();
  const [tuning, log] = await Promise.all(SETS.map(loadTape)) as [Tape, Tape];
  for (const tape of [tuning, log]) {
    if (tape.answers.size !== tape.log.length) throw new Error(`Only ${tape.answers.size} of ${tape.log.length} answers are recorded in ${tape.set}`);
    for (const { id, usage } of tape.answers.values()) {
      if (Math.abs(billed(usage) - usage.costUsd) > 1e-9) throw new Error(`The price list does not explain the cost of question ${id}`);
    }
  }
  const onTuning = await measure(tuning), onLog = await measure(log);
  return {
    results: {
      floor: FLOOR, tuning: onTuning.results, log: onLog.results,
      naive: { exact: await naive(log, EXACT_ONLY), similar: await naive(log, FLOOR) },
      emptying: await emptying(log), poison: await poisonResults(), judge: await judgeCheck(), nearMisses: await judgeCheck(NEAR_MISSES, "near"), secondReading: await secondReading(log), spend: await spend(),
    },
    waits: onLog.waits,
  };
}
export type Results = Awaited<ReturnType<typeof measureAll>>["results"];
export type Waits = Awaited<ReturnType<typeof measureAll>>["waits"];

if (import.meta.main) {
  const { results, waits } = await measureAll();
  bench.close();
  const path = at("results/replay.json"), text = `${JSON.stringify(results, null, 1)}\n`;
  if (process.argv.includes("--write")) {
    await Bun.write(path, text);
    await Bun.write(at("results/waits.json"), `${JSON.stringify(waits, null, 1)}\n`); // depends on this machine, so CI does not compare it
    console.log("Saved evals/results/replay.json and waits.json");
  } else if (results.log.leaks.fromRecords || results.log.leaks.visible) {
    console.error("LEAK: a customer was given an answer made from another customer's records");
    process.exit(1);
  } else if (text !== await Bun.file(path).text()) {
    console.error("The replay no longer gives the committed results. If the change is meant, run: bun evals/free.ts --write");
    process.exit(1);
  } else console.log("The replay gives the committed results. Nothing leaked.");
}
