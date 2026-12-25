/** Loads the loudness data that waveforms are drawn from, once per file. */
export const PEAKS_PER_SECOND = 50; // must match packages/media-engine
const cache = new Map<string, Promise<Uint8Array | null>>();
export function loadPeaks(projectId: string, assetId: string) {
  let p = cache.get(assetId);
  if (!p) {
    p = fetch(`/media/${projectId}/${assetId}/peaks`).then(async (r) => { if (!r.ok) throw new Error(); return new Uint8Array(await r.arrayBuffer()); }).catch(() => { cache.delete(assetId); return null; });
    cache.set(assetId, p);
  }
  return p;
}
