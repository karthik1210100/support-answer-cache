import type { Usage } from "../src/assistant/model.ts";

/** Claude Haiku 5.5, list price in dollars for a million tokens, December 2026. The CLI writes one-hour cache entries. */
const PRICE = { input: 0.1, cacheWrite: 0.2, cacheRead: 0.01, output: 0.5 };

export const billed = (u: Usage) =>
  (u.input * PRICE.input + u.cacheWrite * PRICE.cacheWrite + u.cacheRead * PRICE.cacheRead + u.output * PRICE.output) / 1e6;

/** What the same tokens would cost with prefix caching switched off. */
export const withoutPrefixCache = (u: Usage) =>
  ((u.input + u.cacheWrite + u.cacheRead) * PRICE.input + u.output * PRICE.output) / 1e6;
