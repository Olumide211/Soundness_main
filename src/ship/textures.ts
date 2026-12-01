// Procedural texture bakes (GPU fragment-shader bakes into render targets, plus one CPU
// atlas for rust/grime streaks placed from the actual porthole/scupper layout).
import * as THREE from 'three';
import { FullscreenPass, rawPass } from '../util/fullscreen';
import { NOISE_GLSL } from '../util/noise';
import { HALF_LOA, LOA, STERN_X } from '../titanicSpec';
import { hash1 } from '../util/rng';

const HEAD = /* glsl */ `precision highp float; precision highp int;\nin vec2 vUv;\n${NOISE_GLSL}\n`;

// ---------------- hull plating + rivets (9 m x 9 m repeating tile) -----------------
const HULL_TILE = /* glsl */ `${HEAD}
layout(location = 0) out vec4 oNormal;
layout(location = 1) out vec4 oDetail;
uniform float uRes;
const float TILE = 9.0;
const float STRAKE = 1.8;
float rivetRow(float along, float across, float spacing, float r) {
  float c = mod(along, spacing) - spacing * 0.5;
  float d2 = c * c + across * across;
  return d2 < r * r ? sqrt(1.0 - d2 / (r * r)) : 0.0;
}
float heightAt(vec2 m) {
  m = mod(m, TILE);
  float j = floor(m.y / STRAKE);
  float fy = m.y - j * STRAKE;
  bool outer = mod(j, 2.0) > 0.5;
  // in-and-out strakes: outer strakes stand proud by a plate thickness, with a rolled lap edge
  float lapLo = smoothstep(0.0, 0.035, fy);
  float lapHi = 1.0 - smoothstep(STRAKE - 0.035, STRAKE, fy);
  float h = outer ? 0.022 * min(lapLo, lapHi) + 0.004 : 0.0;
  // butt joints (staggered every half tile)
  float buttX = outer ? 0.0 : TILE * 0.5;
  float bx = abs(mod(m.x - buttX + TILE * 0.5, TILE) - TILE * 0.5);
  h -= 0.0025 * (1.0 - smoothstep(0.0, 0.006, bx));
  // butt straps: slightly raised plate under triple rivet rows
  h += 0.006 * (1.0 - smoothstep(0.16, 0.19, bx));
  // gentle oil-canning between frames
  h += 0.0016 * sin(m.x * 6.2832 / 0.91) * sin(fy * 3.1416 / STRAKE);
  // rivets: double rows along every lap seam
  float r = 0.0;
  float dl = min(fy, STRAKE - fy);
  float acrossA = dl - 0.035, acrossB = dl - 0.095;
  r = max(r, rivetRow(m.x, acrossA, 0.085, 0.0135));
  r = max(r, rivetRow(m.x + 0.042, acrossB, 0.085, 0.0135));
  // triple rows on the butts
  r = max(r, rivetRow(fy, bx - 0.045, 0.08, 0.0135));
  r = max(r, rivetRow(fy + 0.04, bx - 0.10, 0.08, 0.0135));
  r = max(r, rivetRow(fy, bx - 0.155, 0.08, 0.0135));
  // single rows on the frames (0.91 m spacing)
  float fx = abs(mod(m.x + 0.455, 0.91) - 0.455);
  r = max(r, 0.8 * rivetRow(fy, fx, 0.2, 0.012));
  return h + r * 0.0065;
}
void main() {
  vec2 m = vUv * TILE;
  float e = TILE / uRes;
  float hL = heightAt(m - vec2(e, 0.0)), hR = heightAt(m + vec2(e, 0.0));
  float hD = heightAt(m - vec2(0.0, e)), hU = heightAt(m + vec2(0.0, e));
  float h0 = heightAt(m);
  vec3 n = normalize(vec3(-(hR - hL) / (2.0 * e), -(hU - hD) / (2.0 * e), 1.0));
  oNormal = vec4(n * 0.5 + 0.5, 1.0);
  float cavity = clamp(1.0 - (4.0 * h0 - (hL + hR + hD + hU)) * -120.0, 0.0, 1.0);
  vec2 mm = mod(m, TILE);
  float j = floor(mm.y / STRAKE);
  float plate = hash12(vec2(j, floor((mm.x + (mod(j, 2.0) > 0.5 ? 0.0 : 4.5)) / TILE)));
  float edge = clamp(length(n.xy) * 4.0, 0.0, 1.0);
  oDetail = vec4(cavity, plate, edge, 1.0);
}`;

