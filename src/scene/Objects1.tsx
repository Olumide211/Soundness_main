// Crushes 1-4: raw egg, rubber duck, crayon box, glass marble.
import { useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { OBJECTS, PLATE_Y, CONTACT_S } from "../sim/timeline";
import { clamp, mulberry32, SEED, smoothstep, easeOutCubic } from "../sim/util";
import { objState, clipPlaneFor, squashable } from "./objcommon";
import { fracture } from "./fracture";
import { buildDebris, spray, Particle } from "./debris";
import { InstancedDebris } from "./Debris";
import { blobTexture } from "./decals";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const ContactShadow: React.FC<{ base: THREE.Vector3; r: number; opacity: number; clip: THREE.Plane[] }> = ({ base, r, opacity, clip }) => {
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 1, polygonOffset: true, polygonOffsetFactor: -1 }),
    [],
  );
  mat.opacity = opacity;
  mat.clippingPlanes = clip;
  return (
    <mesh position={[base.x, PLATE_Y + 0.0005, base.z]} rotation-x={-Math.PI / 2} material={mat}>
      <planeGeometry args={[r * 2, r * 2]} />
    </mesh>
  );
};
export { ContactShadow };

/** Puddle geometry: noisy disc with a domed profile (unit radius, unit height). */
export function puddleGeometry(seed: number, lobes = 7): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const ph = Array.from({ length: lobes }, () => rnd() * Math.PI * 2);
  const amp = Array.from({ length: lobes }, () => 0.04 + rnd() * 0.12);
  const R = 24;
  const S = 64;
  const pos: number[] = [];
  const idx: number[] = [];
  const rad = (a: number) => 1 + ph.reduce((s, p, i) => s + amp[i] * Math.sin(a * (i + 2) + p), 0) * 0.8;
  pos.push(0, 1, 0);
  for (let r = 1; r <= R; r++) {
    const t = r / R;
    for (let s = 0; s < S; s++) {
      const a = (s / S) * Math.PI * 2;
      const rr = t * rad(a);
      const h = Math.pow(Math.max(0, 1 - t * t), 0.55);
      pos.push(Math.cos(a) * rr, h, Math.sin(a) * rr);
    }
  }
  for (let s = 0; s < S; s++) idx.push(0, 1 + ((s + 1) % S), 1 + s);
  for (let r = 1; r < R; r++) {
    for (let s = 0; s < S; s++) {
      const a = 1 + (r - 1) * S + s;
      const b = 1 + (r - 1) * S + ((s + 1) % S);
      const c = 1 + r * S + s;
      const d = 1 + r * S + ((s + 1) % S);
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// =====================================================================
// 1. RAW EGG
// =====================================================================
const EGG_H = OBJECTS[0].h;
function eggGeometry() {
  const pts: THREE.Vector2[] = [];
  const N = 64;
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * Math.PI;
    const y = (EGG_H / 2) * (1 - Math.cos(t));
    const r = 0.0212 * Math.sin(t) * (1 + 0.12 * Math.cos(t));
    pts.push(new THREE.Vector2(Math.max(r, 0.00001), y));
  }
  return new THREE.LatheGeometry(pts, 96);
}

export const Egg: React.FC<{ frame: number }> = ({ frame }) => {
  const k = 0;
  const data = useMemo(() => {
    const geo = eggGeometry();
    const frags = fracture(geo, V(0, EGG_H / 2, 0), 26, SEED + 11, false);
    const rnd = mulberry32(SEED + 12);
    const fr = frags.map((f) => ({ ...f, spread: 0.6 + rnd() * 0.7, tilt: (rnd() - 0.5) * 2, spin: (rnd() - 0.5) * 2 }));
    const clip = clipPlaneFor(k);
    const shell = new THREE.MeshPhysicalMaterial({
      color: "#c9a27e",
      roughness: 0.62,
      sheen: 0.4,
      sheenColor: new THREE.Color("#fff3e0"),
      side: THREE.DoubleSide,
      clippingPlanes: clip.planes,
    });
    const white = new THREE.MeshPhysicalMaterial({
      color: "#f4f1e6",
      roughness: 0.04,
      transmission: 0.85,
      thickness: 0.004,
      ior: 1.36,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      transparent: true,
      opacity: 0.9,
      clippingPlanes: clip.planes,
    });
    const yolk = new THREE.MeshPhysicalMaterial({
      color: "#f39a12",
      roughness: 0.08,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      sheen: 0.3,
      sheenColor: new THREE.Color("#ffd27a"),
      emissive: new THREE.Color("#c45a00"),
      emissiveIntensity: 0.08,
      clippingPlanes: clip.planes,
    });
    const puddleW = puddleGeometry(SEED + 13, 8);
    const puddleY = puddleGeometry(SEED + 14, 5);
    // squirting droplets (yolk + white), sideways jets at the contact
    const c = V(0, PLATE_Y + 0.006, 0);
    const jetsW: Particle[] = [
      ...spray(SEED + 15, 26, { origin: c, jitter: 0.02, t0: CONTACT_S + 2, t1: CONTACT_S + 7, speed: [0.25, 0.9], yaw: [-0.6, 0.6], pitch: [0.02, 0.35], size: [0.0018, 0.004], restitution: 0.05, friction: 40 }),
      ...spray(SEED + 16, 26, { origin: c, jitter: 0.02, t0: CONTACT_S + 2, t1: CONTACT_S + 7, speed: [0.25, 0.9], yaw: [Math.PI - 0.6, Math.PI + 0.6], pitch: [0.02, 0.35], size: [0.0018, 0.004], restitution: 0.05, friction: 40 }),
    ];
    const jetsY = spray(SEED + 17, 18, { origin: c, jitter: 0.012, t0: CONTACT_S + 3, t1: CONTACT_S + 8, speed: [0.2, 0.6], yaw: [-0.5, 0.5], pitch: [0.05, 0.3], size: [0.002, 0.0035], restitution: 0.05, friction: 40 });
    const sW = buildDebris(k, jetsW);
    const sY = buildDebris(k, jetsY);
    const drop = new THREE.SphereGeometry(1, 14, 10);
    return { fr, shell, white, yolk, puddleW, puddleY, clip, sW, sY, nW: jetsW.length, nY: jetsY.length, scW: jetsW.map((p) => p.size), scY: jetsY.map((p) => p.size), drop };
  }, []);
  const st = objState(k, frame);
  if (!st.visible) return null;
  data.clip.update(st.clipX);
  const broken = st.tau >= 0;
  const flat = Math.max(st.squash, broken ? 1 - st.crush * 0.94 : 1);
  const spreadT = broken ? easeOutCubic(clamp((st.tau - 1) / 12, 0, 1)) : 0;
  const crackT = broken ? clamp(st.tau / 2, 0, 1) : 0;
  const fluid = broken ? easeOutCubic(clamp((st.tau - 1.5) / 10, 0, 1)) : 0;
  const fluidH = Math.min(0.0035, Math.max(0.0012, st.clear * 0.9));
  return (
    <group>
      <group position={st.base} rotation-x={st.pitch}>
        {data.fr.map((f, i) => {
          const out = f.dir.clone().setY(0).normalize();
          const d = crackT * 0.0008 + spreadT * 0.016 * f.spread;
          const lie = spreadT * f.tilt * 0.9;
          return (
            <group key={i} position={[out.x * d, 0, out.z * d]} scale={[1, flat, 1]}>
              <mesh
                geometry={f.geo}
                position={[f.centroid.x + f.dir.x * crackT * 0.0006, f.centroid.y, f.centroid.z + f.dir.z * crackT * 0.0006]}
                rotation={[lie * out.z, f.spin * spreadT, -lie * out.x]}
                material={data.shell}
                castShadow
                receiveShadow
              />
            </group>
          );
        })}
      </group>
      {fluid > 0 && (
        <group position={[st.base.x, PLATE_Y, st.base.z]}>
          <mesh geometry={data.puddleW} scale={[0.058 * fluid * 1.25, fluidH, 0.05 * fluid]} material={data.white} receiveShadow />
          <mesh geometry={data.puddleY} position={[0.004, 0.0003, -0.002]} scale={[0.017 * fluid, fluidH * 1.8 + 0.002 * (st.lifted ? 1 : 0), 0.015 * fluid]} material={data.yolk} castShadow receiveShadow />
        </group>
      )}
      <InstancedDebris frame={frame} k={k} sampler={data.sW} count={data.nW} geometry={data.drop} material={data.white} scales={data.scW} shapeScale={[1, 0.6, 1]} />
      <InstancedDebris frame={frame} k={k} sampler={data.sY} count={data.nY} geometry={data.drop} material={data.yolk} scales={data.scY} shapeScale={[1, 0.6, 1]} />
      <ContactShadow base={st.base} r={0.035} opacity={broken ? 0.4 : 0.75} clip={data.clip.planes} />
    </group>
  );
};

// =====================================================================
// 2. RUBBER DUCK
// =====================================================================
const DUCK_H = OBJECTS[1].h;
export const Duck: React.FC<{ frame: number }> = ({ frame }) => {
  const k = 1;
  const data = useMemo(() => {
    const clip = clipPlaneFor(k);
    const body = new THREE.SphereGeometry(1, 48, 32);
    body.scale(0.052, 0.036, 0.04);
    body.translate(-0.006, 0.036, 0);
    const head = new THREE.SphereGeometry(0.025, 40, 28);
    head.translate(0.022, 0.07, 0);
    const tail = new THREE.ConeGeometry(0.016, 0.03, 24);
    tail.rotateZ(Math.PI / 2 + 0.7);
    tail.translate(-0.055, 0.052, 0);
    const yellowGeo = mergeGeometries([body.toNonIndexed(), head.toNonIndexed(), tail.toNonIndexed()])!;
    const beak = new THREE.SphereGeometry(1, 24, 16);
    beak.scale(0.016, 0.006, 0.014);
    beak.translate(0.047, 0.066, 0);
    const eyes = mergeGeometries([new THREE.SphereGeometry(0.0042, 16, 12).translate(0.038, 0.079, 0.012), new THREE.SphereGeometry(0.0042, 16, 12).translate(0.038, 0.079, -0.012)])!;
    const mk = (c: string, r: number) => {
      const m = new THREE.MeshPhysicalMaterial({ color: c, roughness: r, clearcoat: 0.5, clearcoatRoughness: 0.25, sheen: 0.3, clippingPlanes: clip.planes });
      return { m, u: squashable(m, DUCK_H, 0.35) };
    };
    const y = mk("#ffc61a", 0.38);
    const o = mk("#ff6d0a", 0.32);
    const e = mk("#0c0c0c", 0.08);
    return { clip, yellowGeo, beak, eyes, y, o, e };
  }, []);
  const st = objState(k, frame);
  if (!st.visible) return null;
  data.clip.update(st.clipX);
  // rubber: squashes with the ram, springs back partly (to ~62%) after lift
  let sq = st.squash;
  if (st.lifted) {
    const t = (st.s - 66) / 30;
    const target = 0.62;
    const ramSq = Math.min(1, st.clear / DUCK_H);
    const rec = target - (target - 0.32) * Math.exp(-t * 5) * Math.cos(t * 16);
    sq = Math.min(ramSq, rec);
  } else if (st.tau >= 0) sq = Math.min(st.squash, 1);
  for (const x of [data.y, data.o, data.e]) x.u.uSquash.value = sq;
  return (
    <group>
      <group position={st.base} rotation-x={st.pitch}>
        <mesh geometry={data.yellowGeo} material={data.y.m} castShadow receiveShadow />
        <mesh geometry={data.beak} material={data.o.m} castShadow />
        <mesh geometry={data.eyes} material={data.e.m} />
      </group>
      <ContactShadow base={st.base} r={0.06 / Math.sqrt(Math.max(sq, 0.3))} opacity={0.7} clip={data.clip.planes} />
    </group>
  );
};

// =====================================================================
// 3. CRAYON BOX (8 colours)
// =====================================================================
const CRAYON_COLORS = ["#d8232a", "#f26a1b", "#f7d117", "#2f9e44", "#1c64d1", "#7b3fb5", "#8a5a2b", "#1a1a1a"];
function wrapperTexture(color: string) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = color;
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = "rgba(0,0,0,0.85)";
  g.fillRect(20, 0, 10, 64);
  g.fillRect(226, 0, 10, 64);
  g.fillStyle = "rgba(255,255,255,0.75)";
  g.font = "bold 22px sans-serif";
  g.fillText("WAX  CRAYON", 64, 40);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function boxTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f2c230";
  g.fillRect(0, 0, 512, 128);
  g.fillStyle = "#1d7a3a";
  g.fillRect(0, 84, 512, 44);
  g.fillStyle = "#1d7a3a";
  g.font = "bold 46px sans-serif";
  g.fillText("CRAYONS", 22, 64);
  g.fillStyle = "#fff";
  g.font = "bold 30px sans-serif";
  g.fillText("8 COLORS", 300, 116);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export const Crayons: React.FC<{ frame: number }> = ({ frame }) => {
  const k = 2;
  const data = useMemo(() => {
    const clip = clipPlaneFor(k);
    const box = new THREE.MeshPhysicalMaterial({ map: boxTexture(), roughness: 0.75, sheen: 0.2, clippingPlanes: clip.planes, side: THREE.DoubleSide });
    const boxIn = new THREE.MeshPhysicalMaterial({ color: "#d9cfb8", roughness: 0.9, clippingPlanes: clip.planes });
    const crayons = CRAYON_COLORS.map((c, i) => ({
      paper: new THREE.MeshPhysicalMaterial({ map: wrapperTexture(c), roughness: 0.7, clippingPlanes: clip.planes }),
      wax: new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.32, clearcoat: 0.35, clearcoatRoughness: 0.25, sheen: 0.4, clippingPlanes: clip.planes }),
      x: -0.0345 + i * 0.00985,
    }));
    const seg = new THREE.CylinderGeometry(0.0044, 0.0044, 0.028, 20);
    seg.rotateX(Math.PI / 2);
    const tip = new THREE.ConeGeometry(0.0044, 0.008, 20);
    tip.rotateX(Math.PI / 2);
    const streak = puddleGeometry(SEED + 23, 4);
    const rnd = mulberry32(SEED + 24);
    const pieces = crayons.map(() => [0, 1, 2].map(() => ({ rz: (rnd() - 0.5) * 0.5, dz: (rnd() - 0.5) * 0.01, dx: (rnd() - 0.5) * 0.004 })));
    const chips: Particle[] = spray(SEED + 25, 40, { origin: V(0, PLATE_Y + 0.006, 0), jitter: 0.06, t0: CONTACT_S + 1, t1: CONTACT_S + 5, speed: [0.15, 0.6], yaw: [0, Math.PI * 2], pitch: [0.1, 0.6], size: [0.0015, 0.003], restitution: 0.2, friction: 12 });
    const sampler = buildDebris(k, chips);
    return { clip, box, boxIn, crayons, seg, tip, streak, pieces, chips, sampler, chipGeo: new THREE.DodecahedronGeometry(1, 0) };
  }, []);
  const st = objState(k, frame);
  if (!st.visible) return null;
  data.clip.update(st.clipX);
  const H = OBJECTS[k].h;
  const flat = Math.max(0.12, Math.min(st.squash, 1 - st.crush * 0.85));
  const snap = st.tau >= 0 ? easeOutCubic(clamp(st.tau / 6, 0, 1)) : 0;
  const smear = st.tau >= 0 ? easeOutCubic(clamp((st.tau - 1) / 10, 0, 1)) : 0;
  return (
    <group>
      <group position={st.base} rotation-x={st.pitch}>
        <group scale={[1 + 0.25 * smear, flat, 1 + 0.15 * smear]}>
          {/* open tray box */}
          <mesh position={[0, 0.0008, 0]} material={data.boxIn} receiveShadow castShadow>
            <boxGeometry args={[0.092, 0.0016, 0.104]} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={"x" + s} position={[s * 0.046, H / 2, 0]} material={data.box} castShadow receiveShadow>
              <boxGeometry args={[0.0016, H, 0.104]} />
            </mesh>
          ))}
          {[-1, 1].map((s) => (
            <mesh key={"z" + s} position={[0, H / 2, s * 0.052]} rotation-y={s > 0 ? 0 : Math.PI} material={data.box} castShadow receiveShadow>
              <planeGeometry args={[0.092, H]} />
            </mesh>
          ))}
        </group>
        {data.crayons.map((c, i) =>
          [0, 1, 2].map((j) => {
            const p = data.pieces[i][j];
            const z = -0.03 + j * 0.0285;
            const ySq = Math.max(0.12, Math.min(1, (st.clear - 0.0016) / 0.0088));
            return (
              <group
                key={`${i}-${j}`}
                position={[c.x + p.dx * snap * 1.6, 0.0016 + 0.0044 * ySq, z + p.dz * snap * 1.5 + (j - 1) * 0.004 * snap]}
                rotation={[0, p.rz * snap, 0]}
                scale={[1 + (1 - ySq) * 0.9, ySq, 1 + (1 - ySq) * 0.12]}
              >
                <mesh geometry={data.seg} material={c.paper} castShadow receiveShadow />
                {j === 2 && <mesh geometry={data.tip} position={[0, 0, 0.018]} material={c.wax} castShadow />}
              </group>
            );
          }),
        )}
      </group>
      {smear > 0 &&
        data.crayons.map((c, i) => (
          <mesh
            key={"s" + i}
            geometry={data.streak}
            position={[st.base.x + c.x * (1 + 0.3 * smear), PLATE_Y + 0.0004 + i * 0.00005, st.base.z + 0.006]}
            scale={[0.0065 * (0.6 + smear), 0.0012 * smear, 0.06 * (0.7 + 0.6 * smear)]}
            material={c.wax}
            receiveShadow
          />
        ))}
      <InstancedDebris frame={frame} k={k} sampler={data.sampler} count={data.chips.length} geometry={data.chipGeo} material={data.crayons[1].wax} scales={data.chips.map((p) => p.size)} />
      <ContactShadow base={st.base} r={0.075} opacity={0.7} clip={data.clip.planes} />
    </group>
  );
};

