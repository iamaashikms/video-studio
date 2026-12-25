/** The Sound tab: captions, cutting to the beat, and balancing. */
import { Captions, Download, LoaderCircle, Music, Scissors, SlidersHorizontal, Square } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CAPTIONS, clipEnd, type TextClip } from "../../../../packages/project-schema/index.ts";
import { CAPTION_STYLES, captionCommands, restyleCommands, toSrt, type CaptionStyle, type Notes } from "../../../../packages/sound/captions.ts";
import { DUCKS, balanceCommands, musicCommands, syncCommands, timelineBeats } from "../../../../packages/sound/mix.ts";
import type { Command } from "../../../../packages/timeline-engine/index.ts";
import { applyEdit, runAi, stop, useAssistant } from "../assistant/assistant.ts";
import { api } from "../api.ts";
import { Choice, SliderRow } from "../components/ui.tsx";
import { refresh, sourceTime, usePlan } from "../storyboard/plan.ts";
import { assetMap, notify, project, run, runAll, seek, select, useProject, useStudio } from "../store.ts";

const LANGUAGES = [["auto", "Find out by itself"], ["en", "English"], ["hi", "Hindi"], ["ml", "Malayalam"], ["ta", "Tamil"], ["ar", "Arabic"], ["es", "Spanish"], ["fr", "French"], ["de", "German"], ["it", "Italian"], ["pt", "Portuguese"], ["ru", "Russian"], ["tr", "Turkish"], ["id", "Indonesian"], ["ja", "Japanese"], ["ko", "Korean"], ["zh", "Chinese"]] as const;
const Group = ({ title, children }: { title: string; children: ReactNode }) => <section className="space-y-3 border-b border-line px-4 py-4"><h3 className="font-semibold">{title}</h3>{children}</section>;
const notesNow = (): Notes => new Map(Object.entries(usePlan.getState().footage));

const apply = (label: string, make: () => Command[]) => applyEdit("Sound", label, make);
/** Listens to whatever hasn't been listened to yet, then makes the edit on the timeline as it is by then. */
async function listenThen(language: string, words: boolean, label: string, make: () => Command[]) {
  if (useAssistant.getState().busy) return;
  const { id } = project();
  try { if (!(await runAi("listen", { project: project(), language, words }))) return; } catch (e) { return notify((e as Error).message, true); }
  await refresh();
  if (useStudio.getState().history?.present.id === id) apply(label, make);
}

/** One caption in the list. The text applies when you leave the box, so typing doesn't redo word timing at every key. */
function CaptionRow({ clip, fps, selected }: { clip: TextClip; fps: number; selected: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const done = () => { if (draft !== null && draft.trim() && draft !== clip.text) run({ type: "updateClip", clipId: clip.id, patch: { text: draft.trim() } }); setDraft(null); };
  return (
    <li className={`grid grid-cols-[42px_1fr] items-start gap-2 rounded-md px-1 py-0.5 ${selected ? "bg-line" : ""}`}>
      <button className="pt-1 text-left text-dim tabular-nums hover:text-ink hover:underline" title="Show on the timeline" onClick={() => { select(clip.id); seek(clip.start); }}>{sourceTime(clip.start / fps)}</button>
      <textarea aria-label={`Caption at ${sourceTime(clip.start / fps)}`} rows={Math.max(1, Math.ceil((draft ?? clip.text).length / 27))} className="w-full resize-none rounded border border-transparent bg-transparent px-1 py-0.5 hover:border-line focus:border-line focus:bg-bg"
        value={draft ?? clip.text} onFocus={() => { select(clip.id); seek(clip.start); }} onChange={(e) => setDraft(e.target.value)} onBlur={done}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } if (e.key === "Escape") setDraft(null); }} />
    </li>
  );
}

