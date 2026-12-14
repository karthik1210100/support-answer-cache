/** Builds the dashboard into dist/, filled with the saved results: bun web/build.ts */
import { cpSync, mkdirSync, rmSync } from "node:fs";
import type { Results, Waits } from "../evals/free.ts";
import { questions, readLines, type Recorded } from "../evals/sets.ts";
import { CUSTOMERS } from "../src/bank/customers.ts";

const at = (path: string) => new URL(path, import.meta.url).pathname;
const results: Results = await Bun.file(at("../evals/results/replay.json")).json();
const waits: Waits = await Bun.file(at("../evals/results/waits.json")).json();
const log = await questions("log"), answers = await readLines<Recorded>("recorded/log.jsonl");
const answerTo = new Map(answers.map((a) => [a.id, a.text]));

function pageData() {
  const row = ({ id, from, reason }: { id: number; from: number; reason: string }) => ({ asked: log[id]!.text, matched: log[from]!.text, answer: answerTo.get(from)!, reason });
  const floors = results.log.floors.map(({ floor, questions, reused, costUsd, prefixOnlyUsd, similar, badRows }) => ({
    floor, questions, reused, costUsd, prefixOnlyUsd, similar,
    wrong: badRows.map(row),
  }));
  const chosen = results.log.floors.find((f) => f.floor === results.floor)!;
  const { fromRecords, customers, examples } = results.naive.similar, { secondReading } = results;
  const pair = examples[0]!, asker = log[pair.id]!, owner = log[pair.from]!;
  return {
    floor: results.floor, floors, waits,
    /** The judge's second reading of the similar-question answers at the floor in use. */
    second: { read: secondReading.read, bad: secondReading.bad, upper: secondReading.upper, onlyHere: [...new Map(secondReading.newlyBad.map(row).map((r) => [r.asked + r.matched, r])).values()] },
    period: {
      live: false, questions: chosen.questions, reused: chosen.reused, costUsd: chosen.costUsd, withoutUsd: chosen.prefixOnlyUsd, noCachingUsd: chosen.noCachingUsd,
      bySource: { "same question": chosen.sameQuestion, "own answer": chosen.ownAnswer, "similar question": chosen.similarQuestion, "same moment": 0, model: chosen.questions - chosen.reused },
      p50: waits.after.p50, p95: waits.after.p95,
    },
    naive: { questions: log.length, fromRecords, customers, identical: results.naive.exact.fromRecords, example: {
      asked: asker.text, asker: CUSTOMERS.get(asker.customer)!.name, owner: CUSTOMERS.get(owner.customer)!.name, answer: answerTo.get(pair.from)!,
    } },
  };
}
export type PageData = ReturnType<typeof pageData>;

if (import.meta.main) {
  const dist = at("../dist/");
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist);
  const built = await Bun.build({ entrypoints: [at("app.ts")], outdir: dist, target: "browser", minify: true });
  if (!built.success) throw new AggregateError(built.logs);
  for (const file of ["index.html", "style.css"]) cpSync(at(file), `${dist}${file}`);
  await Bun.write(`${dist}data.json`, JSON.stringify(pageData()));
  console.log(`Built ${dist}`);
}
