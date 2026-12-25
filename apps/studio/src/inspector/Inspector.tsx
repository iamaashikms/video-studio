/** The Edit tab: settings of the selected clip, or of the whole video when nothing is selected. */
import { AlignCenter, AlignLeft, AlignRight, Copy, Lock, LockOpen, Plus, Scissors, Trash2, X } from "lucide-react";
import { useRef } from "react";
import { ACCENTS, ENTRANCES, EXITS, LOOPS, findClip, isPicture, volumeAt, type Clip, type TextClip, type Track } from "../../../../packages/project-schema/index.ts";
import { Choice, Group, NumberBox, Row, SliderRow } from "../components/ui.tsx";
import { cutsInside, sourceTime, splitAtCuts, usePlan } from "../storyboard/plan.ts";
import { PictureLook, WholeVideo } from "../looks/PictureLook.tsx";
import { TextDesign } from "../looks/TextDesigns.tsx";
import { ShapeNote } from "../project/ShapeBar.tsx";
import { MAC, MOD, SHIFT_MOD } from "../project/formats.ts";
import { deleteSelected, notify, run, seek, usePlayhead, useProject, useShape, useShown, useStudio } from "../store.ts";
import { Movement, Placement } from "./Movement.tsx";

const MOVES: Record<(typeof ENTRANCES)[number] | (typeof EXITS)[number] | (typeof LOOPS)[number], string> = {
  none: "None", rise: "Rise up", typewriter: "Typewriter", words: "Word by word", pop: "Pop", slide: "Slide in", blur: "Out of focus", stretch: "Letters spread", glitch: "Glitch",
  drop: "Drop away", shrink: "Shrink", shake: "Shake", flicker: "Flicker", drift: "Drift",
};
/** Fonts that come with this kind of computer. A video made elsewhere keeps its font name and shows the nearest standard font. */
const FONTS = !MAC ? ["Arial", "Impact", "Georgia", "Times New Roman", "Courier New", "Trebuchet MS", "Verdana", "Comic Sans MS"] : ["Helvetica Neue", "Avenir Next", "Futura", "Gill Sans", "Impact", "Copperplate", "Georgia", "Baskerville", "Didot", "American Typewriter", "Courier New", "Marker Felt", "Chalkduster"];

