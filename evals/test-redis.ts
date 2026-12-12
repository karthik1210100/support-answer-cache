/** A private Redis for tests and replays: REDIS_URL if it is set (as in CI), otherwise one started here on a free port. */
export async function testRedis() {
  if (process.env.REDIS_URL) return { url: process.env.REDIS_URL, stop: () => {} };
  const holder = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = holder.port;
  holder.stop(true);
  const child = Bun.spawn(["redis-server", "--port", String(port), "--bind", "127.0.0.1", "--save", "", "--appendonly", "no"], { stdout: "pipe", stderr: "ignore" });
  process.on("exit", () => child.kill()); // also after a crash
  const decoder = new TextDecoder();
  let log = "";
  for await (const chunk of child.stdout) {
    log += decoder.decode(chunk);
    if (log.includes("Ready to accept connections")) return { url: `redis://127.0.0.1:${port}`, stop: () => child.kill() };
  }
  throw new Error(`redis-server did not start. This needs Redis 8.\n${log}`);
}
