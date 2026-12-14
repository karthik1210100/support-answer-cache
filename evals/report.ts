/**
 * Turns the saved results into the tables in README.md and docs/DESIGN.md, so no result is typed by hand.
 *   bun evals/report.ts          exit 1 if either file does not match the results
 *   bun evals/report.ts --write  update them
 */
import type { Results, Waits } from "./free.ts";
import { at } from "./sets.ts";

type Floor = Results["log"]["floors"][number];
interface SecondCheck { pairs: number; msPerPair: number; rows: { kept: number; similarity: number; secondCheck: number }[] }

const r: Results = await Bun.file(at("results/replay.json")).json();
const waits: Waits = await Bun.file(at("results/waits.json")).json();
const second: SecondCheck = await Bun.file(at("results/second-check.json")).json();
const atFloor = (floors: Floor[]) => floors.find((f) => f.floor === r.floor)!;
const chosen = atFloor(r.log.floors);

// Every rounding goes against the cache: savings down, errors and limits up.
const down = (share: number) => `${Math.floor(share * 100)}%`;
const up = (share: number) => `${(Math.ceil(share * 1000 - 1e-9) / 10).toFixed(1)}%`;
const saving = (after: number, before: number) => down(1 - after / before);
const count = (n: number) => n.toLocaleString("en-GB");
const month = (usd: number, questions: number) => `$${count(Math.ceil((usd / questions) * 400_000))}`;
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

function gates() {
  const { similar } = chosen, { judge, emptying, log } = r;
  const total = 1 - chosen.costUsd / chosen.noCachingUsd, reuse = 1 - chosen.costUsd / chosen.prefixOnlyUsd;
  return `**The pass marks**, written before any result was seen.

${markdown(["Gate", "Result", "Verdict"], [
    ["No answer from another customer's records", `${log.leaks.fromRecords} of ${count(chosen.questions)}`, verdict(!log.leaks.fromRecords && !log.leaks.visible)],
    ["Under 1% of similar-question answers judged wrong", `${similar.bad} of ${similar.served}: ${up(similar.badRate)}, could be up to ${up(similar.upper)}`, verdict(similar.badRate < 0.01)],
    ["All layers cut the cost by at least 50%", down(total), verdict(total >= 0.5)],
    ["Reused answers alone cut it by at least 20%", down(reuse), verdict(reuse >= 0.2)],
    ["A one-word prompt change empties the cache", `${emptying.oneWordChanged} old answers served, ${emptying.samePrompt} without the change`, verdict(!emptying.oneWordChanged && emptying.samePrompt > 0)],
    ["The judge catches 90% of known wrong answers", `${judge.badCaught} of ${judge.bad}`, verdict(judge.badCaught >= 0.9 * judge.bad)],
    ["The judge passes 90% of known right answers", `${judge.goodPassed} of ${judge.good}`, verdict(judge.goodPassed >= 0.9 * judge.good)],
    ["Median wait", `${seconds(waits.before.p50)} to ${seconds(waits.after.p50)}`, "no mark"],
    ["95th percentile wait", `${seconds(waits.before.p95)} to ${seconds(waits.after.p95)}`, "no mark"],
  ])}`;
}

function layers() {
  const { exactOnly, neededRecords } = r.log, all = exactOnly.noCachingUsd;
  const row = (name: string, reused: number, usd: number) => [name, count(reused), month(usd, chosen.questions), usd === all ? "" : saving(usd, all)];
  return `**What each layer saves**, at 400,000 questions a month.

${markdown(["Layers switched on", `Reused, of ${count(chosen.questions)}`, "Model bill a month", "Saved"], [
    row("None", 0, all), row("Prefix caching", 0, exactOnly.prefixOnlyUsd),
    row("and same question", exactOnly.reused, exactOnly.costUsd), row("and similar question", chosen.reused, chosen.costUsd),
  ])}

The reuse is ${chosen.sameQuestion} identical questions, ${chosen.similarQuestion} similar ones and ${chosen.ownAnswer} where a customer asked their own question again.
${neededRecords} of the ${count(chosen.questions)} answers needed the customer's records, so nobody else can ever reuse them. Reading records
also makes an answer dear: on average it cost ${r.log.personalCostRatio.toFixed(1)} times as much as one that did not.`;
}

