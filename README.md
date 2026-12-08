# NO REFLECTION

A 60-second first-person three.js short. A snowy Transylvanian Saxon village at Christmas, seen through
the eyes of a vampire who has to reach the inn before nightfall.

## Files

| Path | What |
|---|---|
| `no-reflection.html` | The film: a single page with inline JS/CSS and an import map to the vendored three r170 and pmndrs postprocessing (`vendor/`). Built from `src/*` and `timeline.mjs` by `tools/build_html.mjs`. |
| `timeline.mjs` | The shared, deterministic timeline: camera path, villagers, dog, events and shutter wave. The page (inlined) and the audio tools (imported) both read it, so picture and sound share one clock. |
| `render.mjs` | Offline renderer: Puppeteer, with a SwiftShader fallback, writes `frames/%05d.png` (resumable), then runs ffmpeg. |
| `tools/build_cues.mjs` | Writes `audio/cues.json` from the timeline. |
| `mix_audio.mjs` | Mixes `audio/cues.json` with ffmpeg filters and two-pass loudnorm, producing `audio/mix.wav` (60.000 s, silent from 57 s). |
| `tools/verify.mjs` | Final checks on the MP4 (ffprobe, volumedetect, ebur128, spectrogram, waveform, stills). |
| `render/no-reflection.mp4` | The final film: 1920×1080, 30 fps, 1800 frames, H.264 CRF 16 + AAC 192k. |
| `stills/` | QC stills (`qc*_<T>.png`) and stills decoded from the final MP4 (`final_<T>.png`). |
| `REPORT.md` | Build report. |

## Watching

Serve the folder over HTTP (for example `node tools/serve.mjs 8080`) and open `http://localhost:8080/no-reflection.html`.

- **Cinematic** (default): click to start. Press **C** to toggle **free roam** (WASD + mouse, Shift to run).
- `?t=40`: jump to T = 40 s and freeze.
- `?render=1`: offline mode. Nothing advances until `window.renderFrame(n)` is called; no audio and no real-time clock.

## Rebuilding

```sh
npm install
node tools/build_html.mjs          # src/ + timeline.mjs -> no-reflection.html
node tools/build_cues.mjs          # -> audio/cues.json
node mix_audio.mjs                 # -> audio/mix.wav
node render.mjs --workers=2        # -> frames/, render/video_only.mp4, render/no-reflection.mp4
node tools/verify.mjs              # final checks
```
