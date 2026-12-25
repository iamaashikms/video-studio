/** Local media work through FFmpeg/FFprobe. Originals are only ever read. */
import { spawn } from "node:child_process";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Asset } from "../project-schema/index.ts";

export const THUMB_HEIGHT = 96;
export const PEAKS_PER_SECOND = 50;

export type RunOptions = { cwd?: string; signal?: AbortSignal; onSeconds?: (s: number) => void; onErrorText?: (text: string) => void };

export function run(cmd: string, args: string[], { signal, onSeconds, onErrorText, cwd }: RunOptions = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], signal, cwd });
    const out: Buffer[] = [];
    let err = "";
    child.stdout.on("data", (d: Buffer) => {
      if (!onSeconds) return void out.push(d);
      const m = [...d.toString().matchAll(/out_time_us=(\d+)/g)].at(-1);
      if (m) onSeconds(Number(m[1]) / 1e6);
    });
    child.stderr.on("data", (d: Buffer) => { onErrorText?.(d.toString()); err = (err + d).slice(-4000); });
    child.on("error", (e: NodeJS.ErrnoException) =>
      reject(e.code === "ENOENT" ? new Error(`${cmd} is not installed on this computer.`) : e));
    child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(err.trim() || `${cmd} stopped (${code})`))));
  });
}
const ffmpeg = (args: string[], o?: RunOptions) =>
  run("ffmpeg", ["-nostdin", "-y", "-v", "error", ...(o?.onSeconds ? ["-progress", "pipe:1"] : []), ...args], o);

/** Writes to a temporary name first, so a half-made file is never mistaken for a finished one. */
async function produce(target: string, make: (tmp: string) => Promise<unknown>) {
  const ext = path.extname(target);
  const tmp = `${target.slice(0, -ext.length)}.partial${ext}`;
  try {
    await make(tmp);
    await rename(tmp, target);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}

export type Probe = Pick<Asset, "kind" | "duration" | "width" | "height" | "fps" | "codec" | "hdr" | "hasAudio" | "needsMaster"> & { rotation: number };

const ratio = (s?: string) => {
  const [a, b] = (s ?? "").split("/").map(Number);
  return a && b ? a / b : null;
};
const STANDARD_FPS = [24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60, 100, 120, 240];

export async function probe(file: string): Promise<Probe> {
  let data: any;
  try {
    data = JSON.parse((await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file])).toString());
  } catch (e) {
    if (/not installed/.test((e as Error).message)) throw e;
    throw new Error("This file isn't a video, sound or image that can be read.");
  }
  const streams: any[] = data.streams ?? [];
  const audio = streams.find((s) => s.codec_type === "audio");
  const video = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  if (!video && !audio) throw new Error("This file has no picture or sound.");
  const seconds = (s: any) => { const n = Number(s?.duration ?? data.format?.duration); return Number.isFinite(n) && n > 0 ? n : null; };
  const formats = String(data.format?.format_name ?? "");
  const none = { width: null, height: null, fps: null, hdr: false, needsMaster: false, rotation: 0 };
  if (!video) {
    if (!seconds(audio)) throw new Error("The length of this sound file couldn't be read.");
    return { ...none, kind: "audio", duration: seconds(audio), codec: audio.codec_name, hasAudio: true };
  }
  const rotation = Math.round((((Number(video.side_data_list?.find((d: any) => d.rotation != null)?.rotation ?? 0) % 360) + 360) % 360) / 90) * 90 % 360;
  const [width, height] = rotation % 180 ? [video.height, video.width] : [video.width, video.height];
  const still = /image2|_pipe/.test(formats) || (/heif|avif/.test(formats) && !seconds(video));
  if (still) return { ...none, kind: "image", duration: null, width, height, codec: video.codec_name, hasAudio: false };
  if (!seconds(video)) throw new Error("The length of this video couldn't be read.");
  const average = ratio(video.avg_frame_rate) ?? ratio(video.r_frame_rate) ?? 30;
  const fps = STANDARD_FPS.find((f) => Math.abs(f - average) / f < 0.0005) ?? STANDARD_FPS.reduce((a, b) => (Math.abs(b - average) < Math.abs(a - average) ? b : a));
  const hdr = ["arib-std-b67", "smpte2084"].includes(video.color_transfer);
  const variable = Math.abs((ratio(video.r_frame_rate) ?? average) - average) / average > 0.01;
  const plain = video.codec_name === "h264" && video.pix_fmt === "yuv420p" && /mp4/.test(formats)
    && !hdr && !rotation && !variable && Math.abs(Number(video.start_time ?? 0)) < 0.02;
  return { kind: "video", duration: seconds(video), width, height, fps, codec: video.codec_name, hdr, hasAudio: !!audio, needsMaster: !plain, rotation };
}