// ---------------- teak deck (8 m x 8 m tile) -----------------
const DECK_TILE = /* glsl */ `${HEAD}
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform float uRes;
const float TILE = 8.0;
const float PLANK = 0.127;
const float CAULK = 0.011;
vec4 plank(vec2 m, out float groove) {
  float row = floor(m.y / PLANK);
  float fy = m.y - row * PLANK;
  float len = 4.0; // butts every 4 m, staggered by row (period = tile)
  float off = floor(hash12(vec2(row, 3.0)) * 4.0) * 1.0;
  float xs = m.x + off;
  float seg = floor(xs / len);
  float fx = xs - seg * len;
  float id = hash12(vec2(mod(row, TILE / PLANK), mod(seg, TILE / len) + 7.0));
  float cy = min(fy, PLANK - fy);
  float cx = min(fx, len - fx);
  groove = 1.0 - smoothstep(CAULK * 0.5, CAULK * 0.5 + 0.004, min(cy, cx));
  // grain: long streaks along the plank
  vec2 gp = vec2(m.x * 0.6, m.y * 30.0 + id * 40.0);
  float grain = pfbm(gp, vec2(TILE * 0.6, TILE * 30.0));
  float fine = pnoise(vec2(m.x * 3.0, m.y * 90.0), vec2(TILE * 3.0, TILE * 90.0));
  vec3 teak = mix(vec3(0.42, 0.31, 0.21), vec3(0.58, 0.45, 0.32), id);
  teak *= 0.82 + 0.3 * grain + 0.08 * fine;
  teak = mix(teak, vec3(0.5, 0.47, 0.42), 0.25); // weathered silver
  vec3 caulk = vec3(0.03, 0.028, 0.025);
  vec3 col = mix(teak, caulk, groove);
  float rough = mix(0.62 + 0.15 * grain, 0.9, groove);
  return vec4(col, rough);
}
void main() {
  vec2 m = vUv * TILE;
  float g, gx, gy;
  vec4 c = plank(m, g);
  float e = TILE / uRes;
  plank(m + vec2(e, 0.0), gx);
  plank(m + vec2(0.0, e), gy);
  vec3 n = normalize(vec3(-(gx - g) * 0.004 / e, -(gy - g) * 0.004 / e, 1.0));
  oColor = c;
  oNormal = vec4(n * 0.5 + 0.5, 1.0);
}`;

// ---------------- funnel plating (u = around, v = 10 m height) -----------------
const FUNNEL_TILE = /* glsl */ `${HEAD}
layout(location = 0) out vec4 oNormal;
layout(location = 1) out vec4 oDetail;
uniform float uRes;
const vec2 SIZE = vec2(21.0, 10.0);
float rr(float along, float across, float sp, float r) {
  float c = mod(along, sp) - sp * 0.5; float d2 = c * c + across * across;
  return d2 < r * r ? sqrt(1.0 - d2 / (r * r)) : 0.0;
}
float heightAt(vec2 m) {
  m = mod(m, SIZE);
  float band = 1.25;
  float j = floor(m.y / band);
  float fy = m.y - j * band;
  float h = 0.012 * smoothstep(0.0, 0.03, fy); // lapped rings, each overlapping the one below
  float bx = abs(mod(m.x + mod(j, 2.0) * 1.75, 3.5) - 1.75);
  h += 0.004 * (1.0 - smoothstep(0.1, 0.12, bx));
  float r = max(rr(m.x, fy - 0.04, 0.09, 0.013), rr(m.x + 0.045, fy - 0.1, 0.09, 0.013));
  r = max(r, rr(fy, bx - 0.05, 0.09, 0.012));
  return h + r * 0.006;
}
void main() {
  vec2 m = vUv * SIZE;
  vec2 e = SIZE / uRes;
  float hL = heightAt(m - vec2(e.x, 0.0)), hR = heightAt(m + vec2(e.x, 0.0));
  float hD = heightAt(m - vec2(0.0, e.y)), hU = heightAt(m + vec2(0.0, e.y));
  float h0 = heightAt(m);
  vec3 n = normalize(vec3(-(hR - hL) / (2.0 * e.x), -(hU - hD) / (2.0 * e.y), 1.0));
  oNormal = vec4(n * 0.5 + 0.5, 1.0);
  float cav = clamp(1.0 + (4.0 * h0 - (hL + hR + hD + hU)) * 150.0, 0.0, 1.0);
  float soot = pfbm(vec2(m.x * 0.6, m.y * 0.25), vec2(SIZE.x * 0.6, SIZE.y * 0.25));
  oDetail = vec4(cav, soot, 0.0, 1.0);
}`;

