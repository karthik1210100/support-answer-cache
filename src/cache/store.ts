import { RedisClient } from "bun";
import type { Entry } from "../ledger.ts";

export interface Saved {
  text: string;
  /** The numbers in the question it was written for. */
  numbers: string;
  /** What the model charged for it, which is what each later use saves. */
  costUsd: number;
}

export interface Neighbour { id: string; similarity: number; needsRecords: boolean }

const EPOCH = "answers:epoch:", SHARED = "answers:shared:", SIMILAR = "answers:similar:", OWN = "answers:own:", LEDGER = "answers:ledger";
const DAY_MS = 86_400_000;

/**
 * Everything that touches Redis. Every call either finishes within the time limit or throws; what to do about a
 * failure is the caller's decision.
 *
 * An "epoch" is a random id that is part of every key. Replacing it makes everything saved under the old one
 * unreachable at once, including an answer that is still being written. If Redis loses an epoch, a new random one
 * is made, so old answers can never come back by accident, as they could with a counter that restarts at zero.
 */
export class Store {
  #redis: RedisClient;
  #limitMs: number;

  constructor(url: string, limitMs: number) {
    this.#limitMs = limitMs;
    this.#redis = new RedisClient(url, { maxRetries: 1_000_000, connectionTimeout: 1_000 });
    this.#redis.connect().catch(() => {}); // it keeps trying, and every command has its own time limit
  }

  close() {
    this.#redis.close();
  }

  async #send(command: string, ...args: string[]): Promise<any> {
    const reply = this.#redis.send(command, args);
    reply.catch(() => {}); // a reply that comes after the time limit has nobody waiting for it
    let timer: Timer | undefined;
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Redis did not answer ${command} in ${this.#limitMs} ms`)), this.#limitMs);
    });
    try {
      return await Promise.race([reply, limit]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The current epoch of a scope ("all", or one customer), made now if there is none. */
  async epoch(scope: string): Promise<string> {
    const fresh = crypto.randomUUID();
    return (await this.#send("SET", EPOCH + scope, fresh, "NX", "GET", "PX", String(30 * DAY_MS))) ?? fresh;
  }

  async #newEpoch(scope: string): Promise<string | null> {
    return this.#send("SET", EPOCH + scope, crypto.randomUUID(), "GET", "PX", String(30 * DAY_MS));
  }

  async getShared(space: string, id: string): Promise<Saved | undefined> {
    const saved = await this.#send("GET", `${SHARED}${space}:${id}`);
    return saved ? JSON.parse(saved) : undefined;
  }

  async putShared(space: string, id: string, saved: Saved, ttlMs: number) {
    await this.#send("SET", `${SHARED}${space}:${id}`, JSON.stringify(saved), "PX", String(ttlMs));
  }

  async getOwn(customer: string, epoch: string, id: string): Promise<Saved | undefined> {
    const saved = await this.#send("HGET", `${OWN}${customer}:${epoch}`, id);
    return saved ? JSON.parse(saved) : undefined;
  }

  async putOwn(customer: string, epoch: string, id: string, saved: Saved, ttlMs: number) {
    // One command, so the answer and its expiry are written together or not at all (Redis 8).
    await this.#send("HSETEX", `${OWN}${customer}:${epoch}`, "PX", String(ttlMs), "FIELDS", "1", id, JSON.stringify(saved));
  }

  /** Remembers where a question lies, and whether its answer needed records. Never the question itself. */
  async remember(space: string, id: string, vector: Float32Array, needsRecords: boolean, ttlMs: number) {
    const key = SIMILAR + space;
    await this.#send("VADD", key, "VALUES", String(vector.length), ...Array.from(vector, String), `${needsRecords ? "records" : "answer"}:${id}`, "NOQUANT");
    await this.#send("PEXPIRE", key, String(ttlMs));
  }

  /** The closest questions, best first. TRUTH compares with every one of them, which is exact. */
  // shortcut: one comparison per saved question, drop TRUTH to use the approximate index above about 50,000
  async nearest(space: string, vector: Float32Array, count: number): Promise<Neighbour[]> {
    const reply = await this.#send("VSIM", SIMILAR + space, "VALUES", String(vector.length), ...Array.from(vector, String), "WITHSCORES", "COUNT", String(count), "TRUTH");
    return Object.entries(reply ?? {}).map(([name, score]) => {
      const [kind, id] = name.split(":");
      return { id: id!, needsRecords: kind === "records", similarity: Number(score) * 2 - 1 }; // Redis reports (1 + cosine) / 2
    }).sort((a, b) => b.similarity - a.similarity);
  }

  async forget(space: string, id: string) {
    await this.#send("VREM", SIMILAR + space, `answer:${id}`);
  }

  /** The last 10,000 questions, for the dashboard. Emptying the cache does not touch them. */
  async record(entry: Entry) {
    await this.#send("LPUSH", LEDGER, JSON.stringify(entry));
    await this.#send("LTRIM", LEDGER, "0", "9999");
  }

  async recorded(): Promise<Entry[]> {
    return (await this.#send("LRANGE", LEDGER, "0", "-1")).map((line: string) => JSON.parse(line));
  }

  async clearCustomer(customer: string) {
    const old = await this.#newEpoch(customer);
    if (old) await this.#send("UNLINK", `${OWN}${customer}:${old}`);
  }

  /** The new epoch empties the cache at once. The deletion that follows only frees the memory. */
  async clearAll() {
    await this.#newEpoch("all");
    for (const prefix of [SHARED, SIMILAR, OWN]) {
      let cursor = "0";
      do {
        const [next, keys] = await this.#send("SCAN", cursor, "MATCH", `${prefix}*`, "COUNT", "1000");
        if (keys.length) await this.#send("UNLINK", ...keys);
        cursor = next;
      } while (cursor !== "0");
    }
  }
}
