/** Matching cuts to the beat, and balancing voices against music. */
import { CAPTIONS, clipEnd, isAudible, type Asset, type AudioClip, type Clip, type Project, type VideoClip } from "../project-schema/index.ts";
import { EditError, applyCommand, clipFromAsset, type AssetMap, type Command } from "../timeline-engine/index.ts";
import { spokenWords, type Notes } from "./captions.ts";

/** Beats of the music you can hear, in timeline frames. `every` 4 gives only the strong ones. */
export function timelineBeats(p: Project, notes: Notes, every = 1): number[] {
  return p.tracks.filter((t) => t.type === "audio" && isAudible(p, t)).flatMap((t) => t.clips.flatMap((c) => {
    const sound = c.kind === "audio" ? notes.get(c.assetId)?.sound : null;
    if (!sound?.bpm || c.kind !== "audio") return [];
    return sound.beats.filter((_, i) => (i - sound.strong) % every === 0).map((b) => Math.round(c.start + (b * p.fps - c.sourceIn) / c.speed)).filter((f) => f > c.start && f <= clipEnd(c));
  })).sort((a, b) => a - b);
}

/**
 * Moves each cut of the main video to the nearest beat by making the clip before
 * it a little shorter or, if there is unused footage, longer. Titles, captions and
 * effects move along with the shot they belong to.
 */
export function syncCommands(p: Project, notes: Notes, assets: AssetMap, every: number, onlyClips?: string[]): Command[] {
  const main = p.tracks.find((t) => t.id === "main"), beats = timelineBeats(p, notes, every);
  if (!main?.clips.length) throw new EditError("There are no clips on the main video track.");
  if (main.locked) throw new EditError(`"${main.name}" is locked. Unlock the track to change it.`);
  if (!main.autoCloseGaps) throw new EditError("Turn on the magnet for the main video track first, so its clips stay end to end.");
  if (!beats.length) throw new EditError("There is no music with a clear beat on the timeline.");
  const commands: Command[] = [], shortest = Math.round(p.fps * 0.25);
  let now = p;
  const get = (id: string) => now.tracks.find((t) => t.id === "main")!.clips.find((c) => c.id === id)!;
  for (const { id } of main.clips) {
    if (onlyClips && !onlyClips.includes(id)) continue;
    const c = get(id), end = clipEnd(c);
    if (c.locked) continue;
    const source = "sourceIn" in c ? assets[c.assetId]?.duration : null;
    const last = source && "sourceIn" in c ? c.start + Math.floor((source * p.fps - c.sourceIn) / c.speed + 1e-6) : Infinity;
    const near = beats.filter((b) => b - c.start >= shortest && b <= last).sort((a, b) => Math.abs(a - end) - Math.abs(b - end))[0];
    // Past the end of the music there is nothing to match.
    const pace = beats.length > 1 ? (beats.at(-1)! - beats[0]!) / (beats.length - 1) : p.fps;
    if (near === undefined || near === end || Math.abs(near - end) > pace * 1.05) continue;
    const command: Command = { type: "trimClip", clipId: id, edge: "end", to: near };
    now = applyCommand(now, command, assets); commands.push(command);
  }
  if (!commands.length) throw new EditError("The cuts are already on the beat, or there isn't enough footage to move them.");
  return [...commands, ...keepInStep(p, now, notes, assets)];
}

/** After main clips were trimmed (`p` to `now`), moves titles, effects and captions along with the shot they belong to. */
export function keepInStep(p: Project, now: Project, notes: Notes, assets: AssetMap): Command[] {
  const main = p.tracks.find((t) => t.id === "main")!, commands: Command[] = [];
  if (!main.clips.length) return commands;
  const get = (id: string) => now.tracks.find((t) => t.id === "main")!.clips.find((c) => c.id === id)!;
  const moved = (frame: number) => { const i = main.clips.findLastIndex((c) => c.start <= frame); return i < 0 ? frame : frame + get(main.clips[i]!.id).start - main.clips[i]!.start; };
  const words = spokenWords(p, notes);
  const order = [...p.tracks].sort((a, b) => Number(a.id === CAPTIONS) - Number(b.id === CAPTIONS));
  for (const t of order) {
    if (t.id === CAPTIONS && !t.locked && t.clips.length) {
      // A caption stays with the voice it belongs to, and goes if that part is no longer heard.
      const clips = t.clips.flatMap((c): Clip[] => {
        const said = words.find((w) => w.to > c.start && w.from < clipEnd(c));
        const was = said && p.tracks.flatMap((x) => x.clips).find((x) => x.id === said.clipId), is = said && now.tracks.flatMap((x) => x.clips).find((x) => x.id === said.clipId);
        if (!was || !is) return [{ ...c, start: Math.max(0, moved(c.start)) }];
        const start = c.start + is.start - was.start, duration = Math.min(c.duration, clipEnd(is) + Math.round(p.fps * 0.2) - start);
        return start >= clipEnd(is) || duration < 1 ? [] : [{ ...c, start: Math.max(0, start), duration }];
      });
      if (JSON.stringify(clips) !== JSON.stringify(t.clips)) commands.push({ type: "setClips", trackId: t.id, clips, label: "Kept the captions in step with the voice" });
      continue;
    }
    // Music that ended with the video still does.
    const last = t.clips.at(-1), ending = clipEnd(main.clips.at(-1)!), end = clipEnd(get(main.clips.at(-1)!.id));
    if (last?.kind === "audio" && !t.locked && notes.get(last.assetId)?.sound?.bpm && clipEnd(last) === ending && end !== ending && end > last.start) {
      const command: Command = { type: "trimClip", clipId: last.id, edge: "end", to: end };
      now = applyCommand(now, command, assets); commands.push(command);
    }
    if (t.id === "main" || t.locked || !t.clips.length || t.clips.some((c) => "assetId" in c && notes.get(c.assetId)?.sound?.bpm)) continue;
    const clips = t.clips.map((c): Clip => ({ ...c, start: Math.max(0, moved(c.start)) }));
    // Two that would now touch: the earlier one gives way.
    clips.forEach((c, i) => { const next = clips[i + 1]; if (c.kind === "text" && next && clipEnd(c) > next.start && next.start > c.start) clips[i] = { ...c, duration: next.start - c.start, fadeOut: Math.min(c.fadeOut, Math.max(0, next.start - c.start - c.fadeIn)) }; });
    if (clips.some((c, i) => c.start !== t.clips[i]!.start || c.duration !== t.clips[i]!.duration)) {
      const command: Command = { type: "setClips", trackId: t.id, clips, label: `Kept "${t.name}" in step with the video` };
      now = applyCommand(now, command, assets); commands.push(command);
    }
  }
  return commands;
}

