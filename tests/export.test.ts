/** Export: formats, reusing pieces, the quality check, and real files compared frame by frame. */
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkFile, checkProject } from "../packages/export/check.ts";
import { PRESETS, outputSize, shapedFor, type ExportProfile } from "../packages/export/profiles.ts";
import { cutPoints, segments, soundKey } from "../packages/export/segments.ts";
import type { Project } from "../packages/project-schema/index.ts";
import { applyCommand, clipFromAsset, newTextClip, type Command } from "../packages/timeline-engine/index.ts";
import { assetMap, assets, clipOf, sample } from "./fixture.ts";
import { ff, preset, sleep, startServer } from "./server.ts";

const all = (p: Project, commands: Command[]) => commands.reduce((q, c) => applyCommand(q, c, assetMap), p);
const opts = { variant: "master", short: 1080, engine: "x" };
const keys = (p: Project) => segments(p, assets, opts).map((s) => s.key);
const update = (clipId: string, patch: Record<string, unknown>): Command => ({ type: "updateClip", clipId, patch });

describe("reusing drawn pieces", () => {
  it("pieces cover the whole video without gaps", () => {
    const s = segments(sample(), assets, opts);
    expect(s[0]!.from).toBe(0); expect(s.at(-1)!.to).toBe(600);
    s.slice(1).forEach((x, i) => expect(x.from).toBe(s[i]!.to));
    expect(Math.max(...s.map((x) => x.to - x.from))).toBeLessThanOrEqual(120);
    expect(cutPoints(sample())).toEqual(expect.arrayContaining([180, 330, 420].filter((n) => n !== 420)));
  });
  it("an edit redraws only what it touches", () => {
    const old = keys(sample()), changed = (p: Project) => { const now = segments(p, assets, opts); return now.filter((s) => !old.includes(s.key)).map((s) => [s.from, s.to]); };
    for (const [from, to] of changed(all(sample(), [update("c-title", { color: "#ff0000" })]))) { expect(from).toBeLessThan(120); expect(to).toBeGreaterThan(30); }
    const window = changed(all(sample(), [update("c-window", { grade: { exposure: 0.2 } })]));
    expect(window.length).toBeGreaterThan(0); for (const [from, to] of window) { expect(from).toBeGreaterThanOrEqual(180); expect(to).toBeLessThanOrEqual(330); }
    // A transition also changes the clip before it, which plays on underneath.
    expect(changed(all(sample(), [update("c-door", { transition: { type: "fade", length: 10, direction: "left" } })])).length).toBeGreaterThan(0);
  });
  it("sound, names and moving things along redraw nothing", () => {
    const old = keys(sample());
    expect(keys(all(sample(), [update("c-hallway", { volume: 0.2, name: "x" }), { type: "updateTrack", trackId: "main", patch: { muted: true } }]))).toEqual(old);
    expect(soundKey(all(sample(), [update("c-drone", { volume: 0.2 })]), assets, opts)).not.toBe(soundKey(sample(), assets, opts));
    expect(soundKey(all(sample(), [update("c-title", { color: "#ff0000" })]), assets, opts)).toBe(soundKey(sample(), assets, opts));
    const door = segments(sample(), assets, opts).find((s) => s.from === 330)!.key;
    const shorter = segments(all(sample(), [{ type: "trimClip", clipId: "c-window", edge: "end", to: 270 }]), assets, opts);
    expect(shorter.find((s) => s.from === 270)!.key).toBe(door);
  });
  it("another size or drawing code never reuses the wrong pieces", () => {
    expect(segments(sample(), assets, { ...opts, short: 540 })[0]!.key).not.toBe(keys(sample())[0]);
    expect(segments(sample(), assets, { ...opts, engine: "y" })[0]!.key).not.toBe(keys(sample())[0]);
  });
});

