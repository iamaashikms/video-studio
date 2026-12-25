#!/bin/sh
# Linux: run this to open Video Studio. Press Ctrl+C or close the terminal to quit it.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Video Studio needs Node.js 22 or 24. The README explains how to install it."; exit 1; }
exec node scripts/open.mjs
