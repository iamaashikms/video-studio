/** A video or photo with its colour, effects and slow movement. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { cancelRender, continueRender, delayRender, getRemotionEnvironment, random, useCurrentFrame } from "remotion";
import type { PictureClip } from "../project-schema/index.ts";
import { parseCube, type Cube } from "../looks/cube.ts";
import { needsPixels, paint, type Source } from "./pixels.ts";

const cubes = new Map<string, Promise<Cube>>();
function useCube(url: string | null): Cube | null {
  const [got, setGot] = useState<{ url: string; cube: Cube } | null>(null);
  useLayoutEffect(() => {
    if (!url) return;
    const handle = delayRender(`Loading the LUT ${url}`);
    let on = true;
    let p = cubes.get(url);
    if (!p) cubes.set(url, (p = fetch(url).then(async (r) => { if (!r.ok) throw new Error("A LUT used in this video is missing."); return parseCube(await r.text()); })));
    p.then((cube) => { if (on) setGot({ url, cube }); continueRender(handle); }, (e) => {
      cubes.delete(url);
      if (getRemotionEnvironment().isRendering) cancelRender(e); else console.error(e);
    });
    return () => { on = false; continueRender(handle); };
  }, [url]);
  return got?.url === url ? got.cube : null;
}

export const smooth = (t: number) => t * t * (3 - 2 * t);

/** Movement of the picture inside its own box. `total` includes any frames it plays on under the next clip. */
function movement(clip: PictureClip, frame: number, total: number, unit: number): CSSProperties {
  const { type, amount } = clip.motion, { shake, blur } = clip.effects, parts: string[] = [];
  if (type !== "none") {
    const p = Math.min(1, frame / Math.max(1, total - 1)), reach = 0.04 + 0.26 * amount;
    if (type === "push-in") parts.push(`scale(${1 + reach * p})`);
    else if (type === "pull-out") parts.push(`scale(${1 + reach * (1 - p)})`);
    else {
      // Enlarged just enough that the edge never shows.
      const side = (p - 0.5) * reach * 100 * (type === "pan-left" || type === "pan-up" ? 1 : -1);
      parts.push(type === "pan-left" || type === "pan-right" ? `translateX(${side}%)` : `translateY(${side}%)`, `scale(${1 + reach})`);
    }
  }
  if (shake > 0) {
    const wave = (n: number) => Math.sin(frame * 0.31 * n + random(`a${n}`) * 9) * 0.6 + Math.sin(frame * 0.83 * n + random(`b${n}`) * 9) * 0.4;
    parts.push(`translate(${wave(1) * 26 * shake * unit}px, ${wave(1.27) * 26 * shake * unit}px) rotate(${wave(0.8) * 0.9 * shake}deg) scale(${1 + 0.09 * shake})`);
  }
  if (blur > 0) parts.push(`scale(${1 + 0.06 * blur})`);
  return { transform: parts.join(" ") || undefined, filter: blur > 0 ? `blur(${blur * 40 * unit}px)` : undefined };
}

export function Picture({ clip, total, unit, lutUrl, children }: {
  clip: PictureClip; total: number; unit: number; lutUrl: string | null;
  /** Draws the media element; `onFrame` must be called whenever it shows a new picture. */
  children: (style: CSSProperties, onFrame: ((s: Source) => void) | undefined) => ReactElement;
}) {
  const frame = useCurrentFrame(), canvas = useRef<HTMLCanvasElement>(null), last = useRef<Source | null>(null);
  const cube = useCube(lutUrl), active = needsPixels(clip.grade, clip.effects), waiting = !!lutUrl && !cube;
  const now = useRef({ clip, cube, frame }); now.current = { clip, cube, frame };
  const failed = useRef(false);
  const draw = useCallback(() => {
    if (!canvas.current || !last.current || failed.current) return;
    const { clip: c, cube: k, frame: f } = now.current;
    try { paint(canvas.current, last.current, c.grade, c.effects, k, f); }
    catch (e) { failed.current = true; if (getRemotionEnvironment().isRendering) cancelRender(e); else console.error(e); }
  }, []);
  const onFrame = useCallback((s: Source) => { last.current = s; draw(); }, [draw]);
  // Sliders, grain and flicker change the picture without the video moving on.
  useLayoutEffect(draw, [draw, clip.grade, clip.effects, cube, frame]);
  useEffect(() => { if (!active) last.current = null; }, [active]);
  const media: CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: clip.fit };
  return (
    <div data-clip-id={clip.id} style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden", pointerEvents: "auto" }}>
      <div style={{ position: "absolute", inset: 0, ...movement(clip, frame, total, unit) }}>
        {children(active && clip.kind === "image" && !waiting ? { ...media, opacity: 0 } : media, active ? onFrame : undefined)}
        {active && <canvas ref={canvas} style={media} />}
      </div>
    </div>
  );
}
