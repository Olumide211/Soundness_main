# HOLLOW PURPLE: plan

## Inputs
- `input.mp4`: 1440x1440, 30 fps, 408 frames (13.6 s), handheld, pointed at the ceiling, backlit hand.
- `gojo.mp3`: **was not uploaded to this session.** The pipeline takes it as a parameter (`--gojo`).
  To get a complete, checkable render now, `make_standin_vo.py` builds a stand-in voice track
  (local neural TTS, the same script, dub-like pacing, and a procedurally synthesized blast impact at about 11 s).
  Dropping in the real file and running `run_all.sh /path/to/gojo.mp3` re-runs every stage, so the sync points move to the real words.

## Pipeline (all deterministic: fixed seeds, CPU inference, temperature 0)
| Stage | Script | Output |
|---|---|---|
| 1a tracking | `track.py`: tracking copy (gain, CLAHE on L, bilateral denoise), MediaPipe HandLandmarker (VIDEO mode), One-Euro filter, gap fill up to 8 frames, anchor = mean(5, 9, 13) + tips | `track.json` |
| 1b gestures | `gestures.py`: finger-extension scores, 8-12 gap, 4-12 gap, palm openness and scale velocity. Each has hysteresis and a minimum dwell, and the state machine only moves forward | `track.json["states"]` |
| 1c camera audio | `analyze_audio.py`: onset strength (librosa) on the camera audio near the FIRE frame, giving the snap transient | `sync.json` |
| 1d VO | `analyze_audio.py`: faster-whisper word timestamps, blast transient by onset detection, RMS envelope | `sync.json` |
| debug | `debug_render.py`: landmarks, hull, state, word markers, waveform | `debug.mp4` |
| 2 retime | `timemap.py`: monotone C1 time map (PCHIP through the sync knots, speed clamped to 0.6-1.6), RIFE (ncnn) for in-between frames, or minterpolate as a fallback | `retimed.mp4`, `timemap.json`, `preview_sync.mp4` |
| 3 FX | `render_fx.py`: moderngl GLSL (orbs, lens/swirl warp, lightning, shards, shockwave), float32 linear HDR, additive composite, dual-Kawase bloom, filmic tonemap, grain, grade | frames, `overlay.mov` |
| 4 audio | `master_audio.py`: fades, sub swell, boom, snap layer at -8 dB, -14 LUFS / -1 dBTP limiter | `master.wav` |
| 5 QA | `qa.py`: stills, frozen-frame check, sync table, text/letterbox checks, A/V duration | `qa/`, `REPORT.md` |
| export | ffmpeg: square master, smooth hand-following 9:16 punch-in, ProRes 4444 overlay | `/out/*` |

## Sync contract (audio = master clock, never stretched)
BLUE -> "amplified", RED -> "reversal", MERGE -> "smash", CHARGE -> "Imaginary (Technique)",
snap frame -> "Purple" onset, FIRE (thrust) -> blast transient. Every point within 1 frame.
Edit = [Take - 0.3 s, blast tail + 1.5 s].
