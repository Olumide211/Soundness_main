import * as THREE from "three";
import { simulateChain, TItem, TResult, contactAngle } from "./toppler";
import { FPS, TOTAL_FRAMES, mulberry32, SEED } from "./util";

export const DOM_H = 0.5;
export const DOM_W = 0.25;
export const DOM_T = 0.08;
export const N_A = 44;
export const N_B = 27;
export const N_M = 22;
export const N_DOMINOES = N_A + 2 * N_B + N_M; // 120

export interface DominoPlacement {
  index: number;
  pos: THREE.Vector3; // centre of base footprint
  yaw: number; // rotation.y so that local +Z = forward
  fwd: THREE.Vector3;
  color: string;
  pips: [number, number];
  segment: "A" | "L" | "R" | "M";
}

// S-curve centreline in XZ (y = 0). The chain travels from +z towards -z
// and ends heading straight to -z at (0, -10).
const CTRL: [number, number][] = [
  [-4.0, 12.6],
  [-1.7, 10.9],
  [2.1, 9.6],
  [4.35, 7.1],
  [4.15, 3.9],
  [1.6, 1.25],
  [-1.4, -0.9],
  [-4.05, -3.05],
  [-4.35, -6.0],
  [-2.5, -8.25],
  [-0.6, -9.3],
  [0, -9.75],
  [0, -10.0],
];

export const centerline = new THREE.CatmullRomCurve3(
  CTRL.map(([x, z]) => new THREE.Vector3(x, 0, z)),
  false,
  "centripetal",
);
centerline.arcLengthDivisions = 4000;
const L = centerline.getLength();
export const DOM_SPACING = L / (N_A - 1 + 27.5 + N_M - 1);
const sA = (N_A - 1) * DOM_SPACING;
const sM = sA + 27.5 * DOM_SPACING;

const pointAt = (s: number) => centerline.getPointAt(Math.min(Math.max(s / L, 0), 1));
const tangentAt = (s: number) => centerline.getTangentAt(Math.min(Math.max(s / L, 0), 1)).normalize();

// Branch lens: offset perpendicular to the centreline.
const lensOffset = (u: number) => 0.14 + 0.52 * Math.pow(Math.sin(Math.PI * u), 2);

function buildBranch(side: 1 | -1): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  const K = 60;
  for (let k = 0; k <= K; k++) {
    const u = k / K;
    const s = sA + u * (sM - sA);
    const p = pointAt(s);
    const t = tangentAt(s);
    const right = new THREE.Vector3(-t.z, 0, t.x); // perpendicular in XZ
    pts.push(p.clone().addScaledVector(right, side * lensOffset(u)));
  }
  const c = new THREE.CatmullRomCurve3(pts, false, "centripetal");
  c.arcLengthDivisions = 2000;
  return c;
}
const branchL = buildBranch(1);
const branchR = buildBranch(-1);

// Rainbow palette along the chain, first domino is signature red.
const PALETTE = [
  "#d41f2b", "#e8492a", "#f07b22", "#f4a81d", "#efcd2a", "#a9cf38",
  "#4fb84a", "#1fa57a", "#17a2a6", "#1c86c8", "#2c5fca", "#4a43b8",
  "#7039b0", "#9c33a6", "#c42d8a", "#dc2a5c",
];

function colorFor(seqPos: number, rnd: () => number): string {
  const t = (seqPos / 93) * (PALETTE.length - 1) * 2;
  const idx = Math.floor(t) % PALETTE.length;
  const c = new THREE.Color(PALETTE[idx]);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h + (rnd() - 0.5) * 0.015, Math.min(1, hsl.s * (0.92 + rnd() * 0.1)), hsl.l * (0.9 + rnd() * 0.14));
  return "#" + c.getHexString();
}

function makePlacement(
  index: number,
  pos: THREE.Vector3,
  fwd: THREE.Vector3,
  seqPos: number,
  segment: DominoPlacement["segment"],
  rnd: () => number,
): DominoPlacement {
  const yaw = Math.atan2(fwd.x, fwd.z);
  const color = index === 0 ? "#cc1622" : colorFor(seqPos, rnd);
  const pips: [number, number] = [1 + Math.floor(rnd() * 6), 1 + Math.floor(rnd() * 6)];
  return { index, pos, fwd: fwd.clone(), yaw, color, pips, segment };
}

