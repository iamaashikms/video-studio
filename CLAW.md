CLAW.md — AI-Powered Video Editing Studio
1. Project Vision

Build a local-first, AI-powered, multi-agent video editing studio for personal video creation and social media publishing.

The application should behave like a professional video editor with an intelligent team of AI agents working alongside the user.

The user provides raw footage, optional reference videos, audio files, images, and natural-language instructions. The agents analyze the inputs, plan the edit, perform editing operations, and continuously update a visual editing interface.

The user must always be able to:

Watch the editing process as it happens.
Inspect every editing decision.
Manually edit every part of the timeline.
Give additional instructions using natural language.
Undo, redo, and revert AI changes.
Export production-ready videos in multiple aspect ratios.

Core philosophy: AI does the tedious work. The user retains creative control.

Do not build an application that simply generates a final MP4. Build a genuine, editable, non-destructive video editing environment.

2. Product Requirements
Primary use cases
Personal video editing.
Instagram Reels and short-form content.
Travel and lifestyle videos.
Cinematic storytelling.
Talking-head videos.
Montage and music-based edits.
Reference-video recreation and inspiration.
Repurposing one video into multiple formats.
Supported video formats

The application must support multiple aspect ratios.

Format	Aspect ratio	Typical use
Landscape	16:9	YouTube, personal videos
Portrait	9:16	Instagram Reels
Square	1:1	Instagram feed
Custom	User-defined	Other platforms

Allow the user to create different versions of the same project without duplicating the entire editing workflow.

For example, one landscape project should be adaptable into a portrait version with independently adjustable framing, text positioning, and captions.

3. Input System

Build an intuitive project creation screen.

The user should not be required to provide every possible asset. Only raw footage and a basic description should be sufficient to start.

Input categories

Required / primary input

Raw video footage.
A rough description of the desired result or creative direction.

Optional inputs

Reference video.
Background music.
Sound effects.
Voice-over recordings.
Images and graphics.
Brand assets.
Logo.
Fonts.
Existing captions or scripts.
Editing instructions.
Desired duration.
Desired aspect ratio.
Preferred editing style.
Input management UI

Create a media asset panel with categories:

Raw Footage
Reference Videos
Music
Sound Effects
Voiceovers
Images
Graphics
Other Assets

Requirements:

Drag-and-drop upload.
Multiple file uploads.
Asset previews.
Video thumbnails.
Audio waveforms.
Duration and resolution information.
File metadata.
Asset replacement.
Remove and restore functionality.
Duplicate detection.
Clear indication of which assets are being used in the project.

Never require optional assets.

If no reference video is provided, the agents should make creative decisions using the user's instructions and available footage.

If no music is provided, recommend suitable options but do not automatically purchase or download copyrighted music.

4. Multi-Agent Architecture

Create a team of specialized agents controlled by a central orchestrator.

Agents should have separate responsibilities, clearly defined inputs and outputs, and access to shared project state.

Avoid creating too many independent agents. Combine responsibilities where appropriate and invoke specialist agents only when needed.

Agent 1: Project Director / Orchestrator

The central coordinator.

Responsibilities:

Understand the user's creative brief.
Analyze available inputs.
Break the project into editing tasks.
Assign tasks to appropriate agents.
Manage task dependencies.
Track progress.
Resolve conflicting suggestions.
Maintain project consistency.
Coordinate revisions.
Communicate progress to the UI.

The orchestrator should never overwrite user-approved decisions without permission.

Agent 2: Footage Analysis Agent

Responsibilities:

Analyze all raw footage.
Generate thumbnails.
Identify scene changes.
Detect important visual moments.
Identify people, objects, and environments where appropriate.
Identify camera movement.
Detect blurry or unusable footage.
Identify potential opening and closing shots.
Generate searchable footage descriptions.
Produce a clip-level index.

Output: structured footage metadata and useful candidate segments.

Agent 3: Reference Analysis Agent

Responsibilities:

Analyze an optional reference video.
Identify its editing style.
Estimate pacing and shot duration.
Study transitions.
Analyze text placement.
Analyze typography and colors.
Analyze music and sound design.
Identify storytelling structure.
Create a reference breakdown.

Important: Treat reference videos as creative guidance, not instructions to copy protected assets or reproduce another creator's work exactly.

