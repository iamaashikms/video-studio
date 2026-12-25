/** The local server: every address the interface talks to. Listed in docs/api.md. The work itself lives in packages/ and in the files next to this one. */
import express, { type NextFunction, type Request, type Response } from "express";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { CATEGORIES, newId, type Asset } from "../../../packages/project-schema/index.ts";
import { cacheFile } from "../../../packages/media-engine/index.ts";
import { reveal } from "../../../packages/media-engine/platform.ts";
import { PlanRequest, direct, type PlanResult } from "../../../packages/agent-orchestrator/director.ts";
import { measureColours } from "../../../packages/agent-orchestrator/colour.ts";
import { ExportProfile } from "../../../packages/export/profiles.ts";
import { listen } from "../../../packages/agent-orchestrator/listen.ts";
import { whisper } from "../../../packages/media-engine/speech.ts";
import { study } from "../../../packages/agent-orchestrator/footage.ts";
import type { TaskEvent } from "../../../packages/agent-orchestrator/tasks.ts";
import { Storyboard } from "../../../packages/project-schema/footage.ts";
import { AssistRequest, assist, type AssistResult } from "../../../packages/agent-orchestrator/assist.ts";
import { FinishRequest, finishVideo, type FinishResult } from "../../../packages/agent-orchestrator/team.ts";
import { localAi, localModels } from "../../../packages/agent-orchestrator/local.ts";
import { claudeCli } from "../../../packages/agent-orchestrator/claude-cli.ts";
import { AiError, type AiProvider } from "../../../packages/agent-orchestrator/provider.ts";
import { loadProject } from "../../../packages/project-schema/index.ts";
import { EditError } from "../../../packages/timeline-engine/index.ts";
import { cancelExport, exportStatus, exportsOf, isExporting, startExport } from "./exports.ts";
import { deleteVersion, listVersions, nameVersion, readVersion, saveVersion } from "./versions.ts";
import { HttpError, editAssets, addLut, addPreset, addStyle, addTemplate, readAiChoice, saveAiChoice, readTemplates, removeTemplate, footageStore, listProjects, lutFile, readLuts, readPresets, readStyles, remakeMissing, removePreset, removeStyle, newProject, prepareAsset, projectDir, readAssets, readFootage, readProject, readStoryboard, resumePreparing, saveProject, saveStoryboard } from "./store.ts";

const PORT = Number(process.env.PORT ?? 4730);
const BASE = `http://127.0.0.1:${PORT}`;
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const app = express();
app.disable("x-powered-by");

// Only this computer, and only our own page, may change anything.
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const foreign = origin !== undefined && !(URL.canParse(origin) && HOSTS.has(new URL(origin).host));
  if (!HOSTS.has(req.headers.host ?? "") || (foreign && !["GET", "HEAD"].includes(req.method))) {
    res.status(403).json({ error: "Not allowed." });
    return;
  }
  next();
});
const json = express.json({ limit: "50mb" });
const param = (req: Request, name: string) => String(req.params[name]);

app.get("/api/projects", async (_q, res) => void res.json(await listProjects()));
app.post("/api/projects", json, async (req, res) => {
  const side = z.number().int().min(240).max(4096).multipleOf(2);
  const body = z.object({ name: z.string().max(200), brief: z.string().max(20000).optional(), width: side, height: side }).parse(req.body);
  res.json(await newProject(body));
});
app.get("/api/projects/:id", async (req, res) => {
  const id = param(req, "id");
  const project = await readProject(id);
  await remakeMissing(id);
  res.json({ project, assets: await readAssets(id) });
});
app.put("/api/projects/:id", json, async (req, res) => void res.json(await saveProject(param(req, "id"), req.body)));

const versionLabel = z.string().trim().min(1).max(80);
app.get("/api/projects/:id/versions", async (req, res) => { await readProject(param(req, "id")); res.json(await listVersions(param(req, "id"))); });
app.post("/api/projects/:id/versions", json, async (req, res) => {
  const project = onScreen(req), { name, reason } = z.object({ name: versionLabel.nullable(), reason: z.string().max(200) }).parse(req.body);
  await readProject(project.id);
  res.json(await saveVersion(project.id, project, name, reason));
});
app.get("/api/projects/:id/versions/:version", async (req, res) => void res.json(await readVersion(param(req, "id"), param(req, "version"))));
app.patch("/api/projects/:id/versions/:version", json, async (req, res) => void res.json(await nameVersion(param(req, "id"), param(req, "version"), versionLabel.parse(req.body.name))));
app.delete("/api/projects/:id/versions/:version", async (req, res) => void res.json(await deleteVersion(param(req, "id"), param(req, "version"))));

