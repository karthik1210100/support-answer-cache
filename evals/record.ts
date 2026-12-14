/**
 * Asks the real model every question in a set once, with no answer cache, and saves what came back.
 * Every later result replays these answers. Uses quota, so it is run by hand.
 *   bun evals/record.ts --set log --limit 500
 */
import { mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { answer, SETUP } from "../src/assistant/assistant.ts";
import { claudeCli } from "../src/assistant/claude-cli.ts";
import { CUSTOMERS } from "../src/bank/customers.ts";
import { at, checkSetup, questions, RECORDING_DAY, readLines, type Recorded, runAndSave, type SetName } from "./sets.ts";

const { values } = parseArgs({ options: { set: { type: "string", default: "log" }, limit: { type: "string", default: "1000" } } });
const path = `recorded/${values.set}.jsonl`;
mkdirSync(at("recorded"), { recursive: true });
await checkSetup(true);

const done = new Set((await readLines<Recorded>(path)).map((r) => r.id));
const todo = (await questions(values.set as SetName)).filter((q) => !done.has(q.id)).slice(0, Number(values.limit));
const model = claudeCli(SETUP.model, SETUP.effort);

await runAndSave(path, todo, async (q): Promise<Recorded[]> => {
  const result = await answer(model, q.text, CUSTOMERS.get(q.customer)!, { today: RECORDING_DAY });
  // The CLI tells the model the account's email address. It must never reach a saved file.
  if (/@(?!tallyrook\.example)/.test(result.text)) throw new Error(`Question ${q.id}: the answer holds an email address, not saved`);
  return [{ id: q.id, ...result }];
});
