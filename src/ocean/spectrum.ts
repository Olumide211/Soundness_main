// JONSWAP spectrum with cos^2s directional spreading + a WNW swell.
import { clamp, lerp } from '../util/rng';

export const G = 9.81;

export interface SeaParams {
  u10: number; // wind speed m/s (2 = flat calm night, 14 = rough)
  fetch: number; // m
  gamma: number;
  spread: number; // s in cos^2s
  windDir: number; // radians, direction waves travel toward (ship frame / world xz)
  swellDir: number;
  swellAmp: number;
  swellPeriod: number;
  choppiness: number; // lambda
  hsTarget: number;
}

/** Wave travel directions in world XZ (world +X = ship heading ~266° true). */
export const WIND_TRAVEL_DIR = Math.atan2(-0.755, -0.656); // wind from NW
export const SWELL_TRAVEL_DIR = Math.atan2(-0.446, -0.895); // swell from WNW

/** Interpolate every sea parameter from the 0..1 sea-state slider. */
export function seaParamsFor(state01: number): SeaParams {
  const s = clamp(state01, 0, 1);
  const u10 = lerp(2.0, 14.0, s);
  return {
    u10,
    fetch: 50000,
    gamma: 3.3,
    spread: lerp(8, 6, s),
    windDir: WIND_TRAVEL_DIR,
    swellDir: SWELL_TRAVEL_DIR,
    swellAmp: lerp(0.3, 0.55, s),
    swellPeriod: 12,
    choppiness: lerp(0.6, 1.3, Math.pow(s, 0.8)),
    hsTarget: lerp(0.22, 3.0, Math.pow(s, 1.35)),
  };
}

export function jonswapPeakOmega(p: SeaParams): number {
  return 22 * Math.pow((G * G) / (p.u10 * p.fetch), 1 / 3);
}

/** JONSWAP S(omega) (m^2 s), unscaled. */
export function jonswap(omega: number, p: SeaParams): number {
  if (omega <= 1e-4) return 0;
  const alpha = 0.076 * Math.pow((p.u10 * p.u10) / (p.fetch * G), 0.22);
  const wp = jonswapPeakOmega(p);
  const sigma = omega <= wp ? 0.07 : 0.09;
  const r = Math.exp(-((omega - wp) * (omega - wp)) / (2 * sigma * sigma * wp * wp));
  return ((alpha * G * G) / Math.pow(omega, 5)) * Math.exp(-1.25 * Math.pow(wp / omega, 4)) * Math.pow(p.gamma, r);
}

/** Normalised cos^2s spreading for angle difference d. */
export function spreading(d: number, s: number): number {
  const c = Math.cos(d / 2);
  // normalisation: Γ(s+1)^2 / (2π Γ(2s+1)) approximated numerically once per s
  return Math.pow(Math.abs(c), 2 * s) * spreadNorm(s);
}
const normCache = new Map<number, number>();
function spreadNorm(s: number): number {
  const key = Math.round(s * 100) / 100;
  let n = normCache.get(key);
  if (n === undefined) {
    let acc = 0;
    const N = 720;
    for (let i = 0; i < N; i++) {
      const d = -Math.PI + ((i + 0.5) / N) * 2 * Math.PI;
      acc += Math.pow(Math.abs(Math.cos(d / 2)), 2 * key) * ((2 * Math.PI) / N);
    }
    n = 1 / acc;
    normCache.set(key, n);
  }
  return n;
}

/** Scale so the significant height of the wind-sea matches the target curve. */
export function energyScale(p: SeaParams): number {
  let m0 = 0;
  const wp = jonswapPeakOmega(p);
  const N = 400;
  const w0 = wp * 0.3, w1 = wp * 8;
  for (let i = 0; i < N; i++) {
    const w = w0 + ((i + 0.5) / N) * (w1 - w0);
    m0 += jonswap(w, p) * ((w1 - w0) / N);
  }
  const hs = 4 * Math.sqrt(m0);
  return (p.hsTarget * p.hsTarget) / Math.max(1e-9, hs * hs);
}
