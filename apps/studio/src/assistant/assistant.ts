/** State behind the Assistant and Activity tabs: sending instructions, following the steps, and applying the answer as one undo step. */
import { create } from "zustand";
import type { AssistResult, TaskEvent } from "../../../../packages/agent-orchestrator/assist.ts";
import type { Project } from "../../../../packages/project-schema/index.ts";
import { applyCommand, compare, overHandMade, type Command } from "../../../../packages/timeline-engine/index.ts";
import { api } from "../api.ts";
import { MOD } from "../project/formats.ts";
import { checkpoint } from "../project/versions.ts";
import { assetMap, notify, project, runAll, setRange, shown, undoEdit, usePlayhead, useStudio } from "../store.ts";

type Change = { clipId: string | null; text: string };
export type Message =
  | { id: number; from: "user"; text: string; about: string | null }
  | {
      id: number; from: "assistant"; text: string; changes: Change[];
      state: "answered" | "proposed" | "applied" | "undone" | "declined" | "failed";
      note?: string; plan?: { commands: AssistResult["commands"]; instruction: string; reason: string };
      /** The project right after applying, to know whether undo would revert exactly this. */
      result?: Project;
      /** Both sides of the change, for looking at them next to each other. */
      sides?: { before: Project; after: Project };
    };
export type Activity = Omit<TaskEvent, "type" | "status"> & { status: TaskEvent["status"] | "needs approval" | "stopped"; at: number; changes: Change[] };

export type Tab = "edit" | "plan" | "sound" | "assistant" | "activity";
type State = {
  projectId: string | null; messages: Message[]; activity: Activity[]; busy: boolean; busyTab: Tab; askFirst: boolean; draft: string;
  ai: { id?: string; name: string; ready: boolean; detail: string } | null;
  tab: Tab;
};
const fresh = { messages: [], activity: [], busy: false, draft: "" };
export const useAssistant = create<State>(() => ({ projectId: null, ...fresh, busyTab: "assistant", askFirst: false, ai: null, tab: "edit" }));
const { getState: get, setState: set } = useAssistant;

let nextId = 1;
let abort: AbortController | null = null;

export function startAssistant(projectId: string) {
  if (get().projectId !== projectId) { abort?.abort(); set({ projectId, ...fresh, tab: "edit" }); }
  void checkAi();
}
export const checkAi = () => api<NonNullable<State["ai"]>>("/api/assistant").then((ai) => set({ ai }), (e: Error) => set({ ai: { name: "Assistant", ready: false, detail: e.message } }));

const say = (m: Omit<Extract<Message, { from: "assistant" }>, "id" | "from">) => set((s) => ({ messages: [...s.messages, { id: nextId++, from: "assistant", ...m }] }));
const update = (id: number, patch: Partial<Extract<Message, { from: "assistant" }>>) =>
  set((s) => ({ messages: s.messages.map((m) => (m.id === id && m.from === "assistant" ? { ...m, ...patch } : m)) }));
export const log = (a: Activity) => set((s) => {
  const i = s.activity.findIndex((x) => x.id === a.id);
  return { activity: i < 0 ? [...s.activity, a].slice(-200) : s.activity.map((x, k) => (k === i ? { ...a, at: x.at } : x)) };
});

/**
 * Runs one piece of AI work at a time, showing its real steps as they happen.
 * Returns null if the user stopped it or left the project.
 */
export async function runAi<T extends { type: string }>(path: string, body: unknown): Promise<T | null> {
  const projectId = project().id, turn = nextId++;
  const mine = (abort = new AbortController());
  const current = () => get().projectId === projectId && !mine.signal.aborted;
  set({ busy: true, busyTab: path === "listen" ? "sound" : path === "colours" ? "edit" : path === "plan" || path === "finish" || (path === "look" && get().tab === "plan") ? "plan" : "assistant" });
  const finish = (status: "stopped" | "failed", detail: string) => set((s) => ({ activity: s.activity.map((a) => (a.status === "running" || a.status === "waiting" ? { ...a, status: a.status === "waiting" ? "stopped" as const : status, detail: a.status === "waiting" ? "Not started" : detail } : a)) }));
  try {
    const r = await fetch(`/api/projects/${projectId}/${path}`, { method: "POST", signal: mine.signal, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok || !r.body) throw new Error((await r.json().catch(() => null))?.error ?? "The assistant didn't respond.");
    let result: T | null = null, rest = "";
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (rest + value).split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        const e = JSON.parse(line) as TaskEvent | { type: "error"; message: string } | T;
        if (!current()) return null;
        if (e.type === "task") { const t = e as TaskEvent; log({ ...t, id: `${turn}-${t.id}`, at: Date.now(), changes: [] }); }
        else if (e.type === "error") throw new Error((e as { message: string }).message);
        else result = e as T;
      }
    }
    if (!result) throw new Error("The assistant stopped before finishing. Nothing was changed.");
    return result;
  } catch (e) {
    if (mine.signal.aborted) { if (get().projectId === projectId) finish("stopped", "Stopped by you"); return null; }
    finish("failed", (e as Error).message);
    void checkAi();
    throw e;
  } finally {
    if (abort === mine) { abort = null; set({ busy: false }); }
  }
}

