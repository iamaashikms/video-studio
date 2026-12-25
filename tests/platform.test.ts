/** What Linux and Windows do instead of using Apple's video chip, run on whatever computer this is. */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import type { Asset } from "../packages/project-schema/index.ts";
import { toStandard } from "../packages/media-engine/hdr.ts";
import { ff } from "./server.ts";

process.env.VIDEO_STUDIO_SOFTWARE_VIDEO = "1";

it("keeps greys grey and in order when turning HDR into standard colour", () => {
  for (const kind of ["hlg", "pq"] as const) {
    const steps = Array.from({ length: 21 }, (_, i) => toStandard([i / 20, i / 20, i / 20], kind));
    for (const [r, g, b] of steps) { expect(Math.abs(r - g)).toBeLessThan(0.01); expect(Math.abs(g - b)).toBeLessThan(0.01); }
    steps.slice(1).forEach((s, i) => expect(s[0]).toBeGreaterThanOrEqual(steps[i]![0]));
    expect(steps[0]![0]).toBeCloseTo(0, 4); expect(steps[20]![0]).toBeGreaterThan(0.98);
  }
});

it("converts HDR phone video on the processor: upright, with the colours macOS makes", async () => {
  const { ensureMaster, probe } = await import("../packages/media-engine/index.ts");
  const dir = mkdtempSync(path.join(os.tmpdir(), "vs-platform-")), media = path.join(dir, "media"), file = (n: string) => path.join(media, n);
  try {
    for (const d of ["media", "cache"]) mkdirSync(path.join(dir, d));
    // Half middle grey, half red, stored sideways like a phone does.
    ff("-f", "lavfi", "-i", "color=black:s=320x160:r=30:d=0.5", "-vf", "format=gbrp10le,geq=r='if(lt(X,160),477,600)':g='if(lt(X,160),477,200)':b='if(lt(X,160),477,200)',scale=out_color_matrix=bt2020:out_range=tv,format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc",
      "-c:v", "libx265", "-x265-params", "log-level=error", "-tag:v", "hvc1", file("flat.mov"));
    ff("-display_rotation", "-90", "-i", file("flat.mov"), "-c", "copy", file("phone.mov"));
    await ensureMaster(dir, { id: "a", file: "phone.mov", needsMaster: true } as Asset, {});
    const made = path.join(dir, "cache", "a-master.mp4");
    expect(await probe(made)).toMatchObject({ width: 160, height: 320, codec: "h264", hdr: false, needsMaster: false });
    const at = (y: number) => [...ff("-i", made, "-frames:v", "1", "-vf", `crop=20:20:70:${y},scale=1:1:flags=area,format=rgb24`, "-f", "rawvideo", "pipe:1")];
    const near = (got: number[], want: number[]) => got.forEach((v, i) => expect(Math.abs(v - want[i]!), `${got} instead of ${want}`).toBeLessThan(16));
    near(at(70), [91, 91, 91]); near(at(230), [145, 0, 32]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
