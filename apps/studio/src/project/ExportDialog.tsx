/** The export window: formats, the check beforehand, progress, and the finished files. */
import { AlertTriangle, CircleCheck, FolderOpen, Info, OctagonAlert, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ExportJob } from "../../../server/src/exports.ts";
import { checkProject, type Finding } from "../../../../packages/export/check.ts";
import { PRESETS, outputSize, sameShape, viewFor, type ExportProfile } from "../../../../packages/export/profiles.ts";
import { shapeLike } from "../../../../packages/timeline-engine/shapes.ts";
import { measureText } from "./measureText.ts";
import { applyEdit, log } from "../assistant/assistant.ts";
import { api } from "../api.ts";
import { Modal } from "../components/ui.tsx";
import { attempt, saveAll, seek, select, time, useProject, useStudio } from "../store.ts";

const RUNNING = ["waiting", "preparing", "rendering", "finishing", "checking"];
const isRunning = (j: ExportJob) => RUNNING.includes(j.status);

const ICONS = { problem: <OctagonAlert size={15} className="mt-0.5 shrink-0 text-bad" />, check: <AlertTriangle size={15} className="mt-0.5 shrink-0 text-lamp" />, note: <Info size={15} className="mt-0.5 shrink-0 text-dim" /> };
function Findings({ list, onGo }: { list: Finding[]; onGo: () => void }) {
  return (
    <ul className="space-y-2">
      {list.map((f) => (
        <li key={f.id} className="flex gap-2">{ICONS[f.level]}<span className="min-w-0 flex-1 break-words">{f.text}
          {(f.fix || f.at !== null) && <span className="mt-1 flex gap-3">
            {f.fix && <button className="text-lamp underline" onClick={() => applyEdit("Quality Control", f.fix!.label, () => f.fix!.commands)}>{f.fix.label}</button>}
            {f.at !== null && <button className="text-dim underline hover:text-ink" onClick={() => { onGo(); if (f.clipId) select(f.clipId); seek(f.at!); }}>Show me</button>}</span>}</span></li>
      ))}
    </ul>
  );
}

type Saved = { id: string; profile: ExportProfile };
const SHAPES: [string, string, ExportProfile["shape"]][] = [["", "Same as the video", null], ["9:16", "Portrait 9:16", { width: 1080, height: 1920 }], ["4:5", "Portrait 4:5", { width: 1080, height: 1350 }], ["1:1", "Square 1:1", { width: 1080, height: 1080 }], ["16:9", "Landscape 16:9", { width: 1920, height: 1080 }]];

function OwnFormat({ onSave, onClose }: { onSave: (p: ExportProfile) => void; onClose: () => void }) {
  const [d, setD] = useState<ExportProfile>({ ...PRESETS[0]!.profile, name: "" }), [own, setOwn] = useState<{ w: string; h: string } | null>(null);
  const set = (x: Partial<ExportProfile>) => setD({ ...d, ...x });
  const row = "grid grid-cols-[92px_1fr] items-center gap-2";
  const size = own && { width: Math.round(Number(own.w) / 2) * 2, height: Math.round(Number(own.h) / 2) * 2 };
  const ok = d.name.trim() && (!size || [size.width, size.height].every((n) => n >= 64 && n <= 7680));
  return (
    <form className="space-y-2.5 rounded-lg border border-line p-3" onSubmit={(e) => { e.preventDefault(); if (ok) onSave({ ...d, name: d.name.trim(), shape: size ?? d.shape }); }}>
      <label className={row}><span className="text-dim">Name</span><input autoFocus className="field" maxLength={60} value={d.name} placeholder="Client version" onChange={(e) => set({ name: e.target.value })} /></label>
      <label className={row}><span className="text-dim">Shape</span><select className="field" value={own ? "own" : SHAPES.find((s) => s[2]?.width === d.shape?.width && s[2]?.height === d.shape?.height)?.[0] ?? ""} onChange={(e) => { if (e.target.value === "own") setOwn({ w: "1200", h: "628" }); else { setOwn(null); set({ shape: SHAPES.find((s) => s[0] === e.target.value)![2] }); } }}>{SHAPES.map(([id, n]) => <option key={id} value={id}>{n}</option>)}<option value="own">Your own proportions</option></select></label>
      {own && <div className={row}><span className="text-dim">Width, height</span><span className="flex items-center gap-2"><input aria-label="Width" inputMode="numeric" className="field" value={own.w} onChange={(e) => setOwn({ ...own, w: e.target.value })} />×<input aria-label="Height" inputMode="numeric" className="field" value={own.h} onChange={(e) => setOwn({ ...own, h: e.target.value })} /></span></div>}
      <label className={row}><span className="text-dim">Sharpness</span><select className="field" value={d.size} onChange={(e) => set({ size: Number(e.target.value) as ExportProfile["size"] })}><option value={540}>540, draft</option><option value={720}>720, small</option><option value={1080}>1080, full HD</option><option value={2160}>2160, 4K</option></select></label>
      <label className={row}><span className="text-dim">File type</span><select className="field" value={d.codec} onChange={(e) => set({ codec: e.target.value as ExportProfile["codec"] })}><option value="h264">H.264, plays everywhere</option><option value="h265">H.265, smaller, newer devices</option></select></label>
      <label className={row}><span className="text-dim">Quality</span><select className="field" value={d.quality} onChange={(e) => set({ quality: e.target.value as ExportProfile["quality"] })}><option value="best">Best</option><option value="small">Smaller file</option></select></label>
      <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn" disabled={!ok}>Save format</button></div>
    </form>
  );
}