/** Converts any video to upright, constant-rate, standard-colour H.264. */
async function convertVideo(input: string, output: string, info: Probe, opts: { maxShort: number; maxLong: number; maxFps: number; quality: string[] } & RunOptions) {
  const w = info.width!, h = info.height!;
  const k = Math.min(1, opts.maxShort / Math.min(w, h), opts.maxLong / Math.max(w, h));
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  const [outW, outH] = [even(w * k), even(h * k)];
  const sideways = info.rotation % 180 !== 0;
  const [codedW, codedH] = sideways ? [outH, outW] : [outW, outH];
  const turn = { 0: [], 90: ["transpose=cclock"], 180: ["hflip", "vflip"], 270: ["transpose=clock"] }[info.rotation as 0 | 90 | 180 | 270]!;
  const fps = `fps=${Math.min(info.fps!, opts.maxFps).toFixed(5)}`;
  const vt = `scale_vt=w=${codedW}:h=${codedH}:color_matrix=bt709:color_primaries=bt709:color_transfer=bt709`;
  const tags = "setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709";
  // The rotation tag is cleared and applied by hand: hardware frames skip automatic rotation.
  const upright = ["-display_rotation:v:0", "0"];
  const attempts: { before: string[]; filters: string[] }[] = info.hdr
    ? [
        { before: ["-hwaccel", "videotoolbox", "-hwaccel_output_format", "videotoolbox_vld"], filters: [vt, "hwdownload", "format=p010le", ...turn, tags] },
        { before: ["-init_hw_device", "videotoolbox=vt", "-filter_hw_device", "vt"], filters: ["format=p010le", "hwupload", vt, "hwdownload", "format=p010le", ...turn, tags] },
      ]
    : [
        { before: ["-hwaccel", "videotoolbox"], filters: [`scale=${codedW}:${codedH}`, ...turn] },
        { before: [], filters: [`scale=${codedW}:${codedH}`, ...turn] },
      ];
  let failure: unknown;
  for (const a of attempts) {
    try {
      return await produce(output, (tmp) => ffmpeg([
        ...a.before, ...upright, "-i", input, "-map", "0:v:0", "-map", "0:a:0?",
        "-vf", [...a.filters, "setsar=1", fps, "format=yuv420p"].join(","),
        "-c:v", "h264_videotoolbox", ...opts.quality, "-tag:v", "avc1",
        "-c:a", "aac", "-ac", "2", "-ar", "48000", "-map_metadata", "-1", "-movflags", "+faststart", tmp,
      ], opts));
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      failure = e;
    }
  }
  throw failure;
}

export const cacheFile = (dir: string, assetId: string, what: "proxy.mp4" | "proxy.m4a" | "proxy.jpg" | "master.mp4" | "thumbs.jpg" | "peaks") =>
  path.join(dir, "cache", `${assetId}-${what}`);

export const exists = (f: string) => stat(f).then(() => true, () => false);

