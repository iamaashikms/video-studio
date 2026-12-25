/** Every basic timeline edit, undo and redo, and opening older projects. */
import { describe, expect, it } from "vitest";
import { createProject, loadProject, projectDuration, isAudible, type Asset, type Project } from "../packages/project-schema/index.ts";
import { applyCommand, clipFromAsset, commit, newTextClip, redo, startHistory, undo, type Command } from "../packages/timeline-engine/index.ts";

const asset = (id: string, kind: Asset["kind"], duration: number | null): Asset => ({
  id, name: id, kind, category: "footage", file: id, size: 1, hash: id, addedAt: "", removed: false, status: "ready", error: null,
  duration, width: 10, height: 10, fps: 30, codec: "h264", hdr: false, hasAudio: true, needsMaster: false, thumbs: null,
});
const assets = { a: asset("a", "video", 4), b: asset("b", "video", 3), c: asset("c", "video", 2), m: asset("m", "audio", 10) };
const run = (p: Project, ...cmds: Command[]) => cmds.reduce((x, c) => applyCommand(x, c, assets), p);
const clip = (id: "a" | "b" | "c" | "m", start = 0) => ({ ...clipFromAsset(assets[id], start, 30), id: `clip-${id}` });
const add = (id: "a" | "b" | "c" | "m", trackId: string, start = 0): Command => ({ type: "addClip", trackId, clip: clip(id, start) });
const layout = (p: Project, t: string) => p.tracks.find((x) => x.id === t)!.clips.map((c) => [c.id.replace("clip-", ""), c.start, c.duration]);
const get = (p: Project, id: string) => p.tracks.flatMap((t) => t.clips).find((c) => c.id === id)! as any;
const base = () => createProject({ name: "T", width: 1080, height: 1920 });
const abc = () => run(base(), add("a", "main"), add("b", "main", 120), add("c", "main", 210));

describe("main track stays gapless", () => {
  it("lays clips end to end", () => expect(layout(abc(), "main")).toEqual([["a", 0, 120], ["b", 120, 90], ["c", 210, 60]]));
  it("reorders last to first", () =>
    expect(layout(run(abc(), { type: "moveClip", clipId: "clip-c", trackId: "main", start: 10 }), "main")).toEqual([["c", 0, 60], ["a", 60, 120], ["b", 180, 90]]));
  it("reorders first to last", () =>
    expect(layout(run(abc(), { type: "moveClip", clipId: "clip-a", trackId: "main", start: 260 }), "main").map((x) => x[0])).toEqual(["b", "c", "a"]));
  it("reorders into the middle", () =>
    expect(layout(run(abc(), { type: "moveClip", clipId: "clip-a", trackId: "main", start: 190 }), "main").map((x) => x[0])).toEqual(["b", "a", "c"]));
  it("closes the gap after delete and trim", () => {
    expect(layout(run(abc(), { type: "deleteClip", clipId: "clip-b" }), "main")).toEqual([["a", 0, 120], ["c", 120, 60]]);
    const p = run(abc(), { type: "trimClip", clipId: "clip-a", edge: "start", to: 30 });
    expect(layout(p, "main")).toEqual([["a", 0, 90], ["b", 90, 90], ["c", 180, 60]]);
    expect(get(p, "clip-a").sourceIn).toBe(30);
  });
});

describe("free tracks", () => {
  it("keeps positions and never overlaps", () => {
    const p = run(base(), add("a", "overlay", 60), add("b", "overlay", 100));
    const l = layout(p, "overlay");
    expect(l[1]![1] as number).toBeGreaterThanOrEqual((l[0]![1] as number) + (l[0]![2] as number));
  });
  it("stops trims at a neighbour", () => {
    const p = run(base(), add("a", "overlay", 0), { type: "trimClip", clipId: "clip-a", edge: "end", to: 50 }, add("b", "overlay", 80));
    expect(get(run(p, { type: "trimClip", clipId: "clip-a", edge: "end", to: 500 }), "clip-a").duration).toBe(80);
  });
});

describe("source limits", () => {
  it("can't extend past the end or before the start of the source", () => {
    let p = run(abc(), { type: "trimClip", clipId: "clip-c", edge: "end", to: 9999 });
    expect(get(p, "clip-c").duration).toBe(60);
    p = run(p, { type: "trimClip", clipId: "clip-c", edge: "start", to: 230 }, { type: "trimClip", clipId: "clip-c", edge: "start", to: -500 });
    expect(get(p, "clip-c")).toMatchObject({ sourceIn: 0, duration: 60 });
  });
  it("splits without losing or repeating footage, also at other speeds", () => {
    const p = run(abc(), { type: "updateClip", clipId: "clip-a", patch: { speed: 1.5 } }, { type: "splitClip", clipId: "clip-a", at: 25, newId: "right" });
    const l = get(p, "clip-a"), r = get(p, "right");
    expect(l.duration + r.duration).toBe(80);
    expect(r.sourceIn).toBeCloseTo(l.sourceIn + l.duration * 1.5);
    expect(r.start).toBe(25);
  });
  it("speed changes length and closes up", () =>
    expect(layout(run(abc(), { type: "updateClip", clipId: "clip-a", patch: { speed: 2 } }), "main")[1]).toEqual(["b", 60, 90]));
  it("refuses a split outside the clip", () =>
    expect(() => run(abc(), { type: "splitClip", clipId: "clip-a", at: 0 })).toThrow(/playhead/));
});

