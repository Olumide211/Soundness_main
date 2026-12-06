"""Stage 1c + 1d: VO word timestamps (faster-whisper), blast transient + tail (onset detection),
RMS envelope; camera-audio snap transient cross-checked against the SNAP/FIRE frames.

usage: analyze_audio.py <gojo.mp3> <input.mp4> <track.json> <sync.json>
"""
import sys, json, difflib, subprocess
import numpy as np, librosa, scipy.signal as ss
from faster_whisper import WhisperModel

SR = 48000


def load(path, sr=SR):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)


def env_db(y, hop):
    n = len(y) // hop
    e = np.sqrt(np.mean(y[: n * hop].reshape(n, hop) ** 2, axis=1))
    return 20 * np.log10(e + 1e-9)


def refine_onset(y, t):
    """Snap a word start to its energy onset. If whisper's start sits in silence (common before a word that
    follows a pause: whisper is often 50-150 ms early), search forward up to 250 ms for the first strong rise;
    inside connected speech, snap to the steepest rise in [-50, +150] ms (the stressed-syllable attack)."""
    hop = int(0.005 * SR)
    db = np.maximum(env_db(y, hop), -70)
    floor = np.percentile(db, 10)
    i = int(t / 0.005)
    silent = db[max(0, i - 2): i + 3].mean() < floor + 14
    if silent:
        i0, i1 = max(1, i - 4), min(len(db) - 2, i + 50)
        d = db[i0 + 1:i1 + 2] - db[i0 - 1:i1]
        k = int(np.argmax(d >= 0.5 * d.max()))
    else:
        i0, i1 = max(1, i - 10), min(len(db) - 2, i + 30)
        d = db[i0 + 1:i1 + 2] - db[i0 - 1:i1]
        k = int(np.argmax(d))
    return round((i0 + k) * 0.005, 3)


def words_whisper(y):
    """Chunked transcription: split at pauses so each chunk's word timestamps are anchored to real
    speech onsets (whole-file word times drift by up to ~1 s on long pauses / SFX)."""
    model = WhisperModel("medium.en", device="cpu", compute_type="int8", cpu_threads=4)
    iv = librosa.effects.split(y.astype(np.float32), top_db=32, frame_length=2048, hop_length=240)
    # merge intervals separated by < 0.18 s, drop blips < 0.08 s
    merged = []
    for a, b in iv:
        if merged and a - merged[-1][1] < 0.18 * SR:
            merged[-1][1] = b
        else:
            merged.append([a, b])
    merged = [m for m in merged if m[1] - m[0] > 0.08 * SR]
    out = []
    for a, b in merged:
        pad = int(0.12 * SR)
        a0, b0 = max(0, a - pad), min(len(y), b + pad)
        chunk = librosa.resample(y[a0:b0].astype(np.float32), orig_sr=SR, target_sr=16000)
        segs, _ = model.transcribe(chunk, word_timestamps=True, temperature=0.0, beam_size=5, language="en",
                                   condition_on_previous_text=False, vad_filter=False,
                                   initial_prompt="Gojo: amplified, reversal, smash, infinities, imaginary mass, "
                                                  "Imaginary Technique, Hollow Purple.")
        for s in segs:
            for w in s.words:
                out.append({"w": w.word.strip().strip(".,:;!?…").lower(), "start": round(a0 / SR + w.start, 3),
                            "end": round(a0 / SR + w.end, 3), "p": round(w.probability, 3),
                            "chunk": [round(a / SR, 3), round(b / SR, 3)]})
    return out


SCRIPT = ("take the amplified and the reversal then smash together those two different infinities "
          "to create imaginary mass imaginary technique hollow purple").split()


def sim(a, b):
    return difflib.SequenceMatcher(None, a, b).ratio()


def align_script(words):
    """Needleman-Wunsch alignment of recognized words to the known script (fuzzy word similarity), so a
    mis-heard word still gets its timestamp from its position. Returns script index -> word dict."""
    n, m = len(SCRIPT), len(words)
    G = -0.4
    D = np.zeros((n + 1, m + 1)); D[:, 0] = np.arange(n + 1) * G; D[0, :] = np.arange(m + 1) * G
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            D[i, j] = max(D[i - 1, j - 1] + (sim(SCRIPT[i - 1], words[j - 1]["w"]) * 2 - 0.6),
                          D[i - 1, j] + G, D[i, j - 1] + G)
    i, j, amap = n, m, {}
    while i > 0 and j > 0:
        if np.isclose(D[i, j], D[i - 1, j - 1] + sim(SCRIPT[i - 1], words[j - 1]["w"]) * 2 - 0.6):
            amap[i - 1] = words[j - 1]; i -= 1; j -= 1
        elif np.isclose(D[i, j], D[i - 1, j] + G):
            i -= 1
        else:
            j -= 1
    return amap


