/** The timeline: tracks, dragging, trimming, snapping, zooming and the playhead. */
import { BetweenVerticalStart, Blend, Eye, EyeOff, Headphones, Lock, LockOpen, Magnet, Plus, Scissors, Trash2, Volume2, VolumeX, X, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { clipEnd, findClip, projectDuration, type Clip, type Project, type Track } from "../../../../packages/project-schema/index.ts";
import { before } from "../../../../packages/looks/commands.ts";
import { TRANSITION_NAMES, applyCommand, type Command } from "../../../../packages/timeline-engine/index.ts";
import { addAsset, assetMap, deleteSelected, player, project, run, seek, select, setRange, splitAtPlayhead, time, usePlayhead, useShown, useStudio } from "../store.ts";
import { timelineBeats } from "../../../../packages/sound/mix.ts";
import { usePlan } from "../storyboard/plan.ts";
import { ClipBody, ROW } from "./ClipView.tsx";
import { MAC } from "../project/formats.ts";

const HEAD = 200, RULER = 26, SNAP_PX = 8;
type Drag = { mode: "move" | "start" | "end"; clip: Clip; draft: Project; ghost: { left: number; top: number; width: number; height: number } | null; snapAt: number | null };

function Playhead({ ppf }: { ppf: number }) {
  const frame = usePlayhead((s) => s.frame);
  return <div aria-hidden className="pointer-events-none absolute inset-y-0 z-20 w-px bg-lamp" style={{ left: HEAD, transform: `translateX(${frame * ppf}px)` }}><span className="sticky top-0 -ml-[5px] block h-3 w-[11px] rounded-b-full bg-lamp" /></div>;
}

function Ruler({ ppf, fps, from, to }: { ppf: number; fps: number; from: number; to: number }) {
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => s * fps * ppf >= 64) ?? 1200;
  const marks = [];
  for (let i = Math.max(0, Math.floor(from / (step * fps * ppf))); i * step * fps * ppf < to; i++) {
    const s = Math.round(i * step * 10) / 10;
    marks.push(<span key={i} className="absolute bottom-0 h-2.5 border-l border-line pl-1 text-[10px] leading-none text-dim tabular-nums" style={{ left: s * fps * ppf }}><span className="absolute bottom-2">{step < 1 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}` : time(s, 1)}</span></span>);
  }
  return <>{marks}</>;
}

function TrackHead({ track, height }: { track: Track; height: number }) {
  const gesture = useRef("");
  const patch = (p: Record<string, unknown>) => run({ type: "updateTrack", trackId: track.id, patch: p });
  const toggle = (on: boolean, label: string, icon: React.ReactNode, p: Record<string, unknown>) =>
    <button className={`inline-flex size-6 items-center justify-center rounded hover:bg-line ${on ? "text-lamp" : "text-dim"}`} aria-pressed={on} title={label} aria-label={`${label}: ${track.name}`} onClick={() => patch(p)}>{icon}</button>;
  return (
    <div className="group sticky left-0 z-30 flex shrink-0 flex-col justify-center border-r border-line bg-panel pl-3" style={{ width: HEAD, height }}>
      <span className="flex items-center"><span className="min-w-0 flex-1 truncate" title={track.name}>{track.name}</span>
        <span className="flex pr-1">
          {track.id !== "main" && !track.clips.length && !track.locked && <button className="hidden size-6 items-center justify-center rounded text-dim group-focus-within:inline-flex group-hover:inline-flex hover:bg-line" title="Delete this empty track" aria-label={`Delete track ${track.name}`} onClick={() => run({ type: "deleteTrack", trackId: track.id })}><X size={13} /></button>}
          {track.type === "video" && toggle(track.autoCloseGaps, "Keep clips end to end, with no gaps", <Magnet size={13} />, { autoCloseGaps: !track.autoCloseGaps })}
          {track.type === "audio" && toggle(track.solo, "Hear only this track", <Headphones size={13} />, { solo: !track.solo })}
          {track.type !== "text" && toggle(track.muted, track.muted ? "Turn sound on" : "Mute", track.muted ? <VolumeX size={13} /> : <Volume2 size={13} />, { muted: !track.muted })}
          {track.type !== "audio" && toggle(track.hidden, track.hidden ? "Show" : "Hide", track.hidden ? <EyeOff size={13} /> : <Eye size={13} />, { hidden: !track.hidden })}
          {toggle(track.locked, track.locked ? "Unlock" : "Lock so it can't change", track.locked ? <Lock size={13} /> : <LockOpen size={13} />, { locked: !track.locked })}
        </span></span>
      {track.type !== "text" && <input type="range" aria-label={`Volume of track ${track.name}`} title={`Track volume: ${Math.round(track.volume * 100)}%. Double-click for full volume.`} className={`mr-3 h-3 ${track.volume < 1 ? "" : "opacity-35 grayscale"} transition-opacity group-hover:opacity-100 focus-visible:opacity-100`} min={0} max={100} value={Math.round(track.volume * 100)}
        onPointerDown={() => (gesture.current = String(Date.now()))} onDoubleClick={() => patch({ volume: 1 })}
        onChange={(e) => run({ type: "updateTrack", trackId: track.id, patch: { volume: Number(e.target.value) / 100 } }, { mergeKey: `volume:${track.id}:${gesture.current}`, mergeWindow: Infinity })} />}
    </div>
  );
}

export function TimelinePanel() {
  const p = useShown();
  const assets = useStudio((s) => s.assets), selected = useStudio((s) => s.selected);
  const range = useStudio((s) => s.range), footage = usePlan((s) => s.footage);
  const [ppf, setPpf] = useState(3);
  const [snapping, setSnapping] = useState(true);
  const [picking, setPicking] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [dropTrack, setDropTrack] = useState<string | null>(null);
  const [view, setView] = useState({ left: 0, width: 1200 });
  const scroller = useRef<HTMLDivElement>(null);
  const byId = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const total = projectDuration(p), shown = drag?.draft ?? p;
  const width = Math.max(view.width - HEAD, (Math.max(total, projectDuration(shown)) + p.fps * 10) * ppf);
  const viewRight = view.left + view.width;

  const measure = useCallback(() => { const s = scroller.current; if (s) setView({ left: s.scrollLeft, width: s.clientWidth }); }, []);
  useLayoutEffect(() => { measure(); const o = new ResizeObserver(measure); o.observe(scroller.current!); return () => o.disconnect(); }, [measure]);

  /** Zoom around a fixed point: the mouse if given, otherwise the playhead. */
  const anchor = useRef<{ frame: number; x: number } | null>(null);
  const zoom = useCallback((next: number, clientX?: number) => {
    const s = scroller.current!;
    setPpf((old) => {
      const v = Math.min(40, Math.max(0.02, next > 0 ? next : old));
      const x = clientX !== undefined ? clientX - s.getBoundingClientRect().left - HEAD : usePlayhead.getState().frame * old - s.scrollLeft;
      anchor.current = { frame: (s.scrollLeft + x) / old, x };
      return v;
    });
  }, []);
  useLayoutEffect(() => { if (anchor.current) { scroller.current!.scrollLeft = anchor.current.frame * ppf - anchor.current.x; anchor.current = null; measure(); } }, [ppf, measure]);
  const fit = () => { if (total) { zoom(Math.max(0.02, (view.width - HEAD - 60) / total)); requestAnimationFrame(() => { scroller.current!.scrollLeft = 0; }); } };
  const ppfRef = useRef(ppf); ppfRef.current = ppf;
  useEffect(() => {
    const s = scroller.current!;
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(ppfRef.current * Math.exp(-e.deltaY * 0.01), e.clientX); } };
    s.addEventListener("wheel", wheel, { passive: false });
    return () => s.removeEventListener("wheel", wheel);
  }, [zoom]);

  // Follow the playhead while playing.
  useEffect(() => usePlayhead.subscribe(({ frame, playing }) => {
    const s = scroller.current;
    if (!s || !playing) return;
    const x = frame * ppfRef.current;
    if (x < s.scrollLeft || x > s.scrollLeft + s.clientWidth - HEAD - 40) s.scrollLeft = Math.max(0, x - 60);
  }), []);

  const frameAt = (clientX: number) => (clientX - scroller.current!.getBoundingClientRect().left - HEAD + scroller.current!.scrollLeft) / ppfRef.current;
  const trackAt = (y: number, x: number) => document.elementsFromPoint(x, y).map((e) => (e as HTMLElement).dataset?.trackId).find(Boolean);

  /** Shift-drag picks a section of time for the assistant. */
  const pickRange = (x: number) => {
    const at = (cx: number) => Math.round(Math.max(0, Math.min(projectDuration(project()), frameAt(cx)))), a = at(x);
    setRange(null);
    const move = (m: PointerEvent) => { const b = at(m.clientX); setRange(a === b ? null : { from: Math.min(a, b), to: Math.max(a, b) }); };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); setPicking(false); };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  };
  const scrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    player.current?.pause();
    if (e.shiftKey || picking) return pickRange(e.clientX);
    seek(frameAt(e.clientX));
    const move = (m: PointerEvent) => seek(frameAt(m.clientX));
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  };

  const beginDrag = (e: React.PointerEvent, clip: Clip, mode: Drag["mode"]) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (picking) return pickRange(e.clientX);
    select(clip.id);
    const base = project(), home = findClip(base, clip.id)!.track;
    if (home.locked || clip.locked) return;
    const startFrame = frameAt(e.clientX), x0 = e.clientX, y0 = e.clientY;
    const box = (e.currentTarget as HTMLElement).closest("[data-clip]")!.getBoundingClientRect();
    const points = [0, usePlayhead.getState().frame, ...base.tracks.flatMap((t) => t.clips.filter((c) => c.id !== clip.id).flatMap((c) => [c.start, clipEnd(c)]))];
    const beats = timelineBeats(base, new Map(Object.entries(usePlan.getState().footage)));
    // Zoomed out, beats are too close together to aim for.
    if (home.id !== "music" && beats.length > 1 && ((beats.at(-1)! - beats[0]!) / (beats.length - 1)) * ppfRef.current > SNAP_PX * 2.5) points.push(...beats);
    const nearest = (f: number) => points.reduce<number | null>((best, q) => (Math.abs(q - f) * ppfRef.current < SNAP_PX && (best === null || Math.abs(q - f) < Math.abs(best - f)) ? q : best), null);
    let command: Command | null = null, started = false;
    const move = (m: PointerEvent) => {
      if (!started && Math.abs(m.clientX - x0) < 4 && Math.abs(m.clientY - y0) < 6) return;
      started = true;
      const s = scroller.current!, edge = s.getBoundingClientRect();
      if (m.clientX > edge.right - 30) s.scrollLeft += 14; else if (m.clientX < edge.left + HEAD + 20) s.scrollLeft -= 14;
      const delta = frameAt(m.clientX) - startFrame, free = snapping && !m.metaKey && !m.ctrlKey;
      let snapAt: number | null = null;
      if (mode === "move") {
        let start = clip.start + delta;
        if (free) {
          const a = nearest(start), b = nearest(start + clip.duration);
          if (a !== null && (b === null || Math.abs(a - start) <= Math.abs(b - start - clip.duration))) { start = a; snapAt = a; }
          else if (b !== null) { start = b - clip.duration; snapAt = b; }
        }
        const over = trackAt(m.clientY, m.clientX);
        const target = base.tracks.find((t) => t.id === over);
        const ok = target && !target.locked && target.type === home.type;
        command = { type: "moveClip", clipId: clip.id, trackId: ok ? target.id : home.id, start: Math.max(0, start) };
      } else {
        let to = (mode === "start" ? clip.start : clipEnd(clip)) + delta;
        const q = free ? nearest(to) : null;
        if (q !== null) { to = q; snapAt = q; }
        command = { type: "trimClip", clipId: clip.id, edge: mode, to };
      }
      try {
        setDrag({ mode, clip, draft: applyCommand(base, command, assetMap()), snapAt, ghost: mode === "move" ? { left: box.left + m.clientX - x0, top: box.top + m.clientY - y0, width: box.width, height: box.height } : null });
      } catch { command = null; }
    };
    const end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", end); removeEventListener("keydown", key, true); setDrag(null); };
    const up = () => { end(); if (started && command && project() === base) run(command); };
    const key = (k: KeyboardEvent) => { k.stopPropagation(); if (k.key === "Escape") end(); };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", end); addEventListener("keydown", key, true);
  };

  const onDrop = (e: React.DragEvent, t: Track) => {
    setDropTrack(null);
    const asset = byId.get(e.dataTransfer.getData("application/x-asset"));
    if (!asset) return;
    e.preventDefault();
    let start = Math.max(0, frameAt(e.clientX));
    if (snapping) for (const q of [0, usePlayhead.getState().frame, ...t.clips.map(clipEnd)]) if (Math.abs(q - start) * ppf < SNAP_PX * 1.5) { start = q; break; }
    addAsset(asset, { trackId: t.id, start: Math.round(start) });
  };

  return (
    <section aria-label="Timeline" className="col-span-3 flex min-h-0 flex-col border-t border-line bg-bg">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line bg-panel px-3">
        <button className="btn px-2 py-1" title="Split the clip at the playhead (S)" onClick={splitAtPlayhead}><Scissors size={14} /> Split</button>
        <button className="btn px-2 py-1" disabled={!selected} title="Delete the selected clip (⌫)" onClick={deleteSelected}><Trash2 size={14} /> Delete</button>
        <label className="ml-3 flex items-center gap-1.5 text-dim" title={`Clips stick to each other and the playhead. Hold ${MAC ? "⌘" : "Ctrl"} while dragging to turn this off for a moment.`}><input type="checkbox" checked={snapping} onChange={(e) => setSnapping(e.target.checked)} /> Snap</label>
        <label className="ml-3 flex items-center gap-1 text-dim"><Plus size={14} aria-hidden /><select aria-label="Add a track" className="bg-transparent" value="" onChange={(e) => {
          const type = e.target.value as Track["type"], label = { video: "Overlay", audio: "Audio", text: "Titles" }[type];
          run({ type: "addTrack", trackType: type, name: `${label} ${p.tracks.filter((t) => t.type === type).length + 1}` });
        }}><option value="" disabled>Track</option><option value="video">Video track</option><option value="audio">Audio track</option><option value="text">Text track</option></select></label>
        <button className={`btn ml-1 px-2 py-1 ${picking || range ? "border-lamp" : ""}`} aria-pressed={picking} title="Pick part of the timeline, then tell the assistant what to do with it"
          onClick={() => { if (range) setRange(null); else setPicking(!picking); }}><BetweenVerticalStart size={14} /> {range ? "Clear section" : picking ? "Drag across the timeline" : "Pick section"}</button>
        <span className="flex-1" />
        <button className="icon-btn" title="Zoom out" aria-label="Zoom out" onClick={() => zoom(ppf / 1.5)}><ZoomOut size={16} /></button>
        <input type="range" aria-label="Timeline zoom" className="w-28" min={-4} max={3.7} step={0.05} value={Math.log(ppf)} onChange={(e) => zoom(Math.exp(Number(e.target.value)))} />
        <button className="icon-btn" title="Zoom in" aria-label="Zoom in" onClick={() => zoom(ppf * 1.5)}><ZoomIn size={16} /></button>
        <button className="btn px-2 py-1" onClick={fit} title="Fit the whole video in view">Fit</button>
      </div>
      <div ref={scroller} onScroll={measure} className="relative min-h-0 flex-1 overflow-auto">
        <div className="relative min-h-full" style={{ width: width + HEAD }}>
          <Playhead ppf={ppf} />
          {range && <div aria-hidden className="pointer-events-none absolute inset-y-0 z-[15] border-x border-lamp bg-lamp/12" style={{ left: HEAD + range.from * ppf, width: (range.to - range.from) * ppf }} />}
          {drag?.snapAt != null && <div aria-hidden className="pointer-events-none absolute inset-y-0 z-20 w-px bg-white/70" style={{ left: HEAD + drag.snapAt * ppf }} />}
          <div className="sticky top-0 z-[25] flex border-b border-line bg-panel" style={{ height: RULER }}>
            <div className="sticky left-0 z-30 shrink-0 border-r border-line bg-panel" style={{ width: HEAD }} />
            <div title="Click to move the playhead. Hold Shift and drag to pick a section for the assistant." className="relative flex-1 cursor-ew-resize touch-none" onPointerDown={scrub}><Ruler ppf={ppf} fps={p.fps} from={view.left} to={viewRight} /></div>
          </div>
          {shown.tracks.map((t) => {
            const h = ROW[t.type];
            return (
              <div key={t.id} className="flex border-b border-line/60" style={{ height: h + 9 }}>
                <TrackHead track={t} height={h + 8} />
                <div data-track-id={t.id} className={`relative flex-1 ${dropTrack === t.id ? "bg-raised" : ""} ${t.locked ? "bg-[repeating-linear-gradient(135deg,transparent_0_6px,#ffffff08_6px_12px)]" : ""}`}
                  onPointerDown={(e) => { if (e.target === e.currentTarget) { if (!picking) select(null); scrub(e); } }}
                  onDragOver={(e) => { if (e.dataTransfer.types.includes("application/x-asset") && t.type !== "text" && !t.locked) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setDropTrack(t.id); } }}
                  onDragLeave={() => setDropTrack(null)} onDrop={(e) => onDrop(e, t)}>
                  {t.id === "main" && !t.clips.length && <p className="pointer-events-none absolute inset-1 flex items-center rounded-md border border-dashed border-line pl-4 text-dim">Drag a clip here, or press + next to it in the media list.</p>}
                  {t.clips.filter((c) => clipEnd(c) * ppf > view.left - 200 && c.start * ppf < viewRight + 200).map((c) => {
                    const slot = drag?.ghost && drag.clip.id === c.id;
                    const asset = "assetId" in c ? byId.get(c.assetId) : undefined;
                    return (
                      <div key={c.id} data-clip={c.id} role="button" tabIndex={0} aria-pressed={selected === c.id} aria-label={`${c.kind === "text" ? c.text : c.name}, ${time(c.start, p.fps)} to ${time(clipEnd(c), p.fps)}`}
                        className={`absolute top-1 touch-none rounded-[5px] ${slot ? "border-2 border-dashed border-lamp bg-lamp/15" : "cursor-grab"} ${selected === c.id && !slot ? "z-10 outline-2 outline-lamp" : "outline outline-black/40"} ${t.hidden || (t.type === "audio" && t.muted) ? "opacity-45" : ""}`}
                        style={{ left: c.start * ppf, width: Math.max(2, c.duration * ppf), height: h }}
                        onKeyDown={(e) => { if (e.key === "Enter") select(c.id); }} onPointerDown={(e) => beginDrag(e, c, "move")}>
                        {!slot && <ClipBody clip={c} asset={asset} projectId={p.id} fps={p.fps} ppf={ppf} height={h} viewLeft={view.left} viewRight={viewRight} sound={"assetId" in c ? footage[c.assetId]?.sound : null} />}
                        {!slot && "transition" in c && c.transition && before(t.clips, c) && <span title={`Transition: ${TRANSITION_NAMES[c.transition.type]}, ${(c.transition.length / p.fps).toFixed(1)}s`} className="pointer-events-none absolute top-0 left-0 flex h-full items-end border-r border-lamp bg-gradient-to-r from-lamp/55 to-lamp/10" style={{ width: Math.max(8, c.transition.length * ppf) }}><Blend size={12} className="m-0.5 shrink-0" /></span>}
                        {!slot && "keys" in c && c.keys.filter((k) => k.at >= 0 && k.at < c.duration).map((k) => <span key={k.at} aria-hidden title="Movement point" className="pointer-events-none absolute bottom-0.5 size-1.5 -translate-x-1/2 rotate-45 bg-lamp outline outline-black/50" style={{ left: Math.max(4, k.at * ppf) }} />)}
                        {!slot && c.locked && <span title="Locked" className="pointer-events-none absolute top-0.5 right-0.5 rounded bg-black/60 p-0.5 text-lamp"><Lock size={11} /></span>}
                        {!slot && !t.locked && !c.locked && (["start", "end"] as const).map((edge) => (
                          <span key={edge} title="Drag to trim" onPointerDown={(e) => beginDrag(e, c, edge)}
                            className={`absolute inset-y-0 w-2 cursor-ew-resize ${edge === "start" ? "left-0 rounded-l-[5px]" : "right-0 rounded-r-[5px]"} ${selected === c.id ? "bg-lamp" : "hover:bg-white/50"}`} />
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {drag?.ghost && (
        <div aria-hidden className="pointer-events-none fixed z-40 overflow-hidden rounded-[5px] opacity-85 shadow-2xl" style={drag.ghost}>
          <ClipBody clip={drag.clip} asset={"assetId" in drag.clip ? byId.get(drag.clip.assetId) : undefined} projectId={p.id} fps={p.fps} ppf={ppf} height={drag.ghost.height} viewLeft={drag.clip.start * ppf} viewRight={drag.clip.start * ppf + 2000} />
        </div>
      )}
    </section>
  );
}
