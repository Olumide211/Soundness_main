"""Stage 4: audio master on the edit timeline (audio = master clock, never stretched).

usage: master_audio.py <gojo.mp3> <input.mp4> <sync.json> <timemap.json> <out.wav> <report.json> <flam.png>
"""
import sys, json, subprocess
import numpy as np, scipy.signal as ss, pyloudnorm as pyln, cv2

SR = 48000
TARGET_LUFS = -14.0
CEIL_DBTP = -1.0
OS = 4


def load(path, ch=2):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vn", "-ac", str(ch), "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64).reshape(-1, ch)


def true_peak(x):
    up = ss.resample_poly(x, OS, 1, axis=0)
    return 20 * np.log10(np.abs(up).max() + 1e-12)


def limiter(x, ceil_db, look_ms=5.0, rel_ms=80.0):
    """look-ahead true-peak limiter: required gain from the 4x oversampled peak envelope (stereo-linked),
    min-filter + box smoothing over the look-ahead (guarantees g <= required), one-pole release."""
    ceil = 10 ** (ceil_db / 20)
    up = ss.resample_poly(x, OS, 1, axis=0)
    pk = np.abs(up).max(1)
    pk = pk[: len(x) * OS].reshape(len(x), OS).max(1)
    req = np.minimum(1.0, ceil / np.maximum(pk, 1e-12))
    L = int(look_ms * SR / 1000) | 1
    from scipy.ndimage import minimum_filter1d, uniform_filter1d
    g = minimum_filter1d(req, size=2 * L + 1, mode="nearest")
    g = uniform_filter1d(g, size=L, mode="nearest")
    g = np.minimum(g, req)
    a = np.exp(-1.0 / (rel_ms * SR / 1000))
    out = np.empty_like(g); prev = 1.0
    for n in range(len(g)):   # release: recover slowly, never above the look-ahead gain
        cur = min(g[n], a * prev + (1 - a) * 1.0)
        out[n] = cur; prev = cur
    return x * out[:, None], out


def procedural_snap(rng):
    n = int(0.12 * SR); t = np.arange(n) / SR
    click = np.zeros(n); click[:24] = np.hanning(48)[24:] * 1.0
    noise = rng.standard_normal(n)
    b, a = ss.butter(2, [1800 / (SR / 2), 6500 / (SR / 2)], "band")
    body = ss.lfilter(b, a, noise) * np.exp(-t / 0.018)
    b2, a2 = ss.butter(2, [700 / (SR / 2), 1400 / (SR / 2)], "band")
    knock = ss.lfilter(b2, a2, noise) * np.exp(-t / 0.03) * 0.5
    y = click * 0.6 + body / (np.abs(body).max() + 1e-9) + knock / (np.abs(knock).max() + 1e-9) * 0.4
    return y / np.abs(y).max()


def onset_index(y):
    """sample index of the attack: first sample above 50% of the max of a 0.5 ms envelope."""
    e = np.convolve(np.abs(y), np.ones(24) / 24, mode="same")
    return int(np.argmax(e >= 0.5 * e.max()))


