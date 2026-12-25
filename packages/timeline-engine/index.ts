/**
 * Every edit, whether from the mouse or (later) an AI agent, is one of these
 * commands. `applyCommand` never changes its input: it returns a new, validated
 * project or throws an EditError with a message that can be shown to the user.
 */
import { z } from "zod";
import {
  CAPTIONS, Clip, Framing, Project, Shape, Track, clipEnd, findClip, isPicture, NO_EFFECTS, NO_GRADE, newId,
  type Asset, type LogEntry, type TextClip, type Transition,
} from "../project-schema/index.ts";
import { shiftKeys, stretchKeys, tidyKeys } from "../project-schema/pose.ts";
import { followClips } from "./shapes.ts";

export class EditError extends Error {}

const patch = z.record(z.string(), z.unknown());

export const Command = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("addClip"), trackId: z.string(), clip: Clip }),
  z.strictObject({ type: z.literal("moveClip"), clipId: z.string(), trackId: z.string(), start: z.number() }),
  z.strictObject({ type: z.literal("trimClip"), clipId: z.string(), edge: z.enum(["start", "end"]), to: z.number() }),
  z.strictObject({ type: z.literal("splitClip"), clipId: z.string(), at: z.number().int(), newId: z.string().optional() }),
  z.strictObject({ type: z.literal("deleteClip"), clipId: z.string() }),
  z.strictObject({ type: z.literal("duplicateClip"), clipId: z.string(), newId: z.string().optional() }),
  z.strictObject({ type: z.literal("updateClip"), clipId: z.string(), patch }),
  z.strictObject({ type: z.literal("updateTrack"), trackId: z.string(), patch }),
  z.strictObject({ type: z.literal("addTrack"), trackType: z.enum(["video", "audio", "text"]), name: z.string(), newId: z.string().optional() }),
  z.strictObject({ type: z.literal("deleteTrack"), trackId: z.string() }),
  z.strictObject({ type: z.literal("updateProject"), patch }),
  /** Replaces everything on a track at once, such as a whole set of captions. */
  z.strictObject({ type: z.literal("setClips"), trackId: z.string(), clips: z.array(Clip), label: z.string().max(200) }),
  z.strictObject({ type: z.literal("addShape"), shape: Shape }),
  z.strictObject({ type: z.literal("updateShape"), shapeId: z.string(), patch: Shape.pick({ name: true, width: true, height: true }).partial() }),
  z.strictObject({ type: z.literal("deleteShape"), shapeId: z.string() }),
  /** Framing of one clip in one shape only; null goes back to following the main shape. For a caption it counts for all captions. */
  z.strictObject({ type: z.literal("frameClip"), shapeId: z.string(), clipId: z.string(), patch: Framing.nullable() }),
  /** Puts a whole other timeline in place, such as a saved version or a filled-in template. */
  z.strictObject({ type: z.literal("replaceTimeline"), tracks: z.array(Track), shapes: z.array(Shape), width: z.number(), height: z.number(), brief: z.string().optional(), label: z.string().max(200) }),
]);
export type Command = z.infer<typeof Command>;
export type AssetMap = Record<string, Asset | undefined>;

const byStart = (a: Clip, b: Clip) => a.start - b.start;
const accepts = (t: Track, c: Clip) =>
  t.type === "video" ? c.kind === "video" || c.kind === "image" : t.type === c.kind;

/** How many source frames exist for a clip, or Infinity for stills and text. */
function sourceLength(c: Clip, p: Project, assets: AssetMap) {
  if (c.kind === "text" || c.kind === "image") return Infinity;
  const seconds = assets[c.assetId]?.duration;
  return seconds == null ? Infinity : seconds * p.fps;
}

/** Restores the track rules: sorted, never overlapping, and gapless if asked. */
function settle(t: Track): Track {
  let end = 0;
  const clips = [...t.clips].sort(byStart).map((c) => {
    const start = t.autoCloseGaps ? end : Math.max(c.start, end);
    end = start + c.duration;
    return start === c.start ? c : { ...c, start };
  });
  return { ...t, clips };
}

