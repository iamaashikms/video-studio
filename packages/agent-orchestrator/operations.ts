/**
 * What an AI may ask for. Times are seconds. `compile` turns each operation into
 * ordinary timeline commands, so an AI has no way to touch the project that the
 * user doesn't also have, and every change is validated and undoable.
 */
import { z } from "zod";
import { autoColourCommands, colourCommands, effectCommands, lookCommands, transitionCommands } from "../looks/commands.ts";
import { LOOK_IDS, TITLES, TITLE_IDS } from "../looks/presets.ts";
import { ACCENTS, CAPTIONS, DIRECTIONS, EASES, ENTRANCES, EXITS, LOOPS, MOTIONS, TRANSITIONS, clipEnd, findClip, newId, type Clip, type Project } from "../project-schema/index.ts";
import { captionCommands, restyleCommands, type Notes } from "../sound/captions.ts";
import { balanceCommands, syncCommands } from "../sound/mix.ts";
import { EditError, applyCommand, clipFromAsset, newTextClip, type AssetMap, type Command } from "../timeline-engine/index.ts";

const newClipId = z.string().describe("A new unique id you invent, letters, digits and dashes, so later operations can refer to it");
const Changes = z.strictObject({
  speed: z.number().describe("0.25 to 4. 0.5 is half speed; the clip gets longer to match"),
  volume: z.number().describe("0 to 1"),
  fadeInSeconds: z.number(), fadeOutSeconds: z.number(),
  x: z.number().describe("Offset from centre as a fraction of frame width; negative is left"),
  y: z.number().describe("Offset from centre as a fraction of frame height; negative is up"),
  scale: z.number().describe("1 is normal size"), rotation: z.number().describe("Degrees clockwise"),
  opacity: z.number().describe("0 to 1"),
  fit: z.enum(["cover", "contain"]).describe("cover fills the frame, contain shows the whole picture"),
  text: z.string(), font: z.string(), size: z.number().describe("Text size, 20 to 400, 90 is medium"),
  weight: z.number().describe("400 regular, 700 bold"), color: z.string().describe("#rrggbb"),
  align: z.enum(["left", "center", "right"]), background: z.string().nullable().describe("#rrggbb or null for none"),
  shadow: z.boolean(),
  animation: z.enum(ENTRANCES).describe("How text appears"), exit: z.enum(EXITS).describe("How text leaves"), loop: z.enum(LOOPS).describe("Movement of text while it shows"),
  spacing: z.number().describe("Space between letters, -0.1 to 1; 0 normal, 0.25 wide"),
  accent: z.enum(ACCENTS).describe("Drawn line under, bar beside or frame around the text"), accentColor: z.string(),
  motion: z.enum(MOTIONS).describe("Slow camera-like move over a whole video clip or photo"), motionAmount: z.number().describe("0 to 1, 0.5 is normal"),
}).partial();

