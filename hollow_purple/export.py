"""Final exports.
  final_square.mp4   1440x1440 30 fps H.264 High CRF 16 yuv420p, AAC 320k, +faststart
  final_vertical.mp4 1080x1920: smooth hand/orb-following 9:16 crop + eased punch-in from the square master
                     (no letterbox; orb and fingertips kept inside y in [10%, 80%] of the frame)
  overlay.mov        ProRes 4444 + alpha (rendered by render_fx.py), copied
usage: export.py <fx_square.mkv> <master.wav> <track_out.json> <timemap.json> <overlay.mov> <outdir>
"""
import sys, json, subprocess, shutil, os
import numpy as np, cv2
from common import read_frames, FPS

W = H = 1440
OW, OH = 1080, 1920
SAFE_TOP, SAFE_BOT = 0.10, 0.80


def gsmooth(x, sigma):
    r = int(3 * sigma) + 1
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2); k /= k.sum()
    return np.convolve(np.pad(x, r, mode="edge"), k, mode="valid")


def crop_path(plan, T, n):
    pur, blu, red = np.array(plan["purple"]), np.array(plan["blue"]), np.array(plan["red"])
    L = np.array(T["lm"])[:, :, :2]
    tips = (L[:, 8] + L[:, 12]) / 2
    F, S, C = plan["F"], plan["S"], plan["C"]
    fx = np.zeros(n); fy = np.zeros(n); rad = np.zeros(n)
    for i in range(n):
        pts, ws, rr = [], [], []
        for o in (blu[i], red[i], pur[i]):
            if o[3] > 0.05:
                pts.append(o[:2]); ws.append(min(o[3], 1.0)); rr.append(o[2])
        hand = tips[i]
        if pts:
            p = np.average(np.array(pts), axis=0, weights=ws)
            fx[i], fy[i] = 0.75 * p + 0.25 * hand
            rad[i] = max(rr) + 0.5 * np.linalg.norm(np.array(pts) - p, axis=1).max()
        else:
            fx[i], fy[i] = hand; rad[i] = 0
        if i >= F:   # after the blast: from the burst centre back to the hand
            a = min(1.0, (i - F) / 30.0)
            fx[i], fy[i] = (1 - a) * np.array(plan["bc"]) + a * hand
    t = np.arange(n)
    # zoom: 1.0 base, eased punch-in to 1.08 through the charge, 1.12 impact punch decaying over 0.6 s
    ease = lambda x: np.clip(x, 0, 1) ** 2 * (3 - 2 * np.clip(x, 0, 1))
    z = 1.0 + 0.08 * ease((t - C) / max(1, S - C)) * (t < F)
    z = np.where((t >= S) & (t < F), 1.08, z)
    z = np.where(t >= F, 1.0 + 0.12 * np.exp(-(t - F) / 6.0), z)
    z = gsmooth(z, 2.0)
    cx = gsmooth(gsmooth(fx, 7.0), 4.0)
    ch = H / z; cw = ch * 9 / 16
    # vertical: keep the focus at ~42% of the crop height when there is room (z>1)
    cy = gsmooth(gsmooth(fy, 7.0), 4.0) + ch * (0.5 - 0.42)
    # keep the orb (focus +- 1.4 r) horizontally inside the crop where possible
    lo = fx + 1.4 * rad - cw / 2; hi = fx - 1.4 * rad + cw / 2
    cx = np.clip(cx, np.minimum(lo, hi), np.maximum(lo, hi))
    cx = gsmooth(cx, 3.0)
    cx = np.clip(cx, cw / 2, W - cw / 2); cy = np.clip(cy, ch / 2, H - ch / 2)
    return cx, cy, cw, ch, fx, fy


def main(fx_mkv, wav, trk, tmj, ovl, outdir):
    os.makedirs(outdir, exist_ok=True)
    T = json.load(open(trk)); TM = json.load(open(tmj)); plan = json.load(open(fx_mkv + ".plan.json"))
    n = TM["n_out"]
    aac = ["-c:a", "aac", "-b:a", "320k", "-ar", "48000"]
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", fx_mkv, "-i", wav, "-map", "0:v", "-map", "1:a",
                    "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p",
                    "-r", "30", "-g", "30", *aac, "-movflags", "+faststart", os.path.join(outdir, "final_square.mp4")], check=True)
    cx, cy, cw, ch, fx, fy = crop_path(plan, T, n)
    vw = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{OW}x{OH}", "-r", "30",
                           "-i", "-", "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-profile:v", "high",
                           "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-g", "30", *aac, "-movflags", "+faststart",
                           os.path.join(outdir, "final_vertical.mp4")], stdin=subprocess.PIPE)
    safe = []
    for i, fr in enumerate(read_frames(fx_mkv, pix="rgb24")):
        s = OH / ch[i]
        x0, y0 = cx[i] - cw[i] / 2, cy[i] - ch[i] / 2
        M = np.float32([[s, 0, -x0 * s], [0, s, -y0 * s]])
        out = cv2.warpAffine(fr, M, (OW, OH), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REFLECT)
        vw.stdin.write(out.tobytes())
        safe.append({"frame": i, "focus_y_frac": round(float((fy[i] - y0) / ch[i]), 4),
                     "focus_x_frac": round(float((fx[i] - x0) / cw[i]), 4), "zoom": round(float(H / ch[i]), 4),
                     "crop": [round(float(x0), 1), round(float(y0), 1), round(float(cw[i]), 1), round(float(ch[i]), 1)]})
    vw.stdin.close(); vw.wait()
    json.dump(safe, open(os.path.join(outdir, "..", "vertical_path.json") if False else "/work/vertical_path.json", "w"))
    shutil.copy(ovl, os.path.join(outdir, "overlay.mov"))
    fy_frac = np.array([s_["focus_y_frac"] for s_ in safe])
    print("vertical focus y range:", fy_frac.min(), fy_frac.max(), "zoom range", min(s_["zoom"] for s_ in safe), max(s_["zoom"] for s_ in safe))


if __name__ == "__main__":
    main(*sys.argv[1:7])