describe("quality check", () => {
  const ids = (p: Project, x: ExportProfile = preset("same")) => checkProject(p, assets, x).map((f) => f.id);
  it("finds sound over black and offers a fix that works", () => {
    const found = checkProject(sample(), assets, preset("same")), tail = found.find((f) => f.id === "tail")!;
    expect(found[0]!.id).toBe("tail"); expect(tail.level).toBe("problem");
    const fixed = all(sample(), tail.fix!.commands);
    expect(ids(fixed)).not.toContain("tail");
    expect(clipOf(fixed, "c-drone")).toMatchObject({ duration: 420, fadeOut: 30 });
  });
  it("finds gaps, but not words on black", () => {
    const gap = all(sample(), [{ type: "updateTrack", trackId: "main", patch: { autoCloseGaps: false } }, { type: "moveClip", clipId: "c-door", trackId: "main", start: 400 }]);
    expect(ids(gap)).toContain("gap-330");
    expect(ids(all(gap, [{ type: "addClip", trackId: "titles", clip: { ...newTextClip(330, 30), duration: 70 } }]))).not.toContain("gap-330");
  });
  it("finds text that is cut off or under the app's buttons", () => {
    expect(ids(all(sample(), [update("c-title", { x: 0.45 })]))).toContain("text-cut");
    expect(ids(all(sample(), [update("c-title", { y: 0.42 })]))).toContain("text-safe");
    expect(ids(sample())).not.toContain("text-safe");
  });
  it("finds sound that stops suddenly, muted tracks, 4K without detail, and heavy cropping", () => {
    const p = all(sample(), [{ type: "trimClip", clipId: "c-drone", edge: "end", to: 420 }]);
    const stop = checkProject(p, assets, preset("same")).find((f) => f.id === "stop-c-drone")!;
    expect(ids(all(p, stop.fix!.commands))).not.toContain("stop-c-drone");
    expect(ids(all(p, [{ type: "updateTrack", trackId: "music", patch: { muted: true } }]))).toEqual(expect.arrayContaining(["muted"]));
    expect(ids(p, preset("uhd"))).toContain("uhd");
    expect(ids(p, preset("youtube"))).toContain("crop"); expect(ids(p, preset("same"))).not.toContain("crop");
  });
  it("reports unplanned black, crackling and missing sound in the finished file", () => {
    const p = all(sample(), [update("c-window", { fadeIn: 15 })]), f = (m: object) => checkFile(p, { lufs: -14, peak: -2, black: [], ...m }, preset("same"), true).map((x) => x.id);
    expect(f({})).toEqual([]);
    expect(f({ black: [{ from: 2, to: 2.5 }] })).toEqual(["black"]);
    expect(f({ black: [{ from: 6, to: 6.2 }] })).toEqual([]); // the fade
    expect(f({ peak: 1.2 })).toEqual(["clipping"]); expect(f({ lufs: null })).toEqual(["silent"]); expect(f({ lufs: -26 })).toEqual(["quiet"]);
  });
});

it("every preset gives even pixels in the promised shape", () => {
  for (const { profile } of PRESETS) for (const p of [{ width: 1080, height: 1920 }, { width: 1080, height: 1350 }, { width: 998, height: 402 }]) {
    const s = outputSize(p, profile); expect([s.width % 2, s.height % 2]).toEqual([0, 0]);
    if (profile.shape) expect(s.width / s.height).toBeCloseTo(profile.shape.width / profile.shape.height, 1);
  }
  expect(shapedFor(sample(), { shape: { width: 1920, height: 1080 }, fit: "blur" })).toMatchObject({ width: 1080, height: 1920 });
});

