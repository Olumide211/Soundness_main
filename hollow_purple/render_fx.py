"""Stage 3: effects. Float32 linear HDR, additive composite, dual-Kawase bloom, filmic shoulder tonemap,
grain + grade. Deterministic: every random draw comes from a seeded generator keyed by particle id / frame bucket.

usage: render_fx.py <plate.mp4> <track_out.json> <sync.json> <timemap.json> <out_square.mkv> <out_overlay.mov>
                    [--frames a,b,c --stills dir]
"""
import sys, json, math, argparse, subprocess
import numpy as np, cv2, moderngl
from common import read_frames, VideoWriter, FPS
from shaders import VS, WARP, ORBS, COMPOSITE, THRESH, KAWASE_DOWN, KAWASE_UP, RADIAL, FINAL

W = H = 1440
SEED = 20261206
C_BLUE = np.array([0.10, 0.32, 1.0]); C_RED = np.array([1.0, 0.08, 0.05]); C_PURP = np.array([0.55, 0.12, 1.0])


def ease_out_back(x, s=1.70158):
    x = np.clip(x, 0, 1) - 1
    return 1 + (s + 1) * x ** 3 + s * x ** 2


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a + 1e-9), 0, 1)
    return t * t * (3 - 2 * t)


def gsmooth(x, sigma):
    x = np.asarray(x, float)
    r = int(3 * sigma) + 1
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2); k /= k.sum()
    pad = np.pad(x, [(r, r)] + [(0, 0)] * (x.ndim - 1), mode="edge")
    return np.stack([np.convolve(pad[:, j], k, mode="valid") for j in range(x.shape[1])], 1) if x.ndim == 2 else np.convolve(pad, k, mode="valid")


