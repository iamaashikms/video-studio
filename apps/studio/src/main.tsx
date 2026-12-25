/** Where the interface starts: shows the home screen or the editor, plus short messages to the user. */
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Home } from "./project/Home.tsx";
import { Studio } from "./project/Studio.tsx";
import { closeProject, notify, openProject, useStudio } from "./store.ts";
import "./style.css";

const fromHash = () => location.hash.match(/^#\/(project-[a-z0-9]+)$/)?.[1] ?? null;

function App() {
  const open = useStudio((s) => s.history?.present.id ?? null);
  const notice = useStudio((s) => s.notice);
  const [wanted, setWanted] = useState(fromHash);
  // Shown again for each message, which puts it in front of any open window.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (box.current?.matches(":popover-open")) box.current.hidePopover(); if (notice) box.current?.showPopover(); }, [notice]);
  useEffect(() => {
    const onHash = () => setWanted(fromHash());
    const onLeave = (e: BeforeUnloadEvent) => { const s = useStudio.getState(); if (s.history && s.save.state !== "saved" || s.uploads.length) e.preventDefault(); };
    addEventListener("hashchange", onHash);
    addEventListener("beforeunload", onLeave);
    return () => { removeEventListener("hashchange", onHash); removeEventListener("beforeunload", onLeave); };
  }, []);
  useEffect(() => {
    if (wanted === open) return;
    void (async () => {
      try {
        if (open) await closeProject();
        if (wanted) await openProject(wanted);
      } catch (e) {
        notify((e as Error).message, true);
        location.hash = open ? `#/${open}` : "";
      }
    })();
  }, [wanted, open]);
  return (
    <>
      {open ? <Studio key={open} /> : wanted ? <p className="p-10 text-dim">Opening your project…</p> : <Home />}
      <div ref={box} popover="manual" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-14 z-50 m-0 w-full border-0 bg-transparent p-0 text-ink"><div className="flex justify-center">
        {notice && <div className={`max-w-lg rounded-lg border bg-raised px-4 py-2 shadow-xl ${notice.bad ? "border-bad" : "border-line"}`}>{notice.text}</div>}</div>
      </div>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
