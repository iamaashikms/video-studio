/**
 * Runs the steps of several agents in the right order. A step starts when the steps it
 * needs are done and there is room for it, so agents that don't depend on each other
 * work side by side without overloading the computer or the AI.
 */
import { EditError } from "../timeline-engine/index.ts";
import type { Emit, TaskEvent } from "./tasks.ts";

export type Job = {
  id: string; agent: string; label: string;
  /** Can't be done without these. */
  needs?: string[];
  /** Waits for these to end, but goes on whatever came of them. */
  after?: string[];
  /** What it takes up: this computer's processor, the AI, or next to nothing. */
  uses: "computer" | "ai" | "nothing";
  /** Returns a short result to show. An EditError means there was nothing to do. */
  run: (say: (detail: string) => void) => Promise<string | null> | string | null;
};
export type Outcome = "completed" | "skipped" | "failed";
const ROOM = { computer: 2, ai: 1, nothing: Infinity };

export async function runJobs(jobs: Job[], emit: Emit, signal: AbortSignal): Promise<Record<string, Outcome>> {
  const done: Record<string, Outcome> = {}, running = new Map<string, Promise<void>>(), ids = new Set(jobs.map((j) => j.id));
  const tell = (j: Job, status: TaskEvent["status"], detail: string | null) => emit({ type: "task", id: j.id, agent: j.agent, label: j.label, status, detail });
  const waits = (j: Job) => [...(j.needs ?? []), ...(j.after ?? [])].filter((id) => ids.has(id));
  for (const j of jobs) tell(j, "waiting", null);
  let left = [...jobs];
  while (left.length || running.size) {
    signal.throwIfAborted();
    for (const j of [...left]) {
      if (!waits(j).every((id) => done[id])) continue;
      const missing = (j.needs ?? []).find((id) => done[id] && done[id] !== "completed");
      if (missing) { left = left.filter((x) => x !== j); done[j.id] = "skipped"; tell(j, "skipped", `Not possible without "${jobs.find((x) => x.id === missing)!.label}"`); continue; }
      const busy = [...running.keys()].filter((id) => jobs.find((x) => x.id === id)!.uses === j.uses).length;
      if (busy >= ROOM[j.uses]) continue;
      left = left.filter((x) => x !== j);
      tell(j, "running", null);
      running.set(j.id, (async () => {
        await null; // so it is on the running list before it can end
        try { const detail = await j.run((d) => tell(j, "running", d)); done[j.id] = "completed"; tell(j, "completed", detail); }
        catch (e) {
          if (signal.aborted) return; // the loop below stops everything
          const nothing = e instanceof EditError;
          if (!nothing) console.error(`${j.agent} failed:`, e);
          done[j.id] = nothing ? "skipped" : "failed"; tell(j, nothing ? "skipped" : "failed", (e as Error).message);
        } finally { running.delete(j.id); }
      })());
    }
    if (running.size) await Promise.race(running.values());
    else if (left.length && !left.some((j) => waits(j).every((id) => done[id]))) throw new Error(`These steps wait for each other: ${left.map((j) => j.id).join(", ")}`);
  }
  return done;
}
