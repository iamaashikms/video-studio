/** Looking at footage and planning a storyboard, with a stand-in for the AI. */
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AssistRequest, describeProject } from "../packages/agent-orchestrator/assist.ts";
import { buildBoard, checkBoard } from "../packages/agent-orchestrator/director.ts";
import { fitMoments } from "../packages/agent-orchestrator/footage.ts";
import { compile } from "../packages/agent-orchestrator/operations.ts";
import { pictureTimes } from "../packages/media-engine/footage.ts";
import { boardSeconds, pace, type Footage, type Moment, type Storyboard } from "../packages/project-schema/footage.ts";
import { createProject, projectDuration } from "../packages/project-schema/index.ts";
import { commitAll, startHistory, undo } from "../packages/timeline-engine/index.ts";
import { assetMap, assets, clipOf, sample } from "./fixture.ts";
import { ff, startServer } from "./server.ts";

const moment = (from: number, to: number, what = "x"): Moment => ({ from, to, what, framing: "wide", camera: "still", quality: 3, problem: null, goodFor: [] });
const footage = (assetId: string, cuts: number[], moments: Moment[]): Footage => ({ version: 1, assetId, cuts, samples: [], loudness: [], look: { by: "t", summary: "", moments }, style: null, sound: null, colour: null, speech: null });
const piece = (assetId: string, from: number, to: number, speed = 1) => ({ assetId, from, to, speed, sound: 0.5, why: "", transition: null });
const board = (over: Partial<Storyboard> = {}): Storyboard => ({
  title: "T", idea: "I", missing: [], look: null,
  scenes: [
    { title: "One", purpose: "", clips: [piece("hallway", 1, 3), piece("door", 0, 1, 0.5)], text: { words: "HELLO", position: "top", animation: "rise" } },
    { title: "Two", purpose: "", clips: [piece("window", 2, 4)], text: null },
  ],
  music: { assetId: "drone", from: 3, volume: 0.6 }, sounds: [{ assetId: "slam", scene: 2, volume: 1 }], ...over,
});
const empty = () => createProject({ name: "x", width: 1080, height: 1920 });

describe("looking at footage", () => {
  it("picks pictures from every shot, more from long ones, within a limit", () => {
    expect(pictureTimes(10, [1])).toHaveLength(6);
    expect(pictureTimes(10, [1])[0]).toBe(0.5);
    expect(pictureTimes(3600, []).length).toBe(20);
    expect(pictureTimes(100, Array.from({ length: 99 }, (_, i) => i + 1))).toHaveLength(20);
  });
  it("fits an AI's moments to the real file and its shot changes", () => {
    expect(fitMoments([moment(5, 99, "b"), moment(-1, 3.7, "a")], 8, [4]).map((m) => [m.from, m.to, m.what])).toEqual([[0, 4, "a"], [5, 8, "b"]]);
    expect(fitMoments([moment(0, 8)], 8, [4]).map((m) => [m.from, m.to])).toEqual([[0, 4], [4, 8]]);
  });
  it("tells the assistant what shows when, allowing for trims and speed", () => {
    const { result } = compile(sample(), [{ op: "change_clip", clipId: "c-window", changes: { speed: 0.5 } }, { op: "set_length", clipId: "c-window", seconds: 8, keep: "end" }], assetMap);
    const seen = describeProject(result, assets, AssistRequest.parse({ text: "x", selected: null, playhead: 0, range: null, conversation: [] }), new Map([["window", footage("window", [], [moment(0, 2, "glass"), moment(2, 5, "tree")])]]));
    // Window plays its last 4 seconds at half speed, from 6 to 14 on the timeline.
    expect((seen.tracks.find((t) => t.id === "main")!.clips[1] as any).shows).toMatchObject([{ from: 6, to: 8, what: "glass" }, { from: 8, to: 14, what: "tree" }]);
  });
});

