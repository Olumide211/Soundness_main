// Instanced debris renderer with geometric motion blur (instances are
// stretched along their velocity by the distance travelled in a 180° shutter).
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { cycleStart, SLOW_A, SLOW_B } from "../sim/timeline";
import { DebrisSampler, ParticleState } from "./debris";

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Matrix4();
const _st = new THREE.Matrix4();
const _v = new THREE.Vector3();

export const InstancedDebris: React.FC<{
  frame: number;
  k: number;
  sampler: DebrisSampler;
  count: number;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  scales: number[]; // per-instance uniform scale
  shapeScale?: [number, number, number];
  blur?: number;
  castShadow?: boolean;
}> = ({ frame, k, sampler, count, geometry, material, scales, shapeScale = [1, 1, 1], blur = 1, castShadow = true }) => {
  const ref = useRef<THREE.InstancedMesh>(null);
  const st = useMemo<ParticleState>(
    () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), alive: false, fade: 1 }),
    [],
  );
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const L = frame - cycleStart(k);
    const simRate = L >= SLOW_A && L < SLOW_B ? 0.5 : 1;
    for (let i = 0; i < count; i++) {
      sampler(frame, i, st);
      if (!st.alive) {
        _m.makeScale(0, 0, 0);
        mesh.setMatrixAt(i, _m);
        continue;
      }
      const sc = scales[i] * st.fade;
      _q.setFromEuler(st.rot);
      _m.compose(st.pos, _q, new THREE.Vector3(sc * shapeScale[0], sc * shapeScale[1], sc * shapeScale[2]));
      // motion blur stretch along velocity
      const speed = st.vel.length();
      const blurLen = speed * (simRate / 30) * 0.5 * blur;
      const stretch = 1 + blurLen / Math.max(2 * scales[i], 1e-4);
      if (stretch > 1.02) {
        _v.copy(st.vel).normalize();
        const a = stretch - 1;
        _s.set(
          1 + a * _v.x * _v.x, a * _v.x * _v.y, a * _v.x * _v.z, 0,
          a * _v.y * _v.x, 1 + a * _v.y * _v.y, a * _v.y * _v.z, 0,
          a * _v.z * _v.x, a * _v.z * _v.y, 1 + a * _v.z * _v.z, 0,
          0, 0, 0, 1,
        );
        // stretch about the particle centre: T * S * T^-1 * M
        _st.makeTranslation(st.pos.x, st.pos.y, st.pos.z);
        const inv = new THREE.Matrix4().makeTranslation(-st.pos.x, -st.pos.y, -st.pos.z);
        _m.premultiply(inv).premultiply(_s).premultiply(_st);
      }
      mesh.setMatrixAt(i, _m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, count]}
      castShadow={castShadow}
      receiveShadow
      frustumCulled={false}
    />
  );
};
