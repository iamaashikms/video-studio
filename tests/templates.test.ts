/** Making, filling and suggesting clips for templates. */
import { describe, expect, it } from "vitest";
import { Project, clipEnd, projectDuration } from "../packages/project-schema/index.ts";
import { applyCommand, type Command } from "../packages/timeline-engine/index.ts";
import { BUILT_IN } from "../packages/templates/builtin.ts";
import { Template, fillTemplate, slotsOf, suggest, toTemplate } from "../packages/templates/index.ts";
import { assetMap, assets, clipOf, sample } from "./fixture.ts";
import { startServer } from "./server.ts";

const all = (p: Project, ...commands: Command[]) => commands.reduce((q, c) => applyCommand(q, c, assetMap), p);
const styled = () => all(sample(), { type: "updateClip", clipId: "c-window", patch: { grade: { exposure: 0.4, lut: "lut-x" }, speed: 0.5, transition: { type: "fade", length: 10, direction: "left" } } });
const main = (p: Project) => p.tracks.find((t) => t.id === "main")!.clips as any[];

describe("templates", () => {
  const t = toTemplate(styled(), assetMap, "Mine");
  it("keep cuts, looks and text but no media, colour files or captions", () => {
    expect(JSON.stringify(t.tracks)).not.toMatch(/"assetId":"(?!slot)/);
    expect(clipOf(t as any, "c-window")).toMatchObject({ speed: 0.5, grade: { exposure: 0.4, lut: null } });
    expect(slotsOf(t).map((s) => [s.id, s.category])).toEqual([["c-hallway", "footage"], ["c-window", "footage"], ["c-door", "footage"], ["c-drone", "music"]]);
    expect(Template.parse(JSON.parse(JSON.stringify(t)))).toEqual(t);
  });
  it("suggest something for every slot, long enough where possible and not the same twice", () => {
    const picks = suggest(t, assets, {});
    expect(picks["c-drone"]).toEqual({ assetId: "drone", from: 0 });
    expect(new Set(["c-hallway", "c-window", "c-door"].map((k) => picks[k]!.assetId)).size).toBe(3);
  });
  it("fill in one step that can be undone, and keep locked tracks", () => {
    const start = all(sample(), { type: "updateTrack", trackId: "music", patch: { locked: true } });
    const p = all(start, fillTemplate(start, t, { "c-hallway": { assetId: "door", from: 1 }, "c-window": { assetId: "hallway", from: 0 }, "c-door": null }, assetMap));
    expect(Project.safeParse(p).success).toBe(true);
    expect(main(p).map((c) => [c.assetId, c.start, c.duration, c.sourceIn])).toEqual([["door", 0, 90, 30], ["hallway", 90, 300, 0]]);
    expect(main(p)[1]).toMatchObject({ speed: 0.5, grade: { exposure: 0.4 } });
    expect(p.tracks.find((x) => x.id === "music")).toEqual(start.tracks.find((x) => x.id === "music"));
  });
  it("keep text with its shot when footage is shorter than planned", () => {
    const late = toTemplate(all(sample(), { type: "moveClip", clipId: "c-title", trackId: "titles", start: 200 }), assetMap, "Late");
    const p = all(sample(), fillTemplate(sample(), late, { "c-hallway": { assetId: "window", from: 3 }, "c-window": { assetId: "hallway", from: 0 }, "c-door": { assetId: "door", from: 0 }, "c-drone": { assetId: "drone", from: 0 } }, assetMap));
    const title = p.tracks.find((x) => x.id === "titles")!.clips[0]!;
    expect(title.start - main(p)[1].start).toBe(20);
    expect(projectDuration(p)).toBe(clipEnd(main(p).at(-1))); // music ends with the picture
  });
  it("refuse to run over a locked clip or with nothing picked", () => {
    expect(() => fillTemplate(sample(), t, {}, assetMap)).toThrow(/Pick at least one/);
    expect(() => fillTemplate(all(sample(), { type: "updateClip", clipId: "c-door", patch: { locked: true } }), t, suggest(t, assets, {}), assetMap)).toThrow(/locked/);
  });
  it("that come with the app are valid and work with any footage", () => {
    for (const b of BUILT_IN) {
      const { id: _id, ...rest } = b;
      expect(Template.safeParse(rest).error).toBeUndefined();
      const p = all(sample(), fillTemplate(sample(), b, suggest(b, assets, {}), assetMap));
      expect(main(p).length).toBe(b.tracks.find((x) => x.id === "main")!.clips.length);
      for (const track of p.tracks) track.clips.reduce((end, c) => { expect(c.start).toBeGreaterThanOrEqual(end); return clipEnd(c); }, 0);
    }
  });
});

it("versions and templates are kept on disk: named, automatic, compared by content, restored", async () => {
  const s = await startServer(4799);
  try {
    const made = (await s.api("/api/projects", "POST", { name: "V", width: 1080, height: 1920 })).data, p: Project = { ...sample(), id: made.id }, url = `/api/projects/${made.id}/versions`;
    const save = (project: Project, name: string | null, reason = "test") => s.api(url, "POST", { project, name, reason });
    expect((await save({ ...p, tracks: made.tracks }, null)).data).toEqual([]); // nothing on the timeline yet
    expect((await save(p, null)).data).toHaveLength(1);
    expect((await save(p, null)).data).toHaveLength(1); // unchanged since
    const cut = all(p, { type: "deleteClip", clipId: "c-door" }), list = (await save(cut, "First cut")).data;
    expect(list.map((v: any) => [v.name, v.clips])).toEqual([["First cut", 4], [null, 5]]);
    const back = (await s.api(`${url}/${list[1].id}`)).data as Project;
    expect(back.tracks).toEqual(p.tracks); expect(back.editLog).toEqual([]);
    const restored = all(cut, { type: "replaceTimeline", tracks: back.tracks, shapes: back.shapes, width: back.width, height: back.height, label: "back" });
    expect(restored.tracks).toEqual(p.tracks);
    expect((await s.api(`${url}/${list[1].id}`, "PATCH", { name: "Keep" })).data[1].name).toBe("Keep");
    expect((await s.api(`${url}/${list[0].id}`, "DELETE")).data).toHaveLength(1);
    expect((await s.api(`${url}/..%2F..%2Fproject`)).status).toBe(404);
    for (let i = 0; i < 43; i++) await save(all(p, { type: "updateClip", clipId: "c-title", patch: { text: `t${i}` } }), null);
    const many = (await s.api(url)).data;
    expect([many.filter((v: any) => !v.name).length, many.filter((v: any) => v.name).length]).toEqual([40, 1]); // named ones never make room
    const t = toTemplate(p, assetMap, "Mine"), saved = (await s.api("/api/templates", "POST", t)).data;
    expect(saved[0]).toMatchObject({ name: "Mine", slots: t.slots });
    expect((await s.api(`/api/templates/${saved[0].id}`, "DELETE")).data).toEqual([]);
  } finally { s.stop(); }
}, 30_000);