describe("storyboard", () => {
  it("becomes an ordinary, editable timeline in one undo step", () => {
    const start = startHistory(empty()), { commands, result: p } = buildBoard(start.present, board(), assets);
    const clips = (id: string) => p.tracks.find((t) => t.id === id)!.clips as any[];
    expect(clips("main").map((c) => [c.assetId, c.start, c.duration, c.sourceIn, c.speed, c.volume])).toEqual([["hallway", 0, 60, 30, 1, 0.5], ["door", 60, 60, 0, 0.5, 0.5], ["window", 120, 60, 60, 1, 0.5]]);
    expect(clips("titles")).toMatchObject([{ text: "HELLO", start: 0, duration: 120, animation: "rise" }]);
    expect(clips("music")).toMatchObject([{ start: 0, duration: 180, sourceIn: 90, volume: 0.6, fadeOut: 60 }]);
    expect(clips("sfx")).toMatchObject([{ assetId: "slam", start: 120, duration: 30 }]);
    expect(projectDuration(p) / 30).toBe(boardSeconds(board()));
    expect(undo(commitAll(start, commands, assetMap, { actor: "Editor" })).present).toEqual(start.present);
  });
  it("replaces earlier edits but never touches a locked track", () => {
    const p = sample();
    p.tracks.find((t) => t.id === "titles")!.locked = true; p.tracks.find((t) => t.id === "music")!.locked = true;
    const { result } = buildBoard(p, board(), assets);
    expect(result.tracks.find((t) => t.id === "titles")).toEqual(p.tracks.find((t) => t.id === "titles"));
    expect(result.tracks.find((t) => t.id === "music")).toEqual(p.tracks.find((t) => t.id === "music"));
    expect(clipOf(result, "c-hallway")).toBeUndefined();
    p.tracks.find((t) => t.id === "main")!.locked = true;
    expect(() => buildBoard(p, board(), assets)).toThrow(/Unlock/);
  });
  it("puts the planned look and transitions on the timeline, never on the first clip", () => {
    const b = board({ look: "cold-night" });
    b.scenes.forEach((x) => x.clips.forEach((c) => { c.transition = "black"; }));
    const clips = buildBoard(empty(), b, assets).result.tracks.find((t) => t.id === "main")!.clips as any[];
    expect(clips.map((c) => c.transition?.type ?? null)).toEqual([null, ...clips.slice(1).map(() => "black")]);
    expect(clips.every((c) => c.grade.warmth < 0)).toBe(true);
  });
  it("trims slivers of the next shot and refuses what isn't there", () => {
    const check = (b: Storyboard, seconds: number | null = null, list = assets) => checkBoard(b, empty(), list, new Map([["hallway", footage("hallway", [1.1, 2.9], [])]]), seconds);
    const scene = (...clips: Storyboard["scenes"][number]["clips"]) => board({ scenes: [{ title: "a", purpose: "", clips, text: null }], sounds: [] });
    expect(check(board()).scenes[0]!.clips[0]).toMatchObject({ from: 1.1, to: 2.9 });
    expect(() => check(scene(piece("hallway", 4, 9)))).toThrow(/only 6s long/);
    expect(() => check(scene(piece("nope", 0, 1)))).toThrow(/no footage/);
    expect(() => check(scene(piece("drone", 0, 1)))).toThrow(/no footage/);
    expect(() => check(scene(piece("hallway", 0, 1)), null, assets.map((a) => (a.id === "hallway" ? { ...a, category: "reference" as const } : a)))).toThrow(/no footage/);
    expect(() => check(board(), 30)).toThrow(/about 30s/);
    expect(() => check(board({ music: { assetId: "hallway", from: 0, volume: 1 } }))).toThrow(/no sound/);
  });
});

