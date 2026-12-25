/** The first screen: starting a video and opening an earlier one. */
import { Film, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import type { Project } from "../../../../packages/project-schema/index.ts";
import { api, type ProjectSummary } from "../api.ts";
import { addFiles, attempt, notify, useStudio } from "../store.ts";
import { BUILT_IN } from "../../../../packages/templates/builtin.ts";
import { templates, type Saved } from "../templates/TemplatesDialog.tsx";
import { openOverlay } from "./versions.ts";
import { FORMATS, validSide } from "./formats.ts";

export function Home() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [name, setName] = useState("");
  const [brief, setBrief] = useState("");
  const [format, setFormat] = useState<string>("9:16");
  const [custom, setCustom] = useState({ width: "1080", height: "1350" });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<Saved[]>([]), [template, setTemplate] = useState("");
  useEffect(() => { openOverlay(null); attempt(api<ProjectSummary[]>("/api/projects").then(setProjects)); attempt(templates().then(setMine)); }, []);

  const create = async () => {
    const f = FORMATS.find((x) => x.id === format);
    const size = f ? { width: f.width, height: f.height } : { width: Number(custom.width), height: Number(custom.height) };
    if (!validSide(size.width) || !validSide(size.height)) return notify("Width and height must be even numbers from 240 to 4096.", true);
    setBusy(true);
    try {
      const p = await api<Project>("/api/projects", "POST", { name, brief, ...size });
      // The address opens the project; what follows waits for it, so it is opened only once.
      const opened = new Promise<void>((done) => { const stop = useStudio.subscribe((s) => { if (s.history?.present.id === p.id) { stop(); done(); } }); });
      location.hash = `#/${p.id}`;
      await opened;
      if (template) openOverlay({ kind: "templates", pick: template });
      void addFiles(files, null);
    } catch (e) { notify((e as Error).message, true); setBusy(false); }
  };

  return (
    <main className="mx-auto grid h-full max-w-6xl gap-10 overflow-auto px-8 py-12 lg:grid-cols-[400px_1fr] lg:content-start">
      <section>
        <h1 className="mb-6 text-2xl font-semibold">New video</h1>
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <label className="block space-y-1.5"><span className="font-medium">Name</span>
            <input className="field" value={name} maxLength={200} placeholder="Untitled video" onChange={(e) => setName(e.target.value)} /></label>
          <fieldset>
            <legend className="mb-1.5 font-medium">Shape</legend>
            <div className="grid grid-cols-4 gap-2">
              {[...FORMATS, { id: "custom", name: "Custom", use: "Your own size", width: 4, height: 5 }].map((f) => (
                <label key={f.id} title={f.use} className={`flex cursor-pointer flex-col items-center gap-2 rounded-lg border px-1 py-3 has-focus-visible:outline-2 has-focus-visible:outline-lamp ${format === f.id ? "border-lamp bg-raised" : "border-line hover:bg-panel"}`}>
                  <input type="radio" name="format" className="sr-only" checked={format === f.id} onChange={() => setFormat(f.id)} />
                  <span className="flex h-10 items-center"><span className={`rounded-xs border-2 ${format === f.id ? "border-lamp" : "border-dim"} ${f.id === "custom" ? "border-dashed" : ""}`} style={{ aspectRatio: `${f.width}/${f.height}`, [f.width > f.height ? "width" : "height"]: 36 }} /></span>
                  <span>{f.name}</span><span className="text-xs text-dim">{f.id === "custom" ? "any size" : f.id}</span>
                </label>
              ))}
            </div>
            {format === "custom" && (
              <div className="mt-2 flex items-center gap-2">
                <input aria-label="Width in pixels" className="field" inputMode="numeric" value={custom.width} onChange={(e) => setCustom({ ...custom, width: e.target.value })} /> ×
                <input aria-label="Height in pixels" className="field" inputMode="numeric" value={custom.height} onChange={(e) => setCustom({ ...custom, height: e.target.value })} />
              </div>
            )}
          </fieldset>
          <label className="block space-y-1.5"><span className="font-medium">What should it feel like? <span className="font-normal text-dim">Optional</span></span>
            <textarea className="field h-24 resize-none" value={brief} placeholder="A slow, eerie walk through the house that ends on the open door" onChange={(e) => setBrief(e.target.value)} /></label>
          <label className="block space-y-1.5"><span className="font-medium">Start from <span className="font-normal text-dim">Optional</span></span>
            <select className="field" value={template} onChange={(e) => { setTemplate(e.target.value); const t = [...mine, ...BUILT_IN].find((x) => x.id === e.target.value), f = t && FORMATS.find((x) => x.width === t.width && x.height === t.height); if (t) { setFormat(f?.id ?? "custom"); if (!f) setCustom({ width: String(t.width), height: String(t.height) }); } }}>
              <option value="">An empty timeline</option>{mine.length > 0 && <optgroup label="Your templates">{mine.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>}<optgroup label="Ready-made templates">{BUILT_IN.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup></select></label>
          <label className="flex cursor-pointer items-center justify-center rounded-lg border border-dashed border-line px-4 py-5 text-center text-dim hover:bg-panel has-focus-visible:outline-2 has-focus-visible:outline-lamp"
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); setFiles([...files, ...e.dataTransfer.files]); }}>
            <input type="file" multiple accept="video/*,audio/*,image/*,.heic" className="sr-only" onChange={(e) => setFiles([...(e.target.files ?? [])])} />
            {files.length ? <span className="text-ink">{files.length === 1 ? files[0]!.name : `${files.length} files chosen`}</span> : "Drop clips, music and photos here, or click to choose. You can add more later."}
          </label>
          <button className="btn-main w-full py-2.5" disabled={busy}><Plus size={16} /> Create video</button>
        </form>
      </section>
      <section>
        <h2 className="mb-6 text-2xl font-semibold">Your videos</h2>
        {projects?.length === 0 && <p className="text-dim">Nothing here yet. Videos you create will show up here.</p>}
        <ul className="grid grid-cols-2 gap-4 xl:grid-cols-3">
          {projects?.map((p) => (
            <li key={p.id}>
              <a href={p.problem ? undefined : `#/${p.id}`} className="block overflow-hidden rounded-lg border border-line bg-panel hover:border-dim">
                <span className="flex h-32 items-center justify-center overflow-hidden bg-black/50">
                  {p.cover ? <span className="h-full w-full bg-contain bg-left bg-no-repeat" style={{ backgroundImage: `url(/media/${p.id}/${p.cover}/thumbs)`, backgroundSize: "auto 100%" }} /> : <Film className="text-line" size={32} />}
                </span>
                <span className="block p-3"><span className="block truncate font-medium">{p.name}</span>
                  <span className="text-xs text-dim">{p.problem ? `Can't be opened: ${p.problem}` : `${Math.round(p.seconds)}s · ${new Date(p.updatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`}</span></span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
