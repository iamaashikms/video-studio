/** Saved versions of a project: ones the user named, and automatic ones made before big changes and every so often. */
import { mkdir, readdir, rm, writeFile, rename } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { exists, readJson } from "../../../packages/media-engine/index.ts";
import { loadProject, newId, projectDuration, type Project } from "../../../packages/project-schema/index.ts";
import { HttpError, inTurn, projectDir } from "./store.ts";

const Version = z.object({ id: z.string(), at: z.string(), /** Null for automatic ones. */ name: z.string().nullable(), reason: z.string(), hash: z.string(), project: z.unknown() });
type Version = z.infer<typeof Version>;
export type VersionInfo = { id: string; at: string; name: string | null; reason: string; seconds: number; clips: number };
const KEEP_AUTOMATIC = 40, EVERY = 10 * 60_000;

const dir = (id: string) => path.join(projectDir(id), "versions");
const file = (id: string, version: string) => {
  if (!/^version-[a-z0-9]+$/.test(version)) throw new HttpError(404, "That version doesn't exist.");
  return path.join(dir(id), `${version}.json`);
};
/** What makes two versions the same: the video itself, not when it was saved. */
const content = (p: Project) => createHash("sha256").update(JSON.stringify([p.tracks, p.shapes, p.width, p.height, p.brief])).digest("hex").slice(0, 32);
const clipCount = (p: Project) => p.tracks.reduce((n, t) => n + t.clips.length, 0);

/** Kept in memory after the first look, so saving stays quick. */
const known = new Map<string, Map<string, VersionInfo & { hash: string }>>();
const info = (v: Version, p: Project) => ({ id: v.id, at: v.at, name: v.name, reason: v.reason, hash: v.hash, seconds: projectDuration(p) / p.fps, clips: clipCount(p) });
async function index(id: string) {
  const have = known.get(id);
  if (have) return have;
  const all = new Map<string, VersionInfo & { hash: string }>();
  if (await exists(dir(id))) for (const f of await readdir(dir(id))) {
    if (!f.endsWith(".json")) continue;
    try { const v = Version.parse(await readJson(path.join(dir(id), f))); all.set(v.id, info(v, loadProject(v.project))); } catch (e) { console.warn(`Skipping the unreadable version ${f}: ${(e as Error).message}`); }
  }
  known.set(id, all);
  return all;
}
const newest = (all: Iterable<VersionInfo & { hash: string }>) => [...all].sort((a, b) => b.at.localeCompare(a.at));
const shown = (all: Map<string, VersionInfo & { hash: string }>): VersionInfo[] => newest(all.values()).map(({ hash: _h, ...v }) => v);

const write = async (id: string, v: Version) => { const f = file(id, v.id); await mkdir(dir(id), { recursive: true }); await writeFile(`${f}.tmp`, JSON.stringify(v)); await rename(`${f}.tmp`, f); };
const turn = <T>(id: string, job: () => Promise<T>) => inTurn(`${id}/versions`, job);

export const listVersions = (id: string) => turn(id, async () => shown(await index(id)));
export const readVersion = async (id: string, version: string): Promise<Project> => {
  if (!(await exists(file(id, version)))) throw new HttpError(404, "That version doesn't exist.");
  return loadProject(Version.parse(await readJson(file(id, version))).project);
};

/** Saves the video as it is. The edit history stays with the project, so versions are small. */
export const saveVersion = (id: string, project: Project, name: string | null, reason: string) => turn(id, async () => {
  const all = await index(id), hash = content(project), last = newest(all.values())[0];
  // Nothing new to keep, unless the user wants a name for it.
  if (name === null && (!clipCount(project) || last?.hash === hash)) return shown(all);
  const v: Version = { id: newId("version"), at: new Date().toISOString(), name, reason, hash, project: { ...project, editLog: [] } };
  await write(id, v);
  all.set(v.id, info(v, project));
  // Only automatic ones make room; named ones stay until the user removes them.
  for (const old of newest(all.values()).filter((x) => x.name === null).slice(KEEP_AUTOMATIC)) { await rm(file(id, old.id), { force: true }); all.delete(old.id); }
  return shown(all);
});
export const nameVersion = (id: string, version: string, name: string) => turn(id, async () => {
  const all = await index(id), old = all.get(version);
  if (!old) throw new HttpError(404, "That version doesn't exist.");
  await write(id, { ...Version.parse(await readJson(file(id, version))), name });
  all.set(version, { ...old, name });
  return shown(all);
});
export const deleteVersion = (id: string, version: string) => turn(id, async () => {
  const all = await index(id);
  await rm(file(id, version), { force: true }); all.delete(version);
  return shown(all);
});

const checked = new Map<string, number>();
/** Called with what is about to be replaced on disk. At most one every ten minutes of editing. */
export async function keepNowAndThen(before: Project) {
  const last = checked.get(before.id) ?? Date.parse(newest((await turn(before.id, () => index(before.id))).values())[0]?.at ?? before.createdAt);
  if (Date.now() - last < EVERY) return void checked.set(before.id, last);
  checked.set(before.id, Date.now());
  await saveVersion(before.id, before, null, "While you were editing");
}
