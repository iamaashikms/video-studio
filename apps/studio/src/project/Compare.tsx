/** Two versions of the video side by side. */
import { Player, type PlayerRef } from "@remotion/player";
import { Pause, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { clipEnd, findClip, projectDuration, type Project } from "../../../../packages/project-schema/index.ts";
import { Timeline } from "../../../../packages/rendering/Timeline.tsx";
import { compare } from "../../../../packages/timeline-engine/index.ts";
import { inShape } from "../../../../packages/timeline-engine/shapes.ts";
import { Modal } from "../components/ui.tsx";
import { time, useStudio } from "../store.ts";
import type { Side } from "./versions.ts";

function Half({ label, p, attach, muted }: { label: string; p: Project; attach: (r: PlayerRef | null) => void; muted: boolean }) {
  const assets = useStudio((s) => s.assets), total = projectDuration(p);
  const inputProps = useMemo(() => ({ project: p, assets, base: "", variant: "proxy" as const }), [p, assets]);
  return (
    <figure className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <figcaption className="flex justify-between gap-2"><span className="truncate font-semibold">{label}</span><span className="shrink-0 text-dim tabular-nums">{time(total, p.fps, true)}</span></figcaption>
      <div className="@container-[size] flex min-h-0 flex-1 items-center justify-center">
        <div className="overflow-hidden bg-black" style={{ aspectRatio: `${p.width}/${p.height}`, width: `min(100cqw, ${(100 * p.width) / p.height}cqh)` }}>
          {total ? <Player ref={attach} component={Timeline} inputProps={inputProps} durationInFrames={total} fps={p.fps} compositionWidth={p.width} compositionHeight={p.height} initiallyMuted={muted}
            style={{ width: "100%", height: "100%" }} clickToPlay={false} doubleClickToFullscreen={false} spaceKeyToPlayOrPause={false} acknowledgeRemotionLicense numberOfSharedAudioTags={8} /> : <p className="flex h-full items-center justify-center text-dim">Empty timeline</p>}
        </div></div>
    </figure>
  );
}

/** Two states of the video next to each other, playing together, with a measured list of what differs. */
export function Compare({ a, b, onClose }: { a: Side; b: Side; onClose: () => void }) {
  const shape = useStudio((s) => s.shape), left = useRef<PlayerRef | null>(null), right = useRef<PlayerRef | null>(null);
  const [frame, setFrame] = useState(0), [playing, setPlaying] = useState(false), [sound, setSound] = useState<"a" | "b">("b");
  // Like with like: the shape on screen, or the main one when a side doesn't have it.
  const shared = [a, b].every((x) => x.project.shapes.some((s) => s.id === shape));
  const view = (p: Project) => inShape(p, shared ? shape : null);
  const [pa, pb] = useMemo(() => [view(a.project), view(b.project)], [a, b, shape]);
  const changes = useMemo(() => compare(a.project, b.project), [a, b]);
  const ends = [projectDuration(pa), projectDuration(pb)] as const, total = Math.max(...ends);
  const both = (fn: (r: PlayerRef, end: number) => void) => { if (left.current) fn(left.current, ends[0]); if (right.current) fn(right.current, ends[1]); };
  const seek = (f: number) => { setFrame(f); both((r, end) => r.seekTo(Math.min(f, end - 1))); };
  const stop = () => { both((r) => r.pause()); setPlaying(false); };
  useEffect(() => {
    if (!playing) return;
    // The longer one leads; the other stops at its own end.
    const lead = (ends[0] > ends[1] ? left : right).current;
    const tick = (e: { detail: { frame: number } }) => { setFrame(e.detail.frame); const r = lead === left.current ? right.current : left.current, end = lead === left.current ? ends[1] : ends[0];
      if (r && r.isPlaying() && Math.abs(r.getCurrentFrame() - e.detail.frame) > 6 && e.detail.frame < end) r.seekTo(e.detail.frame); };
    lead?.addEventListener("frameupdate", tick); lead?.addEventListener("ended", stop);
    return () => { lead?.removeEventListener("frameupdate", tick); lead?.removeEventListener("ended", stop); };
  }, [playing]);
  useEffect(() => { left.current?.[sound === "a" ? "unmute" : "mute"](); right.current?.[sound === "b" ? "unmute" : "mute"](); }, [sound]);
  const play = () => { if (playing) return stop(); const from = frame >= total - 1 ? 0 : frame; seek(from); both((r, end) => { if (from < end - 1) r.play(); }); setPlaying(true); };
  const whenOf = (clipId: string | null) => { const c = clipId ? findClip(b.project, clipId)?.clip : null; return c ? Math.min(clipEnd(c) - 1, c.start + 2) : null; };
  return (
    <Modal title="Compare" onClose={onClose} wide>
      <div className="flex h-[74vh] gap-5">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex min-h-0 flex-1 gap-4"><Half label={a.label} p={pa} muted attach={(r) => { left.current = r; }} /><Half label={b.label} p={pb} muted={false} attach={(r) => { right.current = r; }} /></div>
          <div className="flex items-center gap-3">
            <button className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-ink text-bg" disabled={!total} aria-label={playing ? "Pause both" : "Play both"} onClick={play}>{playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="ml-0.5" />}</button>
            <input type="range" aria-label="Moment to compare" className="min-w-0 flex-1" min={0} max={Math.max(1, total - 1)} value={Math.min(frame, total)} onChange={(e) => { stop(); seek(Number(e.target.value)); }} />
            <span className="w-14 text-right text-dim tabular-nums">{time(frame, pb.fps, true)}</span>
            <label className="flex items-center gap-1.5 text-dim">Sound from <select className="field w-auto" value={sound} onChange={(e) => setSound(e.target.value as "a" | "b")}><option value="a">left</option><option value="b">right</option></select></label>
          </div>
        </div>
        <section className="flex w-72 shrink-0 flex-col border-l border-line pl-5"><h3 className="mb-2 font-semibold">{changes.length ? `${changes.length} difference${changes.length > 1 ? "s" : ""}` : "No differences"}</h3>
          <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">{changes.map((c, i) => { const at = whenOf(c.clipId); return <li key={i} className="border-l-2 border-line pl-2 break-words text-dim">{at === null ? c.text : <button className="text-left hover:text-ink hover:underline" title="Go to this moment" onClick={() => { stop(); seek(at); }}>{c.text}</button>}</li>; })}</ul></section>
      </div>
    </Modal>
  );
}
