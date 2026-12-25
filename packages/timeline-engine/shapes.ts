/** The same video in other shapes. Only framing differs; cuts, words, colours and sound are shared. */
import { CAPTIONS, Framing, type Clip, type Project, type Shape } from "../project-schema/index.ts";
import type { Command } from "./index.ts";

const FRAMING = ["x", "y", "scale", "rotation", "opacity", "keys", "fit", "size"] as const;

const framed = (c: Clip, f: Framing | undefined): Clip => {
  if (!f || c.kind === "audio") return c;
  const { hidden, ...rest } = f, own = Object.fromEntries(Object.entries(rest).filter(([k]) => k in c));
  return { ...c, ...own, ...(hidden ? { opacity: 0 } : {}) } as Clip;
};
const views = new WeakMap<Project, Map<string, Project>>();
/** The project as it looks in one shape: an ordinary project, so everything that draws or checks one works. */
export function inShape(p: Project, shapeId: string | null): Project {
  const shape = shapeId ? p.shapes.find((s) => s.id === shapeId) : null, key = shape?.id ?? "";
  // Remembered, so an unchanged project gives the very same view and nothing redraws.
  const known = views.get(p) ?? new Map<string, Project>();
  views.set(p, known);
  if (!known.has(key)) known.set(key, !shape ? (p.shapes.length ? { ...p, shapes: [] } : p) : {
    ...p, width: shape.width, height: shape.height, shapes: [],
    tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => framed(c, t.id === CAPTIONS ? shape.captions : shape.clips[c.id])) })),
  });
  return known.get(key)!;
}

/** The main shape or a version that already has these proportions; `prefer` wins when both do. */
export function shapeLike(p: Project, size: { width: number; height: number }, prefer: string | null): { id: string | null } | null {
  const same = (s: { width: number; height: number }) => Math.abs((s.width / s.height) / (size.width / size.height) - 1) < 0.005;
  const all = [{ id: null, width: p.width, height: p.height }, ...p.shapes];
  return all.find((s) => s.id === prefer && same(s)) ?? all.find(same) ?? null;
}

const differs = (a: unknown, b: unknown) => a !== b && JSON.stringify(a) !== JSON.stringify(b);
/** An edit made while looking at another shape: framing goes to that shape only, the rest to the shared timeline. */
export function intoShape(p: Project, shapeId: string, cmd: Command): Command[] {
  if (cmd.type === "updateClip") {
    const own = Object.fromEntries(Object.entries(cmd.patch).filter(([k]) => (FRAMING as readonly string[]).includes(k))), shared = Object.fromEntries(Object.entries(cmd.patch).filter(([k]) => !(k in own)));
    return [...(Object.keys(own).length ? [{ type: "frameClip" as const, shapeId, clipId: cmd.clipId, patch: own as Framing }] : []), ...(Object.keys(shared).length ? [{ ...cmd, patch: shared }] : [])];
  }
  if (cmd.type === "updateProject" && ("width" in cmd.patch || "height" in cmd.patch)) {
    const { width, height, ...rest } = cmd.patch as { width?: number; height?: number };
    const own: Command = { type: "updateShape", shapeId, patch: { ...(width ? { width } : {}), ...(height ? { height } : {}) } };
    return Object.keys(rest).length ? [own, { ...cmd, patch: rest }] : [own];
  }
  if (cmd.type === "setClips") {
    // These clips were copied from the view, so its framing must not leak into the main shape.
    const main = new Map(p.tracks.flatMap((t) => t.clips.map((c) => [c.id, c as any]))), seen = new Map(inShape(p, shapeId).tracks.flatMap((t) => t.clips.map((c) => [c.id, c as any])));
    const extra: Command[] = [];
    const clips = cmd.clips.map((c: any) => {
      const own = main.get(c.id), view = seen.get(c.id);
      if (!own) return c;
      const changed = Object.fromEntries(FRAMING.filter((k) => k in c && differs(c[k], view[k])).map((k) => [k, c[k]]));
      if (Object.keys(changed).length && !(cmd.trackId === CAPTIONS && extra.length)) extra.push({ type: "frameClip", shapeId, clipId: c.id, patch: changed as Framing });
      return { ...c, ...Object.fromEntries(FRAMING.filter((k) => k in c).map((k) => [k, own[k]])) };
    });
    return [{ ...cmd, clips }, ...extra];
  }
  return [cmd];
}

/** Keeps the framing of other shapes in step when clips are cut, copied, sped up or removed. */
export function followClips(shapes: Shape[], before: Project, after: Project, copies: Record<string, string>, rekey: (clipId: string, keys: NonNullable<Framing["keys"]>) => NonNullable<Framing["keys"]>): Shape[] {
  if (!shapes.some((s) => Object.keys(s.clips).length)) return shapes;
  const ids = new Set(after.tracks.flatMap((t) => t.clips.map((c) => c.id)));
  return shapes.map((s) => {
    const all: Record<string, Framing> = { ...s.clips };
    for (const [to, from] of Object.entries(copies)) if (all[from]) all[to] = all[from]!;
    return { ...s, clips: Object.fromEntries(Object.entries(all).filter(([id]) => ids.has(id)).map(([id, f]) => [id, f.keys ? { ...f, keys: rekey(id, f.keys) } : f])) };
  });
}
