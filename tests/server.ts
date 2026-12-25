/** Starts a real server on its own port with throwaway storage. */
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PRESETS } from "../packages/export/profiles.ts";
import type { Asset } from "../packages/project-schema/index.ts";

export const ff = (...a: string[]) => execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-y", ...a]);
export const preset = (id: string) => PRESETS.find((p) => p.id === id)!.profile;
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function startServer(port: number) {
  const base = `http://127.0.0.1:${port}`;
  const tmp = mkdtempSync(path.join(os.tmpdir(), "video-studio-test-"));
  const storage = path.join(tmp, "storage");
  const f = (n: string) => path.join(tmp, n);
  const server = spawn(process.execPath, ["--import", "tsx", "apps/server/src/index.ts"], { env: { ...process.env, PORT: String(port), VIDEO_STUDIO_STORAGE: storage }, stdio: ["ignore", "inherit", "pipe"] });
  let errors = "";
  server.stderr.on("data", (d) => (errors += d));
  const stop = () => { server.kill(); rmSync(tmp, { recursive: true, force: true }); };
  const api = async (url: string, method = "GET", body?: unknown) => {
    const r = await fetch(base + url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, data: (await r.json()) as any };
  };
  const upload = async (id: string, name: string, category: string) =>
    (await (await fetch(`${base}/api/projects/${id}/assets?name=${encodeURIComponent(name)}&category=${category}`, { method: "POST", body: readFileSync(f(name)) })).json()) as { asset: Asset; duplicate: boolean };
  const prepared = async (id: string): Promise<Asset[]> => {
    for (let i = 0; i < 400; i++) { const l = (await api(`/api/projects/${id}/assets`)).data as Asset[]; if (l.every((a) => a.status !== "processing")) return l; await sleep(100); }
    throw new Error("media was never prepared");
  };
  for (let i = 0; i < 150; i++) { if (await fetch(`${base}/api/projects`).then((r) => r.ok, () => false)) return { base, storage, f, api, upload, prepared, stop }; await sleep(100); }
  stop();
  throw new Error(`server did not start: ${errors}`);
}
