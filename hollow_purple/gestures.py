"""Stage 1b: gesture state machine (forward-only, hysteresis + minimum dwell) -> track.json.

usage: gestures.py <track_in.json> <track_out.json>
"""
import sys, json
import numpy as np
from features import features

DWELL = 4  # frames a condition must hold before a state is entered (start frame = first frame of the run)
STATES = ["NONE", "BLUE", "RED", "MERGE", "CHARGE", "SNAP", "FIRE"]


def first_run(cond, start, dwell=DWELL):
    run = 0
    for i in range(start, len(cond)):
        run = run + 1 if cond[i] else 0
        if run >= dwell:
            return i - dwell + 1
    return None


def detect(lm):
    f = features(lm)
    n = len(f["scale"])
    valid = f["scale"] > 60  # hand big enough to be in pose (the entry frames are garbage)
    st = {}
    # BLUE: index up, middle curled.  enter idx_ext>2.5 & mid_ext<1.0 (exit would need idx_ext<1.5)
    st["BLUE"] = first_run(valid & (f["idx_ext"] > 2.5) & (f["idx_vert"] > 2.6) & (f["mid_ext"] < 1.0), 0)
    # RED: middle also extended (enter >2.5; a dip below 1.5 would be an exit, but states only advance)
    st["RED"] = first_run(valid & (f["mid_ext"] > 2.5) & (f["idx_ext"] > 2.0), st["BLUE"] + 1)
    # MERGE: 8-12 gap closes (enter < 1.3 after being open > 1.8)
    open_seen = np.where(f["gap812"][st["RED"]:] > 1.8)[0]
    m0 = st["RED"] + (open_seen[0] if len(open_seen) else 0)
    st["MERGE"] = first_run(valid & (f["gap812"] < 1.3), m0)
    # CHARGE: thumb tip has closed in on the middle tip: gap412 < 1.6 knuckle-widths and still falling
    g = f["gap412"]
    dg = np.gradient(one_d_smooth(g, 5))
    st["CHARGE"] = first_run(valid & (g < 1.6) & (dg < 0.02), st["MERGE"] + 1)
    # SNAP: after sustained thumb-middle contact (gap412<1.0), first frame the contact breaks (gap412 > 1.5)
    contact = first_run(g < 1.0, st["CHARGE"], dwell=8)
    snap = None
    for i in range(contact + 8, n):
        if g[i] > 1.5 and g[i] - g[i - 1] > 0.3:
            snap = i; break
    st["SNAP"] = snap
    # PALM_OPEN: first frame after the snap with the palm open (ring finger extended)
    sc = f["scale"]
    po = [i for i in range(snap, min(n, snap + 12)) if f["ring_ext"][i] > 3.0]
    st["PALM_OPEN"] = po[0] if po else snap + 3
    # FIRE: the open-palm thrust (hand pushed away from the camera -> apparent hand scale shrinks) lands:
    # first frame where 90% of the push (scale drop from the snap to its minimum within 2 s) is done.
    seg = one_d_smooth(sc, 5)[snap:min(n, snap + 60)]
    jmin = int(np.argmin(seg)); drop = seg[0] - seg[jmin]
    jf = int(np.argmax(seg[: jmin + 1] <= seg[0] - 0.9 * drop))
    st["FIRE"] = snap + max(jf, st["PALM_OPEN"] - snap)
    order = ["BLUE", "RED", "MERGE", "CHARGE", "SNAP", "FIRE"]
    for a, b in zip(order, order[1:]):
        assert st[a] < st[b], (a, b, st)
    per_frame = []
    for i in range(n):
        cur = "NONE"
        for s in order:
            if i >= st[s]:
                cur = s
        if cur == "SNAP":
            cur = "CHARGE"  # SNAP is an event, the visual state stays CHARGE until FIRE
        per_frame.append(cur)
    feats = {k: np.round(v, 4).tolist() for k, v in f.items()}
    return {k: int(v) for k, v in st.items()}, per_frame, feats


def one_d_smooth(x, k):
    k = np.ones(k) / k
    return np.convolve(np.pad(x, (len(k) // 2, len(k) // 2), mode="edge"), k, mode="valid")


if __name__ == "__main__":
    d = json.load(open(sys.argv[1]))
    st, per, feats = detect(d["lm"])
    d["state_start"] = st
    d["state"] = per
    d["features"] = feats
    # flicker check: number of state changes must equal number of states entered
    changes = sum(1 for a, b in zip(per, per[1:]) if a != b)
    d["state_changes"] = changes
    json.dump(d, open(sys.argv[2], "w"))
    print("state starts:", {k: f"f{v} ({v / 30:.2f}s)" for k, v in st.items()}, "changes:", changes)
