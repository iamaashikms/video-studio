/** Ready-made titles and the user's own saved text designs. */
import { Trash2, Type } from "lucide-react";
import { useEffect, useState } from "react";
import { create } from "zustand";
import type { TextClip } from "../../../../packages/project-schema/index.ts";
import { TITLES, TITLE_IDS, textStyle, type TextStyle } from "../../../../packages/looks/presets.ts";
import { api } from "../api.ts";
import { Modal } from "../components/ui.tsx";
import { addText, attempt } from "../store.ts";

type Saved = { id: string; name: string; style: TextStyle };
/** The user's own designs, shared by all their videos. */
const useSaved = create<{ list: Saved[] | null }>(() => ({ list: null }));
const send = (p: Promise<Saved[]>) => attempt(p.then((list) => useSaved.setState({ list })));
function useDesigns() {
  const list = useSaved((s) => s.list);
  useEffect(() => { if (!useSaved.getState().list) send(api<Saved[]>("/api/styles")); }, []);
  return list ?? [];
}

const sample = (s: TextStyle) => ({ fontFamily: `"${s.font}", sans-serif`, fontWeight: s.weight, color: s.color, letterSpacing: `${s.spacing}em`, background: s.background ?? undefined });

/** "Add text" with ready-made titles and the user's own. */
export function AddText() {
  const [open, setOpen] = useState(false), saved = useDesigns();
  const pick = (d: Parameters<typeof addText>[0]) => { addText(d); setOpen(false); };
  const card = "min-w-0 rounded-md border border-line p-2 text-left hover:border-lamp hover:bg-line/50";
  return <>
    <button className="btn" onClick={() => setOpen(true)}><Type size={15} /> Add text</button>
    {open && <Modal title="Add text" onClose={() => setOpen(false)}>
      <div className="max-h-[65vh] space-y-4 overflow-y-auto">
        <div className="grid grid-cols-2 gap-2">
          {TITLE_IDS.map((k) => { const d = TITLES[k]; return (
            <button key={k} className={card} onClick={() => pick(d)}>
              <span aria-hidden className="mb-1.5 flex h-12 items-center justify-center overflow-hidden rounded bg-black px-2 text-center text-[15px] leading-tight whitespace-pre-line" style={sample(d.style)}>{d.text}</span>
              <span className="block font-medium">{d.name}</span><span className="block text-[11px] text-dim">{d.hint}</span></button>); })}
        </div>
        {saved.length > 0 && <section><h3 className="mb-2 font-semibold">Your designs</h3><ul className="grid grid-cols-2 gap-2">
          {saved.map((s) => <li key={s.id} className="flex items-center gap-1"><button className={`${card} flex-1`} onClick={() => pick({ style: s.style })}><span className="block truncate" style={{ fontFamily: `"${s.style.font}"`, fontWeight: s.style.weight }}>{s.name}</span></button>
            <button className="icon-btn" title="Delete this design" aria-label={`Delete the design ${s.name}`} onClick={() => send(api<Saved[]>(`/api/styles/${s.id}`, "DELETE"))}><Trash2 size={14} /></button></li>)}</ul></section>}
      </div>
    </Modal>}
  </>;
}

/** Changes how existing text looks, keeping its words and timing. */
export function TextDesign({ clip, set }: { clip: TextClip; set: (patch: Record<string, unknown>) => void }) {
  const saved = useDesigns(), [name, setName] = useState<string | null>(null), now = JSON.stringify(textStyle(clip));
  const all = [...TITLE_IDS.map((id) => ({ id: id as string, name: TITLES[id].name, style: TITLES[id].style })), ...saved];
  const current = all.find((d) => JSON.stringify(textStyle(d.style)) === now)?.id ?? "";
  const save = () => { if (name?.trim()) send(api<Saved[]>("/api/styles", "POST", { name: name.trim(), style: textStyle(clip) })); setName(null); };
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[76px_1fr] items-center gap-2"><span className="text-dim">Design</span>
        <select aria-label="Design" className="field" value={current} onChange={(e) => { const d = all.find((x) => x.id === e.target.value); if (d) set({ ...d.style }); }}>
          {!current && <option value="">Your own mix</option>}
          <optgroup label="Ready-made">{all.slice(0, TITLE_IDS.length).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</optgroup>
          {saved.length > 0 && <optgroup label="Your designs">{saved.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</optgroup>}</select></div>
      {!current && (name === null
        ? <button className="btn w-full" onClick={() => setName("")}>Save this design</button>
        : <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); save(); }}><input autoFocus className="field min-w-0 flex-1" aria-label="Name of the design" placeholder="Name it" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /><button className="btn" disabled={!name.trim()}>Save</button><button type="button" className="btn" onClick={() => setName(null)}>Cancel</button></form>)}
    </div>
  );
}
