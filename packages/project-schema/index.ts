/**
 * The project format. The timeline stored here is the single source of truth:
 * the UI, the exporter and (later) the AI agents all read and change this data.
 *
 * Timing rules
 *  - `start` and `duration` are timeline positions in whole frames at project.fps.
 *  - `sourceIn` is a position inside the source file, expressed in frames at
 *    project.fps and at normal speed. It may be fractional after splitting a
 *    sped-up clip. A clip consumes `duration * speed` source frames.
 */
import { z } from "zod";

export const SCHEMA_VERSION = 5;

const id = z.string().min(1).max(64).regex(/^[\w-]+$/);
const frame = z.number().int().min(0);
const length = z.number().int().min(1);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const clipBase = {
  id,
  name: z.string().max(300),
  start: frame,
  duration: length,
  fadeIn: frame,
  fadeOut: frame,
  /** Set by the user: nothing may change this clip until it is unlocked. It can still shift when clips before it change. */
  locked: z.boolean(),
};

export const EASES = ["smooth", "even", "speed-up", "slow-down", "jump"] as const;
/**
 * One point of a movement. Values come on top of the clip's own placement, so moving or
 * resizing the clip carries its whole movement along. `at` is counted from the clip's
 * start and may lie outside the clip, so nothing is lost when a clip is trimmed or split.
 */
export const Key = z.strictObject({
  at: z.number().int().min(-1e6).max(1e6),
  x: z.number().min(-4).max(4), y: z.number().min(-4).max(4), scale: z.number().min(0.01).max(50), rotation: z.number().min(-3600).max(3600), opacity: z.number().min(0).max(1),
  /** How it gets from this point to the next one. */
  ease: z.enum(EASES),
});

const placement = {
  /** Offset from the centre of the canvas, as a fraction of canvas size. */
  x: z.number().min(-2).max(2),
  y: z.number().min(-2).max(2),
  scale: z.number().min(0.05).max(10),
  rotation: z.number().min(-360).max(360),
  opacity: z.number().min(0).max(1),
  /** Movement over time, in order; empty when it stands still. */
  keys: z.array(Key).max(500),
};

const level = z.number().min(0).max(1), both = z.number().min(-1).max(1);
/** Colour settings; 0 means unchanged. Applied in the order listed, then the LUT. */
export const Grade = z.strictObject({
  exposure: both, warmth: both, /** Green to magenta. */ tint: both, contrast: both, shadows: both, highlights: both,
  /** Lifts black towards grey, like old film. */ fade: level, saturation: both,
  /** A .cube file kept in the project folder. */ lut: id.nullable(), lutStrength: level,
});
/** Strength of each effect; 0 is off. */
export const Effects = z.strictObject({ vignette: level, grain: level, blur: level, glitch: level, vhs: level, flicker: level, shake: level });
export const TRANSITIONS = ["fade", "black", "white", "slide", "push", "wipe", "zoom", "blur", "glitch"] as const;
export const DIRECTIONS = ["left", "right", "up", "down"] as const;
/**
 * How a clip takes over from the one before it. It plays over the clip's first
 * `length` frames while the earlier clip runs on underneath, so nothing on the
 * timeline moves. The earlier clip holds its last picture if its footage runs out.
 */
export const Transition = z.strictObject({ type: z.enum(TRANSITIONS), length, /** Where it moves to. */ direction: z.enum(DIRECTIONS) });
export const MOTIONS = ["none", "push-in", "pull-out", "pan-left", "pan-right", "pan-up", "pan-down"] as const;
const pictureLook = {
  grade: Grade, effects: Effects, transition: Transition.nullable(),
  /** Slow camera-like movement over the whole clip. */
  motion: z.strictObject({ type: z.enum(MOTIONS), amount: level }),
};
export const ENTRANCES = ["none", "rise", "typewriter", "words", "pop", "slide", "blur", "stretch", "glitch"] as const;
export const EXITS = ["none", "drop", "shrink", "blur", "glitch"] as const;
export const LOOPS = ["none", "shake", "flicker", "drift", "glitch"] as const;
export const ACCENTS = ["none", "line", "bar", "frame"] as const;