app.get("/api/projects/:id/assets", async (req, res) => void res.json(await readAssets(param(req, "id"))));
app.post("/api/projects/:id/assets", async (req, res) => {
  const projectId = param(req, "id");
  await readProject(projectId);
  const q = z.object({ name: z.string().min(1).max(250), category: z.enum(CATEGORIES) }).parse(req.query);
  const id = newId("asset");
  const ext = path.extname(q.name).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 10);
  const dir = path.join(projectDir(projectId), "media");
  await mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `${id}.uploading`);
  const hash = createHash("sha256");
  let size = 0;
  try {
    await pipeline(req, new Transform({ transform(chunk, _e, cb) { hash.update(chunk); size += chunk.length; cb(null, chunk); } }), createWriteStream(tmp));
    if (!size) throw new HttpError(400, "That file is empty.");
    const digest = hash.digest("hex");
    let duplicate: Asset | undefined;
    const file = `${id}${ext}`;
    const kind = /\.(mp3|wav|m4a|aac|aif|aiff|flac|ogg|opus)$/.test(ext) ? "audio" : /\.(jpe?g|png|webp|hei[cf]|gif|bmp|tiff?)$/.test(ext) ? "image" : "video";
    await rename(tmp, path.join(dir, file));
    const assets = await editAssets(projectId, (list) => {
      duplicate = list.find((a) => a.hash === digest);
      if (duplicate) return list.map((a) => (a === duplicate ? { ...a, removed: false } : a));
      return [...list, {
        id, name: q.name, kind, category: q.category, file, size, hash: digest, addedAt: new Date().toISOString(), removed: false,
        status: "processing", error: null, duration: null, width: null, height: null, fps: null, codec: null, hdr: false, hasAudio: false, needsMaster: false, thumbs: null,
      }];
    });
    if (duplicate) await rm(path.join(dir, file), { force: true });
    else void prepareAsset(projectId, id);
    res.json({ asset: assets.find((a) => a.id === (duplicate?.id ?? id)), duplicate: !!duplicate });
  } catch (e) {
    await rm(tmp, { force: true });
    if ((e as NodeJS.ErrnoException).code === "ENOSPC") throw new HttpError(507, "Your disk is full. Free up some space and try again.");
    throw e;
  }
});
app.patch("/api/projects/:id/assets/:asset", json, async (req, res) => {
  const patch = z.strictObject({ category: z.enum(CATEGORIES), removed: z.boolean() }).partial().parse(req.body);
  res.json(await editAssets(param(req, "id"), (l) => l.map((a) => (a.id === req.params.asset ? { ...a, ...patch } : a))));
});

/** The exporter runs on another local address and reads pixels, which browsers only allow with permission. Given only while exporting. */
app.use("/media", (req, res, next) => {
  const origin = req.headers.origin;
  res.vary("Origin");
  if (origin && isExporting() && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) res.setHeader("access-control-allow-origin", origin);
  next();
});
app.get("/media/:id/luts/:lut", async (req, res) => void res.type("text/plain").send(await readFile(await lutFile(param(req, "id"), param(req, "lut")), "utf8")));
app.get("/media/:id/:asset/:variant", async (req, res) => {
  const dir = projectDir(param(req, "id"));
  const asset = (await readAssets(param(req, "id"))).find((a) => a.id === req.params.asset);
  if (!asset) throw new HttpError(404, "Media not found.");
  const original = path.join(dir, "media", asset.file);
  const heic = /\.hei[cf]$/i.test(asset.file);
  const preview = asset.kind === "video" ? cacheFile(dir, asset.id, "proxy.mp4")
    : asset.kind === "audio" ? cacheFile(dir, asset.id, "proxy.m4a")
    : heic ? cacheFile(dir, asset.id, "proxy.jpg") : original;
  const files: Record<string, string> = {
    proxy: preview,
    master: asset.kind === "image" ? preview : asset.needsMaster ? cacheFile(dir, asset.id, "master.mp4") : original,
    thumbs: asset.kind === "video" ? cacheFile(dir, asset.id, "thumbs.jpg") : preview,
    peaks: cacheFile(dir, asset.id, "peaks"),
  };
  const file = files[param(req, "variant")];
  if (!file) throw new HttpError(404, "Media not found.");
  // Asset files never change once written, so the browser may keep them.
  await new Promise<void>((resolve, reject) =>
    res.sendFile(file, { maxAge: "7d", immutable: true, dotfiles: "allow" }, (e) => {
      if (!e || res.headersSent) resolve(); // the browser often stops video downloads early
      else reject(new HttpError(404, "Media not found."));
    }));
});