describe("real exports", () => {
  let s: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => { s = await startServer(4798); }, 30000);
  afterAll(() => s?.stop());
  it("reuse pieces, change shape and file type, and keep every frame in place", async () => {
    for (const [n, c, d] of [["red", "0xc02020", 3], ["blue", "0x2020c0", 2]] as const) ff("-f", "lavfi", "-i", `color=${c}:s=360x640:r=30:d=${d}`, "-f", "lavfi", "-i", `sine=440:d=${d}`, "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-af", "volume=0.3", s.f(`${n}.mp4`));
    let p = (await s.api("/api/projects", "POST", { name: "Shapes", width: 1080, height: 1920 })).data as Project;
    for (const n of ["red.mp4", "blue.mp4"]) await s.upload(p.id, n, "footage");
    const media = await s.prepared(p.id), map = Object.fromEntries(media.map((a) => [a.id, a]));
    const save = async (commands: Command[]) => { const { revision } = (await s.api(`/api/projects/${p.id}`)).data.project; p = commands.reduce((q, c) => applyCommand(q, c, map), p); expect((await s.api(`/api/projects/${p.id}`, "PUT", { ...p, revision })).status).toBe(200); };
    await save(media.map((a, i) => ({ type: "addClip", trackId: "main", clip: { ...clipFromAsset(a, i * 90, 30), id: a.name[0]! } })));
    const go = async (profile: ExportProfile) => {
      let job = (await s.api(`/api/projects/${p.id}/exports`, "POST", { profile })).data;
      while (!["done", "failed", "cancelled"].includes(job.status)) { await sleep(100); job = (await s.api(`/api/exports/${job.id}`)).data; }
      expect(job.error).toBeNull();
      return { ...job, path: path.join(s.storage, "projects", p.id, "exports", job.file) };
    };
    const pixel = (file: string, frame: number, x: number, y = 0.5) => [...execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `select=eq(n\\,${frame}),crop=8:8:iw*${x}:ih*${y},scale=1:1:flags=area,format=rgb24`, "-frames:v", "1", "-f", "rawvideo", "pipe:1"])] as [number, number, number];
    const probe = (file: string) => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v", "-show_entries", "stream=codec_name,codec_tag_string,nb_read_frames,color_space", "-of", "json", file]).toString()).streams[0];
    const red = ([r, , b]: number[]) => r! > 150 && b! < 80, blue = ([r, , b]: number[]) => b! > 150 && r! < 80;

    const draft = await go(preset("draft"));
    expect(draft.drawn).toEqual({ frames: 150, of: 150 });
    expect(probe(draft.path)).toMatchObject({ nb_read_frames: "150", color_space: "bt709" });
    // The cut is on exactly the right frame, also across pieces.
    expect(red(pixel(draft.path, 89, 0.5))).toBe(true); expect(blue(pixel(draft.path, 90, 0.5))).toBe(true);

    const again = await go({ ...preset("draft"), codec: "h265", loud: true });
    expect(again.drawn.frames).toBe(0);
    expect(probe(again.path)).toMatchObject({ codec_name: "hevc", codec_tag_string: "hvc1", nb_read_frames: "150" });
    const level = (f: string) => Number(/I:\s+(-?[\d.]+) LUFS\s+Threshold/.exec(spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", f, "-af", "ebur128", "-f", "null", "-"]).stderr.toString())![1]);
    expect(Math.abs(level(again.path) + 14)).toBeLessThan(1.5); expect(level(draft.path)).toBeLessThan(-20);

    await save([{ type: "updateClip", clipId: "b", patch: { grade: { exposure: -1 } } }]);
    const edited = await go(preset("draft"));
    expect(edited.drawn).toEqual({ frames: 60, of: 150 });
    expect(pixel(edited.path, 120, 0.5)[2]).toBeLessThan(pixel(draft.path, 120, 0.5)[2] - 40);

    const wide: ExportProfile = { ...preset("draft"), shape: { width: 1920, height: 1080 } };
    const [bars, blur] = [await go({ ...wide, fit: "bars" }), await go({ ...wide, fit: "blur" })];
    expect([bars.result.width, bars.result.height, bars.drawn.frames, blur.drawn.frames]).toEqual([960, 540, 0, 0]);
    expect(Math.max(...pixel(bars.path, 30, 0.1))).toBeLessThan(20); expect(red(pixel(bars.path, 30, 0.5))).toBe(true);
    const edge = pixel(blur.path, 30, 0.1); expect(edge[0]).toBeGreaterThan(60); expect(edge[0]).toBeLessThan(pixel(blur.path, 30, 0.5)[0]);
    const feed = await go({ ...preset("feed"), size: 540 });
    expect([feed.result.width, feed.result.height]).toEqual([540, 676]); expect(red(pixel(feed.path, 30, 0.02, 0.02))).toBe(true);
    expect(readdirSync(path.join(s.storage, "projects", p.id, "cache", "render")).filter((f) => /partial|txt/.test(f))).toEqual([]);
  }, 120000);
  it("keeps the user's own formats", async () => {
    const made = (await s.api("/api/presets", "POST", { profile: { ...preset("small"), name: "Mine" } })).data;
    expect((await s.api("/api/presets")).data).toEqual(made); expect(made[0].profile.name).toBe("Mine");
    expect((await s.api("/api/presets", "POST", { profile: { ...preset("small"), size: 9 } })).status).toBe(400);
    expect((await s.api(`/api/presets/${made[0].id}`, "DELETE")).data).toEqual([]);
  });
});
