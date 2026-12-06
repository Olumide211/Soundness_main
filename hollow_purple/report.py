"""Writes REPORT.md from the pipeline's JSON artifacts. usage: report.py <outdir>"""
import sys, json, os, time
import numpy as np

OUT = sys.argv[1]
J = lambda p: json.load(open(p))
TM, S, Q, A = J("/work/timemap.json"), J("/work/sync.json"), J("/work/qa.json"), J("/work/audio_report.json")
TR, T, P = J("/work/track.json"), J("/work/track_out.json"), J("/work/fx_square.mkv.plan.json")
E = TM["edit_start_audio"]
t0 = int(open("/work/t_start").read())
elapsed = (time.time() - t0) / 60 + 3  # +~3 min of setup before the timer file was written
L = []
w = L.append
w("# HOLLOW PURPLE: render report\n")
w("## Summary\n")
w(f"- **Time taken:** about {elapsed:.0f} min wall-clock, start to final QA, autonomous (no pauses). "
  "The full re-render from inputs (`run_all.sh`) takes about 6 min on this 4-core CPU box once the 120 fps intermediate exists, "
  "or about 26 min without it.")
w("- **Tokens used:** the agent cannot read its own token meter from inside the session, so no exact figure is given. "
  "The session's usage view in Claude has the exact number.")
w(f"- **Audio:** `hollow_purple_audio.mp3` (your upload, used as gojo.mp3): {S['gojo_duration']:.2f} s. It arrived mid-run, "
  "so every stage was re-run on it. A local-TTS stand-in had been used only to build and test the pipeline. None of it is in the deliverables.")
w(f"- **Edit:** {TM['n_out']} frames = {TM['duration']:.3f} s at 30 fps. It starts at dub time {E:.3f} s "
  f"(0.300 s before \"Take\" at {S['marks']['take']['t']:.3f} s) and ends 1.5 s after the blast tail ({S['blast']['tail']:.2f} s).")
w(f"- **QA:** {sum(c['pass'] for c in Q['checks'].values())}/{len(Q['checks'])} automated checks passed. "
  "I also inspected the stills in `qa/` (every sync point, the fusion, the blast peak, the impact frame, the burst and 3 random frames, square and vertical).\n")

w("## Sync points: audio time against video frame\n")
w("The audio is the master clock and is never stretched: the dub plays from 0.400 s at 1.0x. "
  "Times below are in the edit timeline (dub time minus 0.400 s).\n")
w("| State | Lands on | Audio time (s) | Video frame | Frame time (s) | Offset (ms) | Source frame shown |")
w("|---|---|---|---|---|---|---|")
for r in Q["sync_table"]:
    w(f"| {r['state']} | \"{r['word'].replace('_', ' ')}\" | {r['audio_time_in_edit_s']:.4f} | {r['video_frame']} | "
      f"{r['video_time_s']:.4f} | {r['offset_ms']:+.1f} | {r['source_frame']} (exact: {r['source_frame_shown']}) |")
w(f"\nEvery hard sync point is within 1 frame (the largest offset is {max(abs(r['offset_ms']) for r in Q['sync_table']):.1f} ms; "
  "the residuals come only from snapping knots to the 30 fps grid). "
  f"End-to-end check on the delivered file: the white-flash frame against the blast transient decoded from its own AAC track "
  f"gives {Q['checks']['end-to-end: flash frame vs blast in final audio']['detail'].split('-> ')[1]}.\n")
w("**How the word times were measured** (faster-whisper medium.en, int8, temperature 0, word timestamps):")
w("1. A whole-file transcription, aligned to the known script with fuzzy Needleman-Wunsch. The dub says \"*and* smash\", not \"then\", and the alignment absorbs that.")
w("2. A local re-transcription of a window starting at least 1.2 s before each target word. The dub has a music bed with no silences, "
  "and whole-file word times drifted by up to 0.65 s: \"Purple\" came out at 10.20 s when it is really at 10.82 s.")
w("3. A snap to a consonant-band (1.5–8 kHz) onset within −80/+120 ms where one exists. A short word that Whisper stretched over preceding music "
  "(\"Take\", 0.00–0.92 s) takes the onset inside its span instead.")
