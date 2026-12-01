// Outward-propagating ripple rings from big events — a ring buffer of analytic sources
// (position, start time, amplitude) evaluated identically in GLSL and in sampleWater().

export const MAX_RIPPLES = 12;

export interface RippleSource {
  x: number; z: number; t0: number; amp: number;
  k: number; // wavenumber of the ring
  sigma: number; // packet width (m)
  life: number; // e-folding time (s)
}

const sources: RippleSource[] = [];
export function setRippleSources(list: RippleSource[]): void {
  sources.length = 0;
  for (const s of list) sources.push(s);
  sources.sort((a, b) => a.t0 - b.t0);
}
export function getRippleSources(): readonly RippleSource[] { return sources; }

/** The MAX_RIPPLES most recent sources that have started at time t (deterministic). */
export function activeRipples(t: number, out: RippleSource[]): RippleSource[] {
  out.length = 0;
  for (let i = sources.length - 1; i >= 0 && out.length < MAX_RIPPLES; i--) {
    const s = sources[i];
    if (s.t0 <= t && t - s.t0 < s.life * 5) out.push(s);
  }
  return out;
}

export function rippleSpeed(k: number): number {
  return Math.sqrt(9.81 / Math.max(k, 1e-3)); // deep-water phase speed
}

const tmp: RippleSource[] = [];
export function rippleHeight(x: number, z: number, t: number): number {
  activeRipples(t, tmp);
  let h = 0;
  for (const s of tmp) {
    const age = t - s.t0;
    const r = Math.hypot(x - s.x, z - s.z);
    const c = rippleSpeed(s.k) * 0.5; // group velocity
    const xi = r - c * age;
    const env = Math.exp(-(xi * xi) / (s.sigma * s.sigma)) * Math.exp(-age / s.life) / Math.sqrt(1 + r / 25);
    const rise = Math.min(1, age / 0.6);
    h += s.amp * env * Math.cos(s.k * xi) * rise;
  }
  return h;
}

export const RIPPLE_GLSL = /* glsl */ `
#define MAX_RIPPLES ${MAX_RIPPLES}
uniform vec4 uRippleA[MAX_RIPPLES]; // x, z, t0, amp
uniform vec4 uRippleB[MAX_RIPPLES]; // k, sigma, life, groupSpeed
uniform int uRippleCount;
float rippleHeight(vec2 p, float t) {
  float h = 0.0;
  for (int i = 0; i < MAX_RIPPLES; i++) {
    if (i >= uRippleCount) break;
    vec4 A = uRippleA[i]; vec4 B = uRippleB[i];
    float age = t - A.z;
    float r = length(p - A.xy);
    float xi = r - B.w * age;
    float env = exp(-(xi * xi) / (B.y * B.y)) * exp(-age / B.z) / sqrt(1.0 + r / 25.0);
    h += A.w * env * cos(B.x * xi) * min(1.0, age / 0.6);
  }
  return h;
}
`;
