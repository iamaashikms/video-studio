/** Compares the user's video with a reference video. */
import { Player, type PlayerRef } from "@remotion/player";
import { LoaderCircle, Pause, Play } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { autoColourCommands } from "../../../../packages/looks/commands.ts";
import { ownRhythm, paceCommands, referenceColour, referenceRhythm, type Rhythm } from "../../../../packages/looks/reference.ts";
import { projectDuration } from "../../../../packages/project-schema/index.ts";
import { Timeline } from "../../../../packages/rendering/Timeline.tsx";
import { syncCommands } from "../../../../packages/sound/mix.ts";
import { applyEdit, runAi, useAssistant } from "../assistant/assistant.ts";
import { Modal } from "../components/ui.tsx";
import { assetMap, notify, project, useProject, useShown, useStudio } from "../store.ts";
import { refresh, usePlan } from "./plan.ts";

const rgb = (c: Rhythm["shots"][number]["colour"]) => (c ? `rgb(${[c.r, c.g, c.b].map((n) => Math.round(n * 255)).join()})` : "var(--color-line)");
/** Every shot as a block: as wide as it is long, in its average colour. */
function Strip({ r, scale, label, at }: { r: Rhythm; scale: number; label: string; at: number }) {
  return <div className="relative" role="img" aria-label={`${label}: ${r.shots.length} shots`} style={{ width: `${(r.seconds / scale) * 100}%` }}>
    <div className="flex h-9 gap-px overflow-hidden rounded">{r.shots.map((s, i) => <span key={i} title={`Shot ${i + 1}, ${(s.to - s.from).toFixed(1)}s`} className="min-w-0" style={{ flexGrow: s.to - s.from, flexBasis: 0, background: rgb(s.colour) }} />)}</div>
    {at <= r.seconds && <span aria-hidden className="absolute inset-y-0 w-0.5 bg-lamp" style={{ left: `${(at / r.seconds) * 100}%` }} />}</div>;
}

