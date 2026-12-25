/** The list of saved versions: saving, naming, comparing, going back. */
import { Bookmark, Clock, Pencil, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { VersionInfo } from "../../../server/src/versions.ts";
import { Modal } from "../components/ui.tsx";
import { attempt, notify, project, time, useStudio } from "../store.ts";
import { openOverlay, remove, rename, restore, saveNamed, versionName, versionProject, versions } from "./versions.ts";

const when = (at: string) => { const d = new Date(at), today = d.toDateString() === new Date().toDateString(); return `${today ? "Today" : d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`; };

export function VersionsDialog({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<VersionInfo[] | null>(null), [name, setName] = useState(""), [other, setOther] = useState<string>(""), [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<string | null>(null), [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const empty = !useStudio((s) => s.history!.present.tracks.some((t) => t.clips.length));
  useEffect(() => attempt(versions().then(setList)), []);
  const work = async (job: () => Promise<unknown>) => { setBusy(true); try { await job(); } catch (e) { notify((e as Error).message, true); } finally { setBusy(false); } };
  const compareWith = (v: VersionInfo) => work(async () => {
    const against = list?.find((x) => x.id === other && x.id !== v.id), a = { label: versionName(v), project: await versionProject(v.id) };
    openOverlay({ kind: "compare", a, b: against ? { label: versionName(against), project: await versionProject(against.id) } : { label: "Now", project: project() } });
  });
  const save = () => work(async () => { setList(await saveNamed(name.trim())); setName(""); notify("Version saved."); });
  return (
    <Modal title="Versions" onClose={onClose} width={560}>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save(); }}>
        <input className="field" aria-label="Name for this version" placeholder="Name the video as it is now, such as First cut" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn-main shrink-0" disabled={busy || empty || !name.trim()}>Save version</button></form>
      <p className="mt-2 text-xs text-dim">Versions are also kept by themselves every ten minutes and before big changes. The newest 40 of those stay; ones you name stay until you delete them.</p>
      {(list?.length ?? 0) > 1 && <label className="mt-4 flex items-center gap-2"><span className="shrink-0 text-dim">Compare with</span><select className="field" value={other} onChange={(e) => setOther(e.target.value)}><option value="">The video as it is now</option>{list!.map((v) => <option key={v.id} value={v.id}>{versionName(v)}, {when(v.at)}</option>)}</select></label>}
      {list?.length === 0 && <p className="mt-5 text-dim">No versions yet.</p>}
      <ul className="mt-3 max-h-[48vh] overflow-y-auto">
        {list?.map((v) => (
          <li key={v.id} className="flex items-center gap-2 border-t border-line py-2 first:border-0">
            {v.name ? <Bookmark size={15} className="shrink-0 text-lamp" /> : <Clock size={15} className="shrink-0 text-dim" />}
            {editing?.id === v.id
              ? <form className="flex min-w-0 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); if (editing.name.trim()) void work(async () => { setList(await rename(v.id, editing.name.trim())); setEditing(null); }); }}><input autoFocus className="field" aria-label="Version name" maxLength={80} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setEditing(null); } }} /><button className="btn">Save</button></form>
              : <span className="min-w-0 flex-1"><span className={`block truncate ${v.name ? "font-medium" : ""}`}>{versionName(v)}</span><span className="block text-xs text-dim">{when(v.at)} · {time(v.seconds, 1)} · {v.clips} clip{v.clips === 1 ? "" : "s"}</span></span>}
            {asking === v.id
              ? <span className="flex items-center gap-2">Delete it for good? <button className="btn py-1" onClick={() => setAsking(null)}>Keep</button><button className="btn py-1 text-bad" onClick={() => void work(async () => { setList(await remove(v.id)); setAsking(null); })}>Delete</button></span>
              : editing?.id !== v.id && <>
                <button className="btn py-1" disabled={busy} onClick={() => void compareWith(v)}>Compare</button>
                <button className="btn py-1" disabled={busy} title="Puts this version on the timeline. Undo takes you back." onClick={() => void work(async () => { await restore(v); onClose(); })}>Go back to it</button>
                <button className="icon-btn" title={v.name ? "Rename" : "Name it, so it is kept"} aria-label={`Name the version ${versionName(v)}`} onClick={() => setEditing({ id: v.id, name: v.name ?? "" })}><Pencil size={14} /></button>
                <button className="icon-btn" title="Delete" aria-label={`Delete the version ${versionName(v)}`} onClick={() => setAsking(v.id)}><Trash2 size={14} /></button></>}
          </li>))}
      </ul>
      <div className="flex justify-end pt-4"><button className="btn" onClick={onClose}>Close</button></div>
    </Modal>
  );
}
