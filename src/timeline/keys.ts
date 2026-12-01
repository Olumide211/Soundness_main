// Deterministic keyframes: ship pose (smooth splines driven by the hydrostatic model),
// breakup, electrical state, rockets and event markers. Everything is a pure function of time.
import { BREAK_ANGLE, BREAK_X, KEEL_Y, BOATS, BOAT_DECK_FWD_X, deckY } from '../titanicSpec';
import { DEG, clamp, hash1, smoothstep, lerp } from '../util/rng';
import { parseClock as P, shipSecondsAt, timelineAt } from './shipTime';
import { HydroTable, buildHydroTable, floodForTrim, poseForFlood, COMP, fillFractions } from './hydrostatics';
import { COMPARTMENTS } from '../titanicSpec';

/** Monotone (Fritsch–Carlson) cubic through (x,y) knots. */
export class MonoSpline {
  private m: number[] = [];
  constructor(public xs: number[], public ys: number[]) {
    const n = xs.length;
    const d: number[] = [];
    for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
    this.m = new Array(n).fill(0);
    this.m[0] = d[0];
    this.m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) this.m[i] = 0;
      else {
        const w1 = 2 * (xs[i + 1] - xs[i]) + (xs[i] - xs[i - 1]);
        const w2 = (xs[i + 1] - xs[i]) + 2 * (xs[i] - xs[i - 1]);
        this.m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
      }
    }
  }
  at(x: number): number {
    const { xs, ys, m } = this;
    const n = xs.length;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const md = (lo + hi) >> 1; if (xs[md] <= x) lo = md; else hi = md; }
    const h = xs[hi] - xs[lo];
    const s = (x - xs[lo]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * ys[lo] + (s3 - 2 * s2 + s) * h * m[lo] + (-2 * s3 + 3 * s2) * ys[hi] + (s3 - s2) * h * m[hi];
  }
}
/** Smooth (Catmull-Rom style, non-monotone) cubic Hermite for angles that rise and fall. */
export class SmoothSpline {
  constructor(public xs: number[], public ys: number[]) {}
  at(x: number): number {
    const { xs, ys } = this;
    const n = xs.length;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const slope = (k: number) => {
      if (k <= 0 || k >= n - 1) return 0; // ease in/out at the ends
      return (ys[k + 1] - ys[k - 1]) / (xs[k + 1] - xs[k - 1]);
    };
    const h = xs[i + 1] - xs[i];
    const s = (x - xs[i]) / h, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * ys[i] + (s3 - 2 * s2 + s) * h * slope(i) + (-2 * s3 + 3 * s2) * ys[i + 1] + (s3 - s2) * h * slope(i + 1);
  }
}

// ---------------- event times (ship seconds) ----------------
export const EV = {
  iceberg: P('23:40'),
  steam: P('00:05'),
  firstBoat: P('00:45'),
  firstRocket: P('00:45'),
  lastBoat: P('02:05'),
  bridgeUnder: P('02:15'),
  funnelCollapse: P('02:17'),
  blackout: P('02:18'),
  breakup: P('02:18:05'),
  hingeRelease: P('02:18:11'),
  sternFallBack: P('02:18:30'),
  sternVertical: P('02:19'),
  plunge: P('02:19:45'),
  sternGone: P('02:20:08'),
  end: P('02:30'),
};
export const ROCKET_TIMES = ['00:45', '00:52', '00:59', '01:06', '01:13', '01:21', '01:30', '01:40'].map(P);

export const MARKERS: { name: string; S: number }[] = [
  { name: 'Iceberg', S: EV.iceberg },
  { name: 'Steam', S: EV.steam },
  { name: 'First boat', S: EV.firstBoat },
  { name: 'Rockets', S: EV.firstRocket + 1 },
  { name: 'Last boat', S: EV.lastBoat },
  { name: 'Bridge under', S: EV.bridgeUnder },
  { name: 'Funnel collapse', S: EV.funnelCollapse },
  { name: 'Blackout', S: EV.blackout },
  { name: 'Breakup', S: EV.breakup },
  { name: 'Final plunge', S: EV.plunge },
];

// ---------------- hydrostatics-driven pose until 02:15, authored finale after -----------
let hydro: HydroTable;
let floodSpline: MonoSpline;
let trimSpline: SmoothSpline;
let heaveSpline: SmoothSpline;
let listSpline: SmoothSpline;

