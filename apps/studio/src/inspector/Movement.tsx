/** The size, position and movement settings of a clip. */
import { Plus, X } from "lucide-react";
import { EASES, type Key } from "../../../../packages/project-schema/index.ts";
import { MOVES, placeAt, poseAt, tidyKeys, type Placed, type Pose } from "../../../../packages/project-schema/pose.ts";
import { Group, SliderRow } from "../components/ui.tsx";
import { notify, place, seek, usePlayhead, useProject } from "../store.ts";
import { sourceTime } from "../storyboard/plan.ts";

type Set = (patch: Record<string, unknown>, gesture?: string) => void;
export const EASE_NAMES: Record<Key["ease"], string> = { smooth: "Smoothly", even: "Evenly", "speed-up": "Speeding up", "slow-down": "Slowing down", jump: "All at once" };

/** Size and position. For a clip that moves, these are the values at the playhead. */
export function Placement({ clip, children }: { clip: Placed; children?: React.ReactNode }) {
  const frame = usePlayhead((s) => (clip.keys.length ? s.frame : 0)), at = Math.max(0, Math.min(clip.duration - 1, frame - clip.start));
  const now = clip.keys.length ? poseAt(clip, at) : clip;
  const to = (want: Partial<Pose>, g: string) => place(clip, want, { mergeKey: `${clip.id}:${Object.keys(want).join()}:${at}:${g}`, mergeWindow: g ? Infinity : 800 });
  return (
    <Group title="Position and size">
      {clip.keys.length > 0 && <p className="text-xs text-dim">This clip moves. These are its values at the playhead, and changing one sets a point there.</p>}
      {children}
      <SliderRow label="Size" unit="%" min={10} max={400} step={1} reset={100} value={Math.round(now.scale * 100)} onChange={(n, g) => to({ scale: n / 100 }, g)} />
      <SliderRow label="Left / right" unit="%" min={-100} max={100} step={1} reset={0} value={Math.round(now.x * 100)} onChange={(n, g) => to({ x: n / 100 }, g)} />
      <SliderRow label="Up / down" unit="%" min={-100} max={100} step={1} reset={0} value={Math.round(now.y * 100)} onChange={(n, g) => to({ y: n / 100 }, g)} />
      <SliderRow label="Rotate" unit="°" min={-180} max={180} step={1} reset={0} value={Math.round(now.rotation * 10) / 10} onChange={(n, g) => to({ rotation: n }, g)} />
      <SliderRow label="See-through" unit="%" min={0} max={100} step={1} reset={0} value={Math.round((1 - now.opacity) * 100)} onChange={(n, g) => to({ opacity: 1 - n / 100 }, g)} />
    </Group>
  );
}

const about = (k: Key) => [k.scale !== 1 && `${Math.round(k.scale * 100)}%`, (k.x || k.y) && `${Math.round(k.x * 100)}, ${Math.round(k.y * 100)}`, k.rotation && `${Math.round(k.rotation)}°`, k.opacity < 1 && `${Math.round(k.opacity * 100)}% visible`].filter(Boolean).join(" · ") || "Normal place";

/** Movement over time, as a short list of points. */
export function Movement({ clip, set }: { clip: Placed; set: Set }) {
  const { fps } = useProject(), keys = clip.keys;
  const here = usePlayhead((s) => s.frame - clip.start);
  const add = () => {
    if (here < 0 || here > clip.duration) return notify("Move the playhead over this clip first.", true);
    set(placeAt(clip, Math.min(here, clip.duration - 1), {}, true));
  };
  const inside = keys.map((k, i) => ({ k, i })).filter(({ k }) => k.at >= 0 && k.at < clip.duration);
  const edit = (i: number, patch: Partial<Key> | null) => set({ keys: tidyKeys(keys.flatMap((k, j) => (j === i ? (patch ? [{ ...k, ...patch }] : []) : [k]))) });
  return (
    <Group title="Movement">
      {!keys.length && <p className="text-dim">Add a point, move the playhead, then change the size or position. The clip glides from one to the other.</p>}
      <div className="flex gap-2">
        <button className="btn flex-1" title="Remembers where the clip is at the playhead" onClick={add}><Plus size={14} /> Point here</button>
        <select aria-label="Ready-made movement" className="field w-32!" value="" onChange={(e) => set({ keys: MOVES[e.target.value]!.keys(clip.duration, fps) })}>
          <option value="" disabled>Ready-made</option>{Object.entries(MOVES).map(([k, m]) => <option key={k} value={k}>{m.name}</option>)}</select>
      </div>
      {inside.length > 0 && <ul aria-label="Movement points" className="max-h-56 space-y-1.5 overflow-y-auto">
        {inside.map(({ k, i }, n) => { const t = sourceTime((clip.start + k.at) / fps); return (
          <li key={k.at} className={`rounded-md border px-2 py-1.5 ${k.at === here ? "border-lamp" : "border-line"}`}>
            <span className="flex items-center gap-2"><button className="text-dim tabular-nums hover:text-ink hover:underline" title="Go there" onClick={() => seek(clip.start + k.at)}>{t}</button><span className="min-w-0 flex-1 truncate text-xs">{about(k)}</span>
              <button className="text-dim hover:text-ink" title="Remove this point" aria-label={`Remove the movement point at ${t}`} onClick={() => edit(i, null)}><X size={13} /></button></span>
            {n < inside.length - 1 && <select aria-label={`How it moves on from ${t}`} className="mt-1 w-full rounded bg-bg px-1 py-0.5 text-xs text-dim" value={k.ease} onChange={(e) => edit(i, { ease: e.target.value as Key["ease"] })}>{EASES.map((x) => <option key={x} value={x}>{EASE_NAMES[x]} to the next</option>)}</select>}
          </li>); })}
      </ul>}
      {keys.length > 0 && <button className="btn w-full" onClick={() => set({ keys: [] })}>Stand still again</button>}
    </Group>
  );
}
