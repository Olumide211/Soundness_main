// Registry of named generated geometry, used by the dimension audit (measured from the mesh).
import * as THREE from 'three';

export const REG = new Map<string, THREE.BufferGeometry[]>();
export function reg(name: string, g: THREE.BufferGeometry): THREE.BufferGeometry {
  let a = REG.get(name);
  if (!a) { a = []; REG.set(name, a); }
  a.push(g);
  return g;
}
export function regBox(name: string): THREE.Box3 | null {
  const a = REG.get(name);
  if (!a) return null;
  const b = new THREE.Box3();
  for (const g of a) { g.computeBoundingBox(); b.union(g.boundingBox!); }
  return b;
}
export function regPositions(name: string): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const g of REG.get(name) ?? []) {
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(p, i));
  }
  return out;
}
