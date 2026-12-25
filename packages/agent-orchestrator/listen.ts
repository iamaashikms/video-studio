/** The Audio agent: measures loudness and beat, and writes down speech. All of it on this computer. */
import { measureSound } from "../media-engine/footage.ts";
import { isAudible, type Asset, type Project } from "../project-schema/index.ts";
import type { Footage } from "../project-schema/footage.ts";
import { measure } from "../media-engine/footage.ts";
import type { FootageStore } from "./footage.ts";
import type { Transcriber } from "./provider.ts";
import { task, type Emit } from "./tasks.ts";

const used = (p: Project) => new Set(p.tracks.filter((t) => isAudible(p, t)).flatMap((t) => t.clips.flatMap((c) => ("sourceIn" in c && c.volume > 0 ? [c.assetId] : []))));
/** Files on the timeline that may contain someone talking. Music and effects aren't searched for words. */
export const mayTalk = (p: Project, assets: Asset[]) => { const ids = used(p); return assets.filter((a) => ids.has(a.id) && a.status === "ready" && a.hasAudio && (a.kind === "video" || a.category === "voiceover" || a.category === "other")); };

/** `language` other than "auto" listens again to files heard in a different language. */
export async function listen(opts: { transcriber: Transcriber; project: Project; assets: Asset[]; language: string; /** Off when only loudness and beat matter. */ words: boolean; /** Files to measure that aren't on the timeline, such as a reference. */ also?: string[]; store: FootageStore; signal: AbortSignal; emit: Emit }): Promise<Map<string, Footage>> {
  const { transcriber, project, assets, language, words, store, signal, emit } = opts, ids = new Set([...used(project), ...(opts.also ?? [])]), notes = new Map<string, Footage>();
  for (const a of assets) { const f = await store.read(a.id); if (f) notes.set(a.id, f); }
  const save = async (f: Footage, learned: Partial<Footage>) => { notes.set(f.assetId, await store.add(f, learned)); };
  const quiet = assets.filter((a) => ids.has(a.id) && a.status === "ready" && a.hasAudio && !notes.get(a.id)?.sound);
  if (quiet.length) await task(emit, signal, "sound", "Audio", `Measuring loudness and beat in ${quiet.length} file${quiet.length > 1 ? "s" : ""}`, async () => {
    for (const a of quiet) { const f = notes.get(a.id); if (f) await save(f, { sound: await measureSound(store.dir, a, signal) }); else { const m = await measure(store.dir, a, signal); await save(m, { sound: m.sound }); } }
    return [null, null];
  });
  // One at a time: speech recognition already uses several processor cores.
  for (const a of words ? mayTalk(project, assets) : []) {
    const f = notes.get(a.id)!;
    if (f.speech && (language === "auto" || f.speech.language === language)) continue;
    await task(emit, signal, `speech-${a.id}`, "Captions", `Listening to ${a.name}`, async () => {
      const heard = await transcriber.transcribe(store.dir, a, language, signal);
      await save(f, { speech: { by: transcriber.name, ...heard } });
      return [null, heard.words.length ? `Heard ${heard.words.length} words` : "No speech"];
    });
  }
  return notes;
}