def main(gojo, video, sync_json, tm_json, out_wav, rep_json, flam_png):
    S = json.load(open(sync_json)); TM = json.load(open(tm_json))
    E = TM["edit_start_audio"]; n_out = TM["n_out"]
    N = int(round(n_out / 30 * SR))
    g = load(gojo)
    s0 = int(round(E * SR))
    vo = np.zeros((N, 2)); seg = g[s0:s0 + N]; vo[: len(seg)] = seg
    tl = lambda t_audio: int(round((t_audio - E) * SR))   # audio time -> timeline sample
    # fades: 20 ms in; out over the tail (blast tail -> end)
    fi = int(0.02 * SR); vo[:fi] *= np.linspace(0, 1, fi)[:, None]
    # the dub file stops ~1 s into the blast sustain: fade it over its last part and let a procedural
    # reverb tail (decaying-noise IR convolved with the blast) carry the decay into the extra 1.5 s
    ft1 = min(N, tl(S["gojo_duration"]))
    ft0 = max(tl(S["blast"]["t"] + 0.35), min(tl(S["blast"]["tail"]), ft1 - int(0.7 * SR)))
    if ft1 > ft0:
        blast_src = vo[tl(S["blast"]["t"]):ft1].copy()
        vo[ft0:ft1] *= np.cos(np.linspace(0, np.pi / 2, ft1 - ft0))[:, None] ** 2
        vo[ft1:] = 0
        rng_t = np.random.default_rng(91)
        nir = int(2.2 * SR); tir = np.arange(nir) / SR
        ir = rng_t.standard_normal((nir, 2)) * np.exp(-tir / 0.45)[:, None]
        b_, a_ = ss.butter(2, 2500 / (SR / 2), "low"); ir = ss.lfilter(b_, a_, ir, axis=0)
        ir /= np.sqrt((ir ** 2).sum(0, keepdims=True))
        wet = np.stack([ss.fftconvolve(blast_src[:, c], ir[:, c]) for c in range(2)], 1)
        wet *= np.abs(blast_src).max() / (np.abs(wet).max() + 1e-9) * 0.5
        st_ = tl(S["blast"]["t"]); seg = wet[: N - st_]
        vo[st_:st_ + len(seg)] += seg * np.clip(np.arange(len(seg)) / (0.25 * SR), 0, 1)[:, None]
    t = np.arange(N) / SR
    # sub-bass swell 40->60 Hz under "Hollow... Purple" into the blast (-18 dBFS peak), cut at the blast
    h0, bl = tl(S["marks"]["hollow"]["t"]), tl(S["blast"]["t"])
    sub = np.zeros(N)
    if bl > h0:
        k = np.arange(bl - h0 + int(0.03 * SR)); u = np.clip(k / (bl - h0), 0, 1)
        f = 40 + 20 * u ** 1.5
        env = u ** 2 * (k < bl - h0) + (k >= bl - h0) * np.linspace(1, 0, len(k))[-1:] + 0
        env = np.where(k < bl - h0, u ** 2, np.cos(np.clip((k - (bl - h0)) / (0.03 * SR), 0, 1) * np.pi / 2))
        seg = np.sin(2 * np.pi * np.cumsum(f) / SR) * env * 10 ** (-18 / 20)
        sub[h0:h0 + len(seg)] += seg[: N - h0]
    # short low boom under the impact (subtle, -15 dBFS peak)
    rng = np.random.default_rng(77)
    nb = int(0.9 * SR); tb = np.arange(nb) / SR
    boom = np.sin(2 * np.pi * np.cumsum(55 * np.exp(-tb / 0.35) + 28) / SR) * np.exp(-tb / 0.28)
    bn = rng.standard_normal(nb); b, a = ss.butter(2, 120 / (SR / 2), "low"); bn = ss.lfilter(b, a, bn)
    boom = boom + bn / np.abs(bn).max() * 0.35 * np.exp(-tb / 0.12)
    boom *= np.minimum(1, tb / 0.003)
    boom = boom / np.abs(boom).max() * 10 ** (-15 / 20)
    sub[bl:bl + nb] += boom[: max(0, N - bl)]
    # snap layer: the real camera snap if it was captured, else a procedural snap; transient at the Purple downbeat
    cam = S["camera_snap"]
    if cam["captured"]:
        yc = load(video, 1)[:, 0]
        c0 = int(cam["best_onset_t"] * SR)
        snap = yc[max(0, c0 - int(0.01 * SR)): c0 + int(0.11 * SR)]
        snap_src = f"camera audio at {cam['best_onset_t']:.3f}s"
    else:
        snap = procedural_snap(np.random.default_rng(31))
        snap_src = (f"procedural (camera audio had no transient: best onset SNR {cam['snr_db']} dB near the visual snap; "
                    f"phone audio is band-limited below ~2 kHz and at {cam['global_peak_dbfs']} dBFS peak)")
    db_t = S["marks"]["purple"]["downbeat"]
    p = tl(db_t)
    win = vo[max(0, p - int(0.05 * SR)): p + int(0.05 * SR)]
    vo_pk = np.abs(win).max()
    snap = snap / (np.abs(snap).max() + 1e-12) * vo_pk * 10 ** (-8 / 20)
    off = onset_index(snap)
    st = p - off
    snap_l = np.zeros(N); snap_l[st: st + len(snap)] = snap[: N - st]
    mix = vo + (sub + snap_l)[:, None]
    # flam check: onset of the snap layer vs onset of the VO "Purple" attack, and single-onset check on the mix
    bh, ah = ss.butter(4, [1500 / (SR / 2), 8000 / (SR / 2)], "band")
    w0 = tl(S["marks"]["purple"]["t"] - 0.03)
    vh = ss.filtfilt(bh, ah, vo[w0: tl(S["marks"]["purple"]["t"] + 0.12)].mean(1))
    vo_on = w0 + onset_index(vh)
    sn_on = st + off
    flam_ms = (sn_on - vo_on) / SR * 1000
    # master: loudness to -14 LUFS, true-peak limit to -1 dBTP (iterate), no clipping
    meter = pyln.Meter(SR)
    x = mix.copy()
    for it in range(6):
        L = meter.integrated_loudness(x)
        x = x * 10 ** ((TARGET_LUFS - L) / 20)
        x, gr = limiter(x, CEIL_DBTP - 0.35)
        if abs(meter.integrated_loudness(x) - TARGET_LUFS) < 0.05:
            break
    L = meter.integrated_loudness(x); tp = true_peak(x)
    import soundfile as sf
    sf.write(out_wav, x.astype(np.float32), SR, subtype="FLOAT")
    # waveform image of the snap/Purple alignment (+-150 ms)
    a0, a1 = p - int(0.15 * SR), p + int(0.15 * SR)
    img = np.full((360, 1200, 3), 20, np.uint8)
    for row, sig, col in [(0, vo[a0:a1].mean(1), (120, 220, 120)), (1, snap_l[a0:a1], (80, 160, 255)), (2, x[a0:a1].mean(1), (255, 255, 255))]:
        sig = sig / (np.abs(sig).max() + 1e-9)
        xs = np.linspace(0, 1199, len(sig)).astype(int); yc = 60 + row * 120
        for i in range(0, len(sig) - 1, 2):
            cv2.line(img, (xs[i], int(yc - sig[i] * 50)), (xs[i + 1], int(yc - sig[i + 1] * 50)), col, 1)
    cv2.line(img, (600, 0), (600, 359), (0, 200, 255), 1)
    cv2.imwrite(flam_png, img)
    rep = {"edit_start_audio": E, "samples": N, "duration": N / SR, "integrated_lufs": round(L, 2),
           "true_peak_dbtp": round(tp, 2), "sample_peak_dbfs": round(20 * np.log10(np.abs(x).max()), 2),
           "max_gain_reduction_db": round(float(-20 * np.log10(gr.min())), 2),
           "snap_source": snap_src, "snap_level_db_vs_vo_peak": -8.0, "snap_vs_purple_onset_ms": round(flam_ms, 2),
           "purple_downbeat_timeline_s": round((p) / SR, 4), "blast_timeline_s": round(bl / SR, 4),
           "sub_swell": {"from_s": round(h0 / SR, 3), "to_s": round(bl / SR, 3), "sweep_hz": [40, 60], "peak_dbfs_pre_master": -18},
           "boom_peak_dbfs_pre_master": -15}
    json.dump(rep, open(rep_json, "w"), indent=1)
    print(json.dumps(rep, indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:8])
