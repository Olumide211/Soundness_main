// CPU buoyancy API — exact twin of the GLSL in gerstnerShared/ripples/wakes.
import { WAVE_COUNT, WaveSet, buildWaveSet } from './gerstnerShared';
import { rippleHeight } from './ripples';
import { wakeHeight } from './wakes';
import { seaParamsFor } from './spectrum';

let waves: WaveSet = buildWaveSet(seaParamsFor(0));
let seaState = 0;
export function setSeaState(s: number): WaveSet {
  seaState = s;
  waves = buildWaveSet(seaParamsFor(s));
  return waves;
}
export function getWaves(): WaveSet { return waves; }
export function getSeaState(): number { return seaState; }

export interface WaterSample {
  height: number;
  normal: [number, number, number];
  velocity: [number, number, number];
}

function disp(x0: number, z0: number, t: number, out: Float64Array): void {
  const A = waves.a, B = waves.b;
  let dx = 0, dy = 0, dz = 0;
  for (let i = 0; i < WAVE_COUNT; i++) {
    const i4 = i * 4;
    const th = A[i4] * x0 + A[i4 + 1] * z0 - B[i4] * t + A[i4 + 3];
    const s = Math.sin(th), c = Math.cos(th);
    const amp = A[i4 + 2];
    dx -= B[i4 + 1] * B[i4 + 2] * amp * s;
    dz -= B[i4 + 1] * B[i4 + 3] * amp * s;
    dy += amp * c;
  }
  out[0] = dx; out[1] = dy; out[2] = dz;
}

const d3 = new Float64Array(3);
/** Gerstner-only height at world xz (3-iteration fixed-point inversion). */
export function gerstnerHeight(x: number, z: number, t: number): number {
  let x0 = x, z0 = z;
  for (let it = 0; it < 3; it++) {
    disp(x0, z0, t, d3);
    x0 = x - d3[0];
    z0 = z - d3[2];
  }
  disp(x0, z0, t, d3);
  return d3[1];
}

/** Full surface height used for buoyancy: Gerstner + event ripples + Kelvin wakes. */
export function waterHeight(x: number, z: number, t: number): number {
  return gerstnerHeight(x, z, t) + rippleHeight(x, z, t) + wakeHeight(x, z, t);
}

export function sampleWater(x: number, z: number, t: number): WaterSample {
  const e = 0.25;
  const h = waterHeight(x, z, t);
  const hx = waterHeight(x + e, z, t) - waterHeight(x - e, z, t);
  const hz = waterHeight(x, z + e, t) - waterHeight(x, z - e, t);
  const nx = -hx / (2 * e), nz = -hz / (2 * e);
  const l = Math.hypot(nx, 1, nz);
  const dt = 0.05;
  const vy = (waterHeight(x, z, t + dt) - waterHeight(x, z, t - dt)) / (2 * dt);
  // horizontal orbital velocity of the surface particle (Gerstner)
  let vx = 0, vz = 0;
  {
    let x0 = x, z0 = z;
    for (let it = 0; it < 3; it++) { disp(x0, z0, t, d3); x0 = x - d3[0]; z0 = z - d3[2]; }
    const A = waves.a, B = waves.b;
    for (let i = 0; i < WAVE_COUNT; i++) {
      const i4 = i * 4;
      const th = A[i4] * x0 + A[i4 + 1] * z0 - B[i4] * t + A[i4 + 3];
      const c = Math.cos(th);
      vx += B[i4 + 1] * B[i4 + 2] * A[i4 + 2] * B[i4] * c;
      vz += B[i4 + 1] * B[i4 + 3] * A[i4 + 2] * B[i4] * c;
    }
  }
  return { height: h, normal: [nx / l, 1 / l, nz / l], velocity: [vx, vy, vz] };
}
