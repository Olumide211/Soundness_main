// Geometry helpers: bevelled boxes, extrusions bent onto the hull, tubes, lathes, decks.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { halfBreadth } from './hullForm';
import { yTopHull } from './hullForm';
import { tearOffset } from './hullLoft';
import { BREAK_X } from '../titanicSpec';

export function bbox(w: number, h: number, d: number, r = 0.06, seg = 2): THREE.BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));
}
export function at(g: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1));
  return g.applyMatrix4(m);
}
export function hullHB(x: number, y: number): number {
  return halfBreadth(x, Math.min(y, yTopHull(x) - 0.001));
}

/** Tube through points (ship frame). */
export function tube(points: THREE.Vector3[], r: number, radial = 6, closed = false): THREE.BufferGeometry {
  if (points.length < 2) return new THREE.BufferGeometry();
  const curve = new THREE.CatmullRomCurve3(points, closed, 'centripetal', 0.2);
  const segs = Math.max(2, Math.min(400, Math.round(curve.getLength() / 0.6)));
  return new THREE.TubeGeometry(curve, segs, r, radial, closed);
}
/** Straight cylinder between two points. */
export function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, radial = 6, r2?: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r2 ?? r, r, len, radial, 1, false);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
  return g;
}

/**
 * Extrude a 2D shape drawn in the (x, y) side-elevation plane and bend it onto the hull side:
 * z = side * (halfBreadth(x, y) - depthOffset - localZ).
 */
export function extrudeOnSide(shape: THREE.Shape, side: 1 | -1, depth: number, bevel: number, inset = 0, hbFn?: (x: number, y: number) => number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 6,
    steps: 1,
  });
  const p = g.attributes.position as THREE.BufferAttribute;
  const hb = hbFn ?? hullHB;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const zz = hb(x, y) - inset - (z - 0) ;
    p.setXYZ(i, x, y, side * zz);
  }
  if (side === -1) {
    // flip winding for the mirrored side
    const idx = g.index;
    if (idx) {
      for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, a); }
    } else {
      const pos = g.attributes.position.array as Float32Array;
      const nrm = g.attributes.normal.array as Float32Array;
      const uv = g.attributes.uv.array as Float32Array;
      for (let i = 0; i < pos.length / 9; i++) {
        for (let k = 0; k < 3; k++) {
          const a = (i * 3 + 1) * 3 + k, b = (i * 3 + 2) * 3 + k;
          [pos[a], pos[b]] = [pos[b], pos[a]];
          [nrm[a], nrm[b]] = [nrm[b], nrm[a]];
        }
        for (let k = 0; k < 2; k++) {
          const a = (i * 3 + 1) * 2 + k, b = (i * 3 + 2) * 2 + k;
          [uv[a], uv[b]] = [uv[b], uv[a]];
        }
      }
    }
  }
  g.computeVertexNormals();
  return g;
}

export function roundedRectPath(path: THREE.Path, x: number, y: number, w: number, h: number, r: number, archTop = false): void {
  const rr = Math.min(r, w / 2, h / 2);
  path.moveTo(x + rr, y);
  path.lineTo(x + w - rr, y);
  path.quadraticCurveTo(x + w, y, x + w, y + rr);
  if (archTop) {
    path.lineTo(x + w, y + h - w / 2);
    path.absarc(x + w / 2, y + h - w / 2, w / 2, 0, Math.PI, false);
  } else {
    path.lineTo(x + w, y + h - rr);
    path.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    path.lineTo(x + rr, y + h);
    path.quadraticCurveTo(x, y + h, x, y + h - rr);
  }
  path.lineTo(x, y + rr);
  path.quadraticCurveTo(x, y, x + rr, y);
}

/**
 * Deck surface between x1 < x0 following yFn(x) with a 0.15 m camber, inset from the hull side.
 * tearFwd/tearAft give the break edge a plate-shaped tear.
 */
export function deckSurface(x0: number, x1: number, yFn: (x: number) => number, inset: number, nz = 16, opts: { tearAft?: boolean; tearFwd?: boolean; seed?: number; width?: (x: number) => number; thickness?: number } = {}): THREE.BufferGeometry {
  const len = x0 - x1;
  const nx = Math.max(2, Math.ceil(len / 1.2));
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const seed = opts.seed ?? 0;
  for (let i = 0; i <= nx; i++) {
    for (let k = 0; k <= nz; k++) {
      const s = k / nz * 2 - 1;
      let x = x0 - (i / nx) * len;
      const yy = yFn(x);
      const hw = opts.width ? opts.width(x) : Math.max(0, hullHB(x, yy) - inset);
      const z = s * hw;
      if (opts.tearAft && i === nx) x = BREAK_X + tearOffset(z + 30 + seed);
      if (opts.tearFwd && i === 0) x = BREAK_X + tearOffset(z + 30 + seed);
      const y = yFn(x) + 0.15 * (1 - s * s);
      pos.push(x, y, z);
      uv.push(x, z);
    }
  }
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const a = i * (nz + 1) + k, b = a + nz + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A vertical strip ("wall") following the hull side between y0(x)..y1(x), inset inwards. */
export function sideStrip(x0: number, x1: number, y0: (x: number) => number, y1: (x: number) => number, inset: number, side: 1 | -1): THREE.BufferGeometry {
  const nx = Math.max(2, Math.ceil((x0 - x1) / 1.0));
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= nx; i++) {
    const x = x0 - (i / nx) * (x0 - x1);
    for (let k = 0; k <= 1; k++) {
      const y = k === 0 ? y0(x) : y1(x);
      const z = Math.max(0, hullHB(x, y) - inset);
      pos.push(x, y, side * z);
      uv.push(x, y);
    }
  }
  for (let i = 0; i < nx; i++) {
    const a = i * 2, b = a + 2;
    if (side === 1) idx.push(a, a + 1, b, a + 1, b + 1, b);
    else idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Transverse end face (e.g. forecastle break) between hull sides from yLow to yHigh at x. */
export function endFace(x: number, yLow: number, yHigh: number, facing: 1 | -1, inset = 0.01): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const n = 10;
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= n; i++) { const y = yLow + (i / n) * (yHigh - yLow); pts.push(new THREE.Vector2(hullHB(x, y) - inset, y)); }
  for (let i = n; i >= 0; i--) { const y = yLow + (i / n) * (yHigh - yLow); pts.push(new THREE.Vector2(-(hullHB(x, y) - inset), y)); }
  shape.setFromPoints(pts);
  const g = new THREE.ShapeGeometry(shape);
  // shape in (z, y) -> place at x, facing ±x
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const zz = p.getX(i), yy = p.getY(i); p.setXYZ(i, x, yy, zz * facing); }
  g.computeVertexNormals();
  return g;
}

/** Non-indexed copy (no-op for geometry that is already non-indexed). */
export function ni(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return g.index ? g.toNonIndexed() : g;
}
