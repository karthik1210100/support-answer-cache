/**
 * The obvious cache: the key is the question and nothing else. It gets the same tidying of case and punctuation, the
 * same comparison of meanings and the same floor as the real one, so the only difference is what it ignores: who is
 * asking, on which plan, and where the answer came from.
 */
import { questionId } from "../src/cache/answer-cache.ts";
import { cosine } from "../src/cache/embed.ts";
import type { Tape } from "./replay.ts";

export async function naiveReplay(tape: Tape, floor: number): Promise<{ id: number; from: number }[]> {
  const exact = new Map<string, number>(), saved: { vector: Float32Array; from: number }[] = [];
  const rows: { id: number; from: number }[] = [];
  for (const q of tape.log) {
    const vector = await tape.embed(q.text);
    let best = { similarity: floor, from: -1 };
    for (const other of exact.has(questionId(q.text)) ? [] : saved) {
      const similarity = cosine(vector, other.vector);
      if (similarity >= best.similarity) best = { similarity, from: other.from };
    }
    const from = exact.get(questionId(q.text)) ?? best.from;
    if (from < 0 && tape.answers.get(q.id)!.answered) {
      exact.set(questionId(q.text), q.id);
      saved.push({ vector, from: q.id });
    }
    rows.push({ id: q.id, from: from < 0 ? q.id : from });
  }
  return rows;
}