Allow the user to select which aspects of the reference should influence the final video.

Agent 4: Creative Director Agent

Responsibilities:

Understand the creative brief.
Develop a storytelling approach.
Propose a beginning, middle, and ending.
Determine the emotional direction.
Recommend shot sequences.
Suggest pacing.
Decide where text is useful.
Recommend transitions and visual effects.
Create an editing blueprint.

Produce a storyboard before major editing begins.

Agent 5: Video Editing Agent

Responsibilities:

Select footage segments.
Trim clips.
Split clips.
Reorder shots.
Remove unnecessary footage.
Create jump cuts.
Adjust clip speed.
Create montages.
Synchronize cuts with music.
Apply transitions.
Manage timeline tracks.

All operations must modify the actual editable project timeline.

Agent 6: Audio and Sound Design Agent

Responsibilities:

Analyze provided audio.
Identify music sections and beats.
Synchronize footage with music.
Add sound effects.
Adjust volume.
Apply fades.
Reduce unwanted background noise.
Balance dialogue and music.
Avoid clipping.
Create a consistent audio mix.

Support multiple audio tracks.

The user must be able to control every audio clip independently.

Agent 7: Caption and Transcription Agent

Responsibilities:

Transcribe spoken dialogue.
Generate subtitles.
Generate word-level timestamps where supported.
Identify speaker changes where appropriate.
Correct punctuation.
Support multilingual captions.
Create animated captions.
Highlight important words.
Support different caption styles.

Allow manual editing of every caption and its timing.

Agent 8: Motion Graphics and Typography Agent

Responsibilities:

Create opening titles.
Add lower thirds.
Add animated text.
Add callouts.
Create end cards.
Apply text animations.
Add graphic overlays.
Manage typography.
Maintain visual consistency.

Support reusable text presets and user-defined styles.

Agent 9: Color and Visual Enhancement Agent

Responsibilities:

Analyze footage exposure.
Adjust contrast.
Balance colors.
Correct white balance.
Apply consistent color grading.
Support LUTs.
Adjust saturation.
Manage individual clip appearance.

Avoid aggressive automatic grading.

Always preserve the original footage.

Agent 10: Quality Control Agent

Responsibilities:

Review the edited video.
Detect black frames.
Detect unexpected gaps.
Check audio clipping.
Check caption timing.
Check aspect ratio.
Detect text outside safe areas.
Check transitions.
Identify abrupt audio endings.
Validate final export settings.

The agent should produce a quality report before final export.

5. Agent Skills System

Create reusable skills that agents can invoke as needed.

Skills must be modular, documented, and independently testable.

Core video skills
video-analysis
video-trimming
video-cutting
video-splitting
clip-reordering
scene-detection
shot-selection
speed-adjustment
slow-motion
time-remapping
aspect-ratio-conversion
video-cropping
reframing
stabilization
transition-management
video-composition
video-rendering
Audio skills
audio-extraction
audio-trimming
audio-mixing
audio-normalization
audio-fades
audio-ducking
beat-detection
beat-synchronization
sound-effects-placement
noise-reduction
voice-enhancement
audio-synchronization
waveform-generation
Caption and text skills
speech-to-text
subtitle-generation
word-level-timestamps
caption-styling
caption-positioning
animated-typography
text-overlay
title-generation
multilingual-subtitles
Visual skills
color-correction
color-grading
LUT-application
motion-graphics
keyframe-animation
image-overlay
background-removal
visual-effects
transition-design
safe-area-validation
Creative skills
storytelling
cinematic-editing
reference-video-analysis
montage-creation
pacing-analysis
music-selection
shot-matching
visual-consistency
social-media-repurposing
UI/UX skill

Create a dedicated video-editor-ui-ux skill.

This is a critical skill, not an optional enhancement.

The skill must ensure:

Professional editing experience.
Minimal visual clutter.
Intuitive navigation.
Clear visual hierarchy.
Useful keyboard shortcuts.
Smooth timeline interaction.
Responsive controls.
Easy-to-understand editing operations.
Accessible controls.
Consistent design language.
Helpful empty states.
Contextual tooltips.
Clear progress indicators.

The interface must be usable by someone who does not understand professional video-editing terminology.

