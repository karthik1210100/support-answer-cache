import { appendFileSync } from "node:fs";
import { type Answer, SETUP } from "../src/assistant/assistant.ts";
import type { Logged } from "./make-sets.ts";

export const SETS = ["tuning", "log"] as const;

/** The day the answers were recorded. Replays keep it, as the model was told it. */
export const RECORDING_DAY = "12 December 2026";
export type SetName = (typeof SETS)[number];
export type Recorded = Answer & { id: number };

export const at = (path: string) => new URL(path, import.meta.url).pathname;

export const questions = (set: SetName): Promise<Logged[]> => Bun.file(at(`sets/${set}.json`)).json();

/** Recorded answers are only worth replaying while the prompt, the policy and the model are the ones that gave them. */
export async function checkSetup(write = false) {
  const path = at("recorded/setup.sha256"), now = new Bun.CryptoHasher("sha256").update(JSON.stringify(SETUP)).digest("hex");
  if (write && !(await Bun.file(path).exists())) await Bun.write(path, now);
  if (await Bun.file(path).text() !== now) throw new Error("The prompt, policy or model changed after the answers were recorded. Delete evals/recorded and record them again");
}

export async function readLines<T>(path: string): Promise<T[]> {
  const file = Bun.file(at(path));
  return await file.exists() ? (await file.text()).split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
}

/** Runs jobs a few at a time and saves each result as it arrives, so an interrupted run can continue. */
export async function runAndSave<J, R>(path: string, jobs: J[], run: (job: J) => Promise<R[]>, parallel = 4) {
  const queue = [...jobs];
  let failed = 0;
  console.log(`${queue.length} to do`);
  await Promise.all(Array.from({ length: parallel }, async () => {
    for (let job = queue.shift(); job !== undefined; job = queue.shift()) {
      try {
        for (const row of await run(job)) appendFileSync(at(path), `${JSON.stringify(row)}\n`);
      } catch (error) {
        failed++; // not saved, so the next run tries it again
        console.error(error instanceof Error ? error.message : error);
      }
    }
  }));
  console.log(failed ? `${failed} failed. Run again to retry them.` : "Done.");
  if (failed) process.exitCode = 1;
}