function ClipPanel({ clip, track }: { clip: Clip; track: Track }) {
  const p = useProject(), own = useShape();
  const set = (patch: Record<string, unknown>, gesture = "") =>
    run({ type: "updateClip", clipId: clip.id, patch }, { mergeKey: `${clip.id}:${Object.keys(patch).join()}:${gesture}`, mergeWindow: gesture ? Infinity : 800 });
  const s = (frames: number) => frames / p.fps;
  const maxFade = Math.min(5, s(clip.duration));
  const visual = clip.kind !== "audio";
  const footage = usePlan((s) => s.footage);
  const fixed = track.locked || clip.locked;
  const cuts = cutsInside(clip, p.fps, footage).length;
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1 border-b border-line px-4 py-3">
        <h2 className="min-w-0 flex-1 truncate font-semibold" title={clip.name}>{clip.kind === "text" ? (clip.words ? "Caption" : "Text") : clip.name}</h2>
        <button className={`icon-btn ${clip.locked ? "text-lamp!" : ""}`} disabled={track.locked} aria-pressed={clip.locked} title={clip.locked ? "Unlock this clip" : "Lock this clip, so nothing can change it"} aria-label="Lock this clip" onClick={() => run({ type: "updateClip", clipId: clip.id, patch: { locked: !clip.locked } })}>{clip.locked ? <Lock size={15} /> : <LockOpen size={15} />}</button>
        <button className="icon-btn" disabled={fixed} title={`Duplicate (${MOD}D)`} aria-label="Duplicate" onClick={() => run({ type: "duplicateClip", clipId: clip.id })}><Copy size={15} /></button>
        <button className="icon-btn" disabled={fixed} title="Delete (⌫)" aria-label="Delete clip" onClick={deleteSelected}><Trash2 size={15} /></button>
      </div>
      {track.locked && <p className="px-4 pt-3 text-lamp">This track is locked. Unlock it to make changes.</p>}
      {clip.locked && !track.locked && <p className="px-4 pt-3 text-lamp">This clip is locked, so neither you nor the assistant can change it.</p>}
      <fieldset disabled={fixed} className="min-w-0">
      {clip.kind === "text" && <TextFields key={clip.id} clip={clip} set={set} />}
      {"volume" in clip && (
        <Group title="Sound">
          <SliderRow label="Volume" unit="%" min={0} max={100} step={1} reset={100} value={Math.round(clip.volume * 100)} onChange={(n, g) => set({ volume: n / 100 }, g)} />
          <VolumePoints clip={clip} set={set} />
        </Group>
      )}
      <Group title="Timing">
        <Row label="Starts at"><span className="flex items-center gap-1" title={track.autoCloseGaps ? "Clips on this track sit end to end. Drag to change the order." : undefined}>
          <NumberBox label="Starts at, in seconds" step={0.1} disabled={track.autoCloseGaps} value={s(clip.start)} onChange={(n) => run({ type: "moveClip", clipId: clip.id, trackId: track.id, start: n * p.fps })} /><span className="text-dim">sec</span></span></Row>
        <Row label="Length"><span className="flex items-center gap-1"><NumberBox label="Length, in seconds" step={0.1} value={s(clip.duration)} onChange={(n) => run({ type: "trimClip", clipId: clip.id, edge: "end", to: clip.start + n * p.fps })} /><span className="text-dim">sec</span></span></Row>
        {"speed" in clip && <SliderRow label="Speed" unit="×" min={0.25} max={4} step={0.05} reset={1} value={clip.speed} onChange={(n, g) => set({ speed: n }, g)} />}
        {cuts > 0 && <button className="btn w-full" onClick={() => splitAtCuts(clip)}><Scissors size={14} /> Split at {cuts} shot change{cuts > 1 ? "s" : ""}</button>}
        <SliderRow label="Fade in" unit="s" hint={clip.kind === "video" ? "Fades both picture and sound" : undefined} min={0} max={maxFade} step={0.1} reset={0} value={s(clip.fadeIn)} onChange={(n, g) => set({ fadeIn: Math.round(n * p.fps) }, g)} />
        <SliderRow label="Fade out" unit="s" hint={clip.kind === "video" ? "Fades both picture and sound" : undefined} min={0} max={maxFade} step={0.1} reset={0} value={s(clip.fadeOut)} onChange={(n, g) => set({ fadeOut: Math.round(n * p.fps) }, g)} />
      </Group>
      {isPicture(clip) && <PictureLook clip={clip} track={track} set={set} />}
      {visual && (
        <>
          <Placement clip={clip}>{clip.kind !== "text" && <Choice label="How it fits" value={clip.fit} onChange={(fit) => set({ fit })} options={[["cover", "Fill frame", "Fill the frame, cropping the edges"], ["contain", "Show all", "Show the whole picture, with black bars if needed"]]} />}</Placement>
          {own && (clip.kind !== "text" || !clip.words) && <Group title="In this version">
            <label className="flex items-center gap-2"><input type="checkbox" checked={!own.clips[clip.id]?.hidden} onChange={(e) => run({ type: "frameClip", shapeId: own.id, clipId: clip.id, patch: { hidden: !e.target.checked } })} /> Show it in this version</label>
            {own.clips[clip.id] && <button className="btn w-full" onClick={() => run({ type: "frameClip", shapeId: own.id, clipId: clip.id, patch: null })}>Follow the main version again</button>}</Group>}
          {own && clip.kind === "text" && clip.words && <p className="px-4 pt-3 text-xs text-dim">Size and position change all captions in this version.</p>}
          <Movement clip={clip} set={set} />
        </>
      )}
      </fieldset>
    </div>
  );
}

