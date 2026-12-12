/**
 * Would a second opinion allow a lower floor? Tries a model trained to say whether two questions are duplicates
 * (cross-encoder/quora-distilroberta-base, Apache 2.0) on the tuning pairs that the judge has already marked.
 *   bun evals/second-check.ts      downloads 80 MB the first time
 */
import { AutoModelForSequenceClassification, AutoTokenizer, env } from "@huggingface/transformers";
import { loadTape, openBench, replay } from "./replay.ts";
import type { Judged } from "./run-judge.ts";
import { verdictsOf } from "./score.ts";
import { at, readLines } from "./sets.ts";

env.cacheDir = at("../data/models/");
const NAME = "cross-encoder/quora-distilroberta-base", REVISION = "f62e7a4b20b97195c2868e53ec59126df5eac743";
const tokenize = await AutoTokenizer.from_pretrained(NAME, { revision: REVISION });
const model = await AutoModelForSequenceClassification.from_pretrained(NAME, { revision: REVISION, model_file_name: "model_quint8_avx2", dtype: "fp32" });
const duplicate = async (a: string, b: string) => Number((await model(tokenize(a, { text_pair: b }))).logits.data[0]);

const tape = await loadTape("tuning"), verdict = verdictsOf(tape, await readLines<Judged>("recorded/verdicts-tuning.jsonl"));
const bench = await openBench();
const served = (await replay(bench, tape, 0.8)).filter((row) => row.source === "similar question");
bench.close();

const pairs: { good: boolean; similarity: number; secondCheck: number }[] = [];
const start = performance.now();
for (const row of served) {
  const asked = tape.log[row.id]!.text, saved = tape.log[row.from]!.text;
  // The score depends a little on the order, so the lower of the two counts.
  const secondCheck = Math.min(await duplicate(asked, saved), await duplicate(saved, asked));
  pairs.push({ good: verdict(row).verdict === "good", similarity: row.similarity!, secondCheck });
}
const msPerPair = (performance.now() - start) / pairs.length;

/** Wrong answers among the `share` of pairs that each method trusts most. */
const wrongIn = (by: "similarity" | "secondCheck", share: number) =>
  pairs.toSorted((a, b) => b[by] - a[by]).slice(0, Math.round(pairs.length * share)).filter((p) => !p.good).length;
const results = {
  pairs: pairs.length, msPerPair: Math.ceil(msPerPair),
  rows: [0.25, 0.5, 0.75].map((share) => ({ kept: Math.round(pairs.length * share), similarity: wrongIn("similarity", share), secondCheck: wrongIn("secondCheck", share) })),
};
await Bun.write(at("results/second-check.json"), `${JSON.stringify(results, null, 1)}\n`);
console.log(results);
