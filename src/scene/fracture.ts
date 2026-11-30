// Deterministic Voronoi fracturing of meshes (seeded with mulberry32).
import * as THREE from "three";
import { mulberry32 } from "../sim/util";

export function randomDirs(n: number, seed: number): THREE.Vector3[] {
  const rnd = mulberry32(seed);
  const out: THREE.Vector3[] = [];
  while (out.length < n) {
    const v = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
    const l = v.length();
    if (l > 0.2 && l <= 1) out.push(v.divideScalar(l));
  }
  return out;
}

export interface Fragment {
  geo: THREE.BufferGeometry; // vertices relative to centroid
  centroid: THREE.Vector3;
  dir: THREE.Vector3; // outward direction from the object centre
}

/**
 * Split a geometry into Voronoi cells by direction from `center`.
 * closed=true: each cell is closed into a solid wedge towards the centre.
 */
export function fracture(src: THREE.BufferGeometry, center: THREE.Vector3, n: number, seed: number, closed: boolean): Fragment[] {
  const g = src.index ? src.toNonIndexed() : src.clone();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const seeds = randomDirs(n, seed);
  const buckets: number[][] = seeds.map(() => []);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let t = 0; t < pos.count / 3; t++) {
    a.fromBufferAttribute(pos, t * 3);
    b.fromBufferAttribute(pos, t * 3 + 1);
    c.fromBufferAttribute(pos, t * 3 + 2);
    const m = a.clone().add(b).add(c).divideScalar(3).sub(center).normalize();
    let best = 0;
    let bd = -Infinity;
    seeds.forEach((s, i) => {
      const d = s.dot(m);
      if (d > bd) {
        bd = d;
        best = i;
      }
    });
    buckets[best].push(t);
  }
  const frags: Fragment[] = [];
  buckets.forEach((tris) => {
    if (!tris.length) return;
    const verts: number[] = [];
    const norms: number[] = [];
    const cen = new THREE.Vector3();
    let cnt = 0;
    for (const t of tris) {
      for (let k = 0; k < 3; k++) {
        a.fromBufferAttribute(pos, t * 3 + k);
        verts.push(a.x, a.y, a.z);
        norms.push(nrm.getX(t * 3 + k), nrm.getY(t * 3 + k), nrm.getZ(t * 3 + k));
        cen.add(a);
        cnt++;
      }
      if (closed) {
        // wedge sides to the centre (gives each shard real volume)
        a.fromBufferAttribute(pos, t * 3);
        b.fromBufferAttribute(pos, t * 3 + 1);
        c.fromBufferAttribute(pos, t * 3 + 2);
        const inner = center.clone().lerp(a.clone().add(b).add(c).divideScalar(3), 0.35);
        for (const [p, q] of [
          [a, b],
          [b, c],
          [c, a],
        ] as const) {
          verts.push(q.x, q.y, q.z, p.x, p.y, p.z, inner.x, inner.y, inner.z);
          const fn = new THREE.Vector3().subVectors(p, q).cross(new THREE.Vector3().subVectors(inner, q)).normalize();
          for (let r = 0; r < 3; r++) norms.push(fn.x, fn.y, fn.z);
        }
      }
    }
    cen.divideScalar(cnt);
    for (let i = 0; i < verts.length; i += 3) {
      verts[i] -= cen.x;
      verts[i + 1] -= cen.y;
      verts[i + 2] -= cen.z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(norms, 3));
    frags.push({ geo, centroid: cen, dir: cen.clone().sub(center).normalize() });
  });
  return frags;
}
