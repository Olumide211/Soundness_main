# Resumable 4:5 render: JPEG frame sequence in chunks (same jpeg q92 Remotion uses internally),
# then x264 encode + the shared AAC track. Re-run after any restart; it continues where it stopped.
cd /home/user/Soundness_main
D=out/seq-4x5; mkdir -p $D
while :; do
  next=0
  while [ -f "$D/f-$(printf %04d $next).jpeg" ]; do next=$((next+1)); done
  [ $next -ge 1080 ] && break
  end=$((next+89)); [ $end -gt 1079 ] && end=1079
  rm -rf $D/tmp; mkdir -p $D/tmp
  npx remotion render src/index.ts PressTest4x5 $D/tmp --sequence --image-format=jpeg --jpeg-quality=92 --frames=$next-$end --concurrency=4 --timeout=300000 >> out/prender-4x5-seq.log 2>&1 || { echo "chunk $next-$end failed" >> out/prender45.status; sleep 5; }
  for fpath in $D/tmp/*.jpeg; do n=$(basename $fpath | grep -o '[0-9]*' | tail -1); n=$((10#$n)); mv "$fpath" "$D/f-$(printf %04d $n).jpeg"; done
  echo "$(date -u +%H:%M) done through $end" >> out/prender45.status
done
ffmpeg -hide_banner -loglevel error -y -framerate 30 -i $D/f-%04d.jpeg -i out/press-test-9x16.mp4 -map 0:v -map 1:a -c:v libx264 -crf 16 -preset slow -pix_fmt yuv420p -c:a copy -movflags +faststart out/press-test-4x5.mp4
echo "ENCODED exit=$?" >> out/prender45.status
