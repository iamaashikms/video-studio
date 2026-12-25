/** Captions, beats, balancing and speech, with a stand-in for the speech program. */
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compile } from "../packages/agent-orchestrator/operations.ts";
import type { Footage } from "../packages/project-schema/footage.ts";
import { clipEnd, loadProject, volumeAt, type Project } from "../packages/project-schema/index.ts";
import { BEAT_RATE, findBeats } from "../packages/sound/beats.ts";
import { captionCommands, spokenWords, toSrt } from "../packages/sound/captions.ts";
import { balanceCommands, musicCommands, syncCommands, timelineBeats } from "../packages/sound/mix.ts";
import { applyCommand, commitAll, startHistory, undo, type Command } from "../packages/timeline-engine/index.ts";
import { assetMap, assets, clipOf, sample } from "./fixture.ts";
import { ff, startServer } from "./server.ts";

const say = (text: string, from: number) => text.split(" ").map((t, i) => ({ text: t, from: from + i * 0.3, to: from + i * 0.3 + 0.25 }));
const note = (assetId: string, over: Partial<Footage>): [string, Footage] => [assetId, { version: 1, assetId, cuts: [], samples: [], loudness: [], look: null, style: null, sound: null, colour: null, speech: null, ...over }];
const sound = (lufs: number, beats: number[] = []) => ({ lufs, bpm: beats.length ? 120 : null, beats, strong: 1 });
const notes = new Map([
  note("hallway", { sound: sound(-20), speech: { by: "t", language: "en", words: [...say("I heard a noise.", 1), ...say("Nobody lives here.", 3.5)] } }),
  // A beat every half second, starting at 0.2.
  note("drone", { sound: sound(-14, Array.from({ length: 39 }, (_, i) => 0.2 + i * 0.5)) }),
]);
const all = (p: Project, commands: Command[]) => commands.reduce((q, c) => applyCommand(q, c, assetMap), p);
const captions = (p: Project) => p.tracks.find((t) => t.id === "captions")!.clips as any[];

describe("captions", () => {
  it("become ordinary editable text with the time of every word", () => {
    const start = startHistory(sample()), history = commitAll(start, captionCommands(start.present, notes, "highlight"), assetMap, { actor: "t" });
    expect(captions(history.present).map((c) => [c.text, c.start, c.highlight])).toEqual([["I heard a noise.", 30, "#ffd400"], ["Nobody lives here.", 105, "#ffd400"]]);
    expect(captions(history.present)[0].words.map((w: any) => w.from)).toEqual([0, 9, 18, 27]);
    expect(undo(history).present).toEqual(start.present);
  });
  it("follow trims, speed and order of the clip that speaks", () => {
    const p = all(sample(), [{ type: "trimClip", clipId: "c-hallway", edge: "start", to: 75 }, { type: "updateClip", clipId: "c-hallway", patch: { speed: 2 } }, { type: "moveClip", clipId: "c-hallway", trackId: "main", start: 9999 }]);
    const hallway = clipOf(p, "c-hallway"), words = spokenWords(p, notes);
    expect(words.map((w) => w.text)).toEqual(["Nobody", "lives", "here."]); // the first sentence was trimmed away
    expect(words[0]!.from).toBe(hallway.start + Math.round((3.5 * 30 - 75) / 2));
    expect(spokenWords(all(p, [{ type: "updateTrack", trackId: "main", patch: { muted: true } }]), notes)).toEqual([]);
  });
  it("keep word timing when a word is corrected, split or trimmed", () => {
    const p = all(sample(), captionCommands(sample(), notes, "clean")), id = captions(p)[0].id;
    const fixed = clipOf(all(p, [{ type: "updateClip", clipId: id, patch: { text: "I heard a voice." } }]), id);
    expect(fixed.words[3]).toMatchObject({ text: "voice.", from: 27 });
    expect(clipOf(all(p, [{ type: "updateClip", clipId: id, patch: { text: "I heard" } }]), id).words).toHaveLength(2);
    const split = captions(all(p, [{ type: "splitClip", clipId: id, at: 47 }]));
    expect(split.slice(0, 2).map((c) => [c.text, c.words[0].from])).toEqual([["I heard", 0], ["a noise.", 1]]);
    expect(clipOf(all(p, [{ type: "trimClip", clipId: id, edge: "start", to: 35 }]), id).words[1].from).toBe(4);
  });
  it("can be saved as a subtitle file, and say so when nobody speaks", () => {
    expect(toSrt(all(sample(), captionCommands(sample(), notes, "clean")))).toMatch(/^1\n00:00:01,000 --> 00:00:02,\d{3}\nI heard a noise\.\n\n2\n/);
    expect(() => captionCommands(sample(), new Map(), "clean")).toThrow(/No speech/);
  });
});

