/** The Quality Control agent. It uses fixed rules, not an AI, so it costs nothing and never guesses. */
import { before } from "../looks/commands.ts";
import { CAPTIONS, clipEnd, isAudible, isPicture, projectDuration, volumeAt, type Asset, type Clip, type PictureClip, type Project, type TextClip } from "../project-schema/index.ts";
import { poseAt } from "../project-schema/pose.ts";
import type { Command } from "../timeline-engine/index.ts";
import type { Measured } from "./finish.ts";
import { outputSize, sameShape, shapedFor, type ExportProfile } from "./profiles.ts";

/** "problem" would spoil the video, "check" may be meant that way, "note" is only good to know. */
export type Finding = { id: string; level: "problem" | "check" | "note"; text: string; at: number | null; clipId: string | null; fix: { label: string; commands: Command[] } | null };
/** Width of one line of text in pixels, at the given size. */
export type MeasureText = (line: string, c: TextClip) => number;
const roughly: MeasureText = (line, c) => line.length * c.size * (0.55 + c.spacing);

/** The part of the frame that apps don't cover with their own buttons, as fractions. */
export const safeArea = (p: { width: number; height: number }) => p.height > p.width * 1.4 ? { top: 0.12, bottom: 0.2, left: 0.06, right: 0.12 } : { top: 0.05, bottom: 0.05, left: 0.05, right: 0.05 };

type Box = { left: number; right: number; top: number; bottom: number };
/** Distance of the text from each edge. Moving text counts where it is best seen, because flying in and out is meant. */
function textBox(c: TextClip, p: Project, measure: MeasureText): Box {
  if (c.keys.length) {
    const at = [0, Math.floor(c.duration / 2), c.duration - 1, ...c.keys.map((k) => k.at).filter((f) => f >= 0 && f < c.duration)];
    const boxes = at.map((f) => textBox({ ...c, ...poseAt(c, f), keys: [] }, p, measure)), worst = (b: Box) => Math.min(b.left, b.right, b.top, b.bottom);
    return boxes.reduce((a, b) => (worst(b) > worst(a) ? b : a));
  }
  const unit = Math.min(p.width, p.height) / 1080, most = p.width * 0.9;
  let lines = 0, widest = 0;
  for (const line of c.text.split("\n")) { const w = measure(line, c) * unit; const longest = Math.max(0, ...line.split(/\s+/).map((x) => measure(x, c) * unit)); lines += Math.max(1, Math.ceil(w / most)); widest = Math.max(widest, Math.min(w, most), Math.min(longest, most)); }
  const w = widest * c.scale, h = lines * c.size * unit * (c.background ? 1.4 : 1.15) * c.scale, a = (c.rotation * Math.PI) / 180;
  const bw = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a)), bh = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a));
  const x = p.width * (0.5 + c.x), y = p.height * (0.5 + c.y);
  return { left: (x - bw / 2) / p.width, right: 1 - (x + bw / 2) / p.width, top: (y - bh / 2) / p.height, bottom: 1 - (y + bh / 2) / p.height };
}

/** Moves, and if needed shrinks, text that apps would cover or cut off in this shape. Captions are treated as one. */
export function fitText(p: Project, measure: MeasureText = roughly): { clipId: string; patch: { x: number; y: number; scale: number } }[] {
  const safe = safeArea(p), round = (n: number) => Math.round(n * 1000) / 1000;
  return p.tracks.filter((t) => t.type === "text").flatMap((t) => {
    const clips = (t.clips as TextClip[]).filter((c) => !c.locked && c.opacity > 0), boxes = clips.map((c) => ({ c, b: textBox(c, p, measure) }));
    const all = t.id === CAPTIONS && boxes.length ? [{ c: boxes[0]!.c, b: { left: Math.min(...boxes.map((x) => x.b.left)), right: Math.min(...boxes.map((x) => x.b.right)), top: Math.min(...boxes.map((x) => x.b.top)), bottom: Math.min(...boxes.map((x) => x.b.bottom)) } }] : boxes;
    return all.flatMap(({ c, b }) => {
      if (b.left >= safe.left - 0.01 && b.right >= safe.right - 0.01 && b.top >= safe.top && b.bottom >= safe.bottom) return [];
      const k = Math.max(0.6, Math.min(1, (1 - safe.left - safe.right) / (1 - b.left - b.right), (1 - safe.top - safe.bottom) / (1 - b.top - b.bottom)));
      /** Where the middle can go so that both edges stay inside. */
      const place = (from: number, to: number, a: number, z: number) => { const half = ((1 - from - to) * k) / 2, mid = (from + 1 - to) / 2; return Math.max(a + half, Math.min(1 - z - half, mid)) - mid; };
      return [{ clipId: c.id, patch: { x: round(c.x + place(b.left, b.right, safe.left, safe.right)), y: round(c.y + place(b.top, b.bottom, safe.top, safe.bottom)), scale: round(c.scale * k) } }];
    });
  });
}