# ============================================================== per-frame plan
class Plan:
    def __init__(self, T, S, TM):
        self.n = T["n"]; n = self.n
        E = TM["edit_start_audio"]; self.E = E
        L = np.asarray(T["lm"], float)[:, :, :2]
        k = {kk["state"]: kk["out_frame"] for kk in TM["knots"]}
        self.B, self.R, self.M, self.C, self.S, self.F = k["BLUE"], k["RED"], k["MERGE"], k["CHARGE"], k["SNAP"], k["FIRE"]
        fr = lambda t: int(round((t - E) * FPS))
        self.Fu = int(np.clip(fr(S["marks"]["mass"]["t"]), self.M + 20, self.C - 4))
        self.Ho = fr(S["marks"]["hollow"]["t"])
        scale = (np.linalg.norm(L[:, 5] - L[:, 9], axis=1) + np.linalg.norm(L[:, 9] - L[:, 13], axis=1)
                 + np.linalg.norm(L[:, 13] - L[:, 17], axis=1)) / 3
        scale = gsmooth(scale, 4.0)
        kv = L[:, 17] - L[:, 5]
        up = np.stack([kv[:, 1], -kv[:, 0]], 1); up /= np.linalg.norm(up, axis=1, keepdims=True)
        anchor = (L[:, 5] + L[:, 9] + L[:, 13]) / 3
        up *= np.sign(np.sum((L[:, 12] - anchor) * up, 1))[:, None]
        # blend with screen-up so orbs float "above" the tips even when the hand tilts
        up = 0.6 * up + 0.4 * np.array([0, -1.0]); up /= np.linalg.norm(up, axis=1, keepdims=True)
        up = gsmooth(up, 3.0); up /= np.linalg.norm(up, axis=1, keepdims=True)
        fw = 0.85 * scale
        self.fw, self.up, self.L, self.scale = fw, up, L, scale
        tip8, tip12 = gsmooth(L[:, 8], 1.5), gsmooth(L[:, 12], 1.5)
        rb = 0.92 * fw
        # 0.6 finger-widths of air between the fingertip and the orb's visible edge (core + rim ~1.15 r)
        def fdir(tip, pip):   # pointing direction of a finger, blended with the hand's up axis
            d = L[:, tip] - L[:, pip]; d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-6
            d = 0.65 * d + 0.35 * up; d = gsmooth(d, 3.0)
            return d / np.linalg.norm(d, axis=1, keepdims=True)
        d8, d12 = fdir(8, 6), fdir(12, 10)
        self.d8, self.d12 = d8, d12
        blue_rest = tip8 + d8 * (0.6 * fw + 1.15 * rb)[:, None]
        red_rest = tip12 + d12 * (0.6 * fw + 1.15 * rb)[:, None]
        i = np.arange(n)
        # audio RMS drive (attack 1 frame / release ~4 frames)
        rms = np.array(S["rms"]); hz = S["rms_hz"]
        ta = i / FPS + E
        raw = np.interp(ta, np.arange(len(rms)) / hz, rms, right=0)
        env = np.zeros(n)
        for j in range(n):
            prev = env[j - 1] if j else 0
            env[j] = raw[j] if raw[j] > prev else prev + (raw[j] - prev) * 0.25
        self.rms = env
        # ---- blue / red
        gb = ease_out_back((i - self.B + 1) / 4.0)
        Ib = sstep(self.B - 1, self.B + 3, i) * (i < self.Fu)
        gr = ease_out_back((i - self.R + 1) / 4.0)
        Ir = sstep(self.R - 1, self.R + 3, i) * (i < self.Fu)
        blue = blue_rest.copy(); red = red_rest.copy()
        tau = np.clip((i - self.M) / (self.Fu - self.M), 0, 1)
        mid = (blue_rest + red_rest) / 2; rel = (blue_rest - red_rest) / 2
        th = 2 * np.pi * 2.25 * tau ** 2
        rho = 1 - tau ** 1.6
        rot = np.stack([np.cos(th), -np.sin(th), np.sin(th), np.cos(th)], 1).reshape(n, 2, 2)
        sp = np.einsum("nij,nj->ni", rot, rel) * rho[:, None]
        msk = (i >= self.M)[:, None]
        blue = np.where(msk, mid + sp, blue); red = np.where(msk, mid - sp, red)
        shrink = 1 - 0.18 * tau
        self.blue = np.c_[blue, rb * np.clip(gb, 0, 2) * shrink, Ib]
        self.red = np.c_[red, rb * np.clip(gr, 0, 2) * shrink, Ir]
        # ---- purple
        pmid = (tip8 + tip12) / 2
        ch = np.clip((i - self.C) / max(1, self.S - self.C), 0, 1) ** 1.5
        ch = np.clip(ch + 0.25 * (env - 0.4) * (i >= self.C), 0, 1.15)
        hol = sstep(self.Ho - 2, self.Ho + 6, i)        # energy surge on "Hollow"
        ch = np.clip(ch + 0.15 * hol * (i < self.F), 0, 1.2)
        ch[i >= self.F] = 0
        self.charge = ch
        rp = 0.95 * fw * (1 + 0.42 * ch) * (1 + 0.08 * env * (i >= self.Fu))
        q = np.clip((i - self.S) / max(1, self.F - self.S), 0, 1)
        rp = np.where((i >= self.S) & (i < self.F), rp * (1 - 0.22 * q ** 2), rp)   # inhale: compress before the blast
        dp = (self.d8 + self.d12); dp /= np.linalg.norm(dp, axis=1, keepdims=True)
        p_rest = pmid + dp * (0.6 * fw + 1.2 * rp)[:, None]
        bl = sstep(self.Fu, self.Fu + 6, i)[:, None]
        mid_fu = mid[min(self.Fu, n - 1)]
        purple = (1 - bl) * mid_fu + bl * p_rest
        Ip = sstep(self.Fu - 1, self.Fu + 3, i) * (i < self.F) * (1 + 0.6 * ch)
        Ip = np.where((i >= self.S) & (i < self.F), Ip * (1.15 + 0.45 * q), Ip)
        self.purple = np.c_[purple, rp, Ip]
        # burst centre = purple orb at FIRE
        self.bc = purple[min(self.F - 1, n - 1)].copy()
        self.r_fire = rp[min(self.F - 1, n - 1)]
        self.exposure = 0.86 - 0.12 * sstep(self.C, self.S, i) * (i < self.F) + 0.0 * i
        self.exposure = np.where(i >= self.F, 0.74 + 0.12 * sstep(self.F, self.F + 30, i), self.exposure)
        self.pgrade = sstep(self.Fu, self.Fu + 10, i)
        self.ca = 2.0 + 16.0 * ch
        # camera shake 8-12 px, decaying over 0.45 s
        rng = np.random.default_rng(SEED + 7)
        self.shake = np.zeros((n, 2))
        dur = 0.45 * FPS
        dirs = rng.normal(size=(int(dur) + 2, 2)); dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
        for j in range(int(dur) + 1):
            f = self.F + j
            if f < n:
                a = 11.0 * (1 - j / dur) ** 2
                self.shake[f] = dirs[j] * a * (1.0 if j % 2 == 0 else -0.8)
        self.weak = T["weak"]


