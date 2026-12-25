/** Templates that come with the app, written as short lists of shots. */
import { LOOKS, TITLES, type LookId, type TitleId } from "../looks/presets.ts";
import { NO_EFFECTS, NO_GRADE, createProject, type Asset, type Clip, type Effects, type PictureClip, type Transition } from "../project-schema/index.ts";
import { MOVES } from "../project-schema/pose.ts";
import { clipFromAsset, newTextClip } from "../timeline-engine/index.ts";
import { toTemplate, type Template } from "./index.ts";

const FPS = 30;
type Shot = { seconds: number; move?: PictureClip["motion"]["type"]; amount?: number; speed?: number; cut?: Transition["type"]; keys?: keyof typeof MOVES; effects?: Partial<Effects>; volume?: number };
type Words = { text: string; from: number; seconds: number; style: TitleId; y?: number };

function make(id: string, name: string, hint: string, look: LookId, shots: Shot[], words: Words[], music: number, sounds: { from: number; seconds: number }[] = []): Template & { id: string } {
  const file = (kind: Asset["kind"], category: Asset["category"]) => ({ id: "slot", name: category, kind, category, duration: 600 }) as Asset;
  const p = createProject({ name, width: 1080, height: 1920, fps: FPS }), on = (track: string, clips: Clip[]) => { p.tracks.find((t) => t.id === track)!.clips = clips; };
  let at = 0, n = 0;
  const cid = () => `${id}-${++n}`;
  on("main", shots.map((s) => {
    const duration = Math.round(s.seconds * FPS), c = clipFromAsset(file("video", "footage"), at, FPS) as PictureClip;
    at += duration;
    return { ...c, id: cid(), name: "Shot", duration, speed: s.speed ?? 1, volume: s.volume ?? 1, grade: { ...NO_GRADE, ...LOOKS[look].grade }, effects: { ...NO_EFFECTS, ...LOOKS[look].effects, ...s.effects }, motion: { type: s.move ?? "none", amount: s.amount ?? 0.5 },
      transition: s.cut ? { type: s.cut, length: s.cut === "white" ? 8 : 16, direction: "left" } : null, keys: s.keys ? MOVES[s.keys]!.keys(duration, FPS) : [] } as Clip;
  }));
  on("titles", words.map((w) => ({ ...newTextClip(Math.round(w.from * FPS), FPS), ...TITLES[w.style].style, id: cid(), text: w.text, duration: Math.round(w.seconds * FPS), ...(w.y === undefined ? {} : { y: w.y }) })));
  on("music", [{ ...clipFromAsset(file("audio", "music"), 0, FPS), id: cid(), name: "Music", duration: at, volume: music, fadeOut: FPS } as Clip]);
  on("sfx", sounds.map((s) => ({ ...clipFromAsset(file("audio", "sfx"), Math.round(s.from * FPS), FPS), id: cid(), name: "Sound effect", duration: Math.round(s.seconds * FPS) }) as Clip));
  return { ...toTemplate(p, { slot: file("video", "footage") }, name, hint), id: `builtin-${id}`, slots: Object.fromEntries(p.tracks.flatMap((t) => t.clips.filter((c) => c.kind !== "text").map((c) => [c.id, { name: c.name, category: t.id === "music" ? "music" as const : t.id === "sfx" ? "sfx" as const : "footage" as const }]))) };
}

export const BUILT_IN: (Template & { id: string })[] = [
  make("dread", "Slow dread, one scare", "16 seconds. Long, creeping shots, then a sudden hit and black.", "cold-night",
    [{ seconds: 4, move: "push-in" }, { seconds: 3.5, move: "pan-left", cut: "fade" }, { seconds: 4, move: "push-in", amount: 0.8 }, { seconds: 1, keys: "punch" }, { seconds: 0.6, cut: "white", effects: { shake: 0.8, glitch: 0.6 } }, { seconds: 2.9, move: "pull-out", cut: "black", effects: { flicker: 0.5 } }],
    [{ text: "It was only supposed to be one night", from: 0.5, seconds: 3, style: "whisper" }, { text: "Then I heard it", from: 8, seconds: 2.5, style: "whisper" }], 0.6, [{ from: 12.5, seconds: 1.5 }]),
  make("tape", "Found on a tape", "14 seconds. Old camera look, rough cuts and a date on screen.", "found-footage",
    [{ seconds: 3 }, { seconds: 2, cut: "glitch" }, { seconds: 2.5 }, { seconds: 1.5, cut: "glitch", effects: { shake: 0.4 } }, { seconds: 2, effects: { shake: 0.5 } }, { seconds: 3, cut: "glitch", effects: { glitch: 0.5, vhs: 1 } }],
    [{ text: "REC  OCT 31  02:14", from: 0, seconds: 3, style: "plain", y: -0.33 }, { text: "They never found the camera's owner", from: 11, seconds: 3, style: "chapter" }], 0.35),
  make("quick", "Quick montage", "10 seconds. Short shots with energy, best with music that has a clear beat.", "natural",
    [{ seconds: 1.5, keys: "zoom-in" }, { seconds: 1 }, { seconds: 1, move: "pan-right" }, { seconds: 0.75 }, { seconds: 0.75 }, { seconds: 1, keys: "punch" }, { seconds: 1, move: "pan-left" }, { seconds: 1 }, { seconds: 2, move: "pull-out" }].map((s) => ({ ...s, volume: 0 }) as Shot),
    [{ text: "Your title", from: 0, seconds: 1.5, style: "opening" }], 1),
];