export const dominoPlacements: DominoPlacement[] = (() => {
  const rnd = mulberry32(SEED);
  const out: DominoPlacement[] = [];
  // Travel direction is along the curve (from start to end).
  for (let i = 0; i < N_A; i++) {
    const s = i * DOM_SPACING;
    out.push(makePlacement(out.length, pointAt(s), tangentAt(s), i, "A", rnd));
  }
  const bl = branchL.getLength();
  for (const [curve, seg, len] of [
    [branchL, "L", bl],
    [branchR, "R", branchR.getLength()],
  ] as const) {
    const step = len / (N_B + 1);
    for (let k = 1; k <= N_B; k++) {
      const u = (k * step) / len;
      out.push(
        makePlacement(out.length, curve.getPointAt(u), curve.getTangentAt(u).normalize(), N_A + k - 1, seg, rnd),
      );
    }
  }
  for (let k = 0; k < N_M; k++) {
    const s = sM + k * DOM_SPACING;
    out.push(makePlacement(out.length, pointAt(s), tangentAt(s), N_A + N_B + k, "M", rnd));
  }
  return out;
})();

export const IDX = {
  split: N_A - 1,
  L0: N_A,
  R0: N_A + N_B,
  Llast: N_A + N_B - 1,
  Rlast: N_A + 2 * N_B - 1,
  M0: N_A + 2 * N_B,
  last: N_DOMINOES - 1,
};

/** Effective gap from i's pivot (front-bottom edge) to j's back face, conservative on curves. */
function gapBetween(a: DominoPlacement, b: DominoPlacement): number {
  const d = b.pos.clone().sub(a.pos).dot(a.fwd);
  let dyaw = Math.abs(a.yaw - b.yaw);
  if (dyaw > Math.PI) dyaw = 2 * Math.PI - dyaw;
  // when next domino is laterally offset (split/merge), only the overlapping inner edges matter
  return d - DOM_T - (DOM_W / 2) * Math.sin(dyaw) - 0.002;
}

function nextOf(i: number): number[] {
  if (i === IDX.split) return [IDX.L0, IDX.R0];
  if (i === IDX.Llast || i === IDX.Rlast) return [IDX.M0];
  if (i === IDX.last) return [];
  return [i + 1];
}

// Lever geometry (in the chain's final vertical plane, forward = -z).
// Measured from the last domino's pivot edge.
export const LEVER = {
  nearF: 0.347, // forward distance of near end from last domino pivot
  nearY: 0.36,
  pivotF: 1.097,
  pivotY: 1.12,
  farLen: 1.25,
  betaMax: 0.25, // rad
  contactAngle: Math.asin(0.347 / DOM_H), // ~44 deg
  restAngle: (70 * Math.PI) / 180,
};

export const dominoItems: TItem[] = dominoPlacements.map((p, i) => {
  const nx = nextOf(i);
  return {
    H: DOM_H,
    T: DOM_T,
    next: nx,
    gap: nx.length ? gapBetween(p, dominoPlacements[nx[0]]) : 0,
    transfer: 0.45,
    terminal:
      i === IDX.last
        ? {
            angle: LEVER.restAngle,
            preContact: { angle: LEVER.contactAngle, gScale: 0.12 },
            restitution: 0.22,
          }
        : undefined,
  };
});

export const PEG_FRAME = 30;

export function minTopple(H: number, T: number, g: number): number {
  const dh = Math.sqrt(H * H + T * T) / 2 - H / 2;
  const I = (H * H + T * T) / 3;
  return Math.sqrt((2 * g * dh) / I);
}

function run(g: number): TResult {
  return simulateChain(dominoItems, {
    g,
    firstIndex: 0,
    startTime: PEG_FRAME / FPS,
    startOmega: 1.6 * minTopple(DOM_H, DOM_T, g),
    endTime: 13,
    nFrames: TOTAL_FRAMES,
  });
}

// Tune effective gravity so the last domino reaches the lever at ~frame 266.
const LEVER_TARGET_FRAME = 266;
export const dominoSim: TResult & { g: number } = (() => {
  let lo = 2;
  let hi = 400;
  let best: TResult | null = null;
  let bestG = 0;
  for (let it = 0; it < 40; it++) {
    const g = Math.sqrt(lo * hi);
    const r = run(g);
    const f = r.preContact * FPS;
    best = r;
    bestG = g;
    if (f > LEVER_TARGET_FRAME) lo = g;
    else hi = g;
  }
  return Object.assign(best!, { g: bestG });
})();

export const dominoContactDeg = contactAngle(dominoItems[1], dominoItems[2], dominoItems[1].gap) * (180 / Math.PI);

/** Lever rotation as a function of frame (driven by the last domino). */
export function leverBeta(frame: number): number {
  const th = dominoSim.angles[IDX.last][Math.max(0, Math.min(TOTAL_FRAMES - 1, Math.round(frame)))];
  if (th <= LEVER.contactAngle) return 0;
  const u = (th - LEVER.contactAngle) / (LEVER.restAngle - LEVER.contactAngle);
  return LEVER.betaMax * Math.min(1, u);
}
export function leverBetaF(frame: number): number {
  const f0 = Math.floor(frame);
  const t = frame - f0;
  return leverBeta(f0) * (1 - t) + leverBeta(f0 + 1) * t;
}
