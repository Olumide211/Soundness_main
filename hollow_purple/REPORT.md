# HOLLOW PURPLE: render report

## Summary

- **Time taken:** about 53 min wall-clock, start to final QA, autonomous (no pauses). The full re-render from inputs (`run_all.sh`) takes about 6 min on this 4-core CPU box once the 120 fps intermediate exists, or about 26 min without it.
- **Tokens used:** the agent cannot read its own token meter from inside the session, so no exact figure is given. The session's usage view in Claude has the exact number.
- **Audio:** `hollow_purple_audio.mp3` (your upload, used as gojo.mp3): 12.94 s. It arrived mid-run, so every stage was re-run on it. A local-TTS stand-in had been used only to build and test the pipeline. None of it is in the deliverables.
- **Edit:** 419 frames = 13.967 s at 30 fps. It starts at dub time 0.400 s (0.300 s before "Take" at 0.700 s) and ends 1.5 s after the blast tail (12.88 s).
- **QA:** 23/23 automated checks passed. I also inspected the stills in `qa/` (every sync point, the fusion, the blast peak, the impact frame, the burst and 3 random frames, square and vertical).

## Sync points: audio time against video frame

The audio is the master clock and is never stretched: the dub plays from 0.400 s at 1.0x. Times below are in the edit timeline (dub time minus 0.400 s).

| State | Lands on | Audio time (s) | Video frame | Frame time (s) | Offset (ms) | Source frame shown |
|---|---|---|---|---|---|---|
| BLUE | "amplified" | 0.7400 | 22 | 0.7333 | -6.7 | 29 (exact: 29.001) |
| RED | "reversal" | 1.8000 | 54 | 1.8000 | -0.0 | 96 (exact: 96.003) |
| MERGE | "smash" | 3.0800 | 92 | 3.0667 | -13.3 | 155 (exact: 154.988) |
| CHARGE | "imaginary technique" | 7.7600 | 233 | 7.7667 | +6.7 | 229 (exact: 228.998) |
| SNAP | "purple downbeat" | 10.4440 | 313 | 10.4333 | -10.7 | 329 (exact: 328.999) |
| FIRE | "blast" | 11.5980 | 348 | 11.6000 | +2.0 | 364 (exact: 363.997) |

Every hard sync point is within 1 frame (the largest offset is 13.3 ms; the residuals come only from snapping knots to the 30 fps grid). End-to-end check on the delivered file: the white-flash frame against the blast transient decoded from its own AAC track gives -5.8 ms.

**How the word times were measured** (faster-whisper medium.en, int8, temperature 0, word timestamps):
1. A whole-file transcription, aligned to the known script with fuzzy Needleman-Wunsch. The dub says "*and* smash", not "then", and the alignment absorbs that.
2. A local re-transcription of a window starting at least 1.2 s before each target word. The dub has a music bed with no silences, and whole-file word times drifted by up to 0.65 s: "Purple" came out at 10.20 s when it is really at 10.82 s.
3. A snap to a consonant-band (1.5–8 kHz) onset within −80/+120 ms where one exists. A short word that Whisper stretched over preceding music ("Take", 0.00–0.92 s) takes the onset inside its span instead.
4. The "Purple" downbeat is the attack of the /p/ burst. The blast is the strongest broadband onset after it.

| Mark | Whole-file Whisper | Local Whisper | Chosen (s, dub time) | Method |
|---|---|---|---|---|
| take | 0.00 | 0.00 | 0.700 | local+onset inside stretched word |
| amplified | 1.14 | 1.14 | 1.140 | local+whisper |
| reversal | 2.22 | 2.20 | 2.200 | local+whisper |
| smash | 3.46 | 3.48 | 3.480 | local+whisper |
| imaginary_mass | 6.20 | 6.20 | 6.200 | local+whisper |
| mass | 6.86 | 6.84 | 6.840 | local+whisper |
| imaginary_technique | 8.08 | 8.16 | 8.160 | local+whisper |
| hollow | 9.90 | 9.96 | 9.960 | local+whisper |
| purple | 10.20 | 10.86 | 10.815 | local+consonant onset |
| purple downbeat | | | 10.8440 | /p/ burst attack |
| blast transient | | | 11.998 | onset detection (broadband + low band) |
| blast tail | | | 12.88 | envelope 35 dB below peak, or end of file |

