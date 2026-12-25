/** Groups recognised words into phrases. */
import type { Footage } from "../project-schema/footage.ts";
import { groupWords } from "./captions.ts";

/** What is said in a file, in readable pieces with their times in seconds. */
export function phrases(f: Footage | undefined) {
  if (!f?.speech?.words.length) return undefined;
  const ms = f.speech.words.map((w) => ({ text: w.text, from: Math.round(w.from * 1000), to: Math.round(w.to * 1000), clipId: "" }));
  return groupWords(ms, 1000, 90).map((g) => ({ from: Math.round(g[0]!.from / 10) / 100, to: Math.round(g.at(-1)!.to / 10) / 100, text: g.map((w) => w.text).join(" ") }));
}
