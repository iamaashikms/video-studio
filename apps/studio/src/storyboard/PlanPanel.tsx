/** The Plan tab: the brief, reference videos, and the storyboard before it becomes a timeline. */
import { ArrowDown, ArrowUp, Clapperboard, Columns2, Eye, LoaderCircle, Music, Square, Undo2, X } from "lucide-react";
import { useRef, useState } from "react";
import { boardSeconds, pace, sceneSeconds, type Aspect, type Storyboard } from "../../../../packages/project-schema/footage.ts";
import type { Asset } from "../../../../packages/project-schema/index.ts";
import { LOOKS } from "../../../../packages/looks/presets.ts";
import { TRANSITION_NAMES } from "../../../../packages/timeline-engine/index.ts";
import { checkAi, stop, useAssistant } from "../assistant/assistant.ts";
import { Modal } from "../components/ui.tsx";
import { openOverlay } from "../project/versions.ts";
import { FinishPanel } from "./FinishPanel.tsx";
import { run, useProject, useStudio } from "../store.ts";
import { buildTimeline, editBoard, look, makePlan, sourceTime, undoBuild, usePlan, useUnseen } from "./plan.ts";

/** The picture nearest to a moment, taken from the filmstrip that is already loaded. */
export function MomentThumb({ asset, at, most = 84 }: { asset: Asset; at: number; most?: number }) {
  const id = useProject().id, src = `/media/${id}/${asset.id}/thumbs`;
  if (asset.kind === "image") return <img src={src} alt="" loading="lazy" className="h-12 w-14 shrink-0 rounded bg-bg object-cover" />;
  if (!asset.thumbs) return <span className="h-12 w-14 shrink-0 rounded bg-bg" />;
  const { count, width, height } = asset.thumbs, w = (width / height) * 48;
  const i = Math.min(count - 1, Math.max(0, Math.floor((at / asset.duration!) * count))), shown = Math.min(w, most);
  return <span className="h-12 shrink-0 rounded bg-bg bg-no-repeat" style={{ width: shown, backgroundImage: `url(${src})`, backgroundSize: `${w * count}px 48px`, backgroundPositionX: -(i * w + (w - shown) / 2) }} />;
}

const sent = (n: number, ai: string) => `Small still pictures from ${n === 1 ? "1 file" : `${n} files`} will be sent to ${ai}. The videos and sounds themselves stay on this computer.`;

export function LookOffer({ count }: { count: number }) {
  const name = useAssistant((s) => s.ai?.name) ?? "the AI";
  return <div className="space-y-1.5 text-xs text-dim"><button className="btn w-full" onClick={() => void look()}><Eye size={14} /> Look at my footage</button><p>So I know what's in it. {sent(count, name)}</p></div>;
}

const ASPECT_NAMES: [Aspect, string][] = [["structure", "How it tells the story"], ["pacing", "Pace of the cuts"], ["shots", "Kinds of shots"], ["text", "Text on screen"], ["colour", "Its colours"], ["transitions", "How shots change"], ["music", "How cuts follow the music"]];

