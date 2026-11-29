# Audio QA: per-segment peaks/RMS, loudness ordering, bell onset vs frame 810.
import subprocess, sys, json, numpy as np
path = sys.argv[1]
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "2", "-ar", "48000", "-"], capture_output=True).stdout
x = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)
mono = np.max(np.abs(x), axis=1)
sr = 48000
def db(v): return 20 * np.log10(max(v, 1e-9))
def seg(f0, f1):
    a, b = int(f0 / 30 * sr), int(f1 / 30 * sr)
    s = x[a:b]
    return db(np.max(np.abs(s))), db(np.sqrt(np.mean(s ** 2)))
ev = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else None
print("overall peak %.2f dBFS, duration %.3fs" % (db(mono.max()), len(x) / sr))
segs = {
  "room tone (frames 12-28, nothing else)": (12, 28),
  "dominoes 40-260": (40, 260),
  "marble roll": (ev["marbleStart"] + 2, ev["marbleHitCar"] - 2) if ev else (280, 400),
  "car roll": (ev["marbleHitCar"] + 6, ev["carHitBook"] - 2) if ev else (420, 530),
  "books": (ev["carHitBook"] + 5, ev["bookHitsTrigger"] + 3) if ev else (545, 712),
  "mousetrap": (ev["mousetrapSnap"], ev["mousetrapSnap"] + 20) if ev else (704, 724),
  "ball roll": (ev["ballLaunch"] + 25, ev["ballHitsStriker"] - 2) if ev else (730, 800),
  "bell": (810, 1000),
  "tail 1070-1080": (1070, 1080),
}
for k, (a, b) in segs.items():
    p, r = seg(a, b)
    print("%-42s peak %6.1f dB  rms %6.1f dB" % (k, p, r))
# bell onset: first sample after 26.5s whose envelope exceeds -20 dBFS
a, b = int(26.5 * sr), int(28.0 * sr)
w = mono[a:b]
thr = 10 ** (-20 / 20)
idx = np.argmax(w > thr)
onset = (a + idx) / sr
print("bell onset %.4fs = frame %.2f (visual strike frame 810 = 27.000s), delta %.2f frames" % (onset, onset * 30, onset * 30 - 810))
