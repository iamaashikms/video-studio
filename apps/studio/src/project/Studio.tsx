/** The editor screen: puts the panels together and handles the keyboard shortcuts. */
import { ChevronLeft, History, LayoutTemplate, Redo2, Undo2, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { useAssistant } from "../assistant/assistant.ts";
import { MediaLibrary } from "../media-library/MediaLibrary.tsx";
import { Preview, togglePlay } from "../preview/Preview.tsx";
import { deleteSelected, player, project, redoEdit, run, seek, select, setRange, splitAtPlayhead, undoEdit, usePlayhead, useProject, useStudio } from "../store.ts";
import { TimelinePanel } from "../timeline/TimelinePanel.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { ExportDialog, useExportJobs } from "./ExportDialog.tsx";
import { Overlay } from "./Overlay.tsx";
import { openOverlay } from "./versions.ts";
import { ShapeBar } from "./ShapeBar.tsx";
import { MOD, SHIFT_MOD } from "./formats.ts";

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        useAssistant.setState({ tab: "assistant" });
        requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[aria-label="Tell the assistant what to change"]')?.focus());
        return;
      }
      if (document.querySelector("dialog[open]") || el.closest("textarea, select, [contenteditable], input:not([type=range]):not([type=checkbox])")) return;
      const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase(), { frame } = usePlayhead.getState();
      const act = (fn: () => void) => { e.preventDefault(); fn(); };
      if (mod && key === "z") return act(e.shiftKey ? redoEdit : undoEdit);
      if (mod && key === "d") return act(() => { const id = useStudio.getState().selected; if (id) run({ type: "duplicateClip", clipId: id }); });
      if (mod || e.altKey) return;
      if (key === " ") { if (el.closest("button")) el.blur(); return act(togglePlay); }
      if (el.closest("input")) return;
      if (key === "s") return act(splitAtPlayhead);
      if (key === "delete" || key === "backspace") return act(deleteSelected);
      if (key === "escape") return act(() => { select(null); setRange(null); });
      if (key === "home") return act(() => seek(0));
      if (key === "end") return act(() => seek(Infinity));
      if (key === "arrowleft" || key === "arrowright") return act(() => { player.current?.pause(); seek(frame + (key === "arrowleft" ? -1 : 1) * (e.shiftKey ? project().fps : 1)); });
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
}

function SaveStatus() {
  const save = useStudio((s) => s.save);
  return <span role="status" className={save.state === "problem" ? "text-bad" : "text-dim"}>
    {save.state === "saved" ? "Saved" : save.state === "problem" ? `Not saved: ${save.message}` : "Saving…"}</span>;
}

export function Studio() {
  useShortcuts();
  const p = useProject();
  const canUndo = useStudio((s) => s.history!.past.length > 0), canRedo = useStudio((s) => s.history!.future.length > 0);
  const [exporting, setExporting] = useState(false);
  const { jobs, refresh, live, current } = useExportJobs();
  const [name, setName] = useState<string | null>(null);
  return (
    <div className="grid h-full grid-cols-[272px_minmax(0,1fr)_304px] grid-rows-[48px_minmax(0,1fr)_minmax(220px,38%)]">
      <header className="col-span-3 flex items-center gap-2 border-b border-line bg-panel px-2">
        <a href="#" className="icon-btn" title="Back to your videos" aria-label="Back to your videos"><ChevronLeft size={18} /></a>
        <input aria-label="Video name" className="w-56 truncate rounded-md border border-transparent bg-transparent px-2 py-1 font-semibold hover:border-line focus:border-line focus:bg-bg" maxLength={200}
          value={name ?? p.name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          onBlur={() => { if (name?.trim() && name.trim() !== p.name) run({ type: "updateProject", patch: { name: name.trim() } }); setName(null); }} />
        <SaveStatus />
        <span className="flex-1" />
        <button className="icon-btn" disabled={!canUndo} onClick={undoEdit} title={`Undo (${MOD}Z)`} aria-label="Undo"><Undo2 size={17} /></button>
        <button className="icon-btn" disabled={!canRedo} onClick={redoEdit} title={`Redo (${SHIFT_MOD}Z)`} aria-label="Redo"><Redo2 size={17} /></button>
        <button className="icon-btn" title="Versions: save, compare and go back" aria-label="Versions" onClick={() => openOverlay({ kind: "versions" })}><History size={17} /></button>
        <button className="icon-btn" title="Templates: reuse the cuts and looks of a video" aria-label="Templates" onClick={() => openOverlay({ kind: "templates", pick: null })}><LayoutTemplate size={17} /></button>
        <ShapeBar />
        <button className="btn-main ml-1" onClick={() => setExporting(true)}><Upload size={15} /> {live ? `Exporting${current?.progress != null ? ` ${Math.floor(current.progress * 100)}%` : "…"}` : "Export"}</button>
      </header>
      <MediaLibrary />
      <Preview />
      <Sidebar />
      <TimelinePanel />
      <Overlay />
      {exporting && <ExportDialog jobs={jobs} refresh={refresh} onClose={() => setExporting(false)} />}
    </div>
  );
}
