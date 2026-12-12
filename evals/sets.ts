import { appendFileSync } from "node:fs";
import type { Answer } from "../src/assistant/assistant.ts";
import type { Logged } from "./make-sets.ts";

export const SETS = ["tuning", "log"] as const;
export type SetName = (typeof SETS)[number];
export type Recorded = Answer & { id: number };

export const at = (path: string) => new URL(path, import.meta.url).pathname;

export const questions = (set: SetName): Promise<Logged[]> => Bun.file(at(`sets/${set}.json`)).json();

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
