"""Stage 5 QA. Writes /work/qa.json and stills to <outdir>/qa/. Exit code 1 if any hard check fails.
usage: qa.py <outdir>
"""
import sys, json, subprocess, os, shutil
import numpy as np, cv2, pyloudnorm as pyln, scipy.signal as ss
from common import read_frames, FPS

OUT = sys.argv[1]
QA = os.path.join(OUT, "qa"); os.makedirs(QA, exist_ok=True)
TM = json.load(open("/work/timemap.json")); S = json.load(open("/work/sync.json"))
T = json.load(open("/work/track_out.json")); P = json.load(open("/work/fx_square.mkv.plan.json"))
VP = json.load(open("/work/vertical_path.json")); AR = json.load(open("/work/audio_report.json"))
E = TM["edit_start_audio"]; n = TM["n_out"]
res = {"checks": {}}
fails = []


def check(name, ok, detail):
    res["checks"][name] = {"pass": bool(ok), "detail": detail}
    if not ok:
        fails.append(name)
    print(("PASS " if ok else "FAIL ") + name + ": " + str(detail))


def probe(path):
    return json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", path],
                                     capture_output=True, text=True).stdout)


# ---- 1. container / codec specs
sq, vt, ov = (os.path.join(OUT, f) for f in ("final_square.mp4", "final_vertical.mp4", "overlay.mov"))
for path, (w, h) in [(sq, (1440, 1440)), (vt, (1080, 1920))]:
    pr = probe(path); v = [s for s in pr["streams"] if s["codec_type"] == "video"][0]
    a = [s for s in pr["streams"] if s["codec_type"] == "audio"][0]
    with open(path, "rb") as f:
        head = f.read(4096)
    faststart = head.find(b"moov") != -1 and (head.find(b"mdat") == -1 or head.find(b"moov") < head.find(b"mdat"))
    ok = (v["codec_name"] == "h264" and v["profile"] == "High" and v["pix_fmt"] == "yuv420p" and int(v["width"]) == w
          and int(v["height"]) == h and v["r_frame_rate"] == "30/1" and int(v["nb_frames"]) == n and a["codec_name"] == "aac"
          and int(a["bit_rate"]) > 192000 and faststart)   # encoded at -b:a 320k; ffmpeg's native AAC spends <= target
    check(f"spec {os.path.basename(path)}", ok, {"codec": v["codec_name"], "profile": v["profile"], "pix_fmt": v["pix_fmt"],
          "size": f"{v['width']}x{v['height']}", "fps": v["r_frame_rate"], "frames": v["nb_frames"], "audio": a["codec_name"],
          "audio_kbps": round(int(a["bit_rate"]) / 1000), "faststart": faststart,
          "v_dur": v["duration"], "a_dur": a["duration"], "v_start": v.get("start_time"), "a_start": a.get("start_time")})
    d_ms = abs(float(v["duration"]) - float(a["duration"])) * 1000
    check(f"A/V duration match {os.path.basename(path)}", d_ms < 25, f"|video-audio| = {d_ms:.1f} ms")
pr = probe(ov); v = pr["streams"][0]
check("spec overlay.mov", v["codec_name"] == "prores" and "4444" in v.get("profile", "") and "yuva" in v["pix_fmt"]
      and int(v["nb_frames"]) == n, {"codec": v["codec_name"], "profile": v.get("profile"), "pix_fmt": v["pix_fmt"], "frames": v["nb_frames"]})

# ---- 2. decode finals (half res for analysis)
def frames_small(path, size):
    return np.stack([f for f in read_frames(path, size=size)])
fs = frames_small(sq, (480, 480))
fv = frames_small(vt, (360, 640))
plate = frames_small("/work/plate.mp4", (480, 480))
# frozen frames: identical consecutive frames in the retimed plate (before FX can mask a freeze) and in the final
dp = np.abs(np.diff(plate.astype(np.int16), axis=0)).mean((1, 2, 3))
df = np.abs(np.diff(fs.astype(np.int16), axis=0)).mean((1, 2, 3))
check("no frozen frames (plate)", dp.min() > 0.05, f"min mean |diff| between consecutive plate frames = {dp.min():.3f} (frame {int(dp.argmin())})")
check("no frozen frames (final)", df.min() > 0.05, f"min mean |diff| = {df.min():.3f} (frame {int(df.argmin())})")
# timemap: strictly increasing source time
st = np.array(TM["src_t"])
check("time map strictly monotone", np.diff(st).min() > 0, f"min source step {np.diff(st).min() * FPS:.3f} source frames")