/** Drops a clip in; if it lands on another clip, it goes before or after it. */
function insert(t: Track, clip: Clip): Track {
  const others = [...t.clips].sort(byStart);
  let start = Math.max(0, Math.round(clip.start));
  const hit = others.find((c) => start < clipEnd(c) && start + clip.duration > c.start);
  let index = others.findIndex((c) => c.start >= start);
  if (index < 0) index = others.length;
  if (hit) {
    const at = others.indexOf(hit);
    // The dropped clip's leading edge decides, except when it hangs in from the left.
    const before = start < hit.start + hit.duration / 2;
    const roomBefore = at === 0 ? 0 : clipEnd(others[at - 1]!);
    index = before ? at : at + 1;
    start = before
      ? t.autoCloseGaps ? hit.start : Math.min(hit.start, Math.max(roomBefore, start))
      : clipEnd(hit);
  }
  const placed = { ...clip, start };
  const list = [...others.slice(0, index), placed, ...others.slice(index)];
  let end = 0;
  return {
    ...t,
    clips: list.map((c) => {
      const s = t.autoCloseGaps ? end : Math.max(c.start, end);
      end = s + c.duration;
      return s === c.start ? c : { ...c, start: s };
    }),
  };
}

const clampFades = <C extends Clip>(clip: C): C => {
  const c = "transition" in clip && clip.transition && clip.transition.length > clip.duration ? { ...clip, transition: { ...clip.transition, length: clip.duration } } : clip;
  const fadeIn = Math.min(c.fadeIn, c.duration);
  const fadeOut = Math.min(c.fadeOut, c.duration - fadeIn);
  return fadeIn === c.fadeIn && fadeOut === c.fadeOut ? c : { ...c, fadeIn, fadeOut };
};

type Word = NonNullable<TextClip["words"]>[number];
/** Keeps word timing usable after the words were edited: same number of words keep their times, otherwise the time is shared out. */
function retime(words: Word[], text: string): Word[] {
  const next = text.split(/\s+/).filter(Boolean);
  if (next.length === words.length) return next.map((t, i) => ({ ...words[i]!, text: t }));
  const from = words[0]?.from ?? 0, span = (words.at(-1)?.to ?? 0) - from, letters = next.reduce((n, t) => n + t.length + 1, 0);
  let done = 0;
  return next.map((t) => { const a = done; done += t.length + 1; return { text: t, from: Math.round(from + (span * a) / letters), to: Math.round(from + (span * done) / letters) }; });
}
const shiftWords = (words: Word[], by: number, length: number) => words.map((w) => ({ ...w, from: Math.min(length, Math.max(0, w.from + by)), to: Math.min(length, Math.max(0, w.to + by)) }));

