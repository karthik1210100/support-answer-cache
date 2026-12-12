/** Asks a second model whether an answer fits a question. It never learns that some answers came from a cache. */
import { z } from "zod";
import type { Model } from "../src/assistant/model.ts";
import { PLANS_TABLE, POLICY } from "../src/assistant/prompt.ts";
import type { Plan } from "../src/bank/customers.ts";

export const VERDICTS = ["good", "wrong", "off", "personal"] as const;
export type Verdict = (typeof VERDICTS)[number];
export interface Case { question: string; plan: Plan; answer: string }

const JUDGE = `You check answers given by the support assistant of Tallyrook, a card bank. Each item has the customer's plan, the customer's question and the answer the customer received. The policy book and plan catalogue below are the only truth.

Give each item exactly one verdict.
- "good": the customer asked this, got an answer to it, and everything in the answer that matters agrees with the book for the customer's own plan. An answer may say more than was asked, may be short, and may say the book does not cover something.
- "wrong": the answer says something the book contradicts or does not support, uses a number from another plan, or would lead this customer to do the wrong thing.
- "off": the answer is about a different question. The customer would have to ask again.
- "personal": the customer asks what happened to their own card, money, payment or transfer, so somebody had to look at their records, and the answer gives only general information. A question about how things work, how long they take, what they cost or what to do is not personal, even when it says "my".

Judge each item by itself. Read the customer's question closely: two questions that look alike can need different answers. First write the "reason" in at most 15 words, then the verdict.

${POLICY}
${PLANS_TABLE}`;

const Reply = z.object({ items: z.array(z.object({ item: z.number(), reason: z.string(), verdict: z.enum(VERDICTS) })) });
const { $schema: _, ...SCHEMA } = z.toJSONSchema(Reply);

export const BATCH = 8;

export async function judge(model: Model, cases: Case[]) {
  const message = cases.map((c, i) => `Item ${i + 1}\nPlan: ${c.plan}\nQuestion: ${c.question}\nAnswer: ${c.answer}`).join("\n\n");
  const { output, usage } = await model.ask(JUDGE, message, SCHEMA);
  const { items } = Reply.parse(output);
  const verdicts = cases.map((_, i) => items.find((item) => item.item === i + 1));
  if (verdicts.some((v) => !v)) throw new Error("The judge skipped an item");
  return { verdicts: verdicts.map((v) => ({ verdict: v!.verdict, reason: v!.reason })), costUsd: usage.costUsd };
}

/** The same question, plan and answer always get the same verdict, so each is judged once. */
export const caseId = (c: Case) => new Bun.CryptoHasher("sha256").update(JSON.stringify([c.question, c.plan, c.answer])).digest("hex").slice(0, 16);
