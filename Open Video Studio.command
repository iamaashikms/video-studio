#!/bin/zsh
# Double-click to open Video Studio. Close this window to quit it.
cd "$(dirname "$0")" || exit 1
URL="http://127.0.0.1:${PORT:-4730}"
show() { [[ -n "$NO_OPEN" ]] || open "$URL"; }
if curl -fs "$URL/api/projects" >/dev/null 2>&1; then show; exit 0; fi

export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
NVM_NODES=("$HOME"/.nvm/versions/node/*/bin(NOn))
[[ -n "$NVM_NODES[1]" ]] && export PATH="$NVM_NODES[1]:$PATH"
for tool in node ffmpeg ffprobe; do
  command -v $tool >/dev/null || { echo "Video Studio needs $tool, which isn't installed. Ask Claude to install it."; read -k1 "?Press any key to close."; exit 1; }
done
[[ -d node_modules ]] || npm ci || exit 1
[[ -f dist/index.html ]] || npm run build || exit 1
( for i in {1..100}; do curl -fs "$URL/api/projects" >/dev/null 2>&1 && { show; break; }; sleep 0.2; done ) &
echo "Video Studio is open in your browser. Keep this window open while you edit."
exec node --import tsx apps/server/src/index.ts
