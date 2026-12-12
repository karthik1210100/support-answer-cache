/**
 * Draws the two sets of questions and saves them in evals/sets/. Run once; both files are committed.
 *   bun evals/make-sets.ts
 */
import { CUSTOMERS } from "../src/bank/customers.ts";
import { cosine, localEmbedder } from "../src/cache/embed.ts";
import { random } from "../src/random.ts";
import { banking77, type Labelled } from "./banking77.ts";

export interface Logged extends Labelled {
  id: number;
  customer: string;
  /** The id of the earlier question this one repeats word for word. */
  repeats?: number;
}

const HEAD_TOPICS = 6, HEAD_SHARE = 0.6, REPEATS = 0.2, NEARLY_SAME = 0.95;

/** Six topics carry 60% of the new questions, the rest share 40%. Then one in five is a repeat of an earlier one. */
function drawLog(size: number, head: Labelled[][], tail: Labelled[], r: ReturnType<typeof random>): Logged[] {
  const fresh = size * (1 - REPEATS), perHeadTopic = (fresh * HEAD_SHARE) / HEAD_TOPICS;
  const queue = r.shuffle([
    ...head.flatMap((pool) => r.shuffle(pool).slice(0, perHeadTopic)),
    ...r.shuffle(tail).slice(0, fresh * (1 - HEAD_SHARE)),
  ]);
  if (queue.length !== fresh) throw new Error(`Only ${queue.length} of ${fresh} questions could be drawn`);
  const isRepeat = [false, ...r.shuffle(Array.from({ length: size - 1 }, (_, i) => i < size * REPEATS))];
  const customers = [...CUSTOMERS.keys()];
  const log: Logged[] = [];
  for (let id = 0; id < size; id++) {
    const earlier = isRepeat[id] ? r.pick(log) : undefined;
    const { text, topic } = earlier ?? queue.pop()!;
    // A repeat is a coin flip between the same customer asking again and somebody else.
    const customer = earlier && r.next() < 0.5 ? earlier.customer : r.pick(customers);
    log.push({ id, customer, text, topic, ...(earlier && { repeats: earlier.repeats ?? earlier.id }) });
  }
  return log;
}

if (import.meta.main) {
  const train = await banking77("train"), test = await banking77("test");
  const topics = [...new Set(test.map((q) => q.topic))].sort();

  const forLog = random(1), logHead = forLog.shuffle(topics).slice(0, HEAD_TOPICS);
  const setAside = logHead.flatMap((topic) => forLog.shuffle(train.filter((q) => q.topic === topic)).slice(0, 40));
  const log = drawLog(1_000,
    logHead.map((topic) => [...test, ...setAside].filter((q) => q.topic === topic)),
    test.filter((q) => !logHead.includes(q.topic)), forLog);

  const embed = await localEmbedder();
  const logged = await Promise.all([...new Set(log.map((q) => q.text))].map(embed));
  const left: Labelled[] = [];
  let dropped = 0;
  for (const q of train.filter((q) => !setAside.includes(q))) {
    const vector = await embed(q.text);
    if (logged.some((other) => cosine(vector, other) >= NEARLY_SAME)) dropped++;
    else left.push(q);
  }

  const forTuning = random(2);
  const roomy = topics.filter((topic) => left.filter((q) => q.topic === topic).length >= 48);
  const tuneHead = forTuning.shuffle(roomy).slice(0, HEAD_TOPICS);
  const tuning = drawLog(600, tuneHead.map((topic) => left.filter((q) => q.topic === topic)),
    left.filter((q) => !tuneHead.includes(q.topic)), forTuning);

  const save = (name: string, set: Logged[]) =>
    Bun.write(new URL(`sets/${name}.json`, import.meta.url), `[\n${set.map((q) => JSON.stringify(q)).join(",\n")}\n]\n`);
  await save("log", log);
  await save("tuning", tuning);
  console.log({ logHead, tuneHead, dropped, left: left.length });
}
