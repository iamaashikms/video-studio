/** The export queue: draws what changed, puts the file together, checks it, and reports progress. One export at a time. */
import { mkdir, readdir, rename, rm, stat, utimes } from "node:fs/promises";
import path from "node:path";
import { checkFile, checkProject, type Finding } from "../../../packages/export/check.ts";
import { finish, inspect } from "../../../packages/export/finish.ts";
import { SIZES, outputSize, sameShape, shapedFor, viewFor, type ExportProfile } from "../../../packages/export/profiles.ts";
import { segments, soundKey } from "../../../packages/export/segments.ts";
import { newId, projectDuration, type Asset } from "../../../packages/project-schema/index.ts";
import { ensureMaster, exists, probe } from "../../../packages/media-engine/index.ts";
import { ENGINE, renderPieces } from "../../../packages/rendering/render.ts";
import { HttpError, inTurn, projectDir, readAssets, readProject } from "./store.ts";

export type ExportJob = {
  id: string; projectId: string; file: string; name: string;
  status: "waiting" | "preparing" | "rendering" | "finishing" | "checking" | "done" | "failed" | "cancelled";
  /** Measured by the converter or renderer; null when there is nothing to measure. */
  progress: number | null; detail: string; error: string | null;
  /** How much of the picture had to be drawn, in frames; the rest was kept from earlier. */
  drawn: { frames: number; of: number } | null;
  result: { width: number; height: number; seconds: number; bytes: number; took: number } | null;
  report: Finding[];
};
const jobs = new Map<string, { job: ExportJob; abort: AbortController }>();
/** Kept pieces per project. The ones not used for longest go first. */
const KEEP_BYTES = 4e9;

export const isExporting = () => [...jobs.values()].some(({ job }) => job.status === "rendering" || job.status === "preparing");

const get = (id: string) => {
  const j = jobs.get(id);
  if (!j) throw new HttpError(404, "Export not found.");
  return j;
};
export const exportStatus = (id: string) => get(id).job;
/** Since the app was started, newest first. */
export const exportsOf = (projectId: string) => [...jobs.values()].map((j) => j.job).filter((j) => j.projectId === projectId).reverse();
export const cancelExport = (id: string) => { const j = get(id); j.abort.abort(); return j.job; };

async function tidyPieces(dir: string, inUse: Set<string>) {
  const files = await Promise.all((await readdir(dir)).map(async (name) => { const f = path.join(dir, name), s = await stat(f); return { f, bytes: s.size, used: s.mtimeMs }; }));
  let total = files.reduce((n, f) => n + f.bytes, 0);
  for (const { f, bytes } of files.sort((a, b) => a.used - b.used)) {
    // Only one export runs at a time, so an unfinished file was left by a crash.
    const leftover = f.includes(".partial.") || f.endsWith(".txt");
    if (!leftover && (total <= KEEP_BYTES || inUse.has(f))) continue;
    await rm(f, { force: true }); total -= bytes;
  }
}

