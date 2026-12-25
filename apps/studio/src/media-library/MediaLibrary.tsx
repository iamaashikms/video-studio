/** The list of imported files: adding, sorting, searching by content, and putting them on the timeline. */
import { AudioLines, Eye, ImageIcon, Plus, RotateCcw, Trash2 } from "lucide-react";
import { sourceTime, usePlan } from "../storyboard/plan.ts";
import { MomentThumb } from "../storyboard/PlanPanel.tsx";
import { useMemo, useState } from "react";
import type { Asset, Category } from "../../../../packages/project-schema/index.ts";
import type { Moment } from "../../../../packages/project-schema/footage.ts";
import { Modal } from "../components/ui.tsx";
import { addAsset, addFiles, patchAsset, time, useProject, useStudio } from "../store.ts";
import { AddText } from "../looks/TextDesigns.tsx";

const LABELS: Record<Category, string> = {
  footage: "Footage", music: "Music", sfx: "Sound effects", voiceover: "Voice-overs", image: "Images", graphic: "Graphics", reference: "Reference videos", other: "Other",
};
const ORDER = Object.keys(LABELS) as Category[];

function Thumb({ projectId, asset }: { projectId: string; asset: Asset }) {
  const src = `/media/${projectId}/${asset.id}/thumbs`;
  if (asset.status !== "ready" || asset.kind === "audio")
    return <span className="flex h-12 w-14 shrink-0 items-center justify-center rounded bg-bg text-dim">{asset.kind === "image" ? <ImageIcon size={18} /> : <AudioLines size={18} />}</span>;
  if (asset.kind === "image") return <img src={src} alt="" loading="lazy" className="h-12 w-14 shrink-0 rounded bg-bg object-cover" />;
  return <span className="h-12 w-14 shrink-0 rounded bg-bg bg-no-repeat" style={{ backgroundImage: `url(${src})`, backgroundSize: "auto 100%", ...(asset.thumbs!.width < 100 ? { width: asset.thumbs!.width / 2, marginInline: (56 - asset.thumbs!.width / 2) / 2 } : {}) }} />;
}

function MomentRow({ asset, moment: m }: { asset: Asset; moment: Moment }) {
  return (
    <div className="flex items-start gap-2 rounded-lg p-1.5 hover:bg-raised">
      <MomentThumb asset={asset} at={(m.from + m.to) / 2} most={48} />
      <span className="min-w-0 flex-1"><span className="line-clamp-3" title={m.what}>{m.what}</span><span className="block text-xs text-dim">{[asset.name, asset.kind === "video" && `${sourceTime(m.from)} to ${sourceTime(m.to)}`].filter(Boolean).join(" · ")}{m.problem && <span className="text-lamp"> · {m.problem}</span>}</span></span>
      <button className="icon-btn hover:bg-line" title="Add this part to the timeline" aria-label={`Add ${m.what} to timeline`} onClick={() => addAsset(asset, undefined, asset.kind === "video" ? m : undefined)}><Plus size={16} /></button>
    </div>
  );
}