// ---------------- lifeboat wood strakes + canvas (4 m x 4 m tile) -----------------
const BOAT_TILE = /* glsl */ `${HEAD}
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oNormal;
uniform float uRes;
float hAt(vec2 m) {
  // clinker strakes 0.16 m, each lapping over the one below
  float fy = fract(m.y / 0.16);
  float h = 0.008 * smoothstep(0.0, 0.08, fy) - 0.002 * fy;
  // canvas weave (used by collapsibles via the B channel)
  return h;
}
void main() {
  vec2 m = vUv * 4.0;
  float e = 4.0 / uRes;
  float h = hAt(m), hx = hAt(m + vec2(e, 0.0)), hy = hAt(m + vec2(0.0, e));
  vec3 n = normalize(vec3(-(hx - h) / e, -(hy - h) / e, 1.0));
  float grain = pfbm(vec2(m.x * 1.5, m.y * 40.0), vec2(6.0, 160.0));
  vec2 w = vUv * 512.0;
  float weave = 0.5 + 0.5 * sin(w.x * 3.1416) * sin(w.y * 3.1416);
  oColor = vec4(grain, weave, pfbm(m * 3.0, vec2(12.0)), 1.0);
  oNormal = vec4(n * 0.5 + 0.5, 1.0);
}`;

// ---------------- sea foam (Voronoi + noise, 32 m tile) -----------------
const FOAM_TILE = /* glsl */ `${HEAD}
layout(location = 0) out vec4 oFoam;
void main() {
  vec2 p = vUv;
  vec3 v1 = pvoronoi(p * 24.0, vec2(24.0));
  vec3 v2 = pvoronoi(p * 9.0 + 0.37, vec2(9.0));
  float n = pfbm(p * 16.0, vec2(16.0));
  float cells = smoothstep(0.02, 0.22, v1.y - v1.x);
  float lace = 1.0 - smoothstep(0.0, 0.12, v1.y - v1.x);
  float coarse = 1.0 - smoothstep(0.0, 0.2, v2.y - v2.x);
  oFoam = vec4(clamp(lace * (0.55 + n), 0.0, 1.0), clamp(coarse * (0.4 + n), 0.0, 1.0), n, cells);
}`;

export interface ShipTextures {
  hullNormal: THREE.Texture;
  hullDetail: THREE.Texture;
  hullAtlas: THREE.DataTexture;
  deckColor: THREE.Texture;
  deckNormal: THREE.Texture;
  funnelNormal: THREE.Texture;
  funnelDetail: THREE.Texture;
  boatColor: THREE.Texture;
  boatNormal: THREE.Texture;
  foam: THREE.Texture;
  targets: THREE.WebGLRenderTarget[];
}

function bake(renderer: THREE.WebGLRenderer, frag: string, size: number, count: number, uniforms: Record<string, THREE.IUniform> = {}): THREE.WebGLRenderTarget {
  const rt = new THREE.WebGLRenderTarget(size, size, {
    count,
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    anisotropy: renderer.capabilities.getMaxAnisotropy() >= 8 ? 8 : 1,
  });
  for (const t of rt.textures) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = rt.texture.anisotropy;
    t.colorSpace = THREE.NoColorSpace;
  }
  const mat = rawPass(frag, { uRes: { value: size }, ...uniforms });
  const pass = new FullscreenPass();
  const prev = renderer.getRenderTarget();
  pass.render(renderer, mat, rt);
  renderer.setRenderTarget(prev);
  mat.dispose();
  return rt;
}

