// The hydraulic press: yellow bolted frame, crosshead, main cylinder with
// chrome piston rod, guide pistons, brushed-steel ram with hazard stripes,
// cracking ram plate, anvil plate, feed chute, scraper arm, debris slot.
import { useMemo } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  BED_TOP, PLATE_T, PLATE_Y, PLATE_W, PLATE_D, RAM, DIE, COLUMN_X, SLOT_X0, BLADE, CHUTE,
  ramBottomY, bladeAt, pressure, cycleAt, DIA, CONTACT_S, frameOfSim,
} from "../sim/timeline";
import { clamp, mulberry32, smoothstep } from "../sim/util";
import { PressMaterials } from "./materials";
import { crackMaterial, crackTexture, hazardTexture } from "./decals";

const CROSS_Y = 2.06;
const rb = (w: number, h: number, d: number, r = 0.008) => new RoundedBoxGeometry(w, h, d, 3, r);

/** Ram vibration under strain (deterministic). */
export function ramShake(frame: number): THREE.Vector3 {
  const p = pressure(frame);
  const c = cycleAt(frame);
  let amp = 0;
  if (c.spec.kind === "diamond" && c.tau >= 0 && c.tau < DIA.liftTau) {
    amp = 0.0006 + 0.0016 * clamp(c.tau / DIA.crackTau, 0, 1);
    const sinceCrack = c.tau - DIA.crackTau;
    if (sinceCrack >= 0) amp += 0.004 * Math.exp(-sinceCrack / 4);
  } else if (c.tau >= 0 && c.tau < 4) {
    amp = 0.0012 * (1 - c.tau / 4);
  }
  amp *= p > 0 ? 1 : 0;
  const f = frame;
  return new THREE.Vector3(
    amp * Math.sin(f * 2.31 + 0.4) * Math.cos(f * 0.77),
    amp * 0.5 * Math.sin(f * 3.17 + 1.1),
    amp * Math.sin(f * 1.93 + 2.2),
  );
}

const Bolt: React.FC<{ p: [number, number, number]; rot?: [number, number, number]; m: THREE.Material }> = ({ p, rot = [0, 0, 0], m }) => (
  <group position={p} rotation={rot}>
    <mesh material={m} castShadow>
      <cylinderGeometry args={[0.016, 0.016, 0.012, 6]} />
    </mesh>
    <mesh position={[0, 0.008, 0]} material={m} castShadow>
      <cylinderGeometry args={[0.022, 0.022, 0.004, 20]} />
    </mesh>
  </group>
);

