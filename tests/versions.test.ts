/** Movement points, other shapes, locks and comparing versions. */
import { describe, expect, it } from "vitest";
import { compile, type Operation } from "../packages/agent-orchestrator/operations.ts";
import { checkProject, fitText } from "../packages/export/check.ts";
import { outputSize, viewFor } from "../packages/export/profiles.ts";
import { segments } from "../packages/export/segments.ts";
import { CAPTIONS, loadProject, type Project } from "../packages/project-schema/index.ts";
import { MOVES, placeAt, poseAt } from "../packages/project-schema/pose.ts";
import { applyCommand, commit, commitAll, compare, newTextClip, overHandMade, startHistory, undo, type Command } from "../packages/timeline-engine/index.ts";
import { inShape, intoShape } from "../packages/timeline-engine/shapes.ts";
import { assetMap, assets, clipOf, sample } from "./fixture.ts";
import { preset } from "./server.ts";

const all = (p: Project, ...commands: Command[]) => commands.reduce((q, c) => applyCommand(q, c, assetMap), p);
const key = (at: number, k = {}) => ({ at, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ease: "even" as const, ...k });
const moving = () => all(sample(), { type: "updateClip", clipId: "c-window", patch: { x: 0.1, keys: [key(120, { scale: 4, x: 0.4 }), key(0)] } });
/** Where the picture is at a frame of the timeline. */
const at = (p: Project, frame: number) => { const c = p.tracks.find((t) => t.id === "main")!.clips.find((x) => x.start <= frame && x.start + x.duration > frame) as any; return poseAt(c, frame - c.start); };

describe("movement points", () => {
  it("glide on top of the clip's own place, and rest before and after", () => {
    const c = clipOf(moving(), "c-window");
    expect(poseAt(c, -5)).toMatchObject({ x: 0.1, scale: 1 });
    expect(poseAt(c, 60).x).toBeCloseTo(0.3); expect(poseAt(c, 60).scale).toBeCloseTo(2); // zooms by proportion
    expect(poseAt(c, 500)).toMatchObject({ x: 0.5, scale: 4 });
    const jump = { ...c, keys: [key(0, { ease: "jump" }), key(10, { scale: 2 })] };
    expect([poseAt(jump, 9).scale, poseAt(jump, 10).scale]).toEqual([1, 2]);
  });
  it("stay on the same picture through split, trim and speed", () => {
    const p = moving(), want = at(p, 240);
    const split = all(p, { type: "splitClip", clipId: "c-window", at: 230, newId: "right" });
    expect(at(split, 240)).toEqual(want);
    const trimmed = all(p, { type: "trimClip", clipId: "c-window", edge: "start", to: 200 }); // later clips close up by 20
    expect(at(trimmed, 220)).toEqual(want);
    const back = all(trimmed, { type: "trimClip", clipId: "c-window", edge: "start", to: 160 });
    expect(clipOf(back, "c-window").keys).toEqual(clipOf(p, "c-window").keys);
    const slow = all(p, { type: "updateClip", clipId: "c-window", patch: { speed: 0.5 } });
    expect(at(slow, 300)).toEqual(want);
  });
  it("changing a moving clip sets a point; a still one just moves", () => {
    const c = clipOf(moving(), "c-window");
    expect(placeAt({ ...c, keys: [] }, 30, { x: 0.5 })).toEqual({ x: 0.5 });
    const next = { ...c, ...placeAt({ ...c, opacity: 0.5 }, 60, { x: 0, opacity: 0.9 }) };
    expect(next.keys).toHaveLength(3);
    expect(poseAt(next, 60)).toMatchObject({ x: 0, opacity: 0.9 }); expect(poseAt(next, 0).opacity).toBe(0.5);
    for (const m of Object.values(MOVES)) expect(all(sample(), { type: "updateClip", clipId: "c-window", patch: { keys: m.keys(150, 30) } })).toBeTruthy();
  });
  it("only redraws the pieces they touch, and locking redraws nothing", () => {
    const keys = (p: Project) => segments(p, assets, { variant: "master", short: 1080, engine: "x" }).map((s) => s.key), was = keys(sample()), now = keys(moving());
    expect(now[0]).toBe(was[0]); expect(now).not.toEqual(was);
    expect(keys(all(sample(), { type: "updateClip", clipId: "c-window", patch: { locked: true } }))).toEqual(was);
  });
  it("can be made by the assistant, inside the clip only", () => {
    const point = (t: number) => ({ at: t, x: 0, y: 0, scale: 1.5, rotation: 0, opacity: 1, ease: "smooth" as const });
    const go = (...ops: Operation[]) => compile(sample(), ops, assetMap).result;
    expect(clipOf(go({ op: "animate", clipId: "c-window", points: [point(6), point(8)] }), "c-window").keys.map((k: any) => k.at)).toEqual([0, 60]);
    expect(() => go({ op: "animate", clipId: "c-window", points: [point(1)] })).toThrow(/outside/);
    expect(() => go({ op: "animate", clipId: "c-drone", points: [point(1)] })).toThrow(/sound/);
  });
});

