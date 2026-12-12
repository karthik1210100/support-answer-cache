/** Turns a question into a list of numbers. Questions that mean nearly the same land close together. */
export type Embed = (text: string) => Promise<Float32Array>;

/** A 34 MB model that runs on the CPU, so no question leaves the machine to be compared. */
export async function localEmbedder(): Promise<Embed> {
  const { env, pipeline } = await import("@huggingface/transformers"); // large, and replays do not need it
  env.cacheDir = new URL("../../data/models/", import.meta.url).pathname;
  const model = await pipeline("feature-extraction", "Xenova/bge-small-en-v1.5", {
    dtype: "q8", revision: "ea104dacec62c0de699686887e3f920caeb4f3e3", session_options: { intraOpNumThreads: 2 },
  });
  return async (text) => (await model(text, { pooling: "cls", normalize: true })).data as Float32Array;
}

export const cosine = (a: Float32Array, b: Float32Array) => a.reduce((sum, x, i) => sum + x * b[i]!, 0);
