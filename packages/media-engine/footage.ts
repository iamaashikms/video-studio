/** Finds shot changes and measures picture and sound, all on this computer. */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Asset } from "../project-schema/index.ts";
import type { Footage } from "../project-schema/footage.ts";
import { BEAT_RATE, findBeats } from "../sound/beats.ts";
import { PEAKS_PER_SECOND, cacheFile, exists, run } from "./index.ts";

const SHORTEST_SHOT = 0.2;
const r = (n: number) => Math.round(n * 1000) / 1000;

export async function measure(dir: string, asset: Asset, signal?: AbortSignal): Promise<Footage> {
  const result: Footage = { version: 1, assetId: asset.id, cuts: [], samples: [], loudness: [], look: null, style: null, sound: null, colour: null, speech: null };
  if (asset.kind === "video") {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "video-studio-"));
    try {
      await run("ffmpeg", ["-nostdin", "-v", "error", "-i", cacheFile(dir, asset.id, "proxy.mp4"), "-an", "-vf",
        "scale=320:-2,scdet=threshold=10,metadata=print:key=lavfi.scd.time:file=cuts.txt,fps=2,signalstats,blurdetect,metadata=print:file=samples.txt", "-f", "null", "-"], { signal, cwd: tmp });
      for (const m of (await readFile(path.join(tmp, "cuts.txt"), "utf8")).matchAll(/scd\.time=([\d.]+)/g)) {
        const t = Number(m[1]);
        if (t - (result.cuts.at(-1) ?? 0) >= SHORTEST_SHOT && asset.duration! - t >= SHORTEST_SHOT) result.cuts.push(r(t));
      }
      for (const block of (await readFile(path.join(tmp, "samples.txt"), "utf8")).split(/^frame:/m).slice(1)) {
        const get = (key: string) => { const n = Number(block.match(new RegExp(`${key}[=:]([\\d.]+)`))?.[1]); return Number.isFinite(n) ? r(n) : 0; };
        result.samples.push({ t: get("pts_time"), light: get("YAVG"), blur: get("lavfi.blur"), motion: get("YDIF") });
      }
    } finally { await rm(tmp, { recursive: true, force: true }); }
  }
  const peaks = cacheFile(dir, asset.id, "peaks");
  if (asset.hasAudio && (await exists(peaks))) {
    const data = await readFile(peaks);
    for (let i = 0; i < data.length; i += PEAKS_PER_SECOND) {
      const part = data.subarray(i, i + PEAKS_PER_SECOND);
      result.loudness.push(Math.round((part.reduce((a, b) => a + b, 0) / part.length / 255) * 100) / 100);
    }
  }
  if (asset.hasAudio) result.sound = await measureSound(dir, asset, signal);
  return result;
}

/** Brightness and average colour, about twice a second and at most 120 times per file. */
export async function measureColour(dir: string, asset: Asset, signal?: AbortSignal): Promise<NonNullable<Footage["colour"]>> {
  const heic = /\.hei[cf]$/i.test(asset.file), still = asset.kind === "image", rate = still ? 1 : Math.min(2, 120 / asset.duration!), side = 32;
  const file = still ? (heic ? cacheFile(dir, asset.id, "proxy.jpg") : path.join(dir, "media", asset.file)) : cacheFile(dir, asset.id, "proxy.mp4");
  const raw = await run("ffmpeg", ["-nostdin", "-v", "error", "-i", file, "-map", "0:v:0", "-vf", `${still ? "" : `fps=${rate}:round=down,`}scale=${side}:${side}:flags=area,format=rgb24`, ...(still ? ["-frames:v", "1"] : []), "-f", "rawvideo", "pipe:1"], { signal });
  const per = side * side * 3;
  return Array.from({ length: Math.floor(raw.length / per) }, (_, i) => {
    const px = raw.subarray(i * per, (i + 1) * per), light: number[] = [], sum = [0, 0, 0];
    for (let k = 0; k < per; k += 3) { for (let c = 0; c < 3; c++) sum[c]! += px[k + c]!; light.push((0.2126 * px[k]! + 0.7152 * px[k + 1]! + 0.0722 * px[k + 2]!) / 255); }
    light.sort((a, b) => a - b);
    const at = (q: number) => r(light[Math.floor(q * (light.length - 1))]!), mean = (c: number) => Math.max(0.004, r(sum[c]! / (per / 3) / 255));
    return { t: r(i / rate), low: at(0.05), mid: at(0.5), high: at(0.95), r: mean(0), g: mean(1), b: mean(2) };
  });
}

/** Loudness as heard (LUFS), and the beat if it is music. */
export async function measureSound(dir: string, asset: Asset, signal?: AbortSignal): Promise<NonNullable<Footage["sound"]>> {
  const file = cacheFile(dir, asset.id, asset.kind === "video" ? "proxy.mp4" : "proxy.m4a");
  const log = (await run("ffmpeg", ["-nostdin", "-v", "error", "-i", file, "-map", "0:a:0", "-af", "ebur128=metadata=1,ametadata=print:key=lavfi.r128.I:file=-", "-f", "null", "-"], { signal })).toString();
  const lufs = Number(log.trim().split("\n").at(-1)?.split("=")[1]);
  let beat = { bpm: null as number | null, beats: [] as number[], strong: 0 };
  if (asset.kind === "audio" && asset.duration! >= 5) {
    const pcm = await run("ffmpeg", ["-nostdin", "-v", "error", "-i", file, "-t", "1200", "-map", "0:a:0", "-ac", "1", "-ar", String(BEAT_RATE), "-f", "f32le", "pipe:1"], { signal });
    beat = findBeats(new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length - (pcm.length % 4))));
  }
  // -70 is the meter's floor: nothing to hear.
  return { lufs: Number.isFinite(lufs) && lufs > -69 ? r(lufs) : null, ...beat };
}

/** Times worth looking at: every shot at least once, long shots several times. */
export function pictureTimes(seconds: number, cuts: number[], most = 20): number[] {
  const step = Math.max(2, seconds / most), edges = [0, ...cuts, seconds];
  const times = edges.slice(1).flatMap((end, i) => {
    const start = edges[i]!, n = Math.max(1, Math.round((end - start) / step));
    return Array.from({ length: n }, (_, k) => r(start + ((k + 0.5) * (end - start)) / n));
  });
  return times.length <= most ? times : Array.from({ length: most }, (_, i) => times[Math.floor(((i + 0.5) * times.length) / most)]!);
}

/** A small JPEG still, at most 512 pixels on its longer side. */
export const picture = (dir: string, asset: Asset, t: number, signal?: AbortSignal): Promise<Buffer> => {
  const heic = /\.hei[cf]$/i.test(asset.file);
  const file = asset.kind === "video" ? cacheFile(dir, asset.id, "proxy.mp4") : heic ? cacheFile(dir, asset.id, "proxy.jpg") : path.join(dir, "media", asset.file);
  return run("ffmpeg", ["-nostdin", "-v", "error", ...(asset.kind === "video" ? ["-ss", String(t)] : []), "-i", file, "-frames:v", "1",
    "-vf", "scale=512:512:force_original_aspect_ratio=decrease:force_divisible_by=2", "-q:v", "5", "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1"], { signal });
};
