/** The Activity tab: what the agents are really doing now, and every change ever made to this video. */
import { CircleAlert, CircleCheck, CircleDashed, CircleHelp, CircleMinus, CircleX, LoaderCircle } from "lucide-react";
import { useState } from "react";
import type { LogEntry } from "../../../../packages/project-schema/index.ts";
import { Changes } from "../assistant/AssistantPanel.tsx";
import { useAssistant, type Activity } from "../assistant/assistant.ts";
import { useProject, useStudio } from "../store.ts";

const LOOK: Record<Activity["status"] | "waiting", [typeof CircleCheck, string, string]> = {
  running: [LoaderCircle, "Running", "text-lamp animate-spin"], completed: [CircleCheck, "Completed", "text-[#6fce9d]"], failed: [CircleX, "Failed", "text-bad"],
  "needs approval": [CircleHelp, "Needs approval", "text-lamp"], stopped: [CircleAlert, "Stopped", "text-dim"], skipped: [CircleMinus, "Not needed", "text-dim"], waiting: [CircleDashed, "Waiting", "text-dim"],
};

function Item({ status, agent, label, detail, children }: { status: keyof typeof LOOK; agent: string; label: string; detail: string | null; children?: React.ReactNode }) {
  const [Icon, word, tone] = LOOK[status];
  return (
    <li className="flex gap-2.5"><Icon size={16} aria-hidden className={`mt-0.5 shrink-0 ${tone}`} />
      <div className="min-w-0 flex-1 space-y-1"><p className="break-words">{label}</p><p className="break-words text-xs text-dim">{[agent, word, detail].filter(Boolean).join(" · ")}</p>{children}</div></li>
  );
}

const value = (v: unknown) => (typeof v === "number" ? String(Math.round(v * 100) / 100) : v === null ? "none" : String(v));
/** Which settings of the clip this change altered, old against new. */
function Difference({ entry }: { entry: LogEntry }) {
  const a = entry.before as Record<string, unknown> | null, b = entry.after as Record<string, unknown> | null;
  if (!a || !b) return null;
  const keys = Object.keys(b).filter((k) => a[k] !== b[k] && k !== "id");
  return keys.length ? <p className="break-words text-dim">{keys.map((k) => `${k}: ${value(a[k])} → ${value(b[k])}`).join(", ")}</p> : null;
}

export function ActivityPanel() {
  const p = useProject();
  const activity = useAssistant((s) => s.activity);
  const media = useStudio((s) => s.assets).filter((a) => a.status !== "ready");
  // Files are prepared one at a time, in the order they were added.
  const first = media.find((a) => a.status === "processing");
  const [all, setAll] = useState(false);
  const log = p.editLog.slice(all ? 0 : -30).reverse();
  return (
    <div className="h-full overflow-y-auto">
      <section className="space-y-3 border-b border-line p-4">
        <h3 className="font-semibold">What's happening</h3>
        {!activity.length && !media.length && <p className="text-dim">When you give the assistant an instruction, each step shows here.</p>}
        <ul className="space-y-3">
          {media.map((a) => <Item key={a.id} agent="Media" label={`Preparing ${a.name}`} detail={a.error} status={a.status === "failed" ? "failed" : a === first ? "running" : "waiting"} />)}
          {[...activity].reverse().map((a) => <Item key={a.id} {...a}>{a.changes.length > 0 && <Changes changes={a.changes} />}</Item>)}
        </ul>
      </section>
      <section className="space-y-3 p-4">
        <h3 className="font-semibold">Edit history</h3>
        {!log.length && <p className="text-dim">Your edits will be listed here.</p>}
        <ul className="space-y-1">
          {log.map((e) => (
            <li key={e.id}><details className="group"><summary className="cursor-pointer list-none rounded px-1 py-1 hover:bg-raised"><span className="block break-words">{e.label}</span><span className="text-xs text-dim">{e.actor} · {new Date(e.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</span></summary>
              <div className="space-y-1 border-l-2 border-line py-1 pl-3 text-xs">
                {e.instruction && <p>You asked: {e.instruction}</p>}{e.reason && <p className="text-dim">Why: {e.reason}</p>}
                <Difference entry={e} /><p className="text-dim">{new Date(e.at).toLocaleString()}</p></div></details></li>
          ))}
        </ul>
        {!all && p.editLog.length > 30 && <button className="btn" onClick={() => setAll(true)}>Show all {p.editLog.length}</button>}
      </section>
    </div>
  );
}
