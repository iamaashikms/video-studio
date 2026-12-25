/** Projects on disk. Each project is one folder that can be copied or backed up. */
import { copyFile, mkdir, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { ExportProfile } from "../../../packages/export/profiles.ts";
import { parseCube } from "../../../packages/looks/cube.ts";
import { Asset, TextStyleSchema, createProject, loadProject, projectDuration, newId, type Project } from "../../../packages/project-schema/index.ts";
import { Footage, Storyboard } from "../../../packages/project-schema/footage.ts";
import { measure } from "../../../packages/media-engine/footage.ts";
import type { FootageStore } from "../../../packages/agent-orchestrator/footage.ts";
import { Template } from "../../../packages/templates/index.ts";
import { keepNowAndThen } from "./versions.ts";
import { analyse, exists, isPrepared, readJson } from "../../../packages/media-engine/index.ts";

export const ROOT = process.env.VIDEO_STUDIO_STORAGE ?? path.join(import.meta.dirname, "../../../storage");
const PROJECTS = path.join(ROOT, "projects");

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function projectDir(id: string) {
  if (!/^project-[a-z0-9]+$/.test(id)) throw new HttpError(404, "Project not found.");
  return path.join(PROJECTS, id);
}

/** Runs jobs for the same key one after another. */
const queues = new Map<string, Promise<unknown>>();
export function inTurn<T>(key: string, job: () => Promise<T>): Promise<T> {
  const result = (queues.get(key) ?? Promise.resolve()).then(job, job);
  queues.set(key, result.catch(() => {}));
  return result;
}

async function writeJson(file: string, data: unknown) {
  if (await exists(file)) await copyFile(file, `${file}.backup`);
  await writeFile(`${file}.tmp`, JSON.stringify(data, null, 1));
  await rename(`${file}.tmp`, file);
}
async function readWithBackup<T>(file: string, parse: (raw: unknown) => T): Promise<T> {
  try {
    return parse(await readJson(file));
  } catch (e) {
    if (!(await exists(`${file}.backup`))) throw e;
    console.warn(`Reading the backup of ${path.basename(file)}: ${(e as Error).message}`);
    return parse(await readJson(`${file}.backup`));
  }
}

export async function readProject(id: string): Promise<Project> {
  const file = path.join(projectDir(id), "project.json");
  if (!(await exists(file)) && !(await exists(`${file}.backup`))) throw new HttpError(404, "Project not found.");
  return readWithBackup(file, loadProject);
}
export async function readAssets(id: string): Promise<Asset[]> {
  const file = path.join(projectDir(id), "media.json");
  return (await exists(file)) ? readWithBackup(file, (r) => z.array(Asset).parse(r)) : [];
}

export async function newProject(input: { name: string; brief?: string; width: number; height: number }) {
  const project = createProject(input);
  for (const d of ["media", "cache", "exports"]) await mkdir(path.join(projectDir(project.id), d), { recursive: true });
  await writeJson(path.join(projectDir(project.id), "project.json"), project);
  return project;
}

export const saveProject = (id: string, raw: unknown) => inTurn(id, async () => {
  const project = loadProject(raw);
  if (project.id !== id) throw new HttpError(400, "Wrong project.");
  const current = await readProject(id);
  if (current.revision !== project.revision) throw new HttpError(409, "This project was changed in another window. Reload to get the latest version.");
  await keepNowAndThen(current).catch((e) => console.error("Could not keep an automatic version:", e));
  const saved = { ...project, revision: current.revision + 1, updatedAt: new Date().toISOString() };
  await writeJson(path.join(projectDir(id), "project.json"), saved);
  return { revision: saved.revision, updatedAt: saved.updatedAt };
});

export const editAssets = (id: string, fn: (assets: Asset[]) => Asset[]) => inTurn(`${id}/media`, async () => {
  const next = z.array(Asset).parse(fn(await readAssets(id)));
  await writeJson(path.join(projectDir(id), "media.json"), next);
  return next;
});

export async function listProjects() {
  await mkdir(PROJECTS, { recursive: true });
  const all = await Promise.all((await readdir(PROJECTS)).filter((d) => d.startsWith("project-")).map(async (id) => {
    try {
      const [p, assets] = [await readProject(id), await readAssets(id)];
      const cover = p.tracks.filter((t) => t.type === "video").flatMap((t) => t.clips).find((c) => c.kind === "video" || c.kind === "image");
      const coverAsset = cover && "assetId" in cover ? cover.assetId : assets.find((a) => a.kind !== "audio" && a.status === "ready")?.id;
      return { id, name: p.name, updatedAt: p.updatedAt, width: p.width, height: p.height, seconds: projectDuration(p) / p.fps, cover: coverAsset ?? null, problem: null };
    } catch (e) {
      return { id, name: id, updatedAt: "", width: 1080, height: 1920, seconds: 0, cover: null, problem: (e as Error).message };
    }
  }));
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** What is known about each file. Kept outside the cache: looking again would cost the user. */
export function footageStore(id: string): FootageStore {
  const dir = projectDir(id), file = (asset: string) => path.join(dir, "footage", `${asset}.json`);
  const read = async (asset: string) => {
    if (!(await exists(file(asset)))) return null;
    try { return Footage.parse(await readJson(file(asset))); } catch (e) { console.warn(`Ignoring unreadable notes about ${asset}: ${(e as Error).message}`); return null; }
  };
  const put = async (f: Footage) => { await mkdir(path.join(dir, "footage"), { recursive: true }); await writeJson(file(f.assetId), f); };
  return {
    dir, read,
    write: (f) => inTurn(`${id}/footage`, () => put(f)),
    add: (f, learned) => inTurn(`${id}/footage`, async () => { const next = { ...((await read(f.assetId)) ?? f), ...learned }; await put(next); return next; }),
  };
}
export async function readFootage(id: string): Promise<Footage[]> {
  const store = footageStore(id);
  return (await Promise.all((await readAssets(id)).map((a) => store.read(a.id)))).filter((f) => f !== null);
}
export async function readStoryboard(id: string): Promise<Storyboard | null> {
  const file = path.join(projectDir(id), "storyboard.json");
  return (await exists(file)) ? readWithBackup(file, (r) => Storyboard.nullable().parse(r)) : null;
}
export const saveStoryboard = (id: string, board: Storyboard | null) => inTurn(`${id}/storyboard`, async () => { await readProject(id); await writeJson(path.join(projectDir(id), "storyboard.json"), board); });

const LutList = z.array(z.strictObject({ id: z.string().regex(/^lut-[a-z0-9]+$/), name: z.string() }));
const lutDir = (id: string) => path.join(projectDir(id), "luts");
export async function readLuts(id: string) {
  const file = path.join(lutDir(id), "list.json");
  return (await exists(file)) ? LutList.parse(await readJson(file)) : [];
}
export async function lutFile(id: string, lut: string) {
  if (!(await readLuts(id)).some((l) => l.id === lut)) throw new HttpError(404, "That LUT is not in this project.");
  return path.join(lutDir(id), `${lut}.cube`);
}
export const addLut = (id: string, name: string, text: string) => inTurn(`${id}/luts`, async () => {
  await readProject(id);
  try { parseCube(text); } catch (e) { throw new HttpError(400, (e as Error).message); }
  const lut = { id: newId("lut"), name: name.replace(/\.cube$/i, "").slice(0, 120) || "LUT" };
  await mkdir(lutDir(id), { recursive: true });
  await writeFile(path.join(lutDir(id), `${lut.id}.cube`), text);
  await writeJson(path.join(lutDir(id), "list.json"), [...(await readLuts(id)), lut]);
  return lut;
});

/** Which AI to use, for all videos. No keys are kept here. */
const AiChoice = z.strictObject({ provider: z.string().max(40), model: z.string().max(300).nullable() });
const aiFile = path.join(ROOT, "ai.json");
export const readAiChoice = async () => ((await exists(aiFile)) ? AiChoice.parse(await readJson(aiFile)) : null);
export const saveAiChoice = (raw: unknown) => inTurn("ai", async () => { const c = AiChoice.parse(raw); await mkdir(ROOT, { recursive: true }); await writeJson(aiFile, c); return c; });

/** Things the user saved for all their videos. */
function savedList<T extends z.ZodType>(name: string, prefix: string, item: T) {
  const file = path.join(ROOT, `${name}.json`), all = z.array(z.looseObject({ id: z.string() }));
  const strip = (x: any) => { const { id, ...rest } = x; return { id: id as string, ...(item.parse(rest) as object) } as { id: string } & z.infer<T>; };
  const read = async () => ((await exists(file)) ? all.parse(await readJson(file)).map(strip) : []);
  return {
    read,
    add: (raw: unknown) => inTurn(name, async () => { const next = [...(await read()), strip({ ...(raw as object), id: newId(prefix) })]; await writeJson(file, next); return next; }),
    remove: (id: string) => inTurn(name, async () => { const next = (await read()).filter((x) => x.id !== id); await writeJson(file, next); return next; }),
  };
}
export const { read: readStyles, add: addStyle, remove: removeStyle } = savedList("text-styles", "style", z.strictObject({ name: z.string().trim().min(1).max(60), style: TextStyleSchema }));
export const { read: readPresets, add: addPreset, remove: removePreset } = savedList("export-presets", "preset", z.strictObject({ profile: ExportProfile }));

export const { read: readTemplates, add: addTemplate, remove: removeTemplate } = savedList("templates", "template", Template);

/** Prepares one file at a time so the computer stays responsive. */
export const prepareAsset = (projectId: string, assetId: string) => inTurn("prepare", async () => {
  const asset = (await readAssets(projectId)).find((a) => a.id === assetId);
  if (!asset) return;
  let result: Partial<Asset>;
  try {
    result = { ...(await analyse(projectDir(projectId), asset)), status: "ready", error: null };
    const ready = { ...asset, ...result }, store = footageStore(projectId);
    // Useful but not essential, so a problem here doesn't make the file unusable.
    if (!(await store.read(assetId))) await measure(store.dir, ready).then(store.write).catch((e) => console.error(`Could not measure ${asset.name}:`, e));
  } catch (e) {
    console.error(`Could not prepare ${asset.name}:`, e);
    result = { status: "failed", error: (e as Error).message.slice(0, 300) };
  }
  await editAssets(projectId, (l) => l.map((a) => (a.id === assetId ? { ...a, ...result } : a)));
});

/** Remakes prepared files that have gone missing, such as after clearing the cache. The player would keep asking for them forever. */
export async function remakeMissing(projectId: string) {
  const dir = projectDir(projectId), gone = new Set<string>(), mine: string[] = [];
  for (const a of await readAssets(projectId)) if (a.status === "ready" && !(await isPrepared(dir, a))) gone.add(a.id);
  if (!gone.size) return;
  await editAssets(projectId, (l) => l.map((a) => { if (!gone.has(a.id) || a.status !== "ready") return a; mine.push(a.id); return { ...a, status: "processing" as const }; }));
  for (const id of mine) void prepareAsset(projectId, id);
}

/** Picks up files that were still being prepared when the app was closed. */
export async function resumePreparing() {
  for (const p of await listProjects()) {
    if (p.problem) continue;
    for (const a of await readAssets(p.id)) if (a.status === "processing") void prepareAsset(p.id, a.id);
  }
}
