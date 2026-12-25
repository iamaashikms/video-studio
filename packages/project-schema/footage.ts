/** What is known about a media file, and the plan made from it. Times are seconds inside the source file. */
import { z } from "zod";
import { LOOK_IDS } from "../looks/presets.ts";
import { ENTRANCES, TRANSITIONS } from "./index.ts";

export const Moment = z.strictObject({
  from: z.number(), to: z.number(),
  what: z.string().describe("What is seen, in one plain sentence. Mention people, objects, place, action and any readable text"),
  framing: z.enum(["wide", "medium", "close", "detail", "graphic"]),
  camera: z.string().describe("How the camera moves, judged from the frames: still, pans left, moves forward, shaky..."),
  quality: z.number().int().min(1).max(5).describe("How usable it is: 5 striking, 3 fine, 1 unusable"),
  problem: z.string().nullable().describe("Blurry, too dark, shaky, blocked... or null"),
  goodFor: z.array(z.enum(["opening", "build-up", "peak", "ending", "filler"])),
});
export type Moment = z.infer<typeof Moment>;

export const Style = z.strictObject({
  summary: z.string(),
  structure: z.string().describe("How the story is told from beginning to end"),
  pacing: z.string(), shots: z.string().describe("Framing, camera and order of shots"),
  text: z.string().describe("Where text sits, how it looks, how much there is. Say so if there is none"),
  colour: z.string(), transitions: z.string(),
  sound: z.string().describe("Only what the loudness levels show, such as where it builds or drops"),
});
export type Style = z.infer<typeof Style>;

export const Footage = z.strictObject({
  version: z.literal(1),
  assetId: z.string(),
  /** Measured on this computer. */
  cuts: z.array(z.number()),
  samples: z.array(z.strictObject({ t: z.number(), light: z.number(), blur: z.number(), motion: z.number() })),
  /** Average loudness per second, 0 to 1. */
  loudness: z.array(z.number()),
  /** What an AI saw in still pictures; null until the user asks for it. */
  look: z.strictObject({ by: z.string(), summary: z.string(), moments: z.array(Moment) }).nullable(),
  style: Style.nullable(),
  /** Measured loudness (LUFS) and beat; null when not measured yet. No clear beat: an empty list. */
  sound: z.strictObject({ lufs: z.number().nullable(), bpm: z.number().nullable(), beats: z.array(z.number()), /** Index of the first strong beat, one in four. */ strong: z.number() }).nullable().default(null),
  /** Brightness (dark, middle and light parts) and average colour over time, 0 to 1; null until needed. */
  colour: z.array(z.strictObject({ t: z.number(), low: z.number(), mid: z.number(), high: z.number(), r: z.number(), g: z.number(), b: z.number() })).nullable().default(null),
  /** What is said, written down on this computer; null until needed. */
  speech: z.strictObject({ by: z.string(), language: z.string(), words: z.array(z.strictObject({ text: z.string(), from: z.number(), to: z.number() })) }).nullable().default(null),
});
export type Footage = z.infer<typeof Footage>;

export const ASPECTS = ["structure", "pacing", "shots", "text", "colour", "transitions", "music"] as const;
export type Aspect = (typeof ASPECTS)[number];

export const Storyboard = z.strictObject({
  title: z.string(),
  idea: z.string().describe("The approach in two or three plain sentences: story, mood and pace"),
  scenes: z.array(z.strictObject({
    title: z.string().describe("Two to five words"),
    purpose: z.string().describe("What this scene does for the story, one short sentence"),
    clips: z.array(z.strictObject({
      assetId: z.string(),
      from: z.number(), to: z.number().describe("Seconds in the source file. For a photo use 0 and how long to show it"),
      speed: z.number().min(0.25).max(4),
      sound: z.number().min(0).max(1).describe("Volume of the clip's own sound"),
      why: z.string().describe("Why this piece was picked, a few words"),
      transition: z.enum(TRANSITIONS).nullable().default(null).describe("How this piece takes over from the one before; null for a straight cut, which should be most of them"),
    })).min(1),
    text: z.strictObject({ words: z.string(), position: z.enum(["top", "middle", "bottom"]), animation: z.enum(ENTRANCES) }).nullable(),
  })).min(1),
  music: z.strictObject({ assetId: z.string(), from: z.number(), volume: z.number().min(0).max(1) }).nullable(),
  sounds: z.array(z.strictObject({ assetId: z.string(), scene: z.number().int().min(1).describe("Number of the scene it starts with, from 1"), volume: z.number().min(0).max(1) })),
  look: z.enum(LOOK_IDS).nullable().default(null).describe("One colour look for the whole video; null leaves the footage as it is"),
  missing: z.array(z.string()).describe("Things that would make the video better but aren't in the media, or parts of the brief you couldn't meet. Usually empty"),
});
export type Storyboard = z.infer<typeof Storyboard>;

export const sceneSeconds = (s: Storyboard["scenes"][number]) => s.clips.reduce((n, c) => n + (c.to - c.from) / c.speed, 0);
export const boardSeconds = (b: Storyboard) => b.scenes.reduce((n, s) => n + sceneSeconds(s), 0);

/** Shot lengths, measured from the detected cuts. */
export function pace(f: Footage, seconds: number) {
  const edges = [0, ...f.cuts, seconds];
  const lengths = edges.slice(1).map((e, i) => e - edges[i]!);
  return { shots: lengths.length, average: seconds / lengths.length, shortest: Math.min(...lengths), longest: Math.max(...lengths) };
}
