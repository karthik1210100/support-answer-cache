import { z } from "zod";
import { type Customer, RECORDS, type RecordKind } from "../bank/customers.ts";
import { CLI } from "./claude-cli.ts";
import { type Model, sumUsage, type Usage } from "./model.ts";
import { SYSTEM } from "./prompt.ts";

const kinds = Object.keys(RECORDS) as RecordKind[];
const Reply = z.object({
  outcome: z.enum(["answered", "needs_records", "cannot_help"]),
  records: z.array(z.enum(kinds)),
  answer: z.string(),
});
const { $schema: _, ...SCHEMA } = z.toJSONSchema(Reply);

/** The messages around the question. They shape the answer as much as the prompt does. */
const TEMPLATES = {
  question: "Plan: {plan}\n{earlier}Question: {question}",
  earlier: "Earlier in this chat:\n{earlier}\n",
  records: "{asked}\n\nToday is {today}. The customer's first name is {name}. Their records:\n\n{records}\n\nAnswer now. Do not ask for more records.",
};
/** One pass over the template, so text inside a value is never read as a slot. */
const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, name: string) => values[name]!);

/**
 * Everything that shapes an answer besides the question, the customer and the date. The whole object goes into the cache
 * key, so a change to any of it, even one word of the prompt, makes every saved answer unreachable.
 */
export const SETUP = {
  // The full name, not "haiku": the short name can start to mean another model without any change here.
  model: "claude-haiku-5-5",
  effort: "low",
  // The only value this model accepts. It is in the key for the day another model is used.
  temperature: 1,
  // The CLI adds a note of its own after the prompt, which can change with its version.
  cli: CLI,
  tools: RECORDS,
  schema: SCHEMA,
  templates: TEMPLATES,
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

export interface Context {
  /** "14 December 2026". Answers from records can depend on it. */
  today: string;
  /** What was said before in this chat, if anything. */
  earlier?: string;
}

export async function answer(model: Model, question: string, customer: Customer, { today, earlier }: Context): Promise<Answer> {
  const asked = fill(TEMPLATES.question, { plan: customer.plan, earlier: earlier ? fill(TEMPLATES.earlier, { earlier }) : "", question });
  const first = await model.ask(SYSTEM, asked, SCHEMA);
  let reply = Reply.parse(first.output);
  const usage = [first.usage];
  const used = reply.outcome === "needs_records" ? [...new Set(reply.records)].sort() : [];
  if (used.length) {
    const records = used.map((kind) => `[${kind}]\n${customer.records[kind]}`).join("\n\n");
    const second = await model.ask(SYSTEM, fill(TEMPLATES.records, { asked, today, name: customer.name, records }), SCHEMA);
    reply = Reply.parse(second.output);
    usage.push(second.usage);
  }
  return { text: reply.answer.trim(), answered: reply.outcome === "answered" && reply.answer.trim() !== "", used, usage: sumUsage(usage) };
}