// Add other AIs here. The user picks one in the app; VIDEO_STUDIO_AI sets the first choice.
let choice = await readAiChoice().catch((e) => { console.warn(`Ignoring the saved AI choice: ${(e as Error).message}`); return null; });
const providers: AiProvider[] = [claudeCli, localAi(() => choice?.model ?? null)];
const byId = (id: string | undefined) => providers.find((p) => p.id === id);
const provider = () => byId(choice?.provider) ?? byId(process.env.VIDEO_STUDIO_AI) ?? providers[0]!;

app.get("/api/assistant", async (_q, res) => { const p = provider(); res.json({ id: p.id, name: p.name, ...(await p.check()) }); });
app.get("/api/ai", async (_q, res) => {
  const [choices, models] = await Promise.all([Promise.all(providers.map(async (p) => ({ id: p.id, name: p.name, ...(await p.check()) }))), localModels()]);
  res.json({ chosen: provider().id, model: choice?.model ?? null, choices, models: models.map(({ id, at }) => ({ id, at })) });
});
app.put("/api/ai", json, async (req, res) => {
  if (!byId(req.body?.provider)) throw new HttpError(400, "That AI isn't available.");
  choice = await saveAiChoice(req.body);
  res.json({});
});
type Event = TaskEvent | AssistResult | PlanResult | FinishResult | { type: "looked" } | { type: "error"; message: string };
/** Answers with one JSON object per line, sent as each step really starts and ends. Closing the connection stops the work. */
async function stream(res: Response, work: (signal: AbortSignal, emit: (e: Event) => void) => Promise<Event>) {
  const abort = new AbortController();
  res.on("close", () => abort.abort());
  res.setHeader("content-type", "application/x-ndjson");
  const send = (e: Event) => { if (!res.destroyed) res.write(`${JSON.stringify(e)}\n`); };
  try {
    send(await work(abort.signal, send));
  } catch (e) {
    if (!abort.signal.aborted) {
      const expected = e instanceof AiError || e instanceof EditError;
      if (!expected) console.error("Assistant failed:", e);
      send({ type: "error", message: expected ? e.message : "Something went wrong. Nothing was changed." });
    }
    abort.abort(); // stops anything still running alongside the part that failed
  }
  res.end();
}
/** The version on screen, which may be newer than the saved one. */
const onScreen = (req: Request) => {
  const project = loadProject(req.body.project);
  if (project.id !== param(req, "id")) throw new HttpError(400, "Wrong project.");
  return project;
};
app.post("/api/projects/:id/assistant", json, async (req, res) => {
  const project = onScreen(req), request = AssistRequest.parse(req.body.request), assets = await readAssets(project.id);
  const footage = new Map((await readFootage(project.id)).map((f) => [f.assetId, f]));
  const luts = await readLuts(project.id);
  await stream(res, (signal, emit) => assist({ provider: provider(), project, assets, request, footage, signal, emit, luts, colours: () => measureColours({ project, assets, store: footageStore(project.id), signal, emit }), listen: (words) => listen({ transcriber: whisper, project, assets, words, language: "auto", store: footageStore(project.id), signal, emit }) }));
});
app.get("/api/projects/:id/footage", async (req, res) => void res.json({ footage: await readFootage(param(req, "id")), board: await readStoryboard(param(req, "id")) }));
app.put("/api/projects/:id/storyboard", json, async (req, res) => { await saveStoryboard(param(req, "id"), Storyboard.nullable().parse(req.body.board)); res.json({}); });
app.post("/api/projects/:id/look", async (req, res) => {
  const id = param(req, "id"), assets = await readAssets(id);
  await stream(res, async (signal, emit) => { await study({ provider: provider(), assets, store: footageStore(id), signal, emit }); return { type: "looked" }; });
});
app.get("/api/speech", async (_q, res) => void res.json({ name: whisper.name, ...(await whisper.check()) }));
/** Uses no AI service: everything happens on this computer. */
app.post("/api/projects/:id/listen", json, async (req, res) => {
  const project = onScreen(req), language = z.string().regex(/^(auto|[a-z]{2,3})$/).parse(req.body.language), words = z.boolean().parse(req.body.words), also = z.array(z.string()).default([]).parse(req.body.also), assets = await readAssets(project.id);
  await stream(res, async (signal, emit) => { await listen({ words, also, transcriber: whisper, project, assets, language, store: footageStore(project.id), signal, emit }); return { type: "looked" }; });
});
app.post("/api/projects/:id/colours", json, async (req, res) => {
  const project = onScreen(req), assets = await readAssets(project.id), also = z.array(z.string()).default([]).parse(req.body.also);
  await stream(res, async (signal, emit) => { await measureColours({ also, project, assets, store: footageStore(project.id), signal, emit }); return { type: "looked" }; });
});
/** Several agents finish the video together. Only the optional review uses the AI. */
app.post("/api/projects/:id/finish", json, async (req, res) => {
  const project = onScreen(req), request = FinishRequest.parse(req.body.request), assets = await readAssets(project.id), store = footageStore(project.id);
  await stream(res, (signal, emit) => finishVideo({ provider: provider(), project, assets, request, signal, emit,
    listen: (words, inner) => listen({ transcriber: whisper, project, assets, words, language: "auto", store, signal, emit: inner }), colours: (inner) => measureColours({ project, assets, store, signal, emit: inner }) }));
});
app.get("/api/projects/:id/luts", async (req, res) => void res.json(await readLuts(param(req, "id"))));
app.post("/api/projects/:id/luts", express.text({ limit: "30mb", type: "*/*" }), async (req, res) => {
  const name = z.string().min(1).max(250).parse(req.query.name);
  res.json(await addLut(param(req, "id"), name, typeof req.body === "string" ? req.body : ""));
});
app.get("/api/styles", async (_q, res) => void res.json(await readStyles()));
app.post("/api/styles", json, async (req, res) => void res.json(await addStyle(req.body)));
app.delete("/api/styles/:style", async (req, res) => void res.json(await removeStyle(param(req, "style"))));
app.post("/api/projects/:id/plan", json, async (req, res) => {
  const project = onScreen(req), request = PlanRequest.parse(req.body.request), assets = await readAssets(project.id);
  await stream(res, async (signal, emit) => {
    const footage = await study({ provider: provider(), assets, store: footageStore(project.id), signal, emit });
    const plan = await direct({ provider: provider(), project, assets, footage, request, signal, emit });
    await saveStoryboard(project.id, plan.board);
    return plan;
  });
});

