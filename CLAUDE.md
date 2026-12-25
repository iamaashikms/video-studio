Read `CLAW.md` (the product spec) before architectural decisions and `README.md` for what exists.

- All timeline changes go through `applyCommand` in `packages/timeline-engine`. Never edit project JSON another way.
- Anything visible or audible in a project is drawn in `packages/rendering/Timeline.tsx`, so preview and export stay identical.
- Never modify files in `storage/projects/*/media`; those are the user's originals.
- Changing the project format: raise `SCHEMA_VERSION` and add a migration in `loadProject`.
- Before finishing: `npm run typecheck && npm test`, then `npm run build`.
- The AI may only change a project through the operations in `packages/agent-orchestrator/operations.ts`. After changing them or the assistant's prompt, also run `npm run test:assistant`.
- Keep the AI replaceable: nothing outside `claude-cli.ts` may depend on Claude. The user plans to share this app with people who bring their own AI.
- Pictures from the user's media may only be sent to an AI after they press a button that says so. Measuring on this computer is always fine.
- Sound never leaves the computer. The words said in clips go to the AI only as part of an assistant or plan request the user makes.
- Never override what the user locked or set by hand without asking or saying so (`handMade` in the timeline engine). Big changes keep a version first (`checkpoint`).
- Two agents may learn about one file at once: save with the footage store's `add`, not `write`.
- Notes in `storage/projects/*/footage` cost the user AI usage to make. Never delete or needlessly redo them.
