/** Scheduling, finishing touches, and the local AI connection against a stand-in server. */
import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { localAi, localModels, readJson } from "../packages/agent-orchestrator/local.ts";
import { runJobs, type Job } from "../packages/agent-orchestrator/schedule.ts";
import { finishVideo } from "../packages/agent-orchestrator/team.ts";
import type { TaskEvent } from "../packages/agent-orchestrator/tasks.ts";
import { autoColourCommands } from "../packages/looks/commands.ts";
import { ownRhythm, paceCommands, referenceColour, referenceRhythm } from "../packages/looks/reference.ts";
import type { Footage } from "../packages/project-schema/footage.ts";
import type { Project } from "../packages/project-schema/index.ts";
import { EditError, applyCommand, commitAll, startHistory, undo, type Command } from "../packages/timeline-engine/index.ts";
import { assetMap, assets, clipOf, sample } from "./fixture.ts";
import { sleep } from "./server.ts";

const all = (p: Project, commands: Command[]) => commands.reduce((q, c) => applyCommand(q, c, assetMap), p);
const grey = { low: 0.1, mid: 0.45, high: 0.85, r: 0.45, g: 0.45, b: 0.45 };
const note = (assetId: string, o: Partial<Footage> = {}): Footage => ({ version: 1, assetId, cuts: [], samples: [], loudness: [], look: null, style: null, sound: null, speech: null, colour: [{ t: 0, ...grey }], ...o });

describe("agents working together", () => {
  const go = async (jobs: Job[], signal = new AbortController().signal) => { const events: TaskEvent[] = []; const outcomes = await runJobs(jobs, (e) => events.push(e), signal); return { outcomes, said: (id: string) => events.filter((e) => e.id === id).map((e) => e.status) }; };
  it("start when what they need is done, side by side where possible, never over the limit", async () => {
    const order: string[] = []; let now = 0, most = 0;
    const job = (id: string, uses: Job["uses"], needs: string[] = []): Job => ({ id, agent: id, label: id, uses, needs, run: async () => { order.push(id); now++; most = Math.max(most, now); await sleep(20); now--; return null; } });
    const { outcomes, said } = await go([job("cut", "nothing", ["a", "b"]), job("a", "computer"), job("b", "computer"), job("c", "computer")]);
    expect(most).toBe(2); expect(order.indexOf("cut")).toBeGreaterThan(order.indexOf("b"));
    expect(Object.values(outcomes)).toEqual(["completed", "completed", "completed", "completed"]);
    expect(said("cut")).toEqual(["waiting", "running", "completed"]);
  });
  it("say honestly what was skipped or failed, and carry on with the rest", async () => {
    const { outcomes } = await go([
      { id: "x", agent: "", label: "x", uses: "nothing", run: () => { throw new EditError("nothing to do"); } },
      { id: "needs", agent: "", label: "", needs: ["x"], uses: "nothing", run: () => null }, { id: "later", agent: "", label: "", after: ["x"], uses: "nothing", run: () => null }]);
    expect(outcomes).toEqual({ x: "skipped", needs: "skipped", later: "completed" });
    await expect(go([{ id: "a", agent: "", label: "", needs: ["b"], uses: "ai", run: () => null }, { id: "b", agent: "", label: "", needs: ["a"], uses: "ai", run: () => null }])).rejects.toThrow(/wait for each other/);
  });
  it("stop at once when asked to", async () => {
    const stop = new AbortController(), ran: string[] = [];
    const slow = (id: string): Job => ({ id, agent: "", label: "", uses: "computer", run: async () => { ran.push(id); await sleep(30); stop.signal.throwIfAborted(); return null; } });
    setTimeout(() => stop.abort(), 10);
    await expect(go([slow("a"), slow("b"), slow("c")], stop.signal)).rejects.toThrow(); await sleep(40);
    expect(ran).toEqual(["a", "b"]);
  });
  it("finish a video on a copy and hand it over as one change that names who did what", async () => {
    const beats = Array.from({ length: 40 }, (_, i) => i * 0.7), words = [{ text: "Hello", from: 1, to: 1.4 }, { text: "there.", from: 1.4, to: 1.9 }];
    const known = new Map<string, Footage>([["drone", note("drone", { sound: { lufs: -10, bpm: 85, beats, strong: 0 } })], ["hallway", note("hallway", { sound: { lufs: -20, bpm: null, beats: [], strong: 0 }, speech: { by: "t", language: "en", words } })], ["window", note("window", { colour: [{ t: 0, low: 0.02, mid: 0.15, high: 0.35, r: 0.25, g: 0.18, b: 0.1 }] })], ["door", note("door")]]);
    const provider = { id: "f", name: "Fake", check: async () => ({ ready: true, detail: "" }), complete: async ({ prompt }: { prompt: string }) => { expect(prompt).toMatch(/Hello/); return { operations: [{ op: "delete", clipId: "c-door" }], reply: "Removed the door", reason: "" }; } };
    const start = sample(), before = JSON.stringify(start);
    const r = await finishVideo({ provider, project: start, assets, signal: new AbortController().signal, emit: () => {}, listen: async () => known, colours: async () => known, request: { steps: ["beat", "captions", "balance", "colour", "review"], captions: "clean", every: 1 } });
    expect(JSON.stringify(start)).toBe(before);
    expect(r.outcomes).toMatchObject({ beat: "completed", captions: "completed", balance: "completed", colour: "completed", review: "skipped", check: "completed" }); // the reviewer may not remove clips
    const h = commitAll(startHistory(start), r.commands, assetMap, r.origins);
    expect(clipOf(h.present, "c-door")).toBeTruthy();
    expect(new Set(h.present.editLog.slice(start.editLog.length).map((e) => e.actor))).toEqual(new Set(["Editor", "Captions", "Audio", "Colour", "Quality Control"]));
    expect(undo(h).present).toEqual(start);
  });
  it("never changes what the user set by hand, and says so", async () => {
    const dark = { low: 0.02, mid: 0.15, high: 0.35, r: 0.25, g: 0.18, b: 0.1 }, known = new Map(["hallway", "window", "door"].map((id) => [id, note(id, { colour: [{ t: 0, ...dark }] })] as const));
    const h = commitAll(startHistory(sample()), [{ type: "updateClip", clipId: "c-window", patch: { grade: { exposure: -0.5 } } }], assetMap, { actor: "You", instruction: "", reason: "" }), events: TaskEvent[] = [];
    const provider = { id: "f", name: "Fake", check: async () => ({ ready: true, detail: "" }), complete: async () => ({}) };
    const r = await finishVideo({ provider, project: h.present, assets, signal: new AbortController().signal, emit: (e) => events.push(e), listen: async () => known, colours: async () => known, request: { steps: ["colour"], captions: "clean", every: 1 } });
    const p = all(h.present, r.commands);
    expect(clipOf(p, "c-window").grade.exposure).toBe(-0.5); expect(clipOf(p, "c-door").grade.exposure).toBeGreaterThan(0);
    expect(events.findLast((e) => e.id === "colour")!.detail).toMatch(/left what you set by hand on window/);
  });
});

