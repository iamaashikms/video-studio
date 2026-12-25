# Server, settings and storage

The server (`apps/server/src/index.ts`) listens on `127.0.0.1` only. It refuses requests that address it by another name, and changes that come from other websites. It is meant for the app's own interface, not for the internet: there are no accounts or passwords.

## Addresses

Bodies and answers are JSON unless noted. Errors look like `{ "error": "A sentence for the user." }`: 400 invalid, 404 not found, 409 changed in another window, 507 disk full.

### Projects

| Request | Does |
| --- | --- |
| `GET /api/projects` | Lists all projects, newest first |
| `POST /api/projects` | Creates one: `{ name, brief?, width, height }` |
| `GET /api/projects/:id` | `{ project, assets }`; remakes missing preview copies |
| `PUT /api/projects/:id` | Saves. 409 if `revision` isn't the latest. |

### Media

| Request | Does |
| --- | --- |
| `GET /api/projects/:id/assets` | Lists files and whether they are ready |
| `POST /api/projects/:id/assets?name=&category=` | Uploads one file as the raw body; preparing continues afterwards |
| `PATCH /api/projects/:id/assets/:asset` | `{ category?, removed? }`. Removing only hides. |
| `GET /media/:id/:asset/:variant` | The file itself: `proxy`, `master`, `thumbs` or `peaks` |
| `GET`, `POST /api/projects/:id/luts` | Lists; adds a `.cube` file (`?name=`, text body) |
| `GET /media/:id/luts/:lut` | One LUT as text |

### Saved versions

| Request | Does |
| --- | --- |
| `GET`, `POST /api/projects/:id/versions` | Lists; saves `{ name or null, reason, project }` |
| `GET`, `PATCH`, `DELETE /api/projects/:id/versions/:version` | Reads, renames `{ name }`, deletes |

### Agents

The `POST` ones answer with one JSON object per line (`application/x-ndjson`) while they work: `{ type: "task", id, agent, label, status, detail }` for each real step, then a result or `{ type: "error", message }`. Closing the connection stops the work. They don't change the project: the browser applies the result.

| Request | Does | Uses the AI |
| --- | --- | --- |
| `POST /api/projects/:id/assistant` | One typed instruction: `{ project, request }` | yes |
| `POST /api/projects/:id/look` | Describes footage that hasn't been looked at | yes, with pictures |
| `POST /api/projects/:id/plan` | Makes a storyboard: `{ project, request }` | yes, with pictures |
| `POST /api/projects/:id/finish` | Finishing touches: `{ project, request }` | only for the second look |
| `POST /api/projects/:id/listen` | Loudness, beat and speech: `{ project, language, words, also? }` | no |
| `POST /api/projects/:id/colours` | Measures colours: `{ project, also? }` | no |
| `GET /api/projects/:id/footage` | Notes about the files, and the storyboard | no |
| `PUT /api/projects/:id/storyboard` | Saves `{ board }` | no |
| `GET /api/assistant`, `GET /api/speech` | Whether the AI, and speech recognition, are ready | no |
| `GET`, `PUT /api/ai` | The AIs to choose from; chooses `{ provider, model }` | no |

### Export

| Request | Does |
| --- | --- |
| `POST /api/projects/:id/exports` | Starts one: `{ profile, gentle?, shapeId? }` (`packages/export/profiles.ts`) |
| `GET /api/projects/:id/exports` | Exports since the app was started |
| `GET`, `DELETE /api/exports/:job` | Progress; cancels |
| `POST /api/exports/:job/reveal` | Shows the file in its folder |

### Saved for all videos

`GET` and `POST /api/styles`, `/api/presets`, `/api/templates`, and `DELETE` with an id behind them: text designs, export formats, templates.

## Settings

Environment variables, read when the app starts. None is needed.

| Name | Does | Normally |
| --- | --- | --- |
| `PORT` | Where the app listens | `4730` |
| `NO_OPEN` | `1`: the launchers don't open a browser | |
| `VIDEO_STUDIO_STORAGE` | Another folder for projects and settings | `storage` |
| `VIDEO_STUDIO_AI` | The AI used until one is picked: `claude-cli` or `local` | `claude-cli` |
| `VIDEO_STUDIO_CLAUDE_MODEL` | Which Claude model | see `claude-cli.ts` |
| `VIDEO_STUDIO_CLAUDE_PATH` | Where the `claude` program is | searched for |
| `VIDEO_STUDIO_LOCAL_AI_URL` | Address of a "chat completions" service | LM Studio, then Ollama, on this computer |
| `VIDEO_STUDIO_LOCAL_AI_KEY` | Key for it. Never put it in a file that goes into Git. | |
| `VIDEO_STUDIO_PYTHON` | Another Python with the packages of `requirements.txt` | `.venv` here or one folder up |
| `VIDEO_STUDIO_SPEECH_MODEL` | Another downloaded Whisper model | `small` |
| `VIDEO_STUDIO_CHROME` | Where Chrome is | searched for |
| `VIDEO_STUDIO_GL` | How Chrome draws: `angle`, `angle-egl` or `swangle` | `swangle` on Linux, else `angle` |
| `VIDEO_STUDIO_SOFTWARE_VIDEO` | `1`: don't use the Mac's video chip | |

For one start, on macOS and Linux:

```bash
PORT=4800 VIDEO_STUDIO_STORAGE=/tmp/try npm run open
```

In PowerShell:

```powershell
$env:PORT = "4800"; $env:VIDEO_STUDIO_STORAGE = "C:\try"; npm run open
```

## Storage

```
storage/
  ai.json  text-styles.json  export-presets.json  templates.json    saved for all videos
  projects/project-…/
    project.json       the timeline and list of changes (project.json.backup is the one before)
    media.json         the imported files
    media/             the user's originals. Never change these.
    footage/           notes about each file. Making them can cost AI usage: never delete.
    storyboard.json    the plan
    luts/              colour files
    versions/          saved versions
    exports/           finished videos
    cache/             preview copies and drawn pieces. Safe to delete; made again when needed.
```

Files are written under a temporary name first and then renamed, so a crash can't leave half a file. A project folder can be copied to another computer as it is.