const sound = {
  volume: z.number().min(0).max(1),
  speed: z.number().min(0.25).max(4),
  sourceIn: z.number().min(0),
  /**
   * Volume over time, on top of `volume`. `at` is a position in the source like
   * `sourceIn`, so points stay with the sound when a clip is trimmed, split or sped up.
   */
  volumePoints: z.array(z.strictObject({ at: z.number().min(0), level: z.number().min(0).max(1) })).max(5000),
};

export const VideoClip = z.strictObject({
  kind: z.literal("video"),
  ...clipBase, ...placement, ...sound, ...pictureLook,
  assetId: id,
  fit: z.enum(["cover", "contain"]),
});
export const ImageClip = z.strictObject({
  kind: z.literal("image"),
  ...clipBase, ...placement, ...pictureLook,
  assetId: id,
  fit: z.enum(["cover", "contain"]),
});
export const AudioClip = z.strictObject({
  kind: z.literal("audio"),
  ...clipBase, ...sound,
  assetId: id,
});
export const TextClip = z.strictObject({
  kind: z.literal("text"),
  ...clipBase, ...placement,
  text: z.string().max(5000),
  font: z.string().max(100),
  /** Pixels on a canvas whose shorter side is 1080. */
  size: z.number().min(8).max(600),
  weight: z.number().int().min(100).max(900),
  color,
  align: z.enum(["left", "center", "right"]),
  background: color.nullable(),
  shadow: z.boolean(),
  animation: z.enum(ENTRANCES),
  exit: z.enum(EXITS),
  /** Movement for as long as the text shows. */
  loop: z.enum(LOOPS),
  /** Space between letters, as a fraction of the text size. */
  spacing: z.number().min(-0.1).max(1),
  /** A drawn-on line under, a bar beside, or a frame around the text. */
  accent: z.enum(ACCENTS),
  accentColor: color,
  /** Captions only: when each word of `text` is said, in frames from the clip's start. */
  words: z.array(z.strictObject({ text: z.string(), from: frame, to: frame })).nullable(),
  /** Captions only: colour of the word being said. */
  highlight: color.nullable(),
});
/** The part of a text clip that makes up its design, for saving and reusing. */
export const TextStyleSchema = TextClip.pick({ x: true, y: true, font: true, size: true, weight: true, color: true, align: true, background: true, shadow: true, animation: true, exit: true, loop: true, spacing: true, accent: true, accentColor: true });
export const Clip = z.discriminatedUnion("kind", [VideoClip, ImageClip, AudioClip, TextClip]);

export const Track = z.strictObject({
  id,
  name: z.string().min(1).max(80),
  type: z.enum(["video", "audio", "text"]),
  /** Keeps clips packed from the start with no gaps. */
  autoCloseGaps: z.boolean(),
  /** Turns the whole track up or down, on top of each clip's own volume. */
  volume: z.number().min(0).max(1),
  muted: z.boolean(),
  solo: z.boolean(),
  hidden: z.boolean(),
  locked: z.boolean(),
  clips: z.array(Clip),
});

/** What a version in another shape may do differently from the main one. Everything else is shared. */
export const Framing = z.strictObject({
  ...placement, fit: z.enum(["cover", "contain"]), size: z.number().min(8).max(600), hidden: z.boolean(),
}).partial();
/** The same video in another shape, such as a landscape version of a Reel. */
export const Shape = z.strictObject({
  id, name: z.string().trim().min(1).max(60),
  width: z.number().int().min(16).max(7680).multipleOf(2), height: z.number().int().min(16).max(7680).multipleOf(2),
  clips: z.record(z.string(), Framing),
  /** For all captions together, so it survives making them again. */
  captions: Framing,
});

export const LogEntry = z.strictObject({
  id,
  at: z.string(),
  /** Who made the change. Agents will record their own name here. */
  actor: z.string(),
  label: z.string(),
  command: z.unknown(),
  /** What the user asked for, when an agent made the change. */
  instruction: z.string().nullable(),
  reason: z.string().nullable(),
  /** The affected clip on either side of the change; null when it didn't exist. */
  before: z.unknown(),
  after: z.unknown(),
});

