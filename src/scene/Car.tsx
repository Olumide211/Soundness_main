// Glossy red die-cast toy car + its wooden platform, slope and plank.
import { useMemo } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { CAR, carAt, LINE_Z, PLATFORM, SLOPE, PLANK, RAMP_LEN } from "../sim/timeline";
import { lightWoodTexture } from "./textures";

const red = new THREE.MeshPhysicalMaterial({
  color: "#c3101c",
  metalness: 0.35,
  roughness: 0.22,
  clearcoat: 1,
  clearcoatRoughness: 0.04,
  envMapIntensity: 1.4,
});
const glass = new THREE.MeshPhysicalMaterial({
  color: "#0b0f14",
  metalness: 0.2,
  roughness: 0.05,
  clearcoat: 1,
  envMapIntensity: 1.5,
});
const chrome = new THREE.MeshPhysicalMaterial({ color: "#e8e8ea", metalness: 1, roughness: 0.12, envMapIntensity: 1.5 });
const rubber = new THREE.MeshPhysicalMaterial({ color: "#121212", roughness: 0.75 });
const headlight = new THREE.MeshPhysicalMaterial({ color: "#fff6dc", emissive: "#fff1c4", emissiveIntensity: 0.6, roughness: 0.1 });
const taillight = new THREE.MeshPhysicalMaterial({ color: "#7a0008", emissive: "#ff1a1a", emissiveIntensity: 0.35, roughness: 0.15 });
const black = new THREE.MeshPhysicalMaterial({ color: "#151515", roughness: 0.5, metalness: 0.3 });

const W = CAR.width;
const L = CAR.len;
const R = CAR.wheelR;

const Wheel: React.FC<{ x: number; z: number; angle: number }> = ({ x, z, angle }) => (
  <group position={[x, R, z]} rotation-z={-angle}>
    <mesh rotation-x={Math.PI / 2} material={rubber} castShadow>
      <cylinderGeometry args={[R, R, 0.05, 28]} />
    </mesh>
    <mesh rotation-x={Math.PI / 2} position={[0, 0, Math.sign(z) * 0.026]} material={chrome}>
      <cylinderGeometry args={[R * 0.6, R * 0.6, 0.004, 24]} />
    </mesh>
    {/* hub spokes make the rotation readable */}
    {[0, 1, 2, 3, 4].map((k) => (
      <mesh
        key={k}
        position={[0, 0, Math.sign(z) * 0.0285]}
        rotation-z={(k * Math.PI * 2) / 5}
        material={black}
      >
        <boxGeometry args={[R * 1.05, 0.007, 0.002]} />
      </mesh>
    ))}
  </group>
);

export const ToyCar: React.FC<{ frame: number }> = ({ frame }) => {
  const c = carAt(frame);
  const geos = useMemo(
    () => ({
      body: new RoundedBoxGeometry(L, 0.11, W, 4, 0.04),
      hood: new RoundedBoxGeometry(L * 0.94, 0.05, W * 0.92, 3, 0.022),
      cabin: new RoundedBoxGeometry(L * 0.46, 0.1, W * 0.84, 4, 0.035),
      roof: new RoundedBoxGeometry(L * 0.4, 0.022, W * 0.8, 3, 0.01),
    }),
    [],
  );
  const bodyY = R + 0.035;
  return (
    <group position={[c.cx, c.y, LINE_Z]} rotation-z={c.pitch}>
      <mesh geometry={geos.body} position={[0, bodyY + 0.055, 0]} material={red} castShadow receiveShadow />
      <mesh geometry={geos.hood} position={[0.01, bodyY + 0.115, 0]} material={red} castShadow />
      <mesh geometry={geos.cabin} position={[-0.05, bodyY + 0.175, 0]} material={glass} castShadow />
      <mesh geometry={geos.roof} position={[-0.055, bodyY + 0.226, 0]} material={red} castShadow />
      {/* bumpers */}
      <mesh position={[L / 2 + 0.004, bodyY + 0.03, 0]} material={chrome} castShadow>
        <boxGeometry args={[0.02, 0.025, W * 0.9]} />
      </mesh>
      <mesh position={[-L / 2 - 0.004, bodyY + 0.03, 0]} material={chrome} castShadow>
        <boxGeometry args={[0.02, 0.025, W * 0.9]} />
      </mesh>
      {/* grille + lights */}
      <mesh position={[L / 2 - 0.002, bodyY + 0.07, 0]} material={black}>
        <boxGeometry args={[0.012, 0.035, W * 0.45]} />
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[L / 2 - 0.004, bodyY + 0.075, s * W * 0.34]} rotation-z={Math.PI / 2} material={headlight}>
            <cylinderGeometry args={[0.018, 0.018, 0.012, 16]} />
          </mesh>
          <mesh position={[-L / 2 + 0.002, bodyY + 0.075, s * W * 0.34]} material={taillight}>
            <boxGeometry args={[0.012, 0.022, 0.05]} />
          </mesh>
        </group>
      ))}
      {/* side stripe */}
      {[-1, 1].map((s) => (
        <mesh key={"st" + s} position={[0, bodyY + 0.06, s * (W / 2 + 0.0015)]} material={chrome}>
          <boxGeometry args={[L * 0.7, 0.006, 0.002]} />
        </mesh>
      ))}
      {[
        [CAR.wheelBase / 2, W / 2 - 0.02],
        [CAR.wheelBase / 2, -W / 2 + 0.02],
        [-CAR.wheelBase / 2, W / 2 - 0.02],
        [-CAR.wheelBase / 2, -W / 2 + 0.02],
      ].map(([x, z], i) => (
        <Wheel key={i} x={x} z={z} angle={c.wheelAngle} />
      ))}
    </group>
  );
};

