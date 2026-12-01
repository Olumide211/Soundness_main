// One shared 64-wave Gerstner set sampled deterministically from the spectrum.
// The SAME data feeds the GLSL vertex shader (uniform arrays) and the TS sampleWater().
import { G, SeaParams, energyScale, jonswap, jonswapPeakOmega, spreading } from './spectrum';
import { stream } from '../util/rng';

export const WAVE_COUNT = 64;
export const MIN_LAMBDA = 2.0; // all energy above ~2 m wavelength is carried here

export interface WaveSet {
  /** kx, kz, amplitude, phase */
  a: Float32Array;
  /** omega, steepness factor (Q * k̂), dirX, dirZ */
  b: Float32Array;
  chop: number;
  hs: number;
}

export function buildWaveSet(p: SeaParams): WaveSet {
  const rng = stream('gerstner');
  const a = new Float32Array(WAVE_COUNT * 4);
  const b = new Float32Array(WAVE_COUNT * 4);
  const scale = energyScale(p);
  const wp = jonswapPeakOmega(p);
  const wMax = Math.sqrt(G * ((2 * Math.PI) / MIN_LAMBDA));
  const wMin = Math.max(0.35, wp * 0.55);
  const SWELL = 4;
  const FREQ = 15, DIRS = 4;
  let idx = 0;
  let m0 = 0;
  // Wind sea: log-spaced, jittered frequency bins x stratified directions.
  for (let f = 0; f < FREQ; f++) {
    const l0 = Math.log(wMin) + (f / FREQ) * (Math.log(wMax) - Math.log(wMin));
    const l1 = Math.log(wMin) + ((f + 1) / FREQ) * (Math.log(wMax) - Math.log(wMin));
    const w0 = Math.exp(l0), w1 = Math.exp(l1);
    const dw = w1 - w0;
    for (let d = 0; d < DIRS; d++) {
      const w = w0 + dw * (0.2 + 0.6 * rng());
      // stratified sample of the spreading distribution via inverse CDF on a table
      const q = (d + 0.15 + 0.7 * rng()) / DIRS;
      const theta = p.windDir + inverseSpreadCDF(q, p.spread);
      const E = jonswap(w, p) * scale * dw / DIRS;
      const amp = Math.sqrt(2 * E);
      m0 += E;
      const k = (w * w) / G;
      const i4 = idx * 4;
      a[i4] = Math.cos(theta) * k;
      a[i4 + 1] = Math.sin(theta) * k;
      a[i4 + 2] = amp;
      a[i4 + 3] = rng() * Math.PI * 2;
      b[i4] = w;
      b[i4 + 2] = Math.cos(theta);
      b[i4 + 3] = Math.sin(theta);
      idx++;
    }
  }
  // Long low swell from the WNW (12 s period, 0.3 m amplitude split across 4 components)
  for (let s = 0; s < SWELL; s++) {
    const T = p.swellPeriod * (0.93 + 0.05 * s + 0.02 * rng());
    const w = (2 * Math.PI) / T;
    const k = (w * w) / G;
    const theta = p.swellDir + (s - 1.5) * 0.06;
    const amp = p.swellAmp * [0.62, 0.48, 0.42, 0.3][s];
    const i4 = idx * 4;
    a[i4] = Math.cos(theta) * k;
    a[i4 + 1] = Math.sin(theta) * k;
    a[i4 + 2] = amp;
    a[i4 + 3] = rng() * Math.PI * 2;
    b[i4] = w;
    b[i4 + 2] = Math.cos(theta);
    b[i4 + 3] = Math.sin(theta);
    m0 += (amp * amp) / 2;
    idx++;
  }
  // Steepness: Gerstner horizontal factor, limited so the surface never loops.
  let sumKA = 0;
  for (let i = 0; i < WAVE_COUNT; i++) {
    const k = Math.hypot(a[i * 4], a[i * 4 + 1]);
    sumKA += k * a[i * 4 + 2];
  }
  const chop = Math.min(p.choppiness, 0.85 / Math.max(sumKA, 1e-6));
  for (let i = 0; i < WAVE_COUNT; i++) b[i * 4 + 1] = chop;
  return { a, b, chop, hs: 4 * Math.sqrt(m0) };
}

