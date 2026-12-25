# Code map

Every code file and its job. Made by `npm run docs` from the comment at the top of each file: change it there, not here.

## apps/server/src

- **exports.ts**: The export queue: draws what changed, puts the file together, checks it, and reports progress. One export at a time.
- **index.ts**: The local server: every address the interface talks to. Listed in docs/api.md. The work itself lives in packages/ and in the files next to this one.
- **store.ts**: Projects on disk. Each project is one folder that can be copied or backed up.
- **versions.ts**: Saved versions of a project: ones the user named, and automatic ones made before big changes and every so often.

## apps/studio/src/agent-activity

- **ActivityPanel.tsx**: The Activity tab: what the agents are really doing now, and every change ever made to this video.

## apps/studio/src

- **api.ts**: Talking to the local server: requests, uploads with progress, and the shapes of the answers.

## apps/studio/src/assistant

- **AiDialog.tsx**: "Change AI": picks which AI answers, and which model when it runs on this computer.
- **AssistantPanel.tsx**: The Assistant tab: the conversation, what each answer changed, and approving or undoing it.
- **assistant.ts**: State behind the Assistant and Activity tabs: sending instructions, following the steps, and applying the answer as one undo step.

## apps/studio/src/components

- **ui.tsx**: Small shared controls: dialogs, number boxes, sliders, choices and labelled rows.

## apps/studio/src/inspector

- **Inspector.tsx**: The Edit tab: settings of the selected clip, or of the whole video when nothing is selected.
- **Movement.tsx**: The size, position and movement settings of a clip.

## apps/studio/src/looks

- **PictureLook.tsx**: Colour, looks, LUTs, effects and transitions of a clip, and the same for the whole video.
- **TextDesigns.tsx**: Ready-made titles and the user's own saved text designs.

## apps/studio/src

- **main.tsx**: Where the interface starts: shows the home screen or the editor, plus short messages to the user.

## apps/studio/src/media-library

- **MediaLibrary.tsx**: The list of imported files: adding, sorting, searching by content, and putting them on the timeline.

## apps/studio/src/preview

- **Preview.tsx**: The player. It draws the same component as the export, so what is shown is what is exported.

## apps/studio/src/project

- **Compare.tsx**: Two versions of the video side by side.
- **ExportDialog.tsx**: The export window: formats, the check beforehand, progress, and the finished files.
- **Home.tsx**: The first screen: starting a video and opening an earlier one.
- **Overlay.tsx**: Shows whichever large window is open on top of the editor: versions, comparison or templates.
- **ShapeBar.tsx**: The menu for versions in other shapes, such as square or landscape.
- **Sidebar.tsx**: The tabs on the right: Edit, Plan, Sound, Assistant and Activity.
- **Studio.tsx**: The editor screen: puts the panels together and handles the keyboard shortcuts.
- **VersionsDialog.tsx**: The list of saved versions: saving, naming, comparing, going back.
- **formats.ts**: The shapes offered for a new video, and small facts about this computer's keyboard.
- **measureText.ts**: Measures how wide text is in the browser.
- **versions.ts**: Saving, reading and going back to versions, and which window is open on top.

## apps/studio/src/sound

- **SoundPanel.tsx**: The Sound tab: captions, cutting to the beat, and balancing.

## apps/studio/src

- **store.ts**: The state of the open video: timeline with undo, files, selection, saving. Every edit goes through `run` or `runAll` here.

## apps/studio/src/storyboard

- **FinishPanel.tsx**: "Finishing touches" in the Plan tab.
- **PlanPanel.tsx**: The Plan tab: the brief, reference videos, and the storyboard before it becomes a timeline.
- **ReferenceDialog.tsx**: Compares the user's video with a reference video.
- **plan.ts**: State behind the Plan tab: looking at footage, planning, and building the timeline from the plan.

## apps/studio/src/templates

- **TemplatesDialog.tsx**: Choosing a template, filling its slots with clips, and saving the user's own.

## apps/studio/src/timeline

