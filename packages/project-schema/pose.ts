/** Movement over time: where a clip is at a given frame, and how to change that. */
import type { Clip, Key } from "./index.ts";

export type Placed = Exclude<Clip, { kind: "audio" }>;
export type Pose = { x: number; y: number; scale: number; rotation: number; opacity: number };
type Moving = Pose & { keys: Key[] };
export const STILL: Pose = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };

const curve: Record<Key["ease"], (t: number) => number> = {
  smooth: (t) => t * t * (3 - 2 * t), even: (t) => t, "speed-up": (t) => t * t * t, "slow-down": (t) => 1 - (1 - t) ** 3, jump: () => 0,
};
/** The movement alone, without the clip's own placement. */
function moveAt(keys: Key[], frame: number): Pose {
  if (!keys.length) return STILL;
  const i = keys.findIndex((k) => k.at > frame);
  if (i === 0) return keys[0]!;
  if (i < 0) return keys.at(-1)!;
  const a = keys[i - 1]!, b = keys[i]!, t = curve[a.ease]((frame - a.at) / (b.at - a.at)), mix = (k: keyof Pose) => a[k] + (b[k] - a[k]) * t;
  // Sizes change by proportion, so a zoom feels equally fast from start to end.
  return { x: mix("x"), y: mix("y"), scale: a.scale * (b.scale / a.scale) ** t, rotation: mix("rotation"), opacity: mix("opacity") };
}
/** Where the clip is `frame` frames after its start, before fades. */
export function poseAt(c: Moving, frame: number): Pose {
  const m = moveAt(c.keys, frame);
  return { x: c.x + m.x, y: c.y + m.y, scale: c.scale * m.scale, rotation: c.rotation + m.rotation, opacity: c.opacity * m.opacity };
}

/** In order, and only one point per frame; the later one in the list wins. */
export const tidyKeys = (keys: Key[]): Key[] => [...new Map(keys.map((k) => [k.at, k])).values()].sort((a, b) => a.at - b.at);
export const shiftKeys = (keys: Key[], by: number): Key[] => (by ? keys.map((k) => ({ ...k, at: k.at + by })) : keys);
export const stretchKeys = (keys: Key[], by: number): Key[] => tidyKeys(keys.map((k) => ({ ...k, at: Math.round(k.at * by) })));

const round = (n: number) => Math.round(n * 1e4) / 1e4;
/**
 * The change that puts a clip somewhere at one moment. A clip that stands still simply
 * moves there; one that moves gets a point at that moment, or has it changed.
 */
export function placeAt(c: Moving, frame: number, want: Partial<Pose>, always = false): Partial<Moving> {
  if (!c.keys.length && !always) return want;
  // See-through can't be scaled back up from nothing, so the points hold all of it.
  const keys = c.keys.map((k) => ({ ...k, opacity: k.opacity * c.opacity })), to = { ...poseAt(c, frame), ...want };
  const last = keys.findLast((k) => k.at <= frame) ?? keys[0];
  const key: Key = { at: frame, x: round(to.x - c.x), y: round(to.y - c.y), scale: round(to.scale / c.scale), rotation: round(to.rotation - c.rotation), opacity: round(to.opacity), ease: last?.ease ?? "smooth" };
  return { opacity: 1, keys: tidyKeys([...keys, key]) };
}

const key = (at: number, k: Partial<Key>): Key => ({ ...STILL, ease: "smooth", ...k, at: Math.round(at) });
/** Ready-made movements, fitted to a clip's length. */
export const MOVES: Record<string, { name: string; keys: (length: number, fps: number) => Key[] }> = {
  "zoom-in": { name: "Zoom in", keys: (n) => [key(0, {}), key(n - 1, { scale: 1.5 })] },
  "zoom-out": { name: "Zoom out", keys: (n) => [key(0, { scale: 1.5 }), key(n - 1, {})] },
  punch: { name: "Punch in at the middle", keys: (n, fps) => { const m = Math.round(n / 2); return [key(m, { ease: "slow-down" }), key(m + Math.max(2, fps * 0.12), { scale: 1.35 })]; } },
  "fly-in": { name: "Fly in from the left", keys: (n, fps) => [key(0, { x: -1.1, ease: "slow-down" }), key(Math.min(n - 1, fps * 0.6), {})] },
  "fall-away": { name: "Tip over and fall", keys: (n, fps) => [key(Math.max(0, n - 1 - fps * 0.7), { ease: "speed-up" }), key(n - 1, { y: 1.3, rotation: 24 })] },
  tilt: { name: "Slow tilt", keys: (n) => [key(0, { rotation: -3, scale: 1.15 }), key(n - 1, { rotation: 3, scale: 1.15 })] },
};
