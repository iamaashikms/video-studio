/** Finishing a video as a team: Audio, Captions, Colour, a Reviewer and Quality Control work on one draft, which the user gets as a single change. */
import { z } from "zod";
import { autoColourCommands } from "../looks/commands.ts";
import { checkProject, type Finding } from "../export/check.ts";
import { PRESETS } from "../export/profiles.ts";
import { CAPTIONS, findClip, type Asset, type Project } from "../project-schema/index.ts";
import type { Footage } from "../project-schema/footage.ts";
import { captionCommands } from "../sound/captions.ts";
import { balanceCommands, syncCommands } from "../sound/mix.ts";
import { EditError, applyCommand, compare, handMade, type Command, type Origin } from "../timeline-engine/index.ts";
import { assist } from "./assist.ts";
import type { AiProvider } from "./provider.ts";
import { runJobs, type Job, type Outcome } from "./schedule.ts";
import type { Emit } from "./tasks.ts";

export const STEPS = ["beat", "captions", "balance", "colour", "review"] as const;
export const FinishRequest = z.object({ steps: z.array(z.enum(STEPS)), captions: z.enum(["clean", "highlight", "box", "word"]), every: z.union([z.literal(1), z.literal(2), z.literal(4)]) });
export type FinishRequest = z.infer<typeof FinishRequest>;
export type FinishResult = { type: "finished"; commands: Command[]; origins: Origin[]; outcomes: Record<string, Outcome>; findings: Finding[]; note: string | null };

const REVIEW = "Look over this finished edit once, as a careful second pair of eyes. Compare it with the video's description. Fix only clear problems you can see in the timeline: text that is on screen too short to read, text that overlaps or runs past the end, a missing fade on music that ends abruptly, a shot that is far too long for its pace. Never delete video clips, change the order, rewrite words, or change the overall style. If nothing is clearly wrong, make no edits and say so.";