def main(gojo, video, track_json, out_json):
    y = load(gojo)
    dur = len(y) / SR
    words = words_whisper(y)
    print("whisper:", " ".join(f"{w['w']}@{w['start']}" for w in words))
    amap = align_script(words)
    idx = {"take": 0, "amplified": 2, "reversal": 5, "smash": 7, "imaginary_mass": 15, "mass": 16,
           "imaginary_technique": 17, "hollow": 19, "purple": 20}
    W = {}
    for k, i in idx.items():
        w = amap.get(i)
        if w is None:  # merged token (e.g. "apple v" for "amplified"): take the next aligned word before it
            nb = [amap[q] for q in range(i - 1, -1, -1) if q in amap]
            w = dict(nb[0]) if nb else None
            if w is not None:
                w["start"] = w["end"]
        W[k] = w
        print(f"  {k:20s} <- '{w['w'] if w else None}' @ {w['start'] if w else None}")
    # ---- pass 2: local re-transcription around each target (whole-file word times drift by up to ~0.7 s
    # under a music bed); each window starts >= 1.2 s before the word so the word never opens a clip.
    model = WhisperModel("medium.en", device="cpu", compute_type="int8", cpu_threads=4)
    bh, ah = ss.butter(4, [1500 / (SR / 2), 8000 / (SR / 2)], "band")
    yhf = ss.filtfilt(bh, ah, y)
    onh = librosa.onset.onset_strength(y=yhf.astype(np.float32), sr=SR, hop_length=240, lag=2, max_size=3)
    hf_on = librosa.onset.onset_detect(onset_envelope=onh, sr=SR, hop_length=240, units="time", delta=0.15,
                                       wait=4, backtrack=True)
    marks = {}
    for k, w in W.items():
        assert w is not None, f"word not found: {k}"
        target = SCRIPT[idx[k]]
        a0 = max(0.0, w["start"] - 1.2); a1 = min(dur, w["start"] + 1.8)
        chunk = librosa.resample(y[int(a0 * SR):int(a1 * SR)].astype(np.float32), orig_sr=SR, target_sr=16000)
        segs, _ = model.transcribe(chunk, word_timestamps=True, temperature=0.0, beam_size=5, language="en",
                                   condition_on_previous_text=False, vad_filter=False)
        loc = [(x.word.strip().strip(".,:;!?…").lower(), a0 + x.start, a0 + x.end) for sg in segs for x in sg.words]
        cands = [x for x in loc if sim(x[0], target) > 0.7]
        ws, we, src = w["start"], w["end"], "whole-file"
        if cands:
            c = min(cands, key=lambda x: abs(x[1] - w["start"]))
            ws, we, src = c[1], c[2], "local"
        t = ws; how = "whisper"
        near = [o for o in hf_on if ws - 0.08 <= o <= ws + 0.12]
        if we - ws > 0.6 and len(target) <= 5:     # word absorbed preceding non-speech: onset inside the span
            inside = [o for o in hf_on if ws + 0.1 <= o <= we - 0.1]
            t = float(inside[-1]) if inside else we - 0.3; how = "onset inside stretched word"
        elif near:
            t = float(near[0]); how = "consonant onset"
        marks[k] = {"whisper_whole": w["start"], "whisper_local": round(ws, 3), "local_end": round(we, 3),
                    "t": round(t, 3), "end": round(we, 3), "how": f"{src}+{how}"}
        print(f"  {k:20s} whole {w['start']:6.2f}  local {ws:6.2f}-{we:6.2f}  -> {t:6.3f} ({how})")
    # "Purple" downbeat: strongest onset in the first 150 ms of the word
    hop = 240
    onv = librosa.onset.onset_strength(y=y.astype(np.float32), sr=SR, hop_length=hop)
    tt = np.arange(len(onv)) * hop / SR
    # "Purple" downbeat = attack of the /p/ burst: first sample where the 1.5-8 kHz 0.5 ms envelope reaches 50% of
    # its peak in the first 120 ms of the word. master_audio.py places the snap layer with the same definition.
    hop = 240
    onv = librosa.onset.onset_strength(y=y.astype(np.float32), sr=SR, hop_length=hop)
    tt = np.arange(len(onv)) * hop / SR
    a0 = int((marks["purple"]["t"] - 0.03) * SR); a1 = int((marks["purple"]["t"] + 0.12) * SR)
    e = np.convolve(np.abs(yhf[a0:a1]), np.ones(24) / 24, mode="same")
    marks["purple"]["downbeat"] = round((a0 + int(np.argmax(e >= 0.5 * e.max()))) / SR, 4)
    # blast transient: biggest broadband+low onset after the Purple downbeat (within 1.2 s)
    b, a = ss.butter(2, 250 / (SR / 2), "low"); ylo = ss.filtfilt(b, a, y)
    onl = librosa.onset.onset_strength(y=ylo.astype(np.float32), sr=SR, hop_length=hop)
    comb = onv / (onv.max() + 1e-9) + onl / (onl.max() + 1e-9)
    m = (tt > marks["purple"]["downbeat"] + 0.04) & (tt < marks["purple"]["downbeat"] + 2.5)
    i_bl = np.where(m)[0][np.argmax(comb[m])]
    # sample-accurate: steepest rise of the 2 ms envelope near the onset frame
    db2 = env_db(y, int(0.002 * SR))
    j0 = int((tt[i_bl] - 0.03) / 0.002); j1 = int((tt[i_bl] + 0.02) / 0.002)
    blast_t = round((j0 + int(np.argmax(np.diff(db2[j0:j1 + 1]))) + 1) * 0.002, 3)
    # blast tail: smoothed envelope falls 35 dB below the post-blast peak (or to the noise floor + 3 dB)
    db10 = env_db(y, int(0.01 * SR)); db10s = np.convolve(db10, np.ones(5) / 5, mode="same")
    k0 = int(blast_t / 0.01); pk = db10s[k0:k0 + 30].max()
    floor = np.percentile(db10s, 5)
    thr = max(pk - 35, floor + 3)
    k = k0 + 30
    while k < len(db10s) and db10s[k] > thr:
        k += 1
    blast_tail = round(min(k * 0.01, dur), 3)
    # RMS envelope at 120 Hz for FX drive
    rms = librosa.feature.rms(y=y.astype(np.float32), frame_length=1600, hop_length=400)[0]
    rms_n = (rms / (np.percentile(rms, 99) + 1e-9)).clip(0, 1.5)

    # ---- camera audio: real snap transient near the visual SNAP frame
    tr = json.load(open(track_json))
    snap_f, fire_f = tr["state_start"]["SNAP"], tr["state_start"]["FIRE"]
    yc = load(video)
    bh, ah = ss.butter(4, 1500 / (SR / 2), "high"); ych = ss.filtfilt(bh, ah, yc)
    onc = librosa.onset.onset_strength(y=ych.astype(np.float32), sr=SR, hop_length=hop)
    tc = np.arange(len(onc)) * hop / SR
    win = (tc > snap_f / 30 - 0.5) & (tc < fire_f / 30 + 0.5)
    ic = np.where(win)[0][np.argmax(onc[win])]
    dbc = env_db(ych, int(0.005 * SR))
    j = int(tc[ic] / 0.005)
    local_peak = dbc[max(0, j - 4): j + 6].max()
    local_floor = np.median(dbc[max(0, j - 200): j + 200])
    snr = float(local_peak - local_floor)
    cam = {"search_window_s": [round(snap_f / 30 - 0.5, 3), round(fire_f / 30 + 0.5, 3)],
           "best_onset_t": round(float(tc[ic]), 3), "peak_dbfs_hp1500": round(float(local_peak), 1),
           "local_floor_dbfs": round(float(local_floor), 1), "snr_db": round(snr, 1),
           "visual_snap_t": round(snap_f / 30, 3), "visual_fire_t": round(fire_f / 30, 3),
           "offset_vs_snap_frames": round((float(tc[ic]) - snap_f / 30) * 30, 2),
           "captured": bool(snr >= 12.0),
           "global_peak_dbfs": round(float(20 * np.log10(np.abs(yc).max() + 1e-9)), 1)}
    sync = {"gojo": gojo, "gojo_duration": round(dur, 3), "words": words, "marks": marks,
            "blast": {"t": blast_t, "tail": blast_tail, "peak_db": round(float(pk), 1)},
            "rms_hz": SR / 400, "rms": np.round(rms_n, 4).tolist(), "camera_snap": cam}
    json.dump(sync, open(out_json, "w"), indent=1)
    print("marks:", {k: v["t"] for k, v in marks.items()}, "purple downbeat", marks["purple"]["downbeat"])
    print("blast:", sync["blast"])
    print("camera snap:", cam)


if __name__ == "__main__":
    main(*sys.argv[1:5])
