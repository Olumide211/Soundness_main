# QA report — NIGHT OF APRIL 15

Started 2026-12-01T09:14:37.400Z, finished 2026-12-01T09:27:19.102Z. Overall: **PASS**

| Check | Result | Detail |
|---|---|---|
| Build (tsc --noEmit && vite build) | PASS | 4313 ms |
| Dimension audit (±1 %, masts ±2 %) | PASS | 40 values within tolerance |
| Lit openings ≥ 1,500 | PASS | 1574 portholes/windows |
| People ≈ 1,500 + seated occupants | PASS | 1500 on deck + 722 in boats |
| Breakup debris ≥ 2,000 pieces | PASS | 2910 instanced pieces |
| Screenshots captured | PASS | 18 at 1920×1080 in qa/out/shots |
| Text audit: no @handles / watermark / tagline; credit "Breeze × Opus 5.6" once | PASS | credit count 1 |
| Clip test: 0 magenta (water inside hull/boat dry volume) over 12 times × 3 cameras | PASS | 0 px |
| Clip test: 0 cyan (buoyant sample point > 5 cm off sampleWater) | PASS | 0 px; max deviation 0.041 m over 5698 samples |
| CPU sampleWater vs GPU height readback (64 points, ≤ 2 cm) | PASS | max 0.62 cm, mean 0.12 cm |
| Scrub determinism 02:18:10 → 00:30 → 02:18:10 | PASS | mean /Δ/ 0.0000/255, max 0 |
| FPS log (20 s Cinematic, High) | PASS | 3 frames, avg 9566 ms, p95 16266 ms, min 6066 ms, 167 draw calls, 4.08 M tris |
| Draw calls < 400 | PASS | 167 |
| SFX files valid (codec, duration > 0, ≥ 44.1 kHz, mean > −50 dB) | PASS | 18 files |
| No synthesized-audio code (OscillatorNode / createOscillator) | PASS | none found |
| Every timeline event has a mapped cue (and file) | PASS | 37 cues |
| LICENSES.md present | PASS | "" |
| Runtime console: zero errors/warnings (beyond the bare-WebGL control page) | PASS | environmental only: [.WebGL-0x?]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels |

## Dimension audit (measured from generated geometry)