- **ClipView.tsx**: How one clip looks on the timeline: filmstrip, waveform or text.
- **TimelinePanel.tsx**: The timeline: tracks, dragging, trimming, snapping, zooming and the playhead.
- **peaks.ts**: Loads the loudness data that waveforms are drawn from, once per file.

## packages/agent-orchestrator

- **assist.ts**: Turns one typed instruction into validated timeline commands.
- **claude-cli.ts**: Uses the Claude Code program installed and signed in on this computer, so usage counts against that person's own Claude plan. For personal use only: Anthropic doesn't allow apps to route other people's requests through claude.ai plans. A shared build needs a provider that takes the person's own key.
- **colour.ts**: The Colour agent's measuring step. It runs on this computer; no picture is sent anywhere.
- **director.ts**: The Creative Director plans the video as a storyboard; `boardOperations` turns the approved plan into timeline edits.
- **footage.ts**: The Footage and Reference agents: describe what is in the media from still pictures and measurements.
- **listen.ts**: The Audio agent: measures loudness and beat, and writes down speech. All of it on this computer.
- **local.ts**: An AI that runs on this computer, through any program that speaks the common "chat completions" format, such as LM Studio or Ollama. Nothing leaves the computer unless VIDEO_STUDIO_LOCAL_AI_URL points somewhere else.
- **operations.ts**: What an AI may ask for. Times are seconds. `compile` turns each operation into ordinary timeline commands, so an AI has no way to touch the project that the user doesn't also have, and every change is validated and undoable.
- **provider.ts**: The only thing the studio needs from an AI: turn a prompt, sometimes with pictures, into JSON that fits a schema. To support another AI, implement this and add it to `providers` in apps/server/src/index.ts.
- **schedule.ts**: Runs the steps of several agents in the right order. A step starts when the steps it needs are done and there is room for it, so agents that don't depend on each other work side by side without overloading the computer or the AI.
- **tasks.ts**: What all agents share: reporting real steps, and asking an AI for an answer that is checked before it is used.
- **team.ts**: Finishing a video as a team: Audio, Captions, Colour, a Reviewer and Quality Control work on one draft, which the user gets as a single change.

## packages/export

- **check.ts**: The Quality Control agent. It uses fixed rules, not an AI, so it costs nothing and never guesses.
- **finish.ts**: Turns drawn pieces and the soundtrack into the finished file, and looks at the result.
- **profiles.ts**: What a finished file can look like. Presets are only ready-made profiles.
- **segments.ts**: Cuts a video into short pieces that can be drawn separately and kept. A piece's key covers everything that can change its picture and nothing else, so after an edit only the pieces it touches are drawn again.

## packages/looks

- **commands.ts**: Transitions, looks and colour correction as ordinary timeline commands.
- **cube.ts**: Reads .cube colour files (LUTs), the format shared by Resolve, Premiere and most free look packs.
- **presets.ts**: Ready-made looks and titles. Each is only a set of ordinary settings, so everything stays adjustable.
- **reference.ts**: Measured style of a reference video next to the user's own, and edits that bring the two closer. Uses no AI.

## packages/media-engine

- **footage.ts**: Finds shot changes and measures picture and sound, all on this computer.
- **hdr.ts**: HDR to standard colour without Apple's video chip, as a colour table (LUT) for FFmpeg's `lut3d` filter, which every FFmpeg has.
- **heic.py**: Turns an iPhone photo (HEIC) into a JPEG on Linux and Windows. macOS uses its own `sips` instead. Usage: heic.py photo.heic out.jpg
- **index.ts**: Local media work through FFmpeg/FFprobe. Originals are only ever read.
- **platform.ts**: Everything that differs between macOS, Linux and Windows. Other files ask here instead of checking the system themselves.
- **speech.py**: Writes down speech with word timing, offline. Reads 16 kHz mono float samples on stdin, prints JSON.
- **speech.ts**: Offline speech recognition through faster-whisper, a free Python program. `npm run setup` installs it; platform.ts knows where to look for it.

## packages/project-schema

