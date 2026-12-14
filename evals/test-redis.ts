/**
 * A Redis for tests and replays, started here on a free port. CI names one in THROWAWAY_REDIS_URL instead. It is not
 * called REDIS_URL, because tests empty it, and that name may point at a real one.
 */
export async function testRedis(settings: string[] = []) {
  const given = process.env.THROWAWAY_REDIS_URL;
  if (given && !settings.length) return { url: given, stop: () => {} };
  const holder = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = holder.port;
  holder.stop(true);
  const child = Bun.spawn(["redis-server", "--port", String(port), "--bind", "127.0.0.1", "--save", "", "--appendonly", "no", ...settings], { stdout: "pipe", stderr: "ignore" });
  process.on("exit", () => child.kill()); // also after a crash
  const decoder = new TextDecoder();
  let log = "";
  for await (const chunk of child.stdout) {
    log += decoder.decode(chunk);
    if (log.includes("Ready to accept connections")) return { url: `redis://127.0.0.1:${port}`, stop: () => child.kill() };
  }
  throw new Error(`redis-server did not start. This needs Redis 8.\n${log}`);
}