/** Volume that changes during a clip, as a short list of points. */
function VolumePoints({ clip, set }: { clip: Extract<Clip, { volumePoints: unknown }>; set: (patch: Record<string, unknown>, gesture?: string) => void }) {
  const p = useProject(), points = clip.volumePoints;
  const frameOf = (at: number) => clip.start + (at - clip.sourceIn) / clip.speed;
  const add = () => {
    const { frame } = usePlayhead.getState();
    if (frame < clip.start || frame > clip.start + clip.duration) return notify("Move the playhead over this clip first.", true);
    const at = clip.sourceIn + (frame - clip.start) * clip.speed;
    const level = clip.volume ? Math.min(1, volumeAt(clip, frame - clip.start) / clip.volume) : 1;
    set({ volumePoints: [...points.filter((x) => Math.abs(x.at - at) >= 1), { at, level }].sort((a, b) => a.at - b.at) });
  };
  const inside = points.map((x, i) => ({ ...x, i, frame: Math.round(frameOf(x.at)) })).filter((x) => x.frame >= clip.start && x.frame <= clip.start + clip.duration);
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <button className="btn flex-1" title="Volume glides from one point to the next" onClick={add}><Plus size={14} /> Volume point here</button>
        {points.length > 0 && <button className="btn" title="Remove all volume points" onClick={() => set({ volumePoints: [] })}>Steady</button>}
      </div>
      {inside.length > 0 && <ul aria-label="Volume points" className="max-h-44 space-y-1 overflow-y-auto">
        {inside.map((x) => (
          <li key={x.i} className="grid grid-cols-[44px_1fr_36px_24px] items-center gap-2">
            <button className="text-left text-dim tabular-nums hover:text-ink hover:underline" title="Go there" onClick={() => seek(x.frame)}>{sourceTime(x.frame / p.fps)}</button>
            <input type="range" aria-label={`Volume at ${sourceTime(x.frame / p.fps)}`} className="min-w-0" min={0} max={100} value={Math.round(x.level * 100)}
              onChange={(e) => set({ volumePoints: points.map((y, k) => (k === x.i ? { ...y, level: Number(e.target.value) / 100 } : y)) }, `point${x.i}`)} />
            <span className="text-right text-dim tabular-nums">{Math.round(x.level * 100)}%</span>
            <button className="text-dim hover:text-ink" title="Remove this point" aria-label={`Remove the volume point at ${sourceTime(x.frame / p.fps)}`} onClick={() => set({ volumePoints: points.filter((_, k) => k !== x.i) })}><X size={13} /></button>
          </li>
        ))}
      </ul>}
    </div>
  );
}

