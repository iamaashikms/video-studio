/**
 * A template is a finished video without its media: the cuts, looks, movement, text
 * and sound levels stay, and every clip becomes a slot to fill with new media.
 */
import { z } from "zod";
import { CATEGORIES, CAPTIONS, Shape, Track, isPicture, newId, type Asset, type Clip, type Project } from "../project-schema/index.ts";
import type { Footage } from "../project-schema/footage.ts";
import { EditError, type AssetMap, type Command } from "../timeline-engine/index.ts";

export const Template = z.strictObject({
  name: z.string().trim().min(1).max(60), hint: z.string().max(200),
  fps: z.number(), width: z.number(), height: z.number(),
  tracks: z.array(Track), shapes: z.array(Shape),
  /** What each media clip was, to suggest something similar. */
  slots: z.record(z.string(), z.strictObject({ category: z.enum(CATEGORIES), name: z.string() })),
});
export type Template = z.infer<typeof Template>;
export type Pick = { assetId: string; /** Seconds into the file. */ from: number } | null;
export type Picks = Record<string, Pick>;

export const EMPTY = "slot";
export function toTemplate(p: Project, assets: AssetMap, name: string, hint = ""): Template {
  const slots: Template["slots"] = {}, dropped = new Set<string>();
  const tracks = p.tracks.map((t) => ({
    ...t, locked: false, solo: false,
    // Captions belong to what was said, so they are made fresh for each video.
    clips: t.id === CAPTIONS ? (t.clips.forEach((c) => dropped.add(c.id)), []) : t.clips.map((c): Clip => {
      if (c.kind === "text") return { ...c, locked: false };
      const a = assets[c.assetId];
      slots[c.id] = { category: a?.category ?? (c.kind === "audio" ? "music" : "footage"), name: c.name };
      // A LUT is a file inside this project, so it can't come along.
      return { ...c, locked: false, assetId: EMPTY, ...("sourceIn" in c ? { sourceIn: 0, volumePoints: c.volumePoints.map((x) => ({ ...x, at: Math.max(0, x.at - c.sourceIn) })).filter((x, i, l) => i === 0 || x.at > l[i - 1]!.at) } : {}), ...(isPicture(c) && c.grade.lut ? { grade: { ...c.grade, lut: null } } : {}) } as Clip;
    }),
  }));
  if (!Object.keys(slots).length) throw new EditError("Put some clips on the timeline first, so there is something to make a template of.");
  return Template.parse({ name, hint, fps: p.fps, width: p.width, height: p.height, tracks, slots, shapes: p.shapes.map((s) => ({ ...s, clips: Object.fromEntries(Object.entries(s.clips).filter(([id]) => !dropped.has(id))) })) });
}

export type Slot = { id: string; track: string; kind: "picture" | "sound"; category: Asset["category"]; name: string; start: number; seconds: number; /** How much of a file it uses up. */ needs: number };
export const slotsOf = (t: Template): Slot[] => {
  const order = (id: string) => (id === "main" ? 0 : 1);
  return [...t.tracks].sort((a, b) => order(a.id) - order(b.id)).flatMap((track) => track.clips.filter((c) => c.kind !== "text").map((c): Slot => ({
    id: c.id, track: track.name, kind: c.kind === "audio" ? "sound" : "picture", category: t.slots[c.id]?.category ?? "other", name: t.slots[c.id]?.name ?? "", start: c.start / t.fps, seconds: c.duration / t.fps, needs: (c.duration * ("speed" in c ? c.speed : 1)) / t.fps,
  })));
};

type Piece = { assetId: string; from: number; to: number; quality: number; goodFor: string[]; used: boolean };
/** A first choice for every slot, in the order the files were added; better moments first where the footage has been looked at. */
export function suggest(t: Template, assets: Asset[], notes: Record<string, Footage>): Picks {
  const usable = assets.filter((a) => a.status === "ready" && !a.removed && a.category !== "reference"), slots = slotsOf(t), out: Picks = {};
  const pieces = usable.filter((a) => a.kind !== "audio").flatMap((a): Piece[] => {
    if (a.kind === "image") return [{ assetId: a.id, from: 0, to: Infinity, quality: 3, goodFor: [], used: false }];
    const n = notes[a.id], moments = n?.look?.moments.filter((m) => !m.problem && m.quality >= 3);
    if (moments?.length) return moments.map((m) => ({ assetId: a.id, from: m.from, to: m.to, quality: m.quality, goodFor: m.goodFor, used: false }));
    const edges = [0, ...(n?.cuts ?? []), a.duration ?? 0];
    return edges.slice(1).map((to, i) => ({ assetId: a.id, from: edges[i]!, to, quality: 3, goodFor: [], used: false })).filter((x) => x.to - x.from > 0.3);
  });
  const pictures = slots.filter((s) => s.kind === "picture");
  pictures.forEach((s, i) => {
    const wish = i === 0 ? "opening" : i === pictures.length - 1 ? "ending" : i >= pictures.length * 0.6 ? "peak" : "build-up";
    const score = (p: Piece, at: number) => (p.used ? -100 : 0) + (p.to - p.from >= s.needs - 0.05 ? 20 : ((p.to - p.from) / s.needs) * 10) + p.quality * 2 + (p.goodFor.includes(wish) ? 5 : 0) - at * 0.01;
    const best = pieces.map((p, at) => ({ p, n: score(p, at) })).sort((a, b) => b.n - a.n)[0]?.p;
    out[s.id] = best ? { assetId: best.assetId, from: best.from } : null;
    // The rest of a long piece can still fill another slot.
    if (best && best.to - best.from - s.needs > 1 && best.to !== Infinity) best.from += s.needs; else if (best) best.used = true;
  });
  const sounds = usable.filter((a) => a.kind === "audio"), taken = new Set<string>();
  for (const s of slots.filter((x) => x.kind === "sound")) {
    const same = sounds.filter((a) => a.category === s.category), a = same.find((x) => !taken.has(x.id)) ?? (s.category === "voiceover" ? undefined : same[0]);
    if (a) taken.add(a.id);
    out[s.id] = a ? { assetId: a.id, from: 0 } : null;
  }
  return out;
}

