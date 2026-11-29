import * as THREE from "three";
import { LEVER } from "../sim/dominoes";
import { LEVER_BASE_Z, LEVER_DIR, leverBetaF, dominoPlacements } from "../sim/timeline";
import { lightWoodTexture } from "./textures";
import { DOM_T } from "../sim/dominoes";
import { clamp, easeOutCubic, smoothstep } from "../sim/util";

const wood = new THREE.MeshPhysicalMaterial({
  map: lightWoodTexture([188, 142, 92], 21),
  roughness: 0.42,
  clearcoat: 0.5,
  clearcoatRoughness: 0.3,
});
const darkWood = new THREE.MeshPhysicalMaterial({
  map: lightWoodTexture([120, 78, 46], 23),
  roughness: 0.45,
  clearcoat: 0.4,
});
const brass = new THREE.MeshPhysicalMaterial({ color: "#c9a046", metalness: 1, roughness: 0.25 });

const tilt = Math.atan2(LEVER_DIR.y, LEVER_DIR.f); // angle of the arm above horizontal
const armLen = LEVER_DIR.nearLen + LEVER.farLen;
const armCenter = (LEVER.farLen - LEVER_DIR.nearLen) / 2; // along arm, from pivot

export const Lever: React.FC<{ frame: number }> = ({ frame }) => {
  const beta = leverBetaF(frame);
  const pivotZ = LEVER_BASE_Z - LEVER.pivotF;
  return (
    <group>
      {/* posts (A-frame) either side of the arm */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.065, LEVER.pivotY / 2, pivotZ]} material={darkWood} castShadow receiveShadow>
          <boxGeometry args={[0.04, LEVER.pivotY + 0.06, 0.07]} />
        </mesh>
      ))}
      <mesh position={[0, 0.02, pivotZ]} material={darkWood} castShadow receiveShadow>
        <boxGeometry args={[0.26, 0.04, 0.3]} />
      </mesh>
      {/* pivot pin */}
      <mesh position={[0, LEVER.pivotY, pivotZ]} rotation-z={Math.PI / 2} material={brass} castShadow>
        <cylinderGeometry args={[0.012, 0.012, 0.2, 12]} />
      </mesh>
      {/* rotating arm: rotation.x = beta pushes near end down / lifts the gate */}
      <group position={[0, LEVER.pivotY, pivotZ]} rotation-x={beta}>
        <group rotation-x={tilt}>
          <mesh position={[0, 0, -armCenter]} material={wood} castShadow receiveShadow>
            <boxGeometry args={[0.05, 0.045, armLen]} />
          </mesh>
          {/* near-end paddle the domino lands on */}
          <mesh position={[0, -0.005, LEVER_DIR.nearLen - 0.02]} material={wood} castShadow receiveShadow>
            <boxGeometry args={[0.22, 0.03, 0.06]} />
          </mesh>
        </group>
        {/* gate plate hanging from the far end (kept vertical in the arm frame) */}
        <group position={[0, LEVER_DIR.y * LEVER.farLen, -LEVER_DIR.f * LEVER.farLen]}>
          <mesh position={[0, -0.1, 0]} material={wood} castShadow receiveShadow>
            <boxGeometry args={[0.028, 0.2, 0.12]} />
          </mesh>
          <mesh position={[0, 0, 0]} rotation-z={Math.PI / 2} material={brass} castShadow>
            <cylinderGeometry args={[0.009, 0.009, 0.07, 10]} />
          </mesh>
        </group>
      </group>
    </group>
  );
};

// Fingertip-sized wooden peg that nudges the first domino.
const pegWood = new THREE.MeshPhysicalMaterial({
  map: lightWoodTexture([196, 146, 92], 27),
  roughness: 0.55,
  clearcoat: 0.15,
  clearcoatRoughness: 0.5,
  envMapIntensity: 0.35,
});
export const PEG_Y = 0.38;
const PEG_R = 0.045;
const PEG_LEN = 1.2;
import { dominoAngle } from "../sim/timeline";

/** Contact position (along fwd from domino-0 pivot) of its back face at peg height. */
function faceX(theta: number) {
  const v = (PEG_Y - DOM_T * Math.sin(theta)) / Math.cos(theta);
  return -DOM_T * Math.cos(theta) + v * Math.sin(theta);
}
export function pegTipX(frame: number): number {
  const x0 = faceX(0) - PEG_R;
  const D = 0.45;
  let path: number;
  if (frame <= 30) {
    const u = clamp(frame / 30, 0, 1);
    path = x0 - D * (1 - u * u);
  } else if (frame <= 60) {
    const t = (frame - 30) / 30;
    const v = (2 * D) / 1; // units per second at contact
    const a = 4.2;
    const tt = Math.min(t, v / a);
    path = x0 + v * tt - 0.5 * a * tt * tt;
  } else {
    const t = (2 * D) / 4.2;
    const top = x0 + 0.9 * t - 0.5 * 4.2 * t * t;
    path = top - 0.55 * easeOutCubic(smoothstep(70, 140, frame) * 1.0);
  }
  const th = dominoAngle(0, frame);
  return Math.min(path, faceX(th) - PEG_R);
}

export const Peg: React.FC<{ frame: number }> = ({ frame }) => {
  const d0 = dominoPlacements[0];
  const pivot = d0.pos.clone().addScaledVector(d0.fwd, DOM_T / 2);
  const tip = pegTipX(frame);
  return (
    <group position={pivot} rotation-y={d0.yaw}>
      <group position={[0, PEG_Y, tip]}>
        <mesh position={[0, 0, -PEG_LEN / 2]} rotation-x={Math.PI / 2} material={pegWood} castShadow receiveShadow>
          <cylinderGeometry args={[PEG_R, PEG_R, PEG_LEN, 24]} />
        </mesh>
        <mesh rotation-x={Math.PI / 2} material={pegWood} castShadow receiveShadow>
          <sphereGeometry args={[PEG_R, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
      </group>
    </group>
  );
};
