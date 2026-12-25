/** The tabs on the right: Edit, Plan, Sound, Assistant and Activity. */
import { useEffect } from "react";
import { ActivityPanel } from "../agent-activity/ActivityPanel.tsx";
import { AssistantPanel } from "../assistant/AssistantPanel.tsx";
import { startAssistant, useAssistant } from "../assistant/assistant.ts";
import { Inspector } from "../inspector/Inspector.tsx";
import { PlanPanel } from "../storyboard/PlanPanel.tsx";
import { openPlan } from "../storyboard/plan.ts";
import { SoundPanel } from "../sound/SoundPanel.tsx";
import { useStudio } from "../store.ts";
import { MOD } from "./formats.ts";

const TABS = [["edit", "Edit"], ["plan", "Plan"], ["sound", "Sound"], ["assistant", "Assistant"], ["activity", "Activity"]] as const;

export function Sidebar() {
  const id = useStudio((s) => s.history!.present.id);
  const tab = useAssistant((s) => s.tab), busyTab = useAssistant((s) => (s.busy ? s.busyTab : null));
  const waiting = useAssistant((s) => s.messages.some((m) => m.from === "assistant" && m.state === "proposed"));
  useEffect(() => { startAssistant(id); openPlan(id); }, [id]);
  return (
    <aside aria-label="Edit, plan, sound, assistant and activity" className="flex min-h-0 flex-col border-l border-line bg-panel">
      <div role="tablist" className="flex shrink-0 gap-1 border-b border-line p-1.5">
        {TABS.map(([t, name]) => (
          <button key={t} role="tab" aria-selected={tab === t} title={t === "assistant" ? `Assistant (${MOD}K)` : undefined} onClick={() => useAssistant.setState({ tab: t })}
            className={`relative flex-auto rounded-md px-1.5 py-1 font-medium ${tab === t ? "bg-line" : "text-dim hover:text-ink"}`}>
            {name}{tab !== t && (busyTab === t || (t === "assistant" && waiting)) && <span className="absolute top-1 right-1.5 size-1.5 rounded-full bg-lamp"><span className="sr-only">{t === "assistant" && waiting ? "needs your approval" : "working"}</span></span>}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="min-h-0 flex-1">{tab === "edit" ? <Inspector /> : tab === "plan" ? <PlanPanel /> : tab === "sound" ? <SoundPanel /> : tab === "assistant" ? <AssistantPanel /> : <ActivityPanel />}</div>
    </aside>
  );
}
