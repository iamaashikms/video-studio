/** Measured style of a reference video next to the user's own, and edits that bring the two closer. Uses no AI. */
import { clipEnd, type Asset, type Project } from "../project-schema/index.ts";
import type { Footage } from "../project-schema/footage.ts";
import { keepInStep, timelineBeats } from "../sound/mix.ts";
import { EditError, applyCommand, type AssetMap, type Command } from "../timeline-engine/index.ts";
import type { Measured } from "./commands.ts";

export type Shot = { from: number; to: number; /** Average colour, 0 to 1; null when not measured. */ colour: Measured | null };
export type Rhythm = { shots: Shot[]; seconds: number; average: number; shortest: number; longest: number; /** Share of cuts that fall on the beat; null when no beat is known. */ onBeat: number | null };
type Notes = Map<string, Footage>;

const middle = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]!;
function colourOf(f: Footage | undefined, from: number, to: number): Measured | null {
  const all = f?.colour;
  if (!all?.length) return null;
  const inside = all.filter((s) => s.t >= from && s.t <= to), used = inside.length ? inside : [all.reduce((a, b) => (Math.abs(b.t - (from + to) / 2) < Math.abs(a.t - (from + to) / 2) ? b : a))];
  return Object.fromEntries((["low", "mid", "high", "r", "g", "b"] as const).map((k) => [k, middle(used.map((s) => s[k]))])) as Measured;
}
const sum = (shots: Shot[], beats: number[]): Rhythm => {
  const lengths = shots.map((s) => s.to - s.from), seconds = lengths.reduce((a, b) => a + b, 0), cuts = shots.slice(1).map((s) => s.from);
  return { shots, seconds, average: seconds / Math.max(1, shots.length), shortest: Math.min(...lengths), longest: Math.max(...lengths), onBeat: beats.length > 1 && cuts.length ? cuts.filter((c) => beats.some((b) => Math.abs(b - c) <= 0.09)).length / cuts.length : null };
};
export function referenceRhythm(a: Asset, f: Footage): Rhythm {
  const edges = [0, ...f.cuts, a.duration ?? 0];
  return sum(edges.slice(1).map((to, i) => ({ from: edges[i]!, to, colour: colourOf(f, edges[i]!, to) })), f.sound?.beats ?? []);
}
/** The user's own video: cuts on the main track, and those already inside its clips. */
export function ownRhythm(p: Project, notes: Notes): Rhythm | null {
  const clips = p.tracks.find((t) => t.id === "main")?.clips ?? [];
  const shots = clips.flatMap((c): Shot[] => {
    if (c.kind !== "video" && c.kind !== "image") return [];
    const f = notes.get(c.assetId), start = c.start / p.fps, end = clipEnd(c) / p.fps;
    if (c.kind === "image") return [{ from: start, to: end, colour: colourOf(f, 0, 0) }];
    const src = (t: number) => (c.sourceIn / p.fps) + (t - start) * c.speed;
    const inner = (f?.cuts ?? []).map((t) => start + (t - c.sourceIn / p.fps) / c.speed).filter((t) => t > start + 0.1 && t < end - 0.1), edges = [start, ...inner, end];
    return edges.slice(1).map((to, i) => ({ from: edges[i]!, to, colour: colourOf(f, src(edges[i]!), src(to)) }));
  });
  return shots.length ? sum(shots, timelineBeats(p, notes).map((f) => f / p.fps)) : null;
}

/** Colour of a whole reference, as something to match clips to. */
export const referenceColour = (f: Footage) => colourOf(f, 0, Infinity);

/** Gives each main clip the length of the reference's shot at the same point of the story, as far as the footage goes. */
export function paceCommands(p: Project, ref: Rhythm, notes: Notes, assets: AssetMap): Command[] {
  const main = p.tracks.find((t) => t.id === "main"), n = main?.clips.length ?? 0;
  if (!main || !n) throw new EditError("There are no clips on the main video track.");
  if (main.locked) throw new EditError(`"${main.name}" is locked. Unlock the track to change it.`);
  if (!main.autoCloseGaps) throw new EditError("Turn on the magnet for the main video track first, so its clips stay end to end.");
  const lengths = ref.shots.map((s) => s.to - s.from), commands: Command[] = [];
  let now = p;
  main.clips.forEach((c, i) => {
    if (c.locked) return;
    // With more or fewer shots than the reference, each takes the average of its share.
    const a = (i / n) * lengths.length, z = Math.max(a + 1e-9, ((i + 1) / n) * lengths.length), share = lengths.slice(Math.floor(a), Math.max(Math.floor(a) + 1, Math.ceil(z)));
    const want = Math.max(Math.round(p.fps * 0.25), Math.round((share.reduce((x, y) => x + y, 0) / share.length) * p.fps)), here = now.tracks.find((t) => t.id === "main")!.clips.find((x) => x.id === c.id)!;
    if (Math.abs(want - here.duration) < 2) return;
    const cmd: Command = { type: "trimClip", clipId: c.id, edge: "end", to: here.start + want }, next = applyCommand(now, cmd, assets);
    if (next.tracks.find((t) => t.id === "main")!.clips.find((x) => x.id === c.id)!.duration === here.duration) return;
    now = next; commands.push(cmd);
  });
  if (!commands.length) throw new EditError("Your shots already have this pace, or there isn't enough footage to change it.");
  return [...commands, ...keepInStep(p, now, notes, assets)];
}