const which = z.array(z.string()).nullable().describe("Video clips and photos to change; null for all on the main video track");
const amount = z.number().describe("-1 to 1; 0 is unchanged, 0.1 to 0.3 is subtle"), strength = z.number().describe("0 to 1; 0 is off");
export const Operation = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("change_clip"), clipId: z.string(), changes: Changes }),
  z.strictObject({ op: z.literal("set_length"), clipId: z.string(), seconds: z.number(), keep: z.enum(["start", "end"]).describe("Which end of the clip to keep; the other end is trimmed or extended") }),
  z.strictObject({ op: z.literal("move"), clipId: z.string(), start: z.number(), trackId: z.string().nullable().describe("null keeps the same track") }).describe("Only for tracks that are not end-to-end"),
  z.strictObject({ op: z.literal("reorder"), clipId: z.string(), position: z.enum(["before", "after"]), otherClipId: z.string() }).describe("Change the order of clips on the same track"),
  z.strictObject({ op: z.literal("split"), clipId: z.string(), at: z.number().describe("Timeline seconds"), newClipId }),
  z.strictObject({ op: z.literal("cut_range"), trackId: z.string(), from: z.number(), to: z.number() }).describe("Remove everything on one track between two timeline times"),
  z.strictObject({ op: z.literal("delete"), clipId: z.string() }),
  z.strictObject({ op: z.literal("duplicate"), clipId: z.string(), newClipId }),
  z.strictObject({ op: z.literal("add_text"), newClipId, text: z.string(), start: z.number(), seconds: z.number(), style: z.enum(TITLE_IDS).describe("A ready-made design to start from; plain for none"), changes: Changes }),
  z.strictObject({ op: z.literal("set_transition"), clipIds: which, type: z.enum(TRANSITIONS).nullable().describe("null makes a straight cut. fade: crossfade; black and white: through that colour"), seconds: z.number().describe("0.3 to 1 is usual"), direction: z.enum(DIRECTIONS).describe("Where slide, push and wipe move to; left if it doesn't matter") }).describe("How clips take over from the clip before them. Put it on the second clip of a pair. No timing changes"),
  z.strictObject({ op: z.literal("set_look"), clipIds: which, look: z.enum(LOOK_IDS) }).describe("Apply a ready-made colour look, replacing the clips' colour settings and effects"),
  z.strictObject({ op: z.literal("change_colour"), clipIds: which, changes: z.strictObject({ exposure: amount, warmth: amount.describe("Negative is colder and bluer"), tint: amount.describe("Negative is greener, positive more pink"), contrast: amount, shadows: amount, highlights: amount, fade: strength.describe("Lifts black to grey"), saturation: amount.describe("-1 is black and white"), lut: z.string().nullable().describe("Id of one of the listed LUTs"), lutStrength: strength }).partial() }),
  z.strictObject({ op: z.literal("change_effects"), clipIds: which, changes: z.strictObject({ vignette: strength, grain: strength, blur: strength, glitch: strength, vhs: strength, flicker: strength, shake: strength }).partial() }),
  z.strictObject({ op: z.literal("auto_colour"), clipIds: which, matchClipId: z.string().nullable().describe("Make the others look like this clip; null corrects each on its own") }).describe("Measure and gently correct brightness, contrast and colour cast"),
  z.strictObject({ op: z.literal("add_media"), newClipId, assetId: z.string(), trackId: z.string(), start: z.number().nullable().describe("null adds it after the last clip on the track. On an end-to-end track, a time between two clips puts it there"),
    from: z.number().nullable(), to: z.number().nullable().describe("The part of the file to use, in seconds inside the file; null for both uses all of it. For a photo, to - from is how long it shows") }),
  z.strictObject({ op: z.literal("set_track"), trackId: z.string(), changes: z.strictObject({ muted: z.boolean(), solo: z.boolean(), hidden: z.boolean(), volume: z.number().describe("0 to 1, for the whole track") }).partial() }),
  z.strictObject({ op: z.literal("make_captions"), style: z.enum(["clean", "highlight", "box", "word"]).describe("clean: white with shadow; highlight: the word being said lights up; box: on a black box; word: one big word at a time") }).describe("Write captions for everything said in the video, replacing any captions there are"),
  z.strictObject({ op: z.literal("style_captions"), changes: z.strictObject({ size: z.number(), color: z.string(), highlight: z.string().nullable().describe("Colour of the word being said, or null"), background: z.string().nullable(), shadow: z.boolean(), weight: z.number(), font: z.string(), y: z.number() }).partial() }).describe("Change the look of all captions at once"),
  z.strictObject({ op: z.literal("match_beat"), every: z.enum(["1", "2", "4"]).describe("Cut on every beat, every second, or only the strong ones (every fourth)"), clipIds: z.array(z.string()).nullable().describe("Only the ends of these main video clips; null for all") }).describe("Move the cuts of the main video to the beat of the music. Titles and effects move along"),
  z.strictObject({ op: z.literal("balance_sound"), lower: z.enum(["light", "normal", "strong"]).describe("How much music drops while someone talks") }).describe("Even out voices, put music under them, and lower it while someone talks"),
  z.strictObject({ op: z.literal("volume_over_time"), clipId: z.string(), points: z.array(z.strictObject({ at: z.number().describe("Timeline seconds"), level: z.number().describe("0 to 1, multiplied with the clip's volume") })).describe("Volume moves in a straight line between points. Empty makes it steady again") }),
  z.strictObject({ op: z.literal("animate"), clipId: z.string(), points: z.array(z.strictObject({
    at: z.number().describe("Timeline seconds, inside the clip"), x: z.number().describe("On top of the clip's own place, as a fraction of frame width; 0 is its normal place, negative is left"), y: z.number().describe("The same for height; negative is up"),
    scale: z.number().describe("Times the clip's own size; 1 is its normal size"), rotation: z.number().describe("Degrees clockwise on top of its own"), opacity: z.number().describe("0 to 1"),
    ease: z.enum(EASES).describe("How it gets from this point to the next; smooth is usual, jump is an instant change"),
  })).describe("Two or more points; the clip glides between them and rests before the first and after the last. Empty makes it stand still. Replaces any movement it has") }).describe("Move, zoom, turn or fade a clip, photo or text over time"),
  z.strictObject({ op: z.literal("set_shape"), width: z.number(), height: z.number() }),
]);
export type Operation = z.infer<typeof Operation>;

