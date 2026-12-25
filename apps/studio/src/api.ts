/** Talking to the local server: requests, uploads with progress, and the shapes of the answers. */
import type { Asset, Category, Project } from "../../../packages/project-schema/index.ts";

export class ApiError extends Error { constructor(public status: number, m: string) { super(m); } }

export async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "Video Studio has stopped running. Open it again to continue.");
  }
  const data = await r.json().catch(() => ({ error: "Something went wrong." }));
  if (!r.ok) throw new ApiError(r.status, data.error ?? "Something went wrong.");
  return data as T;
}

export type ProjectSummary = { id: string; name: string; updatedAt: string; width: number; height: number; seconds: number; cover: string | null; problem: string | null };
export type Opened = { project: Project; assets: Asset[] };

export function uploadAsset(projectId: string, file: File, category: Category, onProgress: (f: number) => void) {
  return new Promise<{ asset: Asset; duplicate: boolean }>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", `/api/projects/${projectId}/assets?name=${encodeURIComponent(file.name)}&category=${category}`);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      let d: any = {};
      try { d = JSON.parse(x.responseText); } catch { /* handled below */ }
      x.status === 200 ? resolve(d) : reject(new Error(d.error ?? "The file couldn't be added."));
    };
    x.onerror = () => reject(new Error("The connection to Video Studio was lost."));
    x.send(file);
  });
}

export const mediaKind = (f: File): Asset["kind"] =>
  f.type.startsWith("audio/") ? "audio" : f.type.startsWith("image/") || /\.hei[cf]$/i.test(f.name) ? "image" : "video";
