/**
 * The assistant with its cache, and the dashboard.
 *   bun src/server.ts        needs the Claude CLI, and Redis 8 at REDIS_URL
 */
import { z } from "zod";
import { answer, SETUP } from "./assistant/assistant.ts";
import { claudeCli } from "./assistant/claude-cli.ts";
import type { Model } from "./assistant/model.ts";
import { SYSTEM } from "./assistant/prompt.ts";
import { CUSTOMERS } from "./bank/customers.ts";
import { AnswerCache, FLOOR, OWN_TTL_MS, SHARED_TTL_MS } from "./cache/answer-cache.ts";
import { type Embed, localEmbedder } from "./cache/embed.ts";
import { Store } from "./cache/store.ts";
import { summarise } from "./ledger.ts";

const Ask = z.object({ question: z.string().trim().min(1).max(2_000), earlier: z.string().max(10_000).optional() });
const Event = z.discriminatedUnion("event", [
  z.object({ event: z.enum(["prompt", "policy", "catalogue"]) }),
  z.object({ event: z.literal("customer"), customer: z.string().min(1) }),
]);

const PAGE = new URL("../dist/", import.meta.url);
const fail = (status: number, error: string) => Response.json({ error }, { status });
const today = () => new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });

async function body<T>(request: Request, schema: z.ZodType<T>): Promise<T | undefined> {
  return schema.safeParse(await request.json().catch(() => undefined)).data;
}

export async function serve({ model, redisUrl, embed, port }: { model: Model; redisUrl: string; embed: Embed; port: number }) {
  const store = new Store(redisUrl, 200);
  const cache = new AnswerCache(store, embed, { setup: SETUP, book: SYSTEM, floor: FLOOR, sharedTtlMs: SHARED_TTL_MS, ownTtlMs: OWN_TTL_MS, lookupMs: 200, today });

  return Bun.serve({
    port, hostname: "127.0.0.1",
    routes: {
      "/ask": { async POST(request) {
        // The sign-in layer in front of this service sets the header. Nothing the customer types can change it.
        const customer = CUSTOMERS.get(request.headers.get("x-customer") ?? "");
        if (!customer) return fail(401, "Sign in first");
        const asked = await body(request, Ask);
        if (!asked) return fail(400, "Send { question }, up to 2,000 characters");
        const start = performance.now();
        try {
          const { text, source, costUsd, savedUsd } = await cache.ask(
            { text: asked.question, customer: customer.id, plan: customer.plan, earlier: asked.earlier },
            () => answer(model, asked.question, customer, { today: today(), earlier: asked.earlier }),
          );
          store.record({ source, ms: performance.now() - start, costUsd, savedUsd }).catch(() => {}); // a missing line in the dashboard is not the customer's problem
          return Response.json({ answer: text, source });
        } catch (error) {
          console.error(error);
          return fail(502, "The assistant could not answer. Please try again");
        }
      } },
      // For the systems that publish policies, plans, prompts and customer records. Keep it off the public network.
      "/events": { async POST(request) {
        const event = await body(request, Event);
        if (!event) return fail(400, 'Send { event: "prompt" | "policy" | "catalogue" } or { event: "customer", customer }');
        try {
          await (event.event === "customer" ? cache.customerChanged(event.customer) : cache.clear());
          return Response.json({ cleared: true });
        } catch (error) {
          console.error(error);
          return fail(503, "Not cleared. Send this event again, or old answers stay in use");
        }
      } },
      "/data.json": async () => {
        const evaluation = Bun.file(new URL("data.json", PAGE));
        const entries = await store.recorded().catch(() => undefined);
        const period = { live: true, down: !entries, ...summarise(entries ?? []) };
        return Response.json({ ...(await evaluation.exists() ? await evaluation.json() : {}), period });
      },
      "/": () => new Response(Bun.file(new URL("index.html", PAGE))),
      "/app.js": () => new Response(Bun.file(new URL("app.js", PAGE))),
      "/style.css": () => new Response(Bun.file(new URL("style.css", PAGE))),
    },
  });
}

if (import.meta.main) {
  const { url } = await serve({
    model: claudeCli(SETUP.model, SETUP.effort), embed: await localEmbedder(),
    redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:6379", port: Number(process.env.PORT ?? 8080),
  });
  console.log(`Dashboard on ${url}\nAsk with: curl ${url}ask -H 'x-customer: c-001' -d '{"question":"Where is my card?"}'`);
}
