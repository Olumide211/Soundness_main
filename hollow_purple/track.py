"""Stage 1a: hand tracking on an enhanced tracking copy; landmarks saved for the original frames.

usage: track.py <video> <out_json> [--raw-only]
"""
import sys, json
import numpy as np, cv2
import mediapipe as mp
from mediapipe.tasks.python import vision, BaseOptions
from common import p, read_frames, one_euro_bidir, FPS
from roi_landmarks import ROITracker

TS = 960          # tracking resolution
PAD = 240         # bottom padding (px at TS) so the cropped wrist is not glued to the border
MAX_GAP = 8


def tracking_copy(bgr):
    img = cv2.resize(bgr, (TS, TS), interpolation=cv2.INTER_AREA)
    # brighten the backlit hand: gain + gamma lift in float
    f = img.astype(np.float32) / 255.0
    f = np.power(f, 0.75) * 1.15
    img = np.clip(f * 255, 0, 255).astype(np.uint8)
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8))
    lab[..., 0] = clahe.apply(lab[..., 0])
    img = cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)
    img = cv2.bilateralFilter(img, 5, 25, 5)
    # extend the frame downward (replicate) so the palm detector sees a complete-ish hand
    img = cv2.copyMakeBorder(img, 0, PAD, 0, 0, cv2.BORDER_REPLICATE)
    return img


def run(video, out_json):
    opts = vision.HandLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=p("hand_landmarker.task")),
        running_mode=vision.RunningMode.VIDEO, num_hands=1,
        min_hand_detection_confidence=0.25, min_hand_presence_confidence=0.25,
        min_tracking_confidence=0.25)
    lmk = vision.HandLandmarker.create_from_options(opts)
    rt = ROITracker()
    raw, score, hand, source = [], [], [], []
    prev = None
    for i, fr in enumerate(read_frames(video)):
        tc = tracking_copy(fr)
        rgb = cv2.cvtColor(tc, cv2.COLOR_BGR2RGB)
        sc = TS / fr.shape[1]
        res = lmk.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), int(i * 1000 / FPS))
        if res.hand_landmarks:
            L = res.hand_landmarks[0]
            a = np.array([[q.x, q.y * (TS + PAD) / TS, q.z] for q in L], np.float64)
            a[:, :2] *= fr.shape[1]  # -> original pixel coords
            a[:, 2] *= fr.shape[1]
            raw.append(a); score.append(float(res.handedness[0][0].score)); hand.append(res.handedness[0][0].category_name)
            source.append("tasks"); prev = a
            continue
        if prev is not None:
            # fallback: landmark model on the ROI predicted from the previous frame
            ctr, size, ang = ROITracker.roi_from_landmarks(prev * sc)
            a, pr = rt.run(rgb, ctr, size, ang)
            a = a / sc
            if pr > 0.2:
                raw.append(a); score.append(pr); hand.append("roi"); source.append("roi"); prev = a
                continue
        raw.append(None); score.append(0.0); hand.append(None); source.append("none")
    lmk.close()
    n = len(raw)
    valid = np.array([r is not None for r in raw])
    arr = np.full((n, 21, 3), np.nan)
    for i, r in enumerate(raw):
        if r is not None:
            arr[i] = r
    # reject single-frame outliers: big jump vs. both neighbours on the anchor
    anc = np.nanmean(arr[:, [5, 9, 13], :2], axis=1)
    for i in range(1, n - 1):
        if valid[i] and valid[i - 1] and valid[i + 1]:
            d1 = np.linalg.norm(anc[i] - anc[i - 1]); d2 = np.linalg.norm(anc[i] - anc[i + 1])
            d0 = np.linalg.norm(anc[i + 1] - anc[i - 1])
            if d1 > 90 and d2 > 90 and d0 < 60:
                valid[i] = False; arr[i] = np.nan
    # gap fill (linear) up to MAX_GAP frames; longer gaps hold nearest and are flagged
    filled = arr.copy(); status = np.where(valid, "ok", "missing").astype(object)
    idx = np.where(valid)[0]
    i = 0
    while i < n:
        if not valid[i]:
            j = i
            while j < n and not valid[j]:
                j += 1
            gap = j - i
            lo, hi = i - 1, j
            for k in range(i, j):
                if lo >= 0 and hi < n and gap <= MAX_GAP:
                    t = (k - lo) / (hi - lo); filled[k] = (1 - t) * arr[lo] + t * arr[hi]; status[k] = "filled"
                elif lo >= 0 and (hi >= n or gap > MAX_GAP):
                    filled[k] = arr[lo] if (hi >= n or k - lo <= hi - k) else arr[hi]; status[k] = "held"
                elif hi < n:
                    filled[k] = arr[hi]; status[k] = "held"
            i = j
        else:
            i += 1
    # One-Euro smoothing (forward+backward), pixel-domain parameters
    flat = filled.reshape(n, -1)
    sm = one_euro_bidir(flat, FPS, min_cutoff=1.2, beta=0.004).reshape(n, 21, 3)
    out = {"fps": FPS, "n": n, "width": 1440, "height": 1440,
           "raw_valid": valid.tolist(), "source": source, "status": status.tolist(), "score": score, "handedness": hand,
           "raw": [None if r is None else np.round(r, 2).tolist() for r in raw],
           "lm": np.round(sm, 2).tolist()}
    with open(out_json, "w") as f:
        json.dump(out, f)
    print(f"tracked {valid.sum()}/{n} frames; filled {(status=='filled').sum()} held {(status=='held').sum()}")


if __name__ == "__main__":
    run(sys.argv[1], sys.argv[2])
