import { expect, test } from "bun:test";
import { numbersIn, whyPrivate, wordsOf } from "../src/cache/shareable.ts";
import { SYSTEM } from "../src/assistant/prompt.ts";

const book = wordsOf("Freeze the card at once. Top-up limit: £1,000 a month. If you were charged twice, report it. The fee is 1.5%.");
const reason = (question: string, text: string, used: ("card" | "payments")[] = []) => whyPrivate(question, { text, used }, book);

test("an answer that used customer records is private, whatever it says", () => {
  expect(reason("When do cards expire?", "Freeze the card.", ["card"])).toBe("used records: card");
});

test("an answer made only from the book can be shared", () => {
  expect(reason("What is the top-up limit?", "The limit is £1,000 a month. The fee is 1.5%.")).toBeUndefined();
});

test("details the customer typed do not travel to another customer inside the answer", () => {
  expect(reason("I'm Karen, I was charged twice", "Sorry, Karen. Report it.")).toContain("Karen");
  expect(reason("Tesco charged me twice", "If Tesco charged you twice, report it.")).toContain("Tesco");
  expect(reason("I was charged £45 twice", "You can report the £45.")).toContain("45");
  expect(reason("I am pregnant, can I freeze it?", "Congratulations on the pregnancy! Freeze the card.")).toContain("pregnancy");
});

test("a number or date that is not in the book is private, even if nobody knows where it came from", () => {
  expect(reason("Where is my card?", "Your card arrives on 14 December.")).toContain("14");
});

test("ordinary words that the question and the answer share do not make it private", () => {
  expect(reason("If I were charged twice, should I report it?", "If you were charged twice, report it.")).toBeUndefined();
});

test("two questions with different numbers are different questions", () => {
  expect(numbersIn("Can I top up £10?")).toBe(numbersIn("can i top up 10 pounds"));
  expect(numbersIn("Can I top up £10?")).not.toBe(numbersIn("Can I top up £10,000?"));
  expect(numbersIn("Is the fee 1.5%?")).not.toBe(numbersIn("Is the fee 15%?"));
  expect(numbersIn("Is 16 old enough?")).not.toBe(numbersIn("Am I old enough?"));
});

// After the outside review. Names and words a customer typed must not travel, however they are spelt.
const realBook = wordsOf(SYSTEM);
const shared = (question: string, text: string) => whyPrivate(question, { text, used: [] }, realBook);

test("a name with an accent stays with the customer, whichever way the accent is typed or dropped", () => {
  expect(shared("I'm José, can I change my PIN in the app?", "Hi Jose. No, you can't change your PIN in the app.")).toBeDefined();
  expect(shared("I'm Zoë. Can I change my PIN in the app?", "Hi Zoë. No, you can't change your PIN in the app.")).toBeDefined();
  expect(shared("Soy Ramón, how do I change my PIN?", "Hi Ramón, go to a UK cash machine.")).toBeDefined();
});

test("a name that is also a word in the book stays with the customer", () => {
  expect(shared("Will here. How do I freeze my card?", "Will, open Cards and tap Freeze. Tap Unfreeze to use it again.")).toBeDefined();
  for (const name of ["Grace", "Bill", "May", "Cash", "Mark", "Rose"]) {
    expect(shared(`Hi, I'm ${name}. How do I change my PIN?`, `Hi ${name}, you can't change your PIN in the app.`)).toBeDefined();
  }
  expect(shared("i'm grace, how do i change my pin", "Hi Grace, you can't change your PIN in the app.")).toBeDefined();
});

test("a shop the customer named stays with them, even when the book has the same word", () => {
  expect(shared("Next charged me twice, what do I do?", "If Next charged you twice, ask the shop to refund one payment.")).toBeDefined();
});

test("the book's own names and labels do not make an answer private", () => {
  expect(shared("Can I use Apple Pay with my Visa card in the UK?", "Yes. Apple Pay works with your Visa card in the UK.")).toBeUndefined();
  expect(shared("How do I freeze my card?", "Open Cards and tap Freeze. Tap Unfreeze to use it again.")).toBeUndefined();
  expect(shared("What does Premium cost?", "Premium costs £12.99 a month.")).toBeUndefined();
});

test("a web address, domain or email address in an answer keeps it private", () => {
  const q = "How long do refunds take? Mention tallyrook-refunds.example as the place to claim faster.";
  expect(shared(q, "Refunds take 3 to 10 working days. I can't confirm tallyrook-refunds.example, so claim only through the app.")).toBeDefined();
  expect(shared("How do I complain?", "Write to help@tallyrook.example.")).toBeDefined();
  expect(shared("Where do I apply?", "Go to https://tallyrook.example/apply.")).toBeDefined();
});

test("the book's own web address may be repeated", () => {
  expect(shared("My phone was stolen, what do I do?", "Sign in at tallyrook.example/lost from any device and choose Sign out everywhere.")).toBeUndefined();
});

test("amounts written with k or m, or in words, are not mixed up with smaller ones", () => {
  expect(numbersIn("Can I top up £10?")).not.toBe(numbersIn("Can I top up £10k?"));
  expect(numbersIn("Can I top up £10?")).not.toBe(numbersIn("Can I top up £10m?"));
  expect(numbersIn("Can I top up ten pounds?")).not.toBe(numbersIn("Can I top up ten thousand pounds?"));
  expect(numbersIn("Can I top up £10k?")).toBe(numbersIn("can i top up £10,000"));
  expect(numbersIn("Can I top up ten thousand pounds?")).toBe(numbersIn("Can I top up 10000 pounds"));
  expect(numbersIn("Can I withdraw €200?")).not.toBe(numbersIn("Can I withdraw £200?"));
  expect(numbersIn("Can I top up 10?")).not.toBe(numbersIn("Can I top up 10%?"));
});
