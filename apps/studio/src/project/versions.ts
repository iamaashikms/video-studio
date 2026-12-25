/** Saving, reading and going back to versions, and which window is open on top. */
import { create } from "zustand";
import type { VersionInfo } from "../../../server/src/versions.ts";
import type { Project } from "../../../../packages/project-schema/index.ts";
import { api } from "../api.ts";
import { applyEdit } from "../assistant/assistant.ts";
import { notify, project, showShape } from "../store.ts";

export type Side = { label: string; project: Project };
/** What is open on top of the editor. */
export const useOverlay = create<{ open: null | { kind: "versions" } | { kind: "compare"; a: Side; b: Side } | { kind: "templates"; pick: string | null } | { kind: "reference"; assetId: string } | { kind: "ai" } }>(() => ({ open: null }));
export const openOverlay = (open: ReturnType<typeof useOverlay.getState>["open"]) => useOverlay.setState({ open });

const url = (rest = "") => `/api/projects/${project().id}/versions${rest}`;
export const versions = () => api<VersionInfo[]>(url());
export const versionProject = (id: string) => api<Project>(url(`/${id}`));
export const saveNamed = (name: string) => api<VersionInfo[]>(url(), "POST", { name, reason: "Saved by you", project: project() });
export const rename = (id: string, name: string) => api<VersionInfo[]>(url(`/${id}`), "PATCH", { name });
export const remove = (id: string) => api<VersionInfo[]>(url(`/${id}`), "DELETE");
/** Before something big. A problem here is reported but never stands in the way of the edit, which can also be undone. */
export const checkpoint = (reason: string) => void api(url(), "POST", { name: null, reason, project: project() }).catch((e: Error) => notify(`No automatic version could be kept: ${e.message}`, true));

export const versionName = (v: VersionInfo) => v.name ?? v.reason;
export async function restore(v: VersionInfo) {
  const old = await versionProject(v.id);
  checkpoint(`Before going back to "${versionName(v)}"`);
  showShape(null);
  applyEdit("You", `Went back to "${versionName(v)}"`, () => [{ type: "replaceTimeline", tracks: old.tracks, shapes: old.shapes, width: old.width, height: old.height, brief: old.brief, label: `Went back to "${versionName(v)}"`.slice(0, 200) }]);
}
