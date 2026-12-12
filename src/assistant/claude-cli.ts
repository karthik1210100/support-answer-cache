import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Model } from "./model.ts";

/**
 * Talks to a Claude model through the Claude Code CLI, which accepts either a Claude login or
 * ANTHROPIC_API_KEY. The CLI gets no tools, no settings and an empty folder. It still adds a short note about
 * the machine to every request, after the system prompt, so the model sees slightly more than it is given here.
 */
export function claudeCli(model: string, effort: string, env: Record<string, string> = {}): Model {
  const cwd = mkdtempSync(join(tmpdir(), "support-"));
  return {
    async ask(system, message, schema) {
      const child = Bun.spawn([
        "claude", "-p", "--model", model, "--effort", effort, "--system-prompt", system,
        "--json-schema", JSON.stringify(schema), "--output-format", "json", "--tools", "", "--setting-sources", "",
        "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence",
      ], {
        cwd, env: { ...process.env, MAX_THINKING_TOKENS: "0", ...env },
        stdin: new Blob([message]), stdout: "pipe", stderr: "pipe", timeout: 120_000,
      });
      const [output, errors, code] = await Promise.all([
        new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
      ]);
      const reply = code === 0 ? JSON.parse(output) : undefined;
      if (!reply?.structured_output) throw new Error(`The model gave no answer (exit ${code}): ${errors}`.slice(0, 400));
      return {
        output: reply.structured_output,
        usage: {
          input: reply.usage.input_tokens, cacheWrite: reply.usage.cache_creation_input_tokens,
          cacheRead: reply.usage.cache_read_input_tokens, output: reply.usage.output_tokens,
          costUsd: reply.total_cost_usd, ms: reply.duration_api_ms,
        },
      };
    },
  };
}