const boardWood = new THREE.MeshPhysicalMaterial({
  map: lightWoodTexture([176, 128, 82], 61),
  roughness: 0.45,
  clearcoat: 0.45,
  clearcoatRoughness: 0.3,
});
const blockWood = new THREE.MeshPhysicalMaterial({
  map: lightWoodTexture([140, 96, 58], 63),
  roughness: 0.5,
  clearcoat: 0.3,
});
const BOARD_T = 0.05;
const BOARD_W = 0.5;

export const CarTrack: React.FC = () => {
  const slopeLen = Math.hypot(SLOPE.x1 - SLOPE.x0, SLOPE.y0 - SLOPE.y1);
  const slopeAng = Math.atan2(SLOPE.y0 - SLOPE.y1, SLOPE.x1 - SLOPE.x0);
  const posts: [number, number][] = [
    [PLATFORM.x0 + 0.25, PLATFORM.y],
    [PLATFORM.x1 - 0.12, PLATFORM.y],
    [(SLOPE.x0 + SLOPE.x1) / 2, (SLOPE.y0 + SLOPE.y1) / 2],
    [PLANK.x0 + 0.1, PLANK.y],
    [(PLANK.x0 + PLANK.x1) / 2, PLANK.y],
    [PLANK.x1 - 0.12, PLANK.y],
  ];
  return (
    <group>
      {/* platform */}
      <mesh position={[(PLATFORM.x0 + PLATFORM.x1) / 2, PLATFORM.y - BOARD_T / 2, LINE_Z]} material={boardWood} castShadow receiveShadow>
        <boxGeometry args={[PLATFORM.x1 - PLATFORM.x0, BOARD_T, BOARD_W]} />
      </mesh>
      {/* slope */}
      <group position={[(SLOPE.x0 + SLOPE.x1) / 2, (SLOPE.y0 + SLOPE.y1) / 2, LINE_Z]} rotation-z={-slopeAng}>
        <mesh position={[0, -BOARD_T / 2, 0]} material={boardWood} castShadow receiveShadow>
          <boxGeometry args={[slopeLen + 0.02, BOARD_T, BOARD_W]} />
        </mesh>
      </group>
      {/* plank */}
      <mesh position={[(PLANK.x0 + PLANK.x1) / 2, PLANK.y - BOARD_T / 2, LINE_Z]} material={boardWood} castShadow receiveShadow>
        <boxGeometry args={[PLANK.x1 - PLANK.x0, BOARD_T, BOARD_W]} />
      </mesh>
      {/* side rails on the plank */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(PLATFORM.x0 + PLANK.x1) / 2, 0, LINE_Z + s * (BOARD_W / 2 - 0.015)]} visible={false}>
          <boxGeometry args={[0.01, 0.01, 0.01]} />
        </mesh>
      ))}
      {posts.map(([x, top], i) => (
        <mesh key={i} position={[x, (top - BOARD_T) / 2, LINE_Z]} material={blockWood} castShadow receiveShadow>
          <boxGeometry args={[0.12, top - BOARD_T, 0.32]} />
        </mesh>
      ))}
      {/* end stop block marks where the ramp meets the platform */}
      <mesh position={[RAMP_LEN + 0.005, PLATFORM.y - BOARD_T - 0.02, LINE_Z]} material={blockWood} castShadow receiveShadow>
        <boxGeometry args={[0.04, 0.04, BOARD_W]} />
      </mesh>
    </group>
  );
};
