# Video Studio

A local video editor. Double-click **Open Video Studio.command** to start it; close the Terminal window it opens to quit. Nothing is uploaded anywhere.

## Status

- **Phase 1**, the editor: projects, media import, multi-track timeline, trim, split, reorder, speed, fades, text, autosave, undo/redo, MP4 export.
- **Phase 2**, editing by typing: the Assistant tab turns instructions into timeline edits, the Activity tab shows each real step and the full edit history.
- **Phase 3**, editing from the footage: shot changes and picture quality are measured, the AI describes what is in the clips, studies a reference video, and plans a storyboard that becomes an editable timeline. Footage can be searched by what is in it.
- **Phase 4**, sound: captions made from speech with the time of every word, cuts moved to the beat, music lowered under voices, track volume, and volume that changes over time. The Sound tab has buttons for all of it, and the assistant can do it too.

- **Phase 5**, looks: transitions, colour, LUT files, effects, slow camera moves, animated titles and saved text designs. All of it is in the Edit tab, and the assistant and the planner can use it.
- **Phase 6**, export: several shapes, sizes and file types at once, saved formats, a quality check before and after, and faster exports that reuse what hasn't changed.
- **Phase 7**, versions: movement points, one video in several shapes, templates, saved versions with side-by-side comparison, matching a reference video, agents that finish a video together, and an optional AI that runs on this computer.

That is the whole roadmap of `CLAW.md`.

The AI works from still pictures, so it can miss things that happen between them. It can't hear, but it can read what was said once a clip has been listened to.

## Looking at footage and planning

1. While a file is prepared, `packages/media-engine/footage.ts` finds shot changes and measures light, blur, movement and loudness with FFmpeg. This stays on the computer.
2. When the user presses **Plan my video** or **Look at my footage**, `agent-orchestrator/footage.ts` takes small stills (at most 20 per file, 512 pixels) and asks the AI to describe them. Reference videos get a style breakdown instead and are never offered as footage.
3. The notes are saved in `storage/projects/<id>/footage`, so no file is looked at twice. Deleting that folder means looking again.
4. `agent-orchestrator/director.ts` plans a storyboard from the brief, the notes and the chosen parts of the reference style. It is checked against the real files, and saved in `storyboard.json`.
5. **Build the timeline** turns it into the same operations the assistant uses, as one undo step. Locked tracks are left alone.

## Versions, templates and movement

- **Movement** (`project-schema/pose.ts`): a clip can have points in time with a size, position, rotation and visibility. They are relative to the clip's own placement and follow it when it is trimmed, split or sped up.
- **Other shapes** (`timeline-engine/shapes.ts`): a project can hold up to 12 extra shapes, such as square or landscape. Placement and movement can differ per shape; cuts, words, colours and sound are shared.
- **Saved versions** (`apps/server/src/versions.ts`) are in `storage/projects/<id>/versions`. The app also keeps its own: about every ten minutes of editing, and before a plan, a template, an assistant change or going back. The newest 40 of those stay; named ones stay until deleted. Going back is an ordinary edit that can be undone.
- **Comparing** plays two versions side by side with a list of measured differences. The assistant's changes have the same view as "before and after".
- **Templates** (`packages/templates`) keep the cuts, looks, movement, text and sound levels of a video and turn its clips into slots. They hold no media, captions or LUT files. The user's own are in `storage/templates.json`.
- **Locks**: a locked clip or track is not changed by any agent. Assistant changes that would replace a setting made by hand ask first, and Finishing touches leaves such settings alone.
- **Reference comparison** (`looks/reference.ts`) measures shot lengths, colour and cuts on the beat, without AI, and can bring the user's pace or colours closer, one at a time.
- **Finishing touches** (`agent-orchestrator/team.ts`): several agents work on one copy, and the result arrives as one change. `schedule.ts` starts a step when the ones it needs are done, with at most two heavy steps and one AI request at a time.

## Looks

