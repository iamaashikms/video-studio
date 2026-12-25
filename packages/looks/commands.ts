/** Transitions, looks and colour correction as ordinary timeline commands. */
import { NO_EFFECTS, NO_GRADE, clipEnd, isPicture, type Clip, type Effects, type Grade, type PictureClip, type Project, type Transition } from "../project-schema/index.ts";
import type { Footage } from "../project-schema/footage.ts";
import { EditError, type Command } from "../timeline-engine/index.ts";
import { LOOKS, type LookId } from "./presets.ts";

/** The chosen clips, or every picture on the main video track. */
function pictures(p: Project, clipIds: string[] | null): PictureClip[] {
  const tracks = p.tracks.filter((t) => t.type === "video" && !t.locked && (clipIds || t.id === "main"));
  const found = tracks.flatMap((t) => t.clips).filter(isPicture).filter((c) => (clipIds ? clipIds.includes(c.id) : !c.locked));
  if (clipIds && found.length < clipIds.length) throw new EditError("Only video clips and photos on unlocked tracks can be changed this way.");
  if (!found.length) throw new EditError("There are no unlocked video clips or photos to change.");
  return found;
}
const patch = (c: Clip, p: Record<string, unknown>): Command => ({ type: "updateClip", clipId: c.id, patch: p });

/** The clip this one takes over from: it has to end exactly where this one starts. */
export const before = (clips: Clip[], c: Clip) => clips.find((x) => x.id !== c.id && clipEnd(x) === c.start && isPicture(x)) as PictureClip | undefined;

export function transitionCommands(p: Project, clipIds: string[] | null, t: { type: Transition["type"]; seconds: number; direction: Transition["direction"] } | null): Command[] {
  const track = (c: Clip) => p.tracks.find((x) => x.clips.includes(c))!.clips;
  const cuts = pictures(p, clipIds).filter((c) => before(track(c), c));
  if (!cuts.length) throw new EditError("A transition needs two clips that touch, and goes on the second one.");
  // Never longer than half of either shot, so both can still be seen on their own.
  return cuts.map((c) => patch(c, { transition: t && { type: t.type, direction: t.direction, length: Math.max(2, Math.min(Math.round(t.seconds * p.fps), Math.floor(c.duration / 2), Math.floor(before(track(c), c)!.duration / 2))) } }));
}

export function lookCommands(p: Project, clipIds: string[] | null, look: LookId): Command[] {
  const { grade, effects } = LOOKS[look];
  return pictures(p, clipIds).map((c) => patch(c, { grade: { ...NO_GRADE, ...grade }, effects: { ...NO_EFFECTS, ...effects } }));
}
export const colourCommands = (p: Project, clipIds: string[] | null, grade: Partial<Grade>): Command[] => pictures(p, clipIds).map((c) => patch(c, { grade }));
export const effectCommands = (p: Project, clipIds: string[] | null, effects: Partial<Effects>): Command[] => pictures(p, clipIds).map((c) => patch(c, { effects }));

export type Measured = Omit<NonNullable<Footage["colour"]>[number], "t">;
const median = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]!;
const limit = (n: number, most: number) => Math.round(Math.max(-most, Math.min(most, n)) * 100) / 100;

/** Typical brightness and colour of the part of the file that the clip shows. */
export function measured(c: PictureClip, notes: Map<string, Footage>, fps: number): Measured | null {
  const all = notes.get(c.assetId)?.colour;
  if (!all?.length) return null;
  const from = c.kind === "video" ? c.sourceIn / fps : 0, to = c.kind === "video" ? from + (c.duration * c.speed) / fps : Infinity;
  const inside = all.filter((s) => s.t >= from && s.t <= to), used = inside.length ? inside : [all.reduce((a, b) => (Math.abs(b.t - (from + to) / 2) < Math.abs(a.t - (from + to) / 2) ? b : a))];
  return Object.fromEntries((["low", "mid", "high", "r", "g", "b"] as const).map((k) => [k, median(used.map((s) => s[k]))])) as Measured;
}

/** Same scale as the exposure setting: how far to turn it to make things `k` times brighter. */
const exposureFor = (k: number) => (Math.log2(k) * 2.2) / 1.5;
/** Warmth and tint that bring the average colour from one balance to another. */
function balance(m: Measured, red: number, green: number, strength: number, most: number) {
  // red is red over blue, green is green over the middle of red and blue.
  const now = m.r / m.b, warmth = (red - now) / (0.2 * (red + now)), side = (m.r + m.b) / 2, tint = 1 - (green * side) / m.g;
  return { warmth: Math.abs(now / red - 1) < 0.04 ? 0 : limit(warmth * strength, most), tint: Math.abs(m.g / side / green - 1) < 0.03 ? 0 : limit((tint / 0.15) * strength, most) };
}

/** Careful on purpose: dark footage may be meant to be dark, so only what is clearly off is changed, and only part of the way. */
export function correction(m: Measured): Partial<Grade> {
  const span = m.high - m.low;
  let exposure = 0;
  if (m.high < 0.6) exposure = exposureFor(Math.min(1.7, 0.72 / Math.max(0.05, m.high))) * 0.8;
  else if (m.mid > 0.68) exposure = exposureFor(0.56 / m.mid) * 0.7;
  return { exposure: limit(exposure, 0.6), contrast: span < 0.45 ? limit((0.6 - span) * 0.6, 0.3) : 0, ...balance(m, 1, 1, 0.5, 0.35) };
}
export function matching(m: Measured, to: Measured): Partial<Grade> {
  const k = Math.max(0.05, to.mid) / Math.max(0.05, m.mid);
  return { exposure: Math.abs(k - 1) < 0.05 ? 0 : limit(exposureFor(k) * 0.75, 0.7), contrast: limit((to.high - to.low - (m.high - m.low)) * 0.5, 0.3), ...balance(m, to.r / to.b, to.g / ((to.r + to.b) / 2), 0.8, 0.6) };
}

/** Evens out colour. With `matchTo`, the other clips are brought towards that one, which stays as it is. */
export function autoColourCommands(p: Project, notes: Map<string, Footage>, clipIds: string[] | null, matchTo: string | null, /** A colour to match instead of a clip, such as a reference's. */ towards: Measured | null = null): Command[] {
  const model = matchTo ? pictures(p, [matchTo])[0]! : null, goal = model ? measured(model, notes, p.fps) : towards;
  if (model && !goal) throw new EditError(`The colours of "${model.name}" couldn't be measured.`);
  const commands = pictures(p, clipIds).filter((c) => c.id !== matchTo).flatMap((c) => {
    const m = measured(c, notes, p.fps);
    if (!m) return [];
    const g = goal ? matching(m, goal) : correction(m);
    // On top of the model's own settings, so the result looks alike too.
    const base = model ? model.grade : c.grade;
    const next = { ...g, ...(model ? { ...base, exposure: limit(base.exposure + g.exposure!, 1), contrast: limit(base.contrast + g.contrast!, 1), warmth: limit(base.warmth + g.warmth!, 1), tint: limit(base.tint + g.tint!, 1) } : {}) };
    return Object.entries(next).some(([k, v]) => c.grade[k as keyof Grade] !== v) ? [patch(c, { grade: next })] : [];
  });
  if (!commands.length) throw new EditError(goal ? "The other clips already match." : "The colours already look balanced, so nothing was changed.");
  return commands;
}