// =====================================================================
// 4. GLASS MARBLE
// =====================================================================
const MARBLE_R = 0.0175;
export const SHATTER_TAU = 3;
export const Marble: React.FC<{ frame: number }> = ({ frame }) => {
  const k = 3;
  const data = useMemo(() => {
    const clip = clipPlaneFor(k);
    const glass = new THREE.MeshPhysicalMaterial({
      color: "#eafaff",
      roughness: 0.0,
      transmission: 1,
      thickness: 0.012,
      ior: 1.52,
      attenuationColor: new THREE.Color("#9fe6f2"),
      attenuationDistance: 0.08,
      clearcoat: 1,
      envMapIntensity: 1.6,
      specularIntensity: 1,
      clippingPlanes: clip.planes,
    });
    const swirl = new THREE.MeshPhysicalMaterial({ color: "#ff7a1a", roughness: 0.2, emissive: "#ff5a00", emissiveIntensity: 0.35, clearcoat: 1, clippingPlanes: clip.planes });
    const sphere = new THREE.SphereGeometry(MARBLE_R, 48, 32);
    // cat-eye swirl: twisted ribbon inside
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const a = t * Math.PI * 1.6;
      pts.push(V(Math.cos(a) * 0.0056 * Math.sin(t * Math.PI), (t - 0.5) * 0.025, Math.sin(a) * 0.0056 * Math.sin(t * Math.PI)));
    }
    const swirlGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.002, 8, false);
    swirlGeo.scale(1, 1, 2.2);
    const frags = fracture(new THREE.SphereGeometry(MARBLE_R, 40, 28), V(0, 0, 0), 24, SEED + 31, true);
    const rnd = mulberry32(SEED + 32);
    const parts: Particle[] = frags.map((f) => {
      const dir = f.dir.clone();
      dir.y = Math.abs(dir.y) * 0.25 + 0.05;
      dir.normalize();
      const sp = 0.22 + rnd() * 0.45;
      return {
        t0: CONTACT_S + SHATTER_TAU,
        p0: V(f.centroid.x, PLATE_Y + MARBLE_R + f.centroid.y * 0.6, f.centroid.z),
        v0: dir.multiplyScalar(sp),
        w0: V((rnd() - 0.5) * 60, (rnd() - 0.5) * 60, (rnd() - 0.5) * 60),
        size: 0.002,
        restitution: 0.3,
        friction: 8 + rnd() * 6,
      };
    });
    const sampler = buildDebris(k, parts);
    const dust = spray(SEED + 33, 50, { origin: V(0, PLATE_Y + 0.012, 0), jitter: 0.01, t0: CONTACT_S + SHATTER_TAU, t1: CONTACT_S + SHATTER_TAU + 1, speed: [0.2, 0.8], yaw: [0, Math.PI * 2], pitch: [0.0, 0.5], size: [0.0006, 0.0014], restitution: 0.3, friction: 9 });
    const dustSampler = buildDebris(k, dust);
    return { clip, glass, swirl, sphere, swirlGeo, frags, sampler, dust, dustSampler, dustGeo: new THREE.TetrahedronGeometry(1, 0) };
  }, []);
  const st = objState(k, frame);
  if (!st.visible) return null;
  data.clip.update(st.clipX);
  const shattered = st.tau >= SHATTER_TAU;
  const tension = st.tau >= 0 && !shattered ? st.tau / SHATTER_TAU : 0;
  const jit = tension * 0.00035;
  data.glass.attenuationDistance = 0.05 - tension * 0.03;
  return (
    <group>
      {!shattered && (
        <group
          position={[st.base.x + Math.sin(frame * 7.1) * jit, st.base.y + MARBLE_R * (1 - 0.06 * tension), st.base.z + Math.cos(frame * 5.3) * jit]}
          rotation={[st.roll, 0, 0]}
          scale={[1 + 0.03 * tension, 1 - 0.06 * tension, 1 + 0.03 * tension]}
        >
          <mesh geometry={data.sphere} material={data.glass} castShadow />
          <mesh geometry={data.swirlGeo} material={data.swirl} />
        </group>
      )}
      {shattered && <ShardSet frame={frame} k={k} frags={data.frags} sampler={data.sampler} material={data.glass} />}
      <InstancedDebris frame={frame} k={k} sampler={data.dustSampler} count={data.dust.length} geometry={data.dustGeo} material={data.glass} scales={data.dust.map((p) => p.size)} castShadow={false} />
      <ContactShadow base={st.base} r={0.018} opacity={shattered ? 0 : 0.8} clip={data.clip.planes} />
    </group>
  );
};