export const Project = z.strictObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id,
  name: z.string().min(1).max(200),
  brief: z.string().max(20000),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Increases on every save, so two open windows cannot overwrite each other. */
  revision: z.number().int().min(0),
  fps: z.number().int().min(1).max(120),
  width: z.number().int().min(16).max(7680).multipleOf(2),
  height: z.number().int().min(16).max(7680).multipleOf(2),
  /** Listed top to bottom; tracks higher in the list are drawn in front. */
  tracks: z.array(Track),
  /** Versions in other shapes; `width` and `height` above belong to the main one. */
  shapes: z.array(Shape).max(12),
  editLog: z.array(LogEntry),
});

export const CATEGORIES = ["footage", "reference", "music", "sfx", "voiceover", "image", "graphic", "other"] as const;

export const Asset = z.strictObject({
  id,
  name: z.string(),
  kind: z.enum(["video", "audio", "image"]),
  category: z.enum(CATEGORIES),
  /** File name inside the project's media folder. Originals are never modified. */
  file: z.string(),
  size: z.number(),
  hash: z.string(),
  addedAt: z.string(),
  removed: z.boolean(),
  status: z.enum(["processing", "ready", "failed"]),
  error: z.string().nullable(),
  duration: z.number().nullable(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  fps: z.number().nullable(),
  codec: z.string().nullable(),
  hdr: z.boolean(),
  hasAudio: z.boolean(),
  /** True when export needs a converted full-quality copy (HDR, rotated, HEVC...). */
  needsMaster: z.boolean(),
  /** Filmstrip layout. */
  thumbs: z.strictObject({ count: z.number(), width: z.number(), height: z.number() }).nullable(),
});

export type Project = z.infer<typeof Project>;
export type LogEntry = z.infer<typeof LogEntry>;
export type Track = z.infer<typeof Track>;
export type Clip = z.infer<typeof Clip>;
export type VideoClip = z.infer<typeof VideoClip>;
export type AudioClip = z.infer<typeof AudioClip>;
export type ImageClip = z.infer<typeof ImageClip>;
export type TextClip = z.infer<typeof TextClip>;
export type Grade = z.infer<typeof Grade>;
export type Effects = z.infer<typeof Effects>;
export type Transition = z.infer<typeof Transition>;
export type Key = z.infer<typeof Key>;
export type Framing = z.infer<typeof Framing>;
export type Shape = z.infer<typeof Shape>;
export type PictureClip = VideoClip | ImageClip;
export type Asset = z.infer<typeof Asset>;
export type Category = Asset["category"];

export const newId = (prefix: string) =>
  `${prefix}-${globalThis.crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;

const track = (idName: string, name: string, type: Track["type"], autoCloseGaps = false): Track => ({
  id: idName, name, type, autoCloseGaps, volume: 1, muted: false, solo: false, hidden: false, locked: false, clips: [],
});

export function createProject(input: { name: string; brief?: string; width: number; height: number; fps?: number }): Project {
  const now = new Date().toISOString();
  return Project.parse({
    schemaVersion: SCHEMA_VERSION,
    id: newId("project"),
    name: input.name.trim() || "Untitled video",
    brief: input.brief ?? "",
    createdAt: now, updatedAt: now, revision: 0,
    fps: input.fps ?? 30, width: input.width, height: input.height,
    tracks: [
      track("titles", "Titles", "text"),
      track("overlay", "Overlay", "video"),
      track("main", "Main video", "video", true),
      track("voice", "Voice-over", "audio"),
      track("sfx", "Sound effects", "audio"),
      track("music", "Music", "audio"),
    ],
    shapes: [],
    editLog: [],
  });
}

/** Upgrades older files step by step, then validates. Add a case per version. */
export function loadProject(raw: unknown): Project {
  const version = (raw as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof version !== "number") throw new Error("This is not a Video Studio project file.");
  if (version > SCHEMA_VERSION) throw new Error("This project was made with a newer version of Video Studio.");
  let data = raw as any;
  if (version === 1) {
    // v2 records why a change was made and what it replaced.
    data = { ...data, schemaVersion: 2, editLog: data.editLog.map((e: object) => ({ instruction: null, reason: null, before: null, after: null, ...e })) };
  }
  if (data.schemaVersion === 2) {
    // v3 adds track volume, volume over time and timed captions.
    const upgrade = (c: any) => (c.kind === "text" ? { words: null, highlight: null, ...c } : c.kind === "image" ? c : { volumePoints: [], ...c });
    data = { ...data, schemaVersion: 3, tracks: data.tracks.map((t: any) => ({ volume: 1, ...t, clips: t.clips.map(upgrade) })) };
  }
  if (data.schemaVersion === 3) {
    // v4 adds colour, effects, transitions, slow movement and more text animation.
    const picture = {
      grade: { exposure: 0, warmth: 0, tint: 0, contrast: 0, shadows: 0, highlights: 0, fade: 0, saturation: 0, lut: null, lutStrength: 1 },
      effects: { vignette: 0, grain: 0, blur: 0, glitch: 0, vhs: 0, flicker: 0, shake: 0 }, transition: null, motion: { type: "none", amount: 0.5 },
    };
    const text = { exit: "none", loop: "none", spacing: 0, accent: "none", accentColor: "#ffffff" };
    data = { ...data, schemaVersion: 4, tracks: data.tracks.map((t: any) => ({ ...t, clips: t.clips.map((c: any) => (c.kind === "audio" ? c : { ...(c.kind === "text" ? text : picture), ...c })) })) };
  }
  if (data.schemaVersion === 4) {
    // v5 adds movement points, locked clips and versions in other shapes.
    data = { ...data, schemaVersion: 5, shapes: [], tracks: data.tracks.map((t: any) => ({ ...t, clips: t.clips.map((c: any) => ({ locked: false, ...(c.kind === "audio" ? {} : { keys: [] }), ...c })) })) };
  }
  return Project.parse(data);
}

/** The track that holds captions; ordinary text goes elsewhere. */
export const CAPTIONS = "captions";

/** Volume of a clip `frame` frames after its start, before fades. */
export function volumeAt(c: Pick<AudioClip, "volume" | "volumePoints" | "sourceIn" | "speed">, frame: number): number {
  const p = c.volumePoints;
  if (!p.length) return c.volume;
  const at = c.sourceIn + frame * c.speed;
  const i = p.findIndex((x) => x.at > at);
  if (i === 0) return c.volume * p[0]!.level;
  if (i < 0) return c.volume * p.at(-1)!.level;
  const a = p[i - 1]!, b = p[i]!;
  return c.volume * (a.level + ((b.level - a.level) * (at - a.at)) / (b.at - a.at));
}

export const NO_GRADE: Grade = { exposure: 0, warmth: 0, tint: 0, contrast: 0, shadows: 0, highlights: 0, fade: 0, saturation: 0, lut: null, lutStrength: 1 };
export const NO_EFFECTS: Effects = { vignette: 0, grain: 0, blur: 0, glitch: 0, vhs: 0, flicker: 0, shake: 0 };
export const isPicture = (c: Clip): c is PictureClip => c.kind === "video" || c.kind === "image";

export const clipEnd = (c: { start: number; duration: number }) => c.start + c.duration;

export const projectDuration = (p: Project) =>
  p.tracks.reduce((max, t) => t.clips.reduce((m, c) => Math.max(m, clipEnd(c)), max), 0);

/** Muted tracks are silent; if any track is soloed, only soloed tracks are heard. */
export const isAudible = (p: Project, t: Track) =>
  !t.muted && (!p.tracks.some((x) => x.solo) || t.solo);

export function findClip(p: Project, clipId: string): { track: Track; clip: Clip } | null {
  for (const t of p.tracks) {
    const clip = t.clips.find((c) => c.id === clipId);
    if (clip) return { track: t, clip };
  }
  return null;
}
