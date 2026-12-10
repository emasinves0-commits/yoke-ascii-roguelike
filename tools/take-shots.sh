#!/usr/bin/env bash
# Take YOKE's 4 screenshots with headless Chrome: real renders of the
# game's own code at 1280x720, staged by ?shot= scenes. Fails loudly on
# oversize files (gate cap: 256 KiB, long side <= 1280, short side >= 480).
set -euo pipefail
cd "$(dirname "$0")/.."
CHROME="/home/hatch/.cache/puppeteer/chrome-headless-shell/linux-157.0.8103.78/chrome-headless-shell-linux64/chrome-headless-shell"
PORT=8137
node serve.ts --port $PORT > /tmp/yoke-serve.log 2>&1 &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null || true' EXIT
sleep 1.5
python3 - <<'PY'
import json
shots = json.load(open('shots.json'))
for s in shots:
    print(s['name'], s['query'])
PY
python3 - <<'PY' > /tmp/yoke-shot-list.txt
import json
for s in json.load(open('shots.json')):
    print(f"{s['name']}\t{s['query']}")
PY
while IFS=$'\t' read -r name query; do
  "$CHROME" --no-sandbox --disable-gpu --hide-scrollbars \
    --window-size=1280,720 --virtual-time-budget=15000 \
    --screenshot="screenshots/$name" "http://127.0.0.1:$PORT/$query" 2>/dev/null
  size=$(stat -c%s "screenshots/$name")
  echo "shot $name $size bytes"
  if [ "$size" -gt 262144 ]; then echo "OVERSIZE: $name"; exit 1; fi
done < /tmp/yoke-shot-list.txt
echo "ALL SHOTS OK"
