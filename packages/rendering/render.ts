/** Draws pieces of the video and its soundtrack to files, with several copies of Chrome at once. */
import { bundle } from "@remotion/bundler";
import { makeCancelSignal, openBrowser, renderMedia, selectComposition } from "@remotion/renderer";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { rename, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { APPLE_VIDEO, GRAPHICS, chrome } from "../media-engine/platform.ts";
import type { TimelineProps } from "./Timeline.tsx";

let bundled: Promise<string> | null = null;
/** Packs the picture engine once per app start. */
const getBundle = () => (bundled ??= bundle({
  entryPoint: path.join(import.meta.dirname, "entry.tsx"),
}).catch((e) => { bundled = null; throw e; }));

/** Changes whenever the drawing code does, so pieces drawn by an older version are never reused. */
export const ENGINE = (() => {
  const h = createHash("sha256"), root = path.join(import.meta.dirname, "..");
  for (const dir of ["rendering", "looks", "project-schema"]) for (const f of readdirSync(path.join(root, dir)).sort()) h.update(f).update(readFileSync(path.join(root, dir, f)));
  return h.update(readFileSync(path.join(root, "../package.json"))).digest("hex").slice(0, 16);
})();

const CHROME = chrome();
/** Uses the Chrome that's already installed; otherwise Remotion fetches its own copy. */
const browser = {
  ...(CHROME ? { browserExecutable: CHROME, chromeMode: "chrome-for-testing" as const } : {}),
  chromiumOptions: { gl: GRAPHICS },
};

/**
 * Chrome takes pictures one at a time however many tabs it has, so speed comes from
 * running several copies of it. Each needs about two processor cores and 2 GB.
 */
export const workers = (gentle: boolean) => gentle ? 1 : Math.max(1, Math.min(6, Math.floor(os.cpus().length / 2), Math.floor(os.totalmem() / 4e9)));

export type Piece = { from: number; to: number; file: string };

/** Draws pieces of the picture, and the whole soundtrack if asked. Each file appears only once it is complete. */
export async function renderPieces(opts: {
  props: TimelineProps; pieces: Piece[]; sound: string | null; short: number; gentle: boolean; signal: AbortSignal; onFrames: (done: number) => void;
}) {
  const { pieces, signal } = opts;
  if (!pieces.length && !opts.sound) return;
  const serveUrl = await getBundle(), inputProps = opts.props as unknown as Record<string, unknown>;
  signal.throwIfAborted();
  // One failure or a cancel stops all of them.
  const stop = new AbortController(), both = AbortSignal.any([signal, stop.signal]);
  const todo: ({ sound: string } | Piece)[] = [...(opts.sound ? [{ sound: opts.sound }] : []), ...pieces];
  const done = new Map<unknown, number>(), count = (k: unknown, n: number) => { done.set(k, n); opts.onFrames([...done.values()].reduce((a, b) => a + b, 0)); };

  const work = async () => {
    const puppeteerInstance = await openBrowser("chrome", browser);
    try {
      const composition = await selectComposition({ serveUrl, id: "timeline", inputProps, puppeteerInstance, ...browser });
      for (let job; (job = todo.shift()); ) {
        both.throwIfAborted();
        const { cancelSignal, cancel } = makeCancelSignal();
        both.addEventListener("abort", cancel, { once: true });
        const target = "sound" in job ? job.sound : job.file, ext = path.extname(target), partial = `${target.slice(0, -ext.length)}.partial${ext}`;
        const shared = { serveUrl, composition, inputProps, puppeteerInstance, ...browser, cancelSignal, outputLocation: partial, overwrite: true };
        try {
          if ("sound" in job) await renderMedia({ ...shared, codec: "wav" });
          else {
            const piece = job, draw = (how: object) => renderMedia({
              ...shared, codec: "h264", muted: true, concurrency: 1, frameRange: [piece.from, piece.to - 1], imageFormat: "jpeg", jpegQuality: 95, pixelFormat: "yuv420p", colorSpace: "bt709",
              scale: opts.short / Math.min(composition.width, composition.height), onProgress: ({ renderedFrames }) => count(piece, renderedFrames), ...how,
            });
            // Kept far above the final quality, because the finished file is made from this.
            const processor = () => draw({ hardwareAcceleration: "disable", crf: 12, x264Preset: "veryfast" });
            if (!APPLE_VIDEO) await processor();
            else await draw({ hardwareAcceleration: "required", videoBitrate: `${Math.round(50 * Math.max(0.4, (opts.short / 1080) ** 1.3))}M` })
              .catch((e) => { both.throwIfAborted(); console.warn("The graphics chip couldn't encode this piece, using the processor:", (e as Error).message.slice(0, 200)); return processor(); });
            count(piece, piece.to - piece.from);
          }
          await rename(partial, target);
        } catch (e) { await rm(partial, { force: true }); throw e; }
        finally { both.removeEventListener("abort", cancel); }
      }
    } catch (e) { stop.abort(e); throw e; }
    finally { await puppeteerInstance.close({ silent: true }); }
  };
  const results = await Promise.allSettled(Array.from({ length: Math.min(workers(opts.gentle), todo.length) }, work));
  signal.throwIfAborted();
  if (stop.signal.aborted) throw stop.signal.reason;
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
}
