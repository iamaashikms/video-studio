/** What happens when things go wrong: cancelling, bad files, other websites, damaged files. */
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { applyCommand, newTextClip } from "../packages/timeline-engine/index.ts";
import { ff, sleep, preset, startServer } from "./server.ts";

let s: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => { s = await startServer(4792); }, 30_000);
afterAll(() => s?.stop());

it("cancels a running export and leaves no file behind", async () => {
  let p = (await s.api("/api/projects", "POST", { name: "Long", width: 1080, height: 1920 })).data;
  p = applyCommand(p, { type: "addClip", trackId: "titles", clip: { ...newTextClip(0, 30), duration: 9000 } }, {});
  await s.api(`/api/projects/${p.id}`, "PUT", p);
  const job = (await s.api(`/api/projects/${p.id}/exports`, "POST", { profile: preset("uhd") })).data;
  const status = async () => (await s.api(`/api/exports/${job.id}`)).data.status;
  for (let i = 0; i < 300 && (await status()) !== "rendering"; i++) await sleep(100);
  expect(await status()).toBe("rendering");
  await s.api(`/api/exports/${job.id}`, "DELETE");
  for (let i = 0; i < 100 && (await status()) === "rendering"; i++) await sleep(100);
  expect(await status()).toBe("cancelled");
  expect(readdirSync(path.join(s.storage, "projects", p.id, "exports"))).toEqual([]);
}, 60_000);

it("refuses bad requests and unreadable files", async () => {
  const empty = (await s.api("/api/projects", "POST", { name: "", width: 1920, height: 1080 })).data;
  expect((await s.api(`/api/projects/${empty.id}/exports`, "POST", { profile: preset("same") })).data.error).toMatch(/empty/);
  expect((await fetch(`${s.base}/api/projects`, { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" })).status).toBe(403);
  expect((await s.api("/api/projects/..%2F..%2Fetc")).status).toBe(404);
  writeFileSync(s.f("notes.mp4"), "not a video");
  expect((await s.upload(empty.id, "notes.mp4", "footage")).asset.status).toBe("processing");
  expect((await s.prepared(empty.id))[0]).toMatchObject({ status: "failed", error: expect.stringMatching(/isn't a video/) });
}, 30_000);

it("recovers from the backup when the project file is damaged", async () => {
  const p = (await s.api("/api/projects", "POST", { name: "Safe", width: 1080, height: 1080 })).data;
  await s.api(`/api/projects/${p.id}`, "PUT", { ...p, brief: "second save" });
  writeFileSync(path.join(s.storage, "projects", p.id, "project.json"), '{"half a fi');
  expect((await s.api(`/api/projects/${p.id}`)).data.project.name).toBe("Safe");
});

it("remakes prepared files that have gone missing when the project is opened", async () => {
  ff("-f", "lavfi", "-i", "testsrc2=s=320x240:r=30:d=1", "-f", "lavfi", "-i", "sine=440:d=1", "-pix_fmt", "yuv420p", s.f("clip.mp4"));
  const p = (await s.api("/api/projects", "POST", { name: "Cleared", width: 1080, height: 1920 })).data;
  await s.upload(p.id, "clip.mp4", "footage");
  const [before] = await s.prepared(p.id), dir = path.join(s.storage, "projects", p.id, "cache");
  rmSync(dir, { recursive: true });
  const opened = await Promise.all([1, 2].map(() => s.api(`/api/projects/${p.id}`)));
  expect(opened.map((o) => o.data.assets[0].status)).toEqual(["processing", "processing"]);
  expect(await s.prepared(p.id)).toEqual([before]);
  for (const f of ["proxy.mp4", "thumbs.jpg", "peaks"]) expect(existsSync(path.join(dir, `${before!.id}-${f}`))).toBe(true);
  expect((await s.api(`/api/projects/${p.id}`)).data.assets[0].status).toBe("ready");
}, 30_000);
