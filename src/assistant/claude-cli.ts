import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Model } from "./model.ts";

/**
 * Talks to a Claude model through the Claude Code CLI, which accepts either a Claude login or
 * ANTHROPIC_API_KEY. The CLI gets no tools, no settings and an empty folder. It still adds a short note about
 * the machine to every request, after the system prompt, so the model sees slightly more than it is given here.
 */
/** The CLI this was recorded with, and how it is run. MAX_THINKING_TOKENS=0 was meant to switch thinking off; it did not (see README). */
export const CLI = { version: "2.1.346", env: { MAX_THINKING_TOKENS: "0" } };

export function claudeCli(model: string, effort: string): Model {
  const cwd = mkdtempSync(join(tmpdir(), "support-"));
  let checked = false;
  return {
    async ask(system, message, schema) {
      if (!checked) {
        const installed = Bun.spawnSync(["claude", "--version"]).stdout.toString().trim();
        if (!installed.startsWith(CLI.version)) throw new Error(`The Claude CLI is ${installed}, not ${CLI.version}. Set CLI.version, which also empties the cache`);
        checked = true;
      }
      const child = Bun.spawn([
        "claude", "-p", "--model", model, "--effort", effort, "--system-prompt", system,
        "--json-schema", JSON.stringify(schema), "--output-format", "json", "--tools", "", "--setting-sources", "",
        "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence",
      ], {
        cwd, env: { ...process.env, ...CLI.env },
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