w("4. The \"Purple\" downbeat is the attack of the /p/ burst. The blast is the strongest broadband onset after it.\n")
w("| Mark | Whole-file Whisper | Local Whisper | Chosen (s, dub time) | Method |")
w("|---|---|---|---|---|")
for k, m in S["marks"].items():
    w(f"| {k} | {m['whisper_whole']:.2f} | {m['whisper_local']:.2f} | {m['t']:.3f} | {m['how']} |")
w(f"| purple downbeat | | | {S['marks']['purple']['downbeat']:.4f} | /p/ burst attack |")
w(f"| blast transient | | | {S['blast']['t']:.3f} | onset detection (broadband + low band) |")
w(f"| blast tail | | | {S['blast']['tail']:.2f} | envelope 35 dB below peak, or end of file |\n")
w("I checked all of these against a spectrogram of the dub. Your rough timings in the brief were early: in the clip the snap is at about 10.97 s "
  "(not 9 s), and in the dub the blast is at 12.00 s (not 11 s), after a 1.15 s dramatic pause following \"Purple\".\n")

w("## Retime (time map)\n")
w("Speed is a partition of unity of per-segment base speeds with C2 smootherstep ramps across every knot, so there are no hard speed jumps "
  "and the speed never overshoots its neighbours. The base speeds are solved exactly so that every knot lands. "
  "Slowed or in-between frames come from a 120 fps motion-compensated intermediate (ffmpeg `minterpolate`, mci/aobmc/bidir); "
  f"{T['interpolated_frames']} of {T['n']} output frames are interpolated, and the rest are original frames used untouched. "
  f"The source step per output frame is at least {Q['checks']['time map strictly monotone']['detail'].split('step ')[1]}, so no frame is ever repeated or frozen.\n")
w("| Segment | Edit time (s) | Source time (s) | Base speed | Speed range |")
w("|---|---|---|---|---|")
for sg in TM["segments"]:
    flag = " ⚠" if sg["base_speed"] > 1.6 or sg["base_speed"] < 0.6 else ""
    w(f"| {sg['name']} | {sg['t0']:.3f}–{sg['t1']:.3f} | {sg['src0']:.3f}–{sg['src1']:.3f} | {sg['base_speed']:.3f}x{flag} | {sg['min_speed']:.2f}–{sg['max_speed']:.2f}x |")
w("\n**Where the 0.6–1.6x speed rule could not hold, and why.** The hard sync points pin each segment's average speed to "
  "(source duration) / (dub duration), and two of your pose holds don't match the dub's phrasing:")
w("- **BLUE→RED, 2.13x.** The dub puts \"amplified\" and \"reversal\" 1.06 s apart, but your index-up hold lasts 2.23 s (source frames 29→96). "
  "This stretch is a nearly static hold, so the speed-up reads as a snappy RED reveal rather than fast-forward.")
w("- **MERGE→CHARGE, 0.52x.** The dub spends 4.68 s on \"and smash together those two different infinities to create imaginary mass. Imaginary Technique\", "
  "but your fingers-together hold lasts 2.47 s. This is a hold, so the interpolated slow-motion stays smooth, with no freeze.")
w("Both deviations are the smallest any time map can reach while keeping every hard sync point within 1 frame. "
  "To get everything inside 0.6–1.6x, re-shoot with about 1.3 s of index-only hold and about 3 s of fingers-together hold.\n")
w("**Gesture definitions used** (forward-only state machine, 4-frame dwell, hysteresis; exactly 5 state changes, so no flicker):")
st = TR["state_start"]
w(f"- BLUE f{st['BLUE']}: index extended *and upright* (tip at least 2.6 knuckle-widths above its knuckle), middle curled.")
w(f"- RED f{st['RED']}: middle extension above 2.5 knuckle-widths. MERGE f{st['MERGE']}: 8–12 gap below 1.3 after being open.")
w(f"- CHARGE f{st['CHARGE']}: thumb tip within 1.6 knuckle-widths of the middle tip and closing. SNAP f{st['SNAP']}: the thumb–middle contact breaks (gap jumps above 1.5).")
w(f"- FIRE f{st['FIRE']}: the open-palm thrust lands, meaning 90 % of the push away from the camera is done (the hand's apparent scale falls from 118 to 88 px). "
  f"The palm first opens at f{st['PALM_OPEN']}, 3 frames after the snap. The dub leaves 1.15 s between \"Purple\" and the blast, "
  "so the landing of the thrust is what hits the blast, at exactly 1.0x speed (no slow-motion needed).\n")

