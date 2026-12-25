/** Choosing a template, filling its slots with clips, and saving the user's own. */
import { Image, LayoutTemplate, Music, Plus, Trash2, Wand2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { BUILT_IN } from "../../../../packages/templates/builtin.ts";
import { fillTemplate, slotsOf, suggest, toTemplate, type Picks, type Slot, type Template } from "../../../../packages/templates/index.ts";
import { api } from "../api.ts";
import { applyEdit } from "../assistant/assistant.ts";
import { Modal, NumberBox } from "../components/ui.tsx";
import { checkpoint } from "../project/versions.ts";
import { MomentThumb } from "../storyboard/PlanPanel.tsx";
import { usePlan } from "../storyboard/plan.ts";
import { assetMap, notify, project, select, useProject, useStudio } from "../store.ts";

export type Saved = Template & { id: string };
export const templates = () => api<Saved[]>("/api/templates");

/** The cuts of a template as blocks, wide shots for long ones. */
export function Rhythm({ t }: { t: Template }) {
  const cuts = t.tracks.find((x) => x.id === "main")?.clips ?? [];
  return <span aria-hidden className="flex h-5 gap-px overflow-hidden rounded">{cuts.map((c) => <span key={c.id} className="bg-video" style={{ flexGrow: c.duration, flexBasis: 0 }} />)}</span>;
}

function SlotRow({ slot, n, picks, onPick }: { slot: Slot; n: number; picks: Picks; onPick: (p: Picks[string]) => void }) {
  const assets = useStudio((s) => s.assets), pick = picks[slot.id] ?? null, a = pick ? assets.find((x) => x.id === pick.assetId) : undefined;
  const options = assets.filter((x) => !x.removed && x.status === "ready" && x.category !== "reference" && (slot.kind === "sound") === (x.kind === "audio"));
  const most = a?.duration ? Math.max(0, a.duration - 0.1) : 0, short = a?.duration && pick ? a.duration - pick.from < slot.needs - 0.05 : false;
  return (
    <li className="flex items-center gap-3 border-t border-line py-2 first:border-0">
      <span className="flex w-20 shrink-0 justify-center">{a && slot.kind === "picture" ? <MomentThumb asset={a} at={Math.min(pick!.from + slot.needs / 2, a.duration ?? 0)} /> : <span className="flex h-12 w-14 items-center justify-center rounded border border-dashed border-line text-dim">{slot.kind === "sound" ? <Music size={16} /> : <Image size={16} />}</span>}</span>
      <span className="w-24 shrink-0"><span className="block font-medium">{slot.kind === "sound" ? { music: "Music", sfx: "Sound effect", voiceover: "Voice-over" }[slot.category as string] ?? "Sound" : slot.track === "Main video" ? `Shot ${n}` : "On top"}</span><span className="block text-xs text-dim tabular-nums">{slot.seconds.toFixed(1)}s</span></span>
      <span className="min-w-0 flex-1 space-y-1">
        <select className="field" aria-label={`Media for ${slot.kind === "sound" ? slot.name : `shot ${n}`}`} value={pick?.assetId ?? ""} onChange={(e) => onPick(e.target.value ? { assetId: e.target.value, from: 0 } : null)}><option value="">Leave out</option>{options.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        {a && a.kind !== "image" && most > 0.2 && <span className="flex items-center gap-2 text-xs text-dim">From<input type="range" aria-label="Where in the file it starts" className="min-w-0 flex-1" min={0} max={most} step={0.1} value={pick!.from} onChange={(e) => onPick({ ...pick!, from: Number(e.target.value) })} /><NumberBox label="Starts at second" step={0.1} value={pick!.from} onChange={(v) => onPick({ ...pick!, from: Math.max(0, Math.min(most, v)) })} />s</span>}
        {short && <span className="block text-xs text-lamp">Only {(a!.duration! - pick!.from).toFixed(1)}s of the {slot.needs.toFixed(1)}s it needs, so it will be shorter.</span>}
      </span>
    </li>
  );
}

function Fill({ t, onBack, onDone }: { t: Saved; onBack: () => void; onDone: () => void }) {
  const p = useProject(), assets = useStudio((s) => s.assets), footage = usePlan((s) => s.footage), [mine, setMine] = useState<Picks>({});
  const slots = useMemo(() => slotsOf(t), [t]), ready = assets.filter((a) => a.status === "ready" && !a.removed).length, preparing = assets.filter((a) => a.status === "processing").length;
  const picks = { ...useMemo(() => suggest(t, assets, footage), [t, assets, footage]), ...mine };
  const hasEdits = p.tracks.some((x) => !x.locked && x.clips.length), anyMain = slots.some((s) => s.kind === "picture" && picks[s.id]);
  const words = t.tracks.filter((x) => x.type === "text").flatMap((x) => x.clips).filter((c) => c.kind === "text");
  const build = () => {
    if (hasEdits) checkpoint(`Before the template "${t.name}"`);
    const before = project();
    applyEdit("Template", `Filled "${t.name}"`, () => [fillTemplate(project(), t, picks, assetMap())]);
    if (project() !== before) { select(null); onDone(); }
  };
  return (
    <div>
      <p className="text-dim">I picked something for every shot. Change what you like; the cuts, looks and text come from the template.</p>
      {preparing > 0 && <p role="status" className="mt-2 text-lamp">{preparing} file{preparing > 1 ? "s are" : " is"} still being prepared and will show up here.</p>}
      {!ready && !preparing && <p className="mt-2 text-lamp">Add some clips or photos to this video first.</p>}
      <ul className="mt-3 max-h-[52vh] overflow-y-auto pr-1">{slots.map((s) => <SlotRow key={s.id} slot={s} n={slots.filter((x) => x.kind === "picture" && x.track === s.track).indexOf(s) + 1} picks={picks} onPick={(x) => setMine({ ...mine, [s.id]: x })} />)}</ul>
      {words.length > 0 && <p className="mt-3 text-xs text-dim">It also brings {words.length} text{words.length > 1 ? "s" : ""} ("{words[0]!.kind === "text" ? words[0]!.text.slice(0, 40) : ""}"{words.length > 1 ? " and more" : ""}) that you can rewrite on the timeline.</p>}
      <div className="flex items-center justify-end gap-2 pt-4">{hasEdits && <span className="mr-auto text-xs text-dim">Replaces what's on the timeline now, except locked tracks. Undo brings it back.</span>}<button className="btn" onClick={onBack}>Back</button><button className="btn-main shrink-0 whitespace-nowrap" disabled={!anyMain} onClick={build}><Wand2 size={15} /> Put it on the timeline</button></div>
    </div>
  );
}

export function TemplatesDialog({ pick, onClose }: { pick: string | null; onClose: () => void }) {
  const [mine, setMine] = useState<Saved[]>([]), [chosen, setChosen] = useState<string | null>(pick), [name, setName] = useState<string | null>(null), [asking, setAsking] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const hasClips = useStudio((s) => s.history!.present.tracks.some((t) => t.clips.some((c) => c.kind !== "text")));
  useEffect(() => { templates().then(setMine, (e: Error) => setError(e.message)); }, []);
  const all: Saved[] = [...mine, ...BUILT_IN], t = all.find((x) => x.id === chosen);
  const save = async () => { setError(null); try { setMine(await api<Saved[]>("/api/templates", "POST", toTemplate(project(), assetMap(), name!.trim(), ""))); setName(null); notify("Template saved. You can use it in any video."); } catch (e) { setError((e as Error).message); } };
  const about = (x: Saved) => { const s = slotsOf(x), end = Math.max(0, ...x.tracks.flatMap((y) => y.clips.map((c) => c.start + c.duration))) / x.fps; return x.hint || `${Math.round(end)} seconds, ${s.filter((y) => y.kind === "picture").length} shots. Made by you.`; };
  if (t) return <Modal key="fill" title={t.name} onClose={onClose} width={620}><Fill t={t} onBack={() => setChosen(null)} onDone={onClose} /></Modal>;
  return (
    <Modal key="list" title="Templates" onClose={onClose} width={560}>
      <p className="text-dim">A template keeps the cuts, looks, text and sound levels of a video. You only swap in your own clips.</p>
      <ul className="mt-4 max-h-[52vh] space-y-2 overflow-y-auto pr-1">
        {all.map((x) => (
          <li key={x.id} className="flex rounded-lg border border-line hover:border-dim">
            <button className="min-w-0 flex-1 space-y-2 p-3 text-left" onClick={() => setChosen(x.id)}><span className="block"><span className="block truncate font-medium">{x.name}</span><span className="block text-xs text-dim">{about(x)}</span></span><Rhythm t={x} /></button>
            {!x.id.startsWith("builtin-") && (asking === x.id
              ? <span className="flex items-center gap-2 pr-3">Delete? <button className="btn py-1" onClick={() => setAsking(null)}>Keep</button><button className="btn py-1 text-bad" onClick={() => void api<Saved[]>(`/api/templates/${x.id}`, "DELETE").then((l) => { setMine(l); setAsking(null); }, (e: Error) => setError(e.message))}>Delete</button></span>
              : <button className="px-3 text-dim hover:text-ink" title="Delete this template" aria-label={`Delete the template ${x.name}`} onClick={() => setAsking(x.id)}><Trash2 size={14} /></button>)}
          </li>))}
      </ul>
      {error && <p role="alert" className="mt-3 text-bad">{error}</p>}
      <div className="mt-4 border-t border-line pt-4">
        {name === null ? <button className="btn w-full" disabled={!hasClips} title={hasClips ? undefined : "Put some clips on the timeline first"} onClick={() => setName(project().name.slice(0, 60))}><Plus size={14} /> Make a template of this video</button>
          : <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save(); }}><input autoFocus className="field" aria-label="Template name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /><button className="btn-main" disabled={!name.trim()}><LayoutTemplate size={14} /> Save</button></form>}
        <p className="mt-2 text-xs text-dim">Your clips and captions aren't part of it, and neither are colour files (LUTs).</p>
      </div>
    </Modal>
  );
}
