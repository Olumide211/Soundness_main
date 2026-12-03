"""Original sound design for the Monica logo reveal (synthesised from scratch, numpy only)."""
import numpy as np, wave, sys

SR = 48000
DUR = 13.0
N = int(SR * DUR)
t = np.arange(N) / SR
rng = np.random.default_rng(11)
L = np.zeros(N); R = np.zeros(N)

def env_at(times, vals):
    return np.interp(t, times, vals)

def onepole_lp(x, fc):
    fc = np.broadcast_to(np.asarray(fc, float), x.shape)
    a = 1.0 - np.exp(-2 * np.pi * fc / SR)
    y = np.empty_like(x); s = 0.0
    for i in range(len(x)):
        s += a[i] * (x[i] - s); y[i] = s
    return y

def svf_bp(x, fc, q=2.0):
    fc = np.broadcast_to(np.asarray(fc, float), x.shape)
    f = 2 * np.sin(np.pi * np.clip(fc, 20, SR / 6) / SR)
    lo = bp = 0.0; y = np.empty_like(x); dq = 1.0 / q
    for i in range(len(x)):
        hi = x[i] - lo - dq * bp
        bp += f[i] * hi
        lo += f[i] * bp
        y[i] = bp
    return y

def add(sig, pan=0.0, at=0.0):
    """pan -1..1 (scalar or array), at = start time in seconds"""
    i0 = int(at * SR); n = min(len(sig), N - i0)
    if n <= 0: return
    p = np.broadcast_to(np.asarray(pan, float), (len(sig),))[:n]
    gl = np.cos((p + 1) * np.pi / 4); gr = np.sin((p + 1) * np.pi / 4)
    L[i0:i0 + n] += sig[:n] * gl; R[i0:i0 + n] += sig[:n] * gr

def seg(a, b):
    return np.clip((t - a) / (b - a), 0, 1)

# ---- 1. sub drone underneath the opening ----
drone = (np.sin(2 * np.pi * 41.2 * t) * 0.6 + np.sin(2 * np.pi * 82.4 * t + np.sin(t * 0.7)) * 0.25)
drone *= env_at([0, 0.3, 4.4, 6.1, 6.15], [0, 0.12, 0.17, 0.26, 0])
add(drone)

# ---- 2. ignition zap (0.25s) ----
n = int(0.7 * SR); tt = np.arange(n) / SR
f = 180 + 1400 * (1 - np.exp(-tt * 6))
zap = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 5) * 0.18
crack = rng.standard_normal(n) * (rng.random(n) > 0.985) * np.exp(-tt * 7) * 0.5
add(zap + onepole_lp(crack, 6000), pan=np.linspace(-0.6, 0.6, n), at=0.25)

# ---- 3. reveal swell + flyover air ----
noise = rng.standard_normal(N)
air_fc = env_at([0.6, 2.6, 4.6, 6.1], [200, 1400, 900, 5000])
air = svf_bp(noise, air_fc, 1.2)
air *= env_at([0.6, 1.4, 2.6, 4.6, 5.8, 6.12, 6.15], [0, 0.25, 0.16, 0.14, 0.4, 0.55, 0]) * 0.55
add(air, pan=np.sin(t * 0.7) * 0.4)

# ---- 4. ambient pad (E minor -> lifts at the reveal) ----
def pad(freqs, a, b, gain, fc0, fc1):
    n = int((b - a) * SR); tt = np.arange(n) / SR
    s = np.zeros(n)
    for k, fr in enumerate(freqs):
        for det in (-0.12, 0.0, 0.11):
            ph = rng.random() * 6.28
            ff = fr * (1 + det / 100 * 6)
            # soft saw from 6 harmonics
            for h in range(1, 7):
                s += np.sin(2 * np.pi * ff * h * tt + ph * h) / h * (0.7 ** (h - 1))
    s /= len(freqs) * 3
    s = onepole_lp(s, np.linspace(fc0, fc1, n))
    fade = np.minimum(1, tt / 0.8) * np.minimum(1, (b - a - tt) / 0.6)
    return s * fade * gain
add(pad([82.41, 123.47, 164.81, 196.0, 246.94], 1.0, 6.18, 0.32, 300, 2200), pan=0.0, at=1.0)

# ---- 5. riser into the wormhole ----
n = int(1.6 * SR); tt = np.arange(n) / SR
fr = 220 * 2 ** (tt / 1.6 * 2.2)
riser = np.sin(2 * np.pi * np.cumsum(fr) / SR) * 0.08 + np.sin(2 * np.pi * np.cumsum(fr * 1.5) / SR) * 0.05
riser *= (tt / 1.6) ** 2
add(riser, at=4.55)

# ---- 6. IMPACT at 6.2 ----
T_HIT = 6.2
n = int(3.5 * SR); tt = np.arange(n) / SR
boom = np.sin(2 * np.pi * np.cumsum(30 + 55 * np.exp(-tt * 9)) / SR) * np.exp(-tt * 1.6) * 0.95
burst = onepole_lp(rng.standard_normal(n), 2500 * np.exp(-tt * 3) + 120) * np.exp(-tt * 3.5) * 1.1
ting = sum(np.sin(2 * np.pi * f0 * tt) * np.exp(-tt * d) for f0, d in [(1318.5, 3.0), (1975.5, 3.8), (2637, 5.0), (3951, 6.0)]) * 0.05
add(np.tanh((boom + burst) * 1.3) * 0.8 + ting, at=T_HIT)