# ---- 3. end-to-end A/V sync measured on the delivered file: white-flash frame vs blast transient in its audio
lum = fs.mean((1, 2, 3))
flash_f = int(np.argmax(lum))
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", sq, "-vn", "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], capture_output=True).stdout
y = np.frombuffer(raw, np.float32).astype(np.float64)
bt = S["blast"]["t"] - E
w0, w1 = int((bt - 0.3) * 48000), int((bt + 0.3) * 48000)
b, a = ss.butter(2, 2000 / 24000, "high"); yh = ss.filtfilt(b, a, y[w0:w1])
e = np.convolve(np.abs(yh), np.ones(96) / 96, mode="same")
blast_final = (w0 + int(np.argmax(e >= 0.5 * e.max()))) / 48000
av = (flash_f / FPS - blast_final) * 1000
check("end-to-end: flash frame vs blast in final audio", abs(av) <= 33.4, f"flash frame {flash_f} ({flash_f / FPS:.3f}s) vs blast {blast_final:.3f}s -> {av:+.1f} ms")
# audio start/end drift: the audio start must be the edit start (first speech onset lands where the VO says)
take_t = S["marks"]["take"]["t"] - E
check("audio head offset", abs(take_t - 0.3) < 0.002, f"'Take' at {take_t:.3f}s in the edit (target 0.300 s)")

# ---- 4. sync table (every hard point within 1 frame)
rows = []
for k in TM["knots"]:
    at = k["audio_t"] - E; vf = k["out_frame"]
    rows.append({"state": k["state"], "word": k["word"], "audio_time_in_edit_s": round(at, 4), "video_frame": vf,
                 "video_time_s": round(vf / FPS, 4), "offset_ms": round((vf / FPS - at) * 1000, 1),
                 "source_frame": k["src_frame"], "source_frame_shown": k["src_at_out_frame"]})
res["sync_table"] = rows
check("hard sync points within 1 frame", all(abs(r["offset_ms"]) <= 33.4 for r in rows),
      {r["state"]: r["offset_ms"] for r in rows})
check("snap layer vs 'Purple' attack (no flam)", abs(AR["snap_vs_purple_onset_ms"]) < 2.0, f"{AR['snap_vs_purple_onset_ms']} ms")

# ---- 5. loudness / true peak on the decoded AAC of the delivered file
rawst = subprocess.run(["ffmpeg", "-v", "error", "-i", sq, "-vn", "-ac", "2", "-ar", "48000", "-f", "f32le", "-"], capture_output=True).stdout
ys = np.frombuffer(rawst, np.float32).astype(np.float64).reshape(-1, 2)
L = pyln.Meter(48000).integrated_loudness(ys)
tp = 20 * np.log10(np.abs(ss.resample_poly(ys, 4, 1, axis=0)).max())
check("loudness -14 LUFS (delivered AAC)", abs(L + 14) <= 0.5, f"{L:.2f} LUFS")
check("true peak <= -1 dBTP (delivered AAC)", tp <= -1.0, f"{tp:.2f} dBTP; sample peak {20 * np.log10(np.abs(ys).max()):.2f} dBFS")
check("no clipping", np.abs(ys).max() < 0.999, f"max |sample| = {np.abs(ys).max():.4f}")

# ---- 6. letterbox check on the vertical (every frame: borders must carry picture, not flat bars)
lb = []
for i, f in enumerate(fv):
    for name, strip in [("top", f[:6]), ("bottom", f[-6:]), ("left", f[:, :6]), ("right", f[:, -6:])]:
        if strip.mean() < 10 and strip.std() < 3:
            lb.append((i, name))
check("no letterbox / pillarbox in vertical", not lb, f"{len(lb)} flat-dark border hits" + (f": {lb[:5]}" if lb else ""))
# safe zones: focus (orb / fingertips) inside y in [10%, 80%] from the first sync point on
fyv = [d["focus_y_frac"] for d in VP[P["B"]:]]
check("vertical: action inside UI-safe zone (from BLUE)", min(fyv) >= 0.10 and max(fyv) <= 0.80,
      f"focus y range {min(fyv):.3f}-{max(fyv):.3f} of frame height; pre-BLUE hand entry max {max(d['focus_y_frac'] for d in VP[:P['B']]):.3f}")
# orb fully inside the vertical crop (horizontal) while an orb is active
outside = []
for i, d in enumerate(VP):
    x0, y0, cw, ch = d["crop"]
    for key in ("blue", "red", "purple"):
        o = P[key][i]
        if o[3] > 0.3 and i < P["F"]:
            if o[0] - o[2] < x0 or o[0] + o[2] > x0 + cw or o[1] - o[2] < y0 or o[1] + o[2] > y0 + ch:
                outside.append((i, key))
