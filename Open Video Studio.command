#!/bin/zsh
# macOS: double-click to open Video Studio. Close this window to quit it.
cd "$(dirname "$0")" || exit 1
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
NVM_NODES=("$HOME"/.nvm/versions/node/*/bin(NOn))
[[ -n "$NVM_NODES[1]" ]] && export PATH="$NVM_NODES[1]:$PATH"
command -v node >/dev/null || { echo "Video Studio needs Node.js. Get the LTS version from https://nodejs.org"; read -k1 "?Press any key to close."; exit 1; }
node scripts/open.mjs || read -k1 "?Press any key to close."
