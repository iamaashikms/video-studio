/** State behind the Plan tab: looking at footage, planning, and building the timeline from the plan. */
import { useMemo } from "react";
import { create } from "zustand";
import { buildBoard, type PlanResult } from "../../../../packages/agent-orchestrator/director.ts";
import type { Aspect, Footage, Storyboard } from "../../../../packages/project-schema/footage.ts";
import type { Asset, Clip } from "../../../../packages/project-schema/index.ts";
import { compare, type Command } from "../../../../packages/timeline-engine/index.ts";
import { log, runAi, useAssistant } from "../assistant/assistant.ts";
import { api } from "../api.ts";
import { checkpoint } from "../project/versions.ts";
import { attempt, notify, project, runAll, seek, select, undoEdit, useStudio } from "../store.ts";

type State = {
  projectId: string | null; footage: Record<string, Footage>; board: Storyboard | null;
  seconds: number | null; aspects: Aspect[]; note: string; error: string | null;
  /** Edit number of the build, to know whether it is still on the timeline. */
  built: string | null;
};
const fresh = { footage: {}, board: null, seconds: null, aspects: ["structure", "pacing", "shots", "text", "colour", "transitions", "music"] as Aspect[], note: "", error: null, built: null };
export const usePlan = create<State>(() => ({ projectId: null, ...fresh }));
const { getState: get, setState: set } = usePlan;

export function openPlan(projectId: string) {
  if (get().projectId !== projectId) set({ projectId, ...fresh });
  void refresh();
}
export async function refresh() {
  const id = get().projectId;
  const got = await api<{ footage: Footage[]; board: Storyboard | null }>(`/api/projects/${id}/footage`).catch((e: Error) => { notify(e.message, true); return null; });
  if (got && get().projectId === id) set({ footage: Object.fromEntries(got.footage.map((f) => [f.assetId, f])), board: got.board });
}
// Shot changes are measured while a file is being prepared.
useStudio.subscribe((s, prev) => {
  if (s.history && s.assets !== prev.assets && s.assets.some((a) => a.status === "ready" && prev.assets.some((b) => b.id === a.id && b.status === "processing"))) void refresh();
});

// The assistant may have listened to clips.
useAssistant.subscribe((s, prev) => { if (prev.busy && !s.busy && s.projectId && s.projectId === get().projectId) void refresh(); });

const lookable = (a: Asset) => a.status === "ready" && !a.removed && a.kind !== "audio" && !(a.category === "reference" && a.kind === "image");
export function useUnseen() {
  const assets = useStudio((s) => s.assets), footage = usePlan((s) => s.footage);
  return useMemo(() => assets.filter((a) => lookable(a) && !(a.category === "reference" ? footage[a.id]?.style : footage[a.id]?.look)), [assets, footage]);
}

export async function look() {
  if (useAssistant.getState().busy) return;
  set({ error: null });
  try { await runAi("look", {}); } catch (e) { notify((e as Error).message, true); }
  await refresh();
}
export async function makePlan(change: boolean) {
  if (useAssistant.getState().busy) return;
  const { seconds, aspects, note, board, projectId } = get();
  set({ error: null });
  try {
    const plan = await runAi<PlanResult>("plan", { project: project(), request: { seconds, aspects, note: change ? note : "", current: change ? board : null } });
    if (plan && get().projectId === projectId) set({ board: plan.board, note: "", built: null });
  } catch (e) { if (get().projectId === projectId) set({ error: (e as Error).message }); }
  await refresh();
}
export function editBoard(board: Storyboard | null) {
  set({ board, built: null });
  attempt(api(`/api/projects/${get().projectId}/storyboard`, "PUT", { board }));
}

export function buildTimeline() {
  const board = get().board!, before = project(), id = `build-${Date.now()}`;
  const entry = { id, agent: "Editor", label: "Building the timeline", at: Date.now() };
  try {
    checkpoint("Before building the plan");
    runAll(buildBoard(before, board, useStudio.getState().assets).commands, { actor: "Editor", instruction: before.brief || "Plan my video", reason: board.idea });
    const n = board.scenes.length;
    log({ ...entry, status: "completed", detail: `${n} scene${n > 1 ? "s" : ""} on the timeline`, changes: compare(before, project()) });
    set({ built: project().editLog.at(-1)!.id });
    select(null); seek(0);
  } catch (e) {
    log({ ...entry, status: "failed", detail: (e as Error).message, changes: [] });
    notify((e as Error).message, true);
  }
}
export function undoBuild() {
  if (project().editLog.at(-1)?.id !== get().built) return notify("You've made other changes since. Use Undo at the top to step back through them.", true);
  undoEdit();
}

/** Timeline frames inside the clip where its footage changes shot. */
export function cutsInside(clip: Clip, fps: number, footage: Record<string, Footage>): number[] {
  if (clip.kind !== "video") return [];
  return (footage[clip.assetId]?.cuts ?? []).map((t) => Math.round(clip.start + (t * fps - clip.sourceIn) / clip.speed)).filter((f) => f > clip.start && f < clip.start + clip.duration);
}
export function splitAtCuts(clip: Clip) {
  const at = cutsInside(clip, project().fps, get().footage);
  try { runAll(at.reverse().map((f): Command => ({ type: "splitClip", clipId: clip.id, at: f })), { actor: "You", instruction: "", reason: "" }); }
  catch (e) { notify((e as Error).message, true); }
}

export const sourceTime = (t: number) => `${Math.floor(t / 60)}:${(Math.floor((t % 60) * 10) / 10).toFixed(1).padStart(4, "0")}`;
