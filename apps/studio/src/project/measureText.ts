/** Measures how wide text is in the browser. */
import type { TextClip } from "../../../../packages/project-schema/index.ts";

const pen = document.createElement("canvas").getContext("2d")!;
/** Real width in the real font, so checks agree with the picture. */
export function measureText(line: string, c: TextClip) {
  pen.font = `${c.weight} ${c.size}px "${c.font}", "Helvetica Neue", sans-serif`;
  return pen.measureText(line).width + line.length * c.spacing * c.size;
}
