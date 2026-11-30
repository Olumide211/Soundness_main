// Crushes 5-8: gummy bear, soda can, wooden block, diamond.
import { useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { OBJECTS, PLATE_Y, CONTACT_S, DIA, cycleStart, simOf, ramBottomY } from "../sim/timeline";
import { clamp, mulberry32, SEED, easeOutCubic, smoothstep } from "../sim/util";
import { objState, clipPlaneFor, squashable } from "./objcommon";
import { buildDebris, spray, Particle } from "./debris";
import { InstancedDebris } from "./Debris";
import { ContactShadow, puddleGeometry } from "./Objects1";
import { PressMaterials } from "./materials";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const sph = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
  const g = new THREE.SphereGeometry(r, 28, 20);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g.toNonIndexed();
};

// =====================================================================
// 5. GUMMY BEAR
// =====================================================================
const GUMMY_H = OBJECTS[4].h;
export const Gummy: React.FC<{ frame: number }> = ({ frame }) => {
  const k = 4;
  const data = useMemo(() => {
    const clip = clipPlaneFor(k);
    const parts = [
      sph(0.0105, 0, 0.0125, 0, 1, 1.15, 0.8), // body
      sph(0.0092, 0, 0.0255, 0, 1, 0.92, 0.85), // head
      sph(0.0036, -0.0068, 0.0328, 0, 1, 1, 0.7), // ears
      sph(0.0036, 0.0068, 0.0328, 0, 1, 1, 0.7),
      sph(0.0042, -0.0112, 0.0165, 0.0015, 1, 1.4, 0.8), // arms
      sph(0.0042, 0.0112, 0.0165, 0.0015, 1, 1.4, 0.8),
      sph(0.0052, -0.0062, 0.0042, 0.0022, 1, 0.8, 1.1), // legs
      sph(0.0052, 0.0062, 0.0042, 0.0022, 1, 0.8, 1.1),
      sph(0.0024, 0, 0.0238, 0.0078, 1.3, 0.9, 0.8), // snout
    ];
    const geo = mergeGeometries(parts)!;
    geo.translate(0, 0.0005, 0);
    const mat = new THREE.MeshPhysicalMaterial({
      color: "#ff3a2a",
      roughness: 0.18,
      transmission: 0.75,
      thickness: 0.012,
      ior: 1.4,
      attenuationColor: new THREE.Color("#ff1606"),
      attenuationDistance: 0.008,
      clearcoat: 0.8,
      clearcoatRoughness: 0.15,
      sheen: 0.5,
      sheenColor: new THREE.Color("#ff9a7a"),
      emissive: new THREE.Color("#ff2a10"),
      emissiveIntensity: 0.05,
      clippingPlanes: clip.planes,
    });
    const u = squashable(mat, GUMMY_H, 0.6);
    return { clip, geo, mat, u };
  }, []);
  const st = objState(k, frame);
  if (!st.visible) return null;
  data.clip.update(st.clipX);
  let sq = Math.min(st.squash, 1 - st.crush * 0.82);
  if (st.lifted) sq = Math.min(st.clear / GUMMY_H, 0.18 + 0.05 * (1 - Math.exp(-(st.s - 66) / 8)));
  data.u.uSquash.value = sq;
  data.u.uSpread.value = 1 + 0.85 * (1 - sq);
  // subsurface glow: thinner jelly lets the light through
  data.mat.emissiveIntensity = 0.1 + 0.9 * (1 - sq);
  data.mat.attenuationDistance = 0.008 + 0.02 * (1 - sq);
  return (
    <group>
      <group position={st.base} rotation-x={st.pitch}>
        <mesh geometry={data.geo} material={data.mat} castShadow receiveShadow />
      </group>
      <ContactShadow base={st.base} r={0.022 * (1 + 1.2 * (1 - sq))} opacity={0.55} clip={data.clip.planes} />
    </group>
  );
};

