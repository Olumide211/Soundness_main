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
- **Determinism.** Every animated quantity is a pure function of T = n / 30: seeded PRNG (`mulberry32`), closed-form particles (snow, smoke, breath, embers), flicker from hashed noise, and animation mixers set to absolute times. N8AO's internal clock is patched to read the frame time (`globalThis.__detTime`). `?render=1` never reads `performance.now()` for content. Frames rendered in any order and by any number of browsers match: a re-render in a fresh browser after the final render matched exactly, apart from 3 pixels off by 1/255 on the first draw after load.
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

Each pass rendered full-resolution stills at T = 4, 12, 20, 30, 40, 50, 54, 58 (plus extra beats) in `?render=1` mode and reviewed them by eye. Everything below was fixed before the final render.

Issues found across the three passes (`stills/qc1_*`, `qc2_*`, `qc3_*`) and how they were fixed:

- **Lantern hand.**
  - Problem: it read as a white glove, with a spike of skin through the sleeve.
  - Fix: slimmer, closed sleeves and a paler, less saturated skin tint. Skin under the sleeves and on the rest of the rig is discarded in the shader, using a per-vertex arm/body mask from the bone weights.
- **Mirror.**
  - Problem: a bright band ran around the inside of the frame.
  - Fix: the Reflector plane was smaller than the frame's opening; it is now sized to the glass (0.895 × 0.91 m).
- **Inn doorway (35 s).**
  - Problem: the doorway was a solid wall, because the wall triangulator dropped any hole that touched the bottom edge.
  - Fix: `wallShape` now cuts such holes as notches in the outline. The door leaf also hinges on the south side, so it swings clear of the path to the counter.
- **Bell (26 s).**
  - Problem: the bell was a few pixels high.
  - Fix: the head tilts up to the belfry and the lens pushes in (FOV 27°) from 25.5 to 30.3 s.
- **Dog.**
  - Problem: it read as a box.
  - Fix: a tiled fur normal map, a darker coat and a fear pose (head and neck low), with the tail tucked under instead of poking forward.
- **Mountains.**
  - Problem: they looked spiky.
  - Fix: fewer ridge octaves, a lower frequency, a softened height curve and a denser mesh.
- **Smaller fixes:** footprint tint and size; a dead tree trunk laid flat on the snow; `STAIRS_T1` exported separately so the inlined timeline in the page has it.
- **Checked and fine:** the key DOF, the floating lantern in the mirror (no hand, arm or body), the flame bend, and the black/title/credit cards.

**Final frames (`stills/qc_<T>.png`, `stills/final_<T>.png`)**
- `qc_<T>` are the rendered PNG frames; `final_<T>` are decoded back from the MP4.
- They match: the HUD is present from 2 s, the market is populated, the dog stands in the lane at 20 s, the lane is at night at 30 s, the key is in the left hand at 40 s, and the mirror shows only the lantern at 50 and 54 s. The 58 s frame holds only the title on black.
- Film grain was checked on a 400 px crop; it is fine-grained and not blocky after encoding.

**Motion tests (5 s, 960×540)**
- Market 8–13 s and mirror 48–53 s were encoded with `render.mjs --lowres` (`render/motion_*.mp4`, not committed).
- Consecutive-frame differences are even (max/median ratio ≤ 1.05): no pops, jumps or stalls.
- **Determinism check.** Frames 1500 and 1501 were re-rendered in a fresh browser after the final render. Frame 1501 is byte-identical. Frame 1500, the first draw after page load, differs in 3 pixels by 1/255 (shader rounding on the first draw); nothing else changed.

## Audio

- **Cues.** `tools/build_cues.mjs` builds 201 cues from `timeline.mjs`:
  - **Footsteps (162):** 140 on snow, 16 on wood and 6 on the stairs. The player's steps come from the camera step-phase table; villagers within 13 m add their own steps.
  - **Shutters (22):** 12 wooden closes and 10 wooden slams, panned from their house's bearing. From 16 m away they are low-passed at 2600 Hz; once the player is inside (35.3 s) they are low-passed at 700 Hz and 5 dB quieter.
  - **Beds:** cold wind, strong wind for the shutter wave, muffled wind indoors (lowpass 520 Hz), market murmur, and two fireplaces.
  - **Events:**
    - Door latch at 14.05 s.
    - Dog barks at 19.1 and 20.2 s; whimper at 21 s.
    - Church bell at 25.96 s, on the swing extreme.
    - Inn door creak at 34.75 s.
    - Key slide and pick-up at 38.1 and 39.33 s.
    - Sub rumble under the mirror at 47.2 s.
    - Two whooshes as the flames bend, at 54.95 and 55.85 s.
- **Mix.** `mix_audio.mjs` renders every cue in one ffmpeg graph:
  - Per cue: trim/loop, lowpass, gain envelope, fades, balance pan, then a sample-exact `adelay`.
  - Cues are summed with `amix normalize=0`.
  - On the bus: gentle compression and a peak limiter, so loudnorm can stay in linear mode and does not pump.
- **Loudness.** Two-pass `loudnorm` (I = −16, TP = −1.5, LRA = 11): pass 2 ran in *linear* mode and gave I −15.97 LUFS, TP −3.38 dBTP.
- **End.** After loudnorm, a 6 ms fade ends at exactly 57.000 s; the file is then padded with digital silence and trimmed to exactly 2,880,000 samples (60.000 s), 48 kHz, 24-bit.
- **Encode.** AAC 192 kb/s, 48 kHz stereo, muxed with `-c:v copy`.
- **No music.**
- **Spectrogram and waveform.** See `render/spectrogram.png` and `render/waveform.png`.
  - The market bed fills 0–21 s.
  - The barks are the bright transients around 19–21 s.
  - The bell's harmonic stack starts at 26 s, and the shutter hits follow at 27–35 s.
  - The highs drop away once the player is inside at 35 s.
  - The key clicks land at 38–39 s.
  - The rumble and whooshes swell at 47–57 s.
  - The signal ends dead at 57.0 s.

## Final checks

`node tools/verify.mjs` on `render/no-reflection.mp4` (full numbers in `render/checks.json`):

| Check | Result |
|---|---|
| Video | H.264 High, 1920×1080, yuv420p, 30/1 fps, **1800 frames** (counted by decoding) — PASS |
| Audio | AAC LC, 48 kHz stereo, 187 kb/s measured (192k target) — PASS |
| Container | 60.000 s, `moov` before `mdat` (faststart) — PASS |
| Silence after 57 s | volumedetect from 57.05 s: mean −91 dB, max −91 dB (≤ −50) — PASS |
| Whole-file level | mean −19.1 dB, max −2.7 dB |
| EBU R128 (ebur128) | I −16.1 LUFS, LRA 8.8 LU, true peak −2.7 dBFS |
| Picture cut | mean luma 56.9 s = 54.7 → 57.1 s = 16.0 (black, video range) → title 58.2 s = 25.0 → credit 59.5 s = 25.7 — PASS |
| File size | 680 MB. The grain at CRF 16 needs about 90 Mb/s. |

The MP4 is committed with Git LFS because it is larger than GitHub's 100 MB file limit.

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

- Start: **2026-12-07T23:39:53Z** (as given).
- MP4 verified: **2026-12-08T05:00:57Z** (`tools/verify.mjs`, all checks PASS).
- **Total: 5 h 21 min 04 s.** Of this, about 2 h 28 min was the final 1800-frame SwiftShader render across two browsers, including a container restart mid-render that the resumable renderer recovered from (281 frames kept).