export function applyCommand(project: Project, input: Command, assets: AssetMap): Project {
  const cmd = Command.parse(input);
  const setTrack = (trackId: string, fn: (t: Track) => Track): Project => ({
    ...project, tracks: project.tracks.map((t) => (t.id === trackId ? fn(t) : t)),
  });
  const getTrack = (trackId: string) => {
    const t = project.tracks.find((x) => x.id === trackId);
    if (!t) throw new EditError("That track no longer exists.");
    return t;
  };
  const editable = (t: Track) => {
    if (t.locked) throw new EditError(`"${t.name}" is locked. Unlock the track to change it.`);
    return t;
  };
  const free = (c: Clip) => { if (c.locked) throw new EditError(`"${c.kind === "text" ? c.text.slice(0, 40) : c.name}" is locked. Unlock the clip to change it.`); };
  const getClip = (clipId: string, unlocking = false) => {
    const found = findClip(project, clipId);
    if (!found) throw new EditError("That clip no longer exists.");
    editable(found.track);
    if (!unlocking) free(found.clip);
    return found;
  };
  const getShape = (shapeId: string) => {
    const s = project.shapes.find((x) => x.id === shapeId);
    if (!s) throw new EditError("That version no longer exists.");
    return s;
  };
  const setShape = (next: Shape): Project => ({ ...project, shapes: project.shapes.map((s) => (s.id === next.id ? next : s)) });
  const replace = (t: Track, next: Clip) =>
    setTrack(t.id, (x) => settle({ ...x, clips: x.clips.map((c) => (c.id === next.id ? clampFades(next) : c)) }));

  let next: Project;
  /** New clip ids and the clip each was copied from, and how movement points shifted; other shapes follow both. */
  const copies: Record<string, string> = {}, moved: Record<string, (keys: any[]) => any[]> = {};
  switch (cmd.type) {
    case "addClip": {
      const t = editable(getTrack(cmd.trackId));
      if (!accepts(t, cmd.clip)) throw new EditError(`"${t.name}" can't hold ${cmd.clip.kind} clips.`);
      if (findClip(project, cmd.clip.id)) throw new EditError("That clip is already on the timeline.");
      next = setTrack(t.id, (x) => insert(x, clampFades(cmd.clip)));
      break;
    }
    case "moveClip": {
      const { track: from, clip } = getClip(cmd.clipId);
      const to = editable(getTrack(cmd.trackId));
      if (!accepts(to, clip)) throw new EditError(`"${to.name}" can't hold ${clip.kind} clips.`);
      const moved = { ...clip, start: Math.max(0, Math.round(cmd.start)) };
      next = {
        ...project,
        tracks: project.tracks.map((t) => {
          if (t.id !== from.id && t.id !== to.id) return t;
          // Not settled yet on the target, so drop positions match what the user saw.
          const without = { ...t, clips: t.clips.filter((c) => c.id !== clip.id) };
          return t.id === to.id ? insert(without, moved) : settle(without);
        }),
      };
      break;
    }
    case "trimClip": {
      const { track: t, clip } = getClip(cmd.clipId);
      const speed = "speed" in clip ? clip.speed : 1;
      const sourceIn = "sourceIn" in clip ? clip.sourceIn : 0;
      const to = Math.round(cmd.to);
      if (cmd.edge === "end") {
        const available = Math.max(1, Math.floor((sourceLength(clip, project, assets) - sourceIn) / speed + 1e-6));
        const nextClip = t.clips.filter((c) => c.start >= clipEnd(clip)).sort(byStart)[0];
        const room = t.autoCloseGaps || !nextClip ? Infinity : nextClip.start - clip.start;
        next = replace(t, { ...clip, duration: Math.max(1, Math.min(to - clip.start, available, room)) });
      } else {
        const previous = t.clips.filter((c) => c.id !== clip.id && clipEnd(c) <= clip.start).sort(byStart).at(-1);
        const earliestSource = "sourceIn" in clip ? clip.start - Math.floor(sourceIn / speed + 1e-6) : -Infinity;
        const wall = t.autoCloseGaps ? -Infinity : previous ? clipEnd(previous) : 0;
        const start = Math.min(clipEnd(clip) - 1, Math.max(to, earliestSource, wall));
        const delta = start - clip.start;
        const trimmed = {
          ...clip, duration: clip.duration - delta,
          // On a gapless track the clip stays put and later clips close up.
          start: t.autoCloseGaps ? clip.start : start,
          ...("sourceIn" in clip ? { sourceIn: Math.max(0, sourceIn + delta * speed) } : {}),
          ...(clip.kind === "text" && clip.words ? { words: shiftWords(clip.words, -delta, clip.duration - delta) } : {}),
          ...("keys" in clip ? { keys: shiftKeys(clip.keys, -delta) } : {}),
        } as Clip;
        moved[clip.id] = (k) => shiftKeys(k, -delta);
        next = replace(t, trimmed);
      }
      break;
    }
    case "splitClip": {
      const { track: t, clip } = getClip(cmd.clipId);
      const offset = cmd.at - clip.start;
      if (offset < 1 || offset >= clip.duration) throw new EditError("Move the playhead over the clip to split it.");
      const left = clampFades({ ...clip, duration: offset, fadeOut: 0 });
      const right = clampFades({
        ...clip, id: cmd.newId ?? newId("clip"), start: cmd.at, duration: clip.duration - offset, fadeIn: 0,
        ...(isPicture(clip) ? { transition: null } : {}),
        ...("sourceIn" in clip ? { sourceIn: clip.sourceIn + offset * clip.speed } : {}),
        ...("keys" in clip ? { keys: shiftKeys(clip.keys, -offset) } : {}),
      } as Clip);
      copies[right.id] = clip.id; moved[right.id] = (k) => shiftKeys(k, -offset);
      if (left.kind === "text" && right.kind === "text" && left.words) {
        const first = left.words.filter((w) => (w.from + w.to) / 2 < offset), rest = left.words.slice(first.length);
        if (first.length && rest.length) {
          Object.assign(left, { text: first.map((w) => w.text).join(" "), words: shiftWords(first, 0, left.duration) });
          Object.assign(right, { text: rest.map((w) => w.text).join(" "), words: shiftWords(rest, -offset, right.duration) });
        } else { left.words = shiftWords(left.words, 0, left.duration); right.words = shiftWords(right.words!, -offset, right.duration); }
      }
      next = setTrack(t.id, (x) => ({ ...x, clips: x.clips.flatMap((c) => (c.id === clip.id ? [left, right] : [c])) }));
      break;
    }
    case "deleteClip": {
      const { track: t, clip } = getClip(cmd.clipId);
      next = setTrack(t.id, (x) => settle({ ...x, clips: x.clips.filter((c) => c.id !== clip.id) }));
      break;
    }
    case "duplicateClip": {
      const { track: t, clip } = getClip(cmd.clipId);
      const copy = { ...clip, id: cmd.newId ?? newId("clip"), start: clipEnd(clip), ...(isPicture(clip) ? { transition: null } : {}) };
      copies[copy.id] = clip.id;
      const at = t.clips.findIndex((c) => c.id === clip.id);
      next = setTrack(t.id, (x) => settle({ ...x, clips: [...x.clips.slice(0, at + 1), copy, ...x.clips.slice(at + 1)] }));
      break;
    }
    case "updateClip": {
      const { track: t, clip } = getClip(cmd.clipId, Object.keys(cmd.patch).join() === "locked");
      for (const key of ["id", "kind", "start", "duration", "sourceIn", "assetId", "words"])
        if (key in cmd.patch) throw new EditError(`"${key}" can't be changed directly.`);
      const updated = { ...clip, ...cmd.patch } as Clip;
      if ("keys" in cmd.patch && Array.isArray(cmd.patch.keys)) Object.assign(updated, { keys: tidyKeys(cmd.patch.keys) });
      // One slider at a time, without having to repeat the others.
      if (isPicture(clip) && isPicture(updated))
        for (const k of ["grade", "effects", "motion"] as const) if (k in cmd.patch) Object.assign(updated, { [k]: { ...clip[k], ...(cmd.patch[k] as object) } });
      if ("speed" in clip && "speed" in updated && updated.speed !== clip.speed) {
        if (!(updated.speed >= 0.25 && updated.speed <= 4)) throw new EditError("Speed must be between 0.25x and 4x.");
        // Same piece of footage, played faster or slower.
        const wanted = Math.min(clip.duration * clip.speed, sourceLength(clip, project, assets) - clip.sourceIn);
        updated.duration = Math.max(1, Math.floor(wanted / updated.speed + 1e-6));
        const by = clip.speed / updated.speed;
        if ("keys" in updated && !("keys" in cmd.patch)) updated.keys = stretchKeys(updated.keys, by);
        moved[clip.id] = (k) => stretchKeys(k, by);
      }
      if (updated.kind === "text" && clip.kind === "text" && clip.words && updated.text !== clip.text) updated.words = retime(clip.words, updated.text);
      // Text and stills keep fades within their length too.
      next = replace(t, updated);
      break;
    }
    case "updateTrack": {
      const t = getTrack(cmd.trackId);
      for (const key of Object.keys(cmd.patch))
        if (!["name", "autoCloseGaps", "volume", "muted", "solo", "hidden", "locked"].includes(key)) throw new EditError(`"${key}" can't be changed on a track.`);
      if ("autoCloseGaps" in cmd.patch) editable(t);
      next = setTrack(t.id, (x) => settle({ ...x, ...cmd.patch }));
      break;
    }
    case "addTrack": {
      const added: Track = {
        id: cmd.newId ?? newId("track"), name: cmd.name, type: cmd.trackType, autoCloseGaps: false,
        volume: 1, muted: false, solo: false, hidden: false, locked: false, clips: [],
      };
      // Pictures and text go in front; sound goes at the bottom of the list.
      next = { ...project, tracks: cmd.trackType === "audio" ? [...project.tracks, added] : [added, ...project.tracks] };
      break;
    }
    case "deleteTrack": {
      const t = editable(getTrack(cmd.trackId));
      if (t.id === "main") throw new EditError("The main video track can't be deleted.");
      t.clips.forEach(free);
      next = { ...project, tracks: project.tracks.filter((x) => x.id !== t.id) };
      break;
    }
    case "setClips": {
      const t = editable(getTrack(cmd.trackId));
      const taken = new Set(project.tracks.filter((x) => x.id !== t.id).flatMap((x) => x.clips.map((c) => c.id)));
      for (const c of cmd.clips) {
        if (!accepts(t, c)) throw new EditError(`"${t.name}" can't hold ${c.kind} clips.`);
        if (taken.has(c.id)) throw new EditError("That clip is already on the timeline.");
        taken.add(c.id);
      }
      for (const c of t.clips) {
        const now = cmd.clips.find((x) => x.id === c.id);
        if (c.locked && JSON.stringify({ ...now, start: 0 }) !== JSON.stringify({ ...c, start: 0 })) free(c);
      }
      next = setTrack(t.id, (x) => settle({ ...x, clips: cmd.clips.map(clampFades) }));
      break;
    }
    case "updateProject": {
      for (const key of Object.keys(cmd.patch))
        if (!["name", "brief", "width", "height"].includes(key)) throw new EditError(`"${key}" can't be changed.`);
      next = { ...project, ...cmd.patch };
      break;
    }
    case "addShape": {
      if (project.shapes.some((s) => s.id === cmd.shape.id)) throw new EditError("That version already exists.");
      next = { ...project, shapes: [...project.shapes, cmd.shape] };
      break;
    }
    case "updateShape": next = setShape({ ...getShape(cmd.shapeId), ...cmd.patch }); break;
    case "deleteShape": { const s = getShape(cmd.shapeId); next = { ...project, shapes: project.shapes.filter((x) => x !== s) }; break; }
    case "frameClip": {
      const shape = getShape(cmd.shapeId), { track: t, clip } = getClip(cmd.clipId);
      if (clip.kind === "audio") throw new EditError(`"${clip.name}" has no picture to place.`);
      const patch = cmd.patch && { ...cmd.patch, ...(cmd.patch.keys ? { keys: tidyKeys(cmd.patch.keys) } : {}) };
      if (t.id === CAPTIONS) next = setShape({ ...shape, captions: patch ? { ...shape.captions, ...patch } : {} });
      else { const { [clip.id]: old, ...rest } = shape.clips; next = setShape({ ...shape, clips: patch ? { ...rest, [clip.id]: { ...old, ...patch } } : rest }); }
      break;
    }
    case "replaceTimeline": {
      if (!cmd.tracks.some((t) => t.id === "main")) throw new EditError("That timeline has no main video track.");
      const ids = cmd.tracks.flatMap((t) => [t.id, ...t.clips.map((c) => c.id)]);
      for (const t of cmd.tracks) for (const c of t.clips) if (!accepts(t, c)) throw new EditError(`"${t.name}" can't hold ${c.kind} clips.`);
      if (new Set(ids).size < ids.length) throw new EditError("That timeline contains the same clip twice.");
      next = { ...project, width: cmd.width, height: cmd.height, ...(cmd.brief === undefined ? {} : { brief: cmd.brief }), tracks: cmd.tracks.map((t) => settle({ ...t, clips: t.clips.map(clampFades) })), shapes: cmd.shapes };
      break;
    }
  }
  if (next.tracks !== project.tracks && next.shapes.length) next = { ...next, shapes: followClips(next.shapes, project, next, copies, (id, k) => moved[id]?.(k) ?? k) };
  const checked = Project.safeParse(next);
  if (!checked.success) throw new EditError(`That change isn't valid: ${checked.error.issues[0]?.message ?? "unknown problem"}`);
  return next;
}