function References() {
  const refs = useStudio((s) => s.assets).filter((a) => a.category === "reference" && a.kind === "video" && a.status === "ready" && !a.removed);
  const { footage, aspects } = usePlan();
  if (!refs.length) return <p className="text-xs text-dim">Want it to feel like another video? Add that video and set its kind to Reference videos.</p>;
  return (
    <fieldset className="space-y-1.5"><legend className="pb-1.5 font-medium">Borrow from {refs.length === 1 ? refs[0]!.name : "your reference videos"}</legend>
      {ASPECT_NAMES.map(([k, name]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={aspects.includes(k)} onChange={(e) => usePlan.setState({ aspects: e.target.checked ? [...aspects, k] : aspects.filter((x) => x !== k) })} /> {name}</label>)}
      {refs.map((a) => <button key={`see-${a.id}`} type="button" className="btn w-full" onClick={() => openOverlay({ kind: "reference", assetId: a.id })}><Columns2 size={14} className="shrink-0" /> <span className="truncate">{refs.length > 1 ? `Compare with ${a.name}` : "Compare it with my video"}</span></button>)}
      {refs.map((a) => { const f = footage[a.id]; if (!f?.style) return null; const p = pace(f, a.duration!);
        return <details key={a.id}><summary className="cursor-pointer text-dim hover:text-ink">What I noticed in {a.name}</summary>
          <dl className="space-y-1.5 border-l-2 border-line py-1 pl-3 text-xs"><dd>{f.style.summary}</dd><dd className="text-dim">Measured: {p.shots} shot{p.shots > 1 ? "s" : ""}, {p.average.toFixed(1)} seconds each on average</dd>
            {([["Story", "structure"], ["Pace", "pacing"], ["Shots", "shots"], ["Text", "text"], ["Colour", "colour"], ["Changes between shots", "transitions"], ["Sound", "sound"]] as const).map(([n, k]) => <div key={k}><dt className="text-dim">{n}</dt><dd>{f.style![k]}</dd></div>)}</dl></details>; })}
    </fieldset>
  );
}

function Scene({ board, i }: { board: Storyboard; i: number }) {
  const assets = useStudio((s) => s.assets), s = board.scenes[i]!, busy = useAssistant((x) => x.busy);
  /** Sounds belong to a scene, so they follow it. */
  const arrange = (order: number[]) => editBoard({ ...board, scenes: order.map((k) => board.scenes[k]!), sounds: board.sounds.flatMap((x) => { const to = order.indexOf(x.scene - 1); return to < 0 ? [] : [{ ...x, scene: to + 1 }]; }) });
  const all = board.scenes.map((_, k) => k);
  const swap = (j: number) => arrange(all.map((k) => (k === i ? j : k === j ? i : k)));
  const change = (patch: Partial<typeof s>) => editBoard({ ...board, scenes: board.scenes.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  return (
    <li className="space-y-2 border-t border-line pt-3">
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1"><h4 className="font-medium">{s.title} <span className="font-normal text-dim">{sceneSeconds(s).toFixed(1)}s</span></h4><p className="text-dim">{s.purpose}</p></div>
        <button className="icon-btn" title="Earlier" aria-label={`Move ${s.title} earlier`} disabled={busy || i === 0} onClick={() => swap(i - 1)}><ArrowUp size={14} /></button>
        <button className="icon-btn" title="Later" aria-label={`Move ${s.title} later`} disabled={busy || i === board.scenes.length - 1} onClick={() => swap(i + 1)}><ArrowDown size={14} /></button>
        <button className="icon-btn" title="Leave out" aria-label={`Leave out ${s.title}`} disabled={busy || board.scenes.length === 1} onClick={() => arrange(all.filter((k) => k !== i))}><X size={14} /></button>
      </div>
      <ul className="space-y-1.5">
        {s.clips.map((c, k) => { const a = assets.find((x) => x.id === c.assetId);
          return <li key={k} className="flex gap-2">{a && <MomentThumb asset={a} at={(c.from + c.to) / 2} />}<span className="min-w-0 text-xs"><span className="block truncate">{a?.name ?? "Missing file"}</span><span className="block text-dim">{a?.kind === "video" ? `${sourceTime(c.from)} to ${sourceTime(c.to)}` : `${(c.to - c.from).toFixed(1)}s`}{c.speed !== 1 && `, ${c.speed}× speed`}</span><span className="block text-dim">{c.why}</span>{c.transition && (i > 0 || k > 0) && <span className="block text-dim">Comes in with: {TRANSITION_NAMES[c.transition]}</span>}</span></li>; })}
      </ul>
      {s.text && <input className="field" aria-label={`Text in ${s.title}`} disabled={busy} value={s.text.words} maxLength={300} onChange={(e) => change({ text: { ...s.text!, words: e.target.value } })} />}
    </li>
  );
}

export function PlanPanel() {
  const p = useProject(), assets = useStudio((s) => s.assets);
  const { board, seconds, note, error, built } = usePlan();
  const { ai, busy, activity } = useAssistant();
  const unseen = useUnseen().length, typing = useRef(""), [asking, setAsking] = useState(false);
  const name = (id: string) => assets.find((a) => a.id === id)?.name ?? "Missing file";
  const ready = assets.some((a) => a.kind !== "audio" && a.category !== "reference" && a.status === "ready" && !a.removed);
  const preparing = assets.some((a) => a.status === "processing");
  const onTimeline = built !== null && p.editLog.some((e) => e.id === built);
  const hasEdits = p.tracks.some((t) => !t.locked && t.clips.length > 0);
  const running = activity.filter((a) => a.status === "running");
  const build = () => (hasEdits ? setAsking(true) : buildTimeline());
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <details key={board ? "planned" : "new"} open={!board}><summary className={board ? "cursor-pointer font-medium" : "hidden"}>Brief, length and reference</summary><div className={`space-y-4 ${board ? "pt-3" : ""}`}>
        <label className="block"><span className="mb-1.5 block font-medium">What should this video be?</span>
          <textarea className="field h-24 resize-y" maxLength={20000} value={p.brief} placeholder="A slow, eerie walk through the house that ends on the open door"
            onFocus={() => (typing.current = `brief${Date.now()}`)} onChange={(e) => run({ type: "updateProject", patch: { brief: e.target.value } }, { mergeKey: typing.current, mergeWindow: Infinity })} /></label>
        <label className="flex items-center gap-2"><span className="flex-1 font-medium">Length</span>
          <select className="field w-40!" value={seconds ?? ""} onChange={(e) => usePlan.setState({ seconds: Number(e.target.value) || null })}>
            <option value="">Whatever fits</option>{[10, 15, 30, 45, 60, 90, 120, 180].map((n) => <option key={n} value={n}>About {n < 60 ? `${n} seconds` : n === 60 ? "1 minute" : `${n / 60} minutes`}</option>)}</select></label>
        <References /></div></details>
        {ai && !ai.ready && <p role="alert" className="text-lamp">{ai.detail} <button className="underline" onClick={() => void checkAi()}>Check again</button></p>}
        {error && <p role="alert" className="text-bad">{error}</p>}
        {busy
          ? <div role="status" className="space-y-2">{(running.length ? running.map((a) => a.label) : ["Starting"]).map((l) => <p key={l} className="flex items-center gap-2 text-dim"><LoaderCircle size={14} className="shrink-0 animate-spin" /> {l}…</p>)}<button className="btn" onClick={stop}><Square size={12} fill="currentColor" /> Stop</button></div>
          : <div className="space-y-1.5"><button className={`${board ? "btn" : "btn-main"} w-full`} disabled={!ready || preparing} onClick={() => void makePlan(false)}><Clapperboard size={15} /> {board ? "Make a new plan" : "Plan my video"}</button>
            <p className="text-xs text-dim">{preparing ? "Your files are still being prepared." : !ready ? "Add some clips or photos first." : unseen ? sent(unseen, ai?.name ?? "the AI") : "Your footage has already been looked at, so no pictures are sent."}</p></div>}
        {board && (
          <section aria-label="Storyboard" className="space-y-3 border-t border-line pt-4">
            <div><h3 className="font-semibold">{board.title}</h3><p className="text-dim">{board.scenes.length} scene{board.scenes.length > 1 ? "s" : ""}, about {Math.round(boardSeconds(board))} seconds</p></div>
            <p>{board.idea}</p>
            {board.look && board.look !== "natural" && <p className="text-dim">Look: {LOOKS[board.look].name}</p>}
            {board.missing.length > 0 && <ul className="space-y-1 text-lamp">{board.missing.map((m) => <li key={m}>{m}</li>)}</ul>}
            <ol className="space-y-3">{board.scenes.map((_, i) => <Scene key={i} board={board} i={i} />)}</ol>
            {(board.music || board.sounds.length > 0) && <ul className="space-y-1 border-t border-line pt-3 text-dim">
              {board.music && <li className="flex items-center gap-2"><Music size={14} className="shrink-0" /><span className="truncate">{name(board.music.assetId)}, {Math.round(board.music.volume * 100)}% volume</span></li>}
              {board.sounds.map((s, i) => <li key={i} className="flex items-center gap-2"><Music size={14} className="shrink-0" /><span className="truncate">{name(s.assetId)}, with "{board.scenes[s.scene - 1]?.title}"</span></li>)}</ul>}
          </section>
        )}
        <FinishPanel />
      </div>
      {board && <div className="shrink-0 space-y-2 border-t border-line p-3">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) void makePlan(true); }}>
          <input className="field" aria-label="Change the plan" placeholder="Start with the sunset" maxLength={4000} value={note} onChange={(e) => usePlan.setState({ note: e.target.value })} /><button className="btn" disabled={busy || !note.trim()}>Change</button></form>
        {onTimeline ? <button className="btn w-full" onClick={undoBuild}><Undo2 size={14} /> Undo building the timeline</button> : <button className="btn-main w-full" disabled={busy} onClick={build}>Build the timeline</button>}
      </div>}
      {asking && <Modal title="Replace what's on the timeline?" onClose={() => setAsking(false)}>
        <p>The plan takes the place of the clips there now. Locked tracks stay as they are, and Undo brings everything back.</p>
        <div className="mt-4 flex justify-end gap-2"><button className="btn" onClick={() => setAsking(false)}>Cancel</button><button className="btn-main" onClick={() => { setAsking(false); buildTimeline(); }}>Replace</button></div></Modal>}
    </div>
  );
}