describe("locked clips", () => {
  const locked = all(sample(), { type: "updateClip", clipId: "c-window", patch: { locked: true } });
  it("can't be changed by anything until unlocked", () => {
    for (const c of [{ type: "deleteClip", clipId: "c-window" }, { type: "splitClip", clipId: "c-window", at: 240 }, { type: "updateClip", clipId: "c-window", patch: { volume: 0, locked: false } }, { type: "trimClip", clipId: "c-window", edge: "end", to: 200 }, { type: "setClips", trackId: "main", clips: [], label: "x" }] as Command[]) expect(() => all(locked, c)).toThrow(/locked/);
    expect(clipOf(all(locked, { type: "deleteClip", clipId: "c-hallway" }), "c-window").start).toBe(0); // still closes up
    expect(clipOf(all(locked, { type: "updateClip", clipId: "c-window", patch: { locked: false } }), "c-window").locked).toBe(false);
  });
  it("are left out when everything is changed at once", () => {
    const p = compile(locked, [{ op: "set_look", clipIds: null, look: "old-film" }], assetMap).result;
    expect(clipOf(p, "c-window")).toEqual(clipOf(locked, "c-window")); expect(clipOf(p, "c-door").effects.grain).toBeGreaterThan(0);
  });
});

it("knows which settings were made by hand, until an agent was allowed to change them", () => {
  const h = commit(startHistory(sample()), { type: "updateClip", clipId: "c-door", patch: { volume: 0.3 } }, assetMap);
  const quiet = all(h.present, { type: "updateClip", clipId: "c-door", patch: { volume: 1 } }), slow = all(h.present, { type: "updateClip", clipId: "c-door", patch: { opacity: 0.5 } });
  expect(overHandMade(h.present, quiet).map((c) => c.id)).toEqual(["c-door"]); expect(overHandMade(h.present, slow)).toEqual([]);
  const agent = commitAll(h, [{ type: "updateClip", clipId: "c-door", patch: { volume: 0.8 } }], assetMap, { actor: "Assistant" });
  expect(overHandMade(agent.present, quiet)).toEqual([]);
});

