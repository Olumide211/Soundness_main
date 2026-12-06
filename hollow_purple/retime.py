"""Stage 2 render: build the retimed plate from the time map, and remap track.json through the same map.

Frame source for output time t -> source time s(t):
  * s within 1/8 source frame of an original frame -> the original frame (no resampling at all)
  * otherwise -> nearest frame of the 120 fps motion-compensated intermediate (minterpolate mci), i.e.
    temporal error <= 1/240 s. With mode=nearest (quick sync preview) -> nearest original frame.

usage: retime.py <input.mp4> <timemap.json> <track.json> <out_plate.mp4> <out_track.json> [mi_dir|nearest]
"""
import sys, json, os, subprocess
import numpy as np
from common import read_frames, VideoWriter, FPS

CHUNKS = [(0, 106), (100, 211), (205, 316), (310, 408)]


def remap_track(tr, src_t):
    lm = np.asarray(tr["lm"], np.float64)
    n = len(lm)
    out_lm, states, weak = [], [], []
    st = tr["state_start"]
    order = ["BLUE", "RED", "MERGE", "CHARGE", "SNAP", "FIRE"]
    for s in src_t:
        f = s * FPS
        i0 = int(np.clip(np.floor(f), 0, n - 1)); i1 = min(i0 + 1, n - 1); a = f - i0
        out_lm.append(((1 - a) * lm[i0] + a * lm[i1]).round(2).tolist())
        cur = "NONE"
        for k in order:
            if f >= st[k] - 0.5:  # nearest-frame semantics
                cur = k
        states.append("CHARGE" if cur == "SNAP" else cur)
        w = []
        for i in {i0, i1}:
            if tr["status"][i] != "ok":
                w.append(tr["status"][i])
            elif tr["source"][i] == "roi" and tr["score"][i] < 0.5:
                w.append("roi_lowconf")
        weak.append(sorted(set(w)))
    return out_lm, states, weak


def main(inp, tm_json, track_json, out_plate, out_track, mode):
    tm = json.load(open(tm_json)); tr = json.load(open(track_json))
    src_t = np.array(tm["src_t"])
    n_out = len(src_t)
    # choose a frame for every output frame: ("orig", idx) or ("mi", chunk_a, j)
    chunks = []
    if mode != "nearest":
        for a, b in CHUNKS:
            cnt = int(subprocess.run(["ffprobe", "-v", "error", "-count_frames", "-show_entries", "stream=nb_read_frames",
                                      "-of", "csv=p=0", os.path.join(mode, f"chunk_{a}.mp4")],
                                     capture_output=True, text=True).stdout.strip())
            chunks.append((a, a + (cnt - 1) / 4.0))   # last source time (in frames) the chunk covers
    plan = []
    for s in src_t:
        f = s * FPS
        if mode == "nearest" or abs(f - round(f)) < 0.125:
            plan.append(("orig", int(round(min(f, 407)))))
        else:
            q = f
            best = None
            for a, last in chunks:
                if a <= q <= last:
                    margin = min(q - a, last - q)
                    if best is None or margin > best[0]:
                        best = (margin, a)
            if best is None:
                plan.append(("orig", int(round(min(f, 407))))); continue
            a = best[1]
            plan.append(("mi", a, int(round((q - a) * 4))))
    # gather needed frames by streaming each source once (monotone plan)
    need_orig = {p[1] for p in plan if p[0] == "orig"}
    need_mi = {}
    for p in plan:
        if p[0] == "mi":
            need_mi.setdefault(p[1], set()).add(p[2])
    cache = {}
    for i, fr in enumerate(read_frames(inp)):
        if i in need_orig:
            cache[("orig", i)] = fr
    for a, js in need_mi.items():
        path = os.path.join(mode, f"chunk_{a}.mp4")
        for j, fr in enumerate(read_frames(path)):
            if j in js:
                cache[("mi", a, j)] = fr
    vw = VideoWriter(out_plate, 1440, 1440, args=["-c:v", "libx264", "-preset", "fast", "-crf", "8", "-pix_fmt", "yuv444p"])
    for p in plan:
        vw.write(cache[p])
    vw.close()
    lm, states, weak = remap_track(tr, src_t)
    used_mi = sum(1 for p in plan if p[0] == "mi")
    out = {"fps": FPS, "n": n_out, "lm": lm, "state": states, "weak": weak, "src_t": src_t.tolist(),
           "speed": tm["speed"], "frame_source": [p[0] for p in plan], "interpolated_frames": used_mi,
           "state_start_out": {k["state"]: k["out_frame"] for k in tm["knots"]}}
    json.dump(out, open(out_track, "w"))
    print(f"plate: {n_out} frames, {used_mi} interpolated, {n_out - used_mi} original")


if __name__ == "__main__":
    main(*sys.argv[1:7])