describe("reference", () => {
  const asset = { ...assets[0]!, id: "ref", duration: 6 }, f = note("ref", { cuts: [1, 3], sound: { lufs: -14, bpm: 60, beats: [0, 1, 2, 3, 4, 5], strong: 0 }, colour: [{ t: 0, low: 0.02, mid: 0.2, high: 0.5, r: 0.15, g: 0.2, b: 0.3 }] });
  const notes = new Map(["hallway", "window", "door"].map((id) => [id, note(id)]));
  it("is measured next to the user's own video", () => {
    const r = referenceRhythm(asset, f);
    expect(r).toMatchObject({ average: 2, shortest: 1, longest: 3, onBeat: 1 });
    const own = ownRhythm(sample(), new Map([...notes, ["hallway", note("hallway", { cuts: [2] })]]))!;
    expect(own.shots.map((s) => s.to - s.from)).toEqual([2, 4, 5, 3]); expect(own.onBeat).toBeNull();
  });
  it("lends its pace and colours only, one at a time", () => {
    const p = all(sample(), paceCommands(sample(), referenceRhythm(asset, f), notes, assetMap));
    expect(p.tracks.find((t) => t.id === "main")!.clips.map((c) => c.duration)).toEqual([30, 60, 90]);
    expect(clipOf(p, "c-hallway").grade).toEqual(clipOf(sample(), "c-hallway").grade);
    const c = all(sample(), autoColourCommands(sample(), notes, null, null, referenceColour(f)));
    expect(clipOf(c, "c-hallway").grade.exposure).toBeLessThan(-0.2); expect(clipOf(c, "c-hallway").grade.warmth).toBeLessThan(0);
  });
});

describe("an AI on this computer", () => {
  let server: http.Server | undefined;
  afterEach(() => { server?.close(); delete process.env.VIDEO_STUDIO_LOCAL_AI_URL; });
  it("answers through the common chat format, in pieces, and problems are said plainly", async () => {
    let seen: any;
    server = http.createServer((req, res) => {
      if (req.url === "/v1/models") return void res.end(JSON.stringify({ data: [{ id: "text-embed-1" }, { id: "small-model" }] }));
      let body = ""; req.on("data", (d) => (body += d)).on("end", () => {
        seen = JSON.parse(body);
        if (Array.isArray(seen.messages[1].content)) { res.statusCode = 400; return void res.end("no vision"); }
        for (const part of ["<think>{hmm}</think>", '{"a":', "1}"]) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
        res.end("data: [DONE]\n\n");
      });
    });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    process.env.VIDEO_STUDIO_LOCAL_AI_URL = `http://127.0.0.1:${(server.address() as any).port}/v1`;
    const { vi } = await import("vitest"); vi.resetModules();
    const fresh = await import("../packages/agent-orchestrator/local.ts"), signal = new AbortController().signal, ai = fresh.localAi(() => null);
    expect(await fresh.localModels()).toMatchObject([{ id: "small-model" }]);
    expect(await ai.check()).toMatchObject({ ready: true }); expect(ai.name).toBe("AI on this computer");
    expect(await ai.complete({ system: "s", prompt: "p", schema: { type: "object" }, signal })).toEqual({ a: 1 });
    expect(seen).toMatchObject({ model: "small-model", response_format: { type: "json_schema" } });
    await expect(ai.complete({ system: "s", prompt: "p", schema: {}, signal, pictures: [{ label: "x", jpeg: Buffer.from("x") }] })).rejects.toThrow(/couldn't look at the pictures/);
    expect(await fresh.localAi(() => "gone").check()).toMatchObject({ ready: false, detail: expect.stringMatching(/isn't available/) });
  });
  it("reads wrapped answers and refuses nonsense", () => {
    expect(readJson('Sure!\n```json\n{"b":2}\n```')).toEqual({ b: 2 }); expect(() => readJson("no idea")).toThrow(/readable/);
    void localAi; void localModels;
  });
});