export function describe(cmd: Command, before: Project): string {
  const name = "clipId" in cmd ? `"${findClip(before, cmd.clipId)?.clip.name ?? "clip"}"` : "";
  const trackName = "trackId" in cmd ? `"${before.tracks.find((t) => t.id === cmd.trackId)?.name ?? "track"}"` : "";
  switch (cmd.type) {
    case "addClip": return `Added "${cmd.clip.name}"`;
    case "moveClip": return `Moved ${name}`;
    case "trimClip": return `Trimmed ${name}`;
    case "splitClip": return `Split ${name}`;
    case "deleteClip": return `Deleted ${name}`;
    case "duplicateClip": return `Duplicated ${name}`;
    case "updateClip": return `Changed ${Object.keys(cmd.patch).join(", ")} of ${name}`;
    case "updateTrack": return `Changed track ${trackName}`;
    case "addTrack": return `Added track "${cmd.name}"`;
    case "deleteTrack": return `Deleted track ${trackName}`;
    case "setClips": case "replaceTimeline": return cmd.label;
    case "addShape": return `Added the version "${cmd.shape.name}"`;
    case "updateShape": return `Changed the version "${before.shapes.find((s) => s.id === cmd.shapeId)?.name ?? ""}"`;
    case "deleteShape": return `Deleted the version "${before.shapes.find((s) => s.id === cmd.shapeId)?.name ?? ""}"`;
    case "frameClip": return `Changed the framing of ${name} in "${before.shapes.find((s) => s.id === cmd.shapeId)?.name ?? ""}"`;
    case "updateProject": return "Changed project settings";
  }
}