/** What the editor plays and draws for a file that is ready. */
const preparedFiles = (dir: string, a: Asset) => a.kind === "video" ? [cacheFile(dir, a.id, "proxy.mp4"), cacheFile(dir, a.id, "thumbs.jpg"), ...(a.hasAudio ? [cacheFile(dir, a.id, "peaks")] : [])]
  : a.kind === "audio" ? [cacheFile(dir, a.id, "proxy.m4a"), cacheFile(dir, a.id, "peaks")]
  : /\.hei[cf]$/i.test(a.file) ? [cacheFile(dir, a.id, "proxy.jpg")] : [];
export const isPrepared = async (dir: string, a: Asset) => (await Promise.all(preparedFiles(dir, a).map(exists))).every(Boolean);

/** Everything the editor needs to show an asset: preview copy, filmstrip, waveform. */
export async function analyse(dir: string, asset: Asset): Promise<Partial<Asset>> {
  const original = path.join(dir, "media", asset.file);
  await mkdir(path.join(dir, "cache"), { recursive: true });
  const heic = /\.hei[cf]$/i.test(asset.file);
  if (heic) {
    await produce(cacheFile(dir, asset.id, "proxy.jpg"), (tmp) =>
      run("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "95", original, "--out", tmp]));
  }
  const { rotation, ...info } = await probe(heic ? cacheFile(dir, asset.id, "proxy.jpg") : original);
  if (info.kind === "image") return { ...info, thumbs: null };

  const proxy = cacheFile(dir, asset.id, info.kind === "video" ? "proxy.mp4" : "proxy.m4a");
  if (!(await exists(proxy))) {
    if (info.kind === "video") {
      await convertVideo(original, proxy, { ...info, rotation }, {
        maxShort: 720, maxLong: 1600, maxFps: 60, quality: ["-b:v", "5M", "-g", "15", "-b:a", "160k"],
      });
    } else {
      await produce(proxy, (tmp) => ffmpeg(["-i", original, "-map", "0:a:0", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-map_metadata", "-1", "-movflags", "+faststart", tmp]));
    }
  }
  let thumbs: Asset["thumbs"] = null;
  if (info.kind === "video") {
    const count = Math.max(1, Math.min(60, Math.ceil(info.duration!)));
    const width = Math.max(2, Math.round((info.width! / info.height!) * THUMB_HEIGHT));
    thumbs = { count, width, height: THUMB_HEIGHT };
    await produce(cacheFile(dir, asset.id, "thumbs.jpg"), (tmp) =>
      ffmpeg(["-i", proxy, "-vf", `fps=${count / info.duration!},scale=${width}:${THUMB_HEIGHT},tile=${count}x1`, "-frames:v", "1", "-q:v", "4", tmp]));
  }
  if (info.hasAudio) {
    const pcm = await run("ffmpeg", ["-nostdin", "-v", "error", "-i", proxy, "-map", "0:a:0", "-ac", "1", "-ar", "8000", "-f", "s16le", "pipe:1"]);
    const step = 8000 / PEAKS_PER_SECOND;
    const samples = Math.floor(pcm.length / 2);
    const peaks = new Uint8Array(Math.ceil(samples / step));
    for (let i = 0; i < samples; i++) {
      const v = Math.min(255, Math.abs(pcm.readInt16LE(i * 2)) >> 7);
      const k = Math.floor(i / step);
      if (v > peaks[k]!) peaks[k] = v;
    }
    await writeFile(cacheFile(dir, asset.id, "peaks"), peaks);
  }
  return { ...info, thumbs };
}

/** Full-quality copy for export, only for sources the renderer can't use directly. */
export async function ensureMaster(dir: string, asset: Asset, opts: RunOptions): Promise<void> {
  const master = cacheFile(dir, asset.id, "master.mp4");
  if (!asset.needsMaster || (await exists(master))) return;
  const original = path.join(dir, "media", asset.file);
  await convertVideo(original, master, await probe(original), {
    maxShort: 2160, maxLong: 3840, maxFps: 240, quality: ["-q:v", "80", "-g", "30", "-b:a", "320k"], ...opts,
  });
}

export async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await readFile(file, "utf8"));
}
