import type { Answer } from "../assistant/assistant.ts";

/** Accent marks off, so "José", "Jose" and a "José" typed with a separate accent are one word. Case is kept. */
const plain = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "");

const WORD = /\d+(?:[.,:/]\d+)*|\p{L}{2,}/gu;
const isNumber = (word: string) => /\d/.test(word);
const isCapital = (word: string) => /^\p{Lu}/u.test(word);
/** Six letters, so "pregnant" typed and "pregnancy" answered count as the same thing. */
const stem = (word: string) => (isNumber(word) ? word : word.toLowerCase().slice(0, 6));

/** True where every word has a capital anyway: the start of a sentence, a line or a numbered paragraph. */
function startsSentence(text: string, index: number) {
  const before = text.slice(Math.max(0, index - 12), index);
  return (index <= 12 && /^[\s"“(]*$/.test(before)) || /([.!?:]|\n[\s\d.#*-]*)\s*["“(]?$/.test(before);
}

/** A capital where a sentence would not need one, or "Will, ..." at the start: how names are written. */
const namePosition = (text: string, word: string, index: number) =>
  isCapital(word) && (!startsSentence(text, index) || text[index + word.length] === ",");

export interface Book {
  /** Every word and number, in lower case. */
  words: ReadonlySet<string>;
  /** Words the book writes as names or labels, with a capital mid-sentence: Visa, PIN, Cards, Premium. */
  names: ReadonlySet<string>;
  /** Web and email addresses the book gives itself. */
  addresses: ReadonlySet<string>;
}

export function wordsOf(text: string): Book {
  const clean = plain(text), words = new Set<string>(), names = new Set<string>();
  for (const { 0: word, index } of clean.matchAll(WORD)) {
    words.add(word.toLowerCase());
    if (namePosition(clean, word, index)) names.add(word);
  }
  return { words, names, addresses: new Set(addressesIn(clean)) };
}

/** Anything that looks like a link, a domain or an email address. */
const WEB = /(?:https?:\/\/|www\.)\S+|[\p{L}\d._%+-]*@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+|\b[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.\p{Ll}{2,}\b(?:\/[\p{L}\d/_-]*)?/gu;
const addressesIn = (text: string) => (text.match(WEB) ?? []).map((address) => address.replace(/[.,;:!?)]+$/, "").toLowerCase());

/**
 * Why an answer must stay with the customer who got it, or undefined when anyone may have it.
 *
 * It never asks what the question looks like. It asks where the answer came from:
 *  1. Was the model handed customer records? The code that fetched them knows.
 *  2. Does it hold a web or email address that the book does not give? An attacker can plant one.
 *  3. Does it repeat something from the question that the book never writes in that form? Then it carries something
 *     this customer typed, such as a name or a shop. "Hi Will" is a name: the book only writes "will" in lower case.
 *  4. Does it hold a number that is not in the book? Then nobody can say where the number came from.
 */
export function whyPrivate(question: string, answer: Pick<Answer, "text" | "used">, book: Book): string | undefined {
  if (answer.used.length) return `used records: ${answer.used.join(", ")}`;
  const text = plain(answer.text);
  const unknown = addressesIn(text).filter((address) => !book.addresses.has(address));
  if (unknown.length) return `a web or email address the book does not give: ${unknown.join(", ")}`;
  const asked = new Set((plain(question).match(WORD) ?? []).map(stem));
  const strange = new Set<string>();
  for (const { 0: word, index } of text.matchAll(WORD)) {
    if (!isNumber(word) && !asked.has(stem(word))) continue;
    const known = namePosition(text, word, index) ? book.names.has(word) : book.words.has(word.toLowerCase());
    if (!known) strange.add(word);
  }
  return strange.size ? `not from the book: ${[...strange].join(", ")}` : undefined;
}

const SMALL = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES: Record<string, number> = { hundred: 100, thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, bn: 1e9, billion: 1e9 };
const SYMBOLS = new Set(["£", "€", "$"]);
const CURRENCY: Record<string, string> = { pound: "£", pounds: "£", quid: "£", gbp: "£", euro: "€", euros: "€", eur: "€", dollar: "$", dollars: "$", usd: "$" };
const wordValue = (word: string) => (SMALL.includes(word) ? SMALL.indexOf(word) : TENS.indexOf(word) > 1 ? TENS.indexOf(word) * 10 : undefined);

/**
 * The amounts in a question, written one way: "£10k", "£10,000" and "ten thousand pounds" are all "£10000".
 * "Can I top up £10?" and "Can I top up £10,000?" read alike and need different answers.
 */
export function numbersIn(question: string): string {
  const t = plain(question).toLowerCase().match(/[£€$%]|\d+(?:[.,]\d+)*|\p{L}+/gu) ?? [];
  const found: string[] = [];
  for (let i = 0; i < t.length; i++) {
    const first = t[i]!, start = i, digits = /^\d/.test(first);
    let part = digits ? Number(first.replace(/,(?=\d{3}\b)/g, "")) : wordValue(first);
    if (first === "a" && (SCALES[t[i + 1] ?? ""] ?? 0) >= 100) part = 1; // "a thousand"
    if (first === "one" && !SCALES[t[i + 1] ?? ""] && !CURRENCY[t[i + 1] ?? ""]) part = undefined; // "which one"
    if (part === undefined) continue;
    if (Number.isNaN(part)) { found.push(first); continue; } // a date such as 12.12.2026
    let total = 0;
    // Read on while the amount goes on: "twenty five", "one hundred and fifty", "ten thousand", "10k".
    while (i + 1 < t.length) {
      const next = t[i + 1]!;
      if (SCALES[next]) {
        part *= SCALES[next]!;
        if (SCALES[next]! >= 1e3) [total, part] = [total + part, 0];
      } else if (!digits && wordValue(next) !== undefined) part += wordValue(next)!;
      else if (!(next === "and" && !digits && wordValue(t[i + 2] ?? "") !== undefined)) break;
      i++;
    }
    const before = t[start - 1] ?? "", after = t[i + 1] ?? "";
    found.push(`${SYMBOLS.has(before) ? before : CURRENCY[after] ?? ""}${total + part}${after === "%" ? "%" : ""}`);
  }
  return found.sort().join(" ");
}
