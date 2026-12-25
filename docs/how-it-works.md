# How it works

What happens behind each part of the app, and where the code for it is. Read [CONTEXT.md](../CONTEXT.md) first for the big picture. A list of every file is in [code-map.md](code-map.md).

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

## The assistant

1. The browser sends the instruction, the timeline, the selection and recent messages to the local server.
2. `packages/agent-orchestrator/assist.ts` describes the timeline to the AI, which answers with operations from a fixed list (`operations.ts`).
3. The operations are compiled to ordinary timeline commands and tried on a copy. If one fails, the AI gets one chance to correct it; otherwise nothing changes.
4. The browser applies them as a single undo step, logged with the instruction, the reason and the clip before and after. It asks first if the user wants that, if a lot would be removed, or if the timeline was edited meanwhile.

**What leaves the computer:** the instruction, file names, lengths, positions, on-screen text, measurements, the project description, and the words said in clips that have been listened to. Small still pictures from clips, only after the user presses a button that says so. Never the videos or sounds themselves.

**An AI on this computer** (`local.ts`): in the Assistant tab, **Change AI** switches to a model in LM Studio or Ollama, if its local server is running. Nothing then leaves the computer. `VIDEO_STUDIO_LOCAL_AI_URL` points to another address that uses the same "chat completions" format, and `VIDEO_STUDIO_LOCAL_AI_KEY` adds a key; with an outside address, requests do leave the computer. This was tested with a stand-in server, not yet with a real local model.

**Connecting another AI:** implement `AiProvider` (`provider.ts`: a status check and "prompt and sometimes pictures in, JSON out"), add it to `providers` in `apps/server/src/index.ts`, and it appears under **Change AI**. `VIDEO_STUDIO_AI=<id>` sets the one used until the user picks.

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
- On a Mac, H.265 and 4K use the video chip where possible. Linux and Windows always use the processor, which is slower.
- The quality check measures; it can't tell whether an edit is good.
- Projects can't be deleted from inside the app.
- Versions share the project's media instead of copying it. Removing a file from the list only hides it, so older versions keep working.
- Matching a reference's pace only shortens or lengthens clips; it doesn't add or remove any.
- Small local models make more mistakes than Claude, and only models that can see can look at footage.

## Differences between systems

All of them are in `packages/media-engine/platform.ts`; nothing else should check which system it runs on, apart from the setup scripts and the lookup of `claude` in `claude-cli.ts`.

| | macOS | Linux and Windows |
| --- | --- | --- |
| Converting video | Apple's video chip | the processor (`libx264`, `libx265`) |
| HDR to standard colour | the video chip | a colour table made by `media-engine/hdr.ts`, measured to match the Mac |
| iPhone photos (HEIC) | built-in `sips` | Python with `pillow-heif` (`media-engine/heic.py`) |
| Colour and effects while exporting | graphics chip | Windows: graphics chip. Linux: the processor, unless `VIDEO_STUDIO_GL=angle-egl` |
| Fonts offered | the ones macOS has | common Windows fonts; a font that is missing is replaced by a similar standard one |

`VIDEO_STUDIO_SOFTWARE_VIDEO=1 VIDEO_STUDIO_GL=swangle npm test` runs the tests on a Mac the way Linux works.