const TRIM_KEYS: [number, number][] = [
  [P('23:40'), 0.0], [P('00:05'), 0.35], [P('00:45'), 2.0], [P('01:20'), 3.4], [P('01:40'), 5.0], [P('02:05'), 9.0], [P('02:15'), 11.5],
];
export let hydroInfo = { maxTrimDeg: 0, F_at_0215: 0, h_at_0215: 0, heaveCalib: 1 };
let heaveCalib = 1;

export function initKeys(): void {
  hydro = buildHydroTable(60000, 120);
  const fs: number[] = [], ss: number[] = [];
  {
    const raw = poseForFlood(hydro, floodForTrim(hydro, 11.5 * DEG));
    heaveCalib = (BOAT_DECK_FWD_X * Math.sin(raw.th) - deckY('boat', BOAT_DECK_FWD_X) * Math.cos(raw.th)) / raw.h;
  }
  for (const [s, deg] of TRIM_KEYS) { ss.push(s); fs.push(deg <= 0 ? 0 : floodForTrim(hydro, deg * DEG)); }
  floodSpline = new MonoSpline(ss, fs);
  // sample the hydro-driven pose densely, then continue with the authored finale keys
  const tx: number[] = [], ty: number[] = [], hy: number[] = [];
  for (let s = 0; s <= P('02:15'); s += 300) {
    const p = poseForFlood(hydro, floodSpline.at(s));
    tx.push(s); ty.push(p.th / DEG); hy.push(p.h * heaveCalib);
  }
  const p215raw = poseForFlood(hydro, floodSpline.at(P('02:15')));
  // Calibrate the hydrostatic sinkage so the navigating bridge reaches the sea at 02:15
  // (the solver's trim-vs-time is kept; its bodily sinkage is scaled by one constant).
  const bx = BOAT_DECK_FWD_X, by = deckY('boat', BOAT_DECK_FWD_X);
  const hTarget = bx * Math.sin(p215raw.th) - by * Math.cos(p215raw.th);
  heaveCalib = hTarget / p215raw.h;
  const p215 = { h: p215raw.h * heaveCalib, th: p215raw.th };
  hydroInfo = { maxTrimDeg: hydro.th[hydro.th.length - 1] / DEG, F_at_0215: floodSpline.at(P('02:15')), h_at_0215: p215.h, heaveCalib };
  if (tx[tx.length - 1] !== P('02:15')) { tx.push(P('02:15')); ty.push(p215.th / DEG); hy.push(p215.h); }
  // Finale (authored, physically plausible): stern rises, break at BREAK_ANGLE.
  const fin: [string, number, number][] = [
    ['02:16:00', 13.2, p215.h - 1.6],
    ['02:17:00', 15.5, p215.h - 3.4],
    ['02:17:40', 20.0, p215.h - 6.4],
    ['02:18:05', BREAK_ANGLE, p215.h - 10.2],
  ];
  for (const [c, d, h] of fin) { tx.push(P(c)); ty.push(d); hy.push(h); }
  trimSpline = new SmoothSpline(tx, ty);
  heaveSpline = new SmoothSpline(tx, hy);
  listSpline = new SmoothSpline(
    [P('23:40'), P('00:45'), P('01:40'), P('02:05'), P('02:15'), P('02:18:05')],
    [0, -0.3, -2.0, -2.6, -1.5, -0.8],
  );
  buildBreakupSplines();
}

export function glideX(S: number): number {
  // 22.5 kn coasting to a stop after the strike
  const v0 = 11.6, tau = 115;
  if (S < 0) return v0 * S; // steaming at 22.5 kn before the strike
  return v0 * tau * (1 - Math.exp(-S / tau));
}

export interface Pose { x: number; y: number; z: number; pitch: number; roll: number; yaw: number; refX: number; refY: number }
// pose: world = T(x,y,z) * Ry(yaw) * Rz(-pitch) * Rx(roll) * T(-refX, -refY, 0) * p_ship