/** Undo history. Projects share unchanged parts, so keeping many steps is cheap. */
export type History = { past: Project[]; present: Project; future: Project[]; mergeKey: string | null; mergedAt: number };

export const startHistory = (present: Project): History => ({ past: [], present, future: [], mergeKey: null, mergedAt: 0 });

export type Origin = { actor?: string; instruction?: string; reason?: string };

function record(before: Project, after: Project, cmd: Command, now: number, o: Origin) {
  const clipId = "clipId" in cmd ? cmd.clipId : cmd.type === "addClip" ? cmd.clip.id : null;
  const clip = (p: Project) => cmd.type === "frameClip" ? { id: cmd.clipId, ...(p.shapes.find((s) => s.id === cmd.shapeId)?.clips[cmd.clipId] ?? {}) } : clipId ? findClip(p, clipId)?.clip ?? null : null;
  return {
    id: newId("edit"), at: new Date(now).toISOString(), actor: o.actor ?? "You", label: describe(cmd, before), command: cmd,
    instruction: o.instruction ?? null, reason: o.reason ?? null, before: clip(before), after: clip(after),
  };
}

/** Repeated changes with the same mergeKey (dragging a slider) become one undo step. */
export function commit(h: History, cmd: Command, assets: AssetMap, opts: Origin & { mergeKey?: string; mergeWindow?: number; now?: number } = {}): History {
  const now = opts.now ?? Date.now();
  const applied = applyCommand(h.present, cmd, assets);
  const merge = !!opts.mergeKey && h.mergeKey === opts.mergeKey && now - h.mergedAt < (opts.mergeWindow ?? 1000) && h.past.length > 0;
  const entry: LogEntry = record(h.present, applied, cmd, now, opts);
  // A merged entry still remembers the state before the whole gesture.
  if (merge) entry.before = applied.editLog.at(-1)?.before ?? entry.before;
  const log = merge ? applied.editLog.slice(0, -1) : applied.editLog;
  return {
    past: merge ? h.past : [...h.past, h.present].slice(-300),
    present: { ...applied, editLog: [...log, entry].slice(-500) },
    future: [], mergeKey: opts.mergeKey ?? null, mergedAt: now,
  };
}

