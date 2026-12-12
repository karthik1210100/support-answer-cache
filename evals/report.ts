/**
 * Turns the saved results into the tables in README.md, so no number is typed by hand.
 *   bun evals/report.ts          exit 1 if the README does not match the results
 *   bun evals/report.ts --write  update it
 */
import type { Results, Waits } from "./free.ts";
import { at } from "./sets.ts";

const r: Results = await Bun.file(at("results/replay.json")).json();
const waits: Waits = await Bun.file(at("results/waits.json")).json();
const chosen = r.log.floors.find((f) => f.floor === r.floor)!;
const START = "<!-- results -->", END = "<!-- /results -->";

// Every rounding goes against the cache: savings down, errors and limits up.
const down = (x: number, digits = 0) => (Math.floor(x * 100 * 10 ** digits) / 10 ** digits).toFixed(digits);
const up = (x: number, digits = 1) => (Math.ceil(x * 100 * 10 ** digits - 1e-9) / 10 ** digits).toFixed(digits);
const saving = (after: number, before: number) => `${down(1 - after / before)}%`;
const count = (n: number) => n.toLocaleString("en-GB");
const month = (usd: number) => `$${count(Math.ceil((usd / chosen.questions) * 400_000))}`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const verdict = (passed: boolean) => (passed ? "**Pass**" : "**Fail**");

function markdown(head: string[], rows: (string | number)[][]) {
  const line = (cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
  return [line(head), line(head.map((_, i) => (i ? "---:" : "---"))), ...rows.map(line)].join("\n");
}

function trap() {
  const { exact, similar } = r.naive;
  return `**The trap.** The same ${count(chosen.questions)} questions through a cache keyed on the question alone:
**${count(similar.fromRecords)} answers were written from another customer's records**, sent to ${count(similar.customers)} different customers.
Matching only identical questions, it was still ${count(exact.fromRecords)}. With this cache: **${r.log.leaks.fromRecords}**.`;
}

function layers() {
  const all = r.log.exactOnly.noCachingUsd, prefix = r.log.exactOnly.prefixOnlyUsd;
  const row = (name: string, reused: number, usd: number) => [name, count(reused), month(usd), usd === all ? "" : saving(usd, all)];
  return `**What each layer saves**, at 400,000 questions a month.

${markdown(["Layers switched on", "Questions reused, of 1,000", "Model bill a month", "Saved"], [
    row("None", 0, all), row("Prefix caching", 0, prefix),
    row("+ same question", r.log.exactOnly.reused, r.log.exactOnly.costUsd), row("+ similar question", chosen.reused, chosen.costUsd),
  ])}

The reuse comes from ${chosen.sameQuestion} identical questions, ${chosen.similarQuestion} similar ones and ${chosen.ownAnswer} where a customer asked their own question again.
${r.log.neededRecords} of the 1,000 needed the customer's records, so nobody else can ever reuse those answers.`;
}

function gates() {
  const { similar } = chosen, { judge, emptying, log } = r;
  const total = 1 - chosen.costUsd / chosen.noCachingUsd, answers = 1 - chosen.costUsd / chosen.prefixOnlyUsd;
  return `**The pass marks**, written before any result was seen.

${markdown(["Gate", "Result", ""], [
    ["No answer from another customer's records", `${log.leaks.fromRecords} of ${count(chosen.questions)}`, verdict(!log.leaks.fromRecords && !log.leaks.visible)],
    ["Under 1% of similar-question answers judged wrong", `${similar.bad} of ${similar.served} (${up(similar.badRate)}%, could be up to ${up(similar.upper)}%)`, verdict(similar.badRate < 0.01)],
    ["Cost at least 50% lower, all layers", `${down(total)}%`, verdict(total >= 0.5)],
    ["Cost at least 20% lower from reuse alone", `${down(answers)}%`, verdict(answers >= 0.2)],
    ["A one-word prompt change empties the cache", `${emptying.oneWordChanged} old answers served, against ${emptying.samePrompt} without the change`, verdict(!emptying.oneWordChanged && emptying.samePrompt > 0)],
    ["The judge catches 90% of known wrong answers and passes 90% of right ones", `${judge.badCaught} of ${judge.bad}, ${judge.goodPassed} of ${judge.good}`, verdict(judge.badCaught >= 0.9 * judge.bad && judge.goodPassed >= 0.9 * judge.good)],
    ["Median wait", `${seconds(waits.before.p50)} → ${seconds(waits.after.p50)}`, "no mark"],
    ["95th percentile wait", `${seconds(waits.before.p95)} → ${seconds(waits.after.p95)}`, "no mark"],
  ])}`;
}

function curve() {
  const shown = [0.8, 0.84, 0.88, 0.9, 0.92, 0.94, 0.96, 0.98];
  const rows = r.log.floors.filter((f) => shown.includes(f.floor) || f.floor === r.floor).map((f) => [
    f.floor === r.floor ? `**${f.floor.toFixed(2)}, in use**` : f.floor.toFixed(2), count(f.reused), f.similar.served, f.similar.bad, `${up(f.similar.badRate)}%`, `${up(f.similar.upper)}%`, month(f.costUsd),
  ]);
  return `**The dial.** How alike two questions must be, and what each choice costs.

${markdown(["Floor", "Reused", "Of those, similar", "Judged wrong", "Rate", "Could be up to", "Bill a month"], rows)}`;
}

if (import.meta.main) {
  const path = new URL("../README.md", import.meta.url);
  const readme = await Bun.file(path).text();
  const before = readme.slice(0, readme.indexOf(START) + START.length), after = readme.slice(readme.indexOf(END));
  const updated = `${before}\n${[trap(), gates(), layers(), curve()].join("\n\n")}\n${after}`;
  if (process.argv.includes("--write")) await Bun.write(path, updated);
  else if (updated !== readme) {
    console.error("README.md does not match the saved results. Run: bun evals/report.ts --write");
    process.exit(1);
  }
}
