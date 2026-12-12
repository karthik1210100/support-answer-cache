/**
 * Saves the position of every question in a set, so replays and CI need neither the embedding model nor the network.
 *   bun evals/make-vectors.ts
 */
import { localEmbedder } from "../src/cache/embed.ts";
import { at, questions, SETS } from "./sets.ts";

const embed = await localEmbedder();
await embed("warm up");
for (const set of SETS) {
  const texts = [...new Set((await questions(set)).map((q) => q.text))];
  const vectors: Float32Array[] = [], ms: number[] = [];
  for (const text of texts) {
    const start = performance.now();
    vectors.push((await embed(text)).slice());
    ms.push(Number((performance.now() - start).toFixed(2)));
  }
  const all = new Float32Array(vectors.flatMap((v) => [...v]));
  await Bun.write(at(`recorded/${set}.vectors`), all.buffer);
  await Bun.write(at(`recorded/${set}.embed-ms.json`), JSON.stringify(ms));
  console.log(set, texts.length, `${ms.toSorted((a, b) => a - b)[Math.floor(ms.length / 2)]} ms each at the median`);
}