export function intactPose(S: number): Pose {
  const s = Math.min(S, EV.breakup);
  let pitch = trimSpline.at(s) * DEG;
  let roll = listSpline.at(s) * DEG;
  let y = heaveSpline.at(s);
  if (S > EV.breakup) {
    // keep accelerating slightly (used only for the hinge reference)
    const d = S - EV.breakup;
    pitch += d * 0.5 * DEG;
    y -= d * 0.25;
  }
  // collision shudder (deterministic, decays in ~12 s of ship time)
  if (S >= 0 && S < 14) {
    const k = Math.exp(-S / 3.5) * smoothstep(0, 0.3, S);
    pitch += k * 0.0012 * Math.sin(S * 23.0);
    roll += k * 0.0025 * Math.sin(S * 31.0 + 1.3);
    y += k * 0.05 * Math.sin(S * 17.0);
  }
  return { x: glideX(S), y, z: 0, pitch, roll, yaw: 0, refX: 0, refY: 0 };
}

// --------------- breakup: hinge, then independent bow and stern -----------------
let sternRef: { S: number[]; x: SmoothSpline; y: SmoothSpline; pitch: SmoothSpline; roll: SmoothSpline } | null = null;
let bowRef: { x: SmoothSpline; y: SmoothSpline; pitch: SmoothSpline } | null = null;
export const STERN_REF_X = -80; // reference point of the stern section (ship frame)
export const BOW_REF_X = 40;

/** Relative hinge opening angle (rad) about the keel at the break. */
export function hingeAngle(S: number): number {
  const d = S - EV.breakup;
  if (d <= 0) return 0;
  return smoothstep(0, EV.hingeRelease - EV.breakup, d) * 9 * DEG;
}

function worldOfShipPoint(p: Pose, sx: number, sy: number): [number, number] {
  // (ignores roll/yaw — used for continuity of pitch-plane motion)
  const lx = sx - p.refX, ly = sy - p.refY;
  const c = Math.cos(-p.pitch), s = Math.sin(-p.pitch);
  return [p.x + lx * c - ly * s, p.y + lx * s + ly * c];
}

function hingedStern(S: number): Pose {
  const b = intactPose(S);
  const a = hingeAngle(S);
  // stern rotates relative to bow about the keel point at the break (top opens)
  const pitch = b.pitch - a;
  const [hx, hy] = worldOfShipPoint(b, BREAK_X, KEEL_Y);
  // place ref so the hinge point stays fixed
  const c = Math.cos(-pitch), s = Math.sin(-pitch);
  const lx = BREAK_X - STERN_REF_X, ly = KEEL_Y;
  return { x: hx - (lx * c - ly * s), y: hy - (lx * s + ly * c), z: 0, pitch, roll: b.roll, yaw: 0, refX: STERN_REF_X, refY: 0 };
}
function hingedBow(S: number): Pose {
  const b = intactPose(S);
  const [wx, wy] = worldOfShipPoint(b, BOW_REF_X, 0);
  return { x: wx, y: wy, z: 0, pitch: b.pitch, roll: b.roll, yaw: 0, refX: BOW_REF_X, refY: 0 };
}

function buildBreakupSplines(): void {
  const R = EV.hingeRelease;
  const s0 = hingedStern(R), s1 = hingedStern(R - 2);
  const b0 = hingedBow(R), b1 = hingedBow(R - 2);
  const S = [R - 2, R, P('02:18:20'), EV.sternFallBack, P('02:18:42'), P('02:18:52'), EV.sternVertical, P('02:19:15'), P('02:19:35'), P('02:19:42'), P('02:19:55'), EV.sternGone, EV.sternGone + 60];
  const deg = (d: number) => d * DEG;
  sternRef = {
    S,
    x: new SmoothSpline(S, [s1.x, s0.x, s0.x - 6, s0.x - 9, s0.x - 10, s0.x - 10, s0.x - 9, s0.x - 9, s0.x - 9, s0.x - 9, s0.x - 9, s0.x - 9, s0.x - 9]),
    // reference point (x = -80, load waterline) height: falls back, settles, rises vertical, plunges
    y: new SmoothSpline(S, [s1.y, s0.y, s0.y * 0.45, -2.5, -3.5, -4.5, -8, -10, -11.5, -13, -42, -100, -175]),
    pitch: new SmoothSpline(S, [s1.pitch, s0.pitch, deg(19), deg(10), deg(24), deg(55), deg(86), deg(88.5), deg(89), deg(89.3), deg(89.8), deg(90), deg(90)]),
    roll: new SmoothSpline(S, [s1.roll, s0.roll, 0, deg(-2), deg(-4), deg(-10), deg(-25), deg(-80), deg(-130), deg(-134), deg(-138), deg(-140), deg(-140)]),
  };
  const B = [R - 2, R, P('02:18:20'), P('02:18:35'), P('02:18:55'), P('02:19:30')];
  bowRef = {
    x: new SmoothSpline(B, [b1.x, b0.x, b0.x + 10, b0.x + 22, b0.x + 40, b0.x + 70]),
    y: new SmoothSpline(B, [b1.y, b0.y, b0.y - 14, b0.y - 40, b0.y - 95, b0.y - 230]),
    pitch: new SmoothSpline(B, [b1.pitch, b0.pitch, deg(42), deg(55), deg(62), deg(66)]),
  };
}