describe("safety", () => {
  it("refuses edits on locked tracks, wrong tracks and bad values", () => {
    const locked = run(abc(), { type: "updateTrack", trackId: "main", patch: { locked: true } });
    expect(() => run(locked, { type: "deleteClip", clipId: "clip-a" })).toThrow(/locked/);
    expect(() => run(abc(), { type: "moveClip", clipId: "clip-a", trackId: "music", start: 0 })).toThrow(/can't hold/);
    expect(() => run(abc(), { type: "updateClip", clipId: "clip-a", patch: { volume: 9 } })).toThrow(/valid/);
    expect(() => run(abc(), { type: "updateClip", clipId: "clip-a", patch: { nonsense: 1 } })).toThrow(/valid/);
    expect(() => run(abc(), { type: "updateClip", clipId: "clip-a", patch: { speed: NaN } })).toThrow();
  });
  it("does not modify the project it was given", () => {
    const p = abc(), copy = structuredClone(p);
    run(p, { type: "splitClip", clipId: "clip-a", at: 30 }, { type: "deleteClip", clipId: "clip-b" });
    expect(p).toEqual(copy);
  });
  it("round-trips through JSON and rejects newer files", () => {
    const p = run(abc(), { type: "addClip", trackId: "titles", clip: newTextClip(0, 30) });
    expect(loadProject(JSON.parse(JSON.stringify(p)))).toEqual(p);
    expect(() => loadProject({ ...p, schemaVersion: 99 })).toThrow(/newer/);
  });
  it("solo and mute", () => {
    const p = run(abc(), { type: "updateTrack", trackId: "music", patch: { solo: true } });
    expect(p.tracks.filter((t) => isAudible(p, t)).map((t) => t.id)).toEqual(["music"]);
  });
});

it("undoes, redoes, and merges slider drags into one step", () => {
  let h = startHistory(abc());
  h = commit(h, { type: "deleteClip", clipId: "clip-c" }, assets);
  h = commit(h, { type: "updateClip", clipId: "clip-a", patch: { volume: 0.5 } }, assets, { mergeKey: "v", now: 1000 });
  h = commit(h, { type: "updateClip", clipId: "clip-a", patch: { volume: 0.2 } }, assets, { mergeKey: "v", now: 1100 });
  expect(h.past.length).toBe(2);
  expect(h.present.editLog.length).toBe(2);
  h = undo(h); expect(get(h.present, "clip-a").volume).toBe(1);
  h = undo(h); expect(projectDuration(h.present)).toBe(270);
  h = redo(redo(h)); expect(get(h.present, "clip-a").volume).toBe(0.2);
});

it("keeps invariants through a long random edit session", () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  let p = run(abc(), add("m", "music", 15));
  for (let i = 0; i < 1500; i++) {
    const clips = p.tracks.flatMap((t) => t.clips);
    const c = clips[rnd(clips.length)]!;
    const options: Command[] = [
      { type: "moveClip", clipId: c.id, trackId: ["main", "overlay", "music"][rnd(3)]!, start: rnd(500) - 20 },
      { type: "trimClip", clipId: c.id, edge: rnd(2) ? "start" : "end", to: rnd(500) - 20 },
      { type: "splitClip", clipId: c.id, at: c.start + rnd(c.duration + 1) },
      { type: "updateClip", clipId: c.id, patch: { speed: [0.5, 1, 1.5, 3][rnd(4)] } },
      ...(clips.length > 12 ? [{ type: "deleteClip", clipId: c.id } as Command] : []),
    ];
    try { p = applyCommand(p, options[rnd(options.length)]!, assets); } catch (e) { expect((e as Error).message).toMatch(/can't hold|playhead/); }
    for (const t of p.tracks) {
      let end = 0;
      for (const x of t.clips) {
        expect(x.start).toBeGreaterThanOrEqual(end);
        if (t.autoCloseGaps) expect(x.start).toBe(end);
        end = x.start + x.duration;
        if ("sourceIn" in x) expect(x.sourceIn + x.duration * x.speed).toBeLessThanOrEqual(assets[x.assetId as "a"].duration! * 30 + x.speed + 0.01);
      }
    }
  }
});
