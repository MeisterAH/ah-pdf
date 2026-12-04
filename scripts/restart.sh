#!/bin/sh
# Rebuild the renderer and restart a headless test instance with remote debugging (for smoke tests).
cd "$(dirname "$0")/.."
for pid in $(pgrep -f "node_modules/electron/dist/electron --remote-debugging-port=9229"); do kill -9 "$pid"; done
while curl -s http://127.0.0.1:9229/json >/dev/null 2>&1; do sleep 0.3; done
npx vite build --logLevel error || exit 1
AH_HEADLESS=1 nohup npx electron . --remote-debugging-port=9229 "$@" > "${AH_LOG:-/tmp/ahpdf-electron.log}" 2>&1 &
until curl -s http://127.0.0.1:9229/json | grep -q '"type": "page"'; do sleep 0.5; done
sleep 2.5