const remembered = () => { try { return JSON.parse(localStorage.getItem("export") ?? "") as { loud: boolean; gentle: boolean; fit: ExportProfile["fit"] }; } catch { return { loud: false, gentle: false, fit: "fill" as const }; } };

function Choose({ onStarted, onClose }: { onStarted: () => void; onClose: () => void }) {
  const p = useProject(), assets = useStudio((s) => s.assets), looking = useStudio((s) => s.shape);
  const [chosen, setChosen] = useState<string[]>([looking ? `same-${looking}` : "same"]), [saved, setSaved] = useState<Saved[]>([]), [making, setMaking] = useState(false);
  const [options, setOptions] = useState(remembered), [error, setError] = useState<string | null>(null), [starting, setStarting] = useState(false);
  useEffect(() => { attempt(api<Saved[]>("/api/presets").then(setSaved)); }, []);
  useEffect(() => localStorage.setItem("export", JSON.stringify(options)), [options]);
  // In a portrait video "Reels" would be the same file as "Full quality".
  const [full, ...others] = PRESETS;
  const all = [{ ...full!, shapeId: null }, ...p.shapes.map((s) => ({ id: `same-${s.id}`, hint: "Your version in this shape", profile: { ...full!.profile, name: `Full quality, ${s.name}`.slice(0, 60) }, shapeId: s.id })),
    ...[...others.filter((x) => !x.profile.shape || !sameShape(p, x.profile.shape)), ...saved.map((s) => ({ ...s, hint: "Your format" }))].map((x) => { const own = x.profile.shape && shapeLike(p, x.profile.shape, looking); return { ...x, hint: own?.id ? `Uses your ${p.shapes.find((s) => s.id === own.id)!.name} version` : x.hint, shapeId: x.profile.shape ? null : looking }; })];
  const view = (x: { profile: ExportProfile; shapeId: string | null }) => viewFor(p, x.profile, x.shapeId);
  const picked = all.filter((x) => chosen.includes(x.id)), reshaped = picked.some((x) => !sameShape(view(x), x.profile.shape));
  const ready = (x: (typeof all)[number]): ExportProfile => ({ ...x.profile, loud: options.loud, fit: sameShape(view(x), x.profile.shape) ? "fill" : options.fit });
  const findings = useMemo(() => {
    const seen = new Map<string, Finding & { on: string[] }>();
    for (const x of picked) for (const f of checkProject(view(x), assets, ready(x), measureText)) { const k = `${f.id}${f.text}`, old = seen.get(k); if (old) old.on.push(x.profile.name); else seen.set(k, { ...f, on: [x.profile.name] }); }
    const order = { problem: 0, check: 1, note: 2 };
    return [...seen].map(([id, f]) => ({ ...f, id, text: picked.length > 1 && f.on.length < picked.length ? `${f.on.join(", ")}: ${f.text}` : f.text })).sort((a, b) => order[a.level] - order[b.level]);
  }, [p, assets, chosen, saved, options]);
  const start = async () => {
    setError(null); setStarting(true);
    try {
      await saveAll();
      log({ id: `qc-${Date.now()}`, agent: "Quality Control", label: "Checking the video before export", status: "completed", detail: findings.length ? findings.map((f) => f.text).join(" ") : "Nothing found", at: Date.now(), changes: [] });
      for (const x of picked) await api(`/api/projects/${p.id}/exports`, "POST", { profile: ready(x), gentle: options.gentle, shapeId: x.shapeId });
      onStarted();
    } catch (e) { setError((e as Error).message); setStarting(false); }
  };
  return (
    <div>
      <div className="max-h-[66vh] space-y-4 overflow-y-auto pr-1">
        <fieldset><legend className="mb-2 text-dim">Pick one or more. Each becomes its own file.</legend>
          <div className="grid grid-cols-2 gap-1.5">
            {all.map((x) => { const { width, height } = outputSize(view(x), x.profile), on = chosen.includes(x.id), own = saved.some((s) => s.id === x.id); return (
              <div key={x.id} className={`flex rounded-lg border has-focus-visible:outline-2 has-focus-visible:outline-lamp ${on ? "border-lamp bg-raised" : "border-line"}`}>
                <label className="flex min-w-0 flex-1 cursor-pointer gap-2 p-2.5"><input type="checkbox" className="mt-1 self-start accent-lamp" checked={on} onChange={(e) => setChosen(e.target.checked ? [...chosen, x.id] : chosen.filter((c) => c !== x.id))} />
                  <span className="min-w-0"><span className="block truncate font-medium">{x.profile.name}</span><span className="block text-[11px] leading-tight text-dim">{x.hint}</span><span className="block text-[11px] text-dim tabular-nums">{width} × {height}</span></span></label>
                {own && <button className="px-1.5 text-dim hover:text-ink" title="Delete this format" aria-label={`Delete the format ${x.profile.name}`} onClick={() => { setChosen(chosen.filter((c) => c !== x.id)); attempt(api<Saved[]>(`/api/presets/${x.id}`, "DELETE").then(setSaved)); }}><Trash2 size={13} /></button>}
              </div>); })}
          </div></fieldset>
        {making ? <OwnFormat onClose={() => setMaking(false)} onSave={(profile) => attempt(api<Saved[]>("/api/presets", "POST", { profile }).then((l) => { setSaved(l); setChosen([...chosen, l.at(-1)!.id]); setMaking(false); }))} />
          : <button className="text-dim underline hover:text-ink" onClick={() => setMaking(true)}>Make your own format</button>}
        <div className="space-y-2">
          {reshaped && <label className="grid grid-cols-[1fr_190px] items-center gap-2"><span>When the shape is different</span><select className="field" value={options.fit} onChange={(e) => setOptions({ ...options, fit: e.target.value as ExportProfile["fit"] })}><option value="fill">Fill it, cropping clips</option><option value="blur">Show all, blurred edges</option><option value="bars">Show all, black bars</option></select></label>}
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 accent-lamp" checked={options.loud} onChange={(e) => setOptions({ ...options, loud: e.target.checked })} /><span>Even out the loudness <span className="block text-[11px] text-dim">As loud as other videos on social apps</span></span></label>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 accent-lamp" checked={options.gentle} onChange={(e) => setOptions({ ...options, gentle: e.target.checked })} /><span>Go easy on this computer <span className="block text-[11px] text-dim">Slower, but leaves room for other apps</span></span></label>
        </div>
        <section className="border-t border-line pt-3"><h3 className="mb-2 font-semibold">Quality check</h3>
          {!picked.length ? <p className="text-dim">Pick a format to check the video.</p> : findings.length ? <Findings list={findings} onGo={onClose} /> : <p className="flex gap-2"><CircleCheck size={15} className="mt-0.5 text-lamp" /> Nothing found. Good to go.</p>}</section>
      </div>
      {error && <p role="alert" className="pt-3 text-bad">{error}</p>}
      <div className="flex justify-end gap-2 pt-4"><button className="btn" onClick={onClose}>Close</button><button className="btn-main" disabled={starting || !picked.length} onClick={() => void start()}>{picked.length > 1 ? `Export ${picked.length} files` : findings.some((f) => f.level === "problem") ? "Export anyway" : "Export"}</button></div>
    </div>
  );
}

