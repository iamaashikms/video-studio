# Context

For anyone, human or AI, who sees this project for the first time. Reading this page should be enough to start working. Last checked: 26 December 2026.

## What it is

Video Studio is a local-first video editor with AI agents. It is a web interface (React) served by a small server (Node.js) on the user's own computer. The user edits on a real multi-track timeline, by hand or by typing instructions. The AI changes the same timeline through the same commands, so everything stays visible, editable and undoable.

- **Who it is for:** its owner makes short horror videos for Instagram Reels and isn't technical. Explain things to them in plain words, and do the technical work for them. They plan to share the app with people who bring their own AI.
- **State:** all seven phases of the plan in [CLAW.md](CLAW.md) are built. Work now is fixes and additions.
- **Size:** about 8,000 lines of TypeScript plus tests and two small Python scripts. No database, no cloud, no accounts.

## The ideas everything follows

1. **The timeline is the only truth.** A project is one validated JSON file (`packages/project-schema`).
2. **There is one way to change it:** `applyCommand` in `packages/timeline-engine`. Mouse, keyboard, buttons and AI all use it. It returns a new project or throws an `EditError` whose text can be shown to the user.
3. **What you see is what you export.** One React component, `packages/rendering/Timeline.tsx`, draws the preview and the export.
4. **Originals are never touched.** Imported files are copied once and only read after that. Everything in `cache/` can be made again.
5. **Any AI can be used.** The app needs only "prompt, sometimes with pictures, in; JSON out" (`agent-orchestrator/provider.ts`).
6. **Nothing is pretended.** Progress shown on screen comes from real steps starting and ending. Measuring uses FFmpeg and fixed rules; AI is only used where judgement is needed.
7. **The user is in charge.** Agents don't change locked clips, and never silently replace what was set by hand. Each agent change is one undo step.

## How a typed instruction becomes an edit

```
"make the hallway darker"          apps/studio/src/assistant/assistant.ts
        | POST /api/projects/:id/assistant
        v
describe the timeline as text      packages/agent-orchestrator/assist.ts
        v
AI answers with operations         claude-cli.ts or local.ts, limited to the list in operations.ts
        v
compile() to commands, tried on a copy; one chance to correct a mistake
        v
browser applies them               apps/studio/src/store.ts  runAll -> applyCommand -> undo history
        v
preview redraws and autosaves      packages/rendering/Timeline.tsx, PUT /api/projects/:id
```

An edit by hand skips the AI: a click calls `run(command)` in `store.ts`, and the last two steps are the same.

## Where things are

| Folder | Job |
| --- | --- |
| `packages/project-schema` | The project format, with version upgrades. Start reading here. |
| `packages/timeline-engine` | All edits, undo history, comparing two timelines, other shapes |
| `packages/media-engine` | FFmpeg, speech, and everything that differs per system (`platform.ts`) |
| `packages/agent-orchestrator` | The agents: AI connections, allowed operations, planning, scheduling |
| `packages/sound`, `packages/looks`, `packages/templates` | Captions, beats and balancing; colour and titles; templates |
| `packages/rendering` | Drawing the video, for the preview and the export |
| `packages/export` | Formats, reusable pieces, the final file, the quality check |
| `apps/server` | The server, on 127.0.0.1 only: files, saving, exports |
| `apps/studio` | The interface. State is in `src/store.ts`; each folder is one panel |
| `scripts` | Setup, starting, and making the code map |
| `tests` | `*.test.ts` run with `npm test`; `live/` asks the real AI |
| `storage` | The user's videos and settings. Not in Git. Treat it as precious. |

`packages/` are plain folders imported by relative path, not separate npm packages. Code in `packages/` that the browser uses must not import Node.js modules: that means `project-schema`, `timeline-engine`, `sound`, `looks`, `templates`, most of `rendering`, and `export/profiles.ts` and `check.ts`.

More detail: [every file](docs/code-map.md), [how each part works](docs/how-it-works.md), [server addresses, settings and storage](docs/api.md).

## Words used in the code

| Word | Meaning |
| --- | --- |
| Asset | An imported file. It has a category such as footage, music or reference. |
| Clip | A piece of an asset, or a text, on a track |
| Frame | The unit of time on the timeline (`start`, `duration`). `sourceIn` is a place inside the file. AI operations and footage notes use seconds. |
| Command | One edit, in the engine's own terms (`trimClip`) |
| Operation | One edit an AI may ask for (`set_length`); compiled to commands |
| Proxy, master | Small preview copy; full-quality copy, made only if the original can't be drawn directly |
| Footage notes | What was measured, seen and heard in a file. Costly to make: never delete |
| Storyboard, "board" | The plan the AI makes before there is a timeline |
| Shape | The same video in another size, such as square |
| Version | A saved copy of the timeline to compare with or go back to |
| Look | A ready-made set of colour and effect settings |
| Checkpoint | A version saved automatically before a big change |

## Technology

Node.js, TypeScript run directly by `tsx` (the server has no build step), Express 5, Zod 4 for every format, React 19, Zustand, Tailwind 4, Vite 8, Vitest 5, Remotion 4 with Chrome for drawing, FFmpeg, and faster-whisper in Python for speech.

## Rules

They are in [CLAUDE.md](CLAUDE.md), written for AI assistants and equally true for people. The ones that matter most:

- **Never commit to `main` directly.** Every feature, patch or fix gets its own branch and is then merged. See [CONTRIBUTING.md](CONTRIBUTING.md).
- Never change or delete anything in `storage` to make code work.
- Before merging: `npm run typecheck`, `npm test`, `npm run build`.

## What isn't there, or isn't proven

- Linux and Windows support is written and its video path is tested on a Mac, but nobody has run it on those systems yet.
- No real local AI model has been tried, only a stand-in server.
- No place in the app to enter an API key. The `claude-cli` connection must be left out of a version shared with others.
- No noise removal, HDR export, or deleting of projects inside the app.
- Other limits: [docs/how-it-works.md](docs/how-it-works.md#known-limits).