- **Transitions** belong to the clip they lead into. The earlier clip plays on underneath, or holds its last picture if its footage ends, so no clip moves and the sound still changes at the cut.
- **Colour, LUTs and most effects** are drawn on the graphics card in `rendering/pixels.ts`, the same way in the preview and the export. They are settings on the clip; the footage itself is never changed.
- **Fix colours** and **Match other clips** (`looks/commands.ts`) measure brightness and colour on this computer and write ordinary colour settings. They are careful on purpose: footage that already looks balanced is left alone.
- **Looks and title designs** (`looks/presets.ts`) are only sets of ordinary settings. Designs the user saves are in `storage/text-styles.json` and work in every video.
- **LUTs** are `.cube` files, copied into the project's `luts` folder.

## Export

- **Formats** (`export/profiles.ts`): shape, size, H.264 or H.265, and quality. Several can be made from the same video in one go. The user's own are in `storage/export-presets.json`. A different shape either crops the clips or shows the whole picture with blurred or black edges.
- **Speed**: the video is cut into short pieces (`export/segments.ts`), drawn by several copies of Chrome at once (`rendering/render.ts`). Finished pieces stay in the project's `cache/render`, so exporting again only draws what changed, and a smaller size is scaled from a larger one. The oldest are removed above 4 GB per project, and deleting the folder is safe.
- **The final file** (`export/finish.ts`) is made from the pieces by FFmpeg, which also evens out loudness (−14 LUFS) if asked. Drafts use the small preview copies.
- **Quality check** (`export/check.ts`): fixed rules, no AI. Before exporting it looks for black gaps, sound that stops suddenly, text that is cut off or behind an app's buttons, captions that go by too fast, heavy cropping and more, with a fix where one is safe. Afterwards it checks the finished file for unplanned black, missing sound and crackling.
- **Go easy on this computer** draws with one Chrome instead of up to six.

## Sound

All of this runs on the computer, without an AI service.

- **Speech** (`media-engine/speech.ts` and `speech.py`) is written down by Whisper, once per file, and kept with the footage notes. Only files on the timeline that may contain a voice are listened to. Anything that implements `Transcriber` (`agent-orchestrator/provider.ts`) can replace it.
- **Captions** (`sound/captions.ts`) are ordinary text clips on their own track that also know when each word is said. Correcting a word keeps its timing. After re-cutting speech by hand, make them again.
- **Beats** (`sound/beats.ts`) are found in music files. `sound/mix.ts` moves cuts to them by trimming or extending clips, never past the end of the footage, and moves titles, effects and captions along.
- **Balancing** (`sound/mix.ts`) uses measured loudness (LUFS) and writes ordinary volume points, which can be edited per clip.

### Speech recognition

