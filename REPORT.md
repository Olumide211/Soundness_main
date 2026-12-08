# NO REFLECTION — build report

`const MODEL_LABEL = "Opus 5.5";` → end credit: **Breeze × Opus 5.5**

## Deliverables

| | |
|---|---|
| Film | `render/no-reflection.mp4`: 1920×1080, 30 fps, 1800 frames, H.264 (libx264 `-preset slow -crf 16 -pix_fmt yuv420p -movflags +faststart`), AAC 192 kb/s, 48 kHz stereo, 60.0 s. No music. |
| Page | `no-reflection.html`: one file with inline JS/CSS (timeline inlined) and an import map to `vendor/three` (r170), `vendor/postprocessing` (6.36.4) and `vendor/n8ao`. CINEMATIC (default) and FREE ROAM (press **C**); `?t=` jumps and freezes; `?render=1` waits for `window.renderFrame(n)`. |
| Renderer | `render.mjs`: Puppeteer, GPU first with a SwiftShader fallback; resumable (`frames/%05d.png`, written atomically and checked for a PNG IEND); then ffmpeg. |
| Audio | `tools/build_cues.mjs` → `audio/cues.json` → `mix_audio.mjs` → `audio/mix.wav` (60.000 s, digital silence from 57.000 s). |
| QC | `stills/qc1_*`, `qc2_*`, `qc3_*` (review passes), `stills/qc_<T>.png` (from the final frames), `stills/final_<T>.png` (decoded from the final MP4), `render/spectrogram.png`, `render/waveform.png`, `render/checks.json`. |

## How the film is built

- **One clock.** `timeline.mjs` holds the camera path (Catmull-Rom keys, head bob from a step-phase table), villager paths and acts, the dog, the shutter wave, bell strikes and every event time. The page inlines it and the audio tools import the same file, so every sound cue is computed from the same numbers as the picture: footsteps from the step phase, door, bell and shutter hits from the event times, pan and distance from the camera pose at that moment.
- **Determinism.** Every animated quantity is a pure function of T = n / 30: seeded PRNG (`mulberry32`), closed-form particles (snow, smoke, breath, embers), flicker from hashed noise, and animation mixers set to absolute times. N8AO's internal clock is patched to read the frame time (`globalThis.__detTime`). `?render=1` never reads `performance.now()` for content. Frames rendered in any order and by any number of browsers are identical.
- **Lights.** There is a fixed-size pool of 8 point lights plus one shadow-casting point light, the player's lantern, the sun and a moon spot. Every frame the nearest and brightest virtual sources are assigned to the pool, so the light count never changes and no shader recompiles mid-film.
- **Post chain.** RenderPass → N8AO (half resolution) → Bloom (+ god rays in the room) → DOF (key at 38–40 s, mirror from 47.5 s) → exposure + AgX + grade (split toning, S-curve, vignette) → seeded film grain → SMAA. The HUD, title and credit are drawn on a 2D canvas composited in the last pass, so captured frames contain them and nothing else.
- **World.**
  - 16 Saxon houses with cobbled lane and market square, 6 market stalls, a decorated Christmas tree, a fortified church with a swinging bell, instanced firs, and ridged-noise Carpathian mountains.
  - Height fog, chimney smoke, 18,000 GPU snowflakes plus 90 bokeh flakes, accumulated snow (slope and noise mask in the shaders), flickering lamps, glowing windows, fairy lights, and garlic braids on every door.
  - Sky and environment come from the winter_lake HDRI, going to night by 35 s. blaubeuren is used only as an environment map and is never visible.
- **Characters.** 17 villagers, always animated with crossfaded clips (never T-posed). Each has a tinted wardrobe, breath puffs every 2–4 s and footprints in fresh snow. The dog is procedural (gait table, barks, fear pose, tucked tail, tremble). The innkeeper slides the key across the counter.
- **Player.** The right hand and forearm hold Lantern_01 with a flickering, shadow-casting light. The arm is the male_peasant rig, pale-tinted, with dark wool sleeves; the skin under the sleeves is discarded in the shader. Two-bone IK drives it, and the left arm appears only to take the key. The arm lives on layer 1, and the mirror's Reflector camera renders layer 0 only, so the mirror shows the lantern floating with no hand, arm or body.

## Timeline (as rendered)

| T (s) | Beat |
|---|---|
| 0–8 | Arrival up the lane at dusk; HUD "Reach the inn before nightfall" at 2.0 s (Cinzel, top-left) |
| 8–25 | Market: villagers' breath, mulled-wine steam; 11.3–14 glance down and back: the villagers' boot prints, none from the player; mother pulls the child in, door latches at 14.0; man crosses himself 16.5–18.6; dog barks 19.1–21, backs away whimpering 21–23.6, then flees |
| 26 | The head lifts to the belfry and the view pushes in: the bell swings and tolls (strikes land on the swing extremes) |
| 27–37 | 22 shutters slam one after another down the lane; night falls |
| 35 | Inn door swings open; hall with fireplace, chandelier, counter, innkeeper, stairs |
| 37.6–40.9 | Key slides across the counter (DOF on the key); left hand picks it up and shows it |
| 41.75–44.7 | Up the stairs |
| 45–48 | HUD "Rest" |
| 48–55 | Room: walk past the mirror, face it, hold — a lantern floating over the bed, no one holding it |
| 55–57 | Every flame bends toward the player |
| 57.0 | Hard cut to black; audio cut dead |
| 57.5–59 | "NO REFLECTION" (UnifrakturMaguntia) |
| 59–60 | "Breeze × Opus 5.5" (Cinzel, 60% opacity) |

## QC passes and fixes

__QC__

## Audio

__AUDIO__

## Final checks

__CHECKS__

## Notes, substitutions and limitations

- **Audio substitutions** (see `assets/audio/AUDIO_MANIFEST.md`):
  - Shutters use real wooden slam/close recordings, since no dedicated shutter recording was available.
  - The key slide uses "key placed on wooden table".
  - The flame gust uses sword whooshes.
  - Exterior bed: wind + market murmur; there is no snowfall recording, and none was synthesized.
  - No music: Breeze adds it.
- **Textures:** fabric_pattern_07 shipped without its colour variants; `col_03` / `col_2` 1k colour maps were downloaded from Poly Haven (CC0) for the stall awnings.
- **Rendering:** the container has no GPU, so frames are rendered by Chromium's SwiftShader (CPU WebGL2) at about 15 s per exterior frame per browser. Two browsers ran in parallel; a third ran out of memory and was dropped. The page takes ~60–80 s to initialise (asset decode + PMREM).
- **Free roam:** time keeps flowing on a 14-second loop through the inn interior hours (40–54 s), so flames, villagers and lights stay alive; audio there is driven live by WebAudio (ambient beds + footsteps by surface).

## Build time

__TIME__