Engineering skills
ffmpeg-video-processing
ffprobe-media-inspection
remotion-composition
remotion-rendering
react-timeline-development
typescript
media-asset-management
project-state-management
local-media-processing
video-performance-optimization
automated-video-testing
6. Main UI Design

Build a professional editing environment inspired by OpenFilm, OpenChatCut, HyperFrames, and established video editing applications.

The interface should feel modern, clean, intuitive, and responsive.

Avoid making it look like a developer dashboard.

Main workspace layout

Organize the screen into five main regions.

A. Left sidebar — Project and assets

Contains:

Project browser.
Media library.
Raw footage.
Reference videos.
Audio assets.
Images.
Graphics.
Templates.
Generated assets.

B. Center — Video preview

A large video preview with:

Play and pause.
Frame stepping.
Timeline scrubbing.
Playback speed.
Full-screen preview.
Aspect-ratio switching.
Safe-area guides.
Selected element highlighting.

Allow the user to select an element directly inside the preview.

For example, clicking a caption should select the corresponding caption on the timeline and open its editing controls.

C. Bottom — Professional timeline

This is one of the most important parts of the application.

Create a multi-track timeline.

Suggested tracks:

Main Video
Secondary Video / B-roll
Overlay Video
Text and Titles
Captions
Background Music
Sound Effects
Voice-over
Additional Audio

Timeline features:

Drag and drop.
Trim handles.
Split clips.
Move clips.
Resize clips.
Snap to playhead.
Snap to adjacent clips.
Zoom in and out.
Track locking.
Track visibility.
Mute and solo.
Waveform visualization.
Clip thumbnails.
Clip labels.
Transition visualization.
Keyframe editing.
Undo and redo.

Every editing operation must be reflected visually.

D. Right sidebar — Properties inspector

When an element is selected, show relevant properties.

For a video clip:

Start and end time.
Duration.
Crop.
Position.
Scale.
Rotation.
Speed.
Opacity.
Volume.
Color settings.
Effects.

For text:

Content.
Font.
Font size.
Weight.
Color.
Position.
Alignment.
Animation.
Duration.
Background.

For captions:

Caption text.
Start time.
End time.
Style.
Highlighted words.
Position.

For audio:

Volume.
Fade in.
Fade out.
Start time.
End time.
Speed.
Audio effects.

E. AI Assistant — Natural-language editing

Create an AI instruction panel accessible from the workspace.

The user should be able to write instructions such as:

"Make the opening more cinematic."
"Remove the boring parts."
"Make the first five seconds more engaging."
"Synchronize these clips with the music."
"Add subtitles to the entire video."
"Use white captions with a black shadow."
"Move this text slightly higher."
"Make the music quieter when I speak."
"Convert this project to 9:16."
"Make the transitions more subtle."
"Use more close-up shots."
"Make the ending slower."

The agent must understand the currently selected clip, track, time range, and element.

Provide context-aware instructions.

The user should also be able to select a section of the timeline and request a change specifically to that section.

7. Live Agent Activity and Transparency

The user must be able to see what the agents are doing.

Create an Agent Activity panel.

Display:

Agent name.
Current task.
Task status.
Progress.
Related timeline element.
Changes made.
Warnings.
Pending approval.
Completed operations.

Example:

Project Director — Completed creative plan.

Footage Agent — Analyzing 18 video clips.

Editing Agent — Selecting opening shots.

Audio Agent — Detecting music beats.

Caption Agent — Generating subtitles.

Motion Graphics Agent — Preparing title animation.

QC Agent — Waiting for first render.

Use clear statuses:

Waiting
Running
Completed
Needs approval
Failed

Allow the user to inspect the proposed changes before applying them when appropriate.

Never show fake progress percentages. Progress should come from real task updates.

8. Editing Workflow

Implement the following workflow.

Phase 1: Create project

The user creates a project and provides:

Raw footage.
Creative direction.
Optional reference video.
Optional music.
Optional sound effects.
Desired output format.
Phase 2: Analyze inputs

The system:

Inspects media.
Generates thumbnails.
Extracts metadata.
Analyzes scenes.
Analyzes audio.
Processes reference footage if supplied.
Phase 3: Creative planning

The Creative Director generates:

Video structure.
Storyboard.
Proposed sequence.
Pacing.
Music approach.
Text and caption plan.
Transition suggestions.