/** An edit made by a button: one undo step, one line in Activity. */
export function applyEdit(agent: string, label: string, make: () => Command[], quiet = false) {
  const before = shown(), entry = { id: `edit-${nextId++}`, agent, label, at: Date.now() };
  try {
    runAll(make(), { actor: agent, instruction: agent === "You" ? undefined : label, reason: undefined });
    const changes = compare(before, shown());
    log({ ...entry, status: "completed", detail: `${changes.length} change${changes.length === 1 ? "" : "s"} made`, changes });
    if (!quiet) notify(`${label}: done. Undo with ${MOD}Z.`);
  } catch (e) {
    log({ ...entry, status: "failed", detail: (e as Error).message, changes: [] });
    notify((e as Error).message, true);
  }
}

export async function instruct(text: string, about: string | null) {
  if (get().busy || !text.trim()) return;
  const base = project(), onScreen = shown(), { selected, range, shape } = useStudio.getState();
  const conversation = get().messages.slice(-8).map((m) => ({ from: m.from, text: m.from === "assistant" && m.changes.length ? `${m.text} [${m.state}: ${m.changes.map((c) => c.text).join("; ")}]`.slice(0, 7900) : m.text }));
  set((s) => ({ draft: "", messages: [...s.messages, { id: nextId++, from: "user", text, about }] }));
  try {
    const result = await runAi<AssistResult>("assistant", { project: onScreen, request: { text, selected, range, playhead: usePlayhead.getState().frame, conversation } });
    if (!result) { if (get().projectId === base.id) say({ text: "Stopped. Nothing was changed.", changes: [], state: "answered" }); return; }
    if (!result.commands.length) return say({ text: result.reply, changes: [], state: "answered" });

    // If the timeline was edited meanwhile, work out the effect again and let the user decide.
    const now = shown(), edited = project().tracks !== base.tracks || project().shapes !== base.shapes || project().width !== base.width || useStudio.getState().shape !== shape;
    const after = result.commands.reduce((p, c) => applyCommand(p, c, assetMap()), now);
    const changes = edited ? compare(now, after) : result.changes;
    // Settings the user chose by hand are only replaced after asking, unless they pointed at that clip.
    const mine = overHandMade(project(), after).filter((c) => c.id !== selected && !(shape && c.kind !== "audio"));
    const names = [...new Set(mine.map((c) => (c.kind === "text" ? `"${c.text.slice(0, 30)}"` : c.name)))];
    const plan = { commands: result.commands, instruction: text, reason: result.reason };
    const id = nextId;
    say({ text: result.reply, changes, state: "proposed", plan, sides: { before: now, after }, note: edited ? "You edited the timeline while I was working, so please check this first." : names.length ? `This replaces settings you made by hand on ${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""}. To keep a clip as it is, lock it.` : undefined });
    if (edited || mine.length || get().askFirst || result.needsApproval) log({ id: `apply-${id}`, agent: "Timeline", label: "Changes ready to apply", status: "needs approval", detail: null, at: Date.now(), changes });
    else applyPlan(id);
  } catch (e) {
    say({ text: (e as Error).message, changes: [], state: "failed" });
  }
}
export const stop = () => abort?.abort();

const find = (id: number) => get().messages.find((m) => m.id === id) as Extract<Message, { from: "assistant" }> | undefined;

export function applyPlan(id: number) {
  const m = find(id);
  if (!m?.plan || m.state !== "proposed") return;
  const before = shown();
  const entry = { id: `apply-${id}`, agent: "Timeline", label: "Applying the changes", at: Date.now() };
  try {
    checkpoint(`Before "${m.plan.instruction.slice(0, 60)}"`);
    runAll(m.plan.commands, { actor: "Assistant", instruction: m.plan.instruction, reason: m.plan.reason });
    setRange(null); // those times now hold something else
    const changes = compare(before, shown());
    update(id, { state: "applied", result: project(), changes, note: undefined, sides: { before, after: shown() } });
    log({ ...entry, status: "completed", detail: `${changes.length} change${changes.length > 1 ? "s" : ""} made`, changes });
  } catch (e) {
    update(id, { state: "failed", note: `This no longer fits the timeline: ${(e as Error).message}` });
    log({ ...entry, status: "failed", detail: (e as Error).message, changes: [] });
  }
}
export function declinePlan(id: number) {
  update(id, { state: "declined" });
  log({ id: `apply-${id}`, agent: "Timeline", label: "Changes turned down", status: "stopped", detail: "Nothing was changed", at: Date.now(), changes: [] });
}
export function undoPlan(id: number) {
  if (find(id)?.result !== project()) return notify("You've made other changes since. Use Undo at the top to step back through them.", true);
  undoEdit();
}
// The message always reflects the timeline, also when Undo and Redo are used elsewhere.
useStudio.subscribe((s, prev) => {
  if (!s.history || s.history === prev.history) return;
  const kept = new Set(s.history.present.editLog.map((e) => e.id));
  const messages = get().messages;
  const next = messages.map((m) => {
    if (m.from !== "assistant" || !m.result) return m;
    const state = kept.has(m.result.editLog.at(-1)!.id) ? "applied" as const : "undone" as const;
    return m.state === state ? m : { ...m, state };
  });
  if (next.some((m, i) => m !== messages[i])) set({ messages: next });
});
