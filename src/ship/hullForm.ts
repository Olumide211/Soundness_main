// Analytic hull form: half-breadth b(x, y) built from planform curves, a flat keel
// with deadrise, a superelliptic bilge and a flared side. Stations are sampled from it
// and lofted (see hullLoft.ts); hydrostatics and the water mask use it directly.
import {
  AFT_PERP_X, BOAT_DECK_AFT_X, B_DECK_AFT_X, B_DECK_FWD_X, DECK, FORECASTLE_AFT_X, HALF_BEAM, KEEL_Y,
  POOP_FWD_X, STEM_X, STERN_X, sheer,
} from '../titanicSpec';
import { clamp, smoothstep, lerp } from '../util/rng';

export const MID_FWD_X = 62; // forward end of parallel midbody
export const MID_AFT_X = -58; // aft end of parallel midbody
export const PROP_POST_X = -119.0; // propeller post (fwd edge of aperture)
export const COUNTER_START_X = AFT_PERP_X; // rudder post: counter overhang aft of this
export const KNUCKLE_Y = 1.6; // counter knuckle height at the rudder post
export const ELLIPSE_X0 = -110; // start of elliptical counter planform

const u = (x: number) => clamp((x - MID_FWD_X) / (STEM_X - MID_FWD_X), 0, 1);
const v = (x: number) => clamp((MID_AFT_X - x) / (MID_AFT_X - AFT_PERP_X), 0, 1);

/** Stem rounding (cutwater radius ~0.15 m) applied to a half-breadth near the stem. */
function stemRound(x: number, b: number): number {
  const d = STEM_X - x;
  if (d <= 0) return 0;
  const r = 0.15;
  const c = d < r ? Math.sqrt(Math.max(0, r * r - (r - d) * (r - d))) : r * Math.pow(Math.max(0, 1 - (d - r) / 0.6), 2);
  return Math.max(b, c);
}

/** Planform at the waterline. */
export function Bwl(x: number): number {
  if (x > MID_FWD_X) return stemRound(x, HALF_BEAM * (1 - Math.pow(u(x), 1.8)));
  if (x < MID_AFT_X) {
    return HALF_BEAM * (1 - 0.93 * Math.pow(v(x), 1.9));
  }
  return HALF_BEAM;
}
/** Planform at the bilge level (y ~ -7) — finer ends. */
function Bbilge(x: number): number {
  if (x > MID_FWD_X) return stemRound(x, HALF_BEAM * (1 - Math.pow(u(x), 1.3)));
  if (x < MID_AFT_X) {
    return Math.max(0.35, HALF_BEAM * (1 - Math.pow(v(x), 1.15)));
  }
  return HALF_BEAM;
}
/** Deck-level planform (with flare forward, elliptical counter aft). */
export function Bdeck(x: number): number {
  if (x > MID_FWD_X) return stemRound(x, HALF_BEAM * Math.min(1, (1 - Math.pow(u(x), 2.5)) * 1.0));
  if (x < MID_AFT_X) return counterPlan(x);
  return HALF_BEAM;
}
/** Elliptical counter-stern planform (deck level), also the run above the knuckle. */
export function counterPlan(x: number): number {
  const vv = v(x);
  const run = HALF_BEAM * (1 - 0.1 * Math.pow(vv, 2));
  if (x >= ELLIPSE_X0) return run;
  const bAt = HALF_BEAM * (1 - 0.1 * Math.pow(v(ELLIPSE_X0), 2));
  const t = (ELLIPSE_X0 - x) / (ELLIPSE_X0 - STERN_X);
  return bAt * Math.sqrt(Math.max(0, 1 - t * t));
}

/** Centreline bottom of the hull (keel, propeller aperture and counter underside). */
export function yBottom(x: number): number {
  if (x >= PROP_POST_X) return KEEL_Y;
  if (x > PROP_POST_X - 0.6) return lerp(KEEL_Y, -2.6, smoothstep(PROP_POST_X, PROP_POST_X - 0.6, x));
  if (x >= AFT_PERP_X) return lerp(-2.6, -0.6, (PROP_POST_X - x) / (PROP_POST_X - AFT_PERP_X));
  // counter underside: elliptical rise to the top of the stern
  const d = clamp((AFT_PERP_X - x) / (AFT_PERP_X - STERN_X), 0, 1);
  const top = yTopHull(x) - 0.01;
  const base = -0.6 + 2.2 * smoothstep(0, 0.12, d);
  return lerp(base, top, 1 - Math.sqrt(Math.max(0, 1 - Math.pow(d, 2.4))));
}

/** Top of the lower hull band (C deck + bulwark), continuous bow to stern. */
export function yTopLower(x: number): number {
  return DECK.C + sheer(x) + 1.2;
}
/** Top of the shell plating (black hull top) — steps up at forecastle, midbody, poop. */
export function yTopHull(x: number): number {
  const fc = DECK.B + sheer(x) + 1.2;
  const mid = DECK.A - 0.18 + sheer(x);
  const low = yTopLower(x);
  if (x >= FORECASTLE_AFT_X) return fc;
  if (x <= POOP_FWD_X) return fc;
  if (x <= B_DECK_FWD_X && x >= B_DECK_AFT_X) return mid;
  return low;
}
/** Ranges (x0 > x1) of raised hull plating bands above yTopLower. */
export const UPPER_BANDS: { x0: number; x1: number; name: string }[] = [
  { x0: STEM_X, x1: FORECASTLE_AFT_X, name: 'forecastle' },
  { x0: B_DECK_FWD_X, x1: B_DECK_AFT_X, name: 'midbody' },
  { x0: POOP_FWD_X, x1: STERN_X, name: 'poop' },
];
void BOAT_DECK_AFT_X;

