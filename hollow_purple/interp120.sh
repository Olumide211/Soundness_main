#!/bin/bash
# Motion-compensated 30 -> 120 fps intermediate (ffmpeg minterpolate, mci + aobmc + bidir ME), in 4
# overlapping chunks that run in parallel. Chunk starting at source frame A: output frame j <-> source time A/30 + j/120.
# usage: interp120.sh <input.mp4> <outdir>
set -e
IN="$1"; OUT="$2"; mkdir -p "$OUT"
run() {
  local a=$1 b=$2 n=$(( $2 - $1 ))
  ffmpeg -v error -y -ss "$(python3 -c "print($a/30)")" -i "$IN" \
    -vf "trim=end_frame=$n,setpts=PTS-STARTPTS,minterpolate=fps=120:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1:scd=none" \
    -c:v libx264 -preset veryfast -crf 10 -an "$OUT/chunk_$a.mp4"
  echo "$a $b" > "$OUT/chunk_$a.done"
}
run 0 106 & run 100 211 & run 205 316 & run 310 408 &
wait
echo ALLDONE > "$OUT/all.done"