/** Lays one piece of music under the whole video, repeating it if it is too short. */
export function musicCommands(p: Project, asset: Asset): Command[] {
  const track = p.tracks.find((t) => t.id === "music") ?? p.tracks.find((t) => t.type === "audio");
  const total = Math.max(0, ...p.tracks.filter((t) => t.type === "video").flatMap((t) => t.clips.map(clipEnd)));
  if (!track) throw new EditError("Add an audio track first.");
  if (!total) throw new EditError("Add some video first, so the music knows how long to be.");
  const clips: Clip[] = [];
  for (let at = 0; at < total; at = clipEnd(clips.at(-1)!)) {
    const c = clipFromAsset(asset, at, p.fps), duration = Math.min(c.duration, total - at);
    clips.push({ ...c, duration, fadeOut: at + duration >= total ? Math.min(duration, p.fps * 2) : 0 } as Clip);
  }
  return [{ type: "setClips", trackId: track.id, clips, label: `Put "${asset.name}" under the whole video` }];
}

export const DUCKS = { light: 6, normal: 12, strong: 18 } as const;
const gain = (db: number) => 10 ** (db / 20);
const round = (n: number) => Math.round(n * 100) / 100;
const isMusic = (a?: Asset) => a?.kind === "audio" && (a.category === "music" || a.category === "other");

/** Stretches of timeline where someone talks, in frames; short pauses count as talking. */
export function talking(p: Project, notes: Notes): [number, number][] {
  const out: [number, number][] = [];
  for (const w of spokenWords(p, notes)) { const last = out.at(-1); if (last && w.from - last[1] < p.fps * 2) last[1] = Math.max(last[1], w.to); else out.push([w.from, w.to]); }
  return out;
}

/** Brings voices to one level, puts music underneath, and lowers it while someone talks. */
export function balanceCommands(p: Project, notes: Notes, assets: AssetMap, duck: keyof typeof DUCKS): Command[] {
  const spoken = new Set(spokenWords(p, notes).map((w) => w.clipId)), lufs = (c: AudioClip | VideoClip) => notes.get(c.assetId)?.sound?.lufs ?? null;
  const clips = p.tracks.filter((t) => !t.locked && isAudible(p, t)).flatMap((t) => t.clips).filter((c): c is AudioClip | VideoClip => "sourceIn" in c && c.volume > 0 && !c.locked);
  const voices = clips.filter((c) => spoken.has(c.id)), music = clips.filter((c) => c.kind === "audio" && !spoken.has(c.id) && isMusic(assets[c.assetId]));
  if (!voices.length && !music.length) throw new EditError("There is no voice or music on the timeline to balance.");
  // Volume can only be turned down, so the quietest voice sets the level, within reason.
  const heard = voices.map(lufs).filter((n) => n !== null), level = heard.length ? Math.max(-28, Math.min(-16, ...heard)) : -14;
  const to = (c: AudioClip | VideoClip, target: number) => { const l = lufs(c); return l === null ? c.volume : round(Math.max(0.02, Math.min(1, gain(target - l)))); };
  const low = round(gain(-DUCKS[duck])), talk = talking(p, notes), down = Math.round(p.fps * 0.3), up = Math.round(p.fps * 0.7);
  const patches = [
    ...voices.map((c) => ({ c, volume: to(c, level), volumePoints: c.volumePoints })),
    ...music.map((c) => {
      const at = (f: number) => Math.max(0, c.sourceIn + (f - c.start) * c.speed);
      const points = talk.filter(([a, b]) => b > c.start && a < clipEnd(c)).flatMap(([a, b]) => [{ at: at(a - down), level: 1 }, { at: at(a), level: low }, { at: at(b), level: low }, { at: at(b + up), level: 1 }]);
      // Where one rise would run into the next fall, stay low instead of jumping.
      const volumePoints = points.filter((x, i) => !(x.level === 1 && ((points[i + 1]?.level === 1 && points[i + 1]!.at <= x.at) || (points[i - 1]?.level === 1 && points[i - 1]!.at >= x.at))))
        // Speech right at the start: two points in one place, and the quiet one counts.
        .filter((x, i, l) => !l.some((y, k) => k !== i && y.at === x.at && (y.level < x.level || (y.level === x.level && k < i))));
      return { c, volume: to(c, talk.length ? level - 2 : level), volumePoints };
    }),
  ];
  const commands = patches.filter(({ c, volume, volumePoints }) => Math.abs(volume - c.volume) > 0.03 || JSON.stringify(volumePoints) !== JSON.stringify(c.volumePoints))
    .map(({ c, volume, volumePoints }): Command => ({ type: "updateClip", clipId: c.id, patch: { volume, volumePoints } }));
  if (!commands.length) throw new EditError("The sound is already balanced.");
  return commands;
}