describe("music", () => {
  const pulse = (bpm: number, seconds: number, offset: number) => {
    const x = new Float32Array(BEAT_RATE * seconds);
    for (let t = offset; t < seconds; t += 60 / bpm) for (let i = 0, s = Math.floor(t * BEAT_RATE); i < 1500 && s + i < x.length; i++) x[s + i]! += Math.exp(-i / 400) * Math.sin(i * 0.04);
    return x;
  };
  it("finds the beat within a fiftieth of a second, and none in noise", () => {
    for (const [bpm, offset] of [[90, 0.5], [128, 1.1]] as const) {
      const r = findBeats(pulse(bpm, 20, offset));
      expect(r.bpm).toBeCloseTo(bpm, 0);
      for (const b of r.beats) { const k = (b - offset) / (60 / bpm); expect(Math.abs(k - Math.round(k)) * (60 / bpm)).toBeLessThan(0.02); }
    }
    let seed = 7;
    expect(findBeats(Float32Array.from({ length: BEAT_RATE * 15 }, () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5)).beats).toEqual([]);
    expect(findBeats(new Float32Array(BEAT_RATE * 10)).beats).toEqual([]);
  });
  it("moves cuts to the beat using only footage that exists, and keeps titles with their shot", () => {
    const p = all(sample(), [{ type: "addClip", trackId: "titles", clip: { ...clipOf(sample(), "c-title"), id: "t2", start: 340, duration: 30 } }]);
    const q = all(p, syncCommands(p, notes, assetMap, 1)), beats = timelineBeats(q, notes), main = q.tracks.find((t) => t.id === "main")!.clips;
    for (const c of main) expect(beats).toContain(clipEnd(c));
    for (const c of main as any[]) expect(c.sourceIn + c.duration).toBeLessThanOrEqual(assetMap[c.assetId]!.duration! * 30);
    expect(clipOf(q, "t2").start - clipOf(q, "c-door").start).toBe(340 - 330);
    expect(clipOf(q, "c-drone").start).toBe(0);
    const fitted = all(p, [{ type: "trimClip", clipId: "c-drone", edge: "end", to: 420 }]), matched = all(fitted, syncCommands(fitted, notes, assetMap, 1));
    expect(clipEnd(clipOf(matched, "c-drone"))).toBe(clipEnd(clipOf(matched, "c-door")));
    const only = all(p, syncCommands(p, notes, assetMap, 1, ["c-window"]));
    expect(clipOf(only, "c-hallway")).toEqual(clipOf(p, "c-hallway"));
    expect(beats).toContain(clipEnd(clipOf(only, "c-window")));
    expect(() => syncCommands(p, new Map(), assetMap, 1)).toThrow(/no music/);
  });
  it("keeps captions on the voice when cuts move", () => {
    const p = all(sample(), [{ type: "moveClip", clipId: "c-hallway", trackId: "main", start: 9999 }]), q = all(p, captionCommands(p, notes, "clean")), r = all(q, syncCommands(q, notes, assetMap, 2));
    expect(clipOf(r, "c-hallway").start).not.toBe(clipOf(q, "c-hallway").start);
    expect(captions(r).map((c) => c.start)).toEqual(captionCommands(r, notes, "clean").flatMap((c) => (c.type === "setClips" ? c.clips.map((x) => x.start) : [])));
  });
  it("repeats short music under the whole video", () => {
    const q = all(sample(), musicCommands(sample(), { ...assets[3]!, duration: 5 })), clips = q.tracks.find((t) => t.id === "music")!.clips;
    expect(clips.map((c) => [c.start, clipEnd(c), c.fadeOut])).toEqual([[0, 150, 0], [150, 300, 0], [300, 420, 60]]);
  });
});

