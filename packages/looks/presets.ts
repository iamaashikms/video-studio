/** Ready-made looks and titles. Each is only a set of ordinary settings, so everything stays adjustable. */
import type { z } from "zod";
import type { Effects, Grade, TextStyleSchema } from "../project-schema/index.ts";

export const LOOK_IDS = ["natural", "cold-night", "bleak", "sickly", "blood", "old-film", "found-footage", "warm-memory", "black-white", "punchy"] as const;
export type LookId = (typeof LOOK_IDS)[number];
type Look = { name: string; hint: string; grade: Partial<Grade>; effects: Partial<Effects> };
export const LOOKS: Record<LookId, Look> = {
  natural: { name: "Natural", hint: "As it was filmed", grade: {}, effects: {} },
  "cold-night": { name: "Cold night", hint: "Blue and darker", grade: { exposure: -0.15, warmth: -0.45, contrast: 0.15, saturation: -0.2 }, effects: { vignette: 0.35 } },
  bleak: { name: "Bleak", hint: "Washed out and grey", grade: { warmth: -0.12, contrast: 0.12, fade: 0.25, saturation: -0.55 }, effects: { vignette: 0.2 } },
  sickly: { name: "Sickly", hint: "Green and uneasy", grade: { exposure: -0.05, warmth: 0.05, tint: -0.45, contrast: 0.12, saturation: -0.2 }, effects: { vignette: 0.3, grain: 0.2 } },
  blood: { name: "Red room", hint: "Dark and red", grade: { exposure: -0.12, warmth: 0.75, tint: 0.45, contrast: 0.3 }, effects: { vignette: 0.5 } },
  "old-film": { name: "Old film", hint: "Faded, warm, grainy", grade: { warmth: 0.25, contrast: -0.05, fade: 0.45, saturation: -0.4 }, effects: { grain: 0.45, vignette: 0.4, flicker: 0.25 } },
  "found-footage": { name: "Found footage", hint: "An old tape", grade: { contrast: 0.1, fade: 0.2, saturation: -0.25 }, effects: { vhs: 0.6, grain: 0.3, shake: 0.15 } },
  "warm-memory": { name: "Warm memory", hint: "Soft and golden", grade: { exposure: 0.05, warmth: 0.35, contrast: -0.1, highlights: 0.15, fade: 0.15 }, effects: { vignette: 0.15 } },
  "black-white": { name: "Black and white", hint: "With strong contrast", grade: { contrast: 0.25, saturation: -1 }, effects: { grain: 0.2 } },
  punchy: { name: "Punchy", hint: "Bright and colourful", grade: { exposure: 0.05, contrast: 0.2, saturation: 0.25 }, effects: {} },
};

export const TITLE_IDS = ["plain", "opening", "chapter", "lower-third", "callout", "whisper", "glitch", "end-card"] as const;
export type TitleId = (typeof TITLE_IDS)[number];
export type TextStyle = z.infer<typeof TextStyleSchema>;
const plain: TextStyle = { x: 0, y: 0, font: "Helvetica Neue", size: 90, weight: 700, color: "#ffffff", align: "center", background: null, shadow: true, animation: "none", exit: "none", loop: "none", spacing: 0, accent: "none", accentColor: "#ffffff" };
export const TITLES: Record<TitleId, { name: string; hint: string; text: string; seconds: number; style: TextStyle }> = {
  plain: { name: "Plain text", hint: "Nothing added", text: "Your text", seconds: 3, style: plain },
  opening: { name: "Opening title", hint: "Wide letters that spread", text: "THE TITLE", seconds: 4, style: { ...plain, font: "Avenir Next", size: 110, spacing: 0.25, animation: "stretch", exit: "blur" } },
  chapter: { name: "Chapter", hint: "With a line drawn under it", text: "NIGHT ONE", seconds: 3, style: { ...plain, font: "Futura", size: 84, spacing: 0.12, animation: "blur", exit: "blur", accent: "line" } },
  "lower-third": { name: "Name or place", hint: "Bottom left, with a bar", text: "The old house\nBuilt 1921", seconds: 4, style: { ...plain, x: -0.18, y: 0.24, size: 56, align: "left", animation: "slide", exit: "drop", accent: "bar", accentColor: "#ffb454" } },
  callout: { name: "Look here", hint: "In a frame, pops up", text: "Look closer", seconds: 2, style: { ...plain, y: -0.2, size: 64, animation: "pop", exit: "shrink", accent: "frame", accentColor: "#ff3b30" } },
  whisper: { name: "Whisper", hint: "Thin, drifting words", text: "they are listening", seconds: 4, style: { ...plain, font: "Baskerville", size: 72, weight: 400, animation: "words", exit: "blur", loop: "drift" } },
  glitch: { name: "Glitch", hint: "Broken and restless", text: "DON'T LOOK", seconds: 3, style: { ...plain, font: "Impact", size: 150, weight: 400, animation: "glitch", exit: "glitch", loop: "glitch" } },
  "end-card": { name: "End card", hint: "For the last seconds", text: "Follow for part 2", seconds: 3, style: { ...plain, size: 88, animation: "pop", accent: "line", accentColor: "#ffb454" } },
};
export const textStyle = (c: TextStyle): TextStyle => Object.fromEntries(Object.keys(plain).map((k) => [k, c[k as keyof TextStyle]])) as TextStyle;
