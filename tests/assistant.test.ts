/** Editing by typing: allowed operations, what the AI is told, and the server and Claude Code connection with a stand-in program. */
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AssistRequest, assist, describeProject, type TaskEvent } from "../packages/agent-orchestrator/assist.ts";
import { compile, type Operation } from "../packages/agent-orchestrator/operations.ts";
import type { AiProvider } from "../packages/agent-orchestrator/provider.ts";
import { loadProject, projectDuration } from "../packages/project-schema/index.ts";
import { commit, commitAll, compare, startHistory, undo } from "../packages/timeline-engine/index.ts";
import { assetMap, assets, clipOf, order, sample } from "./fixture.ts";
import { startServer } from "./server.ts";

const go = (...ops: Operation[]) => compile(sample(), ops, assetMap).result;

describe("operations", () => {
  it("shortens, slows, moves and reorders", () => {
    expect(clipOf(go({ op: "set_length", clipId: "c-window", seconds: 2, keep: "start" }), "c-window")).toMatchObject({ duration: 60, sourceIn: 0 });
    expect(clipOf(go({ op: "set_length", clipId: "c-window", seconds: 2, keep: "end" }), "c-window")).toMatchObject({ duration: 60, sourceIn: 90 });
    expect(clipOf(go({ op: "change_clip", clipId: "c-hallway", changes: { speed: 0.5 } }), "c-hallway").duration).toBe(360);
    expect(clipOf(go({ op: "move", clipId: "c-title", start: 5, trackId: null }), "c-title").start).toBe(150);
    for (const [clipId, position, otherClipId, want] of [
      ["c-door", "before", "c-hallway", "door,hallway,window"], ["c-hallway", "after", "c-door", "window,door,hallway"],
      ["c-hallway", "before", "c-door", "window,hallway,door"], ["c-door", "after", "c-hallway", "hallway,door,window"],
    ] as const) expect(order(go({ op: "reorder", clipId, position, otherClipId })).join()).toBe(want);
  });
  it("cuts a range across clips and closes the gap", () => {
    const p = go({ op: "cut_range", trackId: "main", from: 5, to: 12 });
    expect(order(p).length).toBe(2);
    expect(p.tracks.find((t) => t.id === "main")!.clips.map((c: any) => [c.start, c.duration, c.sourceIn])).toEqual([[0, 150, 0], [150, 60, 30]]);
    const inside = go({ op: "cut_range", trackId: "main", from: 2, to: 3 });
    expect(inside.tracks.find((t) => t.id === "main")!.clips.slice(0, 2).map((c: any) => [c.duration, c.sourceIn])).toEqual([[60, 0], [90, 90]]);
  });
  it("lets later steps use clips made by earlier ones", () => {
    const p = go({ op: "split", clipId: "c-hallway", at: 3, newClipId: "second" }, { op: "change_clip", clipId: "second", changes: { speed: 0.5 } }, { op: "add_text", newClipId: "t2", text: "Run", start: 6, seconds: 2, style: "plain", changes: { color: "#ff0000", fadeInSeconds: 0.5 } });
    expect(clipOf(p, "second").duration).toBe(180);
    expect(clipOf(p, "t2")).toMatchObject({ text: "Run", start: 180, duration: 60, fadeIn: 15, color: "#ff0000" });
  });
  it("refuses what can't be done, and says which step", () => {
    const bad = (...ops: Operation[]) => () => go(...ops);
    expect(bad({ op: "set_length", clipId: "c-door", seconds: 9, keep: "start" })).toThrow(/Step 1 .*only be 4s/);
    expect(bad({ op: "move", clipId: "c-door", start: 1, trackId: null })).toThrow(/reorder/);
    expect(bad({ op: "delete", clipId: "c-title" }, { op: "delete", clipId: "nope" })).toThrow(/Step 2/);
    expect(bad({ op: "change_clip", clipId: "c-title", changes: { volume: 0 } })).toThrow(/no "volume"/);
    expect(bad({ op: "change_clip", clipId: "c-drone", changes: { volume: 7 } })).toThrow(/valid/);
    expect(bad({ op: "add_text", newClipId: "t", text: "x", start: 2, seconds: 1, style: "plain", changes: {} })).toThrow(/already has text/);
    const locked = sample(); locked.tracks.find((t) => t.id === "main")!.locked = true;
    expect(() => compile(locked, [{ op: "delete", clipId: "c-door" }], assetMap)).toThrow(/locked/);
  });
});

it("applies a plan as one undo step, with who, why and before/after", () => {
  const start = commit(startHistory(sample()), { type: "updateClip", clipId: "c-drone", patch: { volume: 0.5 } }, assetMap);
  const { commands } = compile(start.present, [{ op: "change_clip", clipId: "c-door", changes: { speed: 0.5 } }, { op: "delete", clipId: "c-title" }], assetMap);
  const h = commitAll(start, commands, assetMap, { actor: "Assistant", instruction: "slow it", reason: "mood" });
  const [slow, gone] = h.present.editLog.slice(-2) as any[];
  expect(slow).toMatchObject({ actor: "Assistant", instruction: "slow it", reason: "mood", before: { speed: 1 }, after: { speed: 0.5 } });
  expect(gone.after).toBeNull();
  expect(undo(h).present).toEqual(start.present);
  expect(compare(start.present, h.present).map((c) => c.text)).toEqual(['Text "Don\'t open it": removed from Titles (1s to 4s)', "door.mp4: speed 1× → 0.5×, length 3s → 6s"]);
  expect(() => commitAll(start, [...commands, { type: "deleteClip", clipId: "nope" }], assetMap, {})).toThrow();
  expect(loadProject(JSON.parse(JSON.stringify(h.present)))).toEqual(h.present);
});