Show the storyboard in the UI.

Phase 4: Timeline creation

The Editing Agent creates an initial editable timeline.

Each operation must be represented as structured project data.

The user can inspect:

Selected footage.
Trimmed sections.
Clip positions.
Transitions.
Text overlays.
Captions.
Audio placement.
Phase 5: Automated enhancements

Invoke the relevant specialist agents.

Possible operations:

Add captions.
Add sound effects.
Synchronize music.
Apply color correction.
Add titles.
Add motion graphics.
Improve pacing.
Phase 6: Preview and revision

Render low-resolution previews quickly.

Allow the user to give additional instructions or edit the timeline manually.

Every new instruction should update the existing project instead of unnecessarily rebuilding it.

Phase 7: Quality control

Run automated checks and show any problems.

Phase 8: Export

Export the final video in the selected format.

Support:

MP4.
H.264.
H.265 where supported.
1080p.
4K where hardware permits.
16:9.
9:16.
1:1.
Custom dimensions.

Allow different export versions from the same project.

9. Natural-Language Editing Architecture

Natural-language editing must be a first-class feature.

Do not allow agents to make arbitrary changes to project files without a controlled editing interface.

Create a structured edit-command system.

Example:

User instruction:

"Make this clip slower and increase the music volume slightly."

The AI should convert this into structured operations:

Identify the selected clip.
Change its playback speed.
Identify the relevant music track.
Adjust its volume.
Validate both changes.
Update the timeline.
Record the operation in edit history.

All operations must be:

Structured.
Validated.
Reversible.
Logged.
Associated with project elements.

Use stable IDs for tracks, clips, captions, transitions, and effects.

If an instruction is ambiguous, ask for clarification rather than guessing.

10. Canonical Project Data Model

The project timeline is the source of truth.

Use a structured project representation that can be edited by both agents and the UI.

Suggested conceptual structure:

json
{
  "project": {
    "id": "project-id",
    "name": "My Video",
    "frameRate": 30,
    "width": 1080,
    "height": 1920,
    "duration": 60
  },
  "assets": [],
  "tracks": [
    {
      "id": "video-main",
      "type": "video",
      "clips": []
    },
    {
      "id": "music",
      "type": "audio",
      "clips": []
    },
    {
      "id": "captions",
      "type": "caption",
      "clips": []
    },
    {
      "id": "titles",
      "type": "text",
      "clips": []
    }
  ],
  "transitions": [],
  "effects": [],
  "keyframes": [],
  "editHistory": []
}


The example is illustrative. Define proper TypeScript schemas, validation, versioning, and migrations before implementation.

Important:

Use frame-based timing internally.
Preserve source media references.
Separate source time from timeline time.
Support overlapping clips.
Support multiple tracks.
Store all editing parameters.
Preserve project versions.
Support non-destructive editing.
11. Recommended Technical Stack

Keep the stack minimal. Prefer proven tools and existing open-source capabilities over building everything from scratch.

Frontend
React.
TypeScript.
Vite.
Tailwind CSS.
A lightweight component library.
Zustand or another lightweight state-management solution.
Video processing
FFmpeg.
FFprobe.
Remotion.

Responsibilities:

FFmpeg:

Cutting.
Trimming.
Audio processing.
Encoding.
Media conversion.
Proxy generation.
Thumbnail extraction.
Final media processing.

FFprobe:

Media metadata.
Duration.
Resolution.
Frame rate.
Audio stream information.

Remotion:

Video composition.
Animated text.
Captions.
Motion graphics.
Transitions.
Programmatic rendering.

Do not introduce a second full rendering engine without a demonstrated requirement.

Agent orchestration

Use a lightweight agent orchestration layer.

Requirements:

Task queues.
Agent delegation.
Shared project context.
Tool execution.
Structured responses.
Task dependencies.
Cancellation.
Retry handling.
Progress events.

Use MCP-compatible tools where they provide meaningful interoperability.

Do not make the entire application dependent on a single AI provider.

Storage

Prefer local storage for:

Original media.
Project files.
Proxies.
Thumbnails.
Waveforms.
Generated assets.
Rendered previews.
Exported videos.

Use SQLite for structured project metadata if needed.

Keep project media organized in predictable folders.

Desktop support

