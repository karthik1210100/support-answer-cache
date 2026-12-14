import type { Answer } from "../assistant/assistant.ts";
import type { Plan } from "../bank/customers.ts";
import type { Embed } from "./embed.ts";
import { type Book, numbersIn, whyPrivate, wordsOf } from "./shareable.ts";
import type { Saved, Store } from "./store.ts";

export interface Question {
  text: string;
  /** From the signed-in session, never from anything the customer typed. */
  customer: string;
  plan: Plan;
  /** What was said before in this chat, if anything. */
  earlier?: string;
}

export interface Settings {
  /** Everything that shapes an answer: model, temperature, tools, prompt. All of it goes into the key. */
  setup: object;
  /** The public text the assistant answers from. */
  book: string;
  /** How alike two questions must be to share an answer, from 0 to 1. */
  floor: number;
  sharedTtlMs: number;
  ownTtlMs: number;
  /** The most the whole lookup may take before the question goes to the model. A slow Redis costs no more. */
  lookupMs: number;
  /** Today's date, as the model is told it. It is in the key, so no answer outlives the day it was written. */
  today: () => string;
}

export type Source = "same question" | "own answer" | "similar question" | "same moment" | "model";

export interface Served {
  text: string;
  source: Source;
  costUsd: number;
  savedUsd: number;
  /** For a similar question: which saved question it matched, and how closely. */
  match?: { id: string; similarity: number };
}

/** Chosen on the tuning questions only. docs/DESIGN.md shows what the other choices cost. */
export const FLOOR = 0.93;

/** Shared answers live a day. Personal ones live minutes, in case word of a changed record never arrives. */
export const SHARED_TTL_MS = 24 * 3_600_000, OWN_TTL_MS = 15 * 60_000;

/** Longer questions carry details, and give an attacker room to slip text into an answer others will read. */
const LONGEST = 300;

