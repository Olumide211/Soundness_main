#!/bin/bash
# HOLLOW PURPLE: full pipeline. usage: run_all.sh <input.mp4> <gojo.mp3> [outdir=/out]
# Needs: python deps (see PLAN.md), /work/hand_landmarker.task (+ extracted /work/hlm/*.tflite), ffmpeg, tesseract.
set -euo pipefail
IN="$1"; GOJO="$2"; OUT="${3:-/out}"; W=/work; H="$(cd "$(dirname "$0")" && pwd)"
cd "$H"
cp "$IN" $W/input.mp4; cp "$GOJO" $W/gojo.mp3
python3 track.py $W/input.mp4 $W/track_src.json                      # 1a tracking (+ ROI fallback), One-Euro, gap fill
python3 gestures.py $W/track_src.json $W/track.json                  # 1b gesture states (hysteresis, forward-only)
python3 analyze_audio.py $W/gojo.mp3 $W/input.mp4 $W/track.json $W/sync.json   # 1c/1d words, blast, snap
[ -f $W/mi/all.done ] || ./interp120.sh $W/input.mp4 $W/mi          # 120 fps motion-compensated intermediate
python3 timemap.py $W/track.json $W/sync.json $W/timemap.json        # 2 time map
python3 retime.py $W/input.mp4 $W/timemap.json $W/track.json $W/plate_nearest.mp4 $W/track_out.json nearest
python3 master_audio.py $W/gojo.mp3 $W/input.mp4 $W/sync.json $W/timemap.json $W/master.wav $W/audio_report.json $W/flam.png
python3 debug_render.py $W/plate_nearest.mp4 $W/track_out.json $W/sync.json $W/timemap.json $W/master.wav $W/preview_sync.mp4 preview
python3 retime.py $W/input.mp4 $W/timemap.json $W/track.json $W/plate.mp4 $W/track_out.json $W/mi
python3 render_fx.py $W/plate.mp4 $W/track_out.json $W/sync.json $W/timemap.json $W/fx_square.mkv $W/overlay.mov   # 3 FX
python3 export.py $W/fx_square.mkv $W/master.wav $W/track_out.json $W/timemap.json $W/overlay.mov "$OUT"
python3 debug_render.py $W/plate.mp4 $W/track_out.json $W/sync.json $W/timemap.json $W/master.wav $W/debug_raw.mp4 debug
ffmpeg -v error -y -i $W/debug_raw.mp4 -c:v libx264 -crf 20 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart "$OUT/debug.mp4"
python3 qa.py "$OUT"                                                 # 5 QA (exit 1 on any failure)
python3 report.py "$OUT"