Prefer a local-first web application initially.

If native desktop integration is required, use Tauri rather than introducing a heavyweight desktop framework without a clear reason.

12. Performance and Resource Optimization

Performance is a core requirement.

The application should consume the minimum reasonable CPU, GPU, memory, disk space, and network resources.

Implement:

Proxy video generation.
Lazy thumbnail loading.
Thumbnail caching.
Waveform caching.
Incremental rendering.
Background processing.
Limited concurrent agent tasks.
Task cancellation.
Reuse of analyzed footage metadata.
Avoiding unnecessary full-resolution renders.
Reuse of previously rendered compositions.
Hardware-accelerated encoding where available.
Efficient timeline virtualization.

Do not repeatedly analyze footage that has not changed.

Do not render the complete video after every minor edit.

Use low-resolution previews during editing and full-quality rendering only when needed.

Provide resource-aware settings for lower-powered machines.

Agents should not all run simultaneously by default. Schedule work according to dependencies and available resources.

13. Reference Video and Style Matching

A user should be able to provide a reference video and select what they want to learn from it.

For example:

Match pacing.
Match caption style.
Match color palette.
Match transition style.
Match storytelling structure.
Match camera movement patterns.
Match music synchronization.

Do not automatically reproduce every characteristic of a reference.

Allow the user to combine their own footage with the selected stylistic characteristics.

Provide a reference comparison view.

14. Versioning and User Control

Implement proper editing history.

Requirements:

Undo.
Redo.
Named versions.
Automatic checkpoints.
Restore previous versions.
Compare revisions.
Accept or reject agent changes.
Lock individual clips or tracks.
Protect manually edited elements.

When an agent modifies an element, record:

Previous state.
New state.
Agent responsible.
Reason for change.
Timestamp.
Related instruction.

Never overwrite original source footage.

Never silently discard manual edits.

15. User Experience Principles

The UI should follow these principles:

The editing timeline is the center of the application.
The AI assistant is always accessible.
Agent activity is visible but not distracting.
Manual editing is always possible.
Every AI-generated change is inspectable.
Important actions should be reversible.
Advanced features should not overwhelm beginners.
Preview performance should feel responsive.
Common editing actions should require minimal clicks.
The application should feel like a creative workspace, not a chat interface with a video attached.

Use a polished dark editing interface with:

Subtle borders.
Clear typography.
Consistent spacing.
Intuitive icons.
Good contrast.
Contextual controls.
Minimal unnecessary decoration.

Provide beginner-friendly tooltips and optional advanced editing controls.

16. Suggested Project Structure

Organize the codebase into modular packages.

text
video-studio/
│
├── CLAW.md
├── README.md
├── package.json
│
├── apps/
│   └── studio/
│       ├── src/
│       │   ├── components/
│       │   ├── timeline/
│       │   ├── preview/
│       │   ├── media-library/
│       │   ├── inspector/
│       │   ├── assistant/
│       │   ├── agent-activity/
│       │   └── project/
│       │
│       └── index.html
│
├── packages/
│   ├── project-schema/
│   ├── timeline-engine/
│   ├── media-engine/
│   ├── rendering/
│   ├── audio-engine/
│   ├── agent-orchestrator/
│   ├── agent-tools/
│   └── shared/
│
├── agents/
│   ├── orchestrator/
│   ├── footage-analysis/
│   ├── reference-analysis/
│   ├── creative-director/
│   ├── video-editor/
│   ├── audio-designer/
│   ├── captions/
│   ├── motion-graphics/
│   ├── color-grading/
│   └── quality-control/
│
├── skills/
│   ├── video-editing/
│   ├── ffmpeg/
│   ├── audio-editing/
│   ├── captions/
│   ├── motion-graphics/
│   ├── storytelling/
│   ├── reference-analysis/
│   ├── remotion/
│   └── video-editor-ui-ux/
│
├── storage/
├── examples/
├── tests/
└── docs/


Adjust this structure as implementation requirements become clearer. Avoid unnecessary packages and duplicated responsibilities.

17. Implementation Roadmap

Build incrementally. Do not attempt to implement all agents and professional editing capabilities simultaneously.

Phase 1 — Working video editor foundation

Priority: Build a usable editing application first.

Implement:

