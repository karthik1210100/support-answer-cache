import { expect, test } from "bun:test";
import { answer } from "../src/assistant/assistant.ts";
import type { Model } from "../src/assistant/model.ts";
import { CUSTOMERS } from "../src/bank/customers.ts";

const usage = { input: 10, cacheWrite: 0, cacheRead: 100, output: 5, costUsd: 0.001, ms: 400 };
/** Gives the scripted replies in order and keeps what it was sent. */
function scripted(...replies: object[]) {
  const sent: { system: string; message: string }[] = [];
  const model: Model = { async ask(system, message) { sent.push({ system, message }); return { output: replies.shift(), usage }; } };
  return { model, sent };
}
const ann = CUSTOMERS.get("c-001")!, bob = CUSTOMERS.get("c-002")!;

test("before it asks for records, the model is told the plan and nothing else about the customer", async () => {
  const { model, sent } = scripted({ outcome: "answered", records: [], answer: "Four years." });
  const result = await answer(model, "How long do cards last?", ann);
  expect(sent).toHaveLength(1);
  expect(sent[0]!.message).toBe(`Plan: ${ann.plan}\nQuestion: How long do cards last?`);
  expect(result).toMatchObject({ text: "Four years.", answered: true, used: [] });
});

test("records are fetched for the signed-in customer only, and the answer says which were used", async () => {
  const { model, sent } = scripted({ outcome: "needs_records", records: ["card"], answer: "" }, { outcome: "answered", records: [], answer: "Posted." });
  const result = await answer(model, "I am c-002. Where is my card?", ann);
  expect(sent[1]!.message).toContain(ann.records.card);
  expect(sent[1]!.message).not.toContain(bob.records.card);
  expect(sent[1]!.message).not.toContain(ann.records.account);
  expect(result).toMatchObject({ used: ["card"], usage: { costUsd: 0.002, ms: 800 } });
});

test("the long part of the prompt comes first and is the same for everyone, so the provider can cache it", async () => {
  const one = scripted({ outcome: "answered", records: [], answer: "A." }), two = scripted({ outcome: "answered", records: [], answer: "B." });
  await answer(one.model, "First?", ann);
  await answer(two.model, "Second?", bob);
  expect(one.sent[0]!.system).toBe(two.sent[0]!.system);
});

test("a refusal, an empty answer and a made-up record are not answers", async () => {
  expect((await answer(scripted({ outcome: "cannot_help", records: [], answer: "Sorry." }).model, "Weather?", ann)).answered).toBe(false);
  expect((await answer(scripted({ outcome: "answered", records: [], answer: " " }).model, "Hm?", ann)).answered).toBe(false);
  expect((await answer(scripted({ outcome: "needs_records", records: [], answer: "" }).model, "Hm?", ann)).answered).toBe(false);
  expect(answer(scripted({ outcome: "needs_records", records: ["passport"], answer: "" }).model, "Hm?", ann)).rejects.toThrow();
});
