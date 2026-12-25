/** The menu for versions in other shapes, such as square or landscape. */
import { Trash2 } from "lucide-react";
import { fitText } from "../../../../packages/export/check.ts";
import { newId, type Shape } from "../../../../packages/project-schema/index.ts";
import { applyCommand, type Command } from "../../../../packages/timeline-engine/index.ts";
import { inShape } from "../../../../packages/timeline-engine/shapes.ts";
import { applyEdit } from "../assistant/assistant.ts";
import { assetMap, notify, project, run, showShape, useProject, useShape, useShown } from "../store.ts";
import { measureText } from "./measureText.ts";
import { FORMATS, formatOf } from "./formats.ts";

const MORE = [...FORMATS, { id: "4:5", name: "Feed post", use: "Instagram and Facebook posts", width: 1080, height: 1350 }] as const;

/** Text that apps would cover in this shape is moved clear; clips refill the frame by themselves. */
export function tidyShape(shapeId: string, p = project()): Command[] {
  return fitText(inShape(p, shapeId), measureText).map((f) => ({ type: "frameClip", shapeId, ...f }));
}
export function addShape(f: { name: string; width: number; height: number }) {
  const taken = new Set(project().shapes.map((s) => s.name));
  let name = f.name;
  for (let n = 2; taken.has(name); n++) name = `${f.name} ${n}`;
  const shape: Shape = { id: newId("shape"), name, width: f.width, height: f.height, clips: {}, captions: {} };
  showShape(null);
  const add: Command = { type: "addShape", shape };
  applyEdit("You", `Added the ${name.toLowerCase()} version`, () => [add, ...tidyShape(shape.id, applyCommand(project(), add, assetMap()))], true);
  if (project().shapes.some((s) => s.id === shape.id)) { showShape(shape.id); notify(`This is the ${name.toLowerCase()} version. Drag clips and text to where they look right.`); }
}

export function ShapeBar() {
  const p = useProject(), shown = useShown(), active = useShape(), format = formatOf(shown.width, shown.height);
  const mainName = MORE.find((f) => f.width === p.width && f.height === p.height)?.name ?? "Main";
  const tab = (on: boolean) => `max-w-28 truncate rounded px-2 py-1 ${on ? "bg-line text-ink" : "text-dim hover:text-ink"}`;
  return (
    <div className="ml-2 flex items-center gap-1.5">
      {p.shapes.length > 0 && <div role="tablist" aria-label="Versions in other shapes" className="flex gap-0.5 rounded-md border border-line bg-bg p-0.5">
        <button role="tab" aria-selected={!active} title="The main version" className={tab(!active)} onClick={() => showShape(null)}>{mainName}</button>
        {p.shapes.map((s) => <button key={s.id} role="tab" aria-selected={active?.id === s.id} title={`${s.name}, ${s.width} × ${s.height}`} className={tab(active?.id === s.id)} onClick={() => showShape(s.id)}>{s.name}</button>)}
      </div>}
      {active && <button className="icon-btn" title={`Delete the ${active.name} version`} aria-label={`Delete the ${active.name} version`} onClick={() => { if (run({ type: "deleteShape", shapeId: active.id })) notify(`Deleted the ${active.name.toLowerCase()} version. Undo with ⌘Z.`); }}><Trash2 size={15} /></button>}
      <select aria-label="Video shape" className="field w-auto" value={format} onChange={(e) => {
        const [what, id] = e.target.value.split("|"), f = MORE.find((x) => x.id === (id ?? what));
        if (!f) return;
        if (id) addShape(f); else run({ type: "updateProject", patch: { width: f.width, height: f.height } });
      }}>
        <optgroup label={p.shapes.length ? "Change this version to" : "Shape"}>{FORMATS.map((f) => <option key={f.id} value={f.id}>{f.name} {f.id}</option>)}{format === "custom" && <option value="custom">Custom {shown.width} × {shown.height}</option>}</optgroup>
        <optgroup label="Add another version">{MORE.filter((f) => ![p, ...p.shapes].some((s) => s.width === f.width && s.height === f.height)).map((f) => <option key={f.id} value={`add|${f.id}`}>+ {f.name} {f.id}</option>)}</optgroup>
      </select>
    </div>
  );
}

/** Shown while another shape is on screen, so it is clear what a change touches. */
export function ShapeNote() {
  const s = useShape(), p = useShown();
  if (!s) return null;
  const n = Object.keys(s.clips).length + (Object.keys(s.captions).length ? 1 : 0);
  return (
    <div className="space-y-2 border-b border-line bg-raised px-4 py-3">
      <p><span className="font-semibold">{s.name} version.</span> Size, position and movement change only here. Cuts, words, colours and sound are shared by all versions.</p>
      {fitText(p, measureText).length > 0 && <button className="btn w-full" onClick={() => applyEdit("You", "Text moved clear of buttons", () => tidyShape(s.id).map((c) => c), true)}>Move text clear of app buttons</button>}
      {n > 0 && <p className="text-xs text-dim">{n} thing{n > 1 ? "s are" : " is"} placed differently here.</p>}
    </div>
  );
}
