/**
 * The only thing the studio needs from an AI: turn a prompt, sometimes with
 * pictures, into JSON that fits a schema. To support another AI, implement this
 * and add it to `providers` in apps/server/src/index.ts.
 */
import type { Asset } from "../project-schema/index.ts";

export type Picture = { label: string; jpeg: Buffer };
export interface AiProvider {
  id: string;
  name: string;
  /** Shown to the user when `ready` is false; says what to do about it. */
  check(): Promise<{ ready: boolean; detail: string }>;
  complete(request: {
    system: string; prompt: string; schema: object; signal: AbortSignal;
    /** Shown to the AI in order, each after its label. */
    pictures?: Picture[];
    /** Worth thinking about for longer. */
    careful?: boolean;
  }): Promise<unknown>;
}
/** An AI problem worth showing to the user word for word. */
export class AiError extends Error {}

/** Writes down what is said. Separate from the AI above, so speech can stay on this computer. */
export interface Transcriber {
  id: string;
  name: string;
  check(): Promise<{ ready: boolean; detail: string }>;
  /** Times are seconds in the file. `language` is "auto" or a code such as "en". */
  transcribe(dir: string, asset: Asset, language: string, signal: AbortSignal): Promise<{ language: string; words: { text: string; from: number; to: number }[] }>;
}
