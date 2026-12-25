/** The state of the open video: timeline with undo, files, selection, saving. Every edit goes through `run` or `runAll` here. */
import type { PlayerRef } from "@remotion/player";
import { create } from "zustand";
import { CAPTIONS, findClip, projectDuration, type Asset, type Category, type Clip, type Project, type Track } from "../../../packages/project-schema/index.ts";
import { EditError, clipFromAsset, commit, commitAll, newTextClip, redo, startHistory, undo, applyCommand, type AssetMap, type Command, type History, type Origin } from "../../../packages/timeline-engine/index.ts";
import { inShape, intoShape } from "../../../packages/timeline-engine/shapes.ts";
import { placeAt, type Pose } from "../../../packages/project-schema/pose.ts";
import type { TextStyle } from "../../../packages/looks/presets.ts";
import { ApiError, api, mediaKind, uploadAsset, type Opened } from "./api.ts";

type Upload = { id: number; name: string; progress: number };
type State = {
  history: History | null;
  assets: Asset[];
  selected: string | null;
  revision: number;
  save: { state: "saved" | "unsaved" | "saving" | "problem"; message?: string };
  notice: { text: string; bad: boolean; id: number } | null;
  uploads: Upload[];
  /** Part of the timeline picked out for the assistant, in frames. */
  range: { from: number; to: number } | null;
  /** The version in another shape that is being looked at; null for the main one. */
  shape: string | null;
};
export const useStudio = create<State>(() => ({
  history: null, assets: [], selected: null, revision: 0, save: { state: "saved" }, notice: null, uploads: [], range: null, shape: null,
}));
const { getState: get, setState: set } = useStudio;

export const usePlayhead = create<{ frame: number; playing: boolean }>(() => ({ frame: 0, playing: false }));
export const player: { current: PlayerRef | null } = { current: null };

export const useProject = () => useStudio((s) => s.history!.present);
export const project = () => get().history!.present;
/** The video in the shape on screen. Cuts, words and sound are the same in every shape. */
export const useShown = () => useStudio((s) => inShape(s.history!.present, s.shape));
export const shown = () => inShape(project(), get().shape);
export const useShape = () => useStudio((s) => s.history!.present.shapes.find((x) => x.id === s.shape) ?? null);
export const showShape = (shape: string | null) => set({ shape });
export const assetMap = (): AssetMap => Object.fromEntries(get().assets.map((a) => [a.id, a]));

let noticeId = 0;
export function notify(text: string, bad = false) {
  const id = ++noticeId;
  set({ notice: { text, bad, id } });
  setTimeout(() => get().notice?.id === id && set({ notice: null }), bad ? 7000 : 3500);
}
export const attempt = (p: Promise<unknown>) => void p.catch((e: Error) => notify(e.message, true));

/* ---------- saving ---------- */
let timer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<void> | null = null;

function changed(history: History) {
  const { shape } = get();
  set({ history, shape: history.present.shapes.some((s) => s.id === shape) ? shape : null, save: get().save.state === "problem" ? get().save : { state: "unsaved" } });
  const max = projectDuration(history.present);
  if (usePlayhead.getState().frame > max) seek(max);
  clearTimeout(timer);
  timer = setTimeout(() => void saveNow().catch(() => {}), 600);
}

export async function saveNow(): Promise<void> {
  clearTimeout(timer);
  if (saving) { await saving.catch(() => {}); }
  const { history, revision, save } = get();
  if (!history || save.state === "saved") return;
  set({ save: { state: "saving" } });
  const sent = history.present;
  saving = api<{ revision: number }>(`/api/projects/${sent.id}`, "PUT", { ...sent, revision })
    .then((r) => {
      const latest = get().history?.present === sent;
      set({ revision: r.revision, save: { state: latest ? "saved" : "unsaved" } });
      if (!latest) timer = setTimeout(() => void saveNow().catch(() => {}), 300);
    })
    .catch((e: ApiError) => {
      set({ save: { state: "problem", message: e.message } });
      // A lost connection may come back; an out-of-date window can't be retried.
      if (e.status !== 409) timer = setTimeout(() => { set({ save: { state: "unsaved" } }); void saveNow().catch(() => {}); }, 4000);
      throw e;
    })
    .finally(() => { saving = null; });
  await saving;
}
/** Resolves only when everything on screen is on disk. */
export async function saveAll() { do await saveNow(); while (get().save.state !== "saved"); }

