# Changing this project

New here? Read [CONTEXT.md](CONTEXT.md) first, then set the project up with the [README](README.md).

## Every change gets its own branch

`main` always holds a version that works. Nobody, human or AI, commits to it directly. Each feature, patch or bug fix goes like this:

1. **Start a branch** from an up-to-date `main`. One branch is one piece of work.

   ```bash
   git switch main
   ```

   ```bash
   git switch -c fix/captions-overlap
   ```

2. **Make the change and commit it**, in steps that make sense on their own.

   ```bash
   git add -A && git commit -m "Keep captions from overlapping"
   ```

3. **Check it.** All of these must pass:

   ```bash
   npm run typecheck && npm test && npm run build
   ```

4. **Merge it into `main`**, keeping the branch visible in the history, and remove the branch:

   ```bash
   git switch main && git merge --no-ff fix/captions-overlap && git branch -d fix/captions-overlap
   ```

If the check fails, fix it on the branch. If a merge turns out to be wrong, undo it with `git revert -m 1 <merge commit>` on a new branch, not by rewriting `main`.

If the project is on a site such as GitHub: `git pull` before step 1, and for step 4 push the branch and open a pull request instead.

### Branch names

| Starts with | For |
| --- | --- |
| `feature/` | something new |
| `fix/` | something broken |
| `patch/` | small improvements, updates of packages, tidying |
| `docs/` | only documentation |

### Commit messages

One line saying what changes for whoever uses it, in the present tense: "Add square export", not "changes". Below an empty line, say why if it isn't obvious.

### What never goes into Git

`.gitignore` takes care of these: `storage/` (the user's videos), `node_modules/`, `.venv/`, `dist/`, logs, and `.env` files. Never add keys, passwords, or anyone's media. Look at `git status` before committing.

## Working on the code

| Command | Does |
| --- | --- |
| `npm run dev` | Starts the app and shows interface changes at once. Restart it after changing the server. |
| `npm run build` | Builds the interface that the launchers show |
| `npm run typecheck` | Checks types |
| `npm test` | All tests, about half a minute. Needs FFmpeg; uses throwaway storage, never yours. |
| `npx vitest run tests/sound.test.ts` | One test file |
| `npm run test:assistant` | Asks the real AI 33 questions. Uses your Claude plan. |
| `npm run docs` | Remakes [docs/code-map.md](docs/code-map.md) |

To try something without touching your own videos, start the app with another `VIDEO_STUDIO_STORAGE` and `PORT` ([settings](docs/api.md#settings)).

A bug fix comes with a test that failed before the fix. Three tests are skipped on Windows, because their stand-in programs are scripts that Windows can't start directly.

## Documentation is part of the change

- Every code file starts with a comment saying what it is for. After adding, removing or renaming files, run `npm run docs`.
- If the change affects setup, update `README.md`; a feature, `docs/user-guide.md` and `docs/how-it-works.md`; a server address, setting or stored file, `docs/api.md`; the big picture or a limit, `CONTEXT.md`.
- Comments say why, not what the next line does.

## Common changes

**A new setting on clips.** Add it in `project-schema/index.ts`, raise `SCHEMA_VERSION`, add an upgrade step in `loadProject`, and draw it in `packages/rendering`. Add a control in the Inspector or Sound panel. If the AI may set it, add it to `operations.ts`.

**A new kind of edit.** Add it to `Command` and `applyCommand` in `timeline-engine/index.ts`, with a sentence in `describe`. Never change a project any other way.

**Something new the assistant can do.** Add an operation in `agent-orchestrator/operations.ts` and its translation in `compile`. Explain it in the instructions in `assist.ts` if needed. Add a question to `tests/live/assistant.live.ts` and run `npm run test:assistant`.

**Another AI.** Implement `AiProvider` (`agent-orchestrator/provider.ts`) and add it to `providers` in `apps/server/src/index.ts`. It then appears under "Change AI". To leave Claude Code out of a shared version, remove `claudeCli` from that list.

**Another speech recogniser.** Implement `Transcriber` in the same file and use it instead of `whisper` in `apps/server/src/index.ts`.

**A new look, title, format or template.** These are only lists of settings: `looks/presets.ts`, `export/profiles.ts`, `templates/builtin.ts`.

**Something that differs per system.** Put it in `media-engine/platform.ts`.