- **footage.ts**: What is known about a media file, and the plan made from it. Times are seconds inside the source file.
- **index.ts**: The project format. The timeline stored here is the single source of truth: the interface, the exporter and the AI agents all read and change this data. Timing rules - `start` and `duration` are timeline positions in whole frames at project.fps. - `sourceIn` is a position inside the source file, expressed in frames at project.fps and at normal speed. It may be fractional after splitting a sped-up clip. A clip consumes `duration * speed` source frames.
- **pose.ts**: Movement over time: where a clip is at a given frame, and how to change that.

## packages/rendering

- **Picture.tsx**: A video or photo with its colour, effects and slow movement.
- **Text.tsx**: Titles and captions, with their movement.
- **Timeline.tsx**: The one description of how a project looks and sounds. The editor preview and the exporter both draw this component, so an export matches the timeline.
- **entry.tsx**: Where Remotion starts when it draws an export.
- **pixels.ts**: Colour, LUT and film effects on the graphics card. One shared context serves every clip, because browsers allow only a few.
- **render.ts**: Draws pieces of the video and its soundtrack to files, with several copies of Chrome at once.
- **transitions.ts**: What both clips look like while one takes over from the other. `p` runs from 0 to 1.

## packages/sound

- **beats.ts**: Finds the beat of a piece of music from raw samples: where the sound suddenly gets stronger, how often that repeats, and the evenly spaced beats that fit best.
- **captions.ts**: Turns what is said on the timeline into editable captions.
- **mix.ts**: Matching cuts to the beat, and balancing voices against music.
- **phrases.ts**: Groups recognised words into phrases.

## packages/templates

- **builtin.ts**: Templates that come with the app, written as short lists of shots.
- **index.ts**: A template is a finished video without its media: the cuts, looks, movement, text and sound levels stay, and every clip becomes a slot to fill with new media.

## packages/timeline-engine

- **index.ts**: Every edit, whether from the mouse or an AI agent, is one of these commands. `applyCommand` never changes its input: it returns a new, validated project or throws an EditError with a message that can be shown to the user.
- **shapes.ts**: The same video in other shapes. Only framing differs; cuts, words, colours and sound are shared.

## scripts

- **code-map.mjs**: Writes docs/code-map.md from the comment at the top of every code file: `npm run docs`. Fails if a file has none.
- **open.mjs**: Starts Video Studio and opens it in the browser, on macOS, Linux and Windows. The files people double-click all run this. Sets itself up the first time. PORT picks another port; NO_OPEN=1 leaves the browser alone.
- **setup.mjs**: First-time setup, the same on macOS, Linux and Windows: `npm run setup`. Checks what must be installed by hand, then installs the rest inside this folder. Safe to run again, for example after getting a newer version. `npm run setup -- --no-python` skips speech recognition and its 0.5 GB model.

## tests

- **assistant.test.ts**: Editing by typing: allowed operations, what the AI is told, and the server and Claude Code connection with a stand-in program.
- **export.test.ts**: Export: formats, reusing pieces, the quality check, and real files compared frame by frame.
- **fixture.ts**: A small sample project that many tests start from.
- **footage.test.ts**: Looking at footage and planning a storyboard, with a stand-in for the AI.

## tests/live

- **assistant.live.ts**: Asks the real AI real questions. Uses your Claude plan, so it is not part of `npm test`: run `npm run test:assistant`.

## tests

- **looks.test.ts**: Colour, LUTs, effects and transitions, including real exported pixels.
- **platform.test.ts**: What Linux and Windows do instead of using Apple's video chip, run on whatever computer this is.
- **recovery.test.ts**: What happens when things go wrong: cancelling, bad files, other websites, damaged files.
- **server.ts**: Starts a real server on its own port with throwaway storage.
- **sound.test.ts**: Captions, beats, balancing and speech, with a stand-in for the speech program.
- **team.test.ts**: Scheduling, finishing touches, and the local AI connection against a stand-in server.
- **templates.test.ts**: Making, filling and suggesting clips for templates.
- **timeline.test.ts**: Every basic timeline edit, undo and redo, and opening older projects.
- **versions.test.ts**: Movement points, other shapes, locks and comparing versions.
- **workflow.test.ts**: Phase 1 acceptance: import 3 videos + 3 sounds, edit, save, reopen, export, and check the real file.
