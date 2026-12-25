/** What a finished file can look like. Presets are only ready-made profiles. */
import { z } from "zod";
import type { Project } from "../project-schema/index.ts";
import { inShape, shapeLike } from "../timeline-engine/shapes.ts";

const side = z.number().int().min(64).max(7680).refine((n) => n % 2 === 0, "must be even");
export const FITS = ["fill", "blur", "bars"] as const;
export const SIZES = [540, 720, 1080, 2160] as const;
export const ExportProfile = z.strictObject({
  name: z.string().trim().min(1).max(60),
  /** Null keeps the project's own shape. Only the proportions count; `size` sets the pixels. */
  shape: z.strictObject({ width: side, height: side }).nullable(),
  /** For another shape: fill it with every clip, or show the whole picture on a blurred copy or on black. */
  fit: z.enum(FITS),
  /** Length of the shorter side in pixels. */
  size: z.union([z.literal(540), z.literal(720), z.literal(1080), z.literal(2160)]),
  codec: z.enum(["h264", "h265"]),
  quality: z.enum(["best", "small"]),
  /** Bring the sound to the level social apps play at (-14 LUFS). */
  loud: z.boolean(),
});
export type ExportProfile = z.infer<typeof ExportProfile>;

const base = { shape: null, fit: "fill", size: 1080, codec: "h264", quality: "best", loud: false } as const;
export const PRESETS: { id: string; hint: string; profile: ExportProfile }[] = [
  { id: "same", hint: "Best for posting", profile: { ...base, name: "Full quality" } },
  { id: "reels", hint: "Reels, TikTok, Shorts", profile: { ...base, name: "Reels", shape: { width: 1080, height: 1920 } } },
  { id: "feed", hint: "Instagram and Facebook posts", profile: { ...base, name: "Feed post", shape: { width: 1080, height: 1350 } } },
  { id: "square", hint: "Works almost everywhere", profile: { ...base, name: "Square", shape: { width: 1080, height: 1080 } } },
  { id: "youtube", hint: "YouTube, TV, computers", profile: { ...base, name: "YouTube", shape: { width: 1920, height: 1080 } } },
  { id: "uhd", hint: "Slowest; only helps if you filmed in 4K", profile: { ...base, name: "4K", size: 2160, codec: "h265" } },
  { id: "small", hint: "For sending in a chat", profile: { ...base, name: "Small file", size: 720, codec: "h265", quality: "small" } },
  { id: "draft", hint: "Quickest, for checking", profile: { ...base, name: "Draft", size: 540, quality: "small" } },
];

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
type Size = { width: number; height: number };
export const outputSize = (project: Size, p: Pick<ExportProfile, "shape" | "size">): Size => {
  const s = p.shape ?? project, k = p.size / Math.min(s.width, s.height);
  return { width: even(s.width * k), height: even(s.height * k) };
};
export const sameShape = (project: Size, shape: Size | null) => !shape || Math.abs(project.width / project.height / (shape.width / shape.height) - 1) < 0.005;

/** The version of the video this profile should use: one made in that shape if there is one, otherwise the one asked for. */
export function viewFor(project: Project, p: Pick<ExportProfile, "shape">, shapeId: string | null): Project {
  const like = p.shape && shapeLike(project, p.shape, shapeId);
  return inShape(project, like ? like.id : shapeId);
}

/** The project as it is drawn for this profile. Clips refill the new frame; text keeps its size and relative place. */
export function shapedFor<P extends Size>(project: P, p: Pick<ExportProfile, "shape" | "fit">): P {
  if (sameShape(project, p.shape) || p.fit !== "fill") return project;
  const k = 1080 / Math.min(p.shape!.width, p.shape!.height);
  return { ...project, width: even(p.shape!.width * k), height: even(p.shape!.height * k) };
}