export function bowPose(S: number): Pose {
  if (S <= EV.breakup) return intactPose(S);
  if (S <= EV.hingeRelease) return hingedBow(S);
  const b = bowRef!;
  const roll = listSpline.at(EV.breakup) * DEG;
  return { x: b.x.at(S), y: b.y.at(S), z: 0, pitch: b.pitch.at(S), roll, yaw: 0, refX: BOW_REF_X, refY: 0 };
}
export function sternPose(S: number): Pose {
  if (S <= EV.breakup) return intactPose(S);
  if (S <= EV.hingeRelease) return hingedStern(S);
  const s = sternRef!;
  return { x: s.x.at(S), y: s.y.at(S), z: 0, pitch: s.pitch.at(S), roll: s.roll.at(S), yaw: 0, refX: STERN_REF_X, refY: 0 };
}
export function trimDeg(S: number): number { return trimSpline.at(Math.min(S, EV.breakup)) + (S > EV.breakup ? (S - EV.breakup) * 0.5 : 0); }

// ---------------- flooding: compartment levels (ship frame) --------------------
const ffr: number[] = [];
/** Interior flood level (ship-frame y at the compartment centroid) for each compartment. */
export function compartmentLevels(S: number, out: Float32Array): Float32Array {
  const F = S < P('02:15') ? floodSpline.at(S) : floodSpline.at(P('02:15')) * (1 + (S - P('02:15')) / 150);
  fillFractions(F, ffr);
  for (let c = 0; c < COMPARTMENTS; c++) {
    const f = ffr[c];
    // volume vs height is close to linear above the bilge; map fill fraction to height
    let y = -10.54 + f * (6.1 + 10.54);
    if (f <= 0) y = -12;
    if (S > EV.breakup) y = 40; // after the break every space is open to the sea
    out[c] = y;
  }
  return out;
}
export { COMP };

// ---------------- electrical state -------------------------------------------
/** Returns [intensity, warmth(0 = 2700K .. 1 = deep orange-red)] for the ship's lighting. */
export function electrical(S: number, salt = 0): [number, number] {
  if (S < EV.funnelCollapse) return [1, 0];
  if (S < EV.blackout) {
    const p = (S - EV.funnelCollapse) / (EV.blackout - EV.funnelCollapse);
    const n = hash1(Math.floor(S * 12), 77 + salt);
    const flick = p > 0.35 ? (n < p * 0.35 ? 0.25 + 0.5 * n : 1) : 1;
    return [lerp(1, 0.45, smoothstep(0, 1, p)) * flick, smoothstep(0, 1, p)];
  }
  // blackout: a few emergency lamps flicker for 2–3 s
  const d = S - EV.blackout;
  if (d < 2.6) {
    const n = hash1(Math.floor(S * 15), 91 + salt);
    return [n > 0.55 ? 0.22 * (1 - d / 2.6) : 0.0, 1];
  }
  return [0, 1];
}

// ---------------- rockets ------------------------------------------------------
export const ROCKET_CLIMB = 2.3; // timeline seconds
export const ROCKET_BURST_LIFE = 4.2;
export function rocketTimelineTimes(): number[] { return ROCKET_TIMES.map((s) => timelineAt(s)); }

// ---------------- boats lowering ----------------------------------------------
export const BOAT_LOWER_DURATION = 300; // ship seconds from swing-out to waterborne
export function boatLowerTime(id: string): number | null {
  const b = BOATS.find((q) => q.id === id)!;
  return b.lowered ? P(b.lowered) - BOAT_LOWER_DURATION * 0.75 : null;
}
export const clampS = (S: number) => clamp(S, -10, EV.end + 100);
export { shipSecondsAt, timelineAt };
