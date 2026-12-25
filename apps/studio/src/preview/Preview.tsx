/** The player. It draws the same component as the export, so what is shown is what is exported. */
import { Player, type PlayerRef } from "@remotion/player";
import { ChevronFirst, Maximize, Pause, Play, SquareDashed, StepBack, StepForward } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { findClip, projectDuration } from "../../../../packages/project-schema/index.ts";
import { poseAt } from "../../../../packages/project-schema/pose.ts";
import { safeArea } from "../../../../packages/export/check.ts";
import { Timeline, type TimelineProps } from "../../../../packages/rendering/Timeline.tsx";
import { place, player, project, seek, select, shown, time, usePlayhead, useShown, useStudio } from "../store.ts";

export function togglePlay() {
  const pl = player.current;
  if (!pl || !projectDuration(project())) return;
  if (!pl.isPlaying() && usePlayhead.getState().frame >= projectDuration(project()) - 1) seek(0);
  pl.toggle();
}

function Clock({ total, fps }: { total: number; fps: number }) {
  const frame = usePlayhead((s) => s.frame);
  return <span className="w-36 tabular-nums"><span>{time(frame, fps, true)}</span><span className="text-dim"> / {time(total, fps, true)}</span></span>;
}

export function Preview() {
  const p = useShown();
  const assets = useStudio((s) => s.assets), selected = useStudio((s) => s.selected);
  const playing = usePlayhead((s) => s.playing);
  const [rate, setRate] = useState(1);
  const [guides, setGuides] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const total = projectDuration(p);
  const inputProps = useMemo<TimelineProps>(() => ({ project: p, assets, base: "", variant: "proxy" }), [p, assets]);

  const attach = useCallback((ref: PlayerRef | null) => {
    player.current = ref;
    if (!ref) return;
    ref.addEventListener("frameupdate", (e) => {
      // While paused, the playhead may sit one past the last frame; keep it there.
      const { frame } = usePlayhead.getState();
      if (e.detail.frame !== frame && !(frame > e.detail.frame && frame === projectDuration(project()))) usePlayhead.setState({ frame: e.detail.frame });
    });
    ref.addEventListener("play", () => usePlayhead.setState({ playing: true }));
    ref.addEventListener("pause", () => usePlayhead.setState({ playing: false }));
    ref.addEventListener("ended", () => usePlayhead.setState({ playing: false }));
  }, []);

  /** Click something in the picture to select it; drag to move it. */
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const { frame } = usePlayhead.getState();
    const hit = document.elementsFromPoint(e.clientX, e.clientY)
      .map((el) => el.closest<HTMLElement>("[data-clip-id]")?.dataset.clipId)
      .map((id) => (id ? findClip(shown(), id) : null))
      .find((f) => f && frame >= f.clip.start && frame <= f.clip.start + f.clip.duration);
    select(hit?.clip.id ?? null);
    if (!hit || hit.track.locked || hit.clip.locked || hit.clip.kind === "audio") return;
    const clip = hit.clip, at = poseAt(clip, Math.min(clip.duration - 1, frame - clip.start)), box = stage.current!.getBoundingClientRect(), from = { x: e.clientX, y: e.clientY }, key = `move:${clip.id}:${Date.now()}`;
    let moved = false;
    const snap = (n: number) => (Math.abs(n) < 0.012 ? 0 : Math.max(-2, Math.min(2, n)));
    const move = (m: PointerEvent) => {
      if (!moved && Math.hypot(m.clientX - from.x, m.clientY - from.y) < 4) return;
      moved = true;
      if (!place(clip, { x: snap(at.x + (m.clientX - from.x) / box.width), y: snap(at.y + (m.clientY - from.y) / box.height) }, { mergeKey: key, mergeWindow: Infinity })) up();
    };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  };

  return (
    <section aria-label="Preview" className="flex min-h-0 min-w-0 flex-col bg-bg">
      <div className="@container-[size] flex min-h-0 flex-1 items-center justify-center p-4" onPointerDown={(e) => e.target === e.currentTarget && select(null)}>
        <div ref={stage} onPointerDown={onPointerDown} className="relative touch-none overflow-hidden bg-black"
          style={{ aspectRatio: `${p.width}/${p.height}`, width: `min(100cqw, ${(100 * p.width) / p.height}cqh)` }}>
          {selected && <style>{`[data-clip-id="${selected}"]{outline:${Math.max(3, p.width / 300)}px solid #ffb454;outline-offset:-1px;cursor:move}`}</style>}
          <Player ref={attach} component={Timeline} inputProps={inputProps} durationInFrames={Math.max(1, total)} fps={p.fps} compositionWidth={p.width} compositionHeight={p.height}
            playbackRate={rate} style={{ width: "100%", height: "100%" }} clickToPlay={false} doubleClickToFullscreen={false} spaceKeyToPlayOrPause={false} acknowledgeRemotionLicense numberOfSharedAudioTags={8}
            errorFallback={({ error }) => <div style={{ color: "#fff", padding: 40, fontSize: 40 }}>The preview hit a problem: {error.message}</div>} />
          {!total && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-dim">Add a clip to the timeline to see it here.</p>}
          {guides && <div aria-hidden className="pointer-events-none absolute inset-0">
            {/* Portrait apps cover the top, bottom and right edge with their own buttons. */}
            <div className="absolute border border-dashed border-lamp/80" style={Object.fromEntries(Object.entries(safeArea(p)).map(([side, n]) => [side, `${n * 100}%`]))} /></div>}
        </div>
      </div>
      <div className="flex h-11 shrink-0 items-center gap-1 border-t border-line px-3">
        <Clock total={total} fps={p.fps} />
        <span className="flex flex-1 items-center justify-center gap-1">
          <button className="icon-btn" title="Go to start (Home)" aria-label="Go to start" onClick={() => seek(0)}><ChevronFirst size={18} /></button>
          <button className="icon-btn" title="Back one frame (←)" aria-label="Back one frame" onClick={() => { player.current?.pause(); seek(usePlayhead.getState().frame - 1); }}><StepBack size={16} /></button>
          <button className="mx-1 inline-flex size-9 items-center justify-center rounded-full bg-ink text-bg hover:brightness-90" disabled={!total} title="Play or pause (Space)" aria-label={playing ? "Pause" : "Play"} onClick={togglePlay}>
            {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="ml-0.5" />}</button>
          <button className="icon-btn" title="Forward one frame (→)" aria-label="Forward one frame" onClick={() => { player.current?.pause(); seek(usePlayhead.getState().frame + 1); }}><StepForward size={16} /></button>
        </span>
        <span className="flex w-36 items-center justify-end gap-1">
          <select aria-label="Preview speed" title="Preview speed (doesn't change your video)" className="rounded-md bg-transparent py-1 text-dim" value={rate} onChange={(e) => setRate(Number(e.target.value))}>
            {[0.25, 0.5, 1, 1.5, 2].map((r) => <option key={r} value={r}>{r}×</option>)}</select>
          <button className={`icon-btn ${guides ? "text-lamp" : ""}`} aria-pressed={guides} title="Show the area apps don't cover with buttons" aria-label="Safe area guides" onClick={() => setGuides(!guides)}><SquareDashed size={16} /></button>
          <button className="icon-btn" title="Full screen" aria-label="Full screen" onClick={() => player.current?.requestFullscreen()}><Maximize size={15} /></button>
        </span>
      </div>
    </section>
  );
}
