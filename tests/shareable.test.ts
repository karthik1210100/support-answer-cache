import { expect, test } from "bun:test";
import { sameNumbers, whyPrivate, wordsOf } from "../src/cache/shareable.ts";

const book = wordsOf("Freeze the card at once. Top-ups: £1,000 a month. If you were charged twice, report it. The fee is 1.5%.");
const reason = (question: string, text: string, used: ("card" | "payments")[] = []) => whyPrivate(question, { text, used }, book);

test("an answer that used customer records is private, whatever it says", () => {
  expect(reason("When do cards expire?", "Freeze the card.", ["card"])).toBe("used records: card");
});

test("an answer made only from the book can be shared", () => {
  expect(reason("What is the top-up limit?", "The limit is £1,000 a month. The fee is 1.5%.")).toBeUndefined();
});

test("details the customer typed do not travel to another customer inside the answer", () => {
  expect(reason("I'm Karen, I was charged twice", "Sorry, Karen. Report it.")).toContain("karen");
  expect(reason("Tesco charged me twice", "If Tesco charged you twice, report it.")).toContain("tesco");
  expect(reason("I was charged £45 twice", "You can report the £45.")).toContain("45");
  expect(reason("I am pregnant, can I freeze it?", "Congratulations on the pregnancy! Freeze the card.")).toContain("pregna");
});

test("a number or date that is not in the book is private, even if nobody knows where it came from", () => {
  expect(reason("Where is my card?", "Your card arrives on 14 December.")).toContain("14");
});

test("ordinary words that the question and the answer share do not make it private", () => {
  expect(reason("If I were charged twice, should I report it?", "If you were charged twice, report it.")).toBeUndefined();
});

test("two questions with different numbers are different questions", () => {
  expect(sameNumbers("Can I top up £10?", "can i top up 10 pounds")).toBe(true);
  expect(sameNumbers("Can I top up £10?", "Can I top up £10,000?")).toBe(false);
  expect(sameNumbers("Is 16 old enough?", "Am I old enough?")).toBe(false);
});
