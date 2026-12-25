/**
 * Starts Video Studio and opens it in the browser, on macOS, Linux and Windows.
 * The launchers people double-click all run this. Sets itself up the first time.
 * PORT picks another port; NO_OPEN=1 leaves the browser alone.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, ".."), url = `http://127.0.0.1:${process.env.PORT ?? 4730}`;
const running = () => fetch(`${url}/api/projects`).then((r) => r.ok, () => false);
function show() {
  if (process.env.NO_OPEN) return;
  const [program, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["explorer.exe", [url]] : ["xdg-open", [url]];
  spawn(program, args, { stdio: "ignore" }).on("error", () => console.log(`Open ${url} in your browser.`));
}

if (await running()) show();
else {
  if (!existsSync(path.join(root, "node_modules")) || !existsSync(path.join(root, "dist/index.html"))) {
    console.log("Setting up Video Studio for the first time. This takes a few minutes.");
    if (spawnSync(process.execPath, [path.join(import.meta.dirname, "setup.mjs")], { stdio: "inherit" }).status !== 0) process.exit(1);
  }
  for (const tool of ["ffmpeg", "ffprobe"]) if (spawnSync(tool, ["-version"]).status !== 0) { console.error(`Video Studio needs ${tool}, which isn't installed. The README explains how to install it.`); process.exit(1); }
  const server = spawn(process.execPath, ["--import", "tsx", "apps/server/src/index.ts"], { cwd: root, stdio: "inherit" });
  server.on("exit", (code) => process.exit(code ?? 0));
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => server.kill());
  for (let i = 0; i < 150; i++) {
    if (await running()) { show(); console.log("Video Studio is open in your browser. Keep this window open while you edit."); break; }
    await new Promise((r) => setTimeout(r, 200));
  }
}
