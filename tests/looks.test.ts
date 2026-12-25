/** Colour, LUTs, effects and transitions, including real exported pixels. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compile } from "../packages/agent-orchestrator/operations.ts";
import { autoColourCommands, before, correction, lookCommands, transitionCommands } from "../packages/looks/commands.ts";
import { parseCube } from "../packages/looks/cube.ts";
import { LOOKS, TITLES } from "../packages/looks/presets.ts";
import type { Footage } from "../packages/project-schema/footage.ts";
import { Project, loadProject } from "../packages/project-schema/index.ts";
import { applyCommand, clipFromAsset, compare, type Command } from "../packages/timeline-engine/index.ts";
import { assetMap, assets, clipOf, sample } from "./fixture.ts";
import { ff, sleep, preset, startServer } from "./server.ts";

const all = (p: Project, commands: Command[]) => commands.reduce((q, c) => applyCommand(q, c, assetMap), p);
const main = (p: Project) => p.tracks.find((t) => t.id === "main")!.clips as any[];
const fade = { type: "fade", seconds: 1, direction: "left" } as const;
const invert = `TITLE "x"\nLUT_3D_SIZE 2\n${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => [1 - (i & 1), 1 - ((i >> 1) & 1), 1 - (i >> 2)].join(" ")).join("\n")}`;

describe("transitions", () => {
  it("change no timing and sit on the second clip of each pair", () => {
    const p = all(sample(), transitionCommands(sample(), null, fade));
    expect(main(p).map((c) => c.transition?.length ?? null)).toEqual([null, 30, 30]);
    expect(main(p).map((c) => c.start)).toEqual(main(sample()).map((c) => c.start));
  });
  it("stay sensible when clips are cut, copied, trimmed or reordered", () => {
    const p = all(sample(), transitionCommands(sample(), null, fade));
    const split = main(all(p, [{ type: "splitClip", clipId: "c-window", at: 240 }]));
    expect(split.map((c) => !!c.transition)).toEqual([false, true, false, true]);
    expect(main(all(p, [{ type: "duplicateClip", clipId: "c-window" }]))[2].transition).toBeNull();
    expect(clipOf(all(p, [{ type: "trimClip", clipId: "c-window", edge: "end", to: 190 }]), "c-window").transition.length).toBe(10);
    const first = all(p, [{ type: "moveClip", clipId: "c-window", trackId: "main", start: 0 }]);
    expect(main(first)[0].id).toBe("c-window");
    expect(before(main(first), main(first)[0])).toBeUndefined();
  });
  it("say why when there is nothing to join", () => expect(() => transitionCommands(sample(), ["c-hallway"], fade)).toThrow(/two clips that touch/));
});

describe("colour", () => {
  const notes = (o: Record<string, [number, number, number, number, number, number]>) => new Map(Object.entries(o).map(([id, [low, mid, high, r, g, b]]) => [id, { colour: [0, 1, 2, 3, 4, 5].map((t) => ({ t, low, mid, high, r, g, b })) } as Footage]));
  it("one setting changes without touching the others", () => {
    const p = all(sample(), [...lookCommands(sample(), ["c-window"], "cold-night"), { type: "updateClip", clipId: "c-window", patch: { grade: { contrast: 0.5 } } }]);
    expect(clipOf(p, "c-window").grade).toMatchObject({ contrast: 0.5, warmth: LOOKS["cold-night"].grade.warmth });
    expect(compare(sample(), p)[0]!.text).toMatch(/colour/);
    expect(() => all(sample(), [{ type: "updateClip", clipId: "c-window", patch: { grade: { contrast: 7 } } }])).toThrow();
  });
  it("correction is gentle and leaves good footage alone", () => {
    expect(correction({ low: 0.1, mid: 0.45, high: 0.85, r: 0.45, g: 0.45, b: 0.45 })).toEqual({ exposure: 0, contrast: 0, warmth: 0, tint: 0 });
    const orange = correction({ low: 0.02, mid: 0.15, high: 0.35, r: 0.25, g: 0.18, b: 0.1 });
    expect(orange.exposure).toBeGreaterThan(0.1); expect(orange.warmth).toBeLessThan(0);
    expect(Math.max(...Object.values(orange).map((v) => Math.abs(v as number)))).toBeLessThanOrEqual(0.6);
  });
  it("matching moves the other clips towards the chosen one, which stays as it is", () => {
    const n = notes({ hallway: [0.1, 0.5, 0.9, 0.5, 0.5, 0.5], window: [0.05, 0.25, 0.5, 0.2, 0.25, 0.35], door: [0.1, 0.5, 0.9, 0.5, 0.5, 0.5] });
    const p = all(sample(), autoColourCommands(sample(), n, null, "c-hallway"));
    expect(clipOf(p, "c-window").grade.exposure).toBeGreaterThan(0.2); expect(clipOf(p, "c-window").grade.warmth).toBeGreaterThan(0.1);
    expect(clipOf(p, "c-hallway")).toEqual(clipOf(sample(), "c-hallway")); expect(clipOf(p, "c-door")).toEqual(clipOf(sample(), "c-door"));
    expect(() => autoColourCommands(sample(), notes({ hallway: [0.1, 0.45, 0.85, 0.45, 0.45, 0.45] }), ["c-hallway"], null)).toThrow(/already/);
  });
});

describe("LUT files", () => {
  it("are read, one-line kinds too", () => {
    expect(parseCube(invert)).toMatchObject({ size: 2 });
    expect([...parseCube(invert).data.slice(0, 4)]).toEqual([1, 1, 1, 1]);
    expect(parseCube("LUT_1D_SIZE 2\n0 0 0\n1 1 1").data.length).toBe(33 ** 3 * 4);
  });
  it("are refused with a reason when broken", () => {
    for (const [t, why] of [["hello", /isn't a colour/], ["LUT_3D_SIZE 3\n0 0 0", /doesn't match/], ["", /isn't a .cube/], [`${invert}\nDOMAIN_MAX 4 4 4`, /wider range/]] as const) expect(() => parseCube(t)).toThrow(why);
  });
});

it("projects from before phase 5 open unchanged apart from the new, switched-off settings", () => {
  const now = sample(), old: any = JSON.parse(JSON.stringify(now));
  old.schemaVersion = 3;
  for (const c of old.tracks.flatMap((t: any) => t.clips)) for (const k of ["grade", "effects", "transition", "motion", "exit", "loop", "spacing", "accent", "accentColor"]) delete c[k];
  expect(loadProject(old)).toEqual(now);
});

it("the assistant's operations make ordinary edits, and unknown LUTs are refused", () => {
  const go = (ops: any[], luts: any[] = []) => all(sample(), compile(sample(), ops, assetMap, new Map(), luts).commands);
  const p = go([{ op: "set_look", clipIds: null, look: "old-film" }, { op: "change_effects", clipIds: ["c-door"], changes: { shake: 0.3 } }, { op: "change_clip", clipId: "c-hallway", changes: { motion: "push-in" } },
    { op: "add_text", newClipId: "n", text: "Hi", start: 0, seconds: 1, style: "whisper", changes: { size: 50 } }]);
  expect(clipOf(p, "c-door").effects).toMatchObject({ shake: 0.3, grain: LOOKS["old-film"].effects.grain });
  expect(clipOf(p, "c-hallway").motion).toEqual({ type: "push-in", amount: 0.5 });
  expect(p.tracks.flatMap((t) => t.clips).find((c: any) => c.text === "Hi")).toMatchObject({ loop: TITLES.whisper.style.loop, size: 50 });
  expect(() => go([{ op: "change_colour", clipIds: null, changes: { lut: "lut-x" } }])).toThrow(/no LUT/);
});

describe("in a real export", () => {
  let s: Awaited<ReturnType<typeof startServer>>;
  beforeAll(async () => { s = await startServer(4796); }, 30000);
  afterAll(() => s?.stop());
  it("colour, LUTs, transitions and held frames end up in the picture; originals don't change", async () => {
    const colour = (name: string, c: string, seconds: number) => ff("-f", "lavfi", "-i", `color=${c}:s=360x640:r=30:d=${seconds}`, "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", s.f(name));
    colour("red.mp4", "0xc02020", 1); colour("blue.mp4", "0x2020c0", 1); colour("grey.mp4", "0x606060", 1);
    let p = (await s.api("/api/projects", "POST", { name: "Looks", width: 1080, height: 1920 })).data as Project;
    for (const n of ["red.mp4", "blue.mp4", "grey.mp4"]) await s.upload(p.id, n, "footage");
    const media = await s.prepared(p.id), map = Object.fromEntries(media.map((a) => [a.id, a])), id = (n: string) => media.find((a) => a.name === n)!;
    const original = readFileSync(path.join(s.storage, "projects", p.id, "media", id("grey.mp4").file));
    expect((await fetch(`${s.base}/api/projects/${p.id}/luts?name=bad.cube`, { method: "POST", body: "nope nope nope" })).status).toBe(400);
    const lut = await (await fetch(`${s.base}/api/projects/${p.id}/luts?name=Invert.cube`, { method: "POST", body: invert })).json() as any;
    expect(lut.name).toBe("Invert");
    const revision = p.revision, add = (n: string, key: string, at: number) => { p = applyCommand(p, { type: "addClip", trackId: "main", clip: { ...clipFromAsset(id(n), at, 30), id: key } }, map); };
    // Red's footage ends at the cut, so it has to hold its last picture under the wipe.
    add("red.mp4", "a", 0); add("blue.mp4", "b", 30); add("grey.mp4", "c", 60); add("grey.mp4", "d", 90);
    for (const [clipId, patch] of [["b", { transition: { type: "wipe", length: 15, direction: "left" } }], ["c", { grade: { exposure: 0.6, warmth: 0.5 } }], ["d", { grade: { lut: lut.id }, transition: { type: "black", length: 10, direction: "left" } }]] as const) p = applyCommand(p, { type: "updateClip", clipId, patch }, map);
    expect((await s.api(`/api/projects/${p.id}`, "PUT", { ...p, revision })).status).toBe(200);
    const job = (await s.api(`/api/projects/${p.id}/exports`, "POST", { profile: preset("draft") })).data;
    let now = job;
    while (now.status !== "done" && now.status !== "failed") { await sleep(300); now = (await s.api(`/api/exports/${job.id}`)).data; }
    expect(now.error ?? null).toBeNull();
    const file = path.join(s.storage, "projects", p.id, "exports", now.file);
    const pixel = (frame: number, x: number) => [...execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `select=eq(n\\,${frame}),crop=8:8:iw*${x}:ih/2,scale=1:1:flags=area,format=rgb24`, "-frames:v", "1", "-f", "rawvideo", "pipe:1"])];
    const close = (got: number[], want: number[], by = 14) => got.forEach((v, i) => expect(Math.abs(v - want[i]!), `${got} should be near ${want}`).toBeLessThanOrEqual(by));
    close(pixel(10, 0.5), [192, 32, 32]);
    close(pixel(37, 0.1), [192, 32, 32]); close(pixel(37, 0.9), [32, 32, 192]); // half way through the wipe
    close(pixel(50, 0.1), [32, 32, 192]);
    const k = 2 ** (0.6 * 1.5 / 2.2) * 96;
    close(pixel(75, 0.5), [k * 1.1, k, k * 0.9]);
    close(pixel(95, 0.5), [0, 0, 0], 40); // through black
    close(pixel(110, 0.5), [159, 159, 159]);
    expect(readFileSync(path.join(s.storage, "projects", p.id, "media", id("grey.mp4").file)).equals(original)).toBe(true);
  }, 120000);
});
