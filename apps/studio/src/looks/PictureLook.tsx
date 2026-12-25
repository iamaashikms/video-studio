/** Colour, looks, LUTs, effects and transitions of a clip, and the same for the whole video. */
import { Blend, LoaderCircle, Upload, WandSparkles } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { create } from "zustand";
import { NO_EFFECTS, NO_GRADE, DIRECTIONS, MOTIONS, TRANSITIONS, type Effects, type Grade, type PictureClip, type Track, type Transition } from "../../../../packages/project-schema/index.ts";
import { autoColourCommands, before, lookCommands, transitionCommands } from "../../../../packages/looks/commands.ts";
import { LOOKS, LOOK_IDS, type LookId } from "../../../../packages/looks/presets.ts";
import { TRANSITION_NAMES } from "../../../../packages/timeline-engine/index.ts";
import { applyEdit, runAi, stop, useAssistant } from "../assistant/assistant.ts";
import { api } from "../api.ts";
import { Group, Row, SliderRow } from "../components/ui.tsx";
import { refresh, usePlan } from "../storyboard/plan.ts";
import { notify, project, seek, useProject, useStudio } from "../store.ts";

type Set = (patch: Record<string, unknown>, gesture?: string) => void;
type Lut = { id: string; name: string };
const useLuts = create<{ projectId: string | null; list: Lut[] }>(() => ({ projectId: null, list: [] }));
async function loadLuts(id: string) {
  const list = await api<Lut[]>(`/api/projects/${id}/luts`).catch(() => []);
  if (project().id === id) useLuts.setState({ projectId: id, list });
}
async function importLut(file: File): Promise<Lut | null> {
  const { id } = project();
  try {
    const r = await fetch(`/api/projects/${id}/luts?name=${encodeURIComponent(file.name)}`, { method: "POST", headers: { "content-type": "text/plain" }, body: await file.text() });
    const lut = await r.json();
    if (!r.ok) throw new Error(lut.error);
    await loadLuts(id);
    return lut;
  } catch (e) { notify((e as Error).message || "The LUT couldn't be added.", true); return null; }
}

/** Measures what hasn't been measured, on this computer, then corrects the timeline as it is by then. */
async function measureThen(label: string, clipIds: string[] | null, matchTo: string | null) {
  if (useAssistant.getState().busy) return;
  const { id } = project();
  try { if (!(await runAi("colours", { project: project() }))) return; } catch (e) { return notify((e as Error).message, true); }
  await refresh();
  if (useStudio.getState().history?.present.id === id) applyEdit("Colour", label, () => autoColourCommands(project(), new Map(Object.entries(usePlan.getState().footage)), clipIds, matchTo));
}
function Measuring() {
  const running = useAssistant((s) => (s.busy && s.busyTab === "edit" ? s.activity.findLast((a) => a.status === "running") : undefined));
  return running ? <p role="status" className="flex items-center gap-2 text-dim"><LoaderCircle size={14} className="shrink-0 animate-spin" /><span className="min-w-0 flex-1">{running.label}</span><button className="underline" onClick={stop}>Stop</button></p> : null;
}

const More = ({ title, on, children }: { title: string; on: boolean; children: ReactNode }) => (
  <details><summary className="cursor-pointer text-dim hover:text-ink">{title}{on && <span className="ml-1.5 text-lamp">changed</span>}</summary><div className="space-y-2.5 pt-2.5">{children}</div></details>
);
const same = (a: object, b: object) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
const lookOf = (c: PictureClip) => LOOK_IDS.find((k) => same(c.grade, { ...NO_GRADE, ...LOOKS[k].grade }) && same(c.effects, { ...NO_EFFECTS, ...LOOKS[k].effects })) ?? null;

function LookGrid({ value, onPick }: { value: LookId | null; onPick: (k: LookId) => void }) {
  return (
    <div role="group" aria-label="Looks" className="grid grid-cols-2 gap-1.5">
      {LOOK_IDS.map((k) => (
        <button key={k} aria-pressed={value === k} onClick={() => onPick(k)} className={`rounded-md border px-2 py-1.5 text-left ${value === k ? "border-lamp bg-line" : "border-line hover:bg-line/50"}`}>
          <span className="block font-medium">{LOOKS[k].name}</span><span className="block text-[11px] leading-tight text-dim">{LOOKS[k].hint}</span></button>
      ))}
    </div>
  );
}

