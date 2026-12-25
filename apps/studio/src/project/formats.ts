/** The shapes offered for a new video, and small facts about this computer's keyboard. */
export const FORMATS = [
  { id: "9:16", name: "Portrait", use: "Reels, Shorts, TikTok", width: 1080, height: 1920 },
  { id: "16:9", name: "Landscape", use: "YouTube, TV", width: 1920, height: 1080 },
  { id: "1:1", name: "Square", use: "Instagram feed", width: 1080, height: 1080 },
] as const;
export const formatOf = (w: number, h: number) => FORMATS.find((f) => f.width === w && f.height === h)?.id ?? "custom";
export const validSide = (n: number) => Number.isInteger(n) && n >= 240 && n <= 4096 && n % 2 === 0;

/** Names of the shortcut keys on this computer. */
export const MAC = /Mac/.test(navigator.platform), MOD = MAC ? "⌘" : "Ctrl+", SHIFT_MOD = MAC ? "⇧⌘" : "Ctrl+Shift+";