describe("versions in other shapes", () => {
  const wide = { id: "wide", name: "Landscape", width: 1920, height: 1080, clips: {}, captions: {} };
  const p = all(sample(), { type: "addShape", shape: wide }, { type: "frameClip", shapeId: "wide", clipId: "c-window", patch: { y: 0.2, scale: 1.4 } });
  const view = (q: Project) => inShape(q, "wide");
  it("differ only in framing; the main one stays as it is", () => {
    expect(view(p)).toMatchObject({ width: 1920, height: 1080, shapes: [] });
    expect(clipOf(view(p), "c-window")).toMatchObject({ y: 0.2, scale: 1.4 });
    expect(clipOf(p, "c-window")).toEqual(clipOf(sample(), "c-window"));
    expect(view(p)).toBe(view(p)); // nothing redraws while nothing changes
    expect(loadProject(JSON.parse(JSON.stringify(view(p))))).toEqual(view(p));
    const longer = all(p, { type: "updateClip", clipId: "c-window", patch: { volume: 0.4 } });
    expect(clipOf(view(longer), "c-window")).toMatchObject({ volume: 0.4, y: 0.2 });
  });
  it("send framing to the version on screen and everything else to all of them", () => {
    const q = all(p, ...intoShape(p, "wide", { type: "updateClip", clipId: "c-title", patch: { x: 0.3, text: "Run" } }));
    expect(clipOf(q, "c-title")).toMatchObject({ x: 0, text: "Run" }); expect(clipOf(view(q), "c-title")).toMatchObject({ x: 0.3, text: "Run" });
    const r = all(p, ...intoShape(p, "wide", { type: "updateProject", patch: { width: 1080, height: 1350 } }));
    expect([r.width, r.shapes[0]!.height]).toEqual([1080, 1350]);
  });
  it("follow splits, copies, trims and removals", () => {
    const q = all(p, { type: "frameClip", shapeId: "wide", clipId: "c-window", patch: { keys: [key(0), key(100, { scale: 2 })] } });
    const split = all(q, { type: "splitClip", clipId: "c-window", at: 230, newId: "right" });
    expect(split.shapes[0]!.clips.right).toMatchObject({ y: 0.2, keys: [{ at: -50 }, { at: 50 }] });
    expect(all(q, { type: "duplicateClip", clipId: "c-window", newId: "copy" }).shapes[0]!.clips.copy).toMatchObject({ y: 0.2 });
    expect(all(q, { type: "deleteClip", clipId: "c-window" }).shapes[0]!.clips).toEqual({});
  });
  it("place all captions together, also after making them again", () => {
    const line = { ...newTextClip(0, 30), id: "cap", words: [{ text: "Hi", from: 0, to: 20 }], text: "Hi", y: 0.24 };
    const q = all(p, { type: "addTrack", trackType: "text", name: "Captions", newId: CAPTIONS }, { type: "setClips", trackId: CAPTIONS, clips: [line], label: "x" }, { type: "frameClip", shapeId: "wide", clipId: "cap", patch: { y: 0.4 } });
    const again = all(q, { type: "setClips", trackId: CAPTIONS, clips: [{ ...line, id: "new" }], label: "x" });
    expect(clipOf(view(again), "new").y).toBe(0.4); expect(clipOf(again, "new").y).toBe(0.24);
    // Restyling from the version's view must not move the main captions.
    const styled = all(q, ...intoShape(q, "wide", { type: "setClips", trackId: CAPTIONS, clips: [{ ...clipOf(view(q), "cap"), color: "#ff0000", size: 50 }], label: "x" }));
    expect(clipOf(styled, "cap")).toMatchObject({ y: 0.24, size: 90, color: "#ff0000" }); expect(clipOf(view(styled), "cap")).toMatchObject({ y: 0.4, size: 50 });
  });
  it("are used by exports of that shape", () => {
    expect(clipOf(viewFor(p, preset("youtube"), null), "c-window").scale).toBe(1.4);
    expect(outputSize(viewFor(p, preset("same"), "wide"), preset("same"))).toEqual({ width: 1920, height: 1080 });
    expect(viewFor(p, preset("reels"), "wide").width).toBe(1080);
    expect(viewFor(p, preset("square"), "wide").width).toBe(1920); // no square version: cropped from what is on screen
  });
  it("move covered text clear of an app's buttons", () => {
    const low = all(sample(), { type: "updateClip", clipId: "c-title", patch: { y: 0.45, x: 0.4 } });
    expect(checkProject(low, assets, preset("same")).some((f) => f.id.startsWith("text-"))).toBe(true);
    const fixed = all(low, ...fitText(low).map((f): Command => ({ type: "updateClip", ...f })));
    expect(checkProject(fixed, assets, preset("same")).some((f) => f.id.startsWith("text-"))).toBe(false);
    expect(fitText(fixed)).toEqual([]);
  });
  it("show up when versions are compared, and undo", () => {
    expect(compare(sample(), p).map((c) => c.text)).toEqual([`Version "Landscape": added (1920 × 1080)`]);
    const h = commit(startHistory(p), { type: "frameClip", shapeId: "wide", clipId: "c-door", patch: { x: 0.1 } }, assetMap);
    expect(compare(p, h.present)[0]!.text).toMatch(/framing of 1 clip changed/); expect(h.present.editLog.at(-1)).toMatchObject({ after: { x: 0.1 } });
    expect(undo(h).present).toEqual(p);
  });
});

it("projects from before phase 7 open unchanged", () => {
  const now = sample(), old: any = JSON.parse(JSON.stringify(now));
  old.schemaVersion = 4; delete old.shapes;
  for (const c of old.tracks.flatMap((t: any) => t.clips)) { delete c.keys; delete c.locked; }
  expect(loadProject(old)).toEqual(now);
});
