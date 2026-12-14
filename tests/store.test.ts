import { expect, test } from "bun:test";
import { Store } from "../src/cache/store.ts";
import { testRedis } from "../evals/test-redis.ts";

const saved = { text: "Your card ending 1234 is frozen.", numbers: "", costUsd: 0.001 };

// CI's Redis is a shared service that cannot be started with other settings, so this runs where redis-server is installed.
test.skipIf(!!process.env.THROWAWAY_REDIS_URL)("a personal answer is never saved without its expiry, even if setting the expiry alone would fail", async () => {
  const redis = await testRedis(["--rename-command", "HPEXPIRE", ""]), store = new Store(redis.url, 200);
  await store.putOwn("c-004", "epoch", "question", saved, 100).catch(() => {});
  await Bun.sleep(300);
  expect(await store.getOwn("c-004", "epoch", "question")).toBeUndefined();
  store.close();
  redis.stop();
});