export function SoundPanel() {
  const p = useProject();
  const assets = useStudio((s) => s.assets), selected = useStudio((s) => s.selected), range = useStudio((s) => s.range);
  const footage = usePlan((s) => s.footage);
  const busy = useAssistant((s) => s.busy), running = useAssistant((s) => (s.busyTab === "sound" ? s.activity.findLast((a) => a.status === "running") : undefined));
  const [speech, setSpeech] = useState<{ ready: boolean; detail: string } | null>(null);
  const [style, setStyle] = useState<CaptionStyle>("highlight"), [language, setLanguage] = useState("auto");
  const [every, setEvery] = useState<"1" | "2" | "4">("2"), [some, setSome] = useState<"all" | "some">("all");
  const [duck, setDuck] = useState<keyof typeof DUCKS>("normal"), [track, setTrack] = useState("");
  useEffect(() => { void api<{ ready: boolean; detail: string }>("/api/speech").then(setSpeech, () => {}); }, []);

  const captions = (p.tracks.find((t) => t.id === CAPTIONS)?.clips ?? []) as TextClip[];
  const beats = useMemo(() => timelineBeats(p, new Map(Object.entries(footage))).length, [p, footage]);
  const songs = assets.filter((a) => a.kind === "audio" && a.status === "ready" && !a.removed && (a.category === "music" || a.category === "other"));
  const song = songs.find((a) => a.id === track) ?? songs[0], music = p.tracks.find((t) => t.id === "music")?.clips.length ?? 0;
  const main = p.tracks.find((t) => t.id === "main")!.clips;
  const chosen = range ? main.filter((c) => clipEnd(c) >= range.from && clipEnd(c) <= range.to) : main.filter((c) => c.id === selected);
  const look = (patch: Parameters<typeof restyleCommands>[1], gesture: string) => {
    const [command] = restyleCommands(project(), patch);
    run(command!, { mergeKey: `captions:${Object.keys(patch).join()}:${gesture}`, mergeWindow: gesture ? Infinity : 800 });
  };
  const save = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([toSrt(p)], { type: "text/plain" })); a.download = `${p.name}.srt`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  return (
    <div className="h-full overflow-y-auto">
      {running && <div role="status" className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-raised px-4 py-2"><LoaderCircle size={14} className="shrink-0 animate-spin text-lamp" /><span className="min-w-0 flex-1 truncate">{running.label}</span><button className="btn py-0.5" onClick={stop}><Square size={11} fill="currentColor" /> Stop</button></div>}
      <Group title="Captions">
        {speech && !speech.ready && <p className="text-lamp">{speech.detail}</p>}
        <div role="radiogroup" aria-label="Caption style" className="grid grid-cols-2 gap-1.5">
          {(Object.keys(CAPTION_STYLES) as CaptionStyle[]).map((k) => (
            <button key={k} role="radio" aria-checked={style === k} onClick={() => setStyle(k)} className={`rounded-md border px-2 py-1.5 text-left ${style === k ? "border-lamp bg-line" : "border-line hover:bg-line/50"}`}>
              <span className="block font-medium">{CAPTION_STYLES[k].name}</span><span className="block text-[11px] leading-tight text-dim">{CAPTION_STYLES[k].hint}</span></button>
          ))}
        </div>
        <label className="grid grid-cols-[76px_1fr] items-center gap-2"><span className="text-dim">Language</span><select className="field" value={language} onChange={(e) => setLanguage(e.target.value)}>{LANGUAGES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
        <button className="btn-main w-full justify-center" disabled={busy || !speech?.ready} onClick={() => void listenThen(language, true, "Make captions", () => captionCommands(project(), notesNow(), style))}><Captions size={15} /> {captions.length ? "Make captions again" : "Make captions"}</button>
        <p className="text-dim">{captions.length ? "Making them again replaces these, including your corrections." : "Listens on this computer; the sound is never sent anywhere. The AI sees the words only when you use the Assistant or Plan."}</p>
        {captions.length > 0 && <>
          <SliderRow label="Text size" min={20} max={200} step={2} value={captions[0]!.size} onChange={(n, g) => look({ size: n }, g)} />
          <SliderRow label="Up / down" unit="%" min={-45} max={45} step={1} value={Math.round(captions[0]!.y * 100)} onChange={(n, g) => look({ y: n / 100 }, g)} />
          <ul aria-label="All captions" className="max-h-64 overflow-y-auto rounded-md border border-line p-1">{captions.map((c) => <CaptionRow key={c.id} clip={c} fps={p.fps} selected={selected === c.id} />)}</ul>
          <button className="btn w-full" title="For apps that take captions as a separate file" onClick={save}><Download size={14} /> Save as subtitle file</button>
        </>}
      </Group>
      <Group title="Music">
        {song ? <>
          <select aria-label="Music" className="field" value={song.id} onChange={(e) => setTrack(e.target.value)}>{songs.map((a) => <option key={a.id} value={a.id}>{a.name}{footage[a.id]?.sound?.bpm ? ` (${Math.round(footage[a.id]!.sound!.bpm!)} beats a minute)` : ""}</option>)}</select>
          <button className="btn w-full" onClick={() => apply("Add background music", () => musicCommands(project(), song))}><Music size={14} /> {music ? "Replace the background music" : "Put under the whole video"}</button>
        </> : <p className="text-dim">Add a music file on the left first.</p>}
        <h4 className="pt-1 font-medium">Cut to the beat</h4>
        <Choice label="Which beats" value={every} onChange={setEvery} options={[["1", "Every", "Every beat"], ["2", "Every 2nd", "Every second beat"], ["4", "Strong", "Only strong beats, one in four"]]} />
        <Choice label="Which cuts" value={some} onChange={setSome} options={[["all", "All cuts"], ["some", "Only selected", "Only the end of the selected clip, or the cuts inside the section you picked"]]} />
        <button className="btn w-full" disabled={busy || !main.length || (some === "some" && !chosen.length)} onClick={() => void listenThen("auto", false, "Cut to the beat", () => syncCommands(project(), notesNow(), assetMap(), Number(every), some === "some" ? chosen.map((c) => c.id) : undefined))}><Scissors size={14} /> Move cuts to the beat</button>
        <p className="text-dim">{some === "some" && !chosen.length ? "Select a clip, or use Pick section above the timeline." : beats ? "Beats show as marks on the music. Clips get a little shorter or longer." : "Works when music with a clear beat is on the timeline."}</p>
      </Group>
      <Group title="Balance">
        <p className="text-dim">Evens out voices and turns the music down while someone talks.</p>
        <Choice label="How much the music drops" value={duck} onChange={setDuck} options={[["light", "A little"], ["normal", "Normal"], ["strong", "A lot"]]} />
        <button className="btn w-full" disabled={busy} onClick={() => void listenThen("auto", true, "Balance the sound", () => balanceCommands(project(), notesNow(), assetMap(), duck))}><SlidersHorizontal size={14} /> Balance the sound</button>
      </Group>
    </div>
  );
}