const cdfCache = new Map<number, Float32Array>();
function inverseSpreadCDF(q: number, s: number): number {
  const key = Math.round(s * 10) / 10;
  let t = cdfCache.get(key);
  const N = 512;
  if (!t) {
    t = new Float32Array(N + 1);
    let acc = 0;
    for (let i = 0; i < N; i++) {
      const d = -Math.PI + ((i + 0.5) / N) * 2 * Math.PI;
      acc += spreading(d, key) * ((2 * Math.PI) / N);
      t[i + 1] = acc;
    }
    for (let i = 0; i <= N; i++) t[i] /= acc;
    cdfCache.set(key, t);
  }
  let lo = 0, hi = N;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (t[m] < q) lo = m;
    else hi = m;
  }
  const f = (q - t[lo]) / Math.max(1e-9, t[hi] - t[lo]);
  return -Math.PI + ((lo + f) / N) * 2 * Math.PI;
}

/** GLSL twin of the TS evaluation in sampleWater.ts — keep in sync. */
export const GERSTNER_GLSL = /* glsl */ `
#define WAVE_COUNT ${WAVE_COUNT}
uniform vec4 uWaveA[WAVE_COUNT]; // kx, kz, amp, phase
uniform vec4 uWaveB[WAVE_COUNT]; // omega, chop, dirx, dirz
uniform float uWaterTime;

// Displacement of an undisplaced grid point x0 at time t.
vec3 gerstnerDisp(vec2 x0, float t) {
  vec3 d = vec3(0.0);
  for (int i = 0; i < WAVE_COUNT; i++) {
    vec4 A = uWaveA[i]; vec4 B = uWaveB[i];
    float th = A.x * x0.x + A.y * x0.y - B.x * t + A.w;
    float s = sin(th), c = cos(th);
    d.x -= B.y * B.z * A.z * s;
    d.z -= B.y * B.w * A.z * s;
    d.y += A.z * c;
  }
  return d;
}
// Displacement plus analytic partial derivatives dP/dx0, dP/dz0 (for normals + Jacobian).
vec3 gerstnerFull(vec2 x0, float t, float detailFade, out vec3 dPdx, out vec3 dPdz) {
  vec3 d = vec3(0.0);
  dPdx = vec3(1.0, 0.0, 0.0);
  dPdz = vec3(0.0, 0.0, 1.0);
  for (int i = 0; i < WAVE_COUNT; i++) {
    vec4 A = uWaveA[i]; vec4 B = uWaveB[i];
    float k = length(A.xy);
    // shorter waves fade with distance (anti-aliasing); long waves never fade
    float fade = mix(1.0, detailFade, smoothstep(0.08, 1.2, k));
    float amp = A.z * fade;
    float th = A.x * x0.x + A.y * x0.y - B.x * t + A.w;
    float s = sin(th), c = cos(th);
    float q = B.y;
    d.x -= q * B.z * amp * s;
    d.z -= q * B.w * amp * s;
    d.y += amp * c;
    // derivatives
    dPdx.x -= q * B.z * amp * c * A.x;
    dPdx.z -= q * B.w * amp * c * A.x;
    dPdx.y -= amp * s * A.x;
    dPdz.x -= q * B.z * amp * c * A.y;
    dPdz.z -= q * B.w * amp * c * A.y;
    dPdz.y -= amp * s * A.y;
  }
  return d;
}
// Exact height at a WORLD xz position (3-iteration fixed-point inversion), as in sampleWater().
float gerstnerHeightAt(vec2 xz, float t) {
  vec2 x0 = xz;
  for (int it = 0; it < 3; it++) {
    vec3 d = gerstnerDisp(x0, t);
    x0 = xz - d.xz;
  }
  return gerstnerDisp(x0, t).y;
}
`;
