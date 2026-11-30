// Wooden mousetrap with metal U-bar, coil springs, catch and trigger paddle;
// the small wooden ball; the brass bell on its stand with a pendulum striker.
import { useMemo } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  TRAP, LINE_Z, barAngle, catchAngle, pedalTilt, trapJump, BALL_R, ballState,
  BELL, STRIKER, strikerAngle, bellSwing, bellShimmer,
} from "../sim/timeline";
import { lightWoodTexture } from "./textures";

const trapWood = new THREE.MeshPhysicalMaterial({
  map: lightWoodTexture([182, 142, 96], 71),
  roughness: 0.55,
  clearcoat: 0.15,
  envMapIntensity: 0.5,
});
const steel = new THREE.MeshPhysicalMaterial({ color: "#c9ccd1", metalness: 1, roughness: 0.22, envMapIntensity: 1.3 });
const ballWood = new THREE.MeshPhysicalMaterial({
  map: lightWoodTexture([198, 140, 82], 73),
  roughness: 0.35,
  clearcoat: 0.8,
  clearcoatRoughness: 0.15,
});

function tube(points: THREE.Vector3[], r: number, closed = false, seg = 64) {
  const c = new THREE.CatmullRomCurve3(points, closed, "catmullrom", 0.1);
  return new THREE.TubeGeometry(c, seg, r, 10, closed);
}

export const Mousetrap: React.FC<{ frame: number }> = ({ frame }) => {
  const geo = useMemo(() => {
    const base = new RoundedBoxGeometry(TRAP.len, TRAP.thick, TRAP.width, 3, 0.008);
    // U-shaped kill bar, pointing towards local -x in its rest frame
    const r = TRAP.barR;
    const hw = 0.17;
    const bar = tube(
      [
        new THREE.Vector3(0, 0, hw),
        new THREE.Vector3(-r * 0.5, 0, hw),
        new THREE.Vector3(-r + 0.03, 0, hw),
        new THREE.Vector3(-r, 0, hw - 0.03),
        new THREE.Vector3(-r, 0, 0),
        new THREE.Vector3(-r, 0, -hw + 0.03),
        new THREE.Vector3(-r + 0.03, 0, -hw),
        new THREE.Vector3(-r * 0.5, 0, -hw),
        new THREE.Vector3(0, 0, -hw),
      ],
      0.0065,
      false,
      120,
    );
    // flicker wire: continues past the bar end then bends (local +y = down when sprung)
    const flick = tube(
      [
        new THREE.Vector3(-r, 0, 0),
        new THREE.Vector3(-r - 0.08, 0, 0),
        new THREE.Vector3(-TRAP.flickLen + 0.01, 0.005, 0),
        new THREE.Vector3(-TRAP.flickLen, TRAP.flickBend * 0.6, 0),
        new THREE.Vector3(-TRAP.flickLen, TRAP.flickBend, 0),
      ],
      0.0055,
      false,
      40,
    );
    // coil springs around the axis
    const coil = (z0: number, dir: number) => {
      const pts: THREE.Vector3[] = [];
      const turns = 5;
      for (let k = 0; k <= turns * 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * 0.022, Math.sin(a) * 0.022, z0 + dir * (k / (turns * 24)) * 0.06));
      }
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 200, 0.0045, 6, false);
    };
    const catchWire = tube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.035, 0.02, 0),
        new THREE.Vector3(0.07, 0.025, 0),
        new THREE.Vector3(0.08, 0.012, 0),
      ],
      0.004,
      false,
      24,
    );
    return { base, bar, flick, coilA: coil(0.12, -1), coilB: coil(-0.12, 1), catchWire };
  }, []);
  const a = barAngle(frame);
  const j = trapJump(frame);
  const pedalPivotX = TRAP.pedalX;
  const paddleLen = pedalPivotX - TRAP.paddleTip;
  const paddleRise = 0.032;
  return (
    <group position={[j.x, j.y, LINE_Z]} rotation-z={j.rot}>
      <mesh geometry={geo.base} position={[TRAP.x0 + TRAP.len / 2, TRAP.thick / 2, 0]} material={trapWood} castShadow receiveShadow />
      {/* staples holding the axis */}
      {[0.2, -0.2].map((z) => (
        <mesh key={z} position={[TRAP.axisX, TRAP.axisY - 0.004, z]} material={steel} castShadow>
          <torusGeometry args={[0.012, 0.0035, 6, 16, Math.PI]} />
        </mesh>
      ))}
      <group position={[TRAP.axisX, TRAP.axisY, 0]}>
        <mesh geometry={geo.coilA} material={steel} castShadow />
        <mesh geometry={geo.coilB} material={steel} castShadow />
        <mesh rotation-x={Math.PI / 2} material={steel}>
          <cylinderGeometry args={[0.005, 0.005, 0.42, 8]} />
        </mesh>
        {/* kill bar rotates about the spring axis (local z) */}
        <group rotation-z={-a}>
          <mesh geometry={geo.bar} material={steel} castShadow />
          <mesh geometry={geo.flick} material={steel} castShadow />
          <mesh position={[-TRAP.flickLen, TRAP.flickBend, 0]} material={steel} castShadow>
            <sphereGeometry args={[0.012, 12, 8]} />
          </mesh>
        </group>
      </group>
      {/* catch wire hinged at the -x end */}
      <group position={[TRAP.x0 + 0.03, TRAP.thick + 0.005, 0]} rotation-z={catchAngle(frame)}>
        <mesh geometry={geo.catchWire} material={steel} castShadow />
      </group>
      {/* bait pedal + wooden trigger paddle reaching out towards the books */}
      <group position={[pedalPivotX, TRAP.thick + 0.016, 0]} rotation-z={pedalTilt(frame)}>
        <mesh position={[0.02, -0.004, 0]} material={steel} castShadow receiveShadow>
          <boxGeometry args={[0.11, 0.006, 0.12]} />
        </mesh>
        <group rotation-z={-Math.atan2(paddleRise, paddleLen)}>
          <mesh position={[-paddleLen / 2, 0.0, 0]} rotation-z={0} material={trapWood} castShadow receiveShadow>
            <boxGeometry args={[paddleLen, 0.012, 0.1]} />
          </mesh>
        </group>
      </group>
    </group>
  );
};

