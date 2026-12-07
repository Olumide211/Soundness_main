#!/bin/bash
# Render 900 frames as 4 parallel PNG-sequence jobs (one browser/GPU process each), then encode.
cd "$(dirname "$0")/.."
BROWSER=/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell
OUT=${OUT:-/out/frames}
mkdir -p "$OUT"
ranges=("0-224" "225-449" "450-674" "675-899")
i=0
for r in "${ranges[@]}"; do
  npx remotion render src/index.ts EventHorizon "$OUT" --sequence --image-format=png --frames=$r \
    --browser-executable=$BROWSER --gl=angle --concurrency=1 --timeout=900000 > /out/render_$i.log 2>&1 &
  i=$((i+1))
done
wait
echo RENDER_DONE