export async function openProject(id: string) {
  const { project: p, assets } = await api<Opened>(`/api/projects/${id}`);
  usePlayhead.setState({ frame: 0, playing: false });
  set({ history: startHistory(p), assets, selected: null, revision: p.revision, save: { state: "saved" }, uploads: [], range: null, shape: null });
}
export async function closeProject() { player.current?.pause(); await saveAll(); set({ history: null }); }

/* ---------- editing: every change goes through here ---------- */
export function run(command: Command, opts?: { mergeKey?: string; mergeWindow?: number }): boolean {
  try {
    const { shape, history } = get(), commands = shape ? intoShape(project(), shape, command) : [command];
    changed(commands.length === 1 ? commit(history!, commands[0]!, assetMap(), opts) : commitAll(history!, commands, assetMap(), {}));
    return true;
  } catch (e) {
    if (!(e instanceof EditError)) console.error(e);
    notify(e instanceof EditError ? e.message : "That change isn't valid.", true);
    return false;
  }
}
/** Several changes as one undo step. Throws, changing nothing, if any of them can't be made. */
export function runAll(commands: Command[], origin: Origin | Origin[]) {
  const { shape } = get();
  let all = commands, by = origin;
  if (shape) {
    let p = project();
    const sent = commands.flatMap((c, i) => { const own = intoShape(p, shape, c); for (const x of own) p = applyCommand(p, x, assetMap()); return own.map((c) => ({ c, o: Array.isArray(origin) ? origin[i]! : origin })); });
    all = sent.map((x) => x.c); by = sent.map((x) => x.o);
  }
  changed(commitAll(get().history!, all, assetMap(), by));
  const sel = get().selected;
  if (sel && !findClip(project(), sel)) set({ selected: null });
}
export const setRange = (range: State["range"]) => set({ range });
const step = (fn: (h: History) => History) => {
  const h = get().history!, next = fn(h);
  if (next === h) return;
  changed(next);
  const sel = get().selected;
  if (sel && !findClip(next.present, sel)) set({ selected: null });
};
export const undoEdit = () => step(undo);
export const redoEdit = () => step(redo);
export const select = (id: string | null) => set({ selected: id });

export function seek(frame: number) {
  const max = projectDuration(project());
  const f = Math.max(0, Math.min(Math.round(frame), max));
  usePlayhead.setState({ frame: f });
  player.current?.seekTo(Math.min(f, Math.max(0, max - 1)));
}

/** Moves, sizes or turns a clip. If it moves over time, this sets where it is at the playhead. */
export function place(clip: Clip, want: Partial<Pose>, opts?: { mergeKey?: string; mergeWindow?: number }): boolean {
  if (clip.kind === "audio") return false;
  const { frame } = usePlayhead.getState(), at = frame - clip.start;
  if (clip.keys.length && (at < 0 || at > clip.duration)) { notify("This clip moves. Put the playhead over it, so I know which moment to change.", true); return false; }
  return run({ type: "updateClip", clipId: clip.id, patch: placeAt(clip, Math.min(at, clip.duration - 1), want) }, opts);
}

/** The clip a button should act on: the selected one, else the main clip under the playhead. */
export function targetClip(): { track: Track; clip: Clip } | null {
  const p = project(), { selected } = get(), { frame } = usePlayhead.getState();
  if (selected) return findClip(p, selected);
  const main = p.tracks.find((t) => t.id === "main");
  const clip = main?.clips.find((c) => frame > c.start && frame < c.start + c.duration);
  return main && clip ? { track: main, clip } : null;
}
export function splitAtPlayhead() {
  const t = targetClip();
  if (!t) return notify("Move the playhead over a clip, then split.", true);
  run({ type: "splitClip", clipId: t.clip.id, at: usePlayhead.getState().frame });
}
export function deleteSelected() {
  const id = get().selected;
  if (id && run({ type: "deleteClip", clipId: id })) select(null);
}

const homeTrack = (a: Asset) =>
  a.kind !== "audio" ? (a.category === "graphic" ? "overlay" : "main") : a.category === "voiceover" ? "voice" : a.category === "sfx" ? "sfx" : "music";

