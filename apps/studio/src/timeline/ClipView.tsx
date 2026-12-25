/** How one clip looks on the timeline: filmstrip, waveform or text. */
import { memo, useEffect, useRef, useState } from "react";
import { PEAKS_PER_SECOND } from "./peaks.ts";
import type { Footage } from "../../../../packages/project-schema/footage.ts";
import { volumeAt, type Asset, type Clip } from "../../../../packages/project-schema/index.ts";
import { loadPeaks } from "./peaks.ts";

export const ROW = { video: 60, audio: 46, text: 34 } as const;
const COLORS = { video: "bg-video", image: "bg-video", audio: "bg-audio", text: "bg-text" } as const;

type Props = { clip: Clip; asset?: Asset; projectId: string; fps: number; ppf: number; height: number; viewLeft: number; viewRight: number; sound?: Footage["sound"] };

function Waveform({ clip, projectId, fps, width, height }: { clip: Extract<Clip, { sourceIn: number }>; projectId: string; fps: number; width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [peaks, setPeaks] = useState<Uint8Array | null>(null);
  useEffect(() => { let on = true; void loadPeaks(projectId, clip.assetId).then((p) => on && setPeaks(p)); return () => { on = false; }; }, [projectId, clip.assetId]);
  const w = Math.max(1, Math.min(8000, Math.floor(width)));
  useEffect(() => {
    const g = ref.current?.getContext("2d");
    if (!g || !peaks) return;
    g.clearRect(0, 0, w, height);
    g.fillStyle = "rgba(255,255,255,.62)";
    const from = (clip.sourceIn / fps) * PEAKS_PER_SECOND, span = ((clip.duration * clip.speed) / fps) * PEAKS_PER_SECOND;
    for (let x = 0; x < w; x += 2) {
      const a = Math.floor(from + (x / w) * span), b = Math.max(a + 1, Math.floor(from + ((x + 2) / w) * span));
      let v = 0;
      for (let i = a; i < b; i++) v = Math.max(v, peaks[i] ?? 0);
      const h = Math.max(1, (v / 255) * clip.volume * height);
      g.fillRect(x, height - h, 1.4, h);
    }
  }, [peaks, w, height, clip.sourceIn, clip.duration, clip.speed, clip.volume, fps]);
  return <canvas ref={ref} width={w} height={height} className="absolute bottom-0 left-0 w-full" style={{ height }} />;
}

export const ClipBody = memo(function ClipBody({ clip, asset, projectId, fps, ppf, height, viewLeft, viewRight, sound }: Props) {
  // Asked for too early, the browser would remember that there is no picture.
  const width = clip.duration * ppf, ready = asset?.status === "ready";
  const tiles = [];
  if (clip.kind === "video" && ready && asset?.thumbs) {
    const { count, width: tw, height: th } = asset.thumbs, w = (tw / th) * height;
    // Only the pictures that are actually on screen.
    const first = Math.max(0, Math.floor((viewLeft - clip.start * ppf) / w)), last = Math.min(Math.ceil(width / w), first + Math.ceil((viewRight - viewLeft) / w) + 2);
    for (let i = first; i < last; i++) {
      const second = (clip.sourceIn + ((i + 0.5) * w / ppf) * clip.speed) / fps;
      const k = Math.min(count - 1, Math.max(0, Math.floor((second / asset.duration!) * count)));
      tiles.push(<span key={i} className="absolute top-0 h-full" style={{ left: i * w, width: w, backgroundImage: `url(/media/${projectId}/${asset.id}/thumbs)`, backgroundSize: `${count * w}px 100%`, backgroundPosition: `${-k * w}px 0` }} />);
    }
  }
  const fade = (frames: number, side: "left" | "right") => frames > 0 && <span className="absolute inset-y-0 bg-black/45" style={{ [side]: 0, width: frames * ppf, clipPath: side === "left" ? "polygon(0 0,100% 0,0 100%)" : "polygon(0 0,100% 0,100% 100%)" }} />;
  return (
    <span className={`absolute inset-0 overflow-hidden rounded-[5px] ${COLORS[clip.kind]}`}>
      {tiles}
      {clip.kind === "image" && ready && <span className="absolute inset-0 bg-repeat-x" style={{ backgroundImage: `url(/media/${projectId}/${asset.id}/thumbs)`, backgroundSize: "auto 100%" }} />}
      {"sourceIn" in clip && ready && asset?.hasAudio && <Waveform clip={clip} projectId={projectId} fps={fps} width={width} height={clip.kind === "audio" ? height - 16 : 16} />}
      {clip.kind === "audio" && sound?.bpm && ppf * fps * 60 / sound.bpm / clip.speed > 5 && sound.beats.map((b, i) => {
        const x = ((b * fps - clip.sourceIn) / clip.speed) * ppf, strong = (i - sound.strong) % 4 === 0;
        return x > 0 && x < width && x + clip.start * ppf > viewLeft - 50 && x + clip.start * ppf < viewRight + 50 && <span key={i} className={`absolute bottom-0 w-px ${strong ? "h-3 bg-lamp" : "h-1.5 bg-lamp/60"}`} style={{ left: x }} />;
      })}
      {"volumePoints" in clip && clip.volumePoints.length > 0 && <svg aria-hidden className="absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none">
        <polyline fill="none" stroke="#ffb454" strokeWidth={1.5} vectorEffect="non-scaling-stroke" points={[0, ...clip.volumePoints.map((v) => (v.at - clip.sourceIn) / clip.speed).filter((f) => f > 0 && f < clip.duration), clip.duration].map((f) => `${(f / clip.duration) * 100},${96 - volumeAt(clip, f) * 90}`).join(" ")} /></svg>}
      {fade(clip.fadeIn, "left")}{fade(clip.fadeOut, "right")}
      <span className={`absolute top-0 left-0 max-w-full truncate px-2 leading-5 text-[11px] ${clip.kind === "video" || clip.kind === "image" ? "rounded-br bg-black/60" : ""}`}>
        {clip.kind === "text" ? clip.text.replace(/\s+/g, " ") || "Empty text" : clip.name}{"speed" in clip && clip.speed !== 1 ? ` (${clip.speed}×)` : ""}</span>
    </span>
  );
});