export const Press: React.FC<{ frame: number; mats: PressMaterials }> = ({ frame, mats }) => {
  const geos = useMemo(
    () => ({
      bed: rb(1.22, BED_TOP, 0.82, 0.02),
      anvil: rb(PLATE_W, PLATE_T, PLATE_D, 0.006),
      column: rb(0.15, CROSS_Y - BED_TOP, 0.15, 0.012),
      flange: rb(0.24, 0.03, 0.24, 0.006),
      cross: rb(1.22, 0.26, 0.42, 0.018),
      ramBody: rb(RAM.w, RAM.h, RAM.d, 0.012),
      ramPlate: rb(RAM.w - 0.02, RAM.plateT, RAM.d - 0.02, 0.004),
      die: rb(DIE.w, DIE.h - DIE.faceT, DIE.d, 0.006),
      dieFace: rb(DIE.w + 0.004, DIE.faceT, DIE.d + 0.004, 0.003),
    }),
    [],
  );
  const hazard = useMemo(() => {
    const t = hazardTexture();
    return new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.55, metalness: 0.2, clearcoat: 0.5, clearcoatRoughness: 0.3 });
  }, []);
  const crack = useMemo(() => crackMaterial(crackTexture(907), new THREE.Color(4, 1.4, 0.3)), []);
  const steelBolt = useMemo(
    () => new THREE.MeshPhysicalMaterial({ color: "#8d9096", metalness: 1, roughness: 0.35, envMapIntensity: 1.3 }),
    [],
  );
  const slotMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#050505", roughness: 1 }), []);

  const dieBottom = ramBottomY(frame);
  const bottom = dieBottom + DIE.h; // ram body plate bottom
  const shake = ramShake(frame);
  // crack progress on the ram plate during the diamond strain
  const crackStart = frameOfSim(7, CONTACT_S + DIA.crackTau);
  const prog = frame < crackStart - 6 ? 0 : clamp(0.04 + (frame - (crackStart - 6)) / 14, 0, 1) * (frame < crackStart ? 0.18 : 1);
  crack.uniforms.progress.value = prog;
  crack.uniforms.heat.value = frame >= crackStart ? Math.exp(-(frame - crackStart) / 20) : 0;

  const blade = bladeAt(frame);
  const ramTop = bottom + RAM.plateT + RAM.h;
  const rodLen = CROSS_Y - 0.06 - ramTop;
  const chuteLen = Math.hypot(CHUTE.z1 - CHUTE.z0, CHUTE.y0 - CHUTE.y1);
  const chuteAng = Math.atan2(CHUTE.y0 - CHUTE.y1, CHUTE.z1 - CHUTE.z0);

  return (
    <group>
      {/* bed */}
      <mesh geometry={geos.bed} position={[0, BED_TOP / 2, 0]} material={mats.paintWide} castShadow receiveShadow />
      {/* debris slot (dark opening) on the bed top, right of the anvil */}
      <mesh position={[SLOT_X0 + 0.07, BED_TOP + 0.0008, 0]} rotation-x={-Math.PI / 2} material={slotMat}>
        <planeGeometry args={[0.13, PLATE_D - 0.04]} />
      </mesh>
      {/* anvil plate */}
      <mesh geometry={geos.anvil} position={[0, BED_TOP + PLATE_T / 2, 0]} material={mats.anvil} castShadow receiveShadow />
      {/* columns with bolted flanges */}
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh geometry={geos.column} position={[s * COLUMN_X, (BED_TOP + CROSS_Y) / 2, 0]} material={mats.paint} castShadow receiveShadow />
          <mesh geometry={geos.flange} position={[s * COLUMN_X, BED_TOP + 0.015, 0]} material={mats.paint} castShadow receiveShadow />
          <mesh geometry={geos.flange} position={[s * COLUMN_X, CROSS_Y - 0.015, 0]} material={mats.paint} castShadow receiveShadow />
          {[-1, 1].flatMap((a) =>
            [-1, 1].map((b) => (
              <group key={`${a}${b}`}>
                <Bolt p={[s * COLUMN_X + a * 0.09, BED_TOP + 0.036, b * 0.09]} m={steelBolt} />
                <Bolt p={[s * COLUMN_X + a * 0.09, CROSS_Y - 0.036, b * 0.09]} rot={[Math.PI, 0, 0]} m={steelBolt} />
              </group>
            )),
          )}
        </group>
      ))}
      {/* crosshead + main cylinder */}
      <mesh geometry={geos.cross} position={[0, CROSS_Y + 0.13, 0]} material={mats.paintWide} castShadow receiveShadow />
      {[-0.5, -0.3, 0.3, 0.5].map((x) => (
        <Bolt key={x} p={[x, CROSS_Y + 0.266, 0.12]} m={steelBolt} />
      ))}
      <mesh position={[0, CROSS_Y - 0.17, 0]} material={mats.darkSteel} castShadow receiveShadow>
        <cylinderGeometry args={[0.125, 0.125, 0.34, 48]} />
      </mesh>
      <mesh position={[0, CROSS_Y - 0.345, 0]} material={mats.chrome} castShadow>
        <cylinderGeometry args={[0.135, 0.135, 0.025, 48]} />
      </mesh>
      {/* guide sleeves */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.21, CROSS_Y - 0.08, 0]} material={mats.darkSteel} castShadow>
          <cylinderGeometry args={[0.04, 0.04, 0.16, 32]} />
        </mesh>
      ))}

      {/* moving assembly (ram, rods), vibrates under strain */}
      <group position={shake}>
        {/* main chrome piston rod */}
        <mesh position={[0, ramTop + rodLen / 2, 0]} material={mats.chrome} castShadow>
          <cylinderGeometry args={[0.068, 0.068, rodLen, 48]} />
        </mesh>
        {/* chrome guide pistons */}
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 0.21, ramTop + (CROSS_Y - 0.16 - ramTop) / 2, 0]} material={mats.chrome} castShadow>
            <cylinderGeometry args={[0.024, 0.024, CROSS_Y - 0.16 - ramTop, 24]} />
          </mesh>
        ))}
        {/* ram body */}
        <mesh geometry={geos.ramBody} position={[0, bottom + RAM.plateT + RAM.h / 2, 0]} material={mats.ram} castShadow receiveShadow />
        {/* hazard-stripe edge on front & sides */}
        <mesh position={[0, bottom + RAM.plateT + 0.03, RAM.d / 2 + 0.0012]} material={hazard}>
          <planeGeometry args={[RAM.w - 0.02, 0.05]} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * (RAM.w / 2 + 0.0012), bottom + RAM.plateT + 0.03, 0]} rotation-y={(s * Math.PI) / 2} material={hazard}>
            <planeGeometry args={[RAM.d - 0.02, 0.05]} />
          </mesh>
        ))}
        {/* ram base plate */}
        <mesh geometry={geos.ramPlate} position={[0, bottom + RAM.plateT / 2, 0]} material={mats.ramSide} castShadow receiveShadow />
        {/* pressing die + its hardened face plate (this is what cracks on the diamond) */}
        <mesh geometry={geos.die} position={[0, dieBottom + DIE.faceT + (DIE.h - DIE.faceT) / 2, 0]} material={mats.darkSteel} castShadow receiveShadow />
        {[-1, 1].flatMap((a) => [-1, 1].map((b) => (
          <mesh key={`${a}${b}`} position={[a * 0.068, dieBottom + DIE.h - 0.012, b * (DIE.d / 2 + 0.002)]} rotation-x={(b * Math.PI) / 2} material={steelBolt}>
            <cylinderGeometry args={[0.008, 0.008, 0.006, 6]} />
          </mesh>
        )))}
        <mesh geometry={geos.dieFace} position={[0, dieBottom + DIE.faceT / 2, 0]} material={mats.ramSide} castShadow receiveShadow />
        <mesh position={[0, dieBottom - 0.0005, 0]} rotation-x={Math.PI / 2} material={crack} visible={prog > 0}>
          <planeGeometry args={[DIE.w, DIE.d]} />
        </mesh>
        {[0, 1, 2, 3].map((i) => (
          <mesh key={i} position={[Math.sin((i * Math.PI) / 2) * (DIE.w / 2 + 0.0026), dieBottom + DIE.faceT / 2, Math.cos((i * Math.PI) / 2) * (DIE.d / 2 + 0.0026)]} rotation-y={(i * Math.PI) / 2} material={crack} visible={prog > 0.25}>
            <planeGeometry args={[DIE.w, DIE.faceT]} />
          </mesh>
        ))}
      </group>

      {/* feed chute (stainless U channel) */}
      <group position={[0, PLATE_Y + (CHUTE.y0 + CHUTE.y1) / 2, (CHUTE.z0 + CHUTE.z1) / 2]} rotation-x={chuteAng}>
        <mesh position={[0, -0.006, 0]} material={mats.chrome} castShadow receiveShadow>
          <boxGeometry args={[0.17, 0.006, chuteLen]} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 0.088, 0.03, 0]} material={mats.darkSteel} castShadow receiveShadow>
            <boxGeometry args={[0.006, 0.07, chuteLen]} />
          </mesh>
        ))}
      </group>
      <mesh position={[0, (PLATE_Y + CHUTE.y0 - 0.06) / 2, CHUTE.z0 + 0.04]} material={mats.darkSteel} castShadow receiveShadow>
        <boxGeometry args={[0.04, PLATE_Y + CHUTE.y0 - 0.06, 0.04]} />
      </mesh>

      {/* scraper: rail on the bed front, carriage, arm, rubber-edged blade */}
      <mesh position={[0, BED_TOP - 0.03, PLATE_D / 2 + 0.09]} material={mats.chrome} castShadow>
        <boxGeometry args={[1.0, 0.03, 0.03]} />
      </mesh>
      <group position={[blade.x, 0, 0]}>
        <mesh position={[0, BED_TOP - 0.03, PLATE_D / 2 + 0.09]} material={mats.darkSteel} castShadow>
          <boxGeometry args={[0.08, 0.06, 0.06]} />
        </mesh>
        <group position={[0, PLATE_Y + blade.lift, 0]}>
          <mesh position={[0, 0.04, PLATE_D / 2 + 0.05]} material={mats.darkSteel} castShadow>
            <boxGeometry args={[0.025, 0.025, 0.1]} />
          </mesh>
          <mesh position={[0, 0.0, PLATE_D / 2 + 0.09]} material={mats.darkSteel} castShadow>
            <boxGeometry args={[0.025, 0.1, 0.025]} />
          </mesh>
          <mesh position={[0, 0.028, 0]} material={mats.ramSide} castShadow receiveShadow>
            <boxGeometry args={[0.012, 0.05, BLADE.len]} />
          </mesh>
          <mesh position={[0.0, 0.004, 0]} material={slotMat} castShadow>
            <boxGeometry args={[0.016, 0.008, BLADE.len]} />
          </mesh>
        </group>
      </group>
    </group>
  );
};

/** Anvil hairline cracks around the diamond (appear with the ram crack). */
export const AnvilCracks: React.FC<{ frame: number }> = ({ frame }) => {
  const mat = useMemo(() => crackMaterial(crackTexture(533, 512), new THREE.Color(2.5, 0.9, 0.2)), []);
  const crackStart = frameOfSim(7, CONTACT_S + DIA.crackTau);
  mat.uniforms.progress.value = smoothstep(crackStart - 2, crackStart + 20, frame) * 0.75;
  mat.uniforms.heat.value = frame >= crackStart ? 0.5 * Math.exp(-(frame - crackStart) / 15) : 0;
  return (
    <mesh position={[0, PLATE_Y + 0.0006, 0]} rotation-x={-Math.PI / 2} material={mat} visible={frame >= crackStart - 2}>
      <planeGeometry args={[0.22, 0.22]} />
    </mesh>
  );
};
export { mulberry32 };
