/** What one request to the model used, as the provider reports it. */
export interface Usage {
  /** Input tokens at full price. */
  input: number;
  /** Input tokens written to the provider's prefix cache. */
  cacheWrite: number;
  /** Input tokens read from the provider's prefix cache. */
  cacheRead: number;
  output: number;
  costUsd: number;
  ms: number;
}

export interface Model {
  /** `system` is identical for every customer, so the provider can cache it. Whatever changes goes in `message`. */
  ask(system: string, message: string, schema: object): Promise<{ output: unknown; usage: Usage }>;
}

export const sumUsage = (all: readonly Usage[]): Usage =>
  all.reduce((a, b) => ({
    input: a.input + b.input, cacheWrite: a.cacheWrite + b.cacheWrite, cacheRead: a.cacheRead + b.cacheRead,
    output: a.output + b.output, costUsd: a.costUsd + b.costUsd, ms: a.ms + b.ms,
  }), { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, costUsd: 0, ms: 0 });