export function MediaLibrary() {
  const p = useProject();
  const assets = useStudio((s) => s.assets), uploads = useStudio((s) => s.uploads);
  const [filter, setFilter] = useState<Category | "all" | "removed">("all");
  const [over, setOver] = useState(false);
  const [viewing, setViewing] = useState<Asset | null>(null);
  const used = useMemo(() => new Set(p.tracks.flatMap((t) => t.clips.flatMap((c) => ("assetId" in c ? [c.assetId] : [])))), [p.tracks]);
  const footage = usePlan((s) => s.footage);
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? assets.filter((a) => !a.removed).flatMap((a) => {
    const look = footage[a.id]?.look, hit = (t: string) => words.every((w) => t.toLowerCase().includes(w));
    const moments = (look?.moments ?? []).filter((m) => hit(`${a.name} ${m.what} ${m.framing} ${m.camera} ${m.problem ?? ""}`));
    return moments.map((m) => ({ a, m })) ;
  }) : [];
  const removed = assets.filter((a) => a.removed);
  const shown = filter === "removed" ? removed : assets.filter((a) => !a.removed && (filter === "all" || a.category === filter)).filter((a) => words.every((w) => a.name.toLowerCase().includes(w)));
  const count = (c: Category) => assets.filter((a) => !a.removed && a.category === c).length;
  const preferred = filter === "all" || filter === "removed" ? null : filter;

  return (
    <aside aria-label="Media" className={`flex min-h-0 flex-col border-r border-line bg-panel ${over ? "ring-2 ring-lamp ring-inset" : ""}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void addFiles([...e.dataTransfer.files], preferred); } setOver(false); }}>
      <div className="flex gap-2 p-3">
        <label className="btn flex-1 cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-lamp"><Plus size={15} /> Add media
          <input type="file" multiple accept="video/*,audio/*,image/*,.heic" className="sr-only" onChange={(e) => { void addFiles([...(e.target.files ?? [])], preferred); e.target.value = ""; }} /></label>
        <AddText />
      </div>
      <div className="space-y-2 px-3 pb-2">
        <input type="search" aria-label="Search your media" className="field" placeholder="Search names and what's in them" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Show" className="field" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="all">All media</option>
          {ORDER.map((c) => <option key={c} value={c}>{LABELS[c]} ({count(c)})</option>)}
          {removed.length > 0 && <option value="removed">Removed ({removed.length})</option>}
        </select>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {uploads.map((u) => (
          <li key={u.id} className="p-2"><span className="block truncate">{u.name}</span><progress className="h-1.5 w-full accent-lamp" value={u.progress} max={1} aria-label={`Copying ${u.name}`} /></li>
        ))}
        {words.length > 0 && !shown.length && !found.length && <li className="px-4 py-8 text-center text-dim">Nothing found.{assets.some((a) => a.kind !== "audio" && !footage[a.id]?.look) && " Clips can only be found by what's in them after you let the AI look at them, in the Plan tab."}</li>}
        {found.map(({ a, m }, i) => <li key={`${a.id}${i}`}><MomentRow asset={a} moment={m} /></li>)}
        {!words.length && !shown.length && !uploads.length && <li className="px-4 py-8 text-center text-dim">{filter === "all" ? "Drop your clips, music and photos here to start." : "Nothing here yet. Drop files here to add them."}</li>}
        {shown.map((a) => (
          <li key={a.id} draggable={a.status === "ready" && !a.removed} className="group flex items-center gap-2.5 rounded-lg p-2 hover:bg-raised"
            onDragStart={(e) => { e.dataTransfer.setData("application/x-asset", a.id); e.dataTransfer.effectAllowed = "copy"; }}
            onDoubleClick={() => !a.removed && addAsset(a)}>
            <Thumb projectId={p.id} asset={a} />
            <span className="min-w-0 flex-1">
              <span className="block truncate" title={a.name}>{a.name}</span>
              <span className={`block text-xs ${a.status === "failed" ? "text-bad" : "text-dim"}`} title={a.error ?? undefined}>
                {a.status === "processing" ? "Preparing…" : a.status === "failed" ? "Can't be used" : [a.duration && time(a.duration, 1), used.has(a.id) && "In use"].filter(Boolean).join(" · ") || "Image"}
              </span>
            </span>
            <span className="flex opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
              {a.removed
                ? <button className="icon-btn hover:bg-line" title="Put back" aria-label={`Put back ${a.name}`} onClick={() => patchAsset(a.id, { removed: false })}><RotateCcw size={15} /></button>
                : <>
                  <button className="icon-btn hover:bg-line" title="Look at this file" aria-label={`Look at ${a.name}`} onClick={() => setViewing(a)}><Eye size={15} /></button>
                  {a.status === "ready" && <button className="icon-btn hover:bg-line" title="Add to timeline" aria-label={`Add ${a.name} to timeline`} onClick={() => addAsset(a)}><Plus size={16} /></button>}
                </>}
            </span>
          </li>
        ))}
      </ul>
      {viewing && (
        <Modal title={viewing.name} onClose={() => setViewing(null)}>
          <div className="space-y-3">
            {viewing.status === "ready" && (viewing.kind === "video" ? <video controls className="max-h-[50vh] w-full bg-black" src={`/media/${p.id}/${viewing.id}/proxy`} />
              : viewing.kind === "audio" ? <audio controls className="w-full" src={`/media/${p.id}/${viewing.id}/proxy`} />
              : <img className="max-h-[50vh] w-full object-contain" alt="" src={`/media/${p.id}/${viewing.id}/proxy`} />)}
            {viewing.error && <p className="text-bad">{viewing.error}</p>}
            <p className="text-dim">{[viewing.width && `${viewing.width} × ${viewing.height}`, viewing.fps && `${Math.round(viewing.fps * 100) / 100} frames per second`, viewing.duration && time(viewing.duration, 1), `${(viewing.size / 1e6).toFixed(1)} MB`, viewing.hdr && "HDR", viewing.codec].filter(Boolean).join(" · ")}</p>
            {footage[viewing.id]?.look && <div className="max-h-56 overflow-y-auto"><p className="pb-1">{footage[viewing.id]!.look!.summary}</p>{footage[viewing.id]!.look!.moments.map((m, i) => <MomentRow key={i} asset={viewing} moment={m} />)}</div>}
            <label className="flex items-center gap-2">Kind
              <select className="field" value={viewing.category} onChange={(e) => { const category = e.target.value as Category; patchAsset(viewing.id, { category }); setViewing({ ...viewing, category }); }}>
                {ORDER.map((c) => <option key={c} value={c}>{LABELS[c]}</option>)}
              </select></label>
            <div className="flex justify-between"><button className="btn" onClick={() => { patchAsset(viewing.id, { removed: true }); setViewing(null); }}><Trash2 size={15} /> Remove from list</button><button className="btn" onClick={() => setViewing(null)}>Close</button></div>
          </div>
        </Modal>
      )}
    </aside>
  );
}
