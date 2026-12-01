// Lofts the analytic hull form into smooth quad meshes (≈400 × 96 at LOD0), split into
// longitudinal segments (forecastle / wells / midbody / poop) and into bow and stern sections
// meeting at a plate-shaped tear at the break station.
import * as THREE from 'three';
import { BREAK_X, B_DECK_AFT_X, B_DECK_FWD_X, FORECASTLE_AFT_X, POOP_FWD_X, STEM_X, STERN_X } from '../titanicSpec';
import { resample, sectionPolyline, yBottom, yTopHull, yTopLower } from './hullForm';
import { hash1 } from '../util/rng';

/** Plate-shaped tear: x offset (m) from BREAK_X as a function of girth/height coordinate g. */
export function tearOffset(g: number): number {
  const strake = Math.floor(g / 1.8);
  const f = g / 1.8 - strake;
  const base = (hash1(strake, 401) - 0.5) * 3.2;
  const next = (hash1(strake + 1, 401) - 0.5) * 3.2;
  // stepped strakes with a ragged transition and saw teeth along each plate edge
  const step = f < 0.85 ? base : base + (next - base) * ((f - 0.85) / 0.15);
  const teeth = (Math.abs(((g * 2.7) % 1) - 0.5) - 0.25) * 0.55 * (0.5 + hash1(Math.floor(g * 2.7), 402));
  return step + teeth;
}

export interface HullSegmentOpts {
  x0: number; // forward end
  x1: number; // aft end
  top: (x: number) => number;
  nv: number;
  stations: number[]; // global station list (descending x)
  tearAft?: boolean;
  tearFwd?: boolean;
  skirtFwd?: number;
  skirtAft?: number;
}

/** Global station distribution, denser at the bow and stern. */
export function stationList(n: number): number[] {
  const xs: number[] = [];
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    // tanh-like clustering towards both ends
    const c = 0.5 - 0.5 * Math.cos(Math.PI * s);
    const t = 0.55 * s + 0.45 * c;
    xs.push(STEM_X - t * (STEM_X - STERN_X));
  }
  // extra stations at the stem for the cutwater radius
  xs.splice(1, 0, STEM_X - 0.04, STEM_X - 0.12, STEM_X - 0.3);
  return xs.sort((a, b) => b - a);
}

export function buildHullSegment(o: HullSegmentOpts): THREE.BufferGeometry {
  const xs: number[] = [o.x0];
  for (const x of o.stations) if (x < o.x0 - 0.02 && x > o.x1 + 0.02) xs.push(x);
  xs.push(o.x1);
  const ns = xs.length;
  const nv = o.nv;
  const pos: number[][] = []; // per station: flat [z,y,girth] * (nv+1)
  for (let i = 0; i < ns; i++) {
    const x = xs[i];
    const top = o.top(x);
    const yb = yBottom(x);
    const row: number[] = [];
    if (top - yb < 0.02) {
      for (let k = 0; k <= nv; k++) row.push(0, top, 0);
    } else {
      const poly = sectionPolyline(x, top);
      const r = resample(poly, nv);
      let g = 0;
      for (let k = 0; k <= nv; k++) {
        if (k > 0) g += Math.hypot(r.p[k][0] - r.p[k - 1][0], r.p[k][1] - r.p[k - 1][1]);
        row.push(r.p[k][0], r.p[k][1], g);
      }
    }
    pos.push(row);
  }
  // station x per vertex (tear edges move vertices along x)
  const vx = (i: number, k: number): number => {
    const g = pos[i][k * 3 + 2];
    if (o.tearAft && i === ns - 1) return BREAK_X + tearOffset(g);
    if (o.tearFwd && i === 0) return BREAK_X + tearOffset(g);
    return xs[i];
  };
  const P = (i: number, k: number) => new THREE.Vector3(vx(i, k), pos[i][k * 3 + 1], pos[i][k * 3]);

  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  const addSide = (side: 1 | -1) => {
    const base = positions.length / 3;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < ns; i++) {
      for (let k = 0; k <= nv; k++) {
        const p = P(i, k);
        // normals from central differences along both loft directions
        const ip = Math.max(0, i - 1), im = Math.min(ns - 1, i + 1);
        a.subVectors(P(ip, k), P(im, k)); // along +x
        const kp = Math.min(nv, k + 1), km = Math.max(0, k - 1);
        b.subVectors(P(i, kp), P(i, km)); // along girth (upwards)
        n.crossVectors(b, a);
        if (n.lengthSq() < 1e-12 || !isFinite(n.x)) n.set(0, 0, 1);
        n.normalize();
        // the stem / centreline rows: force outward-forward
        if (p.z < 1e-4 && k > 0 && i === 0 && o.x0 >= STEM_X - 0.001) n.set(1, 0, 0);
        positions.push(p.x, p.y, p.z * side);
        normals.push(n.x, n.y, n.z * side);
        uvs.push(p.x, pos[i][k * 3 + 2]);
      }
    }
    for (let i = 0; i < ns - 1; i++) {
      for (let k = 0; k < nv; k++) {
        const a0 = base + i * (nv + 1) + k;
        const a1 = a0 + 1;
        const b0 = a0 + (nv + 1);
        const b1 = b0 + 1;
        if (side === 1) indices.push(a0, b0, a1, a1, b0, b1);
        else indices.push(a0, a1, b0, a1, b1, b0);
      }
    }
  };
  addSide(1);
  addSide(-1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  return g;
}

export interface HullPieces { bow: THREE.BufferGeometry[]; stern: THREE.BufferGeometry[] }

/** Longitudinal hull segments split at the break. */
export function buildHull(nStations: number, nv: number): HullPieces {
  const st = stationList(nStations);
  const raised = (x: number) => yTopHull(x);
  const low = (x: number) => yTopLower(x);
  const SK = 0.12;
  const seg = (x0: number, x1: number, top: (x: number) => number, extra: Partial<HullSegmentOpts> = {}) =>
    buildHullSegment({ x0, x1, top, nv, stations: st, ...extra });
  const bow = [
    seg(STEM_X, FORECASTLE_AFT_X - SK, raised),
    seg(FORECASTLE_AFT_X, B_DECK_FWD_X, low),
    seg(B_DECK_FWD_X + SK, BREAK_X, raised, { tearAft: true }),
  ];
  const stern = [
    seg(BREAK_X, B_DECK_AFT_X - SK, raised, { tearFwd: true }),
    seg(B_DECK_AFT_X, POOP_FWD_X, low),
    seg(POOP_FWD_X + SK, STERN_X, raised),
  ];
  return { bow, stern };
}

/** Girth (m from keel centreline) at height y for station x — used to place streak decals. */
export function girthAt(x: number, y: number): number {
  const poly = sectionPolyline(x, yTopHull(x), undefined, 160);
  let g = 0;
  for (let i = 1; i < poly.length; i++) {
    const d = Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]);
    if (poly[i][1] >= y) {
      const t = (y - poly[i - 1][1]) / Math.max(1e-6, poly[i][1] - poly[i - 1][1]);
      return g + d * Math.max(0, Math.min(1, t));
    }
    g += d;
  }
  return g;
}