const hash = (...parts: unknown[]) => new Bun.CryptoHasher("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);

/** Only differences that never change the meaning: case, spacing, and the punctuation at the end. */
const tidy = (question: string) => question.normalize("NFKC").toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ").replace(/[\s?!.]+$/, "").trim();
export const questionId = (question: string) => hash(tidy(question));

interface Place { id: string; space: string; epoch: string }

export class AnswerCache {
  #running = new Map<string, Promise<Answer | undefined>>();
  #saving = new Set<Promise<void>>();
  #book: Book;

  constructor(private store: Store, private embed: Embed, private settings: Settings) {
    this.#book = wordsOf(settings.book);
  }

  /** Answers from the cache if that is safe, otherwise by calling `compute`. A broken cache is a miss. */
  async ask(question: Question, compute: () => Promise<Answer>): Promise<Served> {
    const cacheable = !question.earlier && question.text.length <= LONGEST;
    const found = cacheable ? await within(this.settings.lookupMs, this.#look(question)) : undefined;
    if (found?.served) return found.served;
    if (!found?.place) return fresh(await compute());
    const { place, vector } = found;

    const moment = `${place.space}:${place.id}`;
    const running = this.#running.get(moment);
    const theirs = running && await running; // no await when nobody is asking, or a crowd would slip through together
    if (theirs) return { text: theirs.text, source: "same moment", costUsd: 0, savedUsd: theirs.usage.costUsd };
    const answer = compute();
    // Anyone who asks the same thing meanwhile waits for this. They get it only if it turns out to be shareable.
    const shared = answer.then((a) => (a.answered && !this.#whyPrivate(question, a) ? a : undefined), () => undefined);
    this.#running.set(moment, shared);
    // The customer does not wait for the save.
    const saving = answer.then((a) => attempt(() => this.#save(question, place, a, vector)), () => {}).then(() => {
      if (this.#running.get(moment) === shared) this.#running.delete(moment);
      this.#saving.delete(saving);
    });
    this.#saving.add(saving);
    return fresh(await answer);
  }

  /** Resolves when the answers still being saved are in Redis. For replays, tests and shutting down. */
  saved = async () => void await Promise.all(this.#saving);

  async #look(question: Question): Promise<{ place?: Place; vector?: Float32Array; served?: Served }> {
    const place = await attempt(() => this.#place(question));
    if (!place) return {};
    const exact = await attempt(() => this.#exact(question, place));
    if (exact) return { served: exact };
    const vector = await attempt(() => this.embed(question.text));
    const similar = vector && await attempt(() => this.#similar(question, place, vector));
    return similar ? { served: similar } : { place, vector };
  }

  /** Call this after the prompt, the policy book or the plan catalogue changes. Throws if Redis cannot be told. */
  clear = () => this.store.clearAll();

  /** Call this after anything in a customer's records changes. Throws if Redis cannot be told. */
  customerChanged = (customer: string) => this.store.clearCustomer(customer);

  #whyPrivate = (question: Question, answer: Answer) => whyPrivate(question.text, answer, this.#book);

  /** Read before the answer is written, so an answer that was overtaken by a change is saved where nobody looks. */
  async #place({ text, customer, plan }: Question): Promise<Place> {
    const [all, own] = await Promise.all([this.store.epoch("all"), this.store.epoch(customer)]);
    return { id: questionId(text), space: `${all}:${hash(this.settings.setup, plan, this.settings.today())}`, epoch: own };
  }

  async #exact({ customer }: Question, { id, space, epoch }: Place): Promise<Served | undefined> {
    const [own, shared] = await Promise.all([this.store.getOwn(customer, epoch, `${space}:${id}`), this.store.getShared(space, id)]);
    if (own) return hit(own, "own answer");
    return shared && hit(shared, "same question");
  }

  async #similar({ text }: Question, { space }: Place, vector: Float32Array): Promise<Served | undefined> {
    for (const { id, similarity, needsRecords } of await this.store.nearest(space, vector, 10)) {
      // The closest question could not be answered without looking at somebody's records, so neither can this one.
      if (similarity < this.settings.floor || needsRecords) return;
      const saved = await this.store.getShared(space, id);
      if (!saved) await this.store.forget(space, id); // expired
      else if (saved.numbers === numbersIn(text)) return { ...hit(saved, "similar question"), match: { id, similarity } };
    }
  }

  async #save(question: Question, { id, space, epoch }: Place, answer: Answer, vector?: Float32Array) {
    if (!answer.answered) return;
    const { sharedTtlMs, ownTtlMs } = this.settings;
    const saved: Saved = { text: answer.text, numbers: numbersIn(question.text), costUsd: answer.usage.costUsd };
    const personal = this.#whyPrivate(question, answer);
    if (personal) await this.store.putOwn(question.customer, epoch, `${space}:${id}`, saved, ownTtlMs);
    else await this.store.putShared(space, id, saved, sharedTtlMs);
    if (vector && (!personal || answer.used.length)) await this.store.remember(space, id, vector, answer.used.length > 0, sharedTtlMs);
  }
}

const hit = (saved: Saved, source: Source): Served => ({ text: saved.text, source, costUsd: 0, savedUsd: saved.costUsd });
const fresh = (answer: Answer): Served => ({ text: answer.text, source: "model", costUsd: answer.usage.costUsd, savedUsd: 0 });

/** The work's result, or undefined if it takes longer than `ms`. The work goes on, but nobody waits for it. */
async function within<T>(ms: number, work: Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<undefined>((done) => { timer = setTimeout(() => done(undefined), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

/** The cache is an optimisation. Whatever goes wrong inside it, the customer still gets an answer. */
async function attempt<T>(step: () => Promise<T>): Promise<T | undefined> {
  try {
    return await step();
  } catch (error) {
    console.error(`Cache skipped: ${error instanceof Error ? error.message : error}`);
  }
}
