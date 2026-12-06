"""Stage 2: picture-to-audio time map. Audio is the master clock (never stretched).

Knots (audio time -> source frame): BLUE->"amplified", RED->"reversal", MERGE->"smash",
CHARGE->"Imaginary (Technique)", SNAP->"Purple" downbeat, FIRE->blast transient.
Speed v(t) = sum_k v_k * phi_k(t): phi_k is a partition of unity (1 inside segment k, C2 smootherstep
ramps across each knot), so v(t) always lies between neighbouring v_k (no overshoot, no hard jumps).
The v_k are solved exactly (linear system) so that the integral of v over each segment equals its source
duration, so every knot lands exactly; knot output times are snapped to the frame grid.

usage: timemap.py <track.json> <sync.json> <timemap.json>
"""
import sys, json
import numpy as np

FPS = 30
VMIN, VMAX = 0.6, 1.6
DT = 1.0 / 3000


def smootherstep(x):
    x = np.clip(x, 0, 1)
    return x * x * x * (x * (6 * x - 15) + 10)


def build(knots_t, knots_s, t_end, s0, s_end, ramp_scale=1.0):
    T = np.concatenate([[0.0], knots_t, [t_end]])
    S = np.concatenate([[s0], knots_s, [s_end]])
    nseg = len(T) - 1
    L = np.diff(T)
    grid = np.arange(0, t_end + DT / 2, DT)
    # ramp windows at internal knots j=1..nseg-1
    phi = np.zeros((nseg, len(grid)))
    seg_of = np.clip(np.searchsorted(T, grid, side="right") - 1, 0, nseg - 1)
    for k in range(nseg):
        phi[k] = (seg_of == k).astype(float)
    for j in range(1, nseg):
        a = min(0.45 * L[j - 1], 0.5) * ramp_scale
        b = min(0.45 * L[j], 0.5) * ramp_scale
        m = (grid >= T[j] - a) & (grid <= T[j] + b)
        u = smootherstep((grid[m] - (T[j] - a)) / (a + b))
        phi[j - 1, m] = 1 - u
        phi[j, m] = u
    A = np.zeros((nseg, nseg))
    for i in range(nseg):
        mi = seg_of == i
        A[i] = phi[:, mi].sum(1) * DT
    v_k = np.linalg.solve(A, np.diff(S))
    v = v_k @ phi
    s = s0 + np.concatenate([[0], np.cumsum((v[1:] + v[:-1]) / 2 * DT)])
    return grid, v, s, v_k, T, S


def main(track_json, sync_json, out_json):
    tr = json.load(open(track_json)); sy = json.load(open(sync_json))
    st = tr["state_start"]; mk = sy["marks"]; nsrc = tr["n"]
    pairs = [("BLUE", "amplified", mk["amplified"]["t"]), ("RED", "reversal", mk["reversal"]["t"]),
             ("MERGE", "smash", mk["smash"]["t"]), ("CHARGE", "imaginary_technique", mk["imaginary_technique"]["t"]),
             ("SNAP", "purple_downbeat", mk["purple"]["downbeat"]), ("FIRE", "blast", sy["blast"]["t"])]
    E = round(mk["take"]["t"] - 0.3, 4)                    # edit start in audio time
    if E < 0:
        E = 0.0
    end_audio = sy["blast"]["tail"] + 1.5
    n_out = int(round((end_audio - E) * FPS))
    t_end = n_out / FPS
    kt = np.array([round((a - E) * FPS) / FPS for _, _, a in pairs])       # snapped to the frame grid
    ks = np.array([st[s] / FPS for s, _, _ in pairs])
    # head: continue the first segment's pace back to t=0; tail: real-time if source allows
    v1 = (ks[1] - ks[0]) / (kt[1] - kt[0])
    s0 = max(0.0, ks[0] - v1 * kt[0])
    if (ks[0] - s0) / kt[0] < VMIN:
        s0 = ks[0] - VMIN * kt[0]
    s_last = (nsrc - 1) / FPS
    s_end = min(ks[-1] + 1.0 * (t_end - kt[-1]), s_last)
    # widest (smoothest) ramps that keep every base speed in bounds; if the sync points make that impossible,
    # the ramp width that minimizes the worst excursion outside [VMIN, VMAX]
    best = None
    for scale in [1.0, 0.8, 0.6, 0.45, 0.3]:
        res = build(kt, ks, t_end, s0, s_end, scale)
        vk = res[3]
        viol = max(0.0, VMIN - vk.min(), vk.max() - VMAX)
        if best is None or viol < best[0] - 1e-4:
            best = (viol, scale, res)
        if viol == 0:
            break
    viol, scale, (grid, v, s, v_k, T, S) = best
    ok_bounds = bool(v.min() >= VMIN - 1e-3 and v.max() <= VMAX + 1e-3)
    # per output frame
    tf = np.arange(n_out) / FPS
    s_f = np.interp(tf, grid, s); v_f = np.interp(tf, grid, v)
    acc = np.gradient(v_f) * FPS
    knots = []
    for (state, word, a), t_k, s_k in zip(pairs, kt, ks):
        n_k = int(round(t_k * FPS))
        knots.append({"state": state, "word": word, "audio_t": a, "out_frame": n_k, "out_t": round(n_k / FPS + E, 4),
                      "src_frame": int(round(s_k * FPS)), "src_at_out_frame": round(float(s_f[n_k] * FPS), 3),
                      "residual_ms": round((n_k / FPS + E - a) * 1000, 1)})
    seg_names = ["head"] + [f"{a}->{b}" for (a, _, _), (b, _, _) in zip(pairs, pairs[1:])] + ["tail"]
    out = {"fps": FPS, "edit_start_audio": E, "n_out": n_out, "duration": round(t_end, 4),
           "ramp_scale": scale, "speed_bounds_ok": ok_bounds, "worst_speed_excursion": round(float(viol), 4),
           "segments": [{"name": nm, "t0": round(float(T[i]), 4), "t1": round(float(T[i + 1]), 4),
                         "src0": round(float(S[i]), 4), "src1": round(float(S[i + 1]), 4),
                         "base_speed": round(float(v_k[i]), 4),
                         "min_speed": round(float(v[(grid >= T[i]) & (grid <= T[i + 1])].min()), 4),
                         "max_speed": round(float(v[(grid >= T[i]) & (grid <= T[i + 1])].max()), 4)}
                        for i, nm in enumerate(seg_names)],
           "knots": knots, "src_t": np.round(s_f, 5).tolist(), "speed": np.round(v_f, 4).tolist(),
           "max_abs_accel": round(float(np.abs(acc).max()), 3),
           "min_src_step_frames": round(float(np.diff(s_f).min() * FPS), 4)}
    json.dump(out, open(out_json, "w"), indent=1)
    print(f"edit start {E:.3f}s (audio), {n_out} frames ({t_end:.2f}s), ramp_scale {scale}, bounds ok {ok_bounds}")
    for sg in out["segments"]:
        print(f"  {sg['name']:14s} out {sg['t0']:6.3f}-{sg['t1']:6.3f}  src {sg['src0']:6.3f}-{sg['src1']:6.3f}  "
              f"v_base {sg['base_speed']:.3f}  range [{sg['min_speed']:.3f},{sg['max_speed']:.3f}]")
    for k in knots:
        print("  ", k)
    print("min src step per out frame:", out["min_src_step_frames"], "frames")


if __name__ == "__main__":
    main(*sys.argv[1:4])
