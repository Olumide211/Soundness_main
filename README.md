# Harbor of the Nine Tiers

A 30-second, auto-directed cinematic in a single HTML file (`index.html`): an ancient
Chinese harbor town at golden hour is overrun by a colossal tsunami. Everything is
procedural Three.js (WebGL): no models, no textures on disk, no UI.

## Run

Serve the folder over HTTP (ES modules don't load from `file://`) and open `index.html`:

```sh
npx http-server -p 8080   # or: python3 -m http.server 8080
```

Three.js r170 is loaded from the jsDelivr CDN through an import map, so the page
needs network access the first time.

- **R**: replay from the start.
- `?t=17.5`: freeze the film at a given second (for stills).
- `?s=0.5`: change playback speed.

## How it's built

- **One master clock.** Every on-screen value (camera, sun, wave, ship motion, debris,
  particles) is a pure function of the film time `t`, so the film plays identically
  every run, at any frame rate.
- **Wave.** A curling breaking-wave cross-section is precomputed at 41 curl amounts.
  Each frame the wave sheet (201 × 84 vertices) is rebuilt from that table, using
  keyframed height, curl and front position, plus per-x variation. The same front
  function drives every ship, house, pier, tree and lantern hit time.
- **Destruction.** Ships, houses, piers and trees are instanced meshes that vanish at their
  hit time. About 13k fragments (planks, tiles, beams, sail scraps, wall chunks) fly on
  closed-form ballistic paths with spin. They land on a terrain heightmap or the flood
  surface and then float. All of this is computed in the vertex shader.
- **Particles.** Spray, impact plumes, mist, fire, sparks and lantern glows are GPU points
  with analytic motion (drag + gravity), born at precomputed times.
- **Look.** PBR materials, ACES tone mapping, 4k soft shadows fitted per shot, planar
  water reflections, Gerstner swell, height fog with sun in-scatter, bloom, depth of
  field, film grain and 2.39:1 letterbox. Resolution adapts to keep the frame rate up.
