// Hydrostatic trim/heave solver evaluated from the lofted hull form. Precomputed into tables
// at load: for a flood volume F (with centroid from the compartment fill order) we solve the
// heave h and trim θ so that displaced volume and longitudinal moment balance.
import { BULKHEAD_X, COMPARTMENTS, STEM_X, STERN_X, DECK } from '../titanicSpec';
import { sectionArea } from '../ship/hullForm';

const NX = 140;
const xs: number[] = [];
for (let i = 0; i < NX; i++) xs.push(STERN_X + ((i + 0.5) / NX) * (STEM_X - STERN_X));
const DX = (STEM_X - STERN_X) / NX;

/** Area table A[i][j] at heights y_j for fast integration. */
const YS: number[] = [];
for (let y = -10.6; y <= 22.0; y += 0.4) YS.push(y);
const AREA: Float32Array[] = xs.map((x) => {
  const a = new Float32Array(YS.length);
  for (let j = 0; j < YS.length; j++) a[j] = sectionArea(x, YS[j]);
  return a;
});
function areaAt(i: number, y: number): number {
  const f = (y - YS[0]) / 0.4;
  if (f <= 0) return 0;
  const j = Math.floor(f);
  if (j >= YS.length - 1) return AREA[i][YS.length - 1];
  const t = f - j;
  return AREA[i][j] * (1 - t) + AREA[i][j + 1] * t;
}

/** Displaced volume and moment for heave h (m, +up) and trim θ (rad, +bow down). */
function displaced(h: number, th: number): { V: number; M: number } {
  let V = 0, M = 0;
  const c = Math.cos(th), s = Math.sin(th);
  for (let i = 0; i < NX; i++) {
    // sea level in ship frame at station x: y = (x sinθ - h)/cosθ
    const yw = (xs[i] * s - h) / c;
    const a = areaAt(i, yw);
    V += a * DX;
    M += a * DX * xs[i];
  }
  return { V, M };
}

const base = displaced(0, 0);
export const V0 = base.V;
export const XB0 = base.M / base.V;

/** Compartment capacity (volume up to D deck) and centroid. */
export const COMP: { x0: number; x1: number; cap: number; xc: number }[] = [];
{
  const bx = [STEM_X, ...BULKHEAD_X, STERN_X];
  for (let c = 0; c < COMPARTMENTS; c++) {
    const x0 = bx[c], x1 = bx[c + 1];
    let cap = 0, mom = 0;
    for (let i = 0; i < NX; i++) {
      if (xs[i] <= x0 && xs[i] > x1) {
        const a = areaAt(i, c < 6 ? DECK.B : DECK.D) * 0.86; // permeability; breached spaces flood up to B deck
        cap += a * DX; mom += a * DX * xs[i];
      }
    }
    COMP.push({ x0, x1, cap, xc: cap > 0 ? mom / cap : (x0 + x1) / 2 });
  }
}

/** Fill fractions for a total flood volume F: breached 1–6 fill together, then overflow aft. */
export function fillFractions(F: number, out: number[]): number[] {
  out.length = COMPARTMENTS;
  for (let c = 0; c < COMPARTMENTS; c++) out[c] = 0;
  let rest = F;
  // breached spaces: the forward ones lead (forepeak & hold 1 flood fastest)
  const lead = [6.0, 3.6, 2.2, 1.3, 0.85, 0.5];
  let lo = 0, hi = 1;
  const used = (g: number) => {
    let v = 0;
    for (let c = 0; c < 6; c++) v += Math.min(1, g * lead[c]) * COMP[c].cap;
    return v;
  };
  let total6 = 0;
  for (let c = 0; c < 6; c++) total6 += COMP[c].cap;
  if (rest >= total6) hi = lo = 1 / Math.min(...lead);
  else for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (used(m) < rest) lo = m; else hi = m; }
  const g = (lo + hi) / 2;
  for (let c = 0; c < 6; c++) out[c] = Math.min(1, g * lead[c]);
  rest -= used(g);
  for (let c = 6; c < COMPARTMENTS && rest > 0; c++) {
    const f = Math.min(1, rest / COMP[c].cap);
    out[c] = f;
    rest -= f * COMP[c].cap;
  }
  return out;
}

function floodMoment(F: number): number {
  const fr: number[] = [];
  fillFractions(F, fr);
  let m = 0;
  for (let c = 0; c < COMPARTMENTS; c++) m += fr[c] * COMP[c].cap * COMP[c].xc;
  return m;
}

/** Newton solve of heave & trim for flood volume F. */
export function solvePose(F: number, guess = { h: 0, th: 0 }): { h: number; th: number } {
  let h = guess.h, th = guess.th;
  const Vt = V0 + F;
  const Mt = V0 * XB0 + floodMoment(F);
  for (let it = 0; it < 30; it++) {
    const d = displaced(h, th);
    const r1 = d.V - Vt, r2 = d.M - Mt;
    if (Math.abs(r1) < 1 && Math.abs(r2) < 50) break;
    const eh = 0.01, et = 0.0005;
    const dh = displaced(h + eh, th), dt = displaced(h, th + et);
    const a11 = (dh.V - d.V) / eh, a12 = (dt.V - d.V) / et;
    const a21 = (dh.M - d.M) / eh, a22 = (dt.M - d.M) / et;
    const det = a11 * a22 - a12 * a21;
    if (Math.abs(det) < 1e-9) break;
    let sh = (r1 * a22 - r2 * a12) / det;
    let st = (a11 * r2 - a21 * r1) / det;
    sh = Math.max(-2, Math.min(2, sh));
    st = Math.max(-0.03, Math.min(0.03, st));
    h -= sh; th -= st;
  }
  return { h, th };
}

/** Table F -> (h, θ) at load time. Monotone in F up to the critical point. */
export interface HydroTable { F: number[]; h: number[]; th: number[] }
export function buildHydroTable(maxF: number, steps = 90): HydroTable {
  const F: number[] = [], H: number[] = [], TH: number[] = [];
  let g = { h: 0, th: 0 };
  for (let i = 0; i <= steps; i++) {
    const f = (i / steps) * maxF;
    g = solvePose(f, g);
    F.push(f); H.push(g.h); TH.push(g.th);
  }
  return { F, h: H, th: TH };
}
export function floodForTrim(table: HydroTable, thTarget: number): number {
  for (let i = 1; i < table.F.length; i++) {
    if (table.th[i] >= thTarget) {
      const t = (thTarget - table.th[i - 1]) / Math.max(1e-9, table.th[i] - table.th[i - 1]);
      return table.F[i - 1] + t * (table.F[i] - table.F[i - 1]);
    }
  }
  return table.F[table.F.length - 1];
}
export function poseForFlood(table: HydroTable, F: number): { h: number; th: number } {
  const n = table.F.length;
  const f = Math.max(0, Math.min(1, F / table.F[n - 1])) * (n - 1);
  const i = Math.min(n - 2, Math.floor(f));
  const t = f - i;
  return { h: table.h[i] * (1 - t) + table.h[i + 1] * t, th: table.th[i] * (1 - t) + table.th[i + 1] * t };
}
