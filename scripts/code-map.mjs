/** Writes docs/code-map.md from the comment at the top of every code file: `npm run docs`. Fails if a file has none. */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "apps", "packages", "scripts", "tests"], { cwd: root, encoding: "utf8" }).trim().split("\n").filter((f) => /\.(tsx?|mjs|py)$/.test(f)).sort();
let folder = "", text = "# Code map\n\nEvery code file and its job. Made by `npm run docs` from the comment at the top of each file: change it there, not here.\n";
for (const f of files) {
  const said = /^(?:\/\*\*([\s\S]*?)\*\/|"""([\s\S]*?)""")/.exec(readFileSync(path.join(root, f), "utf8"));
  if (!said) { console.error(`${f} has no comment at the top saying what it is for.`); process.exit(1); }
  if (path.posix.dirname(f) !== folder) { folder = path.posix.dirname(f); text += `\n## ${folder}\n\n`; }
  const job = (said[1] ?? said[2]).split(/\r?\n/).map((l) => l.replace(/^\s*\* ?/, "").trim()).join(" ").replace(/\s+/g, " ").trim();
  text += `- **${path.posix.basename(f)}**: ${job}\n`;
}
writeFileSync(path.join(root, "docs/code-map.md"), text);
console.log(`docs/code-map.md lists ${files.length} files.`);