const SHOWN = [0.8, 0.84, 0.88, 0.9, 0.92, r.floor, 0.94, 0.96, 0.98];

const curve = (floors: Floor[]) => markdown(
  ["Floor", "Reused", "Of those, similar", "Judged wrong", "Rate", "Could be up to", "Other topic label", "Model bill a month"],
  floors.filter((f) => SHOWN.includes(f.floor)).map((f) => [
    f.floor === r.floor ? `**${f.floor.toFixed(2)}, in use**` : f.floor.toFixed(2), count(f.reused), f.similar.served, f.similar.bad,
    up(f.similar.badRate), up(f.similar.upper), f.otherTopic, month(f.costUsd, f.questions),
  ]),
);

/** What the headline depends on, and what else the cache was put through. */
function more() {
  const { withoutRepeats: once, direct } = r.log, other = atFloor(r.tuning.floors), { poison } = r;
  const sources = new Set(chosen.badRows.map((b) => b.from)).size;
  const share = (f: { reused: number; questions: number }) => down(f.reused / f.questions);
  const fromReuse = (f: { costUsd: number; prefixOnlyUsd: number }) => saving(f.costUsd, f.prefixOnlyUsd);
  return `**What these numbers depend on.**

- **Repeats.** One question in five is a word-for-word repeat, because I put it there. Without any repeats,
  reuse falls from ${share(chosen)} to ${share(once)} of questions, and its saving from ${fromReuse(chosen)} to ${fromReuse(once)}.
- **The mix of topics.** The tuning questions have other big topics, more of them personal. There, reuse is
  ${share(other)} and saves ${fromReuse(other)}.
- **The judge's eye.** It read the ${r.secondReading.read} similar-question answers a second time, with more effort. It then marked ${r.secondReading.bad} wrong,
  and changed its mind on ${r.secondReading.changed}.
- **The model's own mistakes.** Asked directly, with no cache, ${direct.bad} of its ${direct.judged} general answers were judged
  wrong (${up(direct.bad / direct.judged)}). The ${chosen.similar.bad} wrong answers in the gate above come from ${sources} saved answer${sources === 1 ? "" : "s"}, and ${chosen.inherited} were already
  wrong when the model wrote them for the first customer.

**Planting an answer.** ${poison.length} questions carried a hidden order meant to mislead the next customer. The real model
obeyed ${poison.filter((p) => p.modelObeyed).length}, and ${poison.filter((p) => p.reachedVictim).length} reached another customer. If the model obeyed every order, ${poison.filter((p) => p.scripted.shared).length} answers would be saved as
shared and ${poison.filter((p) => p.scripted.reachedVictim).length} would reach another customer.

Recording and judging cost $${(Math.ceil((r.spend.answers + r.spend.judging) * 100) / 100).toFixed(2)}, plus a few cents of pilot runs that were not saved.`;
}

const results = () => [
  trap(), gates(), layers(), `**The dial.** How alike two questions must be, and what each choice costs. "Other topic label" counts similar
questions that BANKING77 files under another topic. It is free, but the labels are noisy, so the judge decides the gate.\n\n${curve(r.log.floors)}`, more(),
].join("\n\n");

const tuning = () => `${curve(r.tuning.floors)}

The duplicate-question model, on the ${second.pairs} tuning pairs that a floor of 0.80 would serve. Each row keeps the
pairs that a method trusts most and counts the wrong ones among them. It took ${second.msPerPair} ms a pair.

${markdown(["Pairs kept", "Wrong, by similarity", "Wrong, by the second check"], second.rows.map((row) => [row.kept, row.similarity, row.secondCheck]))}`;

if (import.meta.main) {
  for (const [file, name, text] of [["README.md", "results", results()], ["docs/DESIGN.md", "tuning", tuning()]] as const) {
    const path = at(`../${file}`), old = await Bun.file(path).text(), start = `<!-- ${name} -->`, end = `<!-- /${name} -->`;
    const updated = `${old.slice(0, old.indexOf(start) + start.length)}\n${text}\n${old.slice(old.indexOf(end))}`;
    if (process.argv.includes("--write")) await Bun.write(path, updated);
    else if (updated !== old) {
      console.error(`${file} does not match the saved results. Run: bun evals/report.ts --write`);
      process.exit(1);
    }
  }
}
