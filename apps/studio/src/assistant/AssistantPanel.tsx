/** The Assistant tab: the conversation, what each answer changed, and approving or undoing it. */
import { ArrowUp, Check, Columns2, LoaderCircle, Square, Undo2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { clipEnd, findClip } from "../../../../packages/project-schema/index.ts";
import { seek, select, setRange, time, useProject, useStudio } from "../store.ts";
import { openOverlay } from "../project/versions.ts";
import { useUnseen } from "../storyboard/plan.ts";
import { LookOffer } from "../storyboard/PlanPanel.tsx";
import { applyPlan, checkAi, declinePlan, instruct, stop, undoPlan, useAssistant, type Message } from "./assistant.ts";

export function showClip(id: string, p: ReturnType<typeof useProject>) {
  const found = findClip(p, id);
  if (found) { select(id); seek(found.clip.start); }
}

export function Changes({ changes }: { changes: { clipId: string | null; text: string }[] }) {
  const p = useProject();
  return (
    <ul className="space-y-1 text-dim">
      {changes.map((c, i) => <li key={i} className="border-l-2 border-line pl-2 break-words">
        {c.clipId && findClip(p, c.clipId) ? <button className="text-left hover:text-ink hover:underline" title="Show on the timeline" onClick={() => showClip(c.clipId!, p)}>{c.text}</button> : c.text}</li>)}
    </ul>
  );
}

function Reply({ m }: { m: Extract<Message, { from: "assistant" }> }) {
  return (
    <div className="space-y-2">
      {m.state === "proposed" && <p className="font-medium text-lamp">Nothing has changed yet. If you apply this:</p>}
      <p className={`whitespace-pre-wrap break-words ${m.state === "failed" ? "text-bad" : ""}`}>{m.text}</p>
      {m.changes.length > 0 && <Changes changes={m.changes} />}
      {m.note && <p className="text-lamp">{m.note}</p>}
      {m.state === "proposed" && <div className="flex gap-2"><button className="btn-main py-1" onClick={() => applyPlan(m.id)}><Check size={14} /> Apply</button><button className="btn py-1" onClick={() => declinePlan(m.id)}><X size={14} /> Don't apply</button></div>}
      {m.state === "applied" && <button className="btn py-1" onClick={() => undoPlan(m.id)}><Undo2 size={14} /> Undo this</button>}
      {m.sides && (m.state === "proposed" || m.state === "applied") && <button className="btn py-1" onClick={() => openOverlay({ kind: "compare", a: { label: "Before", project: m.sides!.before }, b: { label: m.state === "proposed" ? "If you apply it" : "After", project: m.sides!.after } })}><Columns2 size={14} /> See before and after</button>}
      {m.state === "undone" && <p className="text-dim">Undone.</p>}
      {m.state === "declined" && <p className="text-dim">Not applied.</p>}
    </div>
  );
}

const IDEAS = ["Make this clip slower", "Trim this clip to 2 seconds", "Add a title at the start that says…", "Fade the music out at the end", "Remove the blurry parts"];

export function AssistantPanel() {
  const p = useProject();
  const { messages, busy, askFirst, draft, ai, activity } = useAssistant();
  const selected = useStudio((s) => s.selected), range = useStudio((s) => s.range);
  const unseen = useUnseen().length;
  const list = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [messages, busy]);
  const found = selected ? findClip(p, selected) : null;
  const name = found && (found.clip.kind === "text" ? `Text "${found.clip.text.slice(0, 30)}"` : found.clip.name);
  const part = range && `${time(range.from, p.fps)} to ${time(range.to, p.fps)}`;
  const about = [name, part].filter(Boolean).join(", ") || null;
  const send = () => void instruct(draft.trim(), about);
  const running = activity.findLast((a) => a.status === "running");
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={list} role="log" aria-label="Conversation" className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {!messages.length && (
          <div className="space-y-3">
            <p>Tell me what to change. Select a clip first if it's about that clip, or use Pick section above the timeline if it's about one part.</p>
            <ul className="space-y-1.5">{IDEAS.map((t) => <li key={t}><button className="text-left text-dim hover:text-ink hover:underline" onClick={() => { useAssistant.setState({ draft: t }); box.current?.focus(); }}>{t}</button></li>)}</ul>
            <p className="text-dim">Your words, on-screen text, and the names, lengths and positions of your clips are sent to {ai?.name ?? "the AI"}. I can't hear your clips.</p>
          </div>
        )}
        {messages.map((m) => m.from === "user"
          ? <div key={m.id} className="ml-6 rounded-lg bg-raised px-3 py-2"><p className="whitespace-pre-wrap break-words">{m.text}</p>{m.about && <p className="mt-1 truncate text-xs text-dim">About {m.about}</p>}</div>
          : <Reply key={m.id} m={m} />)}
        {busy && <p role="status" className="flex items-center gap-2 text-dim"><LoaderCircle size={14} className="animate-spin" /> {running ? `${running.label}…` : "Starting…"}</p>}
      </div>
      <div className="shrink-0 space-y-2 border-t border-line p-3">
        {ai && !ai.ready && <p role="alert" className="text-lamp">{ai.detail} <button className="underline" onClick={() => void checkAi()}>Check again</button></p>}
        {unseen > 0 && !busy && <LookOffer count={unseen} />}
        {about && <div className="flex flex-wrap gap-1.5 text-xs">
          {name && <span className="flex max-w-full items-center gap-1 rounded-full border border-line py-0.5 pr-1 pl-2.5"><span className="truncate">{name}</span><button aria-label="Not about this clip" className="rounded-full p-0.5 hover:bg-line" onClick={() => select(null)}><X size={12} /></button></span>}
          {part && <span className="flex items-center gap-1 rounded-full border border-line py-0.5 pr-1 pl-2.5">{part}<button aria-label="Not about this section" className="rounded-full p-0.5 hover:bg-line" onClick={() => setRange(null)}><X size={12} /></button></span>}
        </div>}
        <div className="relative">
          <textarea ref={box} aria-label="Tell the assistant what to change" className="field h-20 resize-none pr-11" maxLength={4000} value={draft} placeholder={name ? "What should change about this clip?" : "What should change?"}
            onChange={(e) => useAssistant.setState({ draft: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } if (e.key === "Escape") e.currentTarget.blur(); }} />
          {busy
            ? <button className="absolute right-2 bottom-3 inline-flex size-7 items-center justify-center rounded-md bg-raised hover:bg-line" title="Stop" aria-label="Stop" onClick={stop}><Square size={13} fill="currentColor" /></button>
            : <button className="absolute right-2 bottom-3 inline-flex size-7 items-center justify-center rounded-md bg-lamp text-lamp-ink" disabled={!draft.trim()} title="Send (Return)" aria-label="Send" onClick={send}><ArrowUp size={16} /></button>}
        </div>
        {ai && <p className="flex justify-between gap-2 text-xs text-dim"><span className="truncate">Using {ai.name}</span><button className="shrink-0 underline hover:text-ink" onClick={() => openOverlay({ kind: "ai" })}>Change AI</button></p>}
        <label className="flex items-center gap-2 text-dim"><input type="checkbox" checked={askFirst} onChange={(e) => useAssistant.setState({ askFirst: e.target.checked })} /> Show me changes before applying</label>
      </div>
    </div>
  );
}