const GRADES: [Exclude<keyof Grade, "lut" | "lutStrength">, string, string][] = [
  ["exposure", "Brightness", "Darker or brighter"], ["contrast", "Contrast", "Flatter or stronger"], ["warmth", "Warmth", "Colder and bluer, or warmer and more orange"], ["tint", "Tint", "Greener or pinker"],
  ["saturation", "Colour", "Down to black and white, or stronger"], ["shadows", "Dark parts", "Only the dark parts"], ["highlights", "Light parts", "Only the light parts"], ["fade", "Faded", "Turns black into grey, like old film"],
];
const EFFECTS: [keyof Effects, string, string][] = [
  ["vignette", "Dark edges", "Darkens the corners"], ["grain", "Film grain", "Fine moving noise"], ["vhs", "Old tape", "Lines and smeared colour"], ["glitch", "Glitch", "Torn picture and split colours"],
  ["flicker", "Flicker", "Unsteady light"], ["shake", "Shake", "Like a camera in the hand"], ["blur", "Blur", "Out of focus"],
];
const MOTION_NAMES: Record<(typeof MOTIONS)[number], string> = { none: "None", "push-in": "Slowly closer", "pull-out": "Slowly away", "pan-left": "Drift left", "pan-right": "Drift right", "pan-up": "Drift up", "pan-down": "Drift down" };
const WAYS = { left: "To the left", right: "To the right", up: "Upwards", down: "Downwards" };
const moves = (t: Transition["type"]) => t === "slide" || t === "push" || t === "wipe";
const pct = (n: number) => Math.round(n * 100);

export function PictureLook({ clip, track, set }: { clip: PictureClip; track: Track; set: Set }) {
  const p = useProject(), luts = useLuts(), busy = useAssistant((s) => s.busy);
  useEffect(() => { if (luts.projectId !== p.id) void loadLuts(p.id); }, [p.id, luts.projectId]);
  const list = luts.projectId === p.id ? luts.list : [];
  const last = before(track.clips, clip), t = clip.transition;
  const longest = last ? Math.max(0.1, Math.min(3, Math.min(clip.duration, last.duration) / p.fps)) : 1;
  const setTransition = (patch: Partial<Transition> | null, gesture?: string) => set({ transition: patch && { type: "fade", length: Math.max(2, Math.round(Math.min(0.5, longest / 2) * p.fps)), direction: "left", ...t, ...patch } }, gesture);
  const others = p.tracks.some((x) => x.id === "main" && x.clips.some((c) => c.id !== clip.id && c.kind !== "text"));
  const { lut: _l, lutStrength: _s, ...sliders } = clip.grade;
  return <>
    <Group title="Transition">
      {last ? <>
        <Row label="Type"><select aria-label="Transition from the clip before" className="field" value={t?.type ?? ""} onChange={(e) => { setTransition(e.target.value ? { type: e.target.value as Transition["type"] } : null); if (e.target.value) seek(clip.start); }}>
          <option value="">Straight cut</option>{TRANSITIONS.map((k) => <option key={k} value={k}>{TRANSITION_NAMES[k][0]!.toUpperCase() + TRANSITION_NAMES[k].slice(1)}</option>)}</select></Row>
        {t && <SliderRow label="Length" unit="s" min={0.1} max={Math.round(longest * 10) / 10} step={0.1} value={t.length / p.fps} onChange={(n, g) => setTransition({ length: Math.max(1, Math.round(n * p.fps)) }, g)} />}
        {t && moves(t.type) && <Row label="Direction"><select aria-label="Direction" className="field" value={t.direction} onChange={(e) => setTransition({ direction: e.target.value as Transition["direction"] })}>{DIRECTIONS.map((d) => <option key={d} value={d}>{WAYS[d]}</option>)}</select></Row>}
      </> : <p className="text-dim">Transitions go between two clips that touch. Select the second one. To start from black, use Fade in.</p>}
    </Group>
    <Group title="Look">
      <LookGrid value={lookOf(clip)} onPick={(k) => applyEdit("Colour", `${LOOKS[k].name} look`, () => lookCommands(project(), [clip.id], k), true)} />
      <More title="Adjust colours" on={!same(sliders, (({ lut: _a, lutStrength: _b, ...rest }) => rest)(NO_GRADE))}>
        {GRADES.map(([k, label, hint]) => <SliderRow key={k} label={label} hint={hint} unit="%" min={k === "fade" ? 0 : -100} max={100} step={1} reset={0} value={pct(clip.grade[k])} onChange={(n, g) => set({ grade: { [k]: n / 100 } }, `${k}${g}`)} />)}
      </More>
      <More title="Effects" on={!same(clip.effects, NO_EFFECTS)}>
        {EFFECTS.map(([k, label, hint]) => <SliderRow key={k} label={label} hint={hint} unit="%" min={0} max={100} step={1} reset={0} value={pct(clip.effects[k])} onChange={(n, g) => set({ effects: { [k]: n / 100 } }, `${k}${g}`)} />)}
      </More>
      <More title="Colour file (LUT)" on={!!clip.grade.lut}>
        <Row label="File"><select aria-label="Colour file" className="field" value={clip.grade.lut ?? ""} onChange={(e) => set({ grade: { lut: e.target.value || null } })}><option value="">None</option>{list.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Row>
        {clip.grade.lut && <SliderRow label="Strength" unit="%" min={0} max={100} step={1} reset={100} value={pct(clip.grade.lutStrength)} onChange={(n, g) => set({ grade: { lutStrength: n / 100 } }, `lut${g}`)} />}
        <label className="btn w-full cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-lamp"><Upload size={14} /> Add a .cube file
          <input type="file" accept=".cube" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importLut(f).then((l) => l && set({ grade: { lut: l.id } })); }} /></label>
      </More>
      <button className="btn w-full" disabled={busy} title="Gently corrects brightness, contrast and colour cast" onClick={() => void measureThen("Fix this clip's colours", [clip.id], null)}><WandSparkles size={14} /> Fix colours</button>
      {track.id === "main" && others && <button className="btn w-full" disabled={busy} title="The other clips on the main track are brought close to this one" onClick={() => void measureThen("Match the other clips to this one", null, clip.id)}>Match other clips to this one</button>}
      <Measuring />
    </Group>
    <Group title="Camera move">
      <Row label="Move"><select aria-label="Camera move" className="field" value={clip.motion.type} onChange={(e) => set({ motion: { type: e.target.value } })}>{MOTIONS.map((k) => <option key={k} value={k}>{MOTION_NAMES[k]}</option>)}</select></Row>
      {clip.motion.type !== "none" && <SliderRow label="Amount" unit="%" min={0} max={100} step={1} reset={50} value={pct(clip.motion.amount)} onChange={(n, g) => set({ motion: { amount: n / 100 } }, g)} />}
    </Group>
  </>;
}

