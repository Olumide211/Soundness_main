// Collects generated geometry per (section, material) and merges it into few draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BREAK_X } from '../titanicSpec';

export type SectionId = 'bow' | 'stern';
export const sectionOf = (x: number): SectionId => (x >= BREAK_X ? 'bow' : 'stern');

export class Collector {
  private map = new Map<string, THREE.BufferGeometry[]>();
  add(section: SectionId, key: string, g: THREE.BufferGeometry, m?: THREE.Matrix4): void {
    let geo = g.index ? g.toNonIndexed() : g;
    if (g.index) {
      // keep indexed for compactness: convert all to indexed form consistently below
      geo = g;
    }
    if (m) geo = geo.clone().applyMatrix4(m);
    // normalise attributes: position, normal, uv
    if (!geo.attributes.uv) {
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    }
    if (!geo.attributes.normal) geo.computeVertexNormals();
    for (const name of Object.keys(geo.attributes)) {
      if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
    }
    if (!geo.index) {
      const idx = new Uint32Array(geo.attributes.position.count);
      for (let i = 0; i < idx.length; i++) idx[i] = i;
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    geo.morphAttributes = {};
    const k = section + '|' + key;
    let arr = this.map.get(k);
    if (!arr) { arr = []; this.map.set(k, arr); }
    arr.push(geo);
  }
  /** Add geometry, splitting into bow/stern by the object's centre x. */
  addAuto(key: string, g: THREE.BufferGeometry, m?: THREE.Matrix4): void {
    const c = new THREE.Vector3();
    g.computeBoundingBox();
    g.boundingBox!.getCenter(c);
    if (m) c.applyMatrix4(m);
    this.add(sectionOf(c.x), key, g, m);
  }
  merge(other: Collector): void {
    for (const [k, arr] of other.map) {
      const mine = this.map.get(k);
      if (mine) mine.push(...arr); else this.map.set(k, [...arr]);
    }
  }
  build(): Map<string, THREE.BufferGeometry> {
    const out = new Map<string, THREE.BufferGeometry>();
    for (const [k, arr] of this.map) {
      const merged = mergeGeometries(arr, false);
      if (merged) {
        merged.computeBoundingSphere();
        merged.computeBoundingBox();
        out.set(k, merged);
      }
    }
    return out;
  }
}