// The stand-in program is a script that Windows can't start directly.
it.skipIf(process.platform === "win32")("measures real files, looks once, plans, and keeps the plan", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "video-studio-cli-")), cli = path.join(dir, "claude"), calls = path.join(dir, "calls");
  writeFileSync(calls, "");
  // Stands in for Claude Code: checks that it is sent real JPEGs, and answers from what it is given.
  writeFileSync(cli, `#!/usr/bin/env node
const fs = require("fs"); let input = ""; process.stdin.on("data", (d) => input += d).on("end", () => {
  const schema = process.argv[process.argv.indexOf("--json-schema") + 1]; let o;
  if (schema.includes('"moments"')) {
    const c = JSON.parse(input).message.content, pics = c.filter((x) => x.type === "image").map((x) => Buffer.from(x.source.data, "base64"));
    if (!pics.every((b) => b[0] === 255 && b[1] === 216)) return console.log("bad pictures");
    fs.appendFileSync(${JSON.stringify(calls)}, "look " + pics.length + "\\n");
    const files = JSON.parse(c.at(-1).text.split("\\n")[1]);
    o = { files: files.map((f) => ({ file: f.file, summary: f.name, moments: [{ from: 0, to: f.seconds, what: "colour " + f.name, framing: "wide", camera: "still", quality: 3, problem: null, goodFor: [] }] })) };
  } else if (schema.includes('"colour"')) {
    fs.appendFileSync(${JSON.stringify(calls)}, "style\\n");
    o = Object.fromEntries(["summary", "structure", "pacing", "shots", "text", "colour", "transitions", "sound"].map((k) => [k, "style-" + k]));
  } else {
    fs.appendFileSync(${JSON.stringify(calls)}, "plan " + ["style-pacing", "style-text", "averageShotSeconds", "ref.mp4"].filter((x) => input.includes(x)).join() + "\\n");
    const id = JSON.parse(input.split("<media>\\n")[1].split("\\n")[0]).pictures[0].id;
    o = { title: "Plan", idea: "", missing: [], music: null, sounds: [], scenes: [{ title: "A", purpose: "", text: null, clips: [{ assetId: id, from: 0, to: input.includes("too long") ? 50 : 2, speed: 1, sound: 1, why: "", transition: null }] }] };
  }
  const result = JSON.stringify({ type: "result", is_error: false, structured_output: o });
  console.log(process.argv.includes("stream-json") ? JSON.stringify({ type: "system" }) + "\\n" + result : result);
});`);
  chmodSync(cli, 0o755);
  process.env.VIDEO_STUDIO_CLAUDE_PATH = cli;
  const s = await startServer(4794);
  delete process.env.VIDEO_STUDIO_CLAUDE_PATH;
  try {
    const two = (a: string, b: string, name: string) => ff("-f", "lavfi", "-i", `${a}s=320x568:r=30:d=2`, "-f", "lavfi", "-i", `${b}s=320x568:r=30`, "-filter_complex", "[0]format=yuv420p,setsar=1[a];[1]trim=duration=3,format=yuv420p,setsar=1[b];[a][b]concat", "-c:v", "libx264", s.f(name));
    two("testsrc2=", "color=navy:", "clip.mp4"); two("color=white:", "mandelbrot=", "ref.mp4");
    const project = (await s.api("/api/projects", "POST", { name: "x", width: 1080, height: 1920 })).data, url = `/api/projects/${project.id}`;
    const clip = (await s.upload(project.id, "clip.mp4", "footage")).asset; await s.upload(project.id, "ref.mp4", "reference");
    await s.prepared(project.id);
    const before = (await s.api(`${url}/footage`)).data.footage as Footage[];
    const f = before.find((x) => x.assetId === clip.id)!;
    expect(f.cuts).toHaveLength(1); expect(f.cuts[0]).toBeCloseTo(2, 1);
    expect(f.samples.length).toBeGreaterThanOrEqual(9); expect(f.look).toBeNull();
    expect(pace(f, 5)).toMatchObject({ shots: 2, average: 2.5 });
    expect(readFileSync(calls, "utf8")).toBe("");                       // nothing is sent until asked

    const plan = async (request: object) => (await (await fetch(`${s.base}${url}/plan`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project, request: { seconds: null, aspects: ["pacing"], note: "", current: null, ...request } }) })).text()).trim().split("\n").map((l) => JSON.parse(l));
    const first = await plan({});
    expect(first.at(-1)).toMatchObject({ type: "plan", board: { title: "Plan" } });
    expect(first.filter((e) => e.status === "completed").map((e) => e.agent).sort()).toEqual(["Creative Director", "Footage", "Reference"]);
    const log = readFileSync(calls, "utf8").trim().split("\n");
    expect(log.sort()).toEqual(["look 3", "plan style-pacing,averageShotSeconds", "style"]); // only the chosen aspect; the reference is never offered as footage
    const after = (await s.api(`${url}/footage`)).data;
    expect(after.board).toEqual(first.at(-1).board);
    expect(after.footage.find((x: Footage) => x.assetId === clip.id).look.moments).toHaveLength(2); // split at the shot change

    expect((await plan({ note: "too long", current: after.board })).at(-1)).toMatchObject({ type: "error", message: expect.stringMatching(/only 5s long/) });
    expect(readFileSync(calls, "utf8").match(/look|style\n/g)).toHaveLength(2); // never looked at twice
    expect((await s.api(`${url}/footage`)).data.board).toEqual(after.board);  // a failed plan leaves the old one
    expect((await s.api(`${url}/storyboard`, "PUT", { board: null })).status).toBe(200);
    expect((await s.api(`${url}/footage`)).data.board).toBeNull();
  } finally { s.stop(); }
}, 60_000);