// =====================================================================
// 6. SODA CAN
// =====================================================================
const CAN_H = OBJECTS[5].h;
const CAN_R = 0.0331;
function canLabel() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  const g = c.getContext("2d")!;
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, "#b8101c");
  gr.addColorStop(1, "#e0222e");
  g.fillStyle = gr;
  g.fillRect(0, 0, 1024, 512);
  g.fillStyle = "#f4f4f4";
  g.beginPath();
  g.moveTo(0, 330);
  for (let x = 0; x <= 1024; x += 8) g.lineTo(x, 330 + Math.sin((x / 1024) * Math.PI * 4) * 28);
  g.lineTo(1024, 372);
  for (let x = 1024; x >= 0; x -= 8) g.lineTo(x, 372 + Math.sin((x / 1024) * Math.PI * 4 + 0.6) * 24);
  g.closePath();
  g.fill();
  g.fillStyle = "#ffffff";
  g.font = "italic bold 150px Georgia, serif";
  g.fillText("Fizz", 120, 250);
  g.fillText("Fizz", 640, 250);
  g.font = "bold 26px sans-serif";
  g.fillText("CLASSIC  ·  12 FL OZ (355 mL)", 140, 470);
  g.fillText("CLASSIC  ·  12 FL OZ (355 mL)", 660, 470);
  // silver bands top/bottom (rendered metallic via metalness map)
  g.fillStyle = "#c8c8c8";
  g.fillRect(0, 0, 1024, 26);
  g.fillRect(0, 486, 1024, 26);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
