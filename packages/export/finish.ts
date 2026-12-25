/** Turns drawn pieces and the soundtrack into the finished file, and looks at the result. */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { run } from "../media-engine/index.ts";
import { APPLE_VIDEO } from "../media-engine/platform.ts";
import type { ExportProfile } from "./profiles.ts";

export type Heard = { lufs: number | null; peak: number | null };
export type Measured = Heard & { black: { from: number; to: number }[] };
const num = (s: string | undefined) => { const n = Number(s); return s !== undefined && Number.isFinite(n) ? n : null; };

/** FFmpeg reports its measurements as text on its error stream. */
async function measure(file: string, args: string[], signal: AbortSignal): Promise<string> {
  let text = "";
  await run("ffmpeg", ["-nostdin", "-hide_banner", "-v", "info", "-nostats", "-i", file, ...args, "-f", "null", "-"], { signal, onErrorText: (t) => { text += t; } });
  return text;
}
const heard = (text: string): Heard => {
  const end = text.slice(text.lastIndexOf("Summary:"));
  const lufs = num(/I:\s+(-?[\d.]+|-inf) LUFS/.exec(end)?.[1]);
  return { lufs: lufs !== null && lufs > -69 ? lufs : null, peak: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(end)?.[1]) };
};
export const listenTo = async (file: string, signal: AbortSignal) => heard(await measure(file, ["-map", "0:a:0", "-af", "ebur128=peak=true:framelog=quiet"], signal));
export async function inspect(file: string, signal: AbortSignal): Promise<Measured> {
  const text = await measure(file, ["-map", "0:v:0", "-vf", "scale=160:-2:flags=area,blackdetect=d=0.12:pix_th=0.03:pic_th=0.995", "-map", "0:a:0", "-af", "ebur128=peak=true:framelog=quiet"], signal);
  return { ...heard(text), black: [...text.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => ({ from: Number(m[1]), to: Number(m[2]) })) };
}

const LOUD = -14;
export async function finish(opts: {
  pieces: string[]; sound: string | null; list: string; output: string; profile: ExportProfile; size: { width: number; height: number };
  /** The drawn picture has another shape and is placed inside the frame. */
  inset: boolean; fps: number; frames: number; gentle: boolean; signal: AbortSignal; onProgress: (fraction: number) => void;
}) {
  const { profile, size: { width: w, height: h }, signal, sound } = opts, seconds = opts.frames / opts.fps;
  await writeFile(opts.list, opts.pieces.map((p) => `file '${path.resolve(p).replaceAll("\\", "/").replaceAll("'", "'\\''")}'\n`).join(""));
  const time = `setpts=N/(${opts.fps}*TB)`, tidy = "setsar=1,format=yuv420p";
  const fitted = `scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos`;
  const picture = !opts.inset ? `[0:v]${time},scale=${w}:${h}:flags=lanczos,${tidy}[v]`
    : profile.fit === "bars" ? `[0:v]${time},${fitted},pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,${tidy}[v]`
    // Blurred small and enlarged again: looks the same and is many times faster.
    : `[0:v]${time},split[a][b];[b]scale=${Math.ceil(w / 16) * 2}:${Math.ceil(h / 16) * 2}:force_original_aspect_ratio=increase,crop=${Math.ceil(w / 16) * 2}:${Math.ceil(h / 16) * 2},gblur=sigma=${(Math.min(w, h) / 8 * 0.11).toFixed(2)},scale=${w}:${h}:flags=bicubic,eq=brightness=-0.12:saturation=0.8[back];[a]${fitted}[front];[back][front]overlay=(W-w)/2:(H-h)/2,${tidy}[v]`;
  let audio = "[1:a]anull[a1]";
  if (profile.loud && sound) {
    const { lufs } = await listenTo(sound, signal);
    if (lufs !== null) audio = `[1:a]volume=${Math.max(-20, Math.min(20, LOUD - lufs)).toFixed(2)}dB,aresample=192000,alimiter=limit=0.84:level=disabled:attack=2:release=80,aresample=48000[a1]`;
  }
  const small = profile.quality === "small", pixels = (w * h) / (1080 * 1920);
  const software = profile.codec === "h264" ? ["-c:v", "libx264", "-preset", opts.gentle ? "veryfast" : "fast", "-crf", small ? "25" : "18", "-profile:v", "high"] : ["-c:v", "libx265", "-preset", "fast", "-crf", small ? "27" : "20", "-tag:v", "hvc1", "-x265-params", "log-level=error"];
  // The graphics chip is far quicker for H.265 and 4K; for ordinary H.264 the processor makes better-looking, smaller files.
  const hardware = profile.codec === "h265" ? ["-c:v", "hevc_videotoolbox", "-q:v", small ? "48" : "68", "-tag:v", "hvc1"] : ["-c:v", "h264_videotoolbox", "-q:v", small ? "50" : "70", "-tag:v", "avc1"];
  const encode = (codec: string[]) => run("ffmpeg", [
    "-nostdin", "-y", "-v", "error", "-progress", "pipe:1", "-f", "concat", "-safe", "0", "-i", opts.list,
    ...(sound ? ["-i", sound] : ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]),
    "-filter_complex", `${picture};${audio};[a1]apad[a]`, "-map", "[v]", "-map", "[a]", "-t", seconds.toFixed(6), "-r", String(opts.fps), ...(opts.gentle ? ["-threads", "2"] : []),
    ...codec, "-g", String(Math.round(opts.fps * 2)), "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
    "-c:a", "aac", "-b:a", small ? "128k" : "320k", "-ar", "48000", "-ac", "2", "-map_metadata", "-1", "-movflags", "+faststart", opts.output,
  ], { signal, onSeconds: (s) => opts.onProgress(Math.min(1, s / seconds)) });
  if (APPLE_VIDEO && (profile.codec === "h265" || pixels > 1.5)) await encode(hardware).catch((e) => { signal.throwIfAborted(); console.warn("Hardware encoding wasn't possible:", (e as Error).message.slice(0, 200)); return encode(software); });
  else await encode(software);
}