/** The same choices for every clip on the main track at once. */
export function WholeVideo() {
  const p = useProject(), busy = useAssistant((s) => s.busy), [type, setType] = useState<Transition["type"]>("fade");
  const clips = p.tracks.find((t) => t.id === "main")!.clips as PictureClip[];
  if (!clips.length) return null;
  const looks = new Set(clips.map(lookOf));
  return (
    <Group title="Look of the whole video">
      <LookGrid value={looks.size === 1 ? [...looks][0]! : null} onPick={(k) => applyEdit("Colour", `${LOOKS[k].name} look on every clip`, () => lookCommands(project(), null, k))} />
      <button className="btn w-full" disabled={busy} title="Gently corrects brightness, contrast and colour cast, clip by clip" onClick={() => void measureThen("Fix colours", null, null)}><WandSparkles size={14} /> Fix colours</button>
      <Measuring />
      {clips.length > 1 && <div className="flex gap-2 pt-1">
        <select aria-label="Transition for every cut" className="field min-w-0 flex-1" value={type} onChange={(e) => setType(e.target.value as Transition["type"])}>{TRANSITIONS.map((k) => <option key={k} value={k}>{TRANSITION_NAMES[k][0]!.toUpperCase() + TRANSITION_NAMES[k].slice(1)}</option>)}</select>
        <button className="btn" title="Put this transition on every cut" onClick={() => applyEdit("Editor", "Transition on every cut", () => transitionCommands(project(), null, { type, seconds: 0.5, direction: "left" }))}><Blend size={14} /> Every cut</button>
      </div>}
      {clips.some((c) => c.transition) && <button className="btn w-full" onClick={() => applyEdit("Editor", "Straight cuts everywhere", () => transitionCommands(project(), null, null))}>Remove all transitions</button>}
    </Group>
  );
}