export interface StreakSource { x: number; girth: number; strength: number; width: number; length: number; kind: 0 | 1 }

/** CPU atlas: 8 strips of 2048x256, each covering LOA/8 of hull length and 36 m of girth. */
export const ATLAS_STRIPS = 8;
export const ATLAS_GIRTH = 36;
export function bakeHullAtlas(sources: StreakSource[]): THREE.DataTexture {
  const W = 2048, H = 2048;
  const data = new Uint8Array(W * H * 4);
  const stripLen = LOA / ATLAS_STRIPS;
  const rowH = H / ATLAS_STRIPS;
  const ppmX = W / stripLen;
  const ppmY = rowH / ATLAS_GIRTH;
  for (let i = 0; i < W * H; i++) data[i * 4 + 3] = 255;
  const stamp = (s: StreakSource, idx: number) => {
    const xs = s.x - STERN_X;
    const strip = Math.floor(xs / stripLen);
    if (strip < 0 || strip >= ATLAS_STRIPS) return;
    const cx = (xs - strip * stripLen) * ppmX;
    const gy0 = s.girth * ppmY;
    const len = s.length * ppmY;
    const halfW = Math.max(1.2, s.width * ppmX * 0.5);
    const wobble = hash1(idx, 11) * 6.28;
    for (let dy = 0; dy < len; dy++) {
      const t = dy / len;
      const g = gy0 - dy; // streaks run DOWN the girth (towards the keel)
      if (g < 0) break;
      const py = Math.floor(strip * rowH + g);
      const w = halfW * (1 + 0.7 * t + 0.4 * Math.sin(wobble + t * 9));
      const fall = Math.pow(1 - t, 1.4) * s.strength;
      const cxx = cx + Math.sin(wobble + t * 4.0) * 1.5;
      for (let dx = -Math.ceil(w * 2); dx <= Math.ceil(w * 2); dx++) {
        const px = Math.floor(cxx + dx);
        if (px < 0 || px >= W) continue;
        const k = Math.exp(-(dx * dx) / (w * w)) * fall * (0.65 + 0.35 * hash1(px * 7 + py, idx));
        const o = (py * W + px) * 4 + s.kind;
        data[o] = Math.min(255, data[o] + k * 255);
      }
    }
  };
  sources.forEach(stamp);
  // broad low-frequency grime in B (CPU value noise, deterministic)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x += 1) {
      const n = hash1(Math.floor(x / 24) + Math.floor(y / 6) * 997, 5);
      data[(y * W + x) * 4 + 2] = 90 + n * 80;
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
void HALF_LOA;

export async function bakeShipTextures(renderer: THREE.WebGLRenderer, streaks: StreakSource[], progress: (f: number, label: string) => Promise<void>, hullRes = 2048): Promise<ShipTextures> {
  const targets: THREE.WebGLRenderTarget[] = [];
  await progress(0.05, 'Baking hull plating & rivets');
  const hull = bake(renderer, HULL_TILE, hullRes, 2); targets.push(hull);
  await progress(0.15, 'Baking rust streaks');
  const atlas = bakeHullAtlas(streaks);
  await progress(0.25, 'Baking teak decks');
  const deck = bake(renderer, DECK_TILE, 2048, 2); targets.push(deck);
  await progress(0.3, 'Baking funnel rivet bands');
  const fun = bake(renderer, FUNNEL_TILE, 1024, 2); targets.push(fun);
  await progress(0.34, 'Baking lifeboat wood & canvas');
  const boat = bake(renderer, BOAT_TILE, 512, 2); targets.push(boat);
  const foam = bake(renderer, FOAM_TILE, 512, 1); targets.push(foam);
  return {
    hullNormal: hull.textures[0], hullDetail: hull.textures[1], hullAtlas: atlas,
    deckColor: deck.textures[0], deckNormal: deck.textures[1],
    funnelNormal: fun.textures[0], funnelDetail: fun.textures[1],
    boatColor: boat.textures[0], boatNormal: boat.textures[1],
    foam: foam.textures[0],
    targets,
  };
}
