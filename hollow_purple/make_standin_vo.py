"""Builds a STAND-IN for gojo.mp3 (the real dub was not supplied): local Piper TTS of the same script,
phrase-placed at dub-like pacing, pitched down with a short room reverb, plus a procedurally synthesized
blast impact at ~10.95 s. Output: 13.0 s mp3. Deterministic (noise_scale = 0, seeded RNG).

usage: make_standin_vo.py <out.mp3>
"""
import sys, io, wave, subprocess
import numpy as np, librosa, soundfile as sf
import scipy.signal as ss
from piper import PiperVoice, SynthesisConfig
from faster_whisper import WhisperModel

SR = 48000
DUR = 13.0
VOICE = "/work/piper/en_US-ryan-high.onnx"
# (text, key word, time the key word should start, length_scale)
PHRASES = [
    ("Take the amplified...", "amplified", 0.65, 1.12),
    ("and the reversal...", "reversal", 3.00, 1.12),
    ("then smash together those two different infinities to create imaginary mass.", "smash", 4.85, 0.76),
    ("Imaginary Technique:", "imaginary", 7.95, 1.05),
    ("Hollow...", "hollow", 9.45, 1.45),
    ("Purple.", "purple", 10.80, 1.25),
]
BLAST_T = 10.92


def tts(voice, text, ls):
    cfg = SynthesisConfig(length_scale=ls, noise_scale=0.0, noise_w_scale=0.0)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        voice.synthesize_wav(text, w, syn_config=cfg)
    buf.seek(0)
    y, sr = sf.read(buf)
    y = librosa.resample(y.astype(np.float32), orig_sr=sr, target_sr=SR)
    # trim leading/trailing silence
    yt, idx = librosa.effects.trim(y, top_db=45)
    return y[idx[0]:idx[1]]


def word_offset(model, y, word):
    y16 = librosa.resample(y, orig_sr=SR, target_sr=16000)
    segs, _ = model.transcribe(y16, word_timestamps=True, temperature=0.0, language="en", beam_size=5)
    for s in segs:
        for w in s.words:
            if word in w.word.lower():
                return w.start
    return 0.0


def onset_refine(y, t_guess):
    """Refine word start to the energy onset within +-80 ms of whisper's estimate."""
    hop = int(0.005 * SR)
    e = np.array([np.sqrt(np.mean(y[i:i + hop] ** 2)) for i in range(0, len(y) - hop, hop)])
    i0 = max(0, int((t_guess - 0.08) / 0.005)); i1 = min(len(e) - 1, int((t_guess + 0.08) / 0.005))
    d = np.diff(np.log(e[i0:i1 + 1] + 1e-6))
    return (i0 + int(np.argmax(d)) + 1) * 0.005 if len(d) else t_guess


def reverb(y, rng, t60=0.9, mix=0.16):
    n = int(t60 * SR)
    ir = rng.standard_normal(n) * np.exp(-6.9 * np.arange(n) / n)
    b, a = ss.butter(2, [200 / (SR / 2), 6000 / (SR / 2)], "band")
    ir = ss.lfilter(b, a, ir); ir /= np.sqrt(np.sum(ir ** 2))
    wet = ss.fftconvolve(y, ir)[: len(y)]
    return (1 - mix) * y + mix * wet * 0.6


def blast(rng):
    n = int(2.6 * SR); t = np.arange(n) / SR
    crack = rng.standard_normal(n) * np.exp(-t / 0.05)
    b, a = ss.butter(2, 1500 / (SR / 2), "high"); crack = ss.lfilter(b, a, crack) * 0.55
    f = 62 * np.exp(-t / 0.5) + 30
    thump = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.45) * 1.0
    rum = rng.standard_normal(n)
    b, a = ss.butter(2, 350 / (SR / 2), "low"); rum = ss.lfilter(b, a, rum)
    rum = rum / np.abs(rum).max() * np.exp(-t / 0.55) * 0.8
    mid = rng.standard_normal(n); b, a = ss.butter(2, [300 / (SR / 2), 2500 / (SR / 2)], "band")
    mid = ss.lfilter(b, a, mid); mid = mid / np.abs(mid).max() * np.exp(-t / 0.22) * 0.6
    att = np.minimum(1, t / 0.002)
    return (crack + thump + rum + mid) * att


def main(out):
    rng = np.random.default_rng(1234)
    voice = PiperVoice.load(VOICE)
    model = WhisperModel("small.en", device="cpu", compute_type="int8")
    track = np.zeros(int(DUR * SR))
    for text, key, t_key, ls in PHRASES:
        y = tts(voice, text, ls)
        y = librosa.effects.pitch_shift(y, sr=SR, n_steps=-1.0)
        off = onset_refine(y, word_offset(model, y, key))
        st = int(round((t_key - off) * SR))
        seg = y[: max(0, min(len(y), len(track) - st))]
        track[st: st + len(seg)] += seg / (np.abs(y).max() + 1e-9) * 0.5
        print(f"{text!r}: key '{key}' offset {off:.3f}s placed at {st / SR:.3f}s, ends {(st + len(seg)) / SR:.2f}s")
    # light compression-ish saturation + room
    track = np.tanh(track * 1.2) / np.tanh(1.2)
    track = reverb(track, rng)
    bl = blast(rng)
    s = int(BLAST_T * SR)
    track[s:] += bl[: len(track) - s] * 0.9
    track = track / np.abs(track).max() * 0.89
    fade = int(0.4 * SR)
    track[-fade:] *= np.linspace(1, 0, fade)
    sf.write("/work/standin_vo.wav", track.astype(np.float32), SR)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", "/work/standin_vo.wav", "-ac", "2", "-c:a", "libmp3lame",
                    "-b:a", "320k", out], check=True)


if __name__ == "__main__":
    main(sys.argv[1])