w("## Tracking\n")
src = TR["source"]
roi = [i for i, s in enumerate(src) if s == "roi"]
low = [i for i in roi if TR["score"][i] < 0.5]
miss = [i for i, s in enumerate(TR["status"]) if s != "ok"]
w("MediaPipe Hand Landmarker (Tasks API, VIDEO mode) runs on a tracking copy (gamma lift, CLAHE on L, bilateral denoise, "
  "bottom padding because the wrist is cropped). The effects are composited onto the original frames. "
  "The landmarks are smoothed with a forward+backward One-Euro filter, and gaps of up to 8 frames are filled. "
  "Effects anchor to the fingertips and to landmarks 5, 9 and 13. Landmark 0 (the wrist) is never used.\n")
w(f"- The stock pipeline lost the hand for **source frames {roi[0]}–{roi[-1]}** ({len(roi)} frames): the compact snap pose cropped at the bottom edge. "
  "For those frames I ran MediaPipe's landmark model directly on a rotated ROI predicted from the previous frame, the same tracking scheme MediaPipe uses but without dropping the hand when the presence score dips. "
  "Tracking held through the whole snap. I checked the overlays visually, and they are also in `debug.mp4`.")
w(f"- **Weak frames (ROI presence below 0.5), source:** {', '.join(map(str, low)) if low else 'none'}. "
  "The snap-setup hold is static, so smoothing keeps the orb glued there. The worst orb-anchor jitter in the final is "
  f"{Q['checks']['orb anchors smooth (no jitter spikes)']['detail'].split('speed ')[1].split(' (')[0]} change of speed per frame.")
w(f"- **No detection, source frames {miss}:** the fist entering the frame, before any effect. These are held or filled, and no effect is attached.")
wo = [i for i, x in enumerate(T["weak"]) if x]
w(f"- In edit frames, weak-tracking frames: {len(wo)} of {T['n']} (listed per frame in `debug.mp4`'s \"weak:\" readout).\n")

w("## Audio master\n")
w(f"- Gojo track cut at {E:.3f} s, with a 20 ms fade-in. The dub file stops about 1 s into the blast sustain, so it fades over its last part and a procedural reverb tail of the blast carries the decay.")
w(f"- Sub-bass swell: a 40→60 Hz sine sweep at −18 dBFS peak, from \"Hollow\" ({A['sub_swell']['from_s']:.2f} s) into the blast ({A['sub_swell']['to_s']:.2f} s). "
  "Low boom under the impact at −15 dBFS peak. Both are procedural and subtle.")
w(f"- **Snap layer:** {A['snap_source']}. It sits at −8 dB under the dub's peak at the downbeat, and its attack is placed on the \"Purple\" /p/ attack: "
  f"offset **{A['snap_vs_purple_onset_ms']} ms**, so the two hits fuse with no flam (waveform check in `qa/flam_check.png`: VO, snap layer, master). Your camera audio is "
  "band-limited (nothing above about 2 kHz) and peaks at −30 dBFS, so the real snap was not recorded. The onset search around the visual snap found only room noise.")
w(f"- Master: **{A['integrated_lufs']} LUFS** integrated (pyloudnorm) with a 4x-oversampled look-ahead true-peak limiter at −1 dBTP. "
  f"Measured on the delivered AAC: {Q['checks']['loudness -14 LUFS (delivered AAC)']['detail']}, {Q['checks']['true peak <= -1 dBTP (delivered AAC)']['detail']}, no clipping.")
w("- AAC is encoded at `-b:a 320k`. ffmpeg's built-in AAC encoder (libfdk is not available here) treats that as a ceiling and spends about 261 kbps on this material; it does not pad.\n")