it("opens projects saved by the first version", () => {
  const old = JSON.parse(JSON.stringify(sample()));
  old.schemaVersion = 1; old.editLog = [{ id: "e", at: "", actor: "You", label: "Split", command: {} }];
  expect(loadProject(old).editLog[0]).toMatchObject({ label: "Split", instruction: null, before: null });
});

describe("assist", () => {
  const request = AssistRequest.parse({ text: "slower", selected: "c-door", playhead: 0, range: null, conversation: [] });
  const fake = (...answers: unknown[]): AiProvider & { prompts: string[] } => {
    const prompts: string[] = [];
    return { id: "fake", name: "Fake", prompts, check: async () => ({ ready: true, detail: "" }), complete: async ({ prompt }) => { prompts.push(prompt); return answers.shift(); } };
  };
  const ask = async (provider: AiProvider) => { const events: TaskEvent[] = []; const result = await assist({ provider, project: sample(), assets, request, signal: new AbortController().signal, emit: (e) => events.push(e) }).catch((e: Error) => e); return { events: events.map((e) => `${e.agent} ${e.status}`), result: result as any }; };
  const answer = (...operations: unknown[]) => ({ operations, reply: "Done", reason: "" });

  it("retries once with the reason, then gives up without changing anything", async () => {
    const bad = answer({ op: "set_length", clipId: "c-door", seconds: 60, keep: "start" });
    const p = fake(bad, answer({ op: "change_clip", clipId: "c-door", changes: { speed: 0.5 } }));
    const { events, result } = await ask(p);
    expect(p.prompts[1]).toMatch(/only be 4s long/);
    expect(result.changes[0].text).toMatch(/speed 1× → 0.5×/);
    expect(events).toEqual(["Assistant running", "Assistant completed", "Checker running", "Checker failed", "Assistant running", "Assistant completed", "Checker running", "Checker completed"]);
    expect((await ask(fake(bad, bad))).result.message).toMatch(/couldn't make that change/);
    expect((await ask(fake({ nonsense: 1 }, "x"))).result).toBeInstanceOf(Error);
  });
  it("asks before removing a lot, and passes questions through", async () => {
    expect((await ask(fake(answer({ op: "delete", clipId: "c-door" }, { op: "delete", clipId: "c-window" })))).result.needsApproval).toBe(true);
    expect((await ask(fake(answer({ op: "delete", clipId: "c-title" })))).result.needsApproval).toBe(false);
    expect((await ask(fake(answer()))).result).toMatchObject({ commands: [], reply: "Done" });
  });
  it("tells the AI what is selected and how much footage is left, and no file locations", () => {
    const seen = describeProject(sample(), assets, request), text = JSON.stringify(seen);
    expect(seen.selectedClipId).toBe("c-door");
    expect(seen.tracks.find((t) => t.id === "main")!.clips[2]).toMatchObject({ start: 11, length: 3, unusedAfter: 1 });
    expect(text).not.toMatch(/hash|storage|sourceIn/);
  });
});

// The stand-in program is a script that Windows can't start directly.
it.skipIf(process.platform === "win32")("runs through the server and the Claude Code connection, including sign-in problems", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "video-studio-cli-")), cli = path.join(dir, "claude");
  writeFileSync(cli, `#!/usr/bin/env node
let input = ""; process.stdin.on("data", (d) => input += d).on("end", () => {
  if (process.argv[2] === "auth") return console.log(JSON.stringify({ loggedIn: true }));
  if (process.env.ANTHROPIC_API_KEY) return console.log(JSON.stringify({ is_error: true, result: "leaked key" }));
  if (input.includes("SIGNOUT")) return console.log(JSON.stringify({ is_error: true, result: "Not logged in · Please run /login" }));
  if (input.includes("SLOW")) return setTimeout(() => {}, 60000);
  console.log(JSON.stringify({ is_error: false, structured_output: { operations: [{ op: "change_clip", clipId: "c-title", changes: { size: 200 } }], reply: "Bigger.", reason: "asked" } }));
});`);
  chmodSync(cli, 0o755);
  process.env.VIDEO_STUDIO_CLAUDE_PATH = cli; process.env.ANTHROPIC_API_KEY = "test-value";
  const s = await startServer(4793);
  delete process.env.VIDEO_STUDIO_CLAUDE_PATH; delete process.env.ANTHROPIC_API_KEY;
  try {
    expect((await s.api("/api/assistant")).data.ready).toBe(true);
    const created = (await s.api("/api/projects", "POST", { name: "x", width: 1080, height: 1920 })).data;
    const project = { ...sample(), id: created.id };
    const send = (text: string, signal?: AbortSignal) => fetch(`${s.base}/api/projects/${created.id}/assistant`, { method: "POST", signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ project, request: { text, selected: null, playhead: 0, range: null, conversation: [] } }) });
    const lines = async (r: Response) => (await r.text()).trim().split("\n").map((l) => JSON.parse(l));
    expect((await lines(await send("bigger"))).at(-1)).toMatchObject({ type: "result", reply: "Bigger.", changes: [{ clipId: "c-title" }] });
    expect((await lines(await send("SIGNOUT"))).at(-1)).toMatchObject({ type: "error", message: expect.stringMatching(/isn't signed in/) });
    const stop = new AbortController(), slow = await send("SLOW", stop.signal);
    stop.abort(); await slow.text().catch(() => {});
    expect((await s.api("/api/assistant")).status).toBe(200);
  } finally { s.stop(); }
}, 30_000);