| Quantity | Spec | Measured | Tol | OK |
|---|---|---|---|---|
| Length overall | 269.1 m | 269.1 | ±1% | ✓ |
| Beam (moulded) | 28.2 m | 28.2 | ±1% | ✓ |
| Draft (keel below waterline) | 10.54 m | 10.54 | ±1% | ✓ |
| Keel to boat deck (lowest) | 28.2 m | 28.22 | ±1% | ✓ |
| Keel to funnel 1 top | 49.9 m | 49.94 | ±1% | ✓ |
| Funnel 1 rake | 9.46 deg | 9.4727 | ±1% | ✓ |
| Funnel 1 fore-aft axis | 7.47 m | 7.47 | ±1% | ✓ |
| Funnel 1 athwartships axis | 5.79 m | 5.79 | ±1% | ✓ |
| Keel to funnel 2 top | 50.3 m | 50.34 | ±1% | ✓ |
| Funnel 2 rake | 9.46 deg | 9.4496 | ±1% | ✓ |
| Funnel 2 fore-aft axis | 7.47 m | 7.47 | ±1% | ✓ |
| Funnel 2 athwartships axis | 5.79 m | 5.79 | ±1% | ✓ |
| Keel to funnel 3 top | 50.3 m | 50.34 | ±1% | ✓ |
| Funnel 3 rake | 9.46 deg | 9.4487 | ±1% | ✓ |
| Funnel 3 fore-aft axis | 7.47 m | 7.47 | ±1% | ✓ |
| Funnel 3 athwartships axis | 5.79 m | 5.79 | ±1% | ✓ |
| Keel to funnel 4 top | 49.9 m | 49.94 | ±1% | ✓ |
| Funnel 4 rake | 9.46 deg | 9.465 | ±1% | ✓ |
| Funnel 4 fore-aft axis | 7.47 m | 7.47 | ±1% | ✓ |
| Funnel 4 athwartships axis | 5.79 m | 5.79 | ±1% | ✓ |
| Funnel spacing 1-2 | 27.4 m | 27.4 | ±1% | ✓ |
| Funnel spacing 2-3 | 27.4 m | 27.4 | ±1% | ✓ |
| Funnel spacing 3-4 | 27.4 m | 27.4 | ±1% | ✓ |
| Funnel 1 aft of stem | 93 m | 92.9425 | ±1% | ✓ |
| Foremast top above waterline | 62.5 m | 62.62 | ±2% | ✓ |
| Mainmast top above waterline | 62.5 m | 62.62 | ±2% | ✓ |
| Mast spacing | 183 m | 183 | ±2% | ✓ |
| Sheer rise at the stem | 3.96 m | 3.96 | ±1% | ✓ |
| Sheer rise at the stern | 1.52 m | 1.52 | ±1% | ✓ |
| A deck height | 14.78 m | 14.78 | ±1% | ✓ |
| B deck height | 12.04 m | 12.04 | ±1% | ✓ |
| C deck height | 9.3 m | 9.3 | ±1% | ✓ |
| D deck height | 6.1 m | 6.1 | ±1% | ✓ |
| E deck height | 3.35 m | 3.35 | ±1% | ✓ |
| F deck height | 0.76 m | 0.76 | ±1% | ✓ |
| G deck height | -1.68 m | -1.68 | ±1% | ✓ |
| orlop deck height | -4.11 m | -4.11 | ±1% | ✓ |
| Boat deck height | 17.68 m | 17.68 | ±1% | ✓ |
| Lifeboat count | 20 boats | 20 | ±0% | ✓ |
| Odd boats starboard / even port | 1 bool | 1 | ±0% | ✓ |

## FPS log

```
{
  "frames": 3,
  "minMs": 6066.399999999998,
  "avgMs": 9566.266666666666,
  "p95Ms": 16265.999999999998,
  "drawCalls": 167,
  "triangles": 4076792,
  "note": "headless SwiftShader (CPU rasteriser) — a real GPU is far faster"
}
```

## SFX

| File | Codec | Hz | s | mean dB |
|---|---|---|---|---|
| bubbles.mp3 | mp3 | 48000 | 594.94 | -28.9 |
| cable_snap.mp3 | mp3 | 48000 | 25.54 | -22.9 |
| crowd.mp3 | mp3 | 44100 | 154.17 | -36.2 |
| glass_break.mp3 | mp3 | 48000 | 2.28 | -33.6 |
| hull_lapping.mp3 | mp3 | 48000 | 41.93 | -31.1 |
| metal_creak.mp3 | mp3 | 44100 | 3.16 | -23 |
| metal_groan.mp3 | mp3 | 44100 | 12.9 | -23.3 |
| oars.mp3 | mp3 | 48000 | 46.8 | -27.2 |
| ocean_night.mp3 | mp3 | 48000 | 179.74 | -24.7 |
| rocket_launch.mp3 | mp3 | 48000 | 11.69 | -48.1 |
| rocket_pop.mp3 | mp3 | 48000 | 2.14 | -34.5 |
| splash_big.mp3 | mp3 | 48000 | 2.21 | -18.9 |
| steam_vent.mp3 | mp3 | 48000 | 7.06 | -18.5 |
| steel_crash.mp3 | mp3 | 44100 | 17.74 | -19.5 |
| steel_tear.mp3 | mp3 | 44100 | 0.94 | -36 |
| underwater.mp3 | mp3 | 48000 | 23.23 | -30.6 |
| water_rush.mp3 | mp3 | 48000 | 19.61 | -26.9 |
| whistle.mp3 | mp3 | 48000 | 9.86 | -28.9 |