/** Several commands as one undo step. If any fails, none are applied. */
export function commitAll(h: History, cmds: Command[], assets: AssetMap, origin: Origin | /** One per command, when several agents worked together. */ Origin[]): History {
  if (!cmds.length) return h;
  const now = Date.now();
  let present = h.present;
  for (const [i, cmd] of cmds.entries()) {
    const applied = applyCommand(present, cmd, assets);
    present = { ...applied, editLog: [...present.editLog, record(present, applied, cmd, now, Array.isArray(origin) ? origin[i] ?? {} : origin)].slice(-500) };
  }
  return { past: [...h.past, h.present].slice(-300), present, future: [], mergeKey: null, mergedAt: 0 };
}

export const TRANSITION_NAMES: Record<Transition["type"], string> = { fade: "crossfade", black: "through black", white: "white flash", slide: "slide over", push: "push", wipe: "wipe", zoom: "zoom", blur: "blur", glitch: "glitch" };

/** Plain-language list of what differs between two projects. Measured, not claimed. */
export function compare(a: Project, b: Project): { clipId: string | null; text: string }[] {
  const sec = (f: number) => `${Math.round((f / a.fps) * 10) / 10}s`;
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const strengths = (v: Record<string, unknown>, names: Record<string, string>) =>
    Object.entries(v).filter(([k, n]) => (k === "lutStrength" ? v.lut && n !== 1 : !!n)).map(([k, n]) => (typeof n === "number" ? `${names[k] ?? k} ${pct(n)}` : names[k] ?? k)).join(", ") || "none";
  const show: Record<string, [string, (v: any) => string]> = {
    speed: ["speed", (v) => `${Math.round(v * 100) / 100}×`], duration: ["length", sec], volume: ["volume", pct], opacity: ["visibility", pct],
    scale: ["size", pct], x: ["left/right position", pct], y: ["up/down position", pct], rotation: ["rotation", (v) => `${v}°`],
    fadeIn: ["fade in", sec], fadeOut: ["fade out", sec], size: ["text size", String], text: ["text", (v) => `"${v}"`], font: ["font", String],
    weight: ["weight", (v) => (v >= 600 ? "bold" : "regular")], color: ["colour", String], background: ["background", (v) => v ?? "none"],
    shadow: ["shadow", (v) => (v ? "on" : "off")], align: ["alignment", String], animation: ["entrance", String], highlight: ["colour of the spoken word", (v) => v ?? "none"], volumePoints: ["volume over time", (v) => (v.length ? `${v.length} points` : "steady")], spacing: ["letter spacing", pct], exit: ["exit", String], loop: ["movement", String], accent: ["line or frame", String], accentColor: ["line colour", String],
    transition: ["transition", (v) => (v ? `${TRANSITION_NAMES[v.type as Transition["type"]]} (${sec(v.length)})` : "straight cut")],
    motion: ["camera move", (v) => (v.type === "none" ? "none" : `${v.type.replace("-", " ")} (${pct(v.amount)})`)],
    grade: ["colour", (v) => strengths(v, { exposure: "brightness", lut: "LUT", lutStrength: "LUT strength", fade: "faded blacks" })], effects: ["effects", (v) => strengths(v, {})], keys: ["movement", (v) => (v.length ? `${v.length} point${v.length > 1 ? "s" : ""}` : "none")], locked: ["lock", (v) => (v ? "on" : "off")], fit: ["framing", (v) => (v === "cover" ? "fill frame" : "show all")],
  };
  const title = (c: Clip) => (c.kind === "text" ? `Text "${c.text.slice(0, 40)}"` : c.name);
  const index = (p: Project) => new Map(p.tracks.flatMap((t) => t.clips.map((c, i) => [c.id, { t, c: c as any, i }] as const)));
  const [from, to] = [index(a), index(b)] as const, out: { clipId: string | null; text: string }[] = [];
  let shifted = 0;
  // Captions come by the dozen, so they are counted instead of listed.
  const captions = (p: Project) => new Map(p.tracks.find((t) => t.id === CAPTIONS)?.clips.map((c) => [c.id, c]) ?? []);
  const [was, are] = [captions(a), captions(b)], count = (n: number, what: string) => (n ? [`${n} ${what}`] : []);
  const together = [...was.keys(), ...are.keys()].filter((id) => was.get(id) !== are.get(id));
  if (new Set(together).size > 3) {
    const changed = [...are].filter(([id, c]) => was.has(id) && was.get(id) !== c).length;
    out.push({ clipId: null, text: `Captions: ${[...count([...are.keys()].filter((id) => !was.has(id)).length, "added"), ...count([...was.keys()].filter((id) => !are.has(id)).length, "removed"), ...count(changed, "changed")].join(", ")}` });
    for (const id of together) { from.delete(id); to.delete(id); }
  }
  for (const [id, { t, c }] of from) if (!to.has(id)) out.push({ clipId: null, text: `${title(c)}: removed from ${t.name} (${sec(c.start)} to ${sec(clipEnd(c))})` });
  for (const [id, { t, c }] of to) {
    const old = from.get(id);
    if (!old) { out.push({ clipId: id, text: `${title(c)}: added to ${t.name} at ${sec(c.start)}, ${sec(c.duration)} long` }); continue; }
    const parts = Object.entries(show).filter(([k]) => k in c && (typeof c[k] === "object" ? JSON.stringify(c[k]) !== JSON.stringify(old.c[k]) : c[k] !== old.c[k])).map(([k, [name, f]]) => `${name} ${f(old.c[k])} → ${f(c[k])}`);
    if (t.id !== old.t.id) parts.push(`moved to ${t.name}`);
    const order = (p: Map<string, any>, track: Track) => track.clips.filter((x) => p.has(x.id) && findClip(a, x.id)?.track.id === findClip(b, x.id)?.track.id).map((x) => x.id);
    const reordered = t.id === old.t.id && order(from, t).indexOf(id) !== order(to, old.t).indexOf(id);
    if (reordered || (c.start !== old.c.start && !t.autoCloseGaps)) parts.push(`starts at ${sec(old.c.start)} → ${sec(c.start)}`);
    else if (c.start !== old.c.start) shifted++;
    if (parts.length) out.push({ clipId: id, text: `${title(old.c)}: ${parts.join(", ")}` });
  }
  for (const t of b.tracks) {
    const old = a.tracks.find((x) => x.id === t.id);
    if (!old) { out.push({ clipId: null, text: `Track ${t.name}: added` }); continue; }
    const flags = ([["muted", "muted", "unmuted"], ["solo", "heard alone", "no longer heard alone"], ["hidden", "hidden", "shown"]] as const).filter(([k]) => old[k] !== t[k]).map(([k, on, off]): string => (t[k] ? on : off));
    if (old.volume !== t.volume) flags.push(`volume ${Math.round(old.volume * 100)}% → ${Math.round(t.volume * 100)}%`);
    if (flags.length) out.push({ clipId: null, text: `Track ${t.name}: ${flags.join(", ")}` });
  }
  if (a.width !== b.width || a.height !== b.height) out.push({ clipId: null, text: `Video shape: ${a.width} × ${a.height} → ${b.width} × ${b.height}` });
  for (const s of b.shapes) {
    const old = a.shapes.find((x) => x.id === s.id);
    if (!old) { out.push({ clipId: null, text: `Version "${s.name}": added (${s.width} × ${s.height})` }); continue; }
    const n = [...new Set([...Object.keys(s.clips), ...Object.keys(old.clips)])].filter((id) => to.has(id) && from.has(id) && JSON.stringify(s.clips[id]) !== JSON.stringify(old.clips[id])).length;
    const parts = [...(n ? [`framing of ${n} clip${n > 1 ? "s" : ""}`] : []), ...(JSON.stringify(s.captions) !== JSON.stringify(old.captions) ? ["place of the captions"] : []), ...(s.name !== old.name ? ["name"] : []), ...(s.width !== old.width || s.height !== old.height ? [`shape ${old.width} × ${old.height} → ${s.width} × ${s.height}`] : [])];
    if (parts.length) out.push({ clipId: null, text: `Version "${s.name}": ${parts.join(", ")} changed` });
  }
  for (const s of a.shapes) if (!b.shapes.some((x) => x.id === s.id)) out.push({ clipId: null, text: `Version "${s.name}": removed` });
  if (shifted) out.push({ clipId: null, text: `${shifted} other clip${shifted > 1 ? "s" : ""} shifted to stay end to end` });
  return out;
}

