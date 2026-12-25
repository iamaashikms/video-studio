/** Phase 1 acceptance: import 3 videos + 3 sounds, edit, save, reopen, export, and check the real file. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { projectDuration, type Project } from "../packages/project-schema/index.ts";
import { applyCommand, clipFromAsset, newTextClip, type Command } from "../packages/timeline-engine/index.ts";
import { ff, sleep, preset, startServer } from "./server.ts";

let s: Awaited<ReturnType<typeof startServer>>;

/** Average colour of a small area, given as fractions of the frame. */
const pixel = (file: string, t: number, x: number, y: number) =>
  [...ff("-ss", String(t), "-i", file, "-frames:v", "1", "-vf", `crop=20:20:iw*${x}-10:ih*${y}-10,scale=1:1:flags=area,format=rgb24`, "-f", "rawvideo", "pipe:1")] as [number, number, number];
/** Loudness of one tone (Goertzel) in a slice of the soundtrack. */
const tone = (file: string, t: number, hz: number) => {
  const b = ff("-ss", String(t), "-t", "0.3", "-i", file, "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1");
  const n = Math.floor(b.length / 2), k = 2 * Math.cos((2 * Math.PI * hz) / 16000);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < n; i++) { const v = b.readInt16LE(i * 2) / 32768 + k * s1 - s2; s2 = s1; s1 = v; }
  return (2 * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2))) / n;
};

beforeAll(async () => {
  s = await startServer(4791);
  const { f } = s;

  // iPhone-style: HDR HEVC, stored sideways with a rotation tag. Upright it is red on top, blue below.
  ff("-f", "lavfi", "-i", "color=red:s=960x1080:r=30:d=3", "-f", "lavfi", "-i", "color=blue:s=960x1080:r=30:d=3", "-f", "lavfi", "-i", "sine=300:d=3",
    "-filter_complex", "[0][1]hstack,format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc[v]", "-map", "[v]", "-map", "2",
    "-c:v", "libx265", "-pix_fmt", "yuv420p10le", "-x265-params", "log-level=error", "-tag:v", "hvc1", "-c:a", "aac", f("flat.mov"));
  ff("-display_rotation", "-90", "-i", f("flat.mov"), "-c", "copy", f("phone.mov"));
  ff("-f", "lavfi", "-i", "color=green:s=1280x720:r=24:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", f("landscape.mp4"));
  ff("-f", "lavfi", "-i", "color=yellow:s=640x640:r=25:d=2", "-c:v", "libvpx-vp9", "-deadline", "realtime", f("web.webm"));
  ff("-f", "lavfi", "-i", "sine=1000:d=8", "-c:a", "libmp3lame", f("music.mp3"));
  ff("-f", "lavfi", "-i", "sine=2000:d=1", f("hit.wav"));
  ff("-f", "lavfi", "-i", "sine=3000:d=2", "-c:a", "aac", f("voice.m4a"));
}, 60_000);
afterAll(() => s?.stop());