/** Stretches of time without anything from `clips`. */
function gaps(clips: Clip[], end: number) {
  const out: { from: number; to: number }[] = [];
  let at = 0;
  for (const c of [...clips].sort((a, b) => a.start - b.start)) { if (c.start > at) out.push({ from: at, to: c.start }); at = Math.max(at, clipEnd(c)); }
  if (end > at) out.push({ from: at, to: end });
  return out;
}
const some = (n: number, one: string, more: string) => (n === 1 ? `1 ${one}` : `${n} ${more}`);

export function checkProject(project: Project, assets: Asset[], profile: ExportProfile, measure: MeasureText = roughly): Finding[] {
  const p = shapedFor(project, profile), byId = new Map(assets.map((a) => [a.id, a])), out: Finding[] = [], fps = p.fps, end = projectDuration(p);
  const s = (f: number) => `${(f / fps).toFixed(1)}s`;
  const add = (id: string, level: Finding["level"], text: string, at: number | null = null, clipId: string | null = null, fix: Finding["fix"] = null) => out.push({ id, level, text, at, clipId, fix });
  const shown = p.tracks.filter((t) => !t.hidden), pictures = shown.flatMap((t) => t.clips.filter(isPicture)), texts = shown.flatMap((t) => t.clips.filter((c): c is TextClip => c.kind === "text" && c.opacity > 0));
  const sounds = p.tracks.filter((t) => isAudible(p, t) && t.volume > 0).flatMap((t) => t.clips.filter((c) => c.kind === "audio").map((clip) => ({ clip, track: t })));

  // Empty picture. Words on black are a normal title card.
  const pictureEnd = Math.max(0, ...pictures.map(clipEnd), ...texts.map(clipEnd));
  for (const g of gaps([...pictures.filter((c) => c.opacity > 0), ...texts], end)) {
    if (g.to - g.from < 2) continue;
    if (g.to === end && g.from >= pictureEnd && pictureEnd > 0) {
      const long = p.tracks.filter((t) => !t.locked).flatMap((t) => t.clips).filter((c) => !c.locked && clipEnd(c) > pictureEnd && c.start < pictureEnd);
      const all = p.tracks.flatMap((t) => t.clips).filter((c) => clipEnd(c) > pictureEnd);
      add("tail", "problem", `The picture ends at ${s(pictureEnd)}, but sound goes on until ${s(end)} over black.`, pictureEnd, null,
        long.length === all.length ? { label: "End the sound with the picture", commands: long.flatMap((c): Command[] => [{ type: "trimClip", clipId: c.id, edge: "end", to: pictureEnd }, { type: "updateClip", clipId: c.id, patch: { fadeOut: Math.min(fps, Math.floor((pictureEnd - c.start) / 2)) } }]) } : null);
    } else add(`gap-${g.from}`, "check", `Nothing is on screen from ${s(g.from)} to ${s(g.to)}, so it will be black.`, g.from);
  }

  // Text that is cut off or covered.
  const safe = safeArea(outputSize(project, profile)), inset = !sameShape(project, profile.shape) && profile.fit !== "fill";
  const captions = p.tracks.find((t) => t.id === CAPTIONS)?.clips ?? [];
  const cut: TextClip[] = [], covered: TextClip[] = [];
  for (const c of texts) {
    const b = textBox(c, p, measure);
    if (Math.min(b.left, b.right, b.top, b.bottom) < -0.005) cut.push(c);
    else if (!inset && (b.left < safe.left - 0.01 || b.right < safe.right - 0.01 || b.top < safe.top || b.bottom < safe.bottom)) covered.push(c);
  }
  const name = (l: TextClip[]) => { const quote = `"${l[0]!.text.replace(/\s+/g, " ").slice(0, 40)}"`; return l.length === 1 ? quote : `${quote} and ${some(l.length - 1, "other text", "other texts")}`; };
  if (cut.length) add("text-cut", "problem", `${name(cut)} ${cut.length > 1 ? "run" : "runs"} off the edge of the picture.`, cut[0]!.start, cut[0]!.id);
  if (covered.length) add("text-safe", "check", `${name(covered)} may be hidden behind the app's buttons or name.`, covered[0]!.start, covered[0]!.id);

  // Captions.
  const said = captions.filter((c): c is TextClip => c.kind === "text" && !p.tracks.find((t) => t.id === CAPTIONS)!.hidden);
  const rushed = said.filter((c) => c.duration < fps * 0.35 || c.text.replace(/\s/g, "").length / (c.duration / fps) > 28);
  if (rushed.length) add("captions-fast", "check", `${some(rushed.length, "caption passes", "captions pass")} too quickly to read, first at ${s(rushed[0]!.start)}.`, rushed[0]!.start, rushed[0]!.id);
  const wrong = said.filter((c) => c.words?.some((w, i) => w.from > c.duration || (i > 0 && w.from < c.words![i - 1]!.from)));
  if (wrong.length) add("captions-time", "check", `${some(wrong.length, "caption has", "captions have")} words that light up at the wrong time.`, wrong[0]!.start, wrong[0]!.id);

  // Sound that is chopped off.
  for (const { clip: c, track } of sounds) {
    const a = byId.get(c.assetId);
    if (!a?.duration || c.fadeOut >= 3 || c.duration < fps * 1.5 || volumeAt(c, c.duration) < 0.05) continue;
    const left = a.duration - (c.sourceIn + c.duration * c.speed) / fps;
    const goesOn = track.clips.some((n) => n.kind === "audio" && n.id !== c.id && Math.abs(n.start - clipEnd(c)) < 3);
    if (left > 0.3 && !goesOn) add(`stop-${c.id}`, "check", `"${c.name}" stops suddenly at ${s(clipEnd(c))}.`, Math.max(0, clipEnd(c) - fps), c.id, track.locked || c.locked ? null : { label: "Fade it out", commands: [{ type: "updateClip", clipId: c.id, patch: { fadeOut: Math.min(fps, Math.floor(c.duration / 2)) } }] });
  }

  // Transitions that have to hold a still picture because the footage ran out.
  for (const t of shown) for (const c of t.clips) {
    if (!isPicture(c) || !c.transition) continue;
    const last = before(t.clips, c), a = last && byId.get(last.assetId);
    if (last?.kind !== "video" || !a?.duration) continue;
    const spare = Math.floor((a.duration * fps - last.sourceIn) / last.speed) - last.duration, frozen = c.transition.length - Math.max(0, spare);
    if (frozen > fps * 0.4) add(`hold-${c.id}`, "note", `"${last.name}" stands still for ${s(frozen)} during the transition at ${s(c.start)}, because its footage has ended.`, c.start, c.id);
  }

  // Shape and sharpness.
  const size = outputSize(project, profile), k = size.width / p.width;
  const shapes = pictures.flatMap((c) => { const a = byId.get(c.assetId); return a?.width && a.height ? [{ c, a, clip: a.width / a.height, frame: p.width / p.height }] : []; });
  const barred = shapes.filter((x) => x.c.fit === "contain" && x.c.scale <= 1.01 && Math.abs(x.clip / x.frame - 1) > 0.03 && p.tracks.find((t) => t.id === "main")?.clips.includes(x.c));
  if (barred.length) add("bars", "note", `${some(barred.length, "clip has", "clips have")} black bars, because the whole picture is shown.`, barred[0]!.c.start, barred[0]!.c.id);
  const cropped = shapes.filter((x) => x.c.fit === "cover" && Math.min(x.clip / x.frame, x.frame / x.clip) < 0.45);
  if (cropped.length) add("crop", sameShape(project, profile.shape) ? "note" : "check", `Only the middle ${Math.round(Math.min(...cropped.map((x) => Math.min(x.clip / x.frame, x.frame / x.clip))) * 100)}% of ${some(cropped.length, "clip fits", "clips fits")} in this shape. The rest is cut off.`, cropped[0]!.c.start, cropped[0]!.c.id);
  const enlarged = (x: (typeof shapes)[number]) => { const kx = (p.width * k) / x.a.width!, ky = (p.height * k) / x.a.height!; return (x.c.fit === "cover" ? Math.max(kx, ky) : Math.min(kx, ky)) * x.c.scale * Math.max(1, ...x.c.keys.map((k) => k.scale)); };
  const soft = shapes.filter((x) => enlarged(x) > 1.9);
  if (profile.size === 2160 && shapes.length && shapes.every((x) => enlarged(x) > 1.4)) add("uhd", "note", "None of your clips are sharp enough for 4K, so it will only make the file bigger.");
  else if (soft.length) add("soft", "note", `${some(soft.length, "clip is", "clips are")} enlarged a lot and will look soft.`, soft[0]!.c.start, soft[0]!.c.id);

  const hidden = p.tracks.filter((t) => t.hidden && t.clips.some((c) => c.kind !== "audio")), silent = p.tracks.filter((t) => !isAudible(p, t) && t.clips.some((c) => "volume" in c && byId.get(c.assetId)?.hasAudio));
  if (hidden.length) add("hidden", "note", `Hidden, so not in the video: ${hidden.map((t) => t.name).join(", ")}.`);
  if (silent.length) add("muted", "note", `Muted, so not heard: ${silent.map((t) => t.name).join(", ")}.`);
  const rank = { problem: 0, check: 1, note: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

/** Looks at the finished file itself. */
export function checkFile(project: Project, m: Measured, profile: ExportProfile, expectsSound: boolean): Finding[] {
  const out: Finding[] = [], fps = project.fps, end = projectDuration(project);
  const add = (id: string, level: Finding["level"], text: string, at: number | null = null) => out.push({ id, level, text, at, clipId: null, fix: null });
  const shown = project.tracks.filter((t) => !t.hidden), clips = shown.flatMap((t) => t.clips).filter((c) => c.kind !== "audio");
  // Fades, "through black" and empty stretches are black on purpose or already reported.
  const meant = [...gaps(clips, end), ...clips.flatMap((c) => [{ from: c.start, to: c.start + c.fadeIn }, { from: clipEnd(c) - c.fadeOut, to: clipEnd(c) }, ...(isPicture(c) && c.transition?.type === "black" ? [{ from: c.start, to: c.start + c.transition.length }] : [])])].filter((x) => x.to > x.from);
  const dark = m.black.map((b) => ({ from: Math.round(b.from * fps), to: Math.round(b.to * fps) })).filter((b) => !meant.some((x) => x.from < b.to && x.to > b.from));
  if (dark.length) add("black", "check", `The picture is completely black from ${(dark[0]!.from / fps).toFixed(1)}s to ${(dark[0]!.to / fps).toFixed(1)}s${dark.length > 1 ? `, and ${some(dark.length - 1, "more time", "more times")}` : ""}.`, dark[0]!.from);
  if (expectsSound && m.lufs === null) add("silent", "problem", "The finished video has no sound, although there is sound on the timeline.");
  if (m.peak !== null && m.peak > 0) add("clipping", "check", `The loudest moment is ${m.peak.toFixed(1)} dB over the limit and may crackle. Turn a track down, or use "Even out the loudness".`);
  if (!profile.loud && m.lufs !== null && m.lufs < -19) add("quiet", "note", `The sound is quieter than most videos online (${m.lufs.toFixed(0)} LUFS; ${-14} is usual). "Even out the loudness" fixes that.`);
  return out;
}
