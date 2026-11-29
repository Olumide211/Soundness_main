// Stone-textured spiral track (3 loops), lead-in with release gate, exit ramp,
// stone column + spokes, and the chrome marble.
import { useMemo } from "react";
import * as THREE from "three";
import {
  trackPoint, HELIX, HELIX_LEN, LEADIN, RAMP_LEN, MARBLE_R, marbleAt, LINE_Z,
} from "../sim/timeline";
import { stoneTextures } from "./textures";

// U-channel profile (n = sideways, outward positive; h = up from rolling surface)
const PROFILE: [number, number][] = [
  [-0.135, 0.075],
  [-0.105, 0.075],
  [-0.105, 0.032],
  [-0.078, 0.004],
  [-0.06, 0.0],
  [0.06, 0.0],
  [0.078, 0.004],
  [0.105, 0.032],
  [0.105, 0.075],
  [0.135, 0.075],
  [0.135, -0.04],
  [-0.135, -0.04],
];

function sweepTrack(s0: number, s1: number, step: number): THREE.BufferGeometry {
  const n = Math.max(2, Math.ceil((s1 - s0) / step) + 1);
  const frames: { c: THREE.Vector3; side: THREE.Vector3; up: THREE.Vector3; s: number }[] = [];
  const UP = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) {
    const s = s0 + ((s1 - s0) * i) / (n - 1);
    const { p, t } = trackPoint(s);
    const side = new THREE.Vector3().crossVectors(t, UP).normalize();
    const up = new THREE.Vector3().crossVectors(side, t).normalize();
    frames.push({ c: p, side, up, s });
  }
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const P = PROFILE.length;
  // perimeter coordinate for v
  const per: number[] = [0];
  for (let k = 1; k <= P; k++) {
    const a = PROFILE[k - 1];
    const b = PROFILE[k % P];
    per.push(per[k - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  let base = 0;
  for (let k = 0; k < P; k++) {
    const a = PROFILE[k];
    const b = PROFILE[(k + 1) % P];
    for (let i = 0; i < n; i++) {
      const f = frames[i];
      for (const [q, vv] of [
        [a, per[k]],
        [b, per[k + 1]],
      ] as const) {
        const v = f.c.clone().addScaledVector(f.side, q[0]).addScaledVector(f.up, q[1]);
        pos.push(v.x, v.y, v.z);
        uv.push(f.s * 1.6, vv * 3.0);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const a0 = base + i * 2;
      const b0 = base + i * 2 + 1;
      const a1 = base + (i + 1) * 2;
      const b1 = base + (i + 1) * 2 + 1;
      idx.push(a0, a1, b0, b0, a1, b1);
    }
    base += n * 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // ensure normals face outward of the closed profile (winding may be reversed)
  return g;
}

function endCap(s: number, flip: boolean): THREE.BufferGeometry {
  const shape = new THREE.Shape(PROFILE.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ShapeGeometry(shape);
  const { p, t } = trackPoint(s);
  const UP = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3().crossVectors(t, UP).normalize();
  const up = new THREE.Vector3().crossVectors(side, t).normalize();
  const m = new THREE.Matrix4().makeBasis(side, up, flip ? t.clone().negate() : t);
  m.setPosition(p);
  g.applyMatrix4(m);
  return g;
}

export const SpiralTrack: React.FC = () => {
  const { trackGeo, capA, capB, mat, colMat } = useMemo(() => {
    const { map, bump } = stoneTextures();
    const mat = new THREE.MeshPhysicalMaterial({
      map,
      bumpMap: bump,
      bumpScale: 0.6,
      roughness: 0.55,
      clearcoat: 0.25,
      clearcoatRoughness: 0.4,
      side: THREE.DoubleSide,
    });
    const colMap = map.clone();
    colMap.repeat.set(2, 3);
    colMap.needsUpdate = true;
    const colMat = new THREE.MeshPhysicalMaterial({ map: colMap, bumpMap: bump, bumpScale: 0.5, roughness: 0.6 });
    return {
      trackGeo: sweepTrack(-LEADIN, HELIX_LEN + RAMP_LEN, 0.035),
      capA: endCap(-LEADIN, true),
      capB: endCap(HELIX_LEN + RAMP_LEN, false),
      mat,
      colMat,
    };
  }, []);

  // spokes from the central column to the inner wall
  const spokes = useMemo(() => {
    const out: { pos: THREE.Vector3; rotY: number; len: number }[] = [];
    const per = 3;
    for (let k = 0; k <= HELIX.loops * per; k++) {
      const s = (k / (HELIX.loops * per)) * HELIX_LEN * 0.985 + 0.15;
      const { p } = trackPoint(Math.min(s, HELIX_LEN - 0.05));
      const dir = new THREE.Vector3(p.x - HELIX.cx, 0, p.z - HELIX.cz).normalize();
      const r0 = 0.27;
      const r1 = HELIX.R - 0.135;
      const mid = (r0 + r1) / 2;
      out.push({
        pos: new THREE.Vector3(HELIX.cx + dir.x * mid, p.y - 0.005, HELIX.cz + dir.z * mid),
        rotY: Math.atan2(dir.x, dir.z),
        len: r1 - r0 + 0.02,
      });
    }
    return out;
  }, []);

  const colTop = HELIX.top + 0.32;
  return (
    <group>
      <mesh geometry={trackGeo} material={mat} castShadow receiveShadow />
      <mesh geometry={capA} material={mat} castShadow receiveShadow />
      <mesh geometry={capB} material={mat} castShadow receiveShadow />
      {/* central stone column */}
      <mesh position={[HELIX.cx, colTop / 2, HELIX.cz]} material={colMat} castShadow receiveShadow>
        <cylinderGeometry args={[0.26, 0.3, colTop, 40]} />
      </mesh>
      <mesh position={[HELIX.cx, colTop + 0.03, HELIX.cz]} material={colMat} castShadow receiveShadow>
        <cylinderGeometry args={[0.34, 0.3, 0.06, 40]} />
      </mesh>
      <mesh position={[HELIX.cx, 0.04, HELIX.cz]} material={colMat} castShadow receiveShadow>
        <cylinderGeometry args={[0.55, 0.6, 0.08, 48]} />
      </mesh>
      {spokes.map((sp, i) => (
        <mesh key={i} position={sp.pos} rotation-y={sp.rotY} material={colMat} castShadow receiveShadow>
          <boxGeometry args={[0.05, 0.06, sp.len]} />
        </mesh>
      ))}
      {/* exit-ramp piers */}
      {[0.55, 1.15].map((x, i) => (
        <mesh key={i} position={[x, 0.45, LINE_Z]} material={colMat} castShadow receiveShadow>
          <boxGeometry args={[0.09, 0.9, 0.09]} />
        </mesh>
      ))}
    </group>
  );
};

const chrome = new THREE.MeshPhysicalMaterial({
  color: "#ffffff",
  metalness: 1,
  roughness: 0.035,
  envMapIntensity: 1.6,
  clearcoat: 1,
  clearcoatRoughness: 0.02,
});
export const Marble: React.FC<{ frame: number }> = ({ frame }) => {
  const m = marbleAt(frame);
  return (
    <mesh position={m.pos} quaternion={m.quat} material={chrome} castShadow receiveShadow>
      <sphereGeometry args={[MARBLE_R, 48, 32]} />
    </mesh>
  );
};