# ============================================================== CPU layers (lightning, particles, shards)
def bolt(rng, p0, p1, levels=6, rough=0.55):
    pts = [np.array(p0, float), np.array(p1, float)]
    amp = np.linalg.norm(np.subtract(p1, p0)) * 0.22
    for _ in range(levels):
        new = [pts[0]]
        for a, b in zip(pts, pts[1:]):
            d = b - a; nrm = np.array([-d[1], d[0]]) / (np.linalg.norm(d) + 1e-6)
            new += [(a + b) / 2 + nrm * rng.normal() * amp, b]
        pts = new; amp *= rough
    return np.array(pts)


def bucket(frame):
    """lightning regeneration cadence: alternating 2 and 3 frame holds."""
    b, f = 0, 0
    while True:
        h = 2 if b % 2 == 0 else 3
        if frame < f + h:
            return b
        f += h; b += 1


def draw_poly(img, pts, color, th):
    cv2.polylines(img, [np.round(pts).astype(np.int32)], False, color, th, cv2.LINE_8)


def cpu_layer(P, i):
    E = np.zeros((H, W, 3), np.float32)
    A = np.zeros((H, W), np.float32)
    t = i / FPS
    # --- blue debris pulled inward (B .. Fu)
    bx, by, br, bI = P.blue[i]
    if bI > 0.01 and br > 2:
        rng = np.random.default_rng(SEED + 1)
        N = 46
        a0 = rng.uniform(0, 2 * np.pi, N); ph = rng.uniform(0, 1, N); rate = rng.uniform(0.35, 0.8, N)
        rmax = rng.uniform(2.6, 4.8, N); sz = rng.uniform(1.5, 4.0, N); tint = rng.uniform(0.5, 1.0, N)
        tb = (i - P.B) / FPS
        u = (ph + tb * rate) % 1.0
        rr = br * (0.95 + (rmax - 0.95) * (1 - u) ** 1.4)
        ang = a0 + 2.5 * u ** 2 + tb * 1.4
        fade = np.clip(u / 0.15, 0, 1) * np.clip((1 - u) / 0.12, 0, 1) * min(1, bI)
        for j in range(N):
            if fade[j] < 0.02:
                continue
            p = np.array([bx + rr[j] * np.cos(ang[j]), by + rr[j] * np.sin(ang[j])])
            tang = np.array([-np.sin(ang[j]), np.cos(ang[j])]); inward = -np.array([np.cos(ang[j]), np.sin(ang[j])])
            v = tang * 0.7 + inward * 0.6
            q = p - v * (4 + 10 * (1 - u[j]) * 0)
            col = (np.array([0.35, 0.45, 0.8]) * tint[j] * 1.6 + np.array([0.1, 0.3, 1.0]) * 2.0 * u[j] ** 3) * fade[j]
            draw_poly(E, np.array([q, p]), tuple(float(c) for c in col), max(1, int(round(sz[j] * (0.6 + 0.4 * (1 - u[j]))))))
    # --- red sparks flying outward (R .. Fu)
    rx, ry, rr_, rI = P.red[i]
    if rI > 0.01 and rr_ > 2:
        rng = np.random.default_rng(SEED + 2)
        N = 40
        a0 = rng.uniform(0, 2 * np.pi, N); ph = rng.uniform(0, 1, N); rate = rng.uniform(0.9, 1.8, N)
        dist = rng.uniform(2.5, 5.0, N); curl = rng.uniform(-0.6, 0.6, N)
        tr = (i - P.R) / FPS
        u = (ph + tr * rate) % 1.0
        rr = rr_ * (0.9 + dist * u)
        ang = a0 + curl * u
        fade = (1 - u) ** 1.5 * np.clip(u / 0.05, 0, 1) * min(1, rI)
        for j in range(N):
            if fade[j] < 0.02:
                continue
            d = np.array([np.cos(ang[j]), np.sin(ang[j])])
            p = np.array([rx, ry]) + d * rr[j]
            q = p - d * (10 + 26 * (1 - u[j]))
            col = np.array([1.0, 0.32, 0.08]) * 5.0 * fade[j] + np.array([1, 0.8, 0.5]) * 2.0 * fade[j] ** 3
            draw_poly(E, np.array([q, p]), tuple(float(c) for c in col), 2)
    # --- lightning + anti-lightning around the purple orb (after fusion, density from charge x RMS)
    px, py, pr, pI = P.purple[i]
    if pI > 0.05 and i < P.F:
        ch = P.charge[i]; env = P.rms[i]
        nb = int(round(1 + (2 + 9 * ch) * (0.35 + 0.9 * env)))
        na = int(round(ch * 3 + env * 1.2))
        rng = np.random.default_rng(SEED * 3 + bucket(i))
        for kk in range(nb):
            a = rng.uniform(0, 2 * np.pi)
            d = np.array([np.cos(a), np.sin(a)])
            L0 = pr * 0.85; L1 = pr * rng.uniform(1.7, 3.0 + 1.6 * ch)
            pts = bolt(rng, (px + d[0] * L0, py + d[1] * L0), (px + d[0] * L1, py + d[1] * L1))
            draw_poly(E, pts, (0.9, 0.25, 2.2), 5)
            draw_poly(E, pts, (3.2, 2.4, 5.0), 2)
            if rng.uniform() < 0.45:   # branch
                m = len(pts) // 2 + rng.integers(-8, 8)
                q0 = pts[m]; bd = (pts[-1] - pts[0]); ang = math.atan2(bd[1], bd[0]) + rng.choice([-1, 1]) * rng.uniform(0.4, 0.9)
                q1 = q0 + np.array([math.cos(ang), math.sin(ang)]) * np.linalg.norm(bd) * rng.uniform(0.3, 0.5)
                bp = bolt(rng, q0, q1, levels=5)
                draw_poly(E, bp, (0.6, 0.15, 1.5), 3)
                draw_poly(E, bp, (2.0, 1.5, 3.4), 1)
        for kk in range(na):
            a = rng.uniform(0, 2 * np.pi)
            d = np.array([np.cos(a), np.sin(a)])
            pts = bolt(rng, (px + d[0] * pr * 0.95, py + d[1] * pr * 0.95), (px + d[0] * pr * rng.uniform(1.5, 2.6), py + d[1] * pr * rng.uniform(1.5, 2.6)))
            cv2.polylines(A, [np.round(pts).astype(np.int32)], False, 0.85, 4, cv2.LINE_8)
    # --- FIRE: shards (purple + black) expanding past the frame edge
    if i >= P.F:
        k = i - P.F
        rng = np.random.default_rng(SEED + 5)
        N = 44
        ang = np.sort(rng.uniform(0, 2 * np.pi, N)); Lm = rng.uniform(1.0, 2.3, N) * 1500
        wid = rng.uniform(0.018, 0.06, N); dark = rng.uniform(0, 1, N) < 0.42; r0 = rng.uniform(0.3, 1.0, N)
        grow = 1 - np.exp(-(k + 0.6) / 2.6)
        fade = np.exp(-max(0, k - 3) / 4.0)
        if fade > 0.02:
            c = P.bc
            for j in range(N):
                d = np.array([np.cos(ang[j]), np.sin(ang[j])]); nrm = np.array([-d[1], d[0]])
                base = c + d * P.r_fire * r0[j] * (1 + 2.5 * grow)
                tip = c + d * Lm[j] * grow
                w = np.linalg.norm(tip - base) * wid[j] * 0.5
                poly = np.array([base + nrm * w, tip, base - nrm * w]).round().astype(np.int32)
                if dark[j]:
                    cv2.fillConvexPoly(A, poly, float(0.92 * fade), cv2.LINE_8)
                else:
                    cv2.fillConvexPoly(E, poly, (0.55 * fade, 0.08 * fade, 1.5 * fade), cv2.LINE_8)
                    draw_poly(E, np.array([base, base + (tip - base) * 0.7]), (1.6 * fade, 1.0 * fade, 2.6 * fade), 2)
        # embers lingering through the tail
        rng = np.random.default_rng(SEED + 9)
        N = 170
        a = rng.uniform(0, 2 * np.pi, N); sp = rng.uniform(120, 1100, N); life = rng.uniform(1.0, 3.6, N)
        t0 = rng.uniform(0, 0.25, N); drag = rng.uniform(1.2, 2.6, N); sz = rng.integers(2, 5, N)
        wob = rng.uniform(0, 2 * np.pi, N); hue = rng.uniform(0, 1, N); r0 = rng.uniform(0.2, 1.2, N)
        tt = k / FPS - t0
        for j in range(N):
            if tt[j] <= 0 or tt[j] > life[j]:
                continue
            d = np.array([np.cos(a[j]), np.sin(a[j])])
            s = sp[j] * (1 - np.exp(-drag[j] * tt[j])) / drag[j]
            p = P.bc + d * (P.r_fire * r0[j] + s) + np.array([18 * math.sin(wob[j] + tt[j] * 3), -55 * tt[j] ** 1.3])
            v = d * sp[j] * np.exp(-drag[j] * tt[j]) + np.array([0, -60])
            q = p - v / FPS * 0.9
            fl = 0.65 + 0.35 * math.sin(tt[j] * 23 + wob[j] * 5)
            f = (1 - tt[j] / life[j]) ** 1.3 * fl
            col = (np.array([0.75, 0.15, 1.0]) * (1 - hue[j]) + np.array([1.0, 0.35, 0.9]) * hue[j]) * 3.2 * f
            draw_poly(E, np.array([q, p]), tuple(float(x) for x in col), int(sz[j]))
    E = cv2.GaussianBlur(E, (0, 0), 0.75)
    A = cv2.GaussianBlur(A, (0, 0), 0.9)
    return np.dstack([E, A]).astype(np.float32)