export type Lut = { id: string; name: string };
export const needsColour = (ops: Operation[]) => ops.some((o) => o.op === "auto_colour");

const tidy = (n: number) => Math.round(n * 10) / 10;

/** These need to know what is said or played in the clips. */
export const needsListening = (ops: Operation[]): "words" | "sound" | null =>
  ops.some((o) => o.op === "make_captions" || o.op === "balance_sound") ? "words" : ops.some((o) => o.op === "match_beat") ? "sound" : null;

/** Runs the operations in order on a copy. Throws an EditError naming the first one that can't be done. */
export function compile(project: Project, operations: Operation[], assets: AssetMap, notes: Notes = new Map(), luts: Lut[] = []): { commands: Command[]; result: Project } {
  const commands: Command[] = [];
  let p = project;
  const f = (seconds: number) => Math.round(seconds * p.fps);
  const does = (c: Command) => { p = applyCommand(p, c, assets); commands.push(c); };
  const need = (id: string) => { const x = findClip(p, id); if (!x) throw new EditError(`There is no clip with id "${id}".`); return x; };
  const needTrack = (id: string) => { const t = p.tracks.find((x) => x.id === id); if (!t) throw new EditError(`There is no track with id "${id}".`); return t; };
  const toPatch = ({ fadeInSeconds, fadeOutSeconds, motion, motionAmount, ...rest }: z.infer<typeof Changes>) => ({
    ...rest, ...(motion !== undefined || motionAmount !== undefined ? { motion: { ...(motion !== undefined ? { type: motion } : {}), ...(motionAmount !== undefined ? { amount: motionAmount } : {}) } } : {}), ...(fadeInSeconds !== undefined ? { fadeIn: f(fadeInSeconds) } : {}), ...(fadeOutSeconds !== undefined ? { fadeOut: f(fadeOutSeconds) } : {}),
  });
  const patchClip = (clip: Clip, changes: z.infer<typeof Changes>) => {
    const patch = toPatch(changes);
    if (!Object.keys(patch).length) return;
    for (const k of Object.keys(patch)) if (!(k in clip)) throw new EditError(`"${clip.name}" is a ${clip.kind} clip, which has no "${k}".`);
    does({ type: "updateClip", clipId: clip.id, patch });
  };

  operations.forEach((o, i) => {
    try {
      switch (o.op) {
        case "change_clip": patchClip(need(o.clipId).clip, o.changes); break;
        case "set_length": {
          const { clip, track } = need(o.clipId), want = f(o.seconds);
          if (want < 1) throw new EditError("A clip can't be that short.");
          does({ type: "trimClip", clipId: clip.id, edge: o.keep === "start" ? "end" : "start", to: o.keep === "start" ? clip.start + want : clipEnd(clip) - want });
          const got = need(clip.id).clip.duration;
          if (Math.abs(got - want) > 1) throw new EditError(`"${clip.name}" can only be ${tidy(got / p.fps)}s long this way, not ${tidy(o.seconds)}s: ${track.autoCloseGaps ? "there is no more footage" : "there is no more footage, or another clip is in the way"}.`);
          break;
        }
        case "move": {
          const { track, clip } = need(o.clipId), target = needTrack(o.trackId ?? track.id);
          if (target.autoCloseGaps && target.id === track.id) throw new EditError(`Clips on "${track.name}" sit end to end. Use reorder.`);
          if (o.start < 0) throw new EditError("A clip can't start before the video does.");
          does({ type: "moveClip", clipId: clip.id, trackId: target.id, start: f(o.start) });
          break;
        }
        case "reorder": {
          const { track, clip } = need(o.clipId), other = need(o.otherClipId);
          if (other.track.id !== track.id || other.clip.id === clip.id) throw new EditError("Both clips must be different and on the same track.");
          does({ type: "moveClip", clipId: clip.id, trackId: track.id, start: o.position === "before" ? other.clip.start : clipEnd(other.clip) - 1 });
          const order = needTrack(track.id).clips.map((c) => c.id), gap = order.indexOf(clip.id) - order.indexOf(other.clip.id);
          if (gap !== (o.position === "before" ? -1 : 1)) throw new EditError("That order couldn't be made.");
          break;
        }
        case "split": does({ type: "splitClip", clipId: need(o.clipId).clip.id, at: f(o.at), newId: o.newClipId }); break;
        case "cut_range": {
          const t = needTrack(o.trackId), from = f(Math.max(0, o.from)), to = f(o.to);
          const hit = t.clips.filter((c) => c.start < to && clipEnd(c) > from);
          if (to <= from || !hit.length) throw new EditError("There is nothing in that part of the track.");
          // Last to first, so closing gaps doesn't move the clips still to be cut.
          for (const c of hit.reverse()) {
            let id = c.id;
            if (clipEnd(c) > to) does({ type: "splitClip", clipId: id, at: to, newId: newId("clip") });
            if (c.start < from) { const middle = newId("clip"); does({ type: "splitClip", clipId: id, at: from, newId: middle }); id = middle; }
            does({ type: "deleteClip", clipId: id });
          }
          break;
        }
        case "delete": does({ type: "deleteClip", clipId: need(o.clipId).clip.id }); break;
        case "duplicate": does({ type: "duplicateClip", clipId: need(o.clipId).clip.id, newId: o.newClipId }); break;
        case "add_text": {
          const t = p.tracks.find((x) => x.type === "text" && x.id !== CAPTIONS && !x.locked);
          if (!t) throw new EditError("There is no unlocked text track.");
          const start = f(o.start), duration = f(o.seconds);
          if (t.clips.some((c) => c.start < start + duration && clipEnd(c) > start)) throw new EditError(`"${t.name}" already has text between ${tidy(o.start)}s and ${tidy(o.start + o.seconds)}s.`);
          does({ type: "addClip", trackId: t.id, clip: { ...newTextClip(start, p.fps), ...TITLES[o.style].style, ...toPatch(o.changes), id: o.newClipId, text: o.text, duration } as Clip });
          break;
        }
        case "add_media": {
          const a = assets[o.assetId], t = needTrack(o.trackId);
          if (!a || a.status !== "ready" || a.removed) throw new EditError(`There is no usable media with id "${o.assetId}".`);
          const start = o.start === null ? Math.max(0, ...t.clips.map(clipEnd)) : f(o.start);
          const clip = { ...clipFromAsset(a, start, p.fps), id: o.newClipId };
          if (o.from !== null || o.to !== null) {
            const from = o.from ?? 0, to = o.to ?? a.duration ?? from + clip.duration / p.fps;
            if (from < 0 || to <= from || (a.duration && to > a.duration + 0.05)) throw new EditError(`"${a.name}" ${a.duration ? `is ${tidy(a.duration)}s long, so` : "can't be used from"} ${tidy(from)}s to ${tidy(to)}s${a.duration ? " can't be used" : ""}.`);
            clip.duration = Math.max(1, f(to - from));
            if ("sourceIn" in clip) { clip.sourceIn = Math.min(from * p.fps, Math.max(0, a.duration! * p.fps - 1)); clip.duration = Math.max(1, Math.min(clip.duration, Math.floor(a.duration! * p.fps - clip.sourceIn + 1e-6))); }
          }
          does({ type: "addClip", trackId: t.id, clip });
          break;
        }
        case "set_track": needTrack(o.trackId); does({ type: "updateTrack", trackId: o.trackId, patch: o.changes }); break;
        case "set_transition": transitionCommands(p, o.clipIds, o.type && { type: o.type, seconds: o.seconds, direction: o.direction }).forEach(does); break;
        case "set_look": lookCommands(p, o.clipIds, o.look).forEach(does); break;
        case "change_colour": {
          const { lut } = o.changes;
          if (lut && !luts.some((l) => l.id === lut)) throw new EditError(`There is no LUT with id "${lut}".`);
          colourCommands(p, o.clipIds, o.changes).forEach(does);
          break;
        }
        case "change_effects": effectCommands(p, o.clipIds, o.changes).forEach(does); break;
        case "auto_colour": autoColourCommands(p, notes, o.clipIds, o.matchClipId).forEach(does); break;
        case "make_captions": captionCommands(p, notes, o.style).forEach(does); break;
        case "style_captions": restyleCommands(p, o.changes).forEach(does); break;
        case "match_beat": syncCommands(p, notes, assets, Number(o.every), o.clipIds ?? undefined).forEach(does); break;
        case "balance_sound": balanceCommands(p, notes, assets, o.lower).forEach(does); break;
        case "volume_over_time": {
          const { clip } = need(o.clipId);
          if (!("sourceIn" in clip)) throw new EditError(`"${clip.name}" has no sound.`);
          const points = o.points.map((x) => ({ at: Math.max(0, clip.sourceIn + (x.at * p.fps - clip.start) * clip.speed), level: x.level })).sort((a, b) => a.at - b.at).filter((x, i, l) => i === 0 || x.at > l[i - 1]!.at);
          does({ type: "updateClip", clipId: clip.id, patch: { volumePoints: points } });
          break;
        }
        case "animate": {
          const { clip } = need(o.clipId);
          if (clip.kind === "audio") throw new EditError(`"${clip.name}" is sound, so it can't move.`);
          const out = o.points.find((x) => f(x.at) < clip.start - 1 || f(x.at) > clipEnd(clip) + 1);
          if (out) throw new EditError(`${tidy(out.at)}s is outside "${clip.name}", which runs from ${tidy(clip.start / p.fps)}s to ${tidy(clipEnd(clip) / p.fps)}s.`);
          does({ type: "updateClip", clipId: clip.id, patch: { keys: o.points.map(({ at, ...k }) => ({ ...k, at: Math.max(0, Math.min(clip.duration - 1, f(at) - clip.start)) })) } });
          break;
        }
        case "set_shape": does({ type: "updateProject", patch: { width: o.width, height: o.height } }); break;
      }
    } catch (e) {
      const message = e instanceof EditError ? e.message : e instanceof z.ZodError ? "a value in it isn't allowed" : null;
      if (message === null) throw e;
      throw new EditError(`Step ${i + 1} (${o.op.replaceAll("_", " ")}): ${message}`);
    }
  });
  return { commands, result: p };
}
