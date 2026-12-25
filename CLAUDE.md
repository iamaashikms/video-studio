New to this project? Read `CONTEXT.md` first. `docs/how-it-works.md` explains each part, and `CLAW.md` is the product spec to check before architectural decisions.

## Git: a branch for every change

- Never commit to `main` directly. For every feature, patch or bug fix: `git switch -c feature/…` (or `fix/…`, `patch/…`, `docs/…`) from `main`, commit there, run the checks below, then `git switch main && git merge --no-ff <branch>` and delete the branch. The user asked for this as the standing practice, so it needs no new request each time. Details are in `CONTRIBUTING.md`.
- One branch is one piece of work. If something unrelated turns up, give it its own branch.
- Look at `git status` before committing. Never commit `storage/`, keys or anyone's media. Push only when the user asks.
- The owner isn't technical: do the Git work for them and tell them in plain words what was merged.

## Code

- All timeline changes go through `applyCommand` in `packages/timeline-engine`. Never edit project JSON another way.
- Anything visible or audible in a project is drawn in `packages/rendering/Timeline.tsx`, so preview and export stay identical.
- Never modify files in `storage/projects/*/media`; those are the user's originals.
- Changing the project format: raise `SCHEMA_VERSION` and add a migration in `loadProject`.
- Before finishing: `npm run typecheck && npm test`, then `npm run build`.
- The AI may only change a project through the operations in `packages/agent-orchestrator/operations.ts`. After changing them or the assistant's prompt, also run `npm run test:assistant`.
- Keep it running on macOS, Linux and Windows: what differs per system goes in `packages/media-engine/platform.ts`.
- Every code file starts with a comment saying what it is for. Update the documents with the code (`CONTRIBUTING.md` says which), and run `npm run docs` after adding, removing or renaming files.
- Keep the AI replaceable: nothing outside `claude-cli.ts` may depend on Claude. The user plans to share this app with people who bring their own AI.
- Pictures from the user's media may only be sent to an AI after they press a button that says so. Measuring on this computer is always fine.
- Sound never leaves the computer. The words said in clips go to the AI only as part of an assistant or plan request the user makes.
- Never override what the user locked or set by hand without asking or saying so (`handMade` in the timeline engine). Big changes keep a version first (`checkpoint`).
- Two agents may learn about one file at once: save with the footage store's `add`, not `write`.
- Notes in `storage/projects/*/footage` cost the user AI usage to make. Never delete or needlessly redo them.
