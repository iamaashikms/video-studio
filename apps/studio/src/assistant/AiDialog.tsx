/** "Change AI": picks which AI answers, and which model when it runs on this computer. */
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { Modal } from "../components/ui.tsx";
import { attempt } from "../store.ts";
import { checkAi } from "./assistant.ts";

type Info = { chosen: string; model: string | null; choices: { id: string; name: string; ready: boolean; detail: string }[]; models: { id: string; at: string }[] };
const ABOUT: Record<string, string> = { "claude-cli": "Best results. What you ask and what is on the timeline goes to Claude, and counts towards your plan.", local: "Free and private: nothing leaves this computer. Slower, and it makes more mistakes, most of all when planning a whole video." };

export function AiDialog({ onClose }: { onClose: () => void }) {
  const [info, setInfo] = useState<Info | null>(null), [error, setError] = useState<string | null>(null);
  const load = () => api<Info>("/api/ai").then(setInfo, (e: Error) => setError(e.message));
  useEffect(() => void load(), []);
  const choose = (provider: string, model: string | null) => attempt(api("/api/ai", "PUT", { provider, model }).then(load).then(checkAi));
  return (
    <Modal title="Which AI should help you?" onClose={onClose}>
      {error && <p role="alert" className="text-bad">{error}</p>}
      {!info && !error && <p className="text-dim">Looking for what's available…</p>}
      <div role="radiogroup" aria-label="AI" className="space-y-2">{info?.choices.map((c) => (
        <div key={c.id} className={`rounded-lg border p-3 ${info.chosen === c.id ? "border-lamp bg-raised" : "border-line"}`}>
          <label className="flex cursor-pointer gap-2.5"><input type="radio" name="ai" className="mt-0.5 self-start accent-lamp" checked={info.chosen === c.id} onChange={() => choose(c.id, info.model)} />
            <span><span className="block font-medium">{c.name}</span><span className="block text-dim">{ABOUT[c.id]}</span><span className={`mt-1 block text-xs ${c.ready ? "text-[#6fce9d]" : "text-lamp"}`}>{c.detail}</span></span></label>
          {c.id === "local" && info.models.length > 0 && <label className="mt-2 flex items-center gap-2 pl-6"><span className="text-dim">Model</span><select className="field" value={info.model ?? ""} onChange={(e) => choose("local", e.target.value || null)}><option value="">First one found</option>{info.models.map((m) => <option key={`${m.at}${m.id}`} value={m.id}>{m.id} ({m.at})</option>)}</select></label>}
        </div>))}</div>
      <div className="flex justify-end gap-2 pt-4"><button className="btn" onClick={() => { setInfo(null); void load(); }}>Check again</button><button className="btn-main" onClick={onClose}>Done</button></div>
    </Modal>
  );
}