/** Builds the template with the chosen media, as one ordinary edit. Locked tracks of the project stay as they are. */
export function fillTemplate(p: Project, t: Template, picks: Picks, assets: AssetMap): Command {
  const lockedClip = p.tracks.filter((x) => !x.locked).flatMap((x) => x.clips).find((c) => c.locked);
  if (lockedClip) throw new EditError(`"${lockedClip.name}" is locked. Unlock the clip first, because the template replaces what is on the timeline.`);
  const k = p.fps / t.fps, f = (n: number) => Math.round(n * k), ids = new Map<string, string>(), main = t.tracks.find((x) => x.id === "main"), length = new Map<string, number>();
  const fill = (c: Clip): Clip | null => {
    const id = newId("clip");
    const timing = { start: f(c.start), duration: Math.max(1, f(c.duration)), fadeIn: f(c.fadeIn), fadeOut: f(c.fadeOut) };
    const keys = "keys" in c ? { keys: c.keys.map((x) => ({ ...x, at: f(x.at) })) } : {}, transition = isPicture(c) && c.transition ? { transition: { ...c.transition, length: Math.max(1, f(c.transition.length)) } } : {};
    if (c.kind === "text") { ids.set(c.id, id); return { ...c, ...timing, ...keys, id }; }
    const pick = picks[c.id], a = pick ? assets[pick.assetId] : undefined;
    if (!pick || !a || a.status !== "ready") return null;
    ids.set(c.id, id);
    const speed = "speed" in c ? c.speed : 1, sourceIn = pick.from * p.fps, left = a.duration === null ? Infinity : Math.floor((a.duration * p.fps - sourceIn) / speed + 1e-6);
    if (left < 1) throw new EditError(`"${a.name}" ends before the part you picked.`);
    const base = { ...timing, ...keys, ...transition, id, assetId: a.id, name: a.name, duration: a.kind === "image" ? timing.duration : Math.min(timing.duration, left) };
    length.set(c.id, base.duration);
    if (a.kind === "image") {
      const { speed: _s, sourceIn: _i, volume: _v, volumePoints: _p, ...still } = c as any;
      return { ...still, ...base, kind: "image" };
    }
    const sound = "volumePoints" in c ? { volume: c.volume, speed: c.speed, volumePoints: c.volumePoints.map((x) => ({ ...x, at: x.at * k + sourceIn })) } : { volume: 1, speed: 1, volumePoints: [] };
    return { ...c, ...sound, ...base, sourceIn, kind: a.kind } as Clip;
  };
  const filled = t.tracks.map((x) => ({ ...x, clips: x.clips.flatMap((c) => fill(c) ?? []) }));
  // Shots can come out shorter than planned; everything else stays with the shot it belongs to.
  let at = 0;
  const moves = (main?.autoCloseGaps ? main.clips : []).map((c) => { const from = f(c.start), to = at, n = length.get(c.id) ?? 0; at += n; return { from, to, length: n }; }), total = at;
  const along = (c: Clip): Clip | null => {
    const m = moves.findLast((x) => x.from <= c.start);
    if (!m) return c;
    const start = m.to + Math.min(c.start - m.from, Math.max(0, m.length - 1)), longest = total - start;
    // Nothing outlasts the picture, and words go when their shot was left out.
    const duration = Math.max(1, Math.min(c.duration, longest));
    return longest < 1 || (!m.length && c.kind !== "audio") ? null : { ...c, start, duration } as Clip;
  };
  if (!total && main?.autoCloseGaps) throw new EditError("Pick at least one clip or photo for the main video.");
  const kept = p.tracks.filter((x) => x.locked), mine = new Set(kept.map((x) => x.id));
  const tracks = filled.filter((x) => !mine.has(x.id)).map((x) => ({ ...x, clips: x.id === "main" && x.autoCloseGaps ? x.clips : x.clips.flatMap((c) => along(c) ?? []) }));
  const order = p.tracks.map((x) => x.id), place = (id: string) => { const i = order.indexOf(id); return i < 0 ? -1 : i; };
  // Tracks of the project that the template doesn't know, such as captions, stay but are emptied like the rest.
  const extra = p.tracks.filter((x) => !x.locked && !tracks.some((y) => y.id === x.id)).map((x) => ({ ...x, clips: [] }));
  const like = Math.abs((p.width / p.height) / (t.width / t.height) - 1) < 0.01;
  const shapes = like && !p.shapes.length ? t.shapes.map((s) => ({ ...s, id: newId("shape"), clips: Object.fromEntries(Object.entries(s.clips).flatMap(([id, v]) => (ids.has(id) ? [[ids.get(id)!, v.keys ? { ...v, keys: v.keys.map((x) => ({ ...x, at: f(x.at) })) } : v]] : []))) })) : p.shapes.map((s) => ({ ...s, clips: {} }));
  return { type: "replaceTimeline", tracks: [...tracks, ...kept, ...extra].sort((a, b) => place(a.id) - place(b.id)), shapes, width: p.width, height: p.height, label: `Filled the template "${t.name}"` };
}