check("vertical: orbs fully in frame", not outside, f"{len(outside)} frames with an orb core crossing the crop edge" + (f": {outside[:6]}" if outside else ""))
# orbs fully inside the square frame
outsq = [(i, k) for k in ("blue", "red", "purple") for i, o in enumerate(P[k]) if o[3] > 0.3 and i < P["F"]
         and (o[0] - 1.5 * o[2] < 0 or o[0] + 1.5 * o[2] > 1440 or o[1] - 1.5 * o[2] < 0 or o[1] + 1.5 * o[2] > 1440)]
check("square: orbs + aura fully in frame", not outsq, f"{len(outsq)} hits")
# crop path smoothness (no jumps): max per-frame crop-centre speed / acceleration in px
cxs = np.array([d["crop"][0] + d["crop"][2] / 2 for d in VP]); cys = np.array([d["crop"][1] + d["crop"][3] / 2 for d in VP])
vel = np.hypot(np.diff(cxs), np.diff(cys)); acc = np.abs(np.diff(vel))
check("vertical: smooth crop path", acc.max() < 6.0, f"max crop-centre speed {vel.max():.1f} px/frame, max accel {acc.max():.2f} px/frame^2")

# ---- 7. flicker / tracking glue
states = T["state"]
chg = sum(1 for a_, b_ in zip(states, states[1:]) if a_ != b_)
check("gesture states never flicker", chg == 5, f"{chg} state changes over {n} frames (5 = one per state)")
jit = []
for key in ("blue", "red", "purple"):
    o = np.array(P[key]); act = o[:, 3] > 0.3
    d = np.hypot(np.diff(o[:, 0]), np.diff(o[:, 1]))
    a2 = np.abs(np.diff(d))
    a2 = a2[act[2:] & act[1:-1] & act[:-2]]
    jit.append(float(a2.max()) if len(a2) else 0)
check("orb anchors smooth (no jitter spikes)", max(jit) < 25, f"max frame-to-frame change of orb speed {max(jit):.1f} px (blue, red, purple: {[round(j, 1) for j in jit]})")
weak = [(i, w) for i, w in enumerate(T["weak"]) if w]
res["weak_frames"] = weak

# ---- 8. stills: every sync point, fusion, blast peak, impact frame, 3 random frames (seeded)
rng = np.random.default_rng(7)
named = {f"sync_{k['state']}_{k['word']}": k["out_frame"] for k in TM["knots"]}
named.update({"fusion_pinch": P["Fu"], "blast_peak_flash": P["F"], "impact_frame": P["F"] + 1, "burst": P["F"] + 4})
for j, r in enumerate(sorted(rng.choice(np.arange(n), 3, replace=False))):
    named[f"random_{j}"] = int(r)
want = {v: k for k, v in named.items()}
for i, f in enumerate(read_frames(sq)):
    if i in want:
        cv2.imwrite(os.path.join(QA, f"{i:03d}_{want[i]}.png"), f)
for i, f in enumerate(read_frames(vt, size=(1080, 1920))):
    if i in want:
        cv2.imwrite(os.path.join(QA, f"{i:03d}_{want[i]}_vertical.png"), f)
res["stills"] = named

# ---- 9. text check: OCR (tesseract) on every 5th frame of both finals and on all stills
txt = []
if shutil.which("tesseract"):
    tmp = "/work/ocr.png"
    for path, arr in [("square", fs), ("vertical", fv)]:
        for i in range(0, len(arr), 5):
            cv2.imwrite(tmp, cv2.cvtColor(arr[i], cv2.COLOR_RGB2BGR) if False else arr[i][:, :, ::-1])
            o = subprocess.run(["tesseract", tmp, "-", "--psm", "11", "tsv"], capture_output=True, text=True).stdout
            for line in o.splitlines()[1:]:
                p_ = line.split("\t")
                if len(p_) == 12 and p_[11].strip() and float(p_[10]) > 70 and sum(c.isalpha() for c in p_[11]) >= 3:
                    txt.append((path, i, p_[11].strip(), p_[10]))
    check("no text in frame (OCR)", not txt, f"{len(txt)} confident words" + (f": {txt[:8]}" if txt else " (tesseract psm 11, every 5th frame, conf>70)"))
else:
    check("no text in frame (OCR)", False, "tesseract missing")

res["fails"] = fails
json.dump(res, open("/work/qa.json", "w"), indent=1, default=str)
print("\nFAILED:" if fails else "\nALL CHECKS PASSED", fails)
sys.exit(1 if fails else 0)