describe("mixing", () => {
  it("lowers music while someone talks and brings it back", () => {
    const p = all(sample(), balanceCommands(sample(), notes, assetMap, "normal")), music = clipOf(p, "c-drone"), at = (s: number) => volumeAt(music, s * 30) / music.volume;
    expect(at(0)).toBe(1);
    expect(at(1.5)).toBeCloseTo(0.25);
    expect(at(4)).toBeCloseTo(0.25);
    expect(at(10)).toBe(1);
    expect(music.volume).toBeLessThan(clipOf(p, "c-hallway").volume);
    expect(() => balanceCommands(p, notes, assetMap, "normal")).toThrow(/already/);
  });
  it("starts quiet when someone talks from the first moment, without pumping in short pauses", () => {
    const early = new Map([note("hallway", { sound: sound(-20), speech: { by: "t", language: "en", words: [...say("Who is there?", 0), ...say("Hello?", 2.2)] } }), note("drone", { sound: sound(-14) })]);
    const music = clipOf(all(sample(), balanceCommands(sample(), early, assetMap, "normal")), "c-drone");
    for (const s of [0, 0.5, 1.5, 2.3]) expect(volumeAt(music, s * 30) / music.volume).toBeCloseTo(0.25);
    expect(volumeAt(music, 150)).toBe(music.volume);
  });
  it("keeps volume points with the sound when a clip is split or sped up", () => {
    const p = all(sample(), [{ type: "updateClip", clipId: "c-drone", patch: { volume: 0.5, volumePoints: [{ at: 0, level: 0 }, { at: 300, level: 1 }] } }]);
    expect(volumeAt(clipOf(p, "c-drone"), 150)).toBeCloseTo(0.25);
    const right = all(p, [{ type: "splitClip", clipId: "c-drone", at: 150 }]).tracks.find((t) => t.id === "music")!.clips[1] as any;
    expect(volumeAt(right, 0)).toBeCloseTo(0.25);
    expect(volumeAt(clipOf(all(p, [{ type: "updateClip", clipId: "c-drone", patch: { speed: 2 } }]), "c-drone"), 75)).toBeCloseTo(0.25);
  });
  it("lets the assistant do all of it through its operations", () => {
    const { result } = compile(sample(), [{ op: "make_captions", style: "box" }, { op: "style_captions", changes: { color: "#ff0000" } }, { op: "balance_sound", lower: "light" }, { op: "set_track", trackId: "music", changes: { volume: 0.5 } }, { op: "volume_over_time", clipId: "c-hallway", points: [{ at: 0, level: 0 }, { at: 2, level: 1 }] }], assetMap, notes);
    expect(captions(result).every((c) => c.color === "#ff0000" && c.background)).toBe(true);
    expect(result.tracks.find((t) => t.id === "music")!.volume).toBe(0.5);
    expect(clipOf(result, "c-hallway").volumePoints).toEqual([{ at: 0, level: 0 }, { at: 60, level: 1 }]);
  });
  it("opens projects saved before this version", () => {
    const now = sample(), old = JSON.parse(JSON.stringify(now)) as any;
    old.schemaVersion = 2;
    for (const t of old.tracks) { delete t.volume; for (const c of t.clips) { delete c.volumePoints; delete c.words; delete c.highlight; } }
    expect(loadProject(old)).toEqual(now);
  });
});

describe("listening on the server", () => {
  // The stand-in program is a script that Windows can't start directly.
  it.skipIf(process.platform === "win32")("measures, writes down speech once, and passes on when it isn't set up", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "vs-speech-")), fake = path.join(dir, "python"), count = path.join(dir, "count");
    writeFileSync(fake, `#!/bin/sh\ncase "$3" in check) echo '{"ready":true}';; *) cat >/dev/null; echo x >> "${count}"; echo '{"language":"en","words":[{"text":"Hello","from":0.5,"to":0.9}]}';; esac\n`);
    chmodSync(fake, 0o755);
    process.env.VIDEO_STUDIO_PYTHON = fake;
    const s = await startServer(4795);
    try {
      ff("-f", "lavfi", "-i", "testsrc=size=320x240:rate=30:duration=2", "-f", "lavfi", "-i", "sine=frequency=300:duration=2", "-pix_fmt", "yuv420p", "-shortest", s.f("talk.mp4"));
      const project = (await s.api("/api/projects", "POST", { name: "Talk", width: 1080, height: 1920 })).data;
      await s.upload(project.id, "talk.mp4", "footage");
      const [asset] = await s.prepared(project.id);
      const { clipFromAsset } = await import("../packages/timeline-engine/index.ts");
      const p = applyCommand(loadProject(project), { type: "addClip", trackId: "main", clip: clipFromAsset(asset!, 0, 30) }, { [asset!.id]: asset! });
      const listen = async (language: string) => (await (await fetch(`${s.base}/api/projects/${project.id}/listen`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: p, language, words: true }) })).text()).trim().split("\n").map((l) => JSON.parse(l));
      expect((await s.api("/api/speech")).data.ready).toBe(true);
      expect((await listen("auto")).at(-1).type).toBe("looked");
      await listen("auto");
      const [f] = (await s.api(`/api/projects/${project.id}/footage`)).data.footage as Footage[];
      expect(f!.speech!.words).toEqual([{ text: "Hello", from: 0.5, to: 0.9 }]);
      expect(f!.sound!.lufs).toBeLessThan(-5);
      expect((await import("node:fs")).readFileSync(count, "utf8")).toBe("x\n");
      writeFileSync(fake, "#!/bin/sh\necho 'No module named faster_whisper' >&2; exit 1\n");
      expect((await s.api("/api/speech")).data).toMatchObject({ ready: false, detail: expect.stringMatching(/isn't set up/) });
      expect((await listen("fr")).at(-1)).toMatchObject({ type: "error", message: expect.stringMatching(/isn't set up/) });
    } finally { s.stop(); delete process.env.VIDEO_STUDIO_PYTHON; }
  });
});
