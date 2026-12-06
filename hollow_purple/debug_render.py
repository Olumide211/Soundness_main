"""debug.mp4 / preview_sync.mp4 on the synced (output) timeline.

preview: plain sync markers only (state colour bar, a border flash on every hard sync frame, word ticks
         and playhead on a timeline strip) to judge sync before any FX.
debug:   + landmarks/skeleton, hand hull, anchors, gesture state, feature readouts, weak-tracking flags,
         waveform of the VO with detected word markers.

usage: debug_render.py <plate.mp4> <track_out.json> <sync.json> <timemap.json> <audio.wav> <out.mp4> <preview|debug>
"""
import sys, json, subprocess
import numpy as np, cv2
from common import read_frames, VideoWriter, FPS
from features import features

COL = {"NONE": (128, 128, 128), "BLUE": (255, 140, 30), "RED": (40, 40, 235), "MERGE": (220, 60, 200),
       "CHARGE": (255, 60, 150), "FIRE": (255, 255, 255)}
CONN = [(1, 2), (2, 3), (3, 4), (5, 6), (6, 7), (7, 8), (9, 10), (10, 11), (11, 12), (13, 14), (14, 15), (15, 16),
        (17, 18), (18, 19), (19, 20), (5, 9), (9, 13), (13, 17), (0, 1), (0, 5), (0, 17)]


def load_audio(path, sr=8000):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32), sr


def main(plate, trk, syn, tmj, audio, out, mode):
    T = json.load(open(trk)); S = json.load(open(syn)); TM = json.load(open(tmj))
    E = TM["edit_start_audio"]; n = T["n"]
    y, sr = load_audio(audio)
    Wd, Hs = 1440, 200
    # waveform strip image (static), playhead drawn per frame
    strip = np.zeros((Hs, Wd, 3), np.uint8); strip[:] = (24, 24, 24)
    dur = n / FPS
    cols = np.linspace(0, len(y), Wd + 1).astype(int)
    for x in range(Wd):
        seg = y[cols[x]:max(cols[x] + 1, cols[x + 1])]
        a = float(np.abs(seg).max()) if len(seg) else 0
        h = int(a * (Hs - 60) / 2)
        cv2.line(strip, (x, Hs // 2 + 10 - h), (x, Hs // 2 + 10 + h), (120, 200, 120), 1)
    marks = [(k, v["t"] - E) for k, v in S["marks"].items()]
    marks.append(("purple_db", S["marks"]["purple"]["downbeat"] - E))
    marks.append(("BLAST", S["blast"]["t"] - E))
    for i, (k, t) in enumerate(marks):
        x = int(t / dur * Wd)
        c = (80, 80, 255) if k == "BLAST" else (0, 220, 255)
        cv2.line(strip, (x, 18), (x, Hs - 4), c, 2)
        if mode == "debug" or True:
            cv2.putText(strip, k[:10], (x + 3, 16 + 14 * (i % 3)), cv2.FONT_HERSHEY_SIMPLEX, 0.42, c, 1, cv2.LINE_AA)
    knot_frames = {k["out_frame"]: k for k in TM["knots"]}
    feats = features(T["lm"])
    vw = VideoWriter(out, Wd, Wd + Hs, audio=audio)
    for i, fr in enumerate(read_frames(plate)):
        img = fr.copy()
        state = T["state"][i]
        L = np.array(T["lm"][i])
        if mode == "debug":
            pts = L[:, :2].astype(int)
            hull = cv2.convexHull(pts[1:].astype(np.int32))
            cv2.polylines(img, [hull], True, (0, 255, 255), 2, cv2.LINE_AA)
            for a, b in CONN:
                c = (90, 90, 90) if 0 in (a, b) else (0, 255, 0)
                cv2.line(img, tuple(pts[a]), tuple(pts[b]), c, 3, cv2.LINE_AA)
            for j, p in enumerate(pts):
                cv2.circle(img, tuple(p), 9 if j in (4, 8, 12) else 6, (0, 0, 255) if j in (4, 8, 12) else (255, 255, 255), -1, cv2.LINE_AA)
            anc = ((L[5] + L[9] + L[13]) / 3)[:2].astype(int)
            cv2.drawMarker(img, tuple(anc), (255, 0, 255), cv2.MARKER_CROSS, 40, 4)
            txt = [f"out {i:3d}  t={i / FPS:6.3f}s  audio={i / FPS + E:6.3f}s  src={T['src_t'][i] * FPS:7.2f}  speed={T['speed'][i]:.2f}x",
                   f"state {state}   src:{T['frame_source'][i]}   weak:{','.join(T['weak'][i]) or '-'}",
                   f"idx {feats['idx_ext'][i]:.2f} mid {feats['mid_ext'][i]:.2f} ring {feats['ring_ext'][i]:.2f} "
                   f"g812 {feats['gap812'][i]:.2f} g412 {feats['gap412'][i]:.2f} scale {feats['scale'][i]:.0f}"]
            for k, t in enumerate(txt):
                cv2.putText(img, t, (24, 50 + 44 * k), cv2.FONT_HERSHEY_SIMPLEX, 1.05, (0, 0, 0), 6, cv2.LINE_AA)
                cv2.putText(img, t, (24, 50 + 44 * k), cv2.FONT_HERSHEY_SIMPLEX, 1.05, (255, 255, 255), 2, cv2.LINE_AA)
        else:
            # plain marker: dot on the index and middle tips
            for j in (8, 12):
                cv2.circle(img, tuple(L[j, :2].astype(int)), 16, COL.get(state, (255, 255, 255)), 4, cv2.LINE_AA)
        # state colour bar
        cv2.rectangle(img, (0, 1440 - 26), (1440, 1440), COL.get(state, (255, 255, 255)), -1)
        if mode == "preview":
            cv2.putText(img, state, (20, 1440 - 40), cv2.FONT_HERSHEY_SIMPLEX, 1.6, COL.get(state), 4, cv2.LINE_AA)
        # sync flash: border on knot frames (+1 frame tail)
        for d in (0, 1):
            if i - d in knot_frames:
                k = knot_frames[i - d]
                cv2.rectangle(img, (0, 0), (1439, 1439), (0, 255, 255) if d == 0 else (0, 140, 140), 22)
                cv2.putText(img, f"{k['state']} = {k['word']} ({k['residual_ms']:+.0f} ms)", (24, 1440 - 80),
                            cv2.FONT_HERSHEY_SIMPLEX, 1.4, (0, 255, 255), 4, cv2.LINE_AA)
        st_img = strip.copy()
        x = int(i / n * Wd)
        cv2.line(st_img, (x, 0), (x, Hs), (255, 255, 255), 2)
        vw.write(np.vstack([img, st_img]))
    vw.close()


if __name__ == "__main__":
    main(*sys.argv[1:8])
