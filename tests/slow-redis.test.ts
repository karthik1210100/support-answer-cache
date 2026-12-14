import { afterAll, expect, test } from "bun:test";
import { AnswerCache } from "../src/cache/answer-cache.ts";
import { Store } from "../src/cache/store.ts";
import { testRedis } from "../evals/test-redis.ts";

/** A Redis that is alive but answers every command late: the proxy in front of it holds each reply back. */
const redis = await testRedis(), target = new URL(redis.url);
let delayMs = 0;
const proxy = Bun.listen<{ upstream?: Awaited<ReturnType<typeof Bun.connect>>; waiting: Uint8Array[] }>({
  hostname: "127.0.0.1", port: 0,
  socket: {
    async open(client) {
      client.data = { waiting: [] };
      client.data.upstream = await Bun.connect({
        hostname: target.hostname, port: Number(target.port),
        socket: { data: (_, bytes) => { const copy = bytes.slice(); setTimeout(() => client.write(copy), delayMs); } },
      });
      for (const bytes of client.data.waiting) client.data.upstream.write(bytes);
    },
    data(client, bytes) {
      if (client.data.upstream) client.data.upstream.write(bytes);
      else client.data.waiting.push(bytes.slice());
    },
  },
});
const store = new Store(`redis://127.0.0.1:${proxy.port}`, 200);
afterAll(() => { store.close(); proxy.stop(true); redis.stop(); });

const usage = { input: 1, cacheWrite: 0, cacheRead: 0, output: 1, costUsd: 0.001, ms: 1 };
const model = async () => ({ text: "Fine.", used: [], answered: true, usage });
const near = (n: number) => new Float32Array([Math.cos(n / 1000), Math.sin(n / 1000)]);
const cache = new AnswerCache(store, async (text) => near(Number(text.split(" ").at(-1))), {
  setup: {}, book: "Fine.", floor: 0.9, sharedTtlMs: 60_000, ownTtlMs: 60_000, lookupMs: 200, today: () => "12 December 2026",
});
const timed = async (text: string) => {
  const start = performance.now();
  const served = await cache.ask({ text, customer: "c-004", plan: "Standard" }, model);
  return { source: served.source, ms: performance.now() - start };
};

test("a slow Redis costs a customer at most the lookup deadline, never the save", async () => {
  await timed("warm 1");
  delayMs = 150;
  const miss = await timed("question 2");
  expect(miss.source).toBe("model");
  expect(miss.ms).toBeLessThan(300);
});

test("ten expired near neighbours do not stretch the wait either", async () => {
  delayMs = 0;
  for (let i = 0; i < 10; i++) await cache.ask({ text: `seed ${5000 + i}`, customer: "c-004", plan: "Standard" }, model);
  await cache.saved();
  const admin = new Bun.RedisClient(redis.url);
  for (const key of (await admin.send("KEYS", ["answers:shared:*"])) as string[]) await admin.send("DEL", [key]);
  admin.close();
  delayMs = 150;
  expect((await timed("seed 5005")).ms).toBeLessThan(300);
});
