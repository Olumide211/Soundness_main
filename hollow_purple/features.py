"""Per-frame gesture features from smoothed landmarks (wrist landmark 0 is never used)."""
import numpy as np


def straightness(L, a, b, c, d):
    seg = np.linalg.norm(L[:, b] - L[:, a], axis=-1) + np.linalg.norm(L[:, c] - L[:, b], axis=-1) + np.linalg.norm(L[:, d] - L[:, c], axis=-1)
    return np.linalg.norm(L[:, d] - L[:, a], axis=-1) / (seg + 1e-6)


def features(lm):
    L = np.asarray(lm, np.float64)[:, :, :2]
    scale = (np.linalg.norm(L[:, 5] - L[:, 9], axis=-1) + np.linalg.norm(L[:, 9] - L[:, 13], axis=-1)
             + np.linalg.norm(L[:, 13] - L[:, 17], axis=-1)) / 3.0  # ~ one knuckle spacing ~ finger width
    anchor = (L[:, 5] + L[:, 9] + L[:, 13]) / 3.0
    # "up" direction of the hand from the knuckle line (perpendicular to 5->17), pointing towards the fingers
    k = L[:, 17] - L[:, 5]
    up = np.stack([k[:, 1], -k[:, 0]], -1)
    up /= np.linalg.norm(up, axis=-1, keepdims=True) + 1e-6
    # make sure 'up' points towards the middle fingertip on average
    sgn = np.sign(np.median(np.sum((L[:, 12] - anchor) * up, -1)))
    up *= sgn

    def reach(tip, mcp):  # tip extension above its knuckle along the hand's up axis, in knuckle units
        return np.sum((L[:, tip] - L[:, mcp]) * up, -1) / scale

    f = {
        "scale": scale,
        "idx_ext": reach(8, 5), "mid_ext": reach(12, 9), "ring_ext": reach(16, 13), "pinky_ext": reach(20, 17),
        "idx_str": straightness(L, 5, 6, 7, 8), "mid_str": straightness(L, 9, 10, 11, 12),
        "gap812": np.linalg.norm(L[:, 8] - L[:, 12], axis=-1) / scale,
        "gap412": np.linalg.norm(L[:, 4] - L[:, 12], axis=-1) / scale,
        "gap48": np.linalg.norm(L[:, 4] - L[:, 8], axis=-1) / scale,
        "idx_vert": (L[:, 5, 1] - L[:, 8, 1]) / scale,  # index tip height above its knuckle in image space
        "anchor_x": anchor[:, 0], "anchor_y": anchor[:, 1],
    }
    return {k: np.asarray(v) for k, v in f.items()}