/** `part` adds only those seconds of the file. */
export function addAsset(asset: Asset, at?: { trackId: string; start: number }, part?: { from: number; to: number }) {
  if (asset.status !== "ready") return notify(asset.status === "failed" ? `"${asset.name}" can't be used: ${asset.error}` : `"${asset.name}" is still being prepared.`, true);
  const p = project();
  const wanted = homeTrack(asset);
  const type = asset.kind === "audio" ? "audio" : "video";
  const track = p.tracks.find((t) => t.id === (at?.trackId ?? wanted)) ?? p.tracks.find((t) => t.type === type);
  if (!track) return notify("Add a track for this first.", true);
  const start = at?.start ?? (track.autoCloseGaps ? Math.max(0, ...track.clips.map((c) => c.start + c.duration)) : usePlayhead.getState().frame);
  const clip = clipFromAsset(asset, start, p.fps);
  if (part && "sourceIn" in clip) {
    clip.sourceIn = Math.round(part.from * p.fps);
    clip.duration = Math.max(1, Math.min(Math.round((part.to - part.from) * p.fps), clip.duration - clip.sourceIn));
  }
  if (run({ type: "addClip", trackId: track.id, clip })) select(clip.id);
}
/** `design` gives the look and first words; without one it is plain text. */
export function addText(design?: { text?: string; seconds?: number; style: TextStyle }) {
  const p = project();
  const track = p.tracks.find((t) => t.type === "text" && t.id !== CAPTIONS && !t.locked) ?? p.tracks.find((t) => t.type === "text" && t.id !== CAPTIONS);
  if (!track) return notify("Add a text track first.", true);
  const clip = { ...newTextClip(usePlayhead.getState().frame, p.fps), ...design?.style, ...(design?.text ? { text: design.text } : {}), ...(design?.seconds ? { duration: design.seconds * p.fps } : {}) };
  if (run({ type: "addClip", trackId: track.id, clip })) select(clip.id);
}

/* ---------- media ---------- */
let uploadId = 0;
let polling = false;
async function pollAssets() {
  if (polling) return;
  polling = true;
  try {
    while (get().history && get().assets.some((a) => a.status === "processing")) {
      await new Promise((r) => setTimeout(r, 700));
      const id = get().history?.present.id;
      if (!id) break;
      const assets = await api<Asset[]>(`/api/projects/${id}/assets`).catch(() => null);
      if (assets && get().history?.present.id === id) set({ assets });
    }
  } finally { polling = false; }
}
useStudio.subscribe((s, prev) => { if (s.assets !== prev.assets) void pollAssets(); });

const FITS: Record<Asset["kind"], Category[]> = {
  video: ["footage", "reference", "graphic", "other"], audio: ["music", "sfx", "voiceover", "other"], image: ["image", "graphic", "other"],
};
export async function addFiles(files: File[], preferred: Category | null) {
  const id = project().id;
  for (const file of files) {
    const kind = mediaKind(file);
    const category = preferred && FITS[kind].includes(preferred) ? preferred : FITS[kind][0]!;
    const up: Upload = { id: ++uploadId, name: file.name, progress: 0 };
    const update = (progress: number) => set((s) => ({ uploads: s.uploads.map((u) => (u.id === up.id ? { ...u, progress } : u)) }));
    set((s) => ({ uploads: [...s.uploads, up] }));
    try {
      const { asset, duplicate } = await uploadAsset(id, file, category, update);
      if (get().history?.present.id !== id) return;
      if (duplicate) notify(`"${file.name}" is already in this project.`);
      set((s) => ({ assets: [...s.assets.filter((a) => a.id !== asset.id), asset] }));
    } catch (e) {
      notify(`${file.name}: ${(e as Error).message}`, true);
    } finally {
      set((s) => ({ uploads: s.uploads.filter((u) => u.id !== up.id) }));
    }
  }
}
export const patchAsset = (assetId: string, patch: { category?: Category; removed?: boolean }) =>
  attempt(api<Asset[]>(`/api/projects/${project().id}/assets/${assetId}`, "PATCH", patch).then((assets) => set({ assets })));

export const time = (frames: number, fps: number, showFrames = false) => {
  const s = Math.floor(frames / fps);
  const base = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  return showFrames ? `${base}.${String(Math.floor(frames % fps)).padStart(2, "0")}` : base;
};
export type { Project };
