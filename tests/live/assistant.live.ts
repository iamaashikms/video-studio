/** Asks the real AI real questions. Uses your Claude plan, so it is not part of `npm test`: run `npm run test:assistant`. */
import { AssistRequest, assist, type AssistResult } from "../../packages/agent-orchestrator/assist.ts";
import { claudeCli } from "../../packages/agent-orchestrator/claude-cli.ts";
import { projectDuration, type Project } from "../../packages/project-schema/index.ts";
import { applyCommand } from "../../packages/timeline-engine/index.ts";
import type { Footage } from "../../packages/project-schema/footage.ts";
import { assetMap, assets, clipOf, order, sample } from "../fixture.ts";

const m = (from: number, to: number, what: string, problem: string | null = null) => ({ from, to, what, framing: "wide" as const, camera: "still", quality: problem ? 1 : 4, problem, goodFor: [] });
const notes = (assetId: string, summary: string, ...moments: ReturnType<typeof m>[]): [string, Footage] => [assetId, { version: 1, assetId, cuts: [], samples: [], loudness: [], look: { by: "test", summary, moments }, style: null, sound: null, colour: null, speech: null }];
/** Used only by the cases marked `seen`; the others check that it doesn't pretend to have looked. */
const footage = new Map([
  notes("hallway", "An empty hallway", m(0, 2, "An empty dark hallway"), m(2, 4, "The same hallway, out of focus", "Very blurry"), m(4, 6, "A lamp at the end of the hallway switches on")),
  notes("window", "A window at night", m(0, 3, "Rain on a window"), m(3, 5, "A pale hand rests on the glass")),
  notes("door", "A wooden door", m(0, 4, "A closed wooden door")),
]);
const w = (text: string, from: number) => text.split(" ").map((t, i) => ({ text: t, from: from + i * 0.3, to: from + i * 0.3 + 0.28 }));
/** The hallway clip has speech and the music a beat every half second, slightly off the cuts. */
const sounds = new Map<string, Footage>([
  ["hallway", { ...notes("hallway", "")[1], look: null, sound: { lufs: -20, bpm: null, beats: [], strong: 0 }, speech: { by: "test", language: "en", words: [...w("I heard a noise in the hallway.", 0.2), ...w("Nobody has lived here for years.", 3)] } }],
  ["window", { ...notes("window", "")[1], look: null, sound: { lufs: -30, bpm: null, beats: [], strong: 0 }, speech: { by: "test", language: "en", words: [] } }],
  ["drone", { ...notes("drone", "")[1], look: null, sound: { lufs: -14, bpm: 120, beats: Array.from({ length: 40 }, (_, i) => i * 0.5), strong: 0 }, speech: null }],
]);
const captions = (p: Project) => (p.tracks.find((t) => t.id === "captions")?.clips ?? []) as any[];
type Case = [text: string, ctx: { selected?: string; range?: { from: number; to: number }; conversation?: AssistRequest["conversation"]; seen?: boolean; heard?: boolean }, ok: (p: Project, r: AssistResult) => boolean];
const near = (a: number, b: number, d = 2) => Math.abs(a - b) <= d;
const none = (_: Project, r: AssistResult) => r.commands.length === 0;
const cases: Case[] = [
  ["Shorten this to 2 seconds", { selected: "c-window" }, (p) => near(clipOf(p, "c-window").duration, 60) && order(p).length === 3],
  ["Make this clip play at half speed", { selected: "c-hallway" }, (p) => clipOf(p, "c-hallway").speed === 0.5 && clipOf(p, "c-hallway").duration === 360],
  ["put this one first", { selected: "c-door" }, (p) => order(p).join() === "door,hallway,window"],
  ["Make this clip slower and increase the music volume slightly", { selected: "c-door" }, (p, r) => clipOf(p, "c-door").speed < 1 || none(p, r)],
  ["Make the music quieter and fade it out at the end", {}, (p) => clipOf(p, "c-drone").volume < 1 && clipOf(p, "c-drone").fadeOut > 0],
  ["Move this text slightly higher and make it red", { selected: "c-title" }, (p) => clipOf(p, "c-title").y < 0 && clipOf(p, "c-title").y > -0.4 && clipOf(p, "c-title").color !== "#ffffff"],
  ["cut this bit out", { range: { from: 60, to: 120 } }, (p) => near(p.tracks[2]!.clips.at(-1)!.start + p.tracks[2]!.clips.at(-1)!.duration, 360)],
  ["Convert this project to 16:9", {}, (p) => p.width > p.height && near(p.width / p.height, 16 / 9, 0.01)],
  ["The music runs longer than the video, end it when the video ends", {}, (p) => projectDuration(p) === 420],
  ["add the text BEHIND YOU for the last 2 seconds of the last clip, typewriter style", {}, (p) => p.tracks[0]!.clips.some((c: any) => /behind you/i.test(c.text) && c.animation === "typewriter" && near(c.start, 360, 5))],
  ["make the clip shorter", {}, none],
  ["Remove the boring parts", {}, none],
  ["add subtitles to the whole video", { heard: true }, (p) => captions(p).length >= 2 && captions(p).some((c) => /hallway/i.test(c.text))],
  ["add captions where each word lights up in red as it's said", { heard: true }, (p) => captions(p).length >= 2 && captions(p).every((c) => c.words && /^#([c-f].)[0-4].[0-4].$/i.test(c.highlight))],
  ["cut the video to the beat of the music", { heard: true }, (p) => p.tracks.find((t) => t.id === "main")!.clips.slice(0, -1).every((c) => (c.start + c.duration) % 15 === 0) && clipOf(p, "c-hallway").duration !== 172],
  ["turn the music down whenever someone is talking", { heard: true }, (p) => clipOf(p, "c-drone").volumePoints.length >= 4],
  ["start the music quiet and let it slowly build up until 10 seconds", {}, (p) => { const v = clipOf(p, "c-drone").volumePoints; return (v.length >= 2 && v[0].level < v.at(-1).level) || clipOf(p, "c-drone").fadeIn >= 290; }],
  ["cut everything before she says nobody", { heard: true }, (p) => (p.tracks.find((t) => t.id === "main")!.clips[0] as any).sourceIn > 60],
  ["add a slam sound when the lamp comes on", { seen: true }, (p) => p.tracks.find((t) => t.id === "sfx")!.clips.some((c: any) => c.assetId === "slam" && near(c.start, 120, 6))],
  ["remove the blurry part", { seen: true }, (p) => near(p.tracks[2]!.clips.at(-1)!.start + p.tracks[2]!.clips.at(-1)!.duration, 360, 4)],
  ["start with the hand on the glass", { seen: true }, (p) => { const c = p.tracks[2]!.clips[0] as any; return c.assetId === "window" && c.sourceIn >= 85; }],
  ["slow down the bit where the lamp comes on", { seen: true }, (p) => p.tracks[2]!.clips.some((c: any) => c.assetId === "hallway" && c.speed < 1 && near(c.sourceIn, 120, 4)) && p.tracks[2]!.clips.some((c: any) => c.assetId === "hallway" && c.speed === 1)],
  ["make it look colder and scarier", {}, (p) => p.tracks[2]!.clips.every((c: any) => c.grade.warmth < 0)],
  ["put a soft crossfade between all the clips", {}, (p) => (p.tracks[2]!.clips as any[]).slice(1).every((c) => c.transition?.type === "fade") && near(clipOf(p, "c-door").start, 330)],
  ["make this one black and white with some film grain", { selected: "c-window" }, (p) => clipOf(p, "c-window").grade.saturation === -1 && clipOf(p, "c-window").effects.grain > 0 && clipOf(p, "c-hallway").grade.saturation === 0],
  ["a bit brighter", { selected: "c-door" }, (p) => clipOf(p, "c-door").grade.exposure > 0 && clipOf(p, "c-door").grade.exposure <= 0.4],
  ["slowly zoom in on the first clip", {}, (p) => clipOf(p, "c-hallway").motion.type === "push-in"],
  ["open with a big title that says THE HALLWAY, letters spreading apart", {}, (p) => p.tracks[0]!.clips.some((c: any) => /the\s+hallway/i.test(c.text) && c.animation === "stretch" && c.start < 30)],
  ["make the title glitch away at the end", { selected: "c-title" }, (p) => clipOf(p, "c-title").exit === "glitch"],
  ["let the title travel from the left side to the right side while it's on screen", { selected: "c-title" }, (p) => { const k = clipOf(p, "c-title").keys; return k.length >= 2 && k[0].x < k.at(-1).x; }],
  ["at 7 seconds quickly zoom into the window, stay there a second, then zoom back out", {}, (p) => { const k = clipOf(p, "c-window").keys; return k.length >= 3 && Math.max(...k.map((x: any) => x.scale)) > 1.1 && near(k.at(-1).scale, k[0].scale, 0.05); }],
  ["remove the lamp from the picture", { selected: "c-hallway" }, none],
  ["the second one, by half", { conversation: [{ from: "user", text: "make the clip shorter" }, { from: "assistant", text: "Which clip should I shorten: hallway, window or door?" }] }, (p) => near(clipOf(p, "c-window").duration, 75, 3)],
];
let failed = 0;
const queue = cases.map((c, i) => [i, c] as const);
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let job; (job = queue.shift()); ) {
    const [i, [text, { seen, heard, ...ctx }, ok]] = job, t = Date.now();
    try {
      const project = heard ? applyCommand(sample(), { type: "trimClip", clipId: "c-hallway", edge: "end", to: 172 }, assetMap) : sample();
      const r = await assist({ provider: claudeCli, project, assets, footage: seen ? footage : heard ? sounds : undefined, listen: async () => heard ? sounds : new Map(), signal: AbortSignal.timeout(100_000), emit: () => {}, request: AssistRequest.parse({ text, selected: null, playhead: 0, range: null, conversation: [], ...ctx }) });
      const pass = ok(r.commands.reduce((p, c) => applyCommand(p, c, assetMap), project), r);
      if (!pass) failed++;
      console.log(`${pass ? "PASS" : "FAIL"} ${i + 1}. ${text} (${((Date.now() - t) / 1000).toFixed(1)}s)\n     ${r.reply}${r.changes.map((c) => `\n     - ${c.text}`).join("")}`);
    } catch (e) { failed++; console.log(`FAIL ${i + 1}. ${text}\n     ${(e as Error).message}`); }
  }
}));
console.log(`${cases.length - failed} of ${cases.length} understood`);
process.exit(failed ? 1 : 0);