it("imports, edits, saves, reopens and exports a matching MP4", async () => {
  const { api, upload, f, storage, prepared } = s;
  const project = (await api("/api/projects", "POST", { name: "Trip / day 1", width: 1080, height: 1920 })).data as Project;
  const url = `/api/projects/${project.id}`;
  const names = [["phone.mov", "footage"], ["landscape.mp4", "footage"], ["web.webm", "footage"], ["music.mp3", "music"], ["hit.wav", "sfx"], ["voice.m4a", "voiceover"]] as const;
  for (const [n, c] of names) expect((await upload(project.id, n, c)).duplicate).toBe(false);
  expect((await upload(project.id, "hit.wav", "sfx")).duplicate).toBe(true);

  const list = await prepared(project.id);
  expect(list.map((a) => [a.name, a.status, a.error])).toEqual(names.map(([n]) => [n, "ready", null]));
  const A = Object.fromEntries(list.map((a) => [a.name, a]));
  expect(A["phone.mov"]).toMatchObject({ width: 1080, height: 1920, hdr: true, needsMaster: true });
  expect(A["landscape.mp4"]).toMatchObject({ needsMaster: false, hasAudio: false });
  const map = Object.fromEntries(list.map((a) => [a.id, a]));

  let p = project;
  const run = (c: Command) => { p = applyCommand(p, c, map); };
  const put = (name: string, trackId: string, start: number) => { const clip = clipFromAsset(A[name]!, start, 30); run({ type: "addClip", trackId, clip }); return clip.id; };
  const phone = put("phone.mov", "main", 0);
  put("landscape.mp4", "main", 90);
  const web = put("web.webm", "main", 180);
  run({ type: "trimClip", clipId: phone, edge: "end", to: 60 });      // phone 0-2s, green 2-5s, yellow 5-7s
  run({ type: "moveClip", clipId: web, trackId: "main", start: 65 });  // yellow 2-4s, green 4-7s
  const music = put("music.mp3", "music", 0);
  run({ type: "trimClip", clipId: music, edge: "end", to: 210 });
  run({ type: "updateClip", clipId: music, patch: { volume: 0.5 } });
  put("hit.wav", "sfx", 90);
  put("voice.m4a", "voice", 135);
  const text = { ...newTextClip(150, 30), text: "HELLO", background: "#ff00ff", size: 200 };
  run({ type: "addClip", trackId: "titles", clip: text });
  run({ type: "trimClip", clipId: text.id, edge: "end", to: 210 });
  expect(projectDuration(p)).toBe(210);

  expect((await api(url, "PUT", p)).status).toBe(200);
  expect((await api(url, "PUT", p)).status).toBe(409); // a second, out-of-date window can't overwrite
  const reopened = (await api(url)).data.project as Project;
  expect(reopened.tracks).toEqual(p.tracks);

  let job = (await api(`${url}/exports`, "POST", { profile: preset("draft") })).data;
  const seen: number[] = [];
  while (!["done", "failed", "cancelled"].includes(job.status)) { await sleep(150); job = (await api(`/api/exports/${job.id}`)).data; if (job.status === "rendering") seen.push(job.progress); }
  expect(job.error).toBeNull();
  expect(seen).toEqual([...seen].sort((a, b) => a - b));
  expect(job.result).toMatchObject({ width: 540, height: 960 });
  expect(Math.abs(job.result.seconds - 7)).toBeLessThan(0.1);
  const out = path.join(storage, "projects", project.id, "exports", job.file);

  const [r, g, b] = [0, 1, 2] as const;
  const top = pixel(out, 1, 0.5, 0.2), bottom = pixel(out, 1, 0.5, 0.8);
  expect(top[r]).toBeGreaterThan(150); expect(top[b]).toBeLessThan(90);        // upright phone footage
  expect(bottom[b]).toBeGreaterThan(150); expect(bottom[r]).toBeLessThan(90);
  for (const t of [2.1, 3.9]) { const y = pixel(out, t, 0.5, 0.2); expect(y[r]).toBeGreaterThan(200); expect(y[g]).toBeGreaterThan(200); }
  const green = pixel(out, 4.1, 0.5, 0.2); expect(green[g]).toBeGreaterThan(90); expect(green[r]).toBeLessThan(60);
  const label = pixel(out, 6, 0.5, 0.465); expect(label[r]).toBeGreaterThan(180); expect(label[b]).toBeGreaterThan(180); // text box
  expect(pixel(out, 4.8, 0.5, 0.465)[r]).toBeLessThan(60);                    // not there before 5s

  expect(tone(out, 0.5, 300)).toBeGreaterThan(0.05);                          // the phone clip's own sound
  expect(tone(out, 2.5, 300)).toBeLessThan(0.01);
  expect(tone(out, 0.5, 1000) / tone(f("music.mp3"), 0.5, 1000)).toBeCloseTo(0.5, 1);
  expect(tone(out, 3.3, 2000)).toBeGreaterThan(0.05); expect(tone(out, 2.6, 2000)).toBeLessThan(0.01);
  expect(tone(out, 5, 3000)).toBeGreaterThan(0.05); expect(tone(out, 4.1, 3000)).toBeLessThan(0.01);

  const kept = path.join(storage, "projects", project.id, "media", A["phone.mov"]!.file);
  const sha = (x: string) => createHash("sha256").update(readFileSync(x)).digest("hex");
  expect(sha(kept)).toBe(sha(f("phone.mov")));                                 // original untouched
}, 90_000);

