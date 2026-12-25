/** "Finishing touches" in the Plan tab. */
import { Columns2, Sparkles } from "lucide-react";
import { useState } from "react";
import { create } from "zustand";
import type { FinishRequest, FinishResult } from "../../../../packages/agent-orchestrator/team.ts";
import type { Project } from "../../../../packages/project-schema/index.ts";
import { CAPTION_STYLES, type CaptionStyle } from "../../../../packages/sound/captions.ts";
import { compare } from "../../../../packages/timeline-engine/index.ts";
import { log, runAi, useAssistant } from "../assistant/assistant.ts";
import { checkpoint, openOverlay } from "../project/versions.ts";
import { notify, project, runAll, seek, select, useProject, useStudio } from "../store.ts";
import { refresh } from "./plan.ts";

type Step = FinishRequest["steps"][number];
const NAMES: [Step, string, string][] = [["beat", "Cut to the beat", "Needs music with a clear beat"], ["captions", "Write captions", "For everything said"], ["balance", "Balance the sound", "Music steps back when someone talks"], ["colour", "Even out colours", "Gently, clip by clip"], ["review", "A second look by the AI", "Uses your AI. It reads the timeline, not the pictures"]];

type Last = { result: FinishResult; before: Project; after: Project } | null;
/** Outside the panel, so the result is still there after looking at another tab. */
const useLast = create<{ last: Last }>(() => ({ last: null }));

/** Several agents work through the last steps on a copy; the result arrives as one change. */
export function FinishPanel() {
  const p = useProject(), busy = useAssistant((s) => s.busy), assets = useStudio((s) => s.assets);
  const music = p.tracks.some((t) => t.type === "audio" && t.clips.some((c) => assets.find((a) => "assetId" in c && a.id === c.assetId)?.category === "music"));
  const [steps, setSteps] = useState<Step[]>(["balance", "colour"]), [style, setStyle] = useState<CaptionStyle>("highlight");
  const last = useLast((s) => s.last), setLast = (l: Last) => useLast.setState({ last: l });
  if (!p.tracks.find((t) => t.id === "main")?.clips.length) return null;
  const go = async () => {
    const before = project();
    setLast(null);
    try {
      const r = await runAi<FinishResult>("finish", { project: before, request: { steps, captions: style, every: 1 } });
      if (!r) return;
      await refresh();
      if (project().id !== before.id) return;
      if (project().tracks !== before.tracks) return notify("You edited the video while I was working, so nothing was changed. Start again when you're ready.", true);
      if (r.commands.length) { checkpoint("Before the finishing touches"); useStudio.setState({ shape: null }); runAll(r.commands, r.origins); }
      const after = project(), changes = compare(before, after);
      log({ id: `finish-${Date.now()}`, agent: "Timeline", label: "Finishing touches", status: "completed", detail: changes.length ? `${changes.length} changes made as one step` : "Nothing needed changing", at: Date.now(), changes });
      setLast({ result: r, before, after });
    } catch (e) { notify((e as Error).message, true); }
  };
  const missed = last && Object.values(last.result.outcomes).filter((o) => o !== "completed").length;
  return (
    <section aria-label="Finishing touches" className="space-y-2.5 border-t border-line pt-4">
      <div><h3 className="font-semibold">Finishing touches</h3><p className="text-dim">Works through these in the right order. You get it as one change that you can undo.</p></div>
      {NAMES.map(([k, name, hint]) => <label key={k} className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" disabled={k === "beat" && !music} checked={steps.includes(k)} onChange={(e) => setSteps(e.target.checked ? [...steps, k] : steps.filter((s) => s !== k))} /><span className={k === "beat" && !music ? "text-dim" : ""}>{name}<span className="block text-xs text-dim">{k === "beat" && !music ? "Add music first" : hint}</span></span></label>)}
      {steps.includes("captions") && <label className="flex items-center gap-2"><span className="text-dim">Caption style</span><select className="field" value={style} onChange={(e) => setStyle(e.target.value as CaptionStyle)}>{Object.entries(CAPTION_STYLES).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</select></label>}
      <button className="btn w-full" disabled={busy || !steps.length} onClick={() => void go()}><Sparkles size={14} /> Finish my video</button>
      {last && last.after === p && <div className="space-y-2 rounded-lg border border-line p-3">
        <p>{last.before === last.after ? "Nothing needed changing." : "Done."} {missed ? `${missed} step${missed > 1 ? "s" : ""} had nothing to do or couldn't run; Activity says why.` : ""}</p>
        {last.result.note && <p className="text-dim">{last.result.note}</p>}
        {last.result.findings.length > 0 && <ul className="space-y-1.5">{last.result.findings.map((f) => <li key={f.id} className="border-l-2 border-lamp pl-2">{f.at === null ? f.text : <button className="text-left hover:underline" onClick={() => { select(f.clipId); seek(f.at!); }}>{f.text}</button>}</li>)}</ul>}
        {last.before !== last.after && <button className="btn w-full" onClick={() => openOverlay({ kind: "compare", a: { label: "Before", project: last.before }, b: { label: "After", project: last.after } })}><Columns2 size={14} /> See before and after</button>}
      </div>}
    </section>
  );
}
