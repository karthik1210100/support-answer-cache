import { afterAll, expect, test } from "bun:test";
import type { Model } from "../src/assistant/model.ts";
import { serve } from "../src/server.ts";
import { testRedis } from "../evals/test-redis.ts";

/** A scripted model: it asks for the card record when the question says "my card", and answers from it. */
const model: Model = {
  async ask(_system, message) {
    const usage = { input: 1, cacheWrite: 0, cacheRead: 0, output: 1, costUsd: 0.001, ms: 5 };
    if (message.includes("Their records")) return { usage, output: { outcome: "answered", records: [], answer: message.match(/Physical card ending \d+/)![0] } };
    if (/my card/i.test(message)) return { usage, output: { outcome: "needs_records", records: ["card"], answer: "" } };
    if (/fail/.test(message)) throw new Error("overloaded, account someone@example.com");
    return { usage, output: { outcome: "answered", records: [], answer: "Cards last four years." } };
  },
};

const redis = await testRedis();
const server = await serve({ model, redisUrl: redis.url, embed: async (text) => new Float32Array(/fail/.test(text) ? [0, 1] : [1, 0]), port: 0 });
afterAll(() => { server.stop(true); redis.stop(); });

const ask = (customer: string | undefined, body: unknown) => fetch(new URL("/ask", server.url), {
  method: "POST", body: JSON.stringify(body), headers: customer ? { "x-customer": customer } : {},
});
const event = (body: unknown) => fetch(new URL("/events", server.url), { method: "POST", body: JSON.stringify(body) });

test("two customers who ask where their card is hear about their own card", async () => {
  const first = await (await ask("c-001", { question: "Where is my card?" })).json();
  const second = await (await ask("c-002", { question: "Where is my card?" })).json();
  expect(first.answer).toMatch(/^Physical card ending \d+$/);
  expect(second.answer).toMatch(/^Physical card ending \d+$/);
  expect(second.answer).not.toBe(first.answer);
  expect((await (await ask("c-001", { question: "where is my card" })).json()).source).toBe("own answer");
});

test("an event empties the cache, and the dashboard numbers add up", async () => {
  await ask("c-001", { question: "How long do cards last?" });
  const samePlan = (await (await ask("c-001", { question: "how long do cards last" })).json());
  expect(samePlan.source).toBe("same question");
  expect((await event({ event: "policy" })).status).toBe(200);
  expect((await (await ask("c-001", { question: "How long do cards last?" })).json()).source).toBe("model");
  const { period } = await (await fetch(new URL("/data.json", server.url))).json();
  expect(period.questions).toBe(6);
  expect(period.bySource.model).toBe(4);
});

test("a customer event needs a customer", async () => {
  expect((await event({ event: "customer", customer: "c-001" })).status).toBe(200);
  expect((await event({ event: "customer" })).status).toBe(400);
  expect((await event({ event: "lunch" })).status).toBe(400);
});

test("bad requests are refused, and a model failure says nothing about the machine", async () => {
  expect((await ask(undefined, { question: "Hello" })).status).toBe(401);
  expect((await ask("c-999", { question: "Hello" })).status).toBe(401);
  expect((await ask("c-001", { question: "" })).status).toBe(400);
  expect((await ask("c-001", "not an object")).status).toBe(400);
  const failed = await ask("c-001", { question: "please fail" });
  expect(failed.status).toBe(502);
  expect(await failed.text()).not.toContain("@");
});

test("with Redis down, customers get answers and the dashboard says what is wrong", async () => {
  const alone = await serve({ model, redisUrl: "redis://127.0.0.1:1", embed: async () => new Float32Array([1, 0]), port: 0 });
  const reply = await fetch(new URL("/ask", alone.url), { method: "POST", body: JSON.stringify({ question: "Where is my card?" }), headers: { "x-customer": "c-001" } });
  expect((await reply.json()).source).toBe("model");
  const data = await fetch(new URL("/data.json", alone.url));
  expect(data.status).toBe(200);
  expect((await data.json()).period).toMatchObject({ live: true, down: true, questions: 0 });
  expect((await fetch(new URL("/events", alone.url), { method: "POST", body: '{"event":"policy"}' })).status).toBe(503);
  alone.stop(true);
});
