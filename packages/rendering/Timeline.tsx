/**
 * The one description of how a project looks and sounds. The editor preview and
 * the exporter both draw this component, so an export matches the timeline.
 */
import type { ReactNode } from "react";
import { AbsoluteFill, Freeze, Html5Audio, Img, OffthreadVideo, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { clipEnd, isAudible, isPicture, volumeAt, type Asset, type Clip, type PictureClip, type Project, type Transition, type VideoClip } from "../project-schema/index.ts";
import { poseAt } from "../project-schema/pose.ts";
import { before } from "../looks/commands.ts";
import { Picture } from "./Picture.tsx";
import { Text } from "./Text.tsx";
import { transitionLook } from "./transitions.ts";

export type TimelineProps = {
  project: Project;
  assets: Asset[];
  /** Server address; empty in the editor, where media is on the same origin. */
  base: string;
  variant: "proxy" | "master";
};

export const mediaUrl = (base: string, projectId: string, assetId: string, variant: string) =>
  `${base}/media/${projectId}/${assetId}/${variant}`;

/** 0..1 multiplier shared by picture opacity and sound volume. */
export function fadeAt(frame: number, c: Pick<Clip, "duration" | "fadeIn" | "fadeOut">) {
  const up = c.fadeIn > 0 ? Math.min(1, Math.max(0, frame / c.fadeIn)) : 1;
  const down = c.fadeOut > 0 ? Math.min(1, Math.max(0, (c.duration - 1 - frame) / c.fadeOut)) : 1;
  return Math.min(up, down);
}

function Placed({ clip, hidden, children }: { clip: Exclude<Clip, { kind: "audio" }>; hidden: boolean; children: ReactNode }) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig(), at = poseAt(clip, frame);
  return (
    <AbsoluteFill style={{
      justifyContent: "center", alignItems: "center", pointerEvents: "none",
      visibility: hidden ? "hidden" : "visible", opacity: at.opacity * fadeAt(frame, clip),
      transform: `translate(${at.x * width}px, ${at.y * height}px) rotate(${at.rotation}deg) scale(${at.scale})`,
    }}>
      {children}
    </AbsoluteFill>
  );
}

/** How the new clip and the one before it are placed while one takes over. */
function Takeover({ of, from, frameOf, solid, children }: { of: Transition | null; from: Transition | null; /** First frame of the clip that follows, counted in this clip's frames. */ frameOf: number; solid: { of: boolean; from: boolean }; children: ReactNode }) {
  const frame = useCurrentFrame(), { width, height } = useVideoConfig(), unit = Math.min(width, height) / 1080;
  const arriving = of && frame < of.length ? transitionLook(of, frame / of.length, frame, unit, solid.of) : null;
  const leaving = from && frame >= frameOf ? transitionLook(from, Math.min(1, (frame - frameOf) / from.length), frame - frameOf, unit, solid.from) : null;
  const style = arriving?.incoming ?? leaving?.outgoing;
  return <>
    <AbsoluteFill style={{ pointerEvents: "none", ...style }}>{children}</AbsoluteFill>
    {arriving?.cover && <AbsoluteFill style={{ background: arriving.cover.color, opacity: arriving.cover.opacity, pointerEvents: "none" }} />}
  </>;
}

export function Timeline({ project, assets, base, variant }: TimelineProps) {
  const byId = new Map(assets.map((a) => [a.id, a])), unit = Math.min(project.width, project.height) / 1080;
  const lutUrl = (c: PictureClip) => (c.grade.lut ? `${base}/media/${project.id}/luts/${c.grade.lut}` : null);
  /** The last frame there is footage for, counted from the clip's start. */
  const lastFrame = (c: VideoClip, a: Asset) => Math.max(0, Math.floor(((a.duration ?? Infinity) * project.fps - c.sourceIn) / c.speed + 1e-6) - 1);
  return (
    <AbsoluteFill style={{ backgroundColor: "#000", overflow: "hidden" }}>
      {[...project.tracks].reverse().map((track) => track.clips.map((clip) => {
        const next = isPicture(clip) ? track.clips.find((c) => isPicture(c) && c.transition && c.start === clipEnd(clip)) as PictureClip | undefined : undefined;
        // This clip plays on underneath while the next one takes over.
        const tail = next?.transition ? Math.min(next.transition.length, next.duration) : 0, total = clip.duration + tail;
        const covers = (c: PictureClip) => c.fit === "cover" && !c.keys.length && c.scale >= 1 && !c.x && !c.y && !c.rotation && c.opacity === 1 && !["png", "webp", "gif"].includes(byId.get(c.assetId)?.codec ?? "");
        const audible = isAudible(project, track);
        const asset = "assetId" in clip ? byId.get(clip.assetId) : undefined;
        let content: ReactNode;
        if (clip.kind === "text") {
          content = <Placed clip={clip} hidden={track.hidden}><Text clip={clip} /></Placed>;
        } else if (asset?.status !== "ready") {
          if (clip.kind === "audio") return null;
          content = (
            <AbsoluteFill style={{ background: "#1d1b19", color: "#a39b91", alignItems: "center", justifyContent: "center", fontFamily: "Helvetica Neue", fontSize: project.width / 24 }}>
              {asset?.status === "processing" ? "Preparing this clip…" : "This clip's file is missing"}
            </AbsoluteFill>
          );
        } else {
          const src = mediaUrl(base, project.id, asset.id, variant);
          if (clip.kind === "image") {
            content = <Placed clip={clip} hidden={track.hidden}><Picture clip={clip} total={total} unit={unit} lutUrl={lutUrl(clip)}>{(style, onFrame) => <Img src={src} style={style} onImageFrame={onFrame} />}</Picture></Placed>;
          } else {
            const media = {
              src, trimBefore: Math.round(clip.sourceIn), playbackRate: clip.speed,
              // The sound still changes exactly at the cut.
              volume: (f: number) => f >= clip.duration ? 0 : track.volume * volumeAt(clip, f) * fadeAt(f, clip),
              pauseWhenBuffering: true,
            };
            content = clip.kind === "audio"
              ? audible ? <Html5Audio {...media} /> : null
              : (
                <Placed clip={clip} hidden={track.hidden}>
                  <Picture clip={clip} total={total} unit={unit} lutUrl={lutUrl(clip)}>{(style, onFrame) => (
                    <Freeze frame={lastFrame(clip, asset)} active={(f) => f > lastFrame(clip, asset)}>
                      <OffthreadVideo {...media} muted={!audible || !asset.hasAudio} style={style} onVideoFrame={onFrame as ((s: CanvasImageSource) => void) | undefined} />
                    </Freeze>
                  )}</Picture>
                </Placed>
              );
          }
        }
        return (
          <Sequence key={clip.id} from={clip.start} durationInFrames={total} name={clip.name} premountFor={project.fps} style={{ pointerEvents: "none" }}>
            {isPicture(clip) ? <Takeover of={before(track.clips, clip) ? clip.transition : null} from={next?.transition ?? null} frameOf={clip.duration} solid={{ of: covers(clip), from: !!next && covers(next) }}>{content}</Takeover> : content}
          </Sequence>
        );
      }))}
    </AbsoluteFill>
  );
}