function TextFields({ clip, set }: { clip: TextClip; set: (patch: Record<string, unknown>, gesture?: string) => void }) {
  const typing = useRef("");
  return (
    <Group title="Text">
      <textarea aria-label="Text" className="field h-20 resize-y" value={clip.text} maxLength={5000}
        onFocus={(e) => { typing.current = `typing${Date.now()}`; if (clip.text === "Your text") e.target.select(); }}
        onChange={(e) => set({ text: e.target.value }, typing.current)} />
      {!clip.words && <TextDesign clip={clip} set={set} />}
      <Row label="Font"><select aria-label="Font" className="field" style={{ fontFamily: clip.font }} value={clip.font} onChange={(e) => set({ font: e.target.value })}>{FONTS.map((f) => <option key={f}>{f}</option>)}</select></Row>
      <SliderRow label="Text size" min={20} max={400} step={2} value={clip.size} onChange={(n, g) => set({ size: n }, g)} />
      <SliderRow label="Letter gap" unit="%" min={-10} max={100} step={1} reset={0} value={Math.round(clip.spacing * 100)} onChange={(n, g) => set({ spacing: n / 100 }, g)} />
      <Row label="Weight"><Choice label="Weight" value={String(clip.weight)} onChange={(w) => set({ weight: Number(w) })} options={[["400", "Regular"], ["700", "Bold"]]} /></Row>
      <Row label="Align"><Choice label="Align" value={clip.align} onChange={(align) => set({ align })} options={[["left", <AlignLeft size={15} />, "Left"], ["center", <AlignCenter size={15} />, "Centre"], ["right", <AlignRight size={15} />, "Right"]]} /></Row>
      <Row label="Colour"><input type="color" aria-label="Text colour" className="h-7 w-14 rounded border border-line bg-bg" value={clip.color} onChange={(e) => set({ color: e.target.value }, "pick")} /></Row>
      {clip.words && <Row label="Said now"><span className="flex items-center gap-2" title="Colour of the word being said"><input type="checkbox" aria-label="Light up the word being said" checked={!!clip.highlight} onChange={(e) => set({ highlight: e.target.checked ? "#ffd400" : null })} />
        {clip.highlight && <input type="color" aria-label="Colour of the word being said" className="h-7 w-14 rounded border border-line bg-bg" value={clip.highlight} onChange={(e) => set({ highlight: e.target.value }, "pick")} />}</span></Row>}
      <Row label="Background"><span className="flex items-center gap-2"><input type="checkbox" aria-label="Show background" checked={!!clip.background} onChange={(e) => set({ background: e.target.checked ? "#000000" : null })} />
        {clip.background && <input type="color" aria-label="Background colour" className="h-7 w-14 rounded border border-line bg-bg" value={clip.background} onChange={(e) => set({ background: e.target.value }, "pick")} />}</span></Row>
      <Row label="Shadow"><input type="checkbox" aria-label="Shadow" className="justify-self-start" checked={clip.shadow} onChange={(e) => set({ shadow: e.target.checked })} /></Row>
      <Row label="Entrance"><select aria-label="Entrance" className="field" value={clip.animation} onChange={(e) => set({ animation: e.target.value })}>{ENTRANCES.map((k) => <option key={k} value={k}>{MOVES[k]}</option>)}</select></Row>
      <Row label="Exit"><select aria-label="Exit" className="field" value={clip.exit} onChange={(e) => set({ exit: e.target.value })}>{EXITS.map((k) => <option key={k} value={k}>{MOVES[k]}</option>)}</select></Row>
      <Row label="Movement"><select aria-label="Movement while it shows" className="field" value={clip.loop} onChange={(e) => set({ loop: e.target.value })}>{LOOPS.map((k) => <option key={k} value={k}>{MOVES[k]}</option>)}</select></Row>
      <Row label="Decoration"><span className="flex items-center gap-2"><select aria-label="Line or frame" className="field min-w-0 flex-1" value={clip.accent} onChange={(e) => set({ accent: e.target.value })}>{ACCENTS.map((k) => <option key={k} value={k}>{{ none: "None", line: "Line under", bar: "Bar beside", frame: "Frame" }[k]}</option>)}</select>
        {clip.accent !== "none" && <input type="color" aria-label="Colour of the line or frame" className="h-7 w-10 rounded border border-line bg-bg" value={clip.accentColor} onChange={(e) => set({ accentColor: e.target.value }, "pick")} />}</span></Row>
    </Group>
  );
}

function ProjectPanel() {
  const p = useProject();
  const typing = useRef("");
  return (
    <>
      <Group title="About this video">
        <textarea aria-label="Description" className="field h-24 resize-y" placeholder="What should this video feel like?" value={p.brief} maxLength={20000}
          onFocus={() => (typing.current = `brief${Date.now()}`)} onChange={(e) => run({ type: "updateProject", patch: { brief: e.target.value } }, { mergeKey: typing.current, mergeWindow: Infinity })} />
        <p className="text-dim">Select a clip on the timeline to change its size, speed, volume and more.</p>
      </Group>
      <WholeVideo />
      <Group title="Shortcuts">
        <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-dim">
          {[["Play or pause", "Space"], ["Ask the assistant", `${MOD}K`], ["Split clip", "S"], ["Delete clip", "⌫"], ["Duplicate clip", `${MOD}D`], ["Undo", `${MOD}Z`], ["Redo", `${SHIFT_MOD}Z`], ["Step one frame", "← →"], ["Jump one second", "⇧← ⇧→"]].map(([a, k]) => <div key={a} className="contents"><dt>{a}</dt><dd className="text-ink">{k}</dd></div>)}
        </dl>
      </Group>
    </>
  );
}

export function Inspector() {
  const p = useShown();
  const selected = useStudio((s) => s.selected);
  const found = selected ? findClip(p, selected) : null;
  return <div className="h-full overflow-y-auto"><ShapeNote />{found ? <ClipPanel clip={found.clip} track={found.track} /> : <ProjectPanel />}</div>;
}
