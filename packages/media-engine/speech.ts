/**
 * Offline speech recognition through faster-whisper, a free Python program.
 * It looks in VIDEO_STUDIO_PYTHON, then in a `.venv` folder in or next to the app.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import type { Asset } from "../project-schema/index.ts";
import { AiError, type Transcriber } from "../agent-orchestrator/provider.ts";
import { cacheFile, exists, run } from "./index.ts";

const APP = path.join(import.meta.dirname, "../..");
const MODEL = process.env.VIDEO_STUDIO_SPEECH_MODEL ?? "small";
const MISSING = "Speech recognition isn't set up on this computer. The README explains how, under \"Speech recognition\".";

async function python(): Promise<string> {
  const places = process.env.VIDEO_STUDIO_PYTHON ? [process.env.VIDEO_STUDIO_PYTHON] : [path.join(APP, ".venv/bin/python"), path.join(APP, "../.venv/bin/python")];
  for (const p of places) if (await exists(p)) return p;
  throw new AiError(MISSING);
}
function script(program: string, args: string[], input: Buffer, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, ["-I", path.join(import.meta.dirname, "speech.py"), ...args], { env: { ...process.env, HF_HUB_OFFLINE: "1" }, signal, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err = (err + d).slice(-3000)));
    child.stdin.on("error", () => {});
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(out.trim().split("\n").at(-1)!) : reject(new Error(err || `stopped (${code})`))));
    child.stdin.end(input);
  });
}

export const whisper: Transcriber = {
  id: "faster-whisper",
  name: "Whisper, on this computer",
  async check() {
    try { await script(await python(), ["check", MODEL], Buffer.alloc(0), AbortSignal.timeout(30_000)); return { ready: true, detail: "Runs on this computer. Sound is never sent anywhere." }; }
    catch (e) { return { ready: false, detail: e instanceof AiError ? e.message : MISSING }; }
  },
  async transcribe(dir: string, asset: Asset, language: string, signal: AbortSignal) {
    const program = await python();
    const pcm = await run("ffmpeg", ["-nostdin", "-v", "error", "-i", cacheFile(dir, asset.id, asset.kind === "video" ? "proxy.mp4" : "proxy.m4a"), "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"], { signal });
    try { return JSON.parse(await script(program, ["listen", MODEL, language], pcm, signal)); }
    catch (e) {
      if (signal.aborted) throw e;
      console.error("Speech recognition failed:", (e as Error).message);
      throw new AiError(/No module|LocalEntryNotFound|local_files_only/i.test((e as Error).message) ? MISSING : `The speech in "${asset.name}" couldn't be read.`);
    }
  },
};
