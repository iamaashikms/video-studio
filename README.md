# Video Studio

A video editor that runs on your own computer, with AI agents that do the tedious work. You import clips, edit them on a real timeline by hand or by typing what you want, and export finished videos. Your videos are never uploaded.

It runs on **macOS, Linux and Windows**. It was built and tested on a Mac; Linux and Windows are supported in the code but haven't been tried on real machines yet.

| Read this | For |
| --- | --- |
| This page | Installing and starting |
| [docs/user-guide.md](docs/user-guide.md) | Using the app |
| [CONTEXT.md](CONTEXT.md) | Understanding the project quickly, for a new developer or AI |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Changing the code: branches, tests, common changes |
| [docs/how-it-works.md](docs/how-it-works.md) | How each part works inside |
| [docs/api.md](docs/api.md) | Server addresses, settings, and where things are stored |
| [docs/code-map.md](docs/code-map.md) | What every code file does |
| [CLAW.md](CLAW.md) | The original product plan |

## Install

You install a few free programs once. One command then does the rest.

| Program | What for | Needed? |
| --- | --- | --- |
| [Node.js](https://nodejs.org) 22.12 or newer, 24, or 26 | runs the app | yes |
| [FFmpeg](https://ffmpeg.org) 6 or newer | reads and writes video | yes |
| [Python](https://python.org) 3.10 to 3.13 | captions from speech, iPhone photos on Linux and Windows | optional |
| [Google Chrome](https://google.com/chrome) | draws exports | optional: without it, a browser is downloaded at the first export |
| [Claude Code](https://code.claude.com), signed in, or [LM Studio](https://lmstudio.ai) / [Ollama](https://ollama.com) | the AI assistant | optional |

You also need about 1.5 GB of free space, and [Git](https://git-scm.com) if you get the project with `git clone`.

### 1. Install the programs

**macOS**, with [Homebrew](https://brew.sh), in Terminal:

```bash
brew install node@24 ffmpeg python@3.12 git && brew link --overwrite node@24
```

**Windows 10 or 11**, in PowerShell. Open a new window afterwards, so it finds them:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Gyan.FFmpeg
winget install Python.Python.3.12
winget install Git.Git
```

**Linux** (Ubuntu 24.04 or newer, Debian 13 or newer):

```bash
sudo apt update && sudo apt install ffmpeg python3 python3-venv git curl
```

The Node.js in Ubuntu's own list is often too old. Get version 24 from [nodejs.org/en/download](https://nodejs.org/en/download), which shows the commands for your system. If your Linux only has Python 3.14 or newer, install 3.12 or 3.13 next to it for captions.

### 2. Get the project

Copy the `video-studio` folder to the computer, or clone it from wherever it is hosted. Then open a terminal in that folder:

```bash
cd video-studio
```

When copying by hand, leave out `node_modules`, `.venv` and `dist`: they only work on the computer they were made on. `storage` holds your videos, so take it along if you want them.

### 3. Set it up

The same on every system:

```bash
npm run setup
```

It checks the programs above and says what to install if one is missing. Then it installs the app's packages, builds the interface, makes a Python environment in `.venv`, and downloads the speech model (about 0.5 GB). It is safe to run again.

To leave out Python and the speech model:

```bash
npm run setup -- --no-python
```

## Start

| System | How |
| --- | --- |
| macOS | double-click **Open Video Studio.command** |
| Windows | double-click **Open Video Studio.bat** |
| Linux | `./open-video-studio.sh` |
| Any | `npm run open` |

The app opens in your browser at http://127.0.0.1:4730. Keep the terminal window open while you edit; closing it quits the app.

After getting a newer version of the project, run `npm run setup` again.

## The AI assistant

Everything except the assistant, planning and descriptions of footage works without an AI. In the app: **Assistant** tab, **Change AI**.

- **Claude**: install Claude Code, run `claude` in a terminal, and sign in. It then uses your own Claude plan.
- **A free AI on your computer**: start LM Studio's local server or Ollama with a model loaded. Nothing leaves your computer. To look at footage, the model must be able to see pictures.
- **Another service** that uses the "chat completions" format: set `VIDEO_STUDIO_LOCAL_AI_URL` and `VIDEO_STUDIO_LOCAL_AI_KEY` before starting ([details](docs/api.md#settings)). Requests then do leave the computer.

What is sent to an AI: your instruction, details of the timeline, file names, words that were spoken, and, only after you press a button that says so, small still pictures. Never the videos or sounds.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| "ffmpeg isn't installed", but you installed it | Open a new terminal window. On Windows, sign out and in again if that doesn't help. |
| macOS won't open the `.command` file | Run `npm run open` in Terminal, or allow it under System Settings, Privacy & Security. |
| Linux: "Permission denied" | `chmod +x open-video-studio.sh` |
| Linux: exports fail because Chrome doesn't start | Install Google Chrome, or the [libraries Remotion lists](https://www.remotion.dev/docs/miscellaneous/linux-dependencies). |
| "Speech recognition isn't set up" | Install Python 3.10 to 3.13, then run `npm run setup` again. |
| Captions didn't download behind a company network | Set up without Python; everything else works. |
| "Video Studio seems to be open already" | It is running in another window. To use another port, set `PORT`. |
| The interface looks old after an update | Run `npm run setup` again, then reload the page. |
| Setup failed halfway | Fix what the message says and run it again. |

## Before sharing it with others

- `claude-cli`, the connection to Claude Code, uses the Claude plan of whoever is signed in on the computer. Anthropic doesn't let developers offer claude.ai sign-in in their own apps or route other people's requests through Claude plans; it asks for API keys instead ([rules](https://code.claude.com/docs/en/legal-and-compliance)). A shared version should leave it out, see [CONTRIBUTING.md](CONTRIBUTING.md#common-changes). There is no place to enter an API key in the app yet.
- [Remotion](https://www.remotion.dev/license), which draws the video, is free for individuals and companies of up to 3 people. Larger companies need a paid licence.

## Licence

[MIT](LICENSE): anyone may use, change and share this project, also commercially, as long as the copyright notice stays with it. It comes without any warranty. The programs and packages it uses keep their own licences; the one to check is Remotion's, above.
