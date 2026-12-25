/** Small shared controls: dialogs, number boxes, sliders, choices and labelled rows. */
import { X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export function Modal({ title, onClose, children, wide, width = 460 }: { title: string; onClose: () => void; children: ReactNode; /** Nearly the whole window. */ wide?: boolean; width?: number }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onCancel={onClose}
      onPointerDown={(e) => e.target === ref.current && onClose()}
      style={{ width: wide ? "min(96vw, 1500px)" : `min(92vw, ${width}px)`, ...(wide ? { maxWidth: "none" } : {}) }} className="m-auto rounded-xl border border-line bg-panel p-0 text-ink shadow-2xl backdrop:bg-black/60">
      <div className="p-5"><div className="mb-4 flex items-center justify-between"><h2 className="text-base font-semibold">{title}</h2>{wide && <button className="icon-btn" title="Close" aria-label="Close" onClick={onClose}><X size={18} /></button>}</div>{children}</div>
    </dialog>
  );
}

/** A number box that applies on Enter or when you leave it, so half-typed values never apply. */
export function NumberBox({ value, onChange, label, step = 1, disabled }: { value: number; onChange: (n: number) => void; label: string; step?: number; disabled?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = String(Math.round(value * 100) / 100);
  const apply = () => { const n = Number(draft); if (draft !== null && draft.trim() !== "" && Number.isFinite(n) && draft !== shown) onChange(n); setDraft(null); };
  return (
    <input aria-label={label} inputMode="decimal" disabled={disabled} value={draft ?? shown}
      className="w-14 rounded-md border border-line bg-bg px-1.5 py-1 text-right tabular-nums disabled:opacity-50"
      onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value)} onBlur={apply}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") { setDraft(null); }
        if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); setDraft(null); onChange(value + (e.key === "ArrowUp" ? step : -step)); }
      }} />
  );
}

export function SliderRow(p: { label: string; value: number; min: number; max: number; step: number; unit?: string; hint?: string; reset?: number; onChange: (n: number, gesture: string) => void }) {
  const gesture = useRef("");
  const id = useId();
  const clamp = (n: number) => Math.min(p.max, Math.max(p.min, n));
  return (
    <div className="grid grid-cols-[76px_1fr_auto] items-center gap-2" title={p.hint}>
      <label htmlFor={id} className="text-dim" onDoubleClick={() => p.reset !== undefined && p.onChange(p.reset, "")}>{p.label}</label>
      <input id={id} type="range" className="min-w-0" min={p.min} max={p.max} step={p.step} value={p.value}
        onPointerDown={() => (gesture.current = String(Date.now()))}
        onChange={(e) => p.onChange(Number(e.target.value), gesture.current)} />
      <span className="flex items-center gap-1"><NumberBox label={`${p.label} value`} value={p.value} step={p.step} onChange={(n) => p.onChange(clamp(n), "")} /><span className="w-4 text-dim">{p.unit}</span></span>
    </div>
  );
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, ReactNode, string?][]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-0.5 rounded-md border border-line bg-bg p-0.5">
      {options.map(([v, text, hint]) => (
        <button key={v} role="radio" aria-checked={v === value} title={hint} aria-label={hint} onClick={() => onChange(v)}
          className={`flex flex-1 items-center justify-center rounded px-2 py-1 ${v === value ? "bg-line text-ink" : "text-dim hover:text-ink"}`}>{text}</button>
      ))}
    </div>
  );
}

export const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-2.5 border-b border-line px-4 py-4"><h3 className="font-semibold">{title}</h3>{children}</section>
);
export const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-[76px_1fr] items-center gap-2"><span className="text-dim">{label}</span>{children}</div>
);
