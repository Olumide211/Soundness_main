"""Shared helpers: paths, video IO, One-Euro filter."""
import json, os, subprocess, math
import numpy as np

WORK = os.environ.get("HP_WORK", "/work")
OUT = os.environ.get("HP_OUT", "/out")
FPS = 30
W = H = 1440


def p(*a):
    return os.path.join(WORK, *a)


def load_json(name):
    with open(p(name)) as f:
        return json.load(f)


def save_json(name, obj):
    with open(p(name), "w") as f:
        json.dump(obj, f, indent=1)


def read_frames(path, size=None, pix="bgr24"):
    """Yield frames from a video via ffmpeg (deterministic decode)."""
    w, h = size or (W, H)
    cmd = ["ffmpeg", "-v", "error", "-i", path]
    if size:
        cmd += ["-vf", f"scale={w}:{h}:flags=area"]
    cmd += ["-f", "rawvideo", "-pix_fmt", pix, "-"]
    pr = subprocess.Popen(cmd, stdout=subprocess.PIPE, bufsize=10**8)
    n = w * h * 3
    while True:
        b = pr.stdout.read(n)
        if len(b) < n:
            break
        yield np.frombuffer(b, np.uint8).reshape(h, w, 3)
    pr.wait()


class VideoWriter:
    def __init__(self, path, w, h, fps=FPS, args=None, pix_in="bgr24", audio=None):
        cmd = ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", pix_in,
               "-s", f"{w}x{h}", "-r", str(fps), "-i", "-"]
        if audio:
            cmd += ["-i", audio, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "192k", "-shortest"]
        cmd += args or ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p"]
        cmd += [path]
        self.pr = subprocess.Popen(cmd, stdin=subprocess.PIPE, bufsize=10**8)

    def write(self, img):
        self.pr.stdin.write(np.ascontiguousarray(img).tobytes())

    def close(self):
        self.pr.stdin.close()
        self.pr.wait()


class OneEuro:
    """One-Euro filter (Casiez et al. 2012) over an ndarray signal sampled at fixed rate."""

    def __init__(self, freq, min_cutoff=1.0, beta=0.0, d_cutoff=1.0):
        self.freq, self.mc, self.beta, self.dc = freq, min_cutoff, beta, d_cutoff
        self.x = self.dx = None

    @staticmethod
    def _alpha(freq, cutoff):
        tau = 1.0 / (2 * math.pi * cutoff)
        return 1.0 / (1.0 + tau * freq)

    def __call__(self, x):
        x = np.asarray(x, np.float64)
        if self.x is None:
            self.x, self.dx = x.copy(), np.zeros_like(x)
            return x.copy()
        dx = (x - self.x) * self.freq
        a_d = self._alpha(self.freq, self.dc)
        self.dx = a_d * dx + (1 - a_d) * self.dx
        cutoff = self.mc + self.beta * np.abs(self.dx)
        a = 1.0 / (1.0 + self.freq / (2 * np.pi * cutoff))
        self.x = a * x + (1 - a) * self.x
        return self.x.copy()


def one_euro_bidir(seq, freq=FPS, min_cutoff=1.0, beta=0.0):
    """Forward + backward One-Euro pass, averaged -> zero-phase-ish smoothing (offline)."""
    seq = np.asarray(seq, np.float64)
    f = OneEuro(freq, min_cutoff, beta)
    fw = np.stack([f(s) for s in seq])
    b = OneEuro(freq, min_cutoff, beta)
    bw = np.stack([b(s) for s in seq[::-1]])[::-1]
    return 0.5 * (fw + bw)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0 + 1e-12), 0, 1)
    return t * t * (3 - 2 * t)