It needs Python 3 with [faster-whisper](https://github.com/SYSTRAN/faster-whisper) (free, open source) and its `small` model, in a `.venv` folder inside this folder or the one above it. On a new computer, with `uv` installed:

```bash
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python faster-whisper
```

```bash
.venv/bin/python -c "from faster_whisper.utils import download_model; download_model('small')"
```

The second command downloads the model, about 0.5 GB. After that it works offline. `VIDEO_STUDIO_PYTHON` points to another Python, `VIDEO_STUDIO_SPEECH_MODEL` picks another downloaded model (larger ones are slower and more accurate). Everything else works without speech recognition.

## The assistant

1. The browser sends the instruction, the timeline, the selection and recent messages to the local server.
2. `packages/agent-orchestrator/assist.ts` describes the timeline to the AI, which answers with operations from a fixed list (`operations.ts`).
3. The operations are compiled to ordinary timeline commands and tried on a copy. If one fails, the AI gets one chance to correct it; otherwise nothing changes.
4. The browser applies them as a single undo step, logged with the instruction, the reason and the clip before and after. It asks first if the user wants that, if a lot would be removed, or if the timeline was edited meanwhile.

**What leaves the computer:** the instruction, file names, lengths, positions, on-screen text, measurements, the project description, and the words said in clips that have been listened to. Small still pictures from clips, only after the user presses a button that says so. Never the videos or sounds themselves.

**An AI on this computer** (`local.ts`): in the Assistant tab, **Change AI** switches to a model in LM Studio or Ollama, if its local server is running. Nothing then leaves the computer. `VIDEO_STUDIO_LOCAL_AI_URL` points to another address that uses the same "chat completions" format, and `VIDEO_STUDIO_LOCAL_AI_KEY` adds a key; with an outside address, requests do leave the computer. This was tested with a stand-in server, not yet with a real local model.

**Connecting another AI:** implement `AiProvider` (`provider.ts`: a status check and "prompt and sometimes pictures in, JSON out"), add it to `providers` in `apps/server/src/index.ts`, and it appears under **Change AI**. `VIDEO_STUDIO_AI=<id>` sets the one used until the user picks.

**Before sharing this app:** the default connection, `claude-cli`, uses the Claude plan of whoever is signed in to Claude Code on the computer. Anthropic doesn't let developers offer claude.ai sign-in in their own apps or route users' requests through Claude plans, and says to use API keys instead (https://code.claude.com/docs/en/legal-and-compliance). A shared version should leave `claude-cli` out. The local connection already lets people use their own AI; entering an API key inside the app is not built.

## How it fits together

| Folder | Job |
| --- | --- |
| `packages/project-schema` | The project format (validated, versioned, frame-based). Source of truth. |
| `packages/timeline-engine` | Every edit as a validated, logged command, plus undo history. The assistant uses these same commands. |
| `packages/media-engine` | FFmpeg/FFprobe: preview copies, filmstrips, waveforms, HDR and rotation handling. |
| `packages/agent-orchestrator` | The agents: AI connections, allowed operations, checking, scheduling. |
| `packages/sound` | Captions, beat finding, beat matching, balancing. |
| `packages/looks` | Colour looks, title designs, LUT reading, colour and reference matching. |
| `packages/templates` | Making, filling and suggesting media for templates, and the built-in ones. |
| `packages/export` | Export formats, reusable pieces, the final file, the quality check. |
| `packages/rendering` | One Remotion component draws both the preview and the export. |
| `apps/server` | Local server (127.0.0.1 only): files, saving, export jobs. |
| `apps/studio` | The React interface. |
| `storage/projects/<id>` | One folder per project: `project.json`, `media.json`, `media/` (untouched originals), `cache/` (safe to delete; remade from the originals when the project is opened), `versions/`, `exports/`. |

## Commands

`npm run dev` (live reload), `npm run build` (needed before the launcher shows interface changes), `npm test`, `npm run typecheck`, `npm run test:assistant` (asks the real AI 33 questions, using your plan).

## External dependencies

- FFmpeg and FFprobe (Homebrew), macOS `sips` for HEIC photos, VideoToolbox for HDR conversion. **macOS only** for now.
- Google Chrome renders exports. Without it Remotion downloads its own browser.
- Remotion is free for individuals and companies of up to 3 people; larger companies need a paid licence. See https://www.remotion.dev/license
- Python with faster-whisper for captions, see Speech recognition.
- Claude Code, signed in, for the assistant. Everything else works without it. `VIDEO_STUDIO_CLAUDE_MODEL` changes the model.
- React, Zustand, Zod, Express, Tailwind, Vite, lucide-react (all open source).

## Known limits

- The assistant conversation is cleared when the page is reloaded; its edits stay in the edit history.
- Undo history lasts until the project is closed. The change list is saved with the project.
- HDR footage is converted to standard colour; exports are not HDR.
- Volume tops out at 100%, so balancing turns loud things down rather than quiet things up.
- Speech recognition makes mistakes with names, mumbling and loud backgrounds. Captions can be corrected in the Sound tab.
- A beat may be counted at half or double speed. Choosing every beat, every second or only strong ones makes up for it. Music without a steady beat has none to match.
- There is no noise removal yet.
- Colour matching works from averages. It suits clips of similar scenes; very different scenes need a hand.
- LUTs made for camera log footage with a wider colour range are refused.
- Effects and transitions can't follow something that moves in the picture.
- A first full-quality 1080 x 1920 export takes roughly as long as the video itself on an M4 Pro. Changing a sound redraws no pictures; changing the look of the whole video redraws everything.
- H.265 and 4K use the Mac's video chip where it can, otherwise a slower software encoder.
- The quality check measures; it can't tell whether an edit is good.
- Projects can't be deleted from inside the app.
- Versions share the project's media instead of copying it. Removing a file from the list only hides it, so older versions keep working.
- Matching a reference's pace only shortens or lengthens clips; it doesn't add or remove any.
- Small local models make more mistakes than Claude, and only models that can see can look at footage.
