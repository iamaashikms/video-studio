/**
 * Uses the Claude Code program installed and signed in on this computer, so
 * usage counts against that person's own Claude plan. For personal use only:
 * Anthropic doesn't allow apps to route other people's requests through
 * claude.ai plans. A shared build needs a provider that takes the person's own key.
 */
import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import os from "node:os";
import path from "node:path";
import { AiError, type AiProvider } from "./provider.ts";

const MODEL = process.env.VIDEO_STUDIO_CLAUDE_MODEL ?? "claude-opus-5-6";
const TIMEOUT = 120_000, CAREFUL_TIMEOUT = 300_000;

function program(): string | null {
  const places = process.env.VIDEO_STUDIO_CLAUDE_PATH
    ? [process.env.VIDEO_STUDIO_CLAUDE_PATH]
    : [...(process.env.PATH ?? "").split(path.delimiter), path.join(os.homedir(), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin"].filter(Boolean).map((d) => path.join(d, process.platform === "win32" ? "claude.exe" : "claude"));
  return places.find((f) => { try { accessSync(f, constants.X_OK); return true; } catch { return false; } }) ?? null;
}

function run(args: string[], input: string, signal?: AbortSignal): Promise<{ out: string; err: string }> {
  const file = program();
  if (!file) return Promise.reject(new AiError("Claude Code isn't installed on this computer, so the assistant can't answer."));
  // Without these, an API key in the environment would be billed instead of the plan.
  const { ANTHROPIC_API_KEY: _k, ANTHROPIC_AUTH_TOKEN: _t, CLAUDECODE: _c, ...env } = process.env;
  return new Promise((resolve, reject) => {
    // An empty folder, so no project files or instructions are picked up.
    const child = spawn(file, args, { cwd: os.tmpdir(), env, signal, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err = (err + d).slice(-2000)));
    child.stdin.on("error", () => {});
    child.on("error", reject);
    child.on("close", () => resolve({ out, err }));
    child.stdin.end(input);
  });
}

export const claudeCli: AiProvider = {
  id: "claude-cli",
  name: "Claude (your plan)",
  async check() {
    try {
      const { out } = await run(["auth", "status"], "", AbortSignal.timeout(15_000));
      return JSON.parse(out).loggedIn
        ? { ready: true, detail: "Uses your Claude plan through Claude Code." }
        : { ready: false, detail: "Claude Code isn't signed in. Open a terminal, type claude, press Return, and sign in." };
    } catch (e) {
      return { ready: false, detail: e instanceof AiError ? e.message : "Claude Code didn't respond. Try again in a moment." };
    }
  },
  async complete({ system, prompt, schema, signal, pictures = [], careful }) {
    const limit = AbortSignal.timeout(careful || pictures.length ? CAREFUL_TIMEOUT : TIMEOUT);
    // Pictures can only be sent as a message in Claude Code's streaming format.
    const content = [...pictures.flatMap((p) => [{ type: "text", text: p.label }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: p.jpeg.toString("base64") } }]), { type: "text", text: prompt }];
    const input = pictures.length ? `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n` : prompt;
    let result: { out: string; err: string };
    try {
      result = await run([
        "-p", ...(pictures.length ? ["--input-format", "stream-json", "--output-format", "stream-json", "--verbose"] : ["--output-format", "json"]),
        "--model", MODEL, "--effort", careful ? "medium" : "low",
        // No tools, no personal settings, nothing saved: it can only answer.
        "--tools", "", "--safe-mode", "--strict-mcp-config", "--no-session-persistence",
        "--system-prompt", system, "--json-schema", JSON.stringify(schema),
      ], input, AbortSignal.any([signal, limit]));
    } catch (e) {
      if (limit.aborted && !signal.aborted) throw new AiError("Claude took too long to answer. Nothing was changed.");
      throw e;
    }
    let answer: any;
    try { answer = pictures.length ? result.out.split("\n").filter(Boolean).map((l) => JSON.parse(l)).findLast((m) => m.type === "result") : JSON.parse(result.out);
      if (!answer) throw new Error("no result"); } catch {
      console.error("Claude Code output:", result.err || result.out.slice(0, 500));
      throw new AiError("Claude Code didn't give a readable answer. Nothing was changed.");
    }
    if (answer.is_error || answer.structured_output === undefined) {
      const said = String(answer.result ?? "").slice(0, 300);
      throw new AiError(/log ?in|authenticat/i.test(said)
        ? "Claude Code isn't signed in. Open a terminal, type claude, press Return, and sign in."
        : `Claude couldn't answer${said ? `: ${said}` : "."}`);
    }
    return answer.structured_output;
  },
};