export const SodaCan: React.FC<{ frame: number }> = ({ frame }) => {
  const k = 5;
  const data = useMemo(() => {
    const clip = clipPlaneFor(k);
    const body = new THREE.CylinderGeometry(CAN_R, CAN_R, CAN_H - 0.012, 72, 60, true);
    body.translate(0, CAN_H / 2, 0);
    const u = { uC: { value: 1 }, uH: { value: CAN_H } };
    const crumple = (m: THREE.MeshPhysicalMaterial, key: string) => {
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, u);
        sh.vertexShader = sh.vertexShader
          .replace("#include <common>", "#include <common>\nuniform float uC; uniform float uH;")
          .replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
            float yn = clamp(transformed.y / uH, 0.0, 1.0);
            float th = atan(transformed.z, transformed.x);
            float kk = 1.0 - uC;
            float edge = smoothstep(0.0, 0.08, yn) * smoothstep(1.0, 0.92, yn);
            float fold = sin(yn * 6.2831 * 4.0 + 0.6 * sin(th * 3.0)) ;
            float diamondPat = 0.5 * sin(th * 6.0 + yn * 40.0) * sin(yn * 25.0 - th * 2.0);
            float rs = 1.0 + kk * edge * (0.42 * fold + 0.22 * diamondPat + 0.32);
            transformed.xz *= rs;
            transformed.y = transformed.y * uC + kk * edge * 0.004 * fold;`,
          );
      };
      m.customProgramCacheKey = () => "crumple" + key;
    };
    const label = new THREE.MeshPhysicalMaterial({ map: canLabel(), metalness: 0.75, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.4, clippingPlanes: clip.planes });
    crumple(label, "label");
    const alu = new THREE.MeshPhysicalMaterial({ color: "#d9dadc", metalness: 1, roughness: 0.22, envMapIntensity: 1.4, clippingPlanes: clip.planes });
    crumple(alu, "alu");
    const top = new THREE.CylinderGeometry(CAN_R * 0.9, CAN_R, 0.006, 72, 1, false);
    top.translate(0, CAN_H - 0.003, 0);
    const bot = new THREE.CylinderGeometry(CAN_R, CAN_R * 0.85, 0.006, 72, 1, false);
    bot.translate(0, 0.003, 0);
    const rim = new THREE.TorusGeometry(CAN_R * 0.9, 0.0016, 10, 72);
    rim.rotateX(Math.PI / 2);
    rim.translate(0, CAN_H, 0);
    const tab = new THREE.TorusGeometry(0.006, 0.0012, 6, 20);
    tab.rotateX(Math.PI / 2);
    tab.scale(1, 1, 1.6);
    tab.translate(0.008, CAN_H + 0.0005, 0);
    const metalParts = mergeGeometries([top.toNonIndexed(), bot.toNonIndexed(), rim.toNonIndexed(), tab.toNonIndexed()])!;
    // fizz: droplets + foam spraying out of a split seam
    const seam = V(0.03, PLATE_Y + 0.03, 0.012);
    const drops = spray(SEED + 61, 70, { origin: seam, jitter: 0.008, t0: CONTACT_S + 7, t1: CONTACT_S + 26, speed: [0.5, 1.6], yaw: [-0.6, 0.9], pitch: [0.15, 0.9], size: [0.0009, 0.0022], restitution: 0.1, friction: 25 });
    const foam = spray(SEED + 62, 36, { origin: seam, jitter: 0.01, t0: CONTACT_S + 8, t1: CONTACT_S + 30, speed: [0.1, 0.45], yaw: [-0.8, 1.1], pitch: [0.1, 0.6], size: [0.002, 0.0045], restitution: 0.0, friction: 40 });
    const dropMat = new THREE.MeshPhysicalMaterial({ color: "#d8b48a", roughness: 0.02, transmission: 0.9, thickness: 0.002, ior: 1.34, clearcoat: 1 });
    const foamMat = new THREE.MeshPhysicalMaterial({ color: "#f3ead8", roughness: 0.6, sheen: 0.6, transmission: 0.2, thickness: 0.003 });
    return { clip, body, label, alu, metalParts, u, drops, foam, sD: buildDebris(k, drops), sF: buildDebris(k, foam), dropMat, foamMat, ball: new THREE.SphereGeometry(1, 12, 8) };
  }, []);
  const st = objState(k, frame);
  if (!st.visible) return null;
  data.clip.update(st.clipX);
  const c = Math.max(Math.min(st.squash, 1 - st.crush * 0.72), 0.28);
  const sprung = st.lifted ? Math.min(st.clear / CAN_H, c + 0.03) : c;
  data.u.uC.value = sprung;
  const foamPuddle = st.tau > 10 ? easeOutCubic(clamp((st.tau - 10) / 20, 0, 1)) : 0;
  return (
    <group>
      <group position={st.base} rotation-x={st.pitch}>
        <mesh geometry={data.body} material={data.label} castShadow receiveShadow />
        <mesh geometry={data.metalParts} material={data.alu} castShadow receiveShadow />
      </group>
      {foamPuddle > 0 && (
        <mesh position={[st.base.x + 0.035, PLATE_Y, st.base.z + 0.02]} geometry={FOAM_PUDDLE} scale={[0.04 * foamPuddle, 0.002, 0.03 * foamPuddle]} material={data.foamMat} receiveShadow />
      )}
      <InstancedDebris frame={frame} k={k} sampler={data.sD} count={data.drops.length} geometry={data.ball} material={data.dropMat} scales={data.drops.map((p) => p.size)} castShadow={false} />
      <InstancedDebris frame={frame} k={k} sampler={data.sF} count={data.foam.length} geometry={data.ball} material={data.foamMat} scales={data.foam.map((p) => p.size)} shapeScale={[1, 0.7, 1]} />
      <ContactShadow base={st.base} r={0.05 * (1 + (1 - sprung) * 0.8)} opacity={0.75} clip={data.clip.planes} />
    </group>
  );
};
const FOAM_PUDDLE = puddleGeometry(SEED + 63, 6);

// =====================================================================
// 7. WOODEN BLOCK
// =====================================================================
const WOOD_H = OBJECTS[6].h;
export const WoodBlock: React.FC<{ frame: number; mats: PressMaterials }> = ({ frame, mats }) => {
  const k = 6;
  const data = useMemo(() => {
    const clip = clipPlaneFor(k);
    const wood = mats.wood.clone();
    wood.clippingPlanes = clip.planes;
    const t = mats.woodTextures;
    for (const key of ["map", "normalMap", "roughnessMap", "aoMap"] as const) {
      const tex = (t as Record<string, THREE.Texture>)[key].clone();
      tex.repeat.set(0.14, 0.14);
      tex.needsUpdate = true;
      (wood as unknown as Record<string, THREE.Texture>)[key] = tex;
    }
    const endGrain = new THREE.MeshPhysicalMaterial({ color: "#b98d5e", roughness: 0.85, clippingPlanes: clip.planes });
    const SL = 7;
    const D = 0.07;
    const rnd = mulberry32(SEED + 71);
    const slats = Array.from({ length: SL }, (_, i) => ({
      z: -D / 2 + (i + 0.5) * (D / SL),
      lean: (i - (SL - 1) / 2) / ((SL - 1) / 2),
      jitter: rnd(),
      geo: (() => {
        const g = new THREE.BoxGeometry(0.1, WOOD_H, D / SL - 0.0004, 1, 1, 1);
        g.translate(0, WOOD_H / 2, 0);
        // offset uv per slat so the grain is continuous across the block
        const uv = g.attributes.uv as THREE.BufferAttribute;
        for (let q = 0; q < uv.count; q++) uv.setY(q, uv.getY(q) * 0.15 + i * 0.15);
        return g;
      })(),
    }));
    const c = V(0, PLATE_Y + 0.02, 0);
    const chips = spray(SEED + 72, 46, { origin: c, jitter: 0.05, t0: CONTACT_S + 1, t1: CONTACT_S + 9, speed: [0.3, 1.4], yaw: [0, Math.PI * 2], pitch: [0.1, 0.8], size: [0.0018, 0.004], restitution: 0.3, friction: 10, spin: 50 });
    const fibers = spray(SEED + 73, 30, { origin: c, jitter: 0.05, t0: CONTACT_S + 2, t1: CONTACT_S + 10, speed: [0.3, 1.1], yaw: [Math.PI / 2 - 0.9, Math.PI / 2 + 0.9], pitch: [0.2, 0.9], size: [0.0012, 0.002], restitution: 0.2, friction: 10, spin: 30 });
    const fibers2 = fibers.map((p) => ({ ...p, v0: p.v0.clone().setZ(-p.v0.z) }));
    const chipMat = wood.clone();
    chipMat.clippingPlanes = [];
    return {
      clip, wood, endGrain, slats,
      chips, fibers: [...fibers, ...fibers2],
      sC: buildDebris(k, chips),
      sF: buildDebris(k, [...fibers, ...fibers2]),
      chipGeo: new THREE.BoxGeometry(1.6, 0.6, 1, 1, 1, 1),
      fiberGeo: new THREE.BoxGeometry(6, 0.35, 0.35, 1, 1, 1),
      chipMat,
    };
  }, [mats]);
  const st = objState(k, frame);
  if (!st.visible) return null;
  data.clip.update(st.clipX);
  const sq = Math.max(Math.min(st.squash, 1 - st.crush * 0.8), 0.2);
  const split = st.tau >= 0 ? easeOutCubic(clamp(st.tau / 9, 0, 1)) : 0;
  return (
    <group>
      <group position={st.base} rotation-x={st.pitch}>
        {data.slats.map((s, i) => (
          <mesh
            key={i}
            geometry={s.geo}
            position={[(s.jitter - 0.5) * 0.006 * split, 0, s.z * (1 + 0.9 * split) + s.lean * 0.004 * split]}
            rotation={[s.lean * 0.55 * split * (0.6 + 0.4 * s.jitter), 0, (s.jitter - 0.5) * 0.12 * split]}
            scale={[1, sq, 1]}
            material={data.wood}
            castShadow
            receiveShadow
          />
        ))}
      </group>
      <InstancedDebris frame={frame} k={k} sampler={data.sC} count={data.chips.length} geometry={data.chipGeo} material={data.chipMat} scales={data.chips.map((p) => p.size)} />
      <InstancedDebris frame={frame} k={k} sampler={data.sF} count={data.fibers.length} geometry={data.fiberGeo} material={data.chipMat} scales={data.fibers.map((p) => p.size)} />
      <ContactShadow base={st.base} r={0.075 * (1 + split * 0.5)} opacity={0.75} clip={data.clip.planes} />
    </group>
  );
};

// =====================================================================
// 8. DIAMOND (stays perfect; the ram's plate cracks)
// =====================================================================
const DIA_H = OBJECTS[7].h;
function diamondGeometry() {
  // round brilliant: culet -> pavilion -> girdle -> crown -> table (16-fold facets)
  const p: [number, number][] = [
    [0.0, 0.0],
    [0.0028, 0.0012],
    [0.0158, 0.0128],
    [0.016, 0.0136],
    [0.0158, 0.0144],
    [0.0124, 0.0185],
    [0.0088, 0.0213],
    [0.0, 0.0215],
  ];
  const g = new THREE.LatheGeometry(p.map(([r, y]) => new THREE.Vector2(r, y)), 16);
  // rests on its table, culet up (the ram presses the point)
  g.rotateX(Math.PI);
  g.translate(0, 0.0215, 0);
  const ng = g.toNonIndexed();
  ng.computeVertexNormals();
  return ng;
}
function starTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 14);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  // thin tapered rays (4-point star + faint diagonals)
  const ray = (ang: number, len: number, w: number, a: number) => {
    g.save();
    g.translate(64, 64);
    g.rotate(ang);
    const lg = g.createLinearGradient(0, 0, len, 0);
    lg.addColorStop(0, `rgba(255,255,255,${a})`);
    lg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = lg;
    g.beginPath();
    g.moveTo(0, -w);
    g.lineTo(len, 0);
    g.lineTo(0, w);
    g.closePath();
    g.fill();
    g.restore();
  };
  for (let i = 0; i < 4; i++) ray((i * Math.PI) / 2, 62, 1.6, 1);
  for (let i = 0; i < 4; i++) ray((i * Math.PI) / 2 + Math.PI / 4, 30, 1.0, 0.6);
  return new THREE.CanvasTexture(c);
}
export const Diamond: React.FC<{ frame: number }> = ({ frame }) => {
  const k = 7;
  const data = useMemo(() => {
    const geo = diamondGeometry();
    const mat = new THREE.MeshPhysicalMaterial({
      color: "#ffffff",
      metalness: 0,
      roughness: 0,
      transmission: 0.92,
      thickness: 0.02,
      ior: 2.42,
      dispersion: 9,
      specularIntensity: 1,
      specularColor: new THREE.Color(1, 1, 1),
      envMapIntensity: 9,
      iridescence: 0.55,
      iridescenceIOR: 1.9,
      iridescenceThicknessRange: [300, 900],
      flatShading: true,
      clearcoat: 1,
      clearcoatRoughness: 0,
    });
    const star = new THREE.SpriteMaterial({ map: starTexture(), color: new THREE.Color(5, 5, 5.5), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
    const rnd = mulberry32(SEED + 81);
    const glints = Array.from({ length: 5 }, () => {
      const a = rnd() * Math.PI * 2;
      const r = 0.004 + rnd() * 0.011;
      return { p: V(Math.cos(a) * r * 0.9, 0.002 + rnd() * 0.009, Math.sin(a) * r * 0.9), phase: rnd() * 6.28, rate: 0.12 + rnd() * 0.16 };
    });
    // sparks off the contact edge during the strain (continuous emission)
    const sparks: Particle[] = [];
    for (let b = 0; b < 8; b++) {
      sparks.push(
        ...spray(SEED + 90 + b, 22, {
          origin: V(0, PLATE_Y + DIA_H, 0),
          jitter: 0.02,
          t0: CONTACT_S + 14 + b * 8,
          t1: CONTACT_S + 22 + b * 8,
          speed: [0.8, 2.6],
          yaw: [0, Math.PI * 2],
          pitch: [-0.05, 0.45],
          size: [0.0006, 0.0011],
          restitution: 0.45,
          friction: 3,
          life: [6, 16],
          spin: 0,
        }),
      );
    }
    // big burst on the crack
    sparks.push(...spray(SEED + 99, 60, { origin: V(0, PLATE_Y + DIA_H + 0.002, 0), jitter: 0.03, t0: CONTACT_S + DIA.crackTau, t1: CONTACT_S + DIA.crackTau + 3, speed: [1.5, 3.8], yaw: [0, Math.PI * 2], pitch: [-0.05, 0.6], size: [0.0007, 0.0013], restitution: 0.45, friction: 3, life: [8, 22], spin: 0 }));
    const sparkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 3.2, 0.7), toneMapped: true });
    // dust settling in the hold (falls slowly through the light)
    const dust = spray(SEED + 120, 70, { origin: V(0, PLATE_Y + 0.08, 0), jitter: 0.25, t0: CONTACT_S + DIA.crackTau, t1: CONTACT_S + DIA.crackTau + 4, speed: [0.02, 0.12], yaw: [0, Math.PI * 2], pitch: [-0.2, 0.8], size: [0.0004, 0.0009], restitution: 0, friction: 30, gravityScale: 0.004, life: [180, 260], spin: 2 });
    const dustMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.2, 1.0), transparent: true, opacity: 0.55, depthWrite: false });
    return { geo, mat, star, glints, sparks, sS: buildDebris(k, sparks), sparkMat, sparkGeo: new THREE.BoxGeometry(1, 1, 1), dust, sDust: buildDebris(k, dust), dustMat, dustGeo: new THREE.SphereGeometry(1, 6, 4) };
  }, []);
  const st = objState(k, frame);
  if (!st.visible) return null;
  const s = simOf(frame - cycleStart(k));
  const hold = smoothstep(880, 940, frame);
  const press = st.tau >= 0 && st.tau < DIA.liftTau;
  const glintBoost = 0.4 + 1.0 * hold + (press ? 0.4 : 0);
  return (
    <group>
      <group position={st.base} rotation={[st.pitch, frame * 0.004 * hold, 0]}>
        <mesh geometry={data.geo} material={data.mat} castShadow />
        <spotLight position={[0.12, 0.22, 0.25]} target-position={[0, 0.01, 0]} angle={0.25} penumbra={0.5} intensity={3.2 * hold + 0.3} decay={2} color="#ffffff" />
        <pointLight position={[-0.05, 0.06, 0.08]} intensity={0.05 + 0.12 * hold} decay={2} color="#cfe0ff" />
        {data.glints.map((g, i) => {
          const tw = Math.pow(Math.max(0, Math.sin(frame * g.rate + g.phase)), 6);
          const sz = (0.001 + 0.012 * tw * glintBoost) * (tw > 0.02 ? 1 : 0);
          return <sprite key={i} position={g.p} scale={[sz, sz, sz]} material={data.star} />;
        })}
      </group>
      <InstancedDebris frame={frame} k={k} sampler={data.sS} count={data.sparks.length} geometry={data.sparkGeo} material={data.sparkMat} scales={data.sparks.map((p) => p.size)} blur={2.2} castShadow={false} />
      {s > CONTACT_S + DIA.crackTau && (
        <InstancedDebris frame={frame} k={k} sampler={data.sDust} count={data.dust.length} geometry={data.dustGeo} material={data.dustMat} scales={data.dust.map((p) => p.size)} castShadow={false} />
      )}
      <ContactShadow base={st.base} r={0.024} opacity={0.75} clip={[]} />
    </group>
  );
};
export { ramBottomY };
