/**
 * Puts a set of questions through the real cache, in order, with the recorded answers standing in for the model.
 * The cache code and Redis are the ones the server uses. Only the model is replaced, so a replay is free.
 */
import { RedisClient } from "bun";
import { SETUP } from "../src/assistant/assistant.ts";
import { SYSTEM } from "../src/assistant/prompt.ts";
import { CUSTOMERS } from "../src/bank/customers.ts";
import { AnswerCache, OWN_TTL_MS, SHARED_TTL_MS, type Source } from "../src/cache/answer-cache.ts";
import type { Embed } from "../src/cache/embed.ts";
import { Store } from "../src/cache/store.ts";
import type { Logged } from "./make-sets.ts";
import { at, questions, RECORDING_DAY, readLines, type Recorded, type SetName } from "./sets.ts";
import { testRedis } from "./test-redis.ts";

export interface Replayed {
  id: number;
  source: Source;
  /** The question whose recorded answer was served, or -1 if it was saved before this run began. */
  from: number;
  similarity?: number;
  /** Time spent in the cache itself, without embedding the question. */
  cacheMs: number;
}

export interface Tape {
  set: SetName;
  log: Logged[];
  answers: Map<number, Recorded>;
  embed: Embed;
  embedMs: Map<string, number>;
}

export async function loadTape(set: SetName): Promise<Tape> {
  const log = await questions(set);
  const texts = [...new Set(log.map((q) => q.text))];
  const all = new Float32Array(await Bun.file(at(`recorded/${set}.vectors`)).arrayBuffer());
  const size = all.length / texts.length;
  const vectors = new Map(texts.map((text, i) => [text, all.subarray(i * size, (i + 1) * size)]));
  const ms: number[] = await Bun.file(at(`recorded/${set}.embed-ms.json`)).json();
  return {
    set, log, embed: async (text) => vectors.get(text)!, embedMs: new Map(texts.map((text, i) => [text, ms[i]!])),
    answers: new Map((await readLines<Recorded>(`recorded/${set}.jsonl`)).map((r) => [r.id, r])),
  };
}

/** 0.80 to 0.99, the range shown in the curve. */
export const FLOORS = Array.from({ length: 20 }, (_, i) => (80 + i) / 100);

export const planOf = (q: Logged) => CUSTOMERS.get(q.customer)!.plan;

/** A Redis of its own for replays. */
export async function openBench() {
  const redis = await testRedis(), store = new Store(redis.url, 1_000), admin = new RedisClient(redis.url);
  return {
    store,
    flush: async () => void await admin.send("FLUSHDB", []),
    close() { store.close(); admin.close(); redis.stop(); },
  };
}
export type Bench = Awaited<ReturnType<typeof openBench>>;

/** A floor above 1 switches similar questions off. */
export const cacheFor = (bench: Bench, embed: Embed, floor: number, setup: object = SETUP) =>
  new AnswerCache(bench.store, embed, { setup, book: SYSTEM, floor, sharedTtlMs: SHARED_TTL_MS, ownTtlMs: OWN_TTL_MS, lookupMs: 60_000, today: () => RECORDING_DAY });

/** 400,000 questions a month is one every 6.5 seconds. */
const MS_PER_QUESTION = (30 * 86_400_000) / 400_000;

/**
 * A replay takes a second where the real log would take two hours, so nothing expires by itself. A personal answer
 * that would have expired by now is therefore counted as a new model call.
 */
const tooOld = ({ source }: { source: Source }, id: number, from: number) => source === "own answer" && from >= 0 && (id - from) * MS_PER_QUESTION > OWN_TTL_MS;

export async function run(cache: AnswerCache, tape: Tape, log = tape.log): Promise<Replayed[]> {
  const author = new Map<string, number>(); // which question each answer was written for
  const rows: Replayed[] = [];
  for (const q of log) {
    const start = performance.now();
    const served = await cache.ask({ text: q.text, customer: q.customer, plan: planOf(q) }, async () => tape.answers.get(q.id)!);
    const cacheMs = performance.now() - start;
    await cache.saved(); // the next question must see this one's answer, as it would after a few seconds live
    if (served.source === "model" && !author.has(served.text)) author.set(served.text, q.id);
    const from = served.source === "model" ? q.id : author.get(served.text) ?? -1;
    if (tooOld(served, q.id, from)) rows.push({ id: q.id, source: "model", from: q.id, cacheMs });
    else rows.push({ id: q.id, source: served.source, from, cacheMs, ...(served.match && { similarity: served.match.similarity }) });
  }
  return rows;
}

/** One run from an empty Redis. */
export async function replay(bench: Bench, tape: Tape, floor: number, log = tape.log): Promise<Replayed[]> {
  await bench.flush();
  return run(cacheFor(bench, tape.embed, floor), tape, log);
}
