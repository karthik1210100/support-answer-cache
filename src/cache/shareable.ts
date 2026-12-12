import type { Answer } from "../assistant/assistant.ts";

/**
 * Numbers whole ("1,000", "1.5"), words cut to six letters so that "pregnant" and "pregnancy" count as the same.
 */
const tokens = (text: string) =>
  (text.toLowerCase().match(/\d+(?:[.,:/]\d+)*|\p{L}{2,}/gu) ?? []).map((t) => (/\d/.test(t) ? t : t.slice(0, 6)));

export const wordsOf = (text: string): ReadonlySet<string> => new Set(tokens(text));

/**
 * Why an answer must stay with the customer who got it, or undefined when anyone may have it.
 *
 * It never asks what the question looks like. It asks where the answer came from:
 *  1. Was the model handed customer records? The code that fetched them knows.
 *  2. Does the answer repeat a word of the question that is not in the public book? Then it carries something
 *     this customer typed, such as a name or a shop.
 *  3. Does it hold a number that is not in the public book? Then nobody can say where the number came from.
 */
export function whyPrivate(question: string, answer: Pick<Answer, "text" | "used">, book: ReadonlySet<string>): string | undefined {
  if (answer.used.length) return `used records: ${answer.used.join(", ")}`;
  const asked = wordsOf(question);
  const strange = [...wordsOf(answer.text)].filter((word) => !book.has(word) && (asked.has(word) || /\d/.test(word)));
  return strange.length ? `not from the book: ${strange.join(", ")}` : undefined;
}

/** "Can I top up £10?" and "Can I top up £10,000?" read alike and have different answers. */
export const numbersIn = (question: string) => tokens(question).filter((t) => /\d/.test(t)).sort().join(" ");
