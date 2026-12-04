#!/bin/bash
# Hollow Havana launcher: serves the game on localhost so the webcam is allowed.
cd "$(dirname "$0")"
PORT=8642
URL="http://localhost:$PORT/"
echo "HOLLOW HAVANA - starting a local game server on $URL"
echo "Keep this window open while you play. Press Ctrl+C to stop."
( sleep 2; open "$URL" 2>/dev/null || xdg-open "$URL" 2>/dev/null ) &
if command -v python3 >/dev/null 2>&1; then
  python3 -m http.server "$PORT"
elif command -v python >/dev/null 2>&1; then
  python -m http.server "$PORT"
elif command -v npx >/dev/null 2>&1; then
  npx --yes http-server -p "$PORT" -c-1
else
  echo "Python 3 or Node.js is needed. Install Python from https://www.python.org/downloads/"
  read -r -p "Press Enter to close"
fi