export const WoodBall: React.FC<{ frame: number }> = ({ frame }) => {
  const b = ballState(frame);
  return (
    <mesh position={[b.x, BALL_R, LINE_Z]} rotation-z={-b.roll} material={ballWood} castShadow receiveShadow>
      <sphereGeometry args={[BALL_R, 40, 28]} />
    </mesh>
  );
};

// ---------------- Bell ----------------
const standWood = new THREE.MeshPhysicalMaterial({
  map: lightWoodTexture([120, 74, 42], 81),
  roughness: 0.38,
  clearcoat: 0.7,
  clearcoatRoughness: 0.18,
});
const darkBrass = new THREE.MeshPhysicalMaterial({ color: "#a37a2c", metalness: 1, roughness: 0.3 });

function bellProfile(): THREE.Vector2[] {
  const outer: [number, number][] = [
    [0.0, 0.0], [0.05, 0.0], [0.09, -0.012], [0.125, -0.05], [0.145, -0.12], [0.158, -0.21],
    [0.178, -0.31], [0.215, -0.4], [0.262, -0.46], [0.296, -0.49], [0.305, -0.5],
  ];
  const inner: [number, number][] = [
    [0.288, -0.5], [0.25, -0.462], [0.2, -0.4], [0.163, -0.31], [0.143, -0.21], [0.13, -0.12],
    [0.11, -0.055], [0.075, -0.03], [0.0, -0.025],
  ];
  return [...outer, ...inner].map(([r, y]) => new THREE.Vector2(r, y));
}