I checked all of these against a spectrogram of the dub. Your rough timings in the brief were early: in the clip the snap is at about 10.97 s (not 9 s), and in the dub the blast is at 12.00 s (not 11 s), after a 1.15 s dramatic pause following "Purple".

## Retime (time map)

Speed is a partition of unity of per-segment base speeds with C2 smootherstep ramps across every knot, so there are no hard speed jumps and the speed never overshoots its neighbours. The base speeds are solved exactly so that every knot lands. Slowed or in-between frames come from a 120 fps motion-compensated intermediate (ffmpeg `minterpolate`, mci/aobmc/bidir); 314 of 419 output frames are interpolated, and the rest are original frames used untouched. The source step per output frame is at least 0.516 source frames, so no frame is ever repeated or frozen.

| Segment | Edit time (s) | Source time (s) | Base speed | Speed range |
|---|---|---|---|---|
| head | 0.000–0.733 | 0.000–0.967 | 1.307x | 1.31–1.58x |
| BLUE->RED | 0.733–1.800 | 0.967–3.200 | 2.130x ⚠ | 1.58–2.13x |
| RED->MERGE | 1.800–3.067 | 3.200–5.167 | 1.561x | 1.04–1.86x |
| MERGE->CHARGE | 3.067–7.767 | 5.167–7.633 | 0.516x ⚠ | 0.52–1.04x |
| CHARGE->SNAP | 7.767–10.433 | 7.633–10.967 | 1.259x | 0.89–1.26x |
| SNAP->FIRE | 10.433–11.600 | 10.967–12.133 | 1.003x | 0.80–1.13x |
| tail | 11.600–13.967 | 12.133–13.567 | 0.602x | 0.60–0.80x |

**Where the 0.6–1.6x speed rule could not hold, and why.** The hard sync points pin each segment's average speed to (source duration) / (dub duration), and two of your pose holds don't match the dub's phrasing:
- **BLUE→RED, 2.13x.** The dub puts "amplified" and "reversal" 1.06 s apart, but your index-up hold lasts 2.23 s (source frames 29→96). This stretch is a nearly static hold, so the speed-up reads as a snappy RED reveal rather than fast-forward.
- **MERGE→CHARGE, 0.52x.** The dub spends 4.68 s on "and smash together those two different infinities to create imaginary mass. Imaginary Technique", but your fingers-together hold lasts 2.47 s. This is a hold, so the interpolated slow-motion stays smooth, with no freeze.
Both deviations are the smallest any time map can reach while keeping every hard sync point within 1 frame. To get everything inside 0.6–1.6x, re-shoot with about 1.3 s of index-only hold and about 3 s of fingers-together hold.

