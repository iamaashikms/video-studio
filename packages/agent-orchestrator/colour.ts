/** The Colour agent's measuring step. It runs on this computer; no picture is sent anywhere. */
import { measureColour, measure } from "../media-engine/footage.ts";
import { isPicture, type Asset, type Project } from "../project-schema/index.ts";
import type { Footage } from "../project-schema/footage.ts";
import type { FootageStore } from "./footage.ts";
import { task, type Emit } from "./tasks.ts";

export async function measureColours(opts: { project: Project; assets: Asset[]; /** Files that aren't on the timeline, such as a reference. */ also?: string[]; store: FootageStore; signal: AbortSignal; emit: Emit }): Promise<Map<string, Footage>> {
  const { project, assets, store, signal, emit } = opts, notes = new Map<string, Footage>();
  const ids = new Set(opts.also ?? []); for (const id of project.tracks.flatMap((t) => t.clips.filter(isPicture).map((c) => c.assetId))) ids.add(id);
  for (const a of assets) { const f = await store.read(a.id); if (f) notes.set(a.id, f); }
  const todo = assets.filter((a) => ids.has(a.id) && a.status === "ready" && !notes.get(a.id)?.colour);
  if (todo.length) await task(emit, signal, "colour", "Colour", `Measuring light and colour in ${todo.length} file${todo.length > 1 ? "s" : ""}`, async () => {
    for (const a of todo) {
      const f = notes.get(a.id) ?? (await measure(store.dir, a, signal));
      notes.set(a.id, await store.add(f, { colour: await measureColour(store.dir, a, signal) }));
    }
    return [null, null];
  });
  return notes;
}
