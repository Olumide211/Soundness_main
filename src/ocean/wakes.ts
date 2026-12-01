// Analytic Kelvin wakes behind each rowing lifeboat (19.47° half-angle V with transverse
// and divergent waves), evaluated identically in the ocean vertex shader and sampleWater().

export const MAX_WAKES = 20;
export const KELVIN_HALF_ANGLE = 19.47 * Math.PI / 180;

export interface WakeEmitter { x: number; z: number; dx: number; dz: number; speed: number; amp: number; s?: number }
export type WakeProvider = (t: number, out: WakeEmitter[]) => void;

let provider: WakeProvider = (_t, out) => { out.length = 0; };
export function setWakeProvider(p: WakeProvider): void { provider = p; }
export function wakeEmitters(t: number, out: WakeEmitter[]): WakeEmitter[] { provider(t, out); return out; }

const TAN = Math.tan(KELVIN_HALF_ANGLE);
const tmp: WakeEmitter[] = [];

export function kelvin(xi: number, eta: number, speed: number, amp: number): number {
  if (xi <= 0.2 || xi > 45) return 0;
  const k0 = 9.81 / Math.max(speed * speed, 0.05);
  const w = xi * TAN;
  const q = Math.abs(eta) / w;
  if (q > 1.15) return 0;
  const edge = 1 - smooth(0.82, 1.15, q);
  const decay = amp / Math.sqrt(1 + xi * 0.6);
  // transverse waves (inside the wedge) + divergent waves (cusp lines near the edge)
  const trans = Math.cos(k0 * xi) * (1 - q * q) * 0.55;
  const div = Math.cos(k0 * 0.62 * (xi + (eta * eta) / Math.max(xi, 0.5)) ) * Math.exp(-((q - 0.92) * (q - 0.92)) / 0.03);
  return decay * edge * (trans + div);
}
function smooth(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function wakeHeight(x: number, z: number, t: number): number {
  wakeEmitters(t, tmp);
  let h = 0;
  for (const e of tmp) {
    if (e.speed < 0.05) continue;
    const rx = x - e.x, rz = z - e.z;
    const xi = -(rx * e.dx + rz * e.dz); // distance behind the boat
    if (xi <= 0.2 || xi > 45) continue;
    const eta = rx * -e.dz + rz * e.dx;
    h += kelvin(xi, eta, e.speed, e.amp);
  }
  return h;
}

export const WAKE_GLSL = /* glsl */ `
#define MAX_WAKES ${MAX_WAKES}
uniform vec4 uWakeA[MAX_WAKES]; // x, z, dx, dz
uniform vec4 uWakeB[MAX_WAKES]; // speed, amp, distance rowed, -
uniform int uWakeCount;
float kelvinW(float xi, float eta, float speed, float amp) {
  if (xi <= 0.2 || xi > 45.0) return 0.0;
  float k0 = 9.81 / max(speed * speed, 0.05);
  float w = xi * ${TAN.toFixed(8)};
  float q = abs(eta) / w;
  if (q > 1.15) return 0.0;
  float edge = 1.0 - smoothstep(0.82, 1.15, q);
  float decay = amp / sqrt(1.0 + xi * 0.6);
  float trans = cos(k0 * xi) * (1.0 - q * q) * 0.55;
  float dv = cos(k0 * 0.62 * (xi + (eta * eta) / max(xi, 0.5))) * exp(-((q - 0.92) * (q - 0.92)) / 0.03);
  return decay * edge * (trans + dv);
}
float wakeHeight(vec2 p) {
  float h = 0.0;
  for (int i = 0; i < MAX_WAKES; i++) {
    if (i >= uWakeCount) break;
    vec4 A = uWakeA[i]; vec4 B = uWakeB[i];
    if (B.x < 0.05) continue;
    vec2 r = p - A.xy;
    float xi = -(r.x * A.z + r.y * A.w);
    float eta = r.x * -A.w + r.y * A.z;
    h += kelvinW(xi, eta, B.x, B.y);
  }
  return h;
}
// wake foam intensity (turbulent centre line + divergent cusp lines)
float wakeFoam(vec2 p) {
  float f = 0.0;
  for (int i = 0; i < MAX_WAKES; i++) {
    if (i >= uWakeCount) break;
    vec4 A = uWakeA[i]; vec4 B = uWakeB[i];
    if (B.x < 0.05) continue;
    vec2 r = p - A.xy;
    float xi = -(r.x * A.z + r.y * A.w);
    if (xi < -2.0 || xi > 40.0) continue;
    float eta = r.x * -A.w + r.y * A.z;
    float width = 0.9 + xi * 0.06;
    float centre = exp(-eta * eta / (width * width)) * exp(-max(xi, 0.0) / 14.0) * smoothstep(-2.0, 0.5, xi);
    float q = abs(eta) / max(xi * ${TAN.toFixed(6)}, 0.3);
    float cusp = exp(-((q - 0.95) * (q - 0.95)) / 0.01) * exp(-xi / 10.0) * step(0.3, xi);
    f += (centre * 0.8 + cusp * 0.35) * clamp(B.x / 1.2, 0.0, 1.5);
    // oar-stroke swirls: a pair of eddies left where each blade exits, one per stroke
    float strokeLen = max(B.x * 2.8, 0.5);
    float ph = fract((B.z - xi + 1.5) / strokeLen); // eddies stay put in the water as the boat moves on
    float side = abs(abs(eta) - 2.4);
    float swirl = exp(-side * side / 0.35) * exp(-pow((ph - 0.5) * strokeLen, 2.0) / 0.5) * exp(-max(xi, 0.0) / 9.0) * step(-1.0, xi);
    f += swirl * clamp(B.x / 1.0, 0.0, 1.0) * 0.9;
  }
  return f;
}
`;
