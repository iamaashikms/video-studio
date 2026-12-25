/** Turns what is said on the timeline into editable captions. */
import { CAPTIONS, clipEnd, isAudible, type Clip, type Project, type TextClip } from "../project-schema/index.ts";
import type { Footage } from "../project-schema/footage.ts";
import { EditError, newTextClip, type Command } from "../timeline-engine/index.ts";

export type Notes = Map<string, Footage>;
type Look = Pick<TextClip, "size" | "weight" | "color" | "background" | "shadow" | "highlight">;
export const CAPTION_STYLES: Record<"clean" | "highlight" | "box" | "word", { name: string; hint: string; letters: number; look: Look }> = {
  clean: { name: "Clean", hint: "White with a shadow", letters: 42, look: { size: 62, weight: 700, color: "#ffffff", background: null, shadow: true, highlight: null } },
  highlight: { name: "Follow along", hint: "The word being said lights up", letters: 26, look: { size: 78, weight: 700, color: "#ffffff", background: null, shadow: true, highlight: "#ffd400" } },
  box: { name: "Box", hint: "White on a black box", letters: 42, look: { size: 56, weight: 700, color: "#ffffff", background: "#000000", shadow: false, highlight: null } },
  word: { name: "One word", hint: "One big word at a time", letters: 1, look: { size: 120, weight: 700, color: "#ffffff", background: null, shadow: true, highlight: null } },
};
export type CaptionStyle = keyof typeof CAPTION_STYLES;

export type SpokenWord = { text: string; from: number; to: number; clipId: string };
/** Every word heard in the finished video, in timeline frames, allowing for trims and speed. */
export function spokenWords(p: Project, notes: Notes): SpokenWord[] {
  return p.tracks.filter((t) => isAudible(p, t)).flatMap((t) => t.clips.flatMap((c) => {
    const words = "sourceIn" in c && c.volume > 0 ? notes.get(c.assetId)?.speech?.words : null;
    if (!words || !("sourceIn" in c)) return [];
    const at = (s: number) => Math.round(c.start + (s * p.fps - c.sourceIn) / c.speed);
    // A word that is mostly cut off isn't heard as a word.
    return words.filter((w) => { const mid = at((w.from + w.to) / 2); return mid >= c.start && mid < clipEnd(c); })
      .map((w) => ({ text: w.text, clipId: c.id, from: Math.max(c.start, at(w.from)), to: Math.min(clipEnd(c), Math.max(at(w.from) + 1, at(w.to))) }));
  })).sort((a, b) => a.from - b.from);
}

/** Breaks speech where a reader would: at the end of a sentence, at a pause, or, for long sentences, into lines of similar length. */
export function groupWords(words: SpokenWord[], fps: number, letters: number): SpokenWord[][] {
  const phrases: SpokenWord[][] = [];
  for (const w of words) {
    const g = phrases.at(-1), last = g?.at(-1);
    if (!g || !last || w.from - last.to > fps * 0.6 || /[.!?…।؟。]["'”’)]*$/.test(last.text) || (last.clipId !== w.clipId && w.from - last.to > fps * 0.2)) phrases.push([w]);
    else g.push(w);
  }
  const fill = (phrase: SpokenWord[], limit: number) => {
    const lines: SpokenWord[][] = [];
    let used = 0;
    for (const w of phrase) {
      const line = lines.at(-1);
      if (!line || used + w.text.length > limit || w.from - line[0]!.from > fps * 4) { lines.push([w]); used = w.text.length + 1; }
      else { line.push(w); used += w.text.length + 1; }
    }
    return lines;
  };
  return phrases.flatMap((phrase) => {
    // The narrowest width that needs no extra line, so no word is left alone at the end.
    const lines = fill(phrase, letters);
    for (let limit = 1; limit < letters; limit++) { const even = fill(phrase, limit); if (even.length === lines.length) return even; }
    return lines;
  });
}

export function captionClips(p: Project, notes: Notes, style: CaptionStyle): TextClip[] {
  const { letters, look } = CAPTION_STYLES[style], upright = p.height > p.width;
  const groups = groupWords(spokenWords(p, notes), p.fps, letters);
  return groups.flatMap((g, i) => {
    const start = Math.max(g[0]!.from, groups[i - 1]?.[0]!.from ?? 0), next = groups[i + 1]?.[0]!.from ?? Infinity;
    const end = Math.min(next, Math.max(g.at(-1)!.to + Math.round(p.fps * 0.2), start + Math.round(p.fps * 0.5)));
    if (end <= start) return [];
    const text = g.map((w) => w.text).join(" ");
    return [{ ...newTextClip(start, p.fps), name: "Caption", duration: end - start, text, ...look, y: upright ? 0.24 : 0.36,
      words: g.map((w) => ({ text: w.text, from: Math.min(end - start, Math.max(0, w.from - start)), to: Math.min(end - start, Math.max(0, w.to - start)) })) }];
  });
}

const toTrack = (p: Project): Command[] => (p.tracks.some((t) => t.id === CAPTIONS) ? [] : [{ type: "addTrack", trackType: "text", name: "Captions", newId: CAPTIONS }]);
export function captionCommands(p: Project, notes: Notes, style: CaptionStyle): Command[] {
  const clips = captionClips(p, notes, style);
  if (!clips.length) throw new EditError("No speech was heard in the clips on the timeline, so there is nothing to caption.");
  return [...toTrack(p), { type: "setClips", trackId: CAPTIONS, clips, label: `Made ${clips.length} caption${clips.length > 1 ? "s" : ""}` }];
}
/** Changes every caption's look without touching its words, timing or place. */
export function restyleCommands(p: Project, patch: Partial<Look & Pick<TextClip, "y" | "font">>): Command[] {
  const clips = p.tracks.find((t) => t.id === CAPTIONS)?.clips ?? [];
  if (!clips.length) throw new EditError("There are no captions yet.");
  return [{ type: "setClips", trackId: CAPTIONS, clips: clips.map((c) => (c.locked ? c : { ...c, ...patch }) as Clip), label: "Changed the look of all captions" }];
}

/** Captions as an .srt file, which YouTube, Instagram and others accept. */
export function toSrt(p: Project): string {
  const stamp = (f: number) => new Date(Math.round((f / p.fps) * 1000)).toISOString().slice(11, 23).replace(".", ",");
  return (p.tracks.find((t) => t.id === CAPTIONS)?.clips ?? []).map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(clipEnd(c))}\n${c.kind === "text" ? c.text : ""}\n`).join("\n");
}
