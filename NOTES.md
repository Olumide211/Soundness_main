# Event Horizon: build notes (Opus 5.5)

Output: `/out/event_horizon_opus55.mp4`. Also copied to `out/event_horizon_opus55.mp4`, which git ignores because it is 120 MB.
1080×1920, 30 fps, H.264 (CRF 15, yuv420p), exactly 900 frames, 30.0 s, no audio stream. ffprobe checks it and it decodes to the end with no errors.

## How it is built
- Remotion 4 + @remotion/three (R3F 9, three r187). Everything is procedural, and every value is a pure function of the frame number.
- **Black hole** (`src/shaders/blackhole.ts`): a Schwarzschild hole of 2000 M☉, so r_s = 5,900 km. Each pixel runs a GLSL null-geodesic RK4 integration of d²x/dλ² = −(3/2)h²x/r⁵, which reproduces u'' + u = 3/2·u² exactly. Each pixel takes 6 sub-pixel samples on an R2 low-discrepancy pattern. The shadow comes out at b_c = √27/2 ≈ 2.6 r_s on its own. Nothing is a texture or a distortion map.
- **Disk**: a thin disk from the ISCO (3 r_s) out to 14 r_s, using the Novikov–Thorne T(r) profile.
  - The redshift factor is g = (lapse⁻¹ · camera Doppler) / (u^t (1 − Ω L_z)). It covers Doppler beaming and boost, gravitational redshift and transverse redshift.
  - Colour is a CIE-1931-integrated Planck LUT evaluated at T_obs = g·T. This is exact for thermal emitters because I_ν/ν³ is invariant.
  - The texture is 3D fbm advected with Keplerian Ω(r), so the inner disk orbits faster.
- **Sky**: a procedural starfield and Milky Way. Star size depends on each pixel's lensing footprint (derivatives of the escape direction), which keeps arcs anti-aliased. A compact galaxy sits behind the hole to make the Einstein ring.
- **Camera**: relativistic aberration and Doppler for a moving camera. In the close-up the camera free-falls from rest at 9 r_s.
- **Astronaut** (`src/astronaut.ts`, `src/gore.ts`):
  - The model is a lathe/rounded-box EVA suit with fold displacement, seams and stitches, a hard upper torso, the chest control module, PLSS backpack, rings, gloves with fingers, boots, helmet lights, a gold visor and a fictional mission patch drawn on a canvas.
  - Lighting is image-based from a cube map of the *lensed* sky, rendered each frame and passed through PMREM. A shadowed key light sits on the Doppler-bright side of the disk.
  - The vertex shader applies a tidal map: stretch s along the radial axis and 1/√s across it, plus separation per body segment.
  - Gore: seams tear and expose wet tissue, blood soaks into the fabric, and flesh and bone ribbons span the joints (the bone snaps). The visor cracks in Voronoi shards that blow outward. About 2.9k blood droplets freeze into glinting crystals that stretch along the tidal axis, and boiling vapour comes off the body. The remains heat into a glowing stream.
- **Split screen**:
  - Top: the remains are drawn *inside the geodesic integrator* as a lensed emitter. Their approach to r_s and their redshift both follow exp(−t), so they slow, redden, dim and freeze just inside the shadow edge. The pulse rate slows with g.
  - Bottom: the escape cone of an observer nearing r_s, sin ψ = (√27/2)·√(1−1/r)/r, shrinks to a bright, blueshifted circle seen through cracked visor glass, then everything fades to black.
- **Post**: HDR, a 7-level bloom with a Karis-averaged first level, ACES fit, vignette, deterministic grain and ±1 LSB dither.

## Checks
- I rendered stills at 3, 9, 14, 16, 20, 24 and 28 s and inspected them repeatedly. Fixes from those passes: disk exposure and blotchy texture, star size, Einstein-ring width, close-up framing, gore readability, crack pattern, and stream visibility.
- Physics checks passed:
  - The Gargantua arc runs over and under the shadow, with the secondary image below.
  - The photon ring hugs the shadow edge.
  - The bright, bluer side is the approaching side of the disk rotation.
  - The inner edge is redshifted and dim.

## Shortcuts
- The astronaut is composited without being lensed itself. This is fine at metres from the camera.
- Spatial scale is exaggerated:
  - A 2 m body near a 5,900 km hole would be sub-pixel. The wide-shot astronaut is placed tens of metres from the camera instead.
  - The stream in the outside view is drawn about 0.4 r_s long.
- The close-up runs in slow motion. Real free fall at that stage lasts a fraction of a second.
- Tidal tearing starts at about 3–6 r_s rather than at the exact physical radius.
- Wide shots use a nearly static (hovering) camera.
- "His view" uses a momentarily static observer near r_s, not a full infalling-frame interior render.
- The tearing is shader and geometry based: seams, masks, segment separation and ribbons. It is not a soft-body simulation.
- SwiftShader ran WebGL on a single core per browser, so I rendered with 4 parallel processes to a PNG sequence and encoded once with ffmpeg.

## Build time and cost
- Roughly 1.5 hours wall clock, of which about 45 minutes was the final CPU-only render.
- Token count and cost are not available from inside the session.