def hand_mask(P, i):
    """feathered hand mask from landmark capsules + palm polygon (landmark 0 unused: the wrist is cropped)."""
    s = 0.5
    m = np.zeros((int(H * s), int(W * s)), np.uint8)
    L = P.L[i] * s; sc = P.scale[i] * s; up = P.up[i]
    for chain in [(1, 2, 3, 4), (5, 6, 7, 8), (9, 10, 11, 12), (13, 14, 15, 16), (17, 18, 19, 20)]:
        cv2.polylines(m, [np.round(L[list(chain)]).astype(np.int32)], False, 255, max(2, int(sc * 0.85)), cv2.LINE_AA)
    down = -up * sc * 4
    palm = np.array([L[5], L[9], L[13], L[17], L[17] + down, L[1] + down, L[1], L[2]])
    cv2.fillConvexPoly(m, np.round(palm).astype(np.int32), 255, cv2.LINE_AA)
    m = cv2.GaussianBlur(m.astype(np.float32) / 255, (0, 0), max(1.0, sc * 0.25))
    return cv2.resize(m, (W, H), interpolation=cv2.INTER_LINEAR)


# ============================================================== GL
class GL:
    def __init__(self):
        self.ctx = moderngl.create_standalone_context(backend="egl")
        ctx = self.ctx
        self.vbo = ctx.buffer(np.array([-1, -1, 1, -1, -1, 1, 1, 1], "f4").tobytes())
        self.p = {}
        for name, src in dict(warp=WARP, orbs=ORBS, comp=COMPOSITE, thr=THRESH, down=KAWASE_DOWN, up=KAWASE_UP,
                              radial=RADIAL, final=FINAL).items():
            prog = ctx.program(vertex_shader=VS, fragment_shader=src)
            self.p[name] = (prog, ctx.vertex_array(prog, [(self.vbo, "2f", "in_pos")]))

        def tex(w, h, c=4, dt="f4"):
            t = ctx.texture((w, h), c, dtype=dt)
            t.filter = (moderngl.LINEAR, moderngl.LINEAR); t.repeat_x = False; t.repeat_y = False
            return t
        self.tex = tex
        self.t_plate = tex(W, H, 3, "f1")
        self.t_cpu = tex(W, H, 4); self.t_cpu2 = tex(W, H, 4)
        self.t_hand = tex(W, H, 1)
        self.t_warp = tex(W, H); self.t_orbs = tex(W, H); self.t_hdr = tex(W, H)
        self.t_out = tex(W, H, 4, "f1")
        self.lv = []
        w, h = W // 2, H // 2
        for _ in range(5):
            self.lv.append((tex(w, h), w, h)); w //= 2; h //= 2
        self.up_t = [(tex(t[1], t[2]), t[1], t[2]) for t in self.lv]
        self.fb = {}

    def fbo(self, t):
        if id(t) not in self.fb:
            self.fb[id(t)] = self.ctx.framebuffer(color_attachments=[t])
        return self.fb[id(t)]

    def run(self, name, target, w, h, uniforms, textures):
        prog, vao = self.p[name]
        for k, v in uniforms.items():
            if k in prog:
                prog[k].value = v
        for unit, (k, t) in enumerate(textures.items()):
            if k in prog:
                t.use(unit); prog[k].value = unit
        if "uRes" in prog:
            prog["uRes"].value = (float(w), float(h))
        f = self.fbo(target); f.use(); self.ctx.viewport = (0, 0, w, h)
        vao.render(moderngl.TRIANGLE_STRIP)


