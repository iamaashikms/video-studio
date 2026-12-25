/**
 * Cuts a video into short pieces that can be drawn separately and kept.
 * A piece's key covers everything that can change its picture and nothing else, so
 * after an edit only the pieces it touches are drawn again.
 */
import { createHash } from "node:crypto";
import { before } from "../looks/commands.ts";
import { clipEnd, isAudible, isPicture, projectDuration, type Asset, type Clip, type PictureClip, type Project } from "../project-schema/index.ts";

export type Segment = { from: number; to: number; key: string };
const LONGEST = 75, SHORTEST = 45;

/** Pieces start where main clips start, so moving clips along keeps most pieces the same. */
export function cutPoints(project: Project): number[] {
  const end = projectDuration(project), starts = (project.tracks.find((t) => t.id === "main")?.clips ?? []).map((c) => c.start).filter((s) => s > 0 && s < end);
  const points = [0];
  for (const next of [...starts, end]) {
    let last = points.at(-1)!;
    while (next - last >= LONGEST + SHORTEST) points.push((last += LONGEST));
    if (next === end) { if (end > last) points.push(end); } else if (next - last >= SHORTEST) points.push(next);
  }
  return points;
}

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 32);
const facts = (assets: Map<string, Asset>, c: Clip) => { const a = "assetId" in c ? assets.get(c.assetId) : undefined; return a ? [a.hash, a.status, a.duration, a.codec, a.hdr] : null; };
/** The clip without its place on the timeline, name and sound. */
const looks = ({ id: _i, name: _n, start: _s, locked: _l, ...c }: Clip) => { const { volume: _v, volumePoints: _p, ...rest } = c as Record<string, unknown>; return rest; };

export function segments(project: Project, assets: Asset[], opts: { variant: string; short: number; engine: string }): Segment[] {
  const byId = new Map(assets.map((a) => [a.id, a])), points = cutPoints(project);
  const shown = project.tracks.filter((t) => !t.hidden).map((t) => t.clips.flatMap((c) => {
    if (c.kind === "audio") return [];
    const next = isPicture(c) ? t.clips.find((n) => isPicture(n) && n.transition && n.start === clipEnd(c)) as PictureClip | undefined : undefined;
    return [{ from: c.start, to: clipEnd(c) + (next?.transition?.length ?? 0), about: [looks(c), facts(byId, c), isPicture(c) && c.transition ? !!before(t.clips, c) : null, next ? [looks(next), facts(byId, next)] : null] }];
  }));
  return points.slice(0, -1).map((from, i) => {
    const to = points[i + 1]!;
    const content = shown.map((t) => t.filter((c) => c.from < to && c.to > from).map((c) => [c.from - from, c.about])).filter((t) => t.length);
    return { from, to, key: hash([opts, project.width, project.height, project.fps, to - from, content]) };
  });
}

/** Null when nothing can be heard. */
export function soundKey(project: Project, assets: Asset[], opts: { variant: string; engine: string }): string | null {
  const byId = new Map(assets.map((a) => [a.id, a]));
  const heard = project.tracks.filter((t) => isAudible(project, t) && t.volume > 0).flatMap((t) => t.clips.flatMap((c) => "volume" in c && byId.get(c.assetId)?.hasAudio
    ? [[t.volume, c.assetId, facts(byId, c), c.start, c.duration, c.sourceIn, c.speed, c.volume, c.volumePoints, c.fadeIn, c.fadeOut]] : []));
  return heard.length ? hash([opts, project.fps, projectDuration(project), heard]) : null;
}