app.get("/api/presets", async (_q, res) => void res.json(await readPresets()));
app.post("/api/presets", json, async (req, res) => void res.json(await addPreset(req.body)));
app.delete("/api/presets/:preset", async (req, res) => void res.json(await removePreset(param(req, "preset"))));
app.get("/api/templates", async (_q, res) => void res.json(await readTemplates()));
app.post("/api/templates", json, async (req, res) => void res.json(await addTemplate(req.body)));
app.delete("/api/templates/:template", async (req, res) => void res.json(await removeTemplate(param(req, "template"))));
app.post("/api/projects/:id/exports", json, async (req, res) => {
  const { profile, gentle, shapeId } = z.object({ profile: ExportProfile, gentle: z.boolean().default(false), shapeId: z.string().nullable().default(null) }).parse(req.body);
  res.json(await startExport(param(req, "id"), profile, gentle, BASE, shapeId));
});
app.get("/api/projects/:id/exports", (req, res) => void res.json(exportsOf(param(req, "id"))));
app.get("/api/exports/:job", (req, res) => void res.json(exportStatus(param(req, "job"))));
app.delete("/api/exports/:job", (req, res) => void res.json(cancelExport(param(req, "job"))));
app.post("/api/exports/:job/reveal", (req, res) => {
  const job = exportStatus(param(req, "job"));
  if (job.status !== "done") throw new HttpError(400, "The export hasn't finished.");
  reveal(path.join(projectDir(job.projectId), "exports", job.file));
  res.json({});
});
app.use("/api", () => { throw new HttpError(404, "Not found."); });

if (process.argv.includes("--dev")) {
  const { createServer } = await import("vite");
  app.use((await createServer({ server: { middlewareMode: true }, appType: "spa" })).middlewares);
} else {
  const dist = path.join(import.meta.dirname, "../../../dist");
  app.use(express.static(dist));
  app.get(/.*/, (_q, res) => res.sendFile(path.join(dist, "index.html")));
}

app.use((e: unknown, _q: Request, res: Response, _n: NextFunction) => {
  const status = e instanceof HttpError ? e.status : e instanceof z.ZodError ? 400 : 500;
  const message = e instanceof z.ZodError ? "That request wasn't valid." : (e as Error).message;
  if (status === 500) console.error(e);
  if (!res.headersSent) res.status(status).json({ error: message });
});

const server = app.listen(PORT, "127.0.0.1", () => {
  console.log(`Video Studio is running at ${BASE}`);
  void resumePreparing();
});
server.requestTimeout = 0; // large uploads
server.on("error", (e: NodeJS.ErrnoException) => {
  console.error(e.code === "EADDRINUSE" ? `Video Studio seems to be open already: ${BASE}` : e);
  process.exit(1);
});