import { ParticleState } from "./debris";
import { SLOW_A, SLOW_B, cycleStart } from "../sim/timeline";
const _ps: ParticleState = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), alive: false, fade: 1 };
/** Individually-shaped fragments driven by the debris sampler, with motion-blur stretch. */
export const ShardSet: React.FC<{
  frame: number;
  k: number;
  frags: { geo: THREE.BufferGeometry }[];
  sampler: ReturnType<typeof buildDebris>;
  material: THREE.Material;
}> = ({ frame, k, frags, sampler, material }) => {
  const L = frame - cycleStart(k);
  const simRate = L >= SLOW_A && L < SLOW_B ? 0.5 : 1;
  return (
    <group>
      {frags.map((f, i) => {
        sampler(frame, i, _ps);
        if (!_ps.alive) return null;
        const sp = _ps.vel.length();
        const stretch = 1 + (sp * (simRate / 30) * 0.5) / 0.008;
        const q = new THREE.Quaternion().setFromEuler(_ps.rot);
        const m = new THREE.Matrix4().compose(_ps.pos, q, new THREE.Vector3(1, 1, 1));
        if (stretch > 1.03) {
          const v = _ps.vel.clone().normalize();
          const a = stretch - 1;
          const S = new THREE.Matrix4().set(
            1 + a * v.x * v.x, a * v.x * v.y, a * v.x * v.z, 0,
            a * v.y * v.x, 1 + a * v.y * v.y, a * v.y * v.z, 0,
            a * v.z * v.x, a * v.z * v.y, 1 + a * v.z * v.z, 0,
            0, 0, 0, 1,
          );
          const T = new THREE.Matrix4().makeTranslation(_ps.pos.x, _ps.pos.y, _ps.pos.z);
          const Ti = new THREE.Matrix4().makeTranslation(-_ps.pos.x, -_ps.pos.y, -_ps.pos.z);
          m.premultiply(Ti).premultiply(S).premultiply(T);
        }
        return <mesh key={i} geometry={f.geo} material={material} matrixAutoUpdate={false} matrix={m} castShadow />;
      })}
    </group>
  );
};
export { smoothstep };