export const BellStand: React.FC<{ frame: number }> = ({ frame }) => {
  const sh = bellShimmer(frame);
  const bellMat = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: "#d2a24c",
        metalness: 1,
        roughness: 0.2,
        clearcoat: 0.4,
        clearcoatRoughness: 0.1,
        envMapIntensity: 1.5,
        emissive: new THREE.Color("#ffb347"),
        emissiveIntensity: 0,
        side: THREE.DoubleSide,
      }),
    [],
  );
  bellMat.emissiveIntensity = 0.04 + 1.35 * sh;
  bellMat.roughness = 0.2 - 0.06 * sh;
  const bellGeo = useMemo(() => new THREE.LatheGeometry(bellProfile(), 96), []);
  const gamma = strikerAngle(frame);
  const swing = bellSwing(frame);
  const postZ = 0.5;
  const crossY = 1.66;
  const baseX0 = STRIKER.rodX + 0.17;
  const baseX1 = BELL.x + 0.45;
  const rodLen = STRIKER.pivotY - STRIKER.paddleTop;
  return (
    <group>
      {/* base */}
      <mesh position={[(baseX0 + baseX1) / 2, 0.022, BELL.z]} material={standWood} castShadow receiveShadow>
        <boxGeometry args={[baseX1 - baseX0, 0.044, 1.18]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[BELL.x, (crossY + 0.044) / 2, BELL.z + s * postZ]} material={standWood} castShadow receiveShadow>
          <boxGeometry args={[0.07, crossY - 0.044, 0.07]} />
        </mesh>
      ))}
      <mesh position={[BELL.x, crossY + 0.035, BELL.z]} material={standWood} castShadow receiveShadow>
        <boxGeometry args={[0.09, 0.07, 2 * postZ + 0.12]} />
      </mesh>
      {/* striker arm reaching back from the crossbar */}
      <mesh position={[(BELL.x + STRIKER.rodX) / 2 - 0.02, crossY + 0.035, BELL.z]} material={standWood} castShadow receiveShadow>
        <boxGeometry args={[BELL.x - STRIKER.rodX + 0.1, 0.05, 0.06]} />
      </mesh>
      {/* bell yoke */}
      <mesh position={[BELL.x, (crossY + BELL.hangY) / 2, BELL.z]} material={darkBrass} castShadow>
        <cylinderGeometry args={[0.018, 0.018, crossY - BELL.hangY + 0.02, 12]} />
      </mesh>
      {/* bell (rocks about its hanging point) */}
      <group position={[BELL.x, BELL.hangY, BELL.z]} rotation-z={swing}>
        <mesh position={[0, 0.03, 0]} rotation-y={Math.PI / 2} material={darkBrass} castShadow>
          <torusGeometry args={[0.03, 0.009, 10, 24]} />
        </mesh>
        <mesh geometry={bellGeo} position={[0, 0, 0]} material={bellMat} castShadow receiveShadow />
      </group>
      {/* pendulum striker: brass rod, hammer, wooden paddle */}
      <group position={[STRIKER.rodX, STRIKER.pivotY, BELL.z]} rotation-z={gamma}>
        <mesh rotation-x={Math.PI / 2} material={darkBrass}>
          <cylinderGeometry args={[0.014, 0.014, 0.08, 12]} />
        </mesh>
        <mesh position={[0, -rodLen / 2, 0]} material={darkBrass} castShadow>
          <cylinderGeometry args={[0.008, 0.008, rodLen, 10]} />
        </mesh>
        <mesh position={[0.008, -(STRIKER.pivotY - STRIKER.hammerY), 0]} rotation-z={Math.PI / 2} material={darkBrass} castShadow>
          <cylinderGeometry args={[0.006, 0.006, 0.02, 8]} />
        </mesh>
        <mesh position={[0.015 + 0.0, -(STRIKER.pivotY - STRIKER.hammerY), 0]} material={bellMat} castShadow>
          <sphereGeometry args={[0.035, 24, 16]} />
        </mesh>
        <mesh
          position={[0, -(STRIKER.pivotY - (STRIKER.paddleBottom + STRIKER.paddleTop) / 2), 0]}
          material={standWood}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[0.06, STRIKER.paddleTop - STRIKER.paddleBottom, 0.16]} />
        </mesh>
      </group>
    </group>
  );
};
