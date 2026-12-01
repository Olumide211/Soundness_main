# ✦ NIGHT OF APRIL 15

A real-time 3D reconstruction of the RMS *Titanic* sinking in the North Atlantic on the moonless night of 14–15 April 1912, rendered in the browser with three.js (Vite + TypeScript).

Everything you see is generated in code: the lofted hull, superstructure, funnels, rigging, lifeboats, people, iceberg, sky, ocean and every texture (plating and rivet normal maps, rust streaks, teak decks, funnel rivet bands, lifeboat wood and canvas, foam). The only downloaded files are 18 real CC0 sound recordings, listed with their sources in [`public/sfx/LICENSES.md`](public/sfx/LICENSES.md).

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/
npx vite preview   # serve dist/
npm run qa         # full automated QA (headless Chromium + SwiftShader), writes qa/report.md
```

Audio starts after the first click or key press (browser autoplay policy).

## Controls

| Key / control | Action |
|---|---|
| Space | Play / pause |
| ← / → | Seek ±5 s on the timeline |
| 1 / 2 / 3 / 4 | Cinematic / Orbit / Free flight / Lifeboat 6 POV |
| F | FPS counter |
| WASD, Q/E, Shift | Free flight (click to lock the pointer) |
| Drag / wheel | Orbit |

The scrubber shows the ship-time clock and event markers. Use the 1×, 4× and 16× buttons to change playback speed. The atmosphere panel has sea state, fog, stars, exposure, northern lights, quality preset, mute, and an "Iceberg strike" button that restarts from 23:40.

### Debug URL parameters

`?t=02:18:05&cam=cinematic|orbit|free|lifeboat|profile|top&quality=low|medium|high|ultra&freeze=1&debug=clip`

## Architecture

- `src/titanicSpec.ts`: every dimension. All geometry reads from it.
- `src/timeline/`: non-linear ship-time map; pose keys driven by a hydrostatic solver (buoyancy versus flood volume, precomputed at load); breakup, electrical decay, rockets and events. Every system is a pure function of timeline time.
- `src/ship/`: hull loft (analytic half-breadth form, 400 × 96 at LOD0, plus LOD1 and LOD2 with dithered cross-fades), superstructure, funnels, masts and wires, lifeboats and davits, portholes and windows, the fracture, running gear, materials and texture bakes.
- `src/ocean/`: JONSWAP spectrum, a shared 64-wave Gerstner set (GLSL and TS twins), a 3-cascade GPU FFT, `sampleWater()`, ripples, Kelvin wakes, the dry-volume mask and planar reflection.
- `src/sky/`: procedural sky, Milky Way at the correct orientation for 41.7°N, aurora, and a deterministic star field.
- `src/fx/`: stateless particles (analytic trajectories), rockets, splashes, steam and smoke, and debris.
- `src/people/`, `src/ice/`, `src/camera/`, `src/ui/`, `src/audio/`, `src/post/` (HDR pipeline), `src/quality/` (presets and adaptive quality), `src/qa/` (dimension audit).

See `qa/report.md` after `npm run qa` for the latest results.
