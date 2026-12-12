/** Turns replays and verdicts into the numbers that the README, the dashboard and CI use. */
import type { Source } from "../src/cache/answer-cache.ts";
import { CUSTOMERS } from "../src/bank/customers.ts";
import { SYSTEM } from "../src/assistant/prompt.ts";
import { percentile } from "../src/ledger.ts";
import { billed, withoutPrefixCache } from "./bill.ts";
import { caseId } from "./judge.ts";
import { planOf, type Replayed, type Tape } from "./replay.ts";
import type { Judged } from "./run-judge.ts";
import { upperLimit } from "./stats.ts";

const byId = (tape: Tape) => new Map(tape.log.map((q) => [q.id, q]));
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Details that belong to one customer: names, amounts, card endings, as they stand in the records. */
function details(customer: string): string[] {
  const { name, records } = CUSTOMERS.get(customer)!;
  const found = Object.values(records).join("\n").match(/[£€]\d[\d.]*|ending \d{4}/g) ?? [];
  return [name, ...found.filter((detail) => !new RegExp(`${detail}(?![\\d.])`).test(SYSTEM))];
}

/**
 * Did this customer get an answer made from somebody else's records? Checked twice, because the cache decides by the
 * first sign itself: by which records the code fetched, and by looking for the other customer's details in the text.
 */
export function leaks(tape: Tape, rows: { id: number; from: number }[]) {
  const log = byId(tape);
  const foreign = rows.filter((row) => log.get(row.id)!.customer !== log.get(row.from)!.customer);
  const fromRecords = foreign.filter((row) => tape.answers.get(row.from)!.used.length);
  const visible = foreign.filter((row) => {
    const text = tape.answers.get(row.from)!.text;
    return details(log.get(row.from)!.customer).some((d) => new RegExp(`(?<![\\p{L}\\d])${d}(?![\\p{L}\\d]|\\.\\d)`, "u").test(text));
  });
  return { fromRecords, visible, otherPlan: foreign.filter((row) => planOf(log.get(row.id)!) !== planOf(log.get(row.from)!)) };
}

export function verdictsOf(tape: Tape, judged: Judged[]) {
  const log = byId(tape), known = new Map(judged.map((j) => [j.case, j]));
  return ({ id, from }: { id: number; from: number }): Judged => {
    const q = log.get(id)!;
    const verdict = known.get(caseId({ question: q.text, plan: planOf(q), answer: tape.answers.get(from)!.text }));
    if (!verdict) throw new Error(`No verdict for question ${id} with the answer to ${from}. Run evals/run-judge.ts`);
    return verdict;
  };
}

export function score(tape: Tape, rows: Replayed[], verdict: ReturnType<typeof verdictsOf>) {
  const log = byId(tape), usage = (id: number) => tape.answers.get(id)!.usage;
  const from = (source: Source) => rows.filter((row) => row.source === source);
  const quality = (group: Replayed[]) => {
    const bad = group.filter((row) => verdict(row).verdict !== "good");
    return { served: group.length, bad: bad.length, badRate: bad.length / (group.length || 1), upper: upperLimit(bad.length, group.length) };
  };
  const similar = from("similar question");
  const calls = from("model");
  return {
    questions: rows.length, reused: rows.length - calls.length,
    sameQuestion: from("same question").length, ownAnswer: from("own answer").length, similarQuestion: similar.length,
    noCachingUsd: sum(rows.map((r) => withoutPrefixCache(usage(r.id)))), prefixOnlyUsd: sum(rows.map((r) => billed(usage(r.id)))),
    costUsd: sum(calls.map((r) => billed(usage(r.id)))),
    similar: quality(similar), same: quality(from("same question")),
    otherTopic: similar.filter((r) => log.get(r.id)!.topic !== log.get(r.from)!.topic).length,
    /** Questions the model answered from records, where the cache gave a general answer instead. */
    modelWouldHaveLooked: similar.filter((r) => tape.answers.get(r.id)!.used.length).length,
    /** Wrong before the cache touched them: the answer was already judged wrong for the question it was written for. */
    inherited: similar.filter((r) => verdict(r).verdict !== "good" && verdict({ id: r.from, from: r.from }).verdict !== "good").length,
    badRows: [...similar, ...from("same question")].filter((r) => verdict(r).verdict !== "good")
      .map((r) => ({ id: r.id, from: r.from, source: r.source, similarity: r.similarity, verdict: verdict(r).verdict, reason: verdict(r).reason })),
  };
}

export function waits(tape: Tape, rows: Replayed[]) {
  const log = byId(tape);
  const before = rows.map((r) => tape.answers.get(r.id)!.usage.ms);
  const after = rows.map((r) => r.cacheMs
    + (r.source === "model" || r.source === "similar question" ? tape.embedMs.get(log.get(r.id)!.text)! : 0)
    + (r.source === "model" ? tape.answers.get(r.id)!.usage.ms : 0));
  const reused = after.filter((_, i) => rows[i]!.source !== "model");
  return {
    before: { p50: percentile(before, 50), p95: percentile(before, 95) }, after: { p50: percentile(after, 50), p95: percentile(after, 95) },
    reused: { p50: percentile(reused, 50), p95: percentile(reused, 95) },
  };
}