export async function startExport(projectId: string, profile: ExportProfile, gentle: boolean, base: string, shapeId: string | null = null): Promise<ExportJob> {
  const [whole, assets] = [await readProject(projectId), await readAssets(projectId)];
  if (shapeId && !whole.shapes.some((s) => s.id === shapeId)) throw new HttpError(400, "That version of the video no longer exists.");
  const saved = viewFor(whole, profile, shapeId);
  const project = shapedFor(saved, profile), size = outputSize(saved, profile), inset = !sameShape(saved, profile.shape) && profile.fit !== "fill";
  const frames = projectDuration(project);
  if (!frames) throw new HttpError(400, "The timeline is empty. Add a clip before exporting.");
  const usedIds = new Set(project.tracks.flatMap((t) => t.clips.flatMap((c) => ("assetId" in c ? [c.assetId] : []))));
  const used = [...usedIds].map((id) => assets.find((a) => a.id === id));
  const notReady = used.find((a) => a?.status !== "ready");
  if (used.length && notReady !== undefined) throw new HttpError(400, `"${notReady.name}" isn't ready yet. Wait for it to finish, or remove it from the timeline.`);
  if (used.includes(undefined)) throw new HttpError(400, "A clip on the timeline has lost its file. Remove that clip and try again.");

  const dir = path.join(projectDir(projectId), "exports"), kept = path.join(projectDir(projectId), "cache", "render");
  await mkdir(kept, { recursive: true });
  const stamp = new Date().toLocaleString("sv").replace(" ", " at ").replaceAll(":", ".");
  const clean = (t: string) => t.replace(/[/\\:*?"<>|\u0000-\u001f]/g, " ").replace(/^\.+/, "").trim().slice(0, 80);
  const title = `${clean(project.name) || "Video"} - ${clean(profile.name) || "Export"} - ${stamp}`;
  await mkdir(dir, { recursive: true });
  const taken = new Set([...(await readdir(dir)), ...[...jobs.values()].filter(({ job }) => job.projectId === projectId).map(({ job }) => job.file)]);
  let file = `${title}.mp4`;
  for (let n = 2; taken.has(file); n++) file = `${title} (${n}).mp4`;

  const job: ExportJob = { id: newId("export"), projectId, file, name: profile.name, status: "waiting", progress: null, detail: "Waiting for its turn", error: null, drawn: null, result: null, report: [] };
  const abort = new AbortController(), { signal } = abort;
  jobs.set(job.id, { job, abort });
  // Built in the cache folder, so nothing half-made ever shows up among the exports.
  const output = path.join(kept, `${job.id}.partial.mp4`), list = path.join(kept, `${job.id}.txt`);

  void inTurn("export", async () => {
    try {
      signal.throwIfAborted();
      const began = Date.now();
      job.status = "preparing";
      // The small preview copies are sharp enough for a draft, and quicker to read.
      const variant = profile.size <= 540 ? "proxy" as const : "master" as const;
      const fileOf = (key: string, ext: string) => path.join(kept, `${key}.${ext}`);
      const plan = async (short: number, v: "proxy" | "master") => Promise.all(segments(project, assets, { variant: v, short, engine: ENGINE }).map(async (s) => { const f = fileOf(s.key, "mp4"); return { ...s, file: f, ready: await exists(f) }; }));
      let pieces = await plan(profile.size, variant);
      // A larger version that is already complete can simply be made smaller.
      if (pieces.some((s) => !s.ready)) for (const bigger of SIZES.filter((n) => n > profile.size)) { const other = await plan(bigger, "master"); if (other.every((s) => s.ready)) { pieces = other; break; } }
      const key = soundKey(project, assets, { variant, engine: ENGINE }), sound = key && fileOf(key, "wav");
      // Two pieces can look exactly the same; one drawing serves both.
      const missing = [...new Map(pieces.filter((s) => !s.ready).map((s) => [s.file, s])).values()], drawing = missing.reduce((n, s) => n + s.to - s.from, 0);
      const needSound = !!sound && !(await exists(sound));
      if (missing.length || needSound) for (const a of used as Asset[]) {
        if (!a.needsMaster || variant === "proxy") continue;
        Object.assign(job, { detail: `Preparing full-quality "${a.name}"`, progress: 0 });
        await ensureMaster(projectDir(projectId), a, { signal, onSeconds: (s) => (job.progress = Math.min(1, s / a.duration!)) });
      }
      job.drawn = { frames: drawing, of: frames };
      Object.assign(job, { status: "rendering", detail: drawing === frames ? "Drawing your video" : drawing ? `Drawing what changed (${Math.ceil((drawing / frames) * 100)}% of the video)` : "Mixing the sound", progress: drawing ? 0 : null });
      const props = { project, assets, base, variant };
      await Promise.all([
        renderPieces({ props, pieces: missing, sound: null, short: profile.size, gentle, signal, onFrames: (n) => (job.progress = Math.max(job.progress ?? 0, Math.min(1, n / drawing))) }),
        needSound ? renderPieces({ props, pieces: [], sound, short: profile.size, gentle, signal, onFrames: () => {} }) : null,
      ]);
      const inUse = new Set([...pieces.map((s) => s.file), ...(sound ? [sound] : [])]), now = new Date();
      await Promise.all([...inUse].map((f) => utimes(f, now, now)));
      Object.assign(job, { status: "finishing", detail: "Putting it together", progress: 0 });
      await finish({ pieces: pieces.map((s) => s.file), sound, list, output, profile, size, inset, fps: project.fps, frames, gentle, signal, onProgress: (p) => (job.progress = p) });
      Object.assign(job, { status: "checking", detail: "Checking the finished file", progress: null });
      const [info, seen] = await Promise.all([probe(output), inspect(output, signal)]);
      const expected = frames / project.fps;
      if (info.kind !== "video" || Math.abs(info.duration! - expected) > 0.1) throw new Error(`The finished file is ${info.duration?.toFixed(2)}s long but should be ${expected.toFixed(2)}s.`);
      if (info.width !== size.width || info.height !== size.height) throw new Error(`The finished file is ${info.width} × ${info.height} but should be ${size.width} × ${size.height}.`);
      job.report = [...checkFile(project, seen, profile, !!sound), ...checkProject(saved, assets, profile).filter((f) => f.level === "problem")];
      signal.throwIfAborted();
      await rename(output, path.join(dir, file));
      job.result = { width: info.width!, height: info.height!, seconds: info.duration!, bytes: (await stat(path.join(dir, file))).size, took: (Date.now() - began) / 1000 };
      Object.assign(job, { status: "done", detail: "Finished", progress: 1 });
      await rm(list, { force: true });
      await tidyPieces(kept, inUse);
    } catch (e) {
      await Promise.all([output, list].map((f) => rm(f, { force: true })));
      if (job.status === "done") return void console.error("Tidying up after an export failed:", e);
      if (signal.aborted) Object.assign(job, { status: "cancelled", detail: "Cancelled", progress: null });
      else {
        console.error("Export failed:", e);
        Object.assign(job, { status: "failed", detail: "Export failed", progress: null, error: (e as Error).message.slice(0, 500) });
      }
    }
  });
  return job;
}
