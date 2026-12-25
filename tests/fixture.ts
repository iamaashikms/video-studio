/** A small sample project that many tests start from. */
import { createProject, type Asset, type Project } from "../packages/project-schema/index.ts";
import { applyCommand, clipFromAsset, newTextClip, type Command } from "../packages/timeline-engine/index.ts";

const asset = (id: string, kind: Asset["kind"], category: Asset["category"], duration: number): Asset => ({
  id, name: `${id}.${kind === "video" ? "mp4" : "mp3"}`, kind, category, file: id, size: 1, hash: id, addedAt: "", removed: false, status: "ready", error: null,
  duration, width: 1080, height: 1920, fps: 30, codec: "h264", hdr: false, hasAudio: true, needsMaster: false, thumbs: null,
});
export const assets = [asset("hallway", "video", "footage", 6), asset("window", "video", "footage", 5), asset("door", "video", "footage", 4), asset("drone", "audio", "music", 20), asset("slam", "audio", "sfx", 1)];
export const assetMap = Object.fromEntries(assets.map((a) => [a.id, a]));

/** hallway 0-6, window 6-11, door 11-14 (1s unused at the end); drone 0-20; title 1-4 */
export function sample(): Project {
  const add = (id: string, trackId: string, start: number): Command => ({ type: "addClip", trackId, clip: { ...clipFromAsset(assetMap[id]!, start, 30), id: `c-${id}` } });
  return ([
    add("hallway", "main", 0), add("window", "main", 180), add("door", "main", 330), add("drone", "music", 0),
    { type: "trimClip", clipId: "c-door", edge: "end", to: 420 },
    { type: "addClip", trackId: "titles", clip: { ...newTextClip(30, 30), id: "c-title", text: "Don't open it" } },
  ] as Command[]).reduce((p, c) => applyCommand(p, c, assetMap), createProject({ name: "The hallway", width: 1080, height: 1920 }));
}
export const clipOf = (p: Project, id: string) => p.tracks.flatMap((t) => t.clips).find((c) => c.id === id) as any;
export const order = (p: Project, track = "main") => p.tracks.find((t) => t.id === track)!.clips.map((c) => c.id.replace("c-", ""));