def render(args):
    T = json.load(open(args.track)); S = json.load(open(args.sync)); TM = json.load(open(args.timemap))
    P = Plan(T, S, TM)
    g = GL()
    sel = set(int(x) for x in args.frames.split(",")) if args.frames else None
    out = None; ov = None
    if not sel:
        out = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                                "-r", str(FPS), "-i", "-", "-c:v", "ffv1", "-level", "3", "-pix_fmt", "rgb24", args.out],
                               stdin=subprocess.PIPE)
        ov = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{W}x{H}",
                               "-r", str(FPS), "-i", "-", "-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt",
                               "yuva444p10le", "-alpha_bits", "16", "-vendor", "apl0", args.overlay], stdin=subprocess.PIPE)
    log = {"F": P.F, "S": P.S, "Fu": P.Fu, "C": P.C, "B": P.B, "R": P.R, "M": P.M}
    for i, fr in enumerate(read_frames(args.plate, pix="rgb24")):
        if sel and i not in sel:
            continue
        t = i / FPS
        g.t_plate.write(np.ascontiguousarray(fr).tobytes())
        g.t_cpu.write(cpu_layer(P, i).tobytes())
        g.t_hand.write(hand_mask(P, i).astype(np.float32).tobytes())
        z4 = (0.0, 0.0, 1.0, 0.0)
        blue = tuple(map(float, P.blue[i])) if P.blue[i, 3] > 0.001 else z4
        red = tuple(map(float, P.red[i])) if P.red[i, 3] > 0.001 else z4
        purple = tuple(map(float, P.purple[i])) if P.purple[i, 3] > 0.001 else z4
        k = i - P.F
        shock = (float(P.bc[0]), float(P.bc[1]), float(2300 * (1 - math.exp(-(k + 1) / 7.0))), float(34 * math.exp(-k / 9.0))) if k >= 1 else z4
        common = {"uTime": float(t), "uFrame": i}
        g.run("warp", g.t_warp, W, H, {**common, "uBlue": blue, "uRed": red, "uPurple": purple, "uCharge": float(P.charge[i]),
                                         "uCA": float(P.ca[i]) if purple[3] > 0 else 0.0, "uShock": shock,
                                         "uExposure": float(P.exposure[i])}, {"uPlate": g.t_plate})
        pinch = z4
        dk = i - P.Fu
        if -1 <= dk <= 3:
            pinch = (float(P.purple[i, 0]), float(P.purple[i, 1]), float(P.fw[i] * 0.9), [0.35, 1.0, 0.55, 0.25, 0.1][dk + 1])
        burst = (float(P.bc[0]), float(P.bc[1]), float(P.r_fire * (1.2 + 0.6 * k)), float(1.3 * math.exp(-k / 4.0))) if k >= 0 else z4
        g.run("orbs", g.t_orbs, W, H, {**common, "uBlue": blue, "uRed": red, "uPurple": purple, "uCharge": float(P.charge[i]),
                                         "uPulse": float(P.rms[i]), "uPinch": pinch, "uBurst": burst}, {})
        cpu_tex = g.t_cpu
        if k >= 0 and k < 14:
            g.run("radial", g.t_cpu2, W, H, {"uCenter": (float(P.bc[0]), float(P.bc[1])), "uAmount": float(0.32 * math.exp(-k / 5.0))},
                  {"uSrc": g.t_cpu})
            cpu_tex = g.t_cpu2
        # spill lights (first two active orbs)
        lights = []
        for o, c in [(blue, C_BLUE), (red, C_RED), (purple, C_PURP)]:
            if o[3] > 0:
                lights.append((o, c * (1 + 0.8 * P.charge[i]), 0.55 * min(o[3], 1.6)))
        if k >= 0 and k < 40:
            lights.append(((float(P.bc[0]), float(P.bc[1]), float(P.r_fire * 2), 1.0), C_PURP, 0.9 * math.exp(-k / 6.0)))
        lights = (lights + [((0., 0., 1., 0.), np.zeros(3), 0.0)] * 2)[:2]
        uni = {}
        for j, (o, c, s) in enumerate(lights):
            uni[f"uL{j}"] = (o[0], o[1], max(o[2], 1.0), float(s)); uni[f"uC{j}"] = tuple(map(float, c))
        ring = (float(P.bc[0]), float(P.bc[1]), shock[2], float(2.2 * math.exp(-k / 6.0))) if k >= 1 else z4
        g.run("comp", g.t_hdr, W, H, {**common, **uni, "uRing": ring},
              {"uWarped": g.t_warp, "uOrbs": g.t_orbs, "uCpu": cpu_tex, "uHand": g.t_hand})
        # bloom: threshold at 1/2, 5-level dual Kawase down/up
        t0, w0, h0 = g.lv[0]
        g.run("thr", t0, w0, h0, {"uThr": 1.0, "uKnee": 0.5}, {"uSrc": g.t_hdr})
        for j in range(1, 5):
            src, sw, sh = g.lv[j - 1]; dst, dw, dh = g.lv[j]
            g.run("down", dst, dw, dh, {"uSrcRes": (float(sw), float(sh))}, {"uSrc": src})
        cur = g.lv[4]
        for j in range(3, -1, -1):
            dst, dw, dh = g.up_t[j]
            g.run("up", dst, dw, dh, {"uSrcRes": (float(cur[1]), float(cur[2])), "uHasAdd": 1.0}, {"uSrc": cur[0], "uAdd": g.lv[j][0]})
            cur = g.up_t[j]
        bloom = cur[0]
        flash = 0.93 if k == 0 else 0.0
        impact = 1.0 if k in (1, 2) else 0.0
        fin = {**common, "uBloomStr": 0.45, "uPurpleGrade": float(P.pgrade[i]), "uFlash": flash, "uImpact": impact,
               "uGrain": 1.5 / 255}
        g.run("final", g.t_out, W, H, {**fin, "uMode": 0}, {"uHdr": g.t_hdr, "uBloom": bloom, "uOrbs": g.t_orbs, "uCpu": cpu_tex, "uWarped": g.t_warp})
        img = np.frombuffer(g.t_out.read(), np.uint8).reshape(H, W, 4)[:, :, :3].copy()
        g.run("final", g.t_out, W, H, {**fin, "uMode": 1}, {"uHdr": g.t_hdr, "uBloom": bloom, "uOrbs": g.t_orbs, "uCpu": cpu_tex})
        ovl = np.frombuffer(g.t_out.read(), np.uint8).reshape(H, W, 4).copy()
        if impact or flash:
            ovl = np.dstack([img, np.full((H, W), 255 if impact else int(flash * 255), np.uint8)])
            if flash:
                ovl[:, :, :3] = 255
        # camera shake (whole frame; mirrored edges)
        dx, dy = P.shake[i]
        if abs(dx) + abs(dy) > 0.01:
            M = np.float32([[1, 0, dx], [0, 1, dy]])
            img = cv2.warpAffine(img, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
            ovl = cv2.warpAffine(ovl, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
        if sel:
            cv2.imwrite(f"{args.stills}/fx_{i:03d}.png", cv2.cvtColor(img, cv2.COLOR_RGB2BGR))
        else:
            out.stdin.write(img.tobytes()); ov.stdin.write(ovl.tobytes())
        if i % 50 == 0:
            print("frame", i, flush=True)
    if out:
        out.stdin.close(); out.wait(); ov.stdin.close(); ov.wait()
    json.dump({**log, "bc": P.bc.tolist(), "r_fire": float(P.r_fire), "shake": P.shake.tolist(),
               "purple": P.purple.tolist(), "blue": P.blue.tolist(), "red": P.red.tolist(), "charge": P.charge.tolist(),
               "rms": P.rms.tolist()}, open(args.out + ".plan.json", "w"))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    for a in ["plate", "track", "sync", "timemap", "out", "overlay"]:
        ap.add_argument(a)
    ap.add_argument("--frames"); ap.add_argument("--stills", default="/work/stills")
    render(ap.parse_args())
