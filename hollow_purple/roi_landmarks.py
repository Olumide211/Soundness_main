"""Direct landmark-model tracking from a rotated ROI (MediaPipe's own tracking scheme, but without
dropping the hand when the presence score dips). Used where the stock Tasks pipeline loses the hand
(compact snap pose cropped at the bottom edge)."""
import numpy as np, cv2
from ai_edge_litert.interpreter import Interpreter

S = 224


class ROITracker:
    def __init__(self, model="/work/hlm/hand_landmarks_detector.tflite"):
        self.it = Interpreter(model, num_threads=4)
        self.it.allocate_tensors()
        self.inp = self.it.get_input_details()[0]["index"]
        outs = self.it.get_output_details()
        self.o_lm = [o["index"] for o in outs if o["name"] == "Identity"][0]
        self.o_pr = [o["index"] for o in outs if o["name"] == "Identity_1"][0]

    @staticmethod
    def roi_from_landmarks(lm):
        """lm: (21,3) pixel coords. Returns center, size, angle (radians, image y down)."""
        pts = lm[:, :2]
        # orientation: from palm base (mean of 0,5,17 is unreliable as 0 is cropped) -> use 5,13 midline to 9 tip dir
        base = (pts[0] + pts[5] + pts[17]) / 3.0 * 0.5 + (pts[5] + pts[17]) / 2.0 * 0.5
        v = pts[9] - base
        ang = np.arctan2(v[0], -v[1])  # 0 when pointing up
        c, s = np.cos(-ang), np.sin(-ang)
        R = np.array([[c, -s], [s, c]])
        rp = (pts - pts.mean(0)) @ R.T
        mn, mx = rp.min(0), rp.max(0)
        ctr_r = (mn + mx) / 2
        size = max(mx - mn) * 2.0
        ctr_r = ctr_r + np.array([0, -0.1 * size])  # shift towards fingers like MediaPipe
        ctr = ctr_r @ np.linalg.inv(R).T + pts.mean(0)
        return ctr, size, ang

    def run(self, rgb, ctr, size, ang):
        c, s = np.cos(ang), np.sin(ang)
        # affine mapping crop coords (u,v in [0,S)) -> image coords
        ux = np.array([c, s]) * size / S
        vy = np.array([-s, c]) * size / S
        o = ctr - ux * S / 2 - vy * S / 2
        M_c2i = np.array([[ux[0], vy[0], o[0]], [ux[1], vy[1], o[1]]])
        M_i2c = cv2.invertAffineTransform(M_c2i)
        crop = cv2.warpAffine(rgb, M_i2c, (S, S), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
        x = crop.astype(np.float32)[None] / 255.0
        self.it.set_tensor(self.inp, x)
        self.it.invoke()
        lm = self.it.get_tensor(self.o_lm).reshape(21, 3).astype(np.float64)
        pr = float(self.it.get_tensor(self.o_pr).ravel()[0])
        xy = lm[:, :2] @ M_c2i[:, :2].T + M_c2i[:, 2]
        z = lm[:, 2] * size / S
        return np.concatenate([xy, z[:, None]], 1), pr