export async function finishVideo(opts: {
  provider: AiProvider; project: Project; assets: Asset[]; request: FinishRequest; signal: AbortSignal; emit: Emit;
  listen: (words: boolean, emit: Emit) => Promise<Map<string, Footage>>; colours: (emit: Emit) => Promise<Map<string, Footage>>;
}): Promise<FinishResult> {
  const { project, request, signal, emit, provider } = opts, assets = Object.fromEntries(opts.assets.map((a) => [a.id, a])), on = (s: (typeof STEPS)[number]) => request.steps.includes(s);
  let draft = project, note: string | null = null, findings: Finding[] = [];
  let notes = new Map<string, Footage>();
  const learn = (more: Map<string, Footage>) => { notes = new Map([...notes, ...more].map(([id]) => { const a = notes.get(id), b = more.get(id); return [id, { ...(a ?? b)!, sound: b?.sound ?? a?.sound ?? null, speech: b?.speech ?? a?.speech ?? null, colour: b?.colour ?? a?.colour ?? null }] as const; })); };
  const commands: Command[] = [], origins: Origin[] = [];
  /** Tried on the draft first, so a step that can't be done leaves nothing half-made. */
  const own = handMade(project);
  const change = (actor: string, instruction: string, all: Command[], reason = ""): string => {
    // What the user set by hand stays; the step says which clips it left alone.
    const kept = new Set<string>(), made = all.flatMap((c): Command[] => {
      if (c.type !== "updateClip") return [c];
      const mine = own.get(c.clipId), patch = Object.fromEntries(Object.entries(c.patch).filter(([k]) => !mine?.has(k)));
      if (Object.keys(patch).length === Object.keys(c.patch).length) return [c];
      kept.add(findClip(draft, c.clipId)?.clip.name ?? "a clip");
      return Object.keys(patch).length ? [{ ...c, patch }] : [];
    }), left = kept.size ? `left what you set by hand on ${[...kept].join(", ")}` : "";
    if (!made.length && left) throw new EditError(`Nothing changed: it ${left}.`);
    const before = draft, next = made.reduce((p, c) => applyCommand(p, c, assets), draft);
    draft = next; commands.push(...made); origins.push(...made.map(() => ({ actor, instruction, reason })));
    const n = compare(before, next).length;
    return [`${n} change${n === 1 ? "" : "s"}`, left].filter(Boolean).join(", ");
  };
  // Inner steps show as the progress of the step they belong to.
  const inside = (say: (d: string) => void): Emit => (e) => { if (e.status === "running") say(e.detail ?? e.label); };
  const jobs: Job[] = [];
  if (on("beat") || on("balance") || on("captions")) jobs.push({ id: "listen", agent: "Audio", label: on("balance") || on("captions") ? "Listening to your clips" : "Measuring the beat", uses: "computer", run: async (say) => { learn(await opts.listen(on("balance") || on("captions"), inside(say))); return null; } });
  if (on("colour")) jobs.push({ id: "measure", agent: "Colour", label: "Measuring light and colour", uses: "computer", run: async (say) => { learn(await opts.colours(inside(say))); return null; } });
  // Cuts move first: captions, sound levels and the review all depend on where they end up.
  if (on("beat")) jobs.push({ id: "beat", agent: "Editor", label: "Cutting to the beat", needs: ["listen"], uses: "nothing", run: () => change("Editor", "Cut to the beat", syncCommands(draft, notes, assets, request.every)) });
  if (on("captions")) jobs.push({ id: "captions", agent: "Captions", label: "Writing captions", needs: ["listen"], after: ["beat"], uses: "nothing", run: () => { const made = captionCommands(draft, notes, request.captions); change("Captions", "Write captions", made); return `${draft.tracks.find((t) => t.id === CAPTIONS)!.clips.length} captions`; } });
  if (on("balance")) jobs.push({ id: "balance", agent: "Audio", label: "Balancing voices and music", needs: ["listen"], after: ["beat", "captions"], uses: "nothing", run: () => change("Audio", "Balance the sound", balanceCommands(draft, notes, assets, "normal")) });
  if (on("colour")) jobs.push({ id: "colour", agent: "Colour", label: "Evening out colours", needs: ["measure"], after: ["beat"], uses: "nothing", run: () => change("Colour", "Even out the colours", autoColourCommands(draft, notes, null, null)) });
  const edits = ["beat", "captions", "balance", "colour"];
  if (on("review")) jobs.push({ id: "review", agent: "Reviewer", label: "Looking over the whole edit", after: edits, uses: "ai", run: async (say) => {
    const from = draft;
    const r = await assist({ provider, project: from, assets: opts.assets, footage: notes, signal, emit: inside(say), request: { text: REVIEW, selected: null, playhead: 0, range: null, conversation: [] } });
    note = r.reply;
    if (!r.commands.length) return "Nothing to fix";
    if (r.needsApproval || r.commands.some((c) => c.type === "deleteClip" && from.tracks.some((t) => t.type === "video" && t.clips.some((x) => x.id === c.clipId)))) { note = null; throw new EditError("It wanted to remove clips, so that was left out."); }
    return change("Reviewer", "Look over the edit", r.commands, r.reason);
  } });
  jobs.push({ id: "check", agent: "Quality Control", label: "Checking the result", after: [...edits, "review"], uses: "nothing", run: () => {
    const look = () => checkProject(draft, opts.assets, PRESETS[0]!.profile), safe = look().filter((f) => f.fix);
    let fixed = false;
    if (safe.length) try { change("Quality Control", safe.map((f) => f.fix!.label).join(", "), safe.flatMap((f) => f.fix!.commands), safe.map((f) => f.text).join(" ")); fixed = true; } catch (e) { if (!(e instanceof EditError)) throw e; }
    findings = look().filter((f) => f.level !== "note");
    return [fixed ? `Fixed ${safe.length}` : "", findings.length ? `${findings.length} to look at` : "all fine"].filter(Boolean).join(", ");
  } });
  const outcomes = await runJobs(jobs, emit, signal);
  return { type: "finished", commands, origins, outcomes, findings, note };
}
