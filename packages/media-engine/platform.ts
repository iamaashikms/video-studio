/** Everything that differs between macOS, Linux and Windows. Other files ask here instead of checking the system themselves. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export const MAC = process.platform === "darwin", WINDOWS = process.platform === "win32";
const APP = path.join(import.meta.dirname, "../..");

/** Apple's video chip. VIDEO_STUDIO_SOFTWARE_VIDEO=1 turns it off, to try on a Mac what other systems do. */
export const APPLE_VIDEO = MAC && !process.env.VIDEO_STUDIO_SOFTWARE_VIDEO;

/** An installed Google Chrome, or null: Remotion then downloads its own browser at the first export. */
export function chrome(): string | null {
  const places = process.env.VIDEO_STUDIO_CHROME ? [process.env.VIDEO_STUDIO_CHROME]
    : MAC ? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
    : WINDOWS ? [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA].filter((d) => d !== undefined).map((d) => path.join(d, "Google/Chrome/Application/chrome.exe"))
    : ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/opt/google/chrome/chrome"];
  return places.find((f) => existsSync(f)) ?? null;
}

/** How Chrome draws colour and effects. Linux uses the processor, because many Linux computers have no usable graphics driver. */
export const GRAPHICS = (process.env.VIDEO_STUDIO_GL ?? (MAC || WINDOWS ? "angle" : "swangle")) as "angle" | "angle-egl" | "swangle";

/** The Python that has the packages of requirements.txt, or null if it was never set up. */
export function python(): string | null {
  const program = WINDOWS ? "Scripts/python.exe" : "bin/python";
  const places = process.env.VIDEO_STUDIO_PYTHON ? [process.env.VIDEO_STUDIO_PYTHON] : [path.join(APP, ".venv", program), path.join(APP, "../.venv", program)];
  return places.find((f) => existsSync(f)) ?? null;
}

/** Shows a file in Finder or Explorer. Linux has no common way to select a file, so it opens the folder. */
export function reveal(file: string) {
  const [program, args] = MAC ? ["open", ["-R", file]] as const : WINDOWS ? ["explorer.exe", [`/select,${path.resolve(file)}`]] as const : ["xdg-open", [path.dirname(file)]] as const;
  spawn(program, args, { stdio: "ignore" }).on("error", (e) => console.warn("The folder couldn't be opened:", e.message));
}