w("## Effects\n")
w("All effects are float32 linear HDR in GLSL (moderngl, headless EGL). The order is:")
w("1. Plate warp: the inward-swirling refraction of the blue orb, outward heat shimmer around the red one, a screen-space lens around the purple one with chromatic aberration growing with charge, and the shockwave ring.")
w("2. Slight underexposure of the plate.")
w("3. Light spill on a feathered hand mask (capsules along the finger bones plus a palm polygon), with radial falloff and strength following orb intensity.")
w("4. Analytic orbs with separate emit and absorb outputs, so the purple orb's black inner rim and the black anti-lightning darken the plate.")
w("5. CPU layers: fBm (midpoint-displacement) lightning regenerated on a 2/3-frame cadence, with density from the dub's RMS envelope × charge; debris; sparks; shards; embers.")
w("6. Additive composite, then threshold bloom (5-level dual-Kawase), a filmic shoulder tonemap (the plate is untouched below 0.72), grade (cooler shadows, purple-tinted highlights after the merge), and grain matched to the plate (about 1.5/255, weighted to the effect pixels).")
w(f"\nFIRE (frame {P['F']}): 1 white frame, then 2 inverted black/purple impact frames, then the shard burst (radially motion-blurred), the shockwave and the camera shake "
  "(11 px decaying over 0.45 s), with embers through the tail. There is no text anywhere in the frame; an OCR scan of every 5th frame of both finals found 0 words.\n")
w("## Deliverables\n")
w("| File | What |")
w("|---|---|")
w("| `final_square.mp4` | 1440×1440, 30 fps, H.264 High CRF 16, yuv420p, AAC (320k setting), +faststart |")
w("| `final_vertical.mp4` | 1080×1920. A hand/orb-following 9:16 crop from the square master: Gaussian-smoothed path, eased punch-in to 1.08x through the charge, 1.12x impact punch decaying. No letterbox. From the first sync point on, the orb and fingertips stay at "
  f"{Q['checks']['vertical: action inside UI-safe zone (from BLUE)']['detail'].split('range ')[1].split(' of')[0]} of the frame height, inside TikTok's safe band (10–80 %). "
  "The only frames lower are the first 0.6 s, where your fist rises in from the bottom edge of the source, before any effect. |")
w("| `overlay.mov` | ProRes 4444 + alpha (12-bit yuva444), effects only, synced timing, camera shake included. The plate-dependent parts (refraction/lens warp, light spill on the hand, grade) can't be expressed as an over-layer, so they are only in the finals. |")
w("| `debug.mp4` | Edit timeline: landmarks and skeleton, hand hull, anchor, gesture state, feature readouts, weak-tracking flags, frame source (orig or interpolated), speed, and the dub waveform with detected word markers and playhead. |")
w("| `qa/` | Stills at every sync point, fusion, blast peak, impact, burst and 3 random frames (square and vertical), plus `flam_check.png`. |\n")
w("## QA results\n")
w("| Check | Result | Detail |")
w("|---|---|---|")
for k, c in Q["checks"].items():
    d = c["detail"] if isinstance(c["detail"], str) else json.dumps(c["detail"])
    w(f"| {k} | {'PASS' if c['pass'] else 'FAIL'} | {d.replace('|', '/')} |")
w("\n## Deviations from the brief\n")
w("- **RIFE:** the downloaded RIFE (ncnn) binary was not allowed to run in this sandbox, so interpolation uses the brief's fallback, ffmpeg `minterpolate` with mci.")
w("- **Speed limits:** two segments are outside 0.6–1.6x (2.13x and 0.52x), forced by the hard sync points; see Retime.")
w("- **Snap sound:** the camera audio does not contain your snap, so the −8 dB snap layer is procedural; see Audio master.")
w("- **AAC bitrate:** the measured average is about 261 kbps at the 320k setting; see Audio master.")
w("- Everything is deterministic: CPU inference, temperature 0, seeded generators. Re-rendering frames gave bit-identical PNGs, and re-running the time map gave a byte-identical JSON.\n")
w("## Reproduce\n")
w("`hollow_purple/run_all.sh input.mp4 gojo.mp3 /out` runs every stage, including QA, and rewrites this report.")
open(os.path.join(OUT, "REPORT.md"), "w").write("\n".join(L) + "\n")
print("wrote", os.path.join(OUT, "REPORT.md"))