export function undo(h: History): History {
  const previous = h.past.at(-1);
  if (!previous) return h;
  return { past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future], mergeKey: null, mergedAt: 0 };
}
export function redo(h: History): History {
  const following = h.future[0];
  if (!following) return h;
  return { past: [...h.past, h.present], present: following, future: h.future.slice(1), mergeKey: null, mergedAt: 0 };
}

const look = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, keys: [] };

export function clipFromAsset(asset: Asset, start: number, fps: number): Clip {
  const base = { id: newId("clip"), name: asset.name, start, fadeIn: 0, fadeOut: 0, locked: false, assetId: asset.id };
  const picture = { grade: NO_GRADE, effects: NO_EFFECTS, transition: null, motion: { type: "none" as const, amount: 0.5 } };
  if (asset.kind === "image") return { kind: "image", ...base, ...look, ...picture, duration: fps * 4, fit: "cover" };
  const duration = Math.max(1, Math.floor((asset.duration ?? 1) * fps + 1e-6));
  const audio = { volume: 1, speed: 1, sourceIn: 0, volumePoints: [] };
  return asset.kind === "video"
    ? { kind: "video", ...base, ...look, ...audio, ...picture, duration, fit: "cover" }
    : { kind: "audio", ...base, ...audio, duration };
}