/** Side envelope half-breadth at height y (before bilge rounding). */
export function Benv(x: number, y: number): number {
  const bb = Bbilge(x), bw = Bwl(x), bd = Bdeck(x);
  const yTop = yTopHull(x);
  if (x < AFT_PERP_X) {
    return counterPlan(x) * (0.92 + 0.08 * smoothstep(yBottom(x), yTop, y));
  }
  if (y <= 0) {
    const t = smoothstep(-7.5, 0, y);
    let b = lerp(bb, bw, t);
    // Run aft of the prop post: narrow deadwood below the knuckle
    if (x < MID_AFT_X) {
      const cp = counterPlan(x);
      const kn = smoothstep(KNUCKLE_Y - 3.2, KNUCKLE_Y + 0.8, y);
      b = lerp(b, Math.max(b, cp * 0.8), kn * smoothstep(-95, -122, x));
    }
    return b;
  }
  const t = smoothstep(0, Math.max(1, yTop), y);
  let b = lerp(bw, bd, Math.pow(t, 0.8));
  if (x < MID_AFT_X) {
    const cp = counterPlan(x);
    const kn = smoothstep(KNUCKLE_Y - 3.2, KNUCKLE_Y + 0.8, y);
    b = lerp(b, Math.max(b, cp), kn * smoothstep(-95, -122, x));
  }
  return b;
}

/** End factor: 0 in the midbody, 1 at the stem / stern. */
function endFactor(x: number): number {
  return Math.max(smoothstep(0.0, 0.85, u(x)), smoothstep(0.0, 0.9, v(x)));
}

export interface SectionParams { yk: number; dr: number; w: number; rv: number; p: number }
export function sectionParams(x: number): SectionParams {
  const e = endFactor(x);
  const yk = yBottom(x);
  if (x < AFT_PERP_X) {
    return { yk, dr: 0.05, w: 1.6, rv: 1.4, p: 2.2 };
  }
  const fwd = x > 0;
  const bBot = Benv(x, yk + 2);
  return {
    yk,
    dr: lerp(1.0, 0.25, e),
    w: lerp(2.0, Math.max(2.0, bBot * 0.98), e),
    rv: lerp(2.0, fwd ? 8.5 : 8.0, e),
    p: lerp(2.0, fwd ? 1.45 : 1.9, e),
  };
}

/** Half-breadth of the hull at ship-frame (x, y). 0 outside the hull. */
export function halfBreadth(x: number, y: number): number {
  if (x > STEM_X || x < STERN_X) return 0;
  const sp = sectionParams(x);
  if (y < sp.yk) return 0;
  const yTop = yTopHull(x);
  if (y > yTop + 1e-6) return 0;
  const be = Benv(x, y);
  const w = Math.min(sp.w, be);
  const yc = sp.yk + sp.dr;
  if (y < yc) {
    return sp.dr > 1e-4 ? ((y - sp.yk) / sp.dr) * (be - w) : be - w;
  }
  const eta = (y - yc) / sp.rv;
  if (eta < 1) {
    const s = Math.pow(1 - Math.pow(1 - eta, sp.p), 1 / sp.p);
    return be - w + w * s;
  }
  return be;
}

/** Sample one station's half-section as a polyline from the keel centreline to yTop. */
export function sectionPolyline(x: number, yTop: number, yStart?: number, samples = 220): [number, number][] {
  const sp = sectionParams(x);
  const y0 = yStart ?? sp.yk;
  const pts: [number, number][] = [];
  if (yStart === undefined) pts.push([0, y0]);
  for (let i = 0; i <= samples; i++) {
    // cluster samples near the bottom / bilge
    const s = i / samples;
    const yy = y0 + (yTop - y0) * (yStart === undefined ? Math.pow(s, 1.6) : s);
    const b = halfBreadth(x, Math.min(yy, yTopHull(x)));
    if (yStart === undefined && i === 0) continue;
    pts.push([Math.max(b, 0), yy]);
  }
  return pts;
}

/** Resample a polyline to n+1 points by arc length; returns points and cumulative length. */
export function resample(pts: [number, number][], n: number): { p: [number, number][]; len: number } {
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const L = cum[cum.length - 1];
  const out: [number, number][] = [];
  let j = 0;
  for (let k = 0; k <= n; k++) {
    const target = (k / n) * L;
    while (j < cum.length - 2 && cum[j + 1] < target) j++;
    const seg = cum[j + 1] - cum[j];
    const t = seg > 1e-9 ? (target - cum[j]) / seg : 0;
    out.push([lerp(pts[j][0], pts[j + 1][0], t), lerp(pts[j][1], pts[j + 1][1], t)]);
  }
  return { p: out, len: L };
}

/** Sectional area below height yw (both sides). */
export function sectionArea(x: number, yw: number): number {
  const sp = sectionParams(x);
  const top = Math.min(yw, yTopHull(x));
  if (top <= sp.yk) return 0;
  const N = 24;
  let a = 0;
  const h = (top - sp.yk) / N;
  for (let i = 0; i < N; i++) a += halfBreadth(x, sp.yk + (i + 0.5) * h);
  return 2 * a * h;
}
