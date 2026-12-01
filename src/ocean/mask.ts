// Hull dry-volume mask for the ocean shader. The lofted hull is rasterised into a half-breadth
// table (x × y → half-breadth, up to the weather deck), and per-section ship-frame flood levels
// are written into a 1D table each frame. A water fragment is discarded (or painted magenta in
// ?debug=clip) when it lies inside a section's dry volume, and inside any lifeboat.
import * as THREE from 'three';
import { halfBreadth, yTopHull } from '../ship/hullForm';
import { DECK, FORECASTLE_AFT_X, B_DECK_FWD_X, B_DECK_AFT_X, POOP_FWD_X, STEM_X, STERN_X, KEEL_Y, compartmentOf, sheer } from '../titanicSpec';

export const MASK_NX = 1024;
export const MASK_NY = 128;
export const MASK_Y0 = KEEL_Y - 0.2;
export const MASK_Y1 = 18.0;

/** Weather-deck height (top of the dry volume) at x. */
export function dryTop(x: number): number {
  if (x >= FORECASTLE_AFT_X || x <= POOP_FWD_X) return DECK.B + sheer(x);
  if (x <= B_DECK_FWD_X && x >= B_DECK_AFT_X) return yTopHull(x);
  return DECK.C + sheer(x);
}

export function buildHalfBreadthTable(): THREE.DataTexture {
  const data = new Float32Array(MASK_NX * MASK_NY * 4);
  for (let i = 0; i < MASK_NX; i++) {
    const x = STERN_X + ((i + 0.5) / MASK_NX) * (STEM_X - STERN_X);
    const top = dryTop(x);
    for (let j = 0; j < MASK_NY; j++) {
      const y = MASK_Y0 + ((j + 0.5) / MASK_NY) * (MASK_Y1 - MASK_Y0);
      const hb = y <= top ? halfBreadth(x, Math.min(y, yTopHull(x))) : 0;
      const o = (j * MASK_NX + i) * 4;
      data[o] = hb;
      data[o + 1] = top;
      data[o + 2] = compartmentOf(x);
      data[o + 3] = 1;
    }
  }
  const t = new THREE.DataTexture(data, MASK_NX, MASK_NY, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

export const MASK_GLSL = /* glsl */ `
uniform sampler2D uHalfBreadth;
uniform mat4 uSecInv[2];      // world -> ship frame for bow / stern sections
uniform vec2 uSecRange[2];    // x range (min, max) of each section
uniform float uFloodLevels[16];
uniform float uFloodTilt[2];  // tan(trim) for the interior free surface
uniform mat4 uBoatInv[20];
uniform vec4 uBoatDim[20];    // halfLength, halfBeam, depth, active
uniform int uBoatCount;
float hbLookup(float x, float y) {
  vec2 uv = vec2((x - ${STERN_X.toFixed(3)}) / ${(STEM_X - STERN_X).toFixed(3)}, (y - ${MASK_Y0.toFixed(3)}) / ${(MASK_Y1 - MASK_Y0).toFixed(3)});
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return -1.0;
  ivec2 ij = ivec2(uv * vec2(${MASK_NX}.0, ${MASK_NY}.0));
  return texelFetch(uHalfBreadth, ij, 0).r;
}
int compIdx(float x) {
  vec2 uv = vec2((x - ${STERN_X.toFixed(3)}) / ${(STEM_X - STERN_X).toFixed(3)}, 0.0);
  ivec2 ij = ivec2(clamp(uv.x, 0.0, 0.9999) * ${MASK_NX}.0, 0);
  return int(texelFetch(uHalfBreadth, ij, 0).b + 0.5);
}
// independent check for ?debug=clip: bilinear reconstruction of the half-breadth field
float hbLookupLinear(float x, float y) {
  vec2 uv = vec2((x - ${STERN_X.toFixed(3)}) / ${(STEM_X - STERN_X).toFixed(3)}, (y - ${MASK_Y0.toFixed(3)}) / ${(MASK_Y1 - MASK_Y0).toFixed(3)});
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return -1.0;
  vec2 f = uv * vec2(${MASK_NX}.0, ${MASK_NY}.0) - 0.5;
  ivec2 i0 = ivec2(floor(f));
  vec2 t = fract(f);
  ivec2 mx = ivec2(${MASK_NX - 1}, ${MASK_NY - 1});
  float a = texelFetch(uHalfBreadth, clamp(i0, ivec2(0), mx), 0).r;
  float b = texelFetch(uHalfBreadth, clamp(i0 + ivec2(1, 0), ivec2(0), mx), 0).r;
  float c = texelFetch(uHalfBreadth, clamp(i0 + ivec2(0, 1), ivec2(0), mx), 0).r;
  float d = texelFetch(uHalfBreadth, clamp(i0 + ivec2(1, 1), ivec2(0), mx), 0).r;
  return min(min(a, b), min(c, d)) <= 0.0 ? 0.0 : mix(mix(a, b, t.x), mix(c, d, t.x), t.y);
}
bool insideHullCheck(vec3 p, float margin) {
  for (int s = 0; s < 2; s++) {
    vec3 lp = (uSecInv[s] * vec4(p, 1.0)).xyz;
    if (lp.x < uSecRange[s].x || lp.x > uSecRange[s].y) continue;
    float hb = hbLookupLinear(lp.x, lp.y);
    if (hb > margin && abs(lp.z) < hb - margin && lp.y > uFloodLevels[compIdx(lp.x)] + margin) return true;
  }
  return false;
}
// 0 = outside, 1 = inside the dry hull volume, 2 = inside a lifeboat
int dryVolume(vec3 p, float inset) {
  for (int s = 0; s < 2; s++) {
    vec3 lp = (uSecInv[s] * vec4(p, 1.0)).xyz;
    if (lp.x < uSecRange[s].x || lp.x > uSecRange[s].y) continue;
    float hb = hbLookup(lp.x, lp.y);
    if (hb <= 0.0) continue;
    if (abs(lp.z) < hb - inset) {
      int c = compIdx(lp.x);
      float lvl = uFloodLevels[c] + (lp.x - 0.0) * 0.0;
      if (lp.y > lvl) return 1;
    }
  }
  for (int b = 0; b < 20; b++) {
    if (b >= uBoatCount) break;
    vec4 dim = uBoatDim[b];
    if (dim.w < 0.5) continue;
    vec3 lp = (uBoatInv[b] * vec4(p, 1.0)).xyz;
    float ax = lp.x / dim.x;
    if (abs(ax) > 1.0) continue;
    float hw = dim.y * sqrt(max(0.0, 1.0 - pow(abs(ax), 2.4)));
    if (abs(lp.z) < hw - inset && lp.y > -dim.z * 0.9 && lp.y < dim.z * 0.6) return 2;
  }
  return 0;
}
`;
