/**
 * First-time setup, the same on macOS, Linux and Windows: `npm run setup`.
 * Checks what must be installed by hand, then installs the rest inside this
 * folder. Safe to run again, for example after getting a newer version.
 * `npm run setup -- --no-python` skips speech recognition and its 0.5 GB model.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const mac = process.platform === "darwin", windows = process.platform === "win32";
const say = (text) => console.log(`\n${text}`);
const stop = (text) => { console.error(`\n✗ ${text}\n`); process.exit(1); };
const quiet = (program, args) => spawnSync(program, args, { cwd: root, encoding: "utf8" });
/** npm is a script on Windows, which only a shell can start. */
const npm = (args) => spawnSync("npm", args, { cwd: root, stdio: "inherit", shell: windows }).status === 0;
const loud = (program, args) => spawnSync(program, args, { cwd: root, stdio: "inherit" }).status === 0;

say("1 of 4  Checking Node.js and FFmpeg");
const [major, minor] = process.versions.node.split(".").map(Number);
if (!((major === 22 && minor >= 12) || major === 24 || major >= 26)) stop(`Video Studio needs Node.js 22.12 or newer, or 24. This is ${process.versions.node}. Get the LTS version from https://nodejs.org and run this again.`);
const install = mac ? "brew install ffmpeg" : windows ? "winget install Gyan.FFmpeg   (then open a new terminal)" : "sudo apt install ffmpeg   (or your system's package manager)";
for (const tool of ["ffmpeg", "ffprobe"]) if (quiet(tool, ["-version"]).status !== 0) stop(`${tool} isn't installed. Install it with:  ${install}`);
const version = /version n?(\d+)\./.exec(quiet("ffmpeg", ["-version"]).stdout)?.[1];
if (version && Number(version) < 6) stop(`FFmpeg 6 or newer is needed; this is version ${version}. Update it with:  ${install}`);
const encoders = quiet("ffmpeg", ["-v", "error", "-encoders"]).stdout;
for (const e of ["libx264", "libx265"]) if (!encoders.includes(e)) stop(`This FFmpeg was built without ${e}. Install the full version:  ${install}`);
console.log(`Node.js ${process.versions.node} and FFmpeg ${version ?? ""} are ready.`);

say("2 of 4  Installing the app's packages");
if (!npm(["ci"])) stop("The packages couldn't be installed. Check the internet connection and run this again.");

say("3 of 4  Building the interface");
if (!npm(["run", "build"])) stop("The interface couldn't be built. The messages above say why.");

say("4 of 4  Python, for captions and iPhone photos");
if (process.argv.includes("--no-python")) console.log("Skipped. Run setup again without --no-python to add it.");
else if (!setUpPython()) console.log("\n! Captions from speech aren't set up. Everything else works. The README explains more under \"Captions\".");

say(`Done. Start the app with ${mac ? "\"Open Video Studio.command\"" : windows ? "\"Open Video Studio.bat\"" : "./open-video-studio.sh"} or:  npm run open\n`);

function setUpPython() {
  const inside = (folder) => path.join(folder, windows ? "Scripts/python.exe" : "bin/python");
  const speech = path.join(root, "packages/media-engine/speech.py"), check = (p) => existsSync(p) && quiet(p, ["-I", speech, "check", "small"]).status === 0;
  const own = inside(path.join(root, ".venv")), shared = inside(path.join(root, "../.venv"));
  // macOS reads iPhone photos itself, so there a neighbouring .venv that can listen to speech is enough.
  if (!existsSync(own) && mac && check(shared)) { console.log("Already set up, in the folder above this one."); return true; }
  if (!existsSync(own)) {
    const names = windows ? [["py", "-3.12"], ["py", "-3.13"], ["py", "-3.11"], ["python"]] : [["python3.12"], ["python3.13"], ["python3.11"], ["python3.10"], ["python3"]];
    const found = names.find(([p, ...a]) => {
      const v = /^3\.(\d+)/.exec(quiet(p, [...a, "-c", "import platform; print(platform.python_version())"]).stdout ?? "")?.[1];
      return v && Number(v) >= 10 && Number(v) <= 13;
    });
    if (!found) {
      console.log(`Python 3.10 to 3.13 wasn't found. Install it with:  ${mac ? "brew install python@3.12" : windows ? "winget install Python.Python.3.12   (then open a new terminal)" : "sudo apt install python3 python3-venv"}`);
      return false;
    }
    if (!loud(found[0], [...found.slice(1), "-m", "venv", ".venv"])) { console.log(`The Python folder couldn't be made.${mac || windows ? "" : " On Ubuntu and Debian, try:  sudo apt install python3-venv"}`); return false; }
  }
  if (!loud(own, ["-m", "pip", "install", "--disable-pip-version-check", "-q", "-r", "requirements.txt"])) return false;
  console.log("Getting the speech model (about 0.5 GB, only the first time)");
  return loud(own, ["-c", "from faster_whisper.utils import download_model; download_model('small')"]) && check(own);
}