# ---- 7. orb whoosh to the M start (6.2-6.6) ----
n = int(0.6 * SR); tt = np.arange(n) / SR
wh = svf_bp(rng.standard_normal(n), 600 + 3000 * np.sin(np.pi * tt / 0.6), 3.0) * np.sin(np.pi * tt / 0.6) ** 2 * 0.5
add(wh, pan=np.linspace(0, -0.7, n), at=6.18)

# ---- 8. light-ribbon draw (6.55-8.25): laser tone + sparkles ----
a, b = 6.55, 8.3
n = int((b - a + 0.6) * SR); tt = np.arange(n) / SR
prog = np.clip(tt / (b - a), 0, 1); prog = np.where(prog < .5, 4 * prog ** 3, 1 - (-2 * prog + 2) ** 3 / 2)
fr = 330 + 660 * prog
laser = (np.sin(2 * np.pi * np.cumsum(fr) / SR) + 0.4 * np.sin(2 * np.pi * np.cumsum(fr * 2.003) / SR)) * 0.07
laser *= np.minimum(1, tt / 0.1) * np.clip((b - a + 0.15 - tt) / 0.3, 0, 1)
fizz = svf_bp(rng.standard_normal(n), 3000 + 5000 * prog, 4) * 0.12 * np.clip((b - a - tt) / 0.2, 0, 1)
panr = np.interp(prog, [0, .25, .5, .75, 1], [-0.75, -0.5, -0.35, -0.2, -0.1])
add(laser + fizz, pan=panr, at=a)
for k in range(46):
    st = a + rng.random() * (b - a)
    m = int(0.25 * SR); tk = np.arange(m) / SR
    f0 = rng.choice([2637, 3136, 3520, 3951, 4699, 5274])
    add(np.sin(2 * np.pi * f0 * tk) * np.exp(-tk * 28) * 0.03, pan=rng.uniform(-0.9, 0.3), at=st)

# ---- 9. "set" — ribbon solidifies (8.3) ----
n = int(2.0 * SR); tt = np.arange(n) / SR
setsnd = (np.sin(2 * np.pi * 98 * tt) * np.exp(-tt * 6) * 0.35 +
          sum(np.sin(2 * np.pi * f0 * tt) * np.exp(-tt * 2.2) for f0 in (659.25, 987.77, 1318.5)) * 0.04)
add(setsnd, pan=-0.35, at=8.28)

# ---- 10. letter plinks o-n-i-c-a ----
notes = [659.25, 783.99, 880.0, 987.77, 1174.66]
for i, f0 in enumerate(notes):
    st = 8.15 + i * 0.085 + 0.12
    m = int(1.6 * SR); tk = np.arange(m) / SR
    pl = (np.sin(2 * np.pi * f0 * tk) + 0.35 * np.sin(2 * np.pi * f0 * 2 * tk) * np.exp(-tk * 6) + 0.15 * np.sin(2 * np.pi * f0 * 3.01 * tk) * np.exp(-tk * 10))
    pl *= np.exp(-tk * 3.2) * np.minimum(1, tk / 0.003) * 0.11
    add(pl, pan=-0.05 + i * 0.18, at=st)

# ---- 11. glint "shing" (9.7-10.9) ----
n = int(1.8 * SR); tt = np.arange(n) / SR
shing = svf_bp(rng.standard_normal(n), 6000 + 4000 * tt, 6) * np.sin(np.pi * np.clip(tt / 1.2, 0, 1)) ** 2 * 0.12
bell = sum(np.sin(2 * np.pi * f0 * tt) * np.exp(-tt * 1.6) for f0 in (1975.5, 2959.9)) * 0.025 * np.minimum(1, tt / 0.4)
add(shing + bell, pan=np.linspace(-0.7, 0.7, n), at=9.75)

# ---- 12. resolve pad (E major add9) to the end ----
add(pad([82.41, 164.81, 207.65, 246.94, 369.99, 493.88], 6.25, 13.0, 0.36, 1800, 500), at=6.25)

# ---- reverb (stereo convolution) ----
def fftconv(x, h):
    n = len(x) + len(h) - 1; nf = 1 << (n - 1).bit_length()
    return np.fft.irfft(np.fft.rfft(x, nf) * np.fft.rfft(h, nf), nf)[:len(x)]
ir_n = int(2.4 * SR); ti = np.arange(ir_n) / SR
irL = rng.standard_normal(ir_n) * np.exp(-ti * 2.6); irR = rng.standard_normal(ir_n) * np.exp(-ti * 2.6)
irL = onepole_lp(irL, 5000); irR = onepole_lp(irR, 5000)
irL /= np.sqrt((irL ** 2).sum()); irR /= np.sqrt((irR ** 2).sum())
wet = 0.22
Lo = L + wet * fftconv(L, irL); Ro = R + wet * fftconv(R, irR)

# master: gentle glue + limiter + fades
out = np.stack([Lo, Ro], 1)
out = np.tanh(out * 1.1) / np.tanh(1.1)
out *= 0.89 / np.max(np.abs(out))
fade = np.ones(N); fi = int(0.02 * SR); fo = int(1.2 * SR)
fade[:fi] = np.linspace(0, 1, fi); fade[-fo:] = np.linspace(1, 0, fo) ** 1.5
out *= fade[:, None]
pcm = (out * 32767).astype(np.int16)
with wave.open(sys.argv[1] if len(sys.argv) > 1 else 'sound.wav', 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print('ok', out.shape)