**Gesture definitions used** (forward-only state machine, 4-frame dwell, hysteresis; exactly 5 state changes, so no flicker):
- BLUE f29: index extended *and upright* (tip at least 2.6 knuckle-widths above its knuckle), middle curled.
- RED f96: middle extension above 2.5 knuckle-widths. MERGE f155: 8–12 gap below 1.3 after being open.
- CHARGE f229: thumb tip within 1.6 knuckle-widths of the middle tip and closing. SNAP f329: the thumb–middle contact breaks (gap jumps above 1.5).
- FIRE f364: the open-palm thrust lands, meaning 90 % of the push away from the camera is done (the hand's apparent scale falls from 118 to 88 px). The palm first opens at f331, 3 frames after the snap. The dub leaves 1.15 s between "Purple" and the blast, so the landing of the thrust is what hits the blast, at exactly 1.0x speed (no slow-motion needed).

## Tracking

MediaPipe Hand Landmarker (Tasks API, VIDEO mode) runs on a tracking copy (gamma lift, CLAHE on L, bilateral denoise, bottom padding because the wrist is cropped). The effects are composited onto the original frames. The landmarks are smoothed with a forward+backward One-Euro filter, and gaps of up to 8 frames are filled. Effects anchor to the fingertips and to landmarks 5, 9 and 13. Landmark 0 (the wrist) is never used.

- The stock pipeline lost the hand for **source frames 258–331** (74 frames): the compact snap pose cropped at the bottom edge. For those frames I ran MediaPipe's landmark model directly on a rotated ROI predicted from the previous frame, the same tracking scheme MediaPipe uses but without dropping the hand when the presence score dips. Tracking held through the whole snap. I checked the overlays visually, and they are also in `debug.mp4`.
- **Weak frames (ROI presence below 0.5), source:** 267, 270, 271, 273, 279, 280, 281, 283, 284, 286, 287, 288, 291, 293, 295, 296, 298, 299, 302, 304, 309, 310, 313, 322, 324. The snap-setup hold is static, so smoothing keeps the orb glued there. The worst orb-anchor jitter in the final is 22.2 px change of speed per frame.
- **No detection, source frames [0, 1, 3]:** the fist entering the frame, before any effect. These are held or filled, and no effect is attached.
- In edit frames, weak-tracking frames: 36 of 419 (listed per frame in `debug.mp4`'s "weak:" readout).

## Audio master

- Gojo track cut at 0.400 s, with a 20 ms fade-in. The dub file stops about 1 s into the blast sustain, so it fades over its last part and a procedural reverb tail of the blast carries the decay.
- Sub-bass swell: a 40→60 Hz sine sweep at −18 dBFS peak, from "Hollow" (9.56 s) into the blast (11.60 s). Low boom under the impact at −15 dBFS peak. Both are procedural and subtle.
- **Snap layer:** procedural (camera audio had no transient: best onset SNR 1.7 dB near the visual snap; phone audio is band-limited below ~2 kHz and at -30.0 dBFS peak). It sits at −8 dB under the dub's peak at the downbeat, and its attack is placed on the "Purple" /p/ attack: offset **0.0 ms**, so the two hits fuse with no flam (waveform check in `qa/flam_check.png`: VO, snap layer, master). Your camera audio is band-limited (nothing above about 2 kHz) and peaks at −30 dBFS, so the real snap was not recorded. The onset search around the visual snap found only room noise.
- Master: **-14.0 LUFS** integrated (pyloudnorm) with a 4x-oversampled look-ahead true-peak limiter at −1 dBTP. Measured on the delivered AAC: -14.01 LUFS, -2.44 dBTP; sample peak -2.93 dBFS, no clipping.
- AAC is encoded at `-b:a 320k`. ffmpeg's built-in AAC encoder (libfdk is not available here) treats that as a ceiling and spends about 261 kbps on this material; it does not pad.

## Effects

All effects are float32 linear HDR in GLSL (moderngl, headless EGL). The order is:
1. Plate warp: the inward-swirling refraction of the blue orb, outward heat shimmer around the red one, a screen-space lens around the purple one with chromatic aberration growing with charge, and the shockwave ring.
2. Slight underexposure of the plate.
3. Light spill on a feathered hand mask (capsules along the finger bones plus a palm polygon), with radial falloff and strength following orb intensity.
4. Analytic orbs with separate emit and absorb outputs, so the purple orb's black inner rim and the black anti-lightning darken the plate.
5. CPU layers: fBm (midpoint-displacement) lightning regenerated on a 2/3-frame cadence, with density from the dub's RMS envelope × charge; debris; sparks; shards; embers.
6. Additive composite, then threshold bloom (5-level dual-Kawase), a filmic shoulder tonemap (the plate is untouched below 0.72), grade (cooler shadows, purple-tinted highlights after the merge), and grain matched to the plate (about 1.5/255, weighted to the effect pixels).

FIRE (frame 348): 1 white frame, then 2 inverted black/purple impact frames, then the shard burst (radially motion-blurred), the shockwave and the camera shake (11 px decaying over 0.45 s), with embers through the tail. There is no text anywhere in the frame; an OCR scan of every 5th frame of both finals found 0 words.

## Deliverables

| File | What |
|---|---|
| `final_square.mp4` | 1440×1440, 30 fps, H.264 High CRF 16, yuv420p, AAC (320k setting), +faststart |
| `final_vertical.mp4` | 1080×1920. A hand/orb-following 9:16 crop from the square master: Gaussian-smoothed path, eased punch-in to 1.08x through the charge, 1.12x impact punch decaying. No letterbox. From the first sync point on, the orb and fingertips stay at 0.322-0.667 of the frame height, inside TikTok's safe band (10–80 %). The only frames lower are the first 0.6 s, where your fist rises in from the bottom edge of the source, before any effect. |
| `overlay.mov` | ProRes 4444 + alpha (12-bit yuva444), effects only, synced timing, camera shake included. The plate-dependent parts (refraction/lens warp, light spill on the hand, grade) can't be expressed as an over-layer, so they are only in the finals. |
| `debug.mp4` | Edit timeline: landmarks and skeleton, hand hull, anchor, gesture state, feature readouts, weak-tracking flags, frame source (orig or interpolated), speed, and the dub waveform with detected word markers and playhead. |
| `qa/` | Stills at every sync point, fusion, blast peak, impact, burst and 3 random frames (square and vertical), plus `flam_check.png`. |

## QA results

| Check | Result | Detail |
|---|---|---|
| spec final_square.mp4 | PASS | {"codec": "h264", "profile": "High", "pix_fmt": "yuv420p", "size": "1440x1440", "fps": "30/1", "frames": "419", "audio": "aac", "audio_kbps": 261, "faststart": true, "v_dur": "13.966667", "a_dur": "13.966000", "v_start": "0.000000", "a_start": "0.000000"} |
| A/V duration match final_square.mp4 | PASS | /video-audio/ = 0.7 ms |
| spec final_vertical.mp4 | PASS | {"codec": "h264", "profile": "High", "pix_fmt": "yuv420p", "size": "1080x1920", "fps": "30/1", "frames": "419", "audio": "aac", "audio_kbps": 261, "faststart": true, "v_dur": "13.966667", "a_dur": "13.966000", "v_start": "0.000000", "a_start": "0.000000"} |
| A/V duration match final_vertical.mp4 | PASS | /video-audio/ = 0.7 ms |
| spec overlay.mov | PASS | {"codec": "prores", "profile": "4444", "pix_fmt": "yuva444p12le", "frames": "419"} |
| no frozen frames (plate) | PASS | min mean /diff/ between consecutive plate frames = 0.289 (frame 156) |
| no frozen frames (final) | PASS | min mean /diff/ = 0.523 (frame 218) |
| time map strictly monotone | PASS | min source step 0.516 source frames |
| end-to-end: flash frame vs blast in final audio | PASS | flash frame 348 (11.600s) vs blast 11.606s -> -5.8 ms |
| audio head offset | PASS | 'Take' at 0.300s in the edit (target 0.300 s) |
| hard sync points within 1 frame | PASS | {"BLUE": -6.7, "RED": -0.0, "MERGE": -13.3, "CHARGE": 6.7, "SNAP": -10.7, "FIRE": 2.0} |
| snap layer vs 'Purple' attack (no flam) | PASS | 0.0 ms |
| loudness -14 LUFS (delivered AAC) | PASS | -14.01 LUFS |
| true peak <= -1 dBTP (delivered AAC) | PASS | -2.44 dBTP; sample peak -2.93 dBFS |
| no clipping | PASS | max /sample/ = 0.7136 |
| no letterbox / pillarbox in vertical | PASS | 0 flat-dark border hits |
| vertical: action inside UI-safe zone (from BLUE) | PASS | focus y range 0.322-0.667 of frame height; pre-BLUE hand entry max 0.803 |
| vertical: orbs fully in frame | PASS | 0 frames with an orb core crossing the crop edge |
| square: orbs + aura fully in frame | PASS | 0 hits |
| vertical: smooth crop path | PASS | max crop-centre speed 16.7 px/frame, max accel 2.24 px/frame^2 |
| gesture states never flicker | PASS | 5 state changes over 419 frames (5 = one per state) |
| orb anchors smooth (no jitter spikes) | PASS | max frame-to-frame change of orb speed 22.2 px (blue, red, purple: [10.2, 14.4, 22.2]) |
| no text in frame (OCR) | PASS | 0 confident words (tesseract psm 11, every 5th frame, conf>70) |

## Deviations from the brief

- **RIFE:** the downloaded RIFE (ncnn) binary was not allowed to run in this sandbox, so interpolation uses the brief's fallback, ffmpeg `minterpolate` with mci.
- **Speed limits:** two segments are outside 0.6–1.6x (2.13x and 0.52x), forced by the hard sync points; see Retime.
- **Snap sound:** the camera audio does not contain your snap, so the −8 dB snap layer is procedural; see Audio master.
- **AAC bitrate:** the measured average is about 261 kbps at the 320k setting; see Audio master.
- Everything is deterministic: CPU inference, temperature 0, seeded generators. Re-rendering frames gave bit-identical PNGs, and re-running the time map gave a byte-identical JSON.

## Reproduce

`hollow_purple/run_all.sh input.mp4 gojo.mp3 /out` runs every stage, including QA, and rewrites this report.
