// Scripted (non-engine) toppling-chain physics for dominoes and books.
// Each item is a rigid block that pivots about its front-bottom edge.
// Free phase: integrated rigid-body rotation under gravity.
// After it touches the next item, its angle is constrained by the contact
// geometry (its top-front edge rides on the back face of the next item),
// so toppled items rest on each other at the physically consistent angle.
import { FPS, clamp } from "./util";

export interface TItem {
  H: number; // height
  T: number; // thickness (along travel direction)
  next: number[]; // indices of items this one hits (must be > own index)
  gap: number; // distance from own pivot edge to next item's back-bottom edge
  transfer: number; // fraction of angular velocity handed to the next item
  terminal?: {
    angle: number; // final resting angle when nothing is in front
    preContact?: { angle: number; gScale: number }; // e.g. hits a lever on the way down
    restitution: number;
  };
}

export interface TImpact {
  from: number;
  to: number[];
  t: number; // seconds
}

export interface TResult {
  start: number[]; // seconds, Infinity if never
  contact: number[]; // seconds the item touches its next item (Infinity if none)
  terminalLand: number; // seconds the terminal item lands
  preContact: number; // seconds the terminal item touches its pre-contact
  impacts: TImpact[];
  angles: Float32Array[]; // [item][frame]
}

/** Builds the contact LUT: given next item's angle phi -> this item's angle. */
function buildContactLUT(a: TItem, b: TItem, gap: number): Float32Array {
  const N = 181;
  const lut = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const phi = (k / (N - 1)) * (Math.PI / 2);
    const P0x = gap + b.T - b.T * Math.cos(phi);
    const P0y = b.T * Math.sin(phi);
    const nx = -Math.cos(phi);
    const ny = Math.sin(phi);
    const D = (th: number) => nx * (a.H * Math.sin(th) - P0x) + ny * (a.H * Math.cos(th) - P0y);
    let lo = 0;
    let hi = Math.PI / 2;
    if (D(hi) > 0) {
      lut[k] = hi;
      continue;
    }
    for (let it = 0; it < 40; it++) {
      const mid = (lo + hi) / 2;
      if (D(mid) > 0) lo = mid;
      else hi = mid;
    }
    lut[k] = (lo + hi) / 2;
  }
  return lut;
}

function lutAt(lut: Float32Array, phi: number): number {
  const N = lut.length;
  const x = clamp(phi / (Math.PI / 2), 0, 1) * (N - 1);
  const i = Math.min(Math.floor(x), N - 2);
  const t = x - i;
  return lut[i] * (1 - t) + lut[i + 1] * t;
}

export function contactAngle(a: TItem, b: TItem, gap: number): number {
  return buildContactLUT(a, b, gap)[0];
}

export function simulateChain(
  items: TItem[],
  opts: {
    g: number; // effective gravity (units / s^2)
    firstIndex: number;
    startTime: number; // seconds
    startOmega: number; // rad/s
    endTime: number; // seconds
    nFrames: number;
  },
): TResult {
  const n = items.length;
  const luts: (Float32Array | null)[] = items.map((it) =>
    it.next.length ? buildContactLUT(it, items[it.next[0]], it.gap) : null,
  );
  const thetaC = luts.map((l) => (l ? l[0] : Infinity));
  const start = new Array(n).fill(Infinity);
  const contact = new Array(n).fill(Infinity);
  const th = new Float64Array(n);
  const om = new Float64Array(n);
  const pushed = new Uint8Array(n);
  const free = new Set<number>();
  const impacts: TImpact[] = [];
  const freeAngle: Map<number, number>[] = items.map(() => new Map());
  let terminalLand = Infinity;
  let preContact = Infinity;
  let afterPre = false;
  const settled = new Uint8Array(n);

  const dt = 1 / (FPS * 40);
  start[opts.firstIndex] = opts.startTime;
  om[opts.firstIndex] = opts.startOmega;
  free.add(opts.firstIndex);

  let prevFloor = -1;
  const steps = Math.ceil((opts.endTime - opts.startTime) / dt);
  for (let s = 0; s <= steps; s++) {
    const t = opts.startTime + s * dt;
    // record free angles at frame boundaries
    const fl = Math.floor(t * FPS + 1e-9);
    if (fl !== prevFloor) {
      prevFloor = fl;
      for (const i of free) freeAngle[i].set(fl, th[i]);
    }
    if (free.size === 0) break;
    for (const i of Array.from(free)) {
      const it = items[i];
      let gs = pushed[i] ? 1.15 : 1;
      if (it.terminal?.preContact && afterPre) gs *= it.terminal.preContact.gScale;
      const acc =
        ((gs * opts.g * 3) / (it.H * it.H + it.T * it.T)) *
        ((it.H / 2) * Math.sin(th[i]) - (it.T / 2) * Math.cos(th[i]) + (pushed[i] ? 0.6 * it.T : 0));
      om[i] += acc * dt;
      th[i] += om[i] * dt;
      if (th[i] < 0) {
        th[i] = 0;
        om[i] = Math.max(0, om[i]);
      }
      if (it.next.length && th[i] >= thetaC[i]) {
        contact[i] = t;
        const hitList: number[] = [];
        for (const j of it.next) {
          if (start[j] === Infinity) {
            start[j] = t;
            om[j] = om[i] * it.transfer * (it.H / items[j].H);
            pushed[j] = 1;
            free.add(j);
          }
          hitList.push(j);
        }
        impacts.push({ from: i, to: hitList, t });
        free.delete(i);
        continue;
      }
      if (!it.next.length && it.terminal) {
        const term = it.terminal;
        if (term.preContact && !afterPre && th[i] >= term.preContact.angle) {
          afterPre = true;
          preContact = t;
          om[i] *= 0.8;
        }
        if (th[i] >= term.angle) {
          if (terminalLand === Infinity) terminalLand = t;
          th[i] = term.angle;
          om[i] = -Math.abs(om[i]) * term.restitution;
          if (Math.abs(om[i]) < 0.05) {
            settled[i] = 1;
            om[i] = 0;
          }
        }
        if (settled[i]) {
          freeAngle[i].set(Math.ceil(t * FPS), th[i]);
          free.delete(i);
        }
      }
    }
  }

  // Build per-frame angles (process from last to first; next has larger index).
  const nF = opts.nFrames;
  const angles: Float32Array[] = items.map(() => new Float32Array(nF));
  for (let i = n - 1; i >= 0; i--) {
    const it = items[i];
    const a = angles[i];
    const fm = freeAngle[i];
    let lastFree = 0;
    for (let f = 0; f < nF; f++) {
      const t = f / FPS;
      if (t < start[i]) {
        a[f] = 0;
      } else if (t < contact[i]) {
        const v = fm.get(f);
        if (v !== undefined) lastFree = v;
        a[f] = lastFree;
      } else {
        const lut = luts[i]!;
        a[f] = lutAt(lut, angles[it.next[0]][f]);
      }
    }
  }
  return { start, contact, impacts, angles, terminalLand, preContact };
}