Project creation.
Media upload.
Media library.
Video preview.
Multi-track timeline.
Basic clip trimming.
Splitting.
Reordering.
Audio tracks.
Text overlays.
Project saving.
Basic export.

Acceptance criteria:

A user can import three video files and three audio files, place them on a timeline, trim them, add text, preview the result, save the project, and export an MP4.

Phase 2 — Natural-language editing

Implement:

AI assistant.
Structured edit commands.
Selected-element context.
Timeline-aware instructions.
Undo and redo.
Edit history.
Agent activity panel.

Acceptance criteria:

A user can select a clip and instruct the AI to shorten it, change its position, or adjust its speed. The timeline updates and the change is reversible.

Phase 3 — Intelligent video editing

Implement:

Footage analysis.
Scene detection.
Reference video analysis.
Creative Director.
Automated clip selection.
Storyboard.
Initial timeline generation.

Acceptance criteria:

The user can upload raw footage and a brief, then receive a proposed editable timeline.

Phase 4 — Audio and captions

Implement:

Automatic transcription.
Captions.
Word-level timing.
Audio synchronization.
Beat detection.
Sound effects.
Audio mixing.
Volume automation.

Acceptance criteria:

The system can generate captions, add background music, synchronize selected cuts with music, and provide editable audio tracks.

Phase 5 — Motion graphics and visual enhancement

Implement:

Animated typography.
Titles.
Transitions.
Motion graphics.
Color correction.
LUT support.
Visual effects.
Phase 6 — Professional export and optimization

Implement:

Multiple aspect ratios.
Multiple export profiles.
Proxy workflow.
Incremental rendering.
Hardware acceleration.
QC agent.
Export presets.
Phase 7 — Advanced creative workflows

Implement:

Multiple social media versions.
Reference-based editing.
Reusable templates.
Advanced keyframes.
Project version comparisons.
Advanced agent collaboration.
Optional local AI models.
18. Testing and Quality Requirements

Create automated tests for:

Timeline operations.
Project serialization.
Undo and redo.
Frame timing.
Audio synchronization.
Caption timing.
Aspect-ratio conversion.
Export correctness.
Agent tool validation.
Concurrent task handling.
Project recovery.

Create sample projects for regression testing.

A rendered video must match the editable timeline.

The UI must never report an operation as completed before the underlying media or project state has actually been updated.

19. Development Rules for the Coding Agent

Follow these rules throughout development.

Read this CLAW.md before making architectural decisions.
Inspect existing project files before creating new ones.
Prefer modifying existing components over duplicating functionality.
Use established libraries where appropriate.
Keep dependencies minimal.
Keep agent responsibilities modular.
Never make the final video the only saved output.
Maintain a real editable project.
Preserve original media.
Make all editing operations reversible.
Keep the UI synchronized with project state.
Avoid hardcoded demo behavior in production functionality.
Never fake agent progress or successful rendering.
Write tests for critical editing operations.
Document all external dependencies.
Ensure optional AI providers can be replaced.
Do not introduce paid APIs as mandatory dependencies.
Never make cloud processing mandatory for basic editing.
Optimize before introducing resource-intensive services.
Prioritize a complete working workflow over a large collection of incomplete features.
20. Definition of Done

The project should eventually satisfy this end-to-end scenario:

The user opens the application.
Creates a new project.
Uploads three raw video clips.
Optionally uploads a reference video.
Optionally uploads three audio files.
Describes the desired result.
The footage agent analyzes the clips.
The reference agent analyzes the reference, if provided.
The Creative Director proposes an editing plan.
The Editing Agent creates the timeline.
The Audio Agent adds and adjusts music and sound effects.
The Caption Agent generates captions.
The Motion Graphics Agent adds titles and animations.
The user sees every operation reflected in the UI.
The user manually adjusts clips, text, captions, and audio.
The user gives further natural-language instructions.
Agents update the existing project without destroying manual work.
The QC Agent checks the project.
The user previews the video.
The user exports both 16:9 and 9:16 versions.

The result must be a professional, editable video project and not just a generated MP4.

Final Product Principle

Build a video editing studio where AI agents behave like a professional editing team, while the user acts as the creative director.

The system should be powerful enough for advanced users but simple enough for someone with no professional editing experience.

The timeline is the source of truth. The agents are collaborators. The user is always in control.
