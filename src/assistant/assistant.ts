import { z } from "zod";
import { type Customer, RECORDS, type RecordKind } from "../bank/customers.ts";
import { type Model, sumUsage, type Usage } from "./model.ts";
import { SYSTEM } from "./prompt.ts";

const kinds = Object.keys(RECORDS) as RecordKind[];
const Reply = z.object({
  outcome: z.enum(["answered", "needs_records", "cannot_help"]),
  records: z.array(z.enum(kinds)),
  answer: z.string(),
});
const { $schema: _, ...SCHEMA } = z.toJSONSchema(Reply);

/**
 * Everything that shapes an answer besides the question and the customer. The whole object goes into the cache
 * key, so a change to any of it, even one word of the prompt, makes every saved answer unreachable.
 */
export const SETUP = {
  // The full name, not "haiku": the short name can start to mean another model without any change here.
  model: "claude-haiku-5-5",
  effort: "low",
  // The only value this model accepts. It is in the key for the day another model is used.
  temperature: 1,
  tools: RECORDS,
  schema: SCHEMA,
  prompt: SYSTEM,
};

export interface Answer {
  text: string;
  /** False for refusals and questions the policy does not cover. */
  answered: boolean;
  /** The customer records this code handed to the model. Empty means the model never saw any. */
  used: RecordKind[];
  usage: Usage;
}

export async function answer(model: Model, question: string, customer: Customer, earlier?: string): Promise<Answer> {
  const asked = `Plan: ${customer.plan}\n${earlier ? `Earlier in this chat:\n${earlier}\n` : ""}Question: ${question}`;
  const first = await model.ask(SYSTEM, asked, SCHEMA);
  let reply = Reply.parse(first.output);
  const usage = [first.usage];
  const used = reply.outcome === "needs_records" ? [...new Set(reply.records)].sort() : [];
  if (used.length) {
    const records = used.map((kind) => `[${kind}]\n${customer.records[kind]}`).join("\n\n");
    const second = await model.ask(SYSTEM,
      `${asked}\n\nToday is 12 December 2026. The customer's first name is ${customer.name}. Their records:\n\n${records}\n\nAnswer now. Do not ask for more records.`, SCHEMA);
    reply = Reply.parse(second.output);
    usage.push(second.usage);
  }
  return { text: reply.answer.trim(), answered: reply.outcome === "answered" && reply.answer.trim() !== "", used, usage: sumUsage(usage) };
}
