# Audio QA: per-cue peaks, loudness, and sound onsets vs visual event frames.
import subprocess, sys, json, numpy as np
path = sys.argv[1]
ev = json.load(open(sys.argv[2]))
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "2", "-ar", "48000", "-"], capture_output=True).stdout
x = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)
env = np.max(np.abs(x), axis=1)
sr = 48000
db = lambda v: 20 * np.log10(max(float(v), 1e-9))
print("overall peak %.2f dBFS, duration %.3fs" % (db(env.max()), len(x) / sr))
def seg(f0, f1):
    a, b = int(f0 / 30 * sr), int(f1 / 30 * sr)
    s = x[a:b]
    return db(np.max(np.abs(s))), db(np.sqrt(np.mean(s ** 2)))
for name, (a, b) in [("room tone only (frames 2-30)", (2, 30)), ("hum under descent (egg)", (ev["descend0"] + 4, ev["contact0"] - 1)),
                     ("egg crack/squish", (ev["contact0"], ev["contact0"] + 20)), ("duck squash", (ev["contact1"], ev["contact1"] + 15)),
                     ("crayon snap", (ev["contact2"], ev["contact2"] + 15)), ("glass shatter", (ev["glassShatter"], ev["glassShatter"] + 20)),
                     ("gummy squish", (ev["contact4"], ev["contact4"] + 15)), ("can crush", (ev["contact5"], ev["contact5"] + 30)),
                     ("wood splinter", (ev["contact6"], ev["contact6"] + 20)), ("diamond grind/strain", (ev["grindStart"] + 10, ev["metalCrack"] - 2)),
                     ("METAL CRACK", (ev["metalCrack"], ev["metalCrack"] + 20)), ("hold (diamond)", (930, 1010)), ("tail 1070-1080", (1070, 1080))]:
    p, r = seg(a, b)
    print("  %-30s peak %6.1f dB  rms %6.1f dB" % (name, p, r))
def onset(frame, thr_db, window=(-15, 20)):
    a = int((frame + window[0]) / 30 * sr); b = int((frame + window[1]) / 30 * sr)
    w = env[a:b]
    # threshold relative to the local background level before the event
    pre = w[: int(abs(window[0]) / 30 * sr) - int(0.05 * sr)]
    base = np.percentile(pre, 99) if len(pre) else 0
    thr = max(10 ** (thr_db / 20), base * 2.5)
    i = int(np.argmax(w > thr))
    return (a + i) / sr * 30
for key in ["glassShatter", "canCrush", "metalCrack"]:
    on = onset(ev[key], -26)
    print("  onset %-13s audio %.2f vs visual %d  -> delta %.2f frames" % (key, on, ev[key], on - ev[key]))