function Job({ job, onGo }: { job: ExportJob; onGo: () => void }) {
  return (
    <li className="space-y-2 border-t border-line pt-3 first:border-0 first:pt-0">
      <div className="flex items-baseline justify-between gap-2"><h3 className="min-w-0 truncate font-semibold">{job.name}</h3>
        {isRunning(job) && <button className="shrink-0 text-dim underline hover:text-ink" onClick={() => attempt(api(`/api/exports/${job.id}`, "DELETE"))}>Cancel</button>}</div>
      {isRunning(job) && <><div className="flex justify-between text-dim"><span>{job.detail}</span><span className="tabular-nums">{job.progress === null ? "" : `${Math.floor(job.progress * 100)}%`}</span></div>
        {job.status !== "waiting" && <progress className="h-2 w-full accent-lamp" value={job.progress ?? undefined} max={1} aria-label={job.detail} />}</>}
      {job.status === "done" && job.result && <>
        <p className="break-words text-dim">{job.result.width} × {job.result.height} · {time(job.result.seconds, 1)} · {(job.result.bytes / 1e6).toFixed(1)} MB · made in {job.result.took < 1.5 ? "1 second" : `${Math.round(job.result.took)} seconds`}{job.drawn && job.drawn.frames < job.drawn.of && `, ${Math.round((1 - job.drawn.frames / job.drawn.of) * 100)}% reused`}</p>
        {job.report.length ? <Findings list={job.report} onGo={onGo} /> : <p className="flex gap-2"><CircleCheck size={15} className="mt-0.5 text-lamp" /> Checked: picture, sound and length are fine.</p>}
        <button className="btn" onClick={() => attempt(api(`/api/exports/${job.id}/reveal`, "POST", {}))}><FolderOpen size={15} /> Show in folder</button></>}
      {job.status === "failed" && <><p className="text-bad">This export didn't finish.</p><p className="break-words text-dim">{job.error}</p></>}
      {job.status === "cancelled" && <p className="text-dim">Cancelled. No file was made.</p>}
    </li>
  );
}

export function ExportDialog({ jobs, refresh, onClose }: { jobs: ExportJob[]; refresh: () => void; onClose: () => void }) {
  const [choosing, setChoosing] = useState(!jobs.some(isRunning));
  const live = jobs.some(isRunning);
  return (
    <Modal title={choosing ? "Export video" : live ? "Exporting" : "Your videos"} onClose={onClose}>
      {choosing ? <Choose onClose={onClose} onStarted={() => { refresh(); setChoosing(false); }} /> : <>
        <ul className="max-h-[66vh] space-y-3 overflow-y-auto pr-1">{jobs.map((j) => <Job key={j.id} job={j} onGo={onClose} />)}</ul>
        {live && <p className="pt-3 text-dim">You can close this and keep editing. Exports use the video as it was when you started.</p>}
        <div className="flex justify-end gap-2 pt-4"><button className="btn" onClick={() => setChoosing(true)}>Export more</button><button className="btn-main" onClick={onClose}>{live ? "Keep editing" : "Close"}</button></div></>}
    </Modal>
  );
}

/** Keeps the exports of this video current while the editor is open, even with the window closed. */
export function useExportJobs() {
  const id = useProject().id, [jobs, setJobs] = useState<ExportJob[]>([]);
  const refresh = () => void api<ExportJob[]>(`/api/projects/${id}/exports`).then(setJobs, () => {});
  useEffect(refresh, [id]);
  const live = jobs.some(isRunning);
  useEffect(() => { if (!live) return; const t = setInterval(refresh, 500); return () => clearInterval(t); }, [id, live]);
  // Every result also ends up in Activity.
  const over = jobs.filter((j) => j.status === "done" || j.status === "failed").map((j) => j.id).join();
  useEffect(() => {
    for (const j of jobs) if (over.includes(j.id)) log({ id: `check-${j.id}`, agent: "Quality Control", label: `Exported "${j.name}"`, status: j.status === "done" ? "completed" : "failed", detail: j.error ?? (j.report.length ? j.report.map((f) => f.text).join(" ") : "The finished file is fine"), at: Date.now(), changes: [] });
  }, [over]);
  return { jobs, refresh, live, current: jobs.find((j) => isRunning(j) && j.status !== "waiting") };
}
