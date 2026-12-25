@echo off
rem Windows: double-click to open Video Studio. Close this window to quit it.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Video Studio needs Node.js. Get the LTS version from https://nodejs.org
  pause
  exit /b 1
)
node scripts\open.mjs
if errorlevel 1 pause