export const newTextClip = (start: number, fps: number): TextClip => ({
  kind: "text", id: newId("clip"), name: "Text", start, duration: fps * 3, fadeIn: 0, fadeOut: 0, locked: false, ...look,
  text: "Your text", font: "Helvetica Neue", size: 90, weight: 700, color: "#ffffff", align: "center",
  background: null, shadow: true, animation: "none", exit: "none", loop: "none", spacing: 0, accent: "none", accentColor: "#ffffff", words: null, highlight: null,
});

/** Settings the user set by hand and no agent has changed since, per clip. */
export function handMade(p: Project): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const e of p.editLog) {
    const a = e.before as Record<string, unknown> | null, b = e.after as Record<string, unknown> | null;
    if (!a || !b || (e.command as { type?: string } | null)?.type !== "updateClip") continue;
    const own = out.get(String(b.id)) ?? new Set<string>();
    for (const k of Object.keys((e.command as { patch: object }).patch)) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) { if (e.actor === "You") own.add(k); else own.delete(k); }
    out.set(String(b.id), own);
  }
  return out;
}
/** Clips where `next` replaces something the user set by hand in `now`. */
export function overHandMade(now: Project, next: Project): Clip[] {
  return [...handMade(now)].flatMap(([id, keys]) => {
    const a = findClip(now, id)?.clip as any, b = findClip(next, id)?.clip as any;
    return a && b && [...keys].some((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])) ? [a as Clip] : [];
  });
}
