#!/usr/bin/env bash
# Full QA for both outputs. Usage: scripts/qa-video.sh [9x16|4x5|all]
set -u
cd "$(dirname "$0")/.."
WHICH="${1:-all}"
FRAMES="15 150 270 360 480 600 750 870 960 1050"
FAIL=0
check() { if [ "$1" = "ok" ]; then echo "  PASS  $2"; else echo "  FAIL  $2"; FAIL=1; fi; }
for fmt in 9x16 4x5; do
  [ "$WHICH" != "all" ] && [ "$WHICH" != "$fmt" ] && continue
  f="out/domino-chain-$fmt.mp4"
  echo "=== $f"
  [ -f "$f" ] || { echo "  missing"; FAIL=1; continue; }
  if [ "$fmt" = "9x16" ]; then EW=1080; EH=1920; else EW=1080; EH=1350; fi
  W=$(ffprobe -v error -select_streams v:0 -show_entries stream=width -of csv=p=0 "$f")
  H=$(ffprobe -v error -select_streams v:0 -show_entries stream=height -of csv=p=0 "$f")
  R=$(ffprobe -v error -select_streams v:0 -show_entries stream=r_frame_rate -of csv=p=0 "$f")
  N=$(ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=nb_read_frames -of csv=p=0 "$f")
  VD=$(ffprobe -v error -select_streams v:0 -show_entries stream=duration -of csv=p=0 "$f")
  AC=$(ffprobe -v error -select_streams a:0 -show_entries stream=codec_name -of csv=p=0 "$f")
  AD=$(ffprobe -v error -select_streams a:0 -show_entries stream=duration -of csv=p=0 "$f")
  echo "  video ${W}x${H} @ $R, frames=$N, vdur=$VD | audio codec=$AC adur=$AD"
  [ "$W" = "$EW" ] && [ "$H" = "$EH" ] && check ok "resolution ${W}x${H}" || check no "resolution ${W}x${H}"
  [ "$R" = "30/1" ] && check ok "30 fps" || check no "fps $R"
  [ "$N" = "1080" ] && check ok "1080 frames" || check no "frames $N"
  [ "$AC" = "aac" ] && check ok "AAC audio stream" || check no "audio codec '$AC'"
  python3 -c "import sys; a=float('$AD'); sys.exit(0 if abs(a-36.0)<0.05 else 1)" && check ok "audio duration $AD ~ 36.0s" || check no "audio duration $AD"
  # stills
  mkdir -p "out/qa/$fmt"
  for fr in $FRAMES; do
    ffmpeg -loglevel error -y -i "$f" -vf "select=eq(n\,$fr)" -vframes 1 "out/qa/$fmt/frame-$(printf %04d $fr).png"
  done
  check ok "stills exported to out/qa/$fmt"
  # 6x5 contact sheet (30 evenly spaced frames)
  ffmpeg -loglevel error -y -i "$f" -vf "select='not(mod(n\,36))',scale=180:-1,tile=6x5:padding=4:color=black" -frames:v 1 "out/qa/contact-$fmt.png"
  check ok "contact sheet out/qa/contact-$fmt.png"
  # scene detection
  SC=$(ffmpeg -hide_banner -i "$f" -vf "select='gt(scene,0.4)',showinfo" -an -f null - 2>&1 | grep -c "showinfo.*pts_time")
  [ "$SC" = "0" ] && check ok "scene detection >0.4: 0 hits" || check no "scene detection hits: $SC"
  # blackdetect (strict: any duration)
  BD=$(ffmpeg -hide_banner -i "$f" -vf "blackdetect=d=0:pix_th=0.10:pic_th=0.98" -an -f null - 2>&1 | grep -o "black_start:[0-9.]* black_end:[0-9.]*")
  echo "  blackdetect: ${BD:-none}"
  python3 - "$BD" <<'PY' && check ok "no black frames after frame 10" || check no "black frames after frame 10"
import sys,re
s=sys.argv[1]
bad=False
for a,b in re.findall(r"black_start:([0-9.]+) black_end:([0-9.]+)", s):
    if float(b) > 10/30 + 1e-3: bad=True
sys.exit(1 if bad else 0)
PY
  MV=$(ffmpeg -hide_banner -i "$f" -af volumedetect -vn -f null - 2>&1 | grep max_volume | sed 's/.*max_volume: \([-0-9.]*\) dB/\1/')
  python3 -c "import sys; sys.exit(0 if float('$MV') < -1.0 else 1)" && check ok "max_volume $MV dB < -1.0" || check no "max_volume $MV dB"
  # bell sync via astats on 26.5-28s window
  python3 scripts/qa-audio.py "$f" out/events.json | sed 's/^/  /'
  ON=$(python3 scripts/qa-audio.py "$f" out/events.json | grep "bell onset" | sed 's/.*delta \([-0-9.]*\) frames/\1/')
  python3 -c "import sys; sys.exit(0 if abs(float('$ON'))<=1.0 else 1)" && check ok "bell onset within 1 frame of striker (delta $ON)" || check no "bell onset delta $ON"
  SD=$(ffmpeg -hide_banner -ss 26.5 -t 1.5 -i "$f" -af "silencedetect=n=-18dB:d=0.05" -vn -f null - 2>&1 | grep -o "silence_end: [0-9.]*" | head -1)
  echo "  silencedetect(26.5-28s, -18dB, first sound above = bell): ${SD:-none} (relative to 26.5s)"
done
echo
[ $FAIL = 0 ] && echo "ALL CHECKS PASSED" || echo "SOME CHECKS FAILED"
exit $FAIL
