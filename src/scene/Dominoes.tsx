import { useMemo } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DOM_H, DOM_T, DOM_W } from "../sim/dominoes";
import { dominoAngle, dominoPlacements } from "../sim/timeline";

// Pip layouts in a unit half-face (-1..1)
const PIPS: Record<number, [number, number][]> = {
  0: [],
  1: [[0, 0]],
  2: [[-1, 1], [1, -1]],
  3: [[-1, 1], [0, 0], [1, -1]],
  4: [[-1, 1], [1, 1], [-1, -1], [1, -1]],
  5: [[-1, 1], [1, 1], [0, 0], [-1, -1], [1, -1]],
  6: [[-1, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [1, -1]],
};

/** Engraved pip: disc whose normals tilt inward like a concave dimple. */
function dimple(radius: number): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(radius, 16, 0, Math.PI * 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / radius;
    const y = pos.getY(i) / radius;
    const n = new THREE.Vector3(x * 0.9, y * 0.9, 1).normalize();
    nrm.setXYZ(i, n.x, n.y, n.z);
    // slight recess so the dimple reads as cut into the face
    pos.setZ(i, -0.0012 * (1 - (x * x + y * y)));
  }
  return g;
}

const pipCache = new Map<string, THREE.BufferGeometry>();
function pipGeometry(a: number, b: number): THREE.BufferGeometry {
  const key = `${a}-${b}`;
  const hit = pipCache.get(key);
  if (hit) return hit;
  const parts: THREE.BufferGeometry[] = [];
  const pr = 0.0165;
  const halfH = DOM_H / 2;
  const spread = 0.058;
  const faceZ = -DOM_T - 0.0006; // back face (body spans z in [-T, 0])
  const addHalf = (count: number, cy: number) => {
    for (const [px, py] of PIPS[count]) {
      const d = dimple(pr);
      d.rotateY(Math.PI); // face -Z
      d.translate(px * spread, cy + py * spread, faceZ);
      parts.push(d);
    }
  };
  addHalf(a, halfH * 1.5);
  addHalf(b, halfH * 0.5);
  // engraved divider bar
  const bar = new THREE.PlaneGeometry(DOM_W * 0.72, 0.006);
  bar.rotateY(Math.PI);
  bar.translate(0, halfH, faceZ);
  parts.push(bar);
  // centre spinner pin
  const spin = dimple(0.008);
  spin.rotateY(Math.PI);
  spin.translate(0, halfH, faceZ - 0.0003);
  parts.push(spin);
  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
  pipCache.set(key, merged);
  return merged;
}

const bodyGeo = new RoundedBoxGeometry(DOM_W, DOM_H, DOM_T, 3, 0.011);
bodyGeo.translate(0, DOM_H / 2, -DOM_T / 2); // origin at front-bottom pivot edge

const pipMat = new THREE.MeshPhysicalMaterial({
  color: "#f4efe4",
  roughness: 0.35,
  clearcoat: 0.6,
  clearcoatRoughness: 0.2,
});

const bodyMats = new Map<string, THREE.MeshPhysicalMaterial>();
function bodyMat(color: string) {
  let m = bodyMats.get(color);
  if (!m) {
    m = new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.28,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.12,
      sheen: 0.0,
      envMapIntensity: 0.9,
    });
    bodyMats.set(color, m);
  }
  return m;
}

export const Dominoes: React.FC<{ frame: number }> = ({ frame }) => {
  const items = useMemo(
    () =>
      dominoPlacements.map((p) => ({
        p,
        pivot: p.pos.clone().addScaledVector(p.fwd, DOM_T / 2),
        mat: bodyMat(p.color),
        pips: pipGeometry(p.pips[0], p.pips[1]),
      })),
    [],
  );
  return (
    <group>
      {items.map(({ p, pivot, mat, pips }) => {
        const th = dominoAngle(p.index, frame);
        return (
          <group key={p.index} position={pivot} rotation-y={p.yaw}>
            <group rotation-x={th}>
              <mesh geometry={bodyGeo} material={mat} castShadow receiveShadow />
              <mesh geometry={pips} material={pipMat} position-z={0} receiveShadow />
            </group>
          </group>
        );
      })}
    </group>
  );
};