/** The reference next to the user's own video, with what was measured and buttons to borrow one thing at a time. */
export function ReferenceDialog({ assetId, onClose }: { assetId: string; onClose: () => void }) {
  const p = useProject(), view = useShown(), assets = useStudio((s) => s.assets), footage = usePlan((s) => s.footage), busy = useAssistant((s) => s.busy), running = useAssistant((s) => s.activity.findLast((a) => a.status === "running"));
  const a = assets.find((x) => x.id === assetId)!, f = footage[assetId], notes = useMemo(() => new Map(Object.entries(footage)), [footage]);
  const ref = useMemo(() => (f ? referenceRhythm(a, f) : null), [a, f]), own = useMemo(() => ownRhythm(p, notes), [p, notes]);
  const video = useRef<HTMLVideoElement>(null), player = useRef<PlayerRef>(null), [playing, setPlaying] = useState(false), [at, setAt] = useState(0);
  const inputProps = useMemo(() => ({ project: view, assets, base: "", variant: "proxy" as const }), [view, assets]), total = projectDuration(view);
  const used = new Set(p.tracks.flatMap((t) => t.clips.flatMap((c) => ("assetId" in c && c.kind !== "audio" ? [c.assetId] : [])))), unmeasured = !f?.colour || !f.sound || [...used].some((id) => !footage[id]?.colour);
  const scale = Math.max(ref?.seconds ?? 1, own?.seconds ?? 1);
  const seek = (t: number) => { setAt(t); if (video.current) video.current.currentTime = Math.min(t, (a.duration ?? 1) - 0.05); player.current?.seekTo(Math.min(total - 1, Math.round(t * p.fps))); };
  const toggle = () => { if (playing) { video.current?.pause(); player.current?.pause(); } else { if (at >= scale - 0.1) seek(0); void video.current?.play(); if (at * p.fps < total - 1) player.current?.play(); } setPlaying(!playing); };
  const measure = async () => {
    try { if (!(await runAi("listen", { project: project(), language: "auto", words: false, also: [assetId] }))) return; await runAi("colours", { project: project(), also: [assetId] }); } catch (e) { notify((e as Error).message, true); }
    await refresh();
  };
  const rows: [string, (r: Rhythm) => string][] = [["Length", (r) => `${r.seconds.toFixed(1)}s`], ["Shots", (r) => String(r.shots.length)], ["Average shot", (r) => `${r.average.toFixed(1)}s`], ["Shortest to longest", (r) => `${r.shortest.toFixed(1)}s to ${r.longest.toFixed(1)}s`], ["Cuts on the beat", (r) => (r.onBeat === null ? "No beat known" : `${Math.round(r.onBeat * 100)}%`)]];
  const colour = f ? referenceColour(f) : null, words = f?.style;
  const box = "@container-[size] flex min-h-0 flex-1 items-center justify-center", fit = (w: number, h: number) => ({ aspectRatio: `${w}/${h}`, width: `min(100cqw, ${(100 * w) / h}cqh)` });
  return (
    <Modal title="Compare with your reference" onClose={onClose} wide>
      <div className="flex h-[76vh] gap-5">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex min-h-0 flex-1 gap-4">
            <figure className="flex min-w-0 flex-1 flex-col gap-2"><figcaption className="truncate font-semibold">{a.name}</figcaption><div className={box}><video ref={video} src={`/media/${p.id}/${a.id}/proxy`} playsInline className="bg-black" style={fit(a.width ?? 9, a.height ?? 16)} onTimeUpdate={(e) => playing && setAt(e.currentTarget.currentTime)} onEnded={() => { if ((a.duration ?? 0) >= total / p.fps) setPlaying(false); }} /></div></figure>
            <figure className="flex min-w-0 flex-1 flex-col gap-2"><figcaption className="font-semibold">Your video</figcaption><div className={box}>{total ? <div className="overflow-hidden bg-black" style={fit(view.width, view.height)}><Player ref={player} component={Timeline} inputProps={inputProps} durationInFrames={total} fps={p.fps} compositionWidth={view.width} compositionHeight={view.height} initiallyMuted style={{ width: "100%", height: "100%" }} clickToPlay={false} doubleClickToFullscreen={false} spaceKeyToPlayOrPause={false} acknowledgeRemotionLicense numberOfSharedAudioTags={8} /></div> : <p className="text-dim">Nothing on the timeline yet.</p>}</div></figure>
          </div>
          <div className="flex items-center gap-3"><button className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-ink text-bg" aria-label={playing ? "Pause both" : "Play both"} onClick={toggle}>{playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="ml-0.5" />}</button>
            <input type="range" aria-label="Moment to compare" className="min-w-0 flex-1" min={0} max={scale} step={0.05} value={Math.min(at, scale)} onChange={(e) => { video.current?.pause(); player.current?.pause(); setPlaying(false); seek(Number(e.target.value)); }} /><span className="text-dim">Sound from the reference</span></div>
          <div className="space-y-2">{ref && <Strip r={ref} scale={scale} label="Reference" at={at} />}{own && <Strip r={own} scale={scale} label="Your video" at={at} />}<p className="text-xs text-dim">Top: the reference. Bottom: yours. Each block is one shot{colour ? ", in its average colour as filmed" : ""}.</p></div>
        </div>
        <section className="w-80 shrink-0 space-y-4 overflow-y-auto border-l border-line pl-5">
          <table className="w-full"><thead><tr className="text-left text-dim"><th className="py-1 font-normal">Measured</th><th className="font-normal">Reference</th><th className="font-normal">Yours</th></tr></thead>
            <tbody>{rows.map(([name, v]) => <tr key={name} className="border-t border-line align-top"><td className="py-1.5 pr-2 text-dim">{name}</td><td className="py-1.5 pr-2">{ref ? v(ref) : "–"}</td><td className="py-1.5">{own ? v(own) : "–"}</td></tr>)}</tbody></table>
          {unmeasured && <div className="space-y-1.5"><button className="btn w-full" disabled={busy} onClick={() => void measure()}>Measure colour and beat</button><p className="text-xs text-dim">Happens on this computer.</p></div>}
          {busy && running && <p role="status" className="flex items-center gap-2 text-dim"><LoaderCircle size={14} className="shrink-0 animate-spin" /> {running.label}…</p>}
          {own && ref && <div className="space-y-2"><h3 className="font-semibold">Borrow from it</h3>
            <button className="btn w-full" disabled={busy || ref.shots.length < 2} title={ref.shots.length < 2 ? "It has no cuts" : "Gives your shots the same lengths, as far as your footage goes"} onClick={() => applyEdit("Reference", "Matched the pace of the reference", () => paceCommands(project(), ref, notes, assetMap()))}>Its pace</button>
            <button className="btn w-full" disabled={busy || !colour || [...used].some((id) => !footage[id]?.colour)} title={colour ? "Brings the brightness and colours of your clips close to it" : "Measure colour first"} onClick={() => applyEdit("Reference", "Matched the colours of the reference", () => autoColourCommands(project(), notes, null, null, colour))}>Its colours</button>
            <button className="btn w-full" disabled={busy || own.onBeat === null} title={own.onBeat === null ? "Needs music with a clear beat on your timeline, measured" : "Moves your cuts to the beat of your music"} onClick={() => applyEdit("Reference", "Cut to the beat", () => syncCommands(project(), notes, assetMap(), 1))}>Cutting on the beat</button>
            <p className="text-xs text-dim">Each is one change you can undo. Its pictures, words and music are never copied.</p></div>}
          {words ? <dl className="space-y-2 border-t border-line pt-3">{([["Story", "structure"], ["Shots", "shots"], ["Text", "text"], ["Changes between shots", "transitions"]] as const).map(([n, k]) => <div key={k}><dt className="text-dim">{n}</dt><dd>{words[k]}</dd></div>)}</dl> : <p className="border-t border-line pt-3 text-xs text-dim">Plan my video also describes its story, shots and text, and can follow them.</p>}
        </section>
      </div>
    </Modal>
  );
}
