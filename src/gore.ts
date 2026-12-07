import * as THREE from 'three';
import type {Astronaut, AstroState} from './astronaut';
import {J, SEG} from './rig';
import type {View} from './shots';

/*
 * Gore systems, all evaluated analytically from the shot time (deterministic, scrub-safe):
 *  - flesh / bone ribbons that span every joint once the segments separate
 *  - blood droplets that flash-freeze into red ice crystals (instanced, glinting, tidally stretched)
 *  - boiling vapour (blood + water flashing to gas in vacuum)
 */

let seed = 12345;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

type Joint = {name: string; p: THREE.Vector3; a: number; b: number; r: number};
const JOINTS: Joint[] = [
  {name: 'neck', p: J.neck.clone().add(new THREE.Vector3(0, 0.04, 0)), a: SEG.torso, b: SEG.head, r: 0.055},
  {name: 'shL', p: J.shoulderL, a: SEG.torso, b: SEG.uArmL, r: 0.06},
  {name: 'elL', p: J.elbowL, a: SEG.uArmL, b: SEG.fArmL, r: 0.05},
  {name: 'shR', p: J.shoulderR, a: SEG.torso, b: SEG.uArmR, r: 0.06},
  {name: 'elR', p: J.elbowR, a: SEG.uArmR, b: SEG.fArmR, r: 0.05},
  {name: 'waist', p: J.waist, a: SEG.torso, b: SEG.pelvis, r: 0.12},
  {name: 'hipL', p: J.hipL, a: SEG.pelvis, b: SEG.thighL, r: 0.075},
  {name: 'knL', p: J.kneeL, a: SEG.thighL, b: SEG.shinL, r: 0.06},
  {name: 'hipR', p: J.hipR, a: SEG.pelvis, b: SEG.thighR, r: 0.075},
  {name: 'knR', p: J.kneeR, a: SEG.thighR, b: SEG.shinR, r: 0.06},
];

type Emitter = {p: THREE.Vector3; seg: number; t0: number; dur: number; n: number; speed: number; burst: boolean};
// times in seconds of the close-up shot (shot starts at 12 s)
const EMITTERS: Emitter[] = [
  {p: J.kneeL.clone().add(new THREE.Vector3(0.02, 0, 0.07)), seg: SEG.shinL, t0: 1.55, dur: 3.2, n: 260, speed: 1.2, burst: false},
  {p: J.kneeR.clone().add(new THREE.Vector3(-0.02, 0, 0.07)), seg: SEG.shinR, t0: 1.75, dur: 3.0, n: 240, speed: 1.2, burst: false},
  {p: J.hipL.clone().add(new THREE.Vector3(0.06, 0.02, 0.08)), seg: SEG.thighL, t0: 2.05, dur: 2.8, n: 220, speed: 1.4, burst: false},
  {p: J.hipR.clone().add(new THREE.Vector3(-0.06, 0.02, 0.08)), seg: SEG.thighR, t0: 2.20, dur: 2.7, n: 220, speed: 1.4, burst: false},
  {p: J.waist.clone().add(new THREE.Vector3(0.0, 0.0, 0.14)), seg: SEG.pelvis, t0: 2.45, dur: 2.6, n: 260, speed: 1.6, burst: false},
  {p: J.shoulderL.clone().add(new THREE.Vector3(0.05, 0.02, 0.05)), seg: SEG.uArmL, t0: 2.60, dur: 2.4, n: 160, speed: 1.3, burst: false},
  {p: J.elbowL.clone().add(new THREE.Vector3(0.03, 0.0, 0.05)), seg: SEG.fArmL, t0: 2.75, dur: 2.3, n: 130, speed: 1.1, burst: false},
  {p: J.shoulderR.clone().add(new THREE.Vector3(-0.05, 0.02, 0.05)), seg: SEG.uArmR, t0: 2.80, dur: 2.3, n: 160, speed: 1.3, burst: false},
  {p: J.elbowR.clone().add(new THREE.Vector3(-0.03, 0.0, 0.05)), seg: SEG.fArmR, t0: 2.95, dur: 2.2, n: 130, speed: 1.1, burst: false},
  {p: J.head.clone().add(new THREE.Vector3(0.04, 0.0, 0.16)), seg: SEG.head, t0: 2.90, dur: 0.5, n: 420, speed: 3.2, burst: true},
  {p: J.head.clone().add(new THREE.Vector3(0.0, -0.02, 0.12)), seg: SEG.head, t0: 3.20, dur: 2.0, n: 180, speed: 1.3, burst: false},
  {p: J.neck.clone().add(new THREE.Vector3(0, 0.03, 0.08)), seg: SEG.torso, t0: 3.30, dur: 2.0, n: 160, speed: 1.5, burst: false},
  {p: new THREE.Vector3(0.0, 0.32, 0.2), seg: SEG.torso, t0: 3.50, dur: 1.9, n: 200, speed: 1.4, burst: false},
];

type Particle = {e: number; tb: number; v: THREE.Vector3; size: number; rot: THREE.Quaternion; spin: THREE.Vector3; kind: number; tint: number};

const ribbonVert = /* glsl */ `
uniform vec3 uA;
uniform vec3 uB;
uniform float uR;
uniform float uThin;
uniform float uSeed;
uniform float uBone;
uniform float uSnap;
varying vec2 vRib;
float rh(float n) { return fract(sin(n) * 43758.5453); }
float rn(float x) { float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(rh(i + uSeed), rh(i + 1.0 + uSeed), f); }
`;

export class Gore {
  group = new THREE.Group();
  astro: Astronaut;
  ribbons: {mesh: THREE.Mesh; bone: THREE.Mesh; j: Joint; mat: THREE.MeshPhysicalMaterial; bmat: THREE.MeshPhysicalMaterial}[] = [];
  crystals: THREE.InstancedMesh;
  vapor: THREE.Points;
  parts: Particle[] = [];
  vaporParts: {e: number; tb: number; v: THREE.Vector3; size: number; life: number}[] = [];
  vaporMat: THREE.ShaderMaterial;
  glow = {value: 0.5};

  constructor(astro: Astronaut) {
    this.astro = astro;
    seed = 4242;
    // ---------------- ribbons
    const tube = new THREE.CylinderGeometry(1, 1, 1, 18, 64, true);
    tube.translate(0, 0.5, 0);
    for (let i = 0; i < JOINTS.length; i++) {
      const mk = (bone: boolean) => {
        const m = new THREE.MeshPhysicalMaterial({
          color: bone ? new THREE.Color(0.78, 0.72, 0.6) : new THREE.Color(0.3, 0.02, 0.02),
          roughness: bone ? 0.55 : 0.3,
          clearcoat: bone ? 0.1 : 0.8,
          clearcoatRoughness: 0.25,
          sheen: bone ? 0 : 0.4,
          sheenColor: new THREE.Color(0.6, 0.1, 0.1),
        });
        const uni = {uA: {value: new THREE.Vector3()}, uB: {value: new THREE.Vector3()}, uR: {value: 0.05}, uThin: {value: 1}, uSeed: {value: i * 7.31 + (bone ? 3.3 : 0)}, uBone: {value: bone ? 1 : 0}, uSnap: {value: 0}, uHeat: astro.U.uHeat};
        m.userData.uni = uni;
        m.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, uni);
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\n' + ribbonVert)
            .replace('#include <beginnormal_vertex>', `
              float t = position.y;
              vec3 ax = uB - uA;
              float L = max(length(ax), 1e-5);
              vec3 d = ax / L;
              vec3 up = abs(d.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0);
              vec3 e1 = normalize(cross(d, up));
              vec3 e2 = cross(d, e1);
              float ang = atan(position.z, position.x);
              // stringy, lumpy cross-section; necking in the middle; ends flare into the torn limb
              float neck = mix(1.0, uThin, pow(sin(3.14159 * t), 0.6));
              float lump = 0.75 + 0.5 * rn(t * 9.0 + ang * 0.0) + 0.25 * sin(ang * 3.0 + t * 20.0 + uSeed) * (1.0 - uBone);
              float rad = uR * neck * lump;
              if (uBone > 0.5) {
                // bone snaps: two splintered spikes once over-stretched
                float gap = uSnap * 0.5;
                float sp = smoothstep(0.5 - gap - 0.18, 0.5 - gap, t) * (1.0 - smoothstep(0.5 + gap, 0.5 + gap + 0.18, t));
                rad *= 1.0 - (uSnap > 0.0 ? sp : 0.0);
              }
              vec3 radial = cos(ang) * e1 + sin(ang) * e2;
              // slight helical twist of the fibres
              vec3 offs = (rn(t * 3.0) - 0.5) * 0.15 * uR * e1 * (1.0 - uBone);
              vec3 objectNormal = radial;
              vRib = vec2(ang, t * L);
            `)
            .replace('#include <begin_vertex>', `
              vec3 transformed = uA + d * (t * L) + radial * rad + offs;
            `)
;
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', `#include <common>
              uniform float uBone; uniform float uSeed; uniform float uHeat;
              varying vec2 vRib;
              float fh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
              float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fh(i), fh(i + vec2(1,0)), f.x), mix(fh(i + vec2(0,1)), fh(i + vec2(1,1)), f.x), f.y); }
            `)
            .replace('#include <color_fragment>', `#include <color_fragment>
              {
                // muscle fibres run along the stretch; fascia and fat streaks
                float fib = fn(vec2(vRib.x * 9.0 + uSeed, vRib.y * 4.0));
                float fib2 = fn(vec2(vRib.x * 30.0, vRib.y * 1.5 + uSeed));
                vec3 c = uBone > 0.5 ? mix(vec3(0.8, 0.74, 0.62), vec3(0.55, 0.12, 0.08), fib * 0.5)
                                     : mix(vec3(0.34, 0.02, 0.022), vec3(0.1, 0.004, 0.006), fib);
                if (uBone < 0.5) c = mix(c, vec3(0.7, 0.52, 0.42), smoothstep(0.72, 0.9, fib2) * 0.7);
                diffuseColor.rgb = c;
              }
            `)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
              totalEmissiveRadiance += vec3(1.0, 0.32, 0.07) * uHeat * 1.5 * (0.5 + fn(vRib * vec2(3.0, 6.0)));
            `);
        };
        m.customProgramCacheKey = () => 'ribbon';
        const mesh = new THREE.Mesh(tube, m);
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        return {mesh, m};
      };
      const f = mk(false), b = mk(true);
      this.group.add(f.mesh, b.mesh);
      this.ribbons.push({mesh: f.mesh, bone: b.mesh, j: JOINTS[i], mat: f.m, bmat: b.m});
    }

    // ---------------- crystals / droplets
    for (let e = 0; e < EMITTERS.length; e++) {
      const em = EMITTERS[e];
      for (let k = 0; k < em.n; k++) {
        const u = rnd();
        const tb = em.t0 + (em.burst ? em.dur * u * u : em.dur * Math.pow(u, 1.3));
        const dir = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
        // biased outward from the body axis and forward
        const out = em.p.clone().setY(0).normalize();
        dir.add(out.multiplyScalar(0.6)).add(new THREE.Vector3(0, 0, 0.4)).normalize();
        const sp = em.speed * (0.25 + 0.9 * Math.pow(rnd(), 1.5));
        const kind = rnd() < 0.12 ? 2 : rnd() < 0.5 ? 1 : 0;
        this.parts.push({
          e, tb, v: dir.multiplyScalar(sp),
          size: 0.003 + 0.011 * Math.pow(rnd(), 2.2),
          rot: new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 6.3, rnd() * 6.3, rnd() * 6.3)),
          spin: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(14),
          kind, tint: rnd(),
        });
      }
      const nv = Math.round(em.n * (em.burst ? 0.8 : 0.45));
      for (let k = 0; k < nv; k++) {
        const u = rnd();
        const tb = em.t0 + (em.burst ? em.dur * u * u * 0.6 : em.dur * u);
        const dir = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
        dir.add(new THREE.Vector3(0, 0, 0.5)).normalize();
        this.vaporParts.push({e, tb, v: dir.multiplyScalar(em.speed * (0.5 + 1.4 * rnd())), size: 0.04 + 0.08 * rnd(), life: 0.6 + 1.2 * rnd()});
      }
    }
    const oct = new THREE.OctahedronGeometry(1, 0);
    const cmat = new THREE.MeshPhysicalMaterial({color: 0xffffff, roughness: 0.2, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.08, ior: 1.31, specularIntensity: 1, emissive: new THREE.Color(0.06, 0.004, 0.004)});
    cmat.onBeforeCompile = (sh) => {
      sh.uniforms.uGlow = this.glow;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uGlow;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * uGlow;');
    };
    cmat.customProgramCacheKey = () => 'crystal';
    this.crystals = new THREE.InstancedMesh(oct, cmat, this.parts.length);
    this.crystals.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.crystals.frustumCulled = false;
    this.crystals.castShadow = false;
    for (let i = 0; i < this.parts.length; i++) this.crystals.setColorAt(i, new THREE.Color(0.3, 0.02, 0.02));
    this.group.add(this.crystals);

    // ---------------- vapour
    const vg = new THREE.BufferGeometry();
    const n = this.vaporParts.length;
    vg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    vg.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(n), 1));
    vg.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(n), 1));
    vg.setAttribute('aTint', new THREE.BufferAttribute(new Float32Array(n).map(() => rnd()), 1));
    this.vaporMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {uProj: {value: 1000}, uKey: {value: new THREE.Color()}, uAmb: {value: new THREE.Color()}},
      vertexShader: /* glsl */ `
        attribute float aSize; attribute float aAlpha; attribute float aTint;
        uniform float uProj;
        varying float vA; varying float vT;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uProj / max(-mv.z, 0.05), 0.0, 900.0);
          vA = aAlpha; vT = aTint;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uKey; uniform vec3 uAmb;
        varying float vA; varying float vT;
        void main() {
          vec2 c = gl_PointCoord * 2.0 - 1.0;
          float d = dot(c, c);
          if (d > 1.0) discard;
          float a = exp(-d * 3.5) * vA;
          vec3 tint = mix(vec3(1.0, 0.28, 0.25), vec3(1.0, 0.8, 0.76), vT * vT);
          gl_FragColor = vec4((uKey * 0.035 + uAmb * 0.35) * tint * a, 1.0);
        }`,
    });
    this.vapor = new THREE.Points(vg, this.vaporMat);
    this.vapor.frustumCulled = false;
    this.group.add(this.vapor);
  }

  update(s: AstroState, _env: THREE.Texture, v: View) {
    const A = this.astro;
    // gore lives in the body frame
    this.group.quaternion.copy(A.body.quaternion);
    this.group.scale.copy(A.body.scale);
    const t = s.time;
    const axis = A.U.uAxis.value as THREE.Vector3;
    const show = s.gore > 0;
    this.group.visible = show;
    if (!show) return;

    // ---- ribbons
    for (const r of this.ribbons) {
      const pa = A.deformPoint(r.j.p, r.j.a);
      const pb = A.deformPoint(r.j.p, r.j.b);
      const L = pa.distanceTo(pb);
      const vis = L > 0.004;
      r.mesh.visible = vis;
      r.bone.visible = vis;
      if (!vis) continue;
      const thin = Math.max(0.08, Math.min(1, Math.sqrt(0.06 / (0.06 + L))));
      const u = r.mat.userData.uni;
      u.uA.value.copy(pa); u.uB.value.copy(pb);
      u.uR.value = r.j.r / Math.sqrt(s.stretch) * 0.95;
      u.uThin.value = thin;
      const b = r.bmat.userData.uni;
      b.uA.value.copy(pa); b.uB.value.copy(pb);
      b.uR.value = r.j.r * 0.22 / Math.sqrt(s.stretch);
      b.uThin.value = Math.max(0.35, thin);
      b.uSnap.value = Math.max(0, (L - 0.12) * 1.2);
    }

    // ---- crystals
    const m = new THREE.Matrix4();
    const tmp = new THREE.Vector3();
    const col = new THREE.Color();
    const S = new THREE.Matrix4();
    const elong = 1 + 2.5 * (s.stretch - 1);
    // scale along axis: I + (k-1) a a^T
    const a = axis;
    const k = elong - 1;
    S.set(1 + k * a.x * a.x, k * a.x * a.y, k * a.x * a.z, 0, k * a.y * a.x, 1 + k * a.y * a.y, k * a.y * a.z, 0, k * a.z * a.x, k * a.z * a.y, 1 + k * a.z * a.z, 0, 0, 0, 0, 1);
    const sq = 1 / Math.sqrt(elong);
    for (let i = 0; i < this.parts.length; i++) {
      const p = this.parts[i];
      const age = t - p.tb;
      if (age < 0 || s.gore <= 0) {
        m.makeScale(0, 0, 0);
        this.crystals.setMatrixAt(i, m);
        continue;
      }
      const em = EMITTERS[p.e];
      // ballistic in the body's rest frame, then carried by the same tidal map as the body
      tmp.copy(em.p).addScaledVector(p.v, age);
      const pos = A.deformPoint(tmp, em.seg);
      // extra infall towards the hole: tidal acceleration grows as the body stretches
      pos.addScaledVector(axis, 0.6 * (s.stretch - 1) * age * age * (pos.dot(axis) > 0 ? 1 : -0.5));
      const q = p.rot.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(p.spin.x * age, p.spin.y * age, p.spin.z * age)));
      const freeze = Math.min(1, age / 0.35);
      const sz = p.size * (0.6 + 0.4 * Math.min(1, age * 4));
      const R = new THREE.Matrix4().makeRotationFromQuaternion(q);
      // droplets round, crystals elongated
      const Sc = new THREE.Matrix4().makeScale(sz * (1 + freeze * 0.6), sz * (1 - freeze * 0.35) * sq, sz * sq);
      m.copy(S).multiply(R).multiply(Sc);
      m.setPosition(pos);
      this.crystals.setMatrixAt(i, m);
      // liquid (dark, glossy) -> frozen crystal (brighter, sparkly); some frost-white
      if (p.kind === 2) col.setRGB(0.55, 0.42, 0.42);
      else col.setRGB(0.25 + 0.5 * freeze * (0.6 + 0.4 * p.tint), 0.01 + 0.05 * freeze, 0.012 + 0.05 * freeze);
      col.multiplyScalar(1 + s.heat * 0.5);
      this.crystals.setColorAt(i, col);
    }
    this.crystals.instanceMatrix.needsUpdate = true;
    if (this.crystals.instanceColor) this.crystals.instanceColor.needsUpdate = true;

    // ---- vapour
    const vg = this.vapor.geometry;
    const pa = vg.attributes.position as THREE.BufferAttribute;
    const sa = vg.attributes.aSize as THREE.BufferAttribute;
    const al = vg.attributes.aAlpha as THREE.BufferAttribute;
    for (let i = 0; i < this.vaporParts.length; i++) {
      const p = this.vaporParts[i];
      const age = t - p.tb;
      if (age < 0 || age > p.life) {
        sa.setX(i, 0);
        al.setX(i, 0);
        continue;
      }
      const em = EMITTERS[p.e];
      // vapour expands fast then coasts (decelerating cloud front)
      tmp.copy(em.p).addScaledVector(p.v, (1 - Math.exp(-age * 2.2)) / 2.2 * 1.6);
      const pos = A.deformPoint(tmp, em.seg);
      pa.setXYZ(i, pos.x, pos.y, pos.z);
      const f = age / p.life;
      sa.setX(i, p.size * (0.4 + 2.2 * Math.sqrt(f)));
      al.setX(i, Math.pow(1 - f, 2) * Math.min(1, age * 12) * 0.5);
    }
    pa.needsUpdate = true;
    sa.needsUpdate = true;
    al.needsUpdate = true;
    this.vaporMat.uniforms.uProj.value = v.rect.h / (2 * Math.tan(THREE.MathUtils.degToRad(v.fov) / 2));
    this.vaporMat.uniforms.uKey.value.copy(s.keyColor).multiplyScalar(s.keyIntensity);
    this.glow.value = 0.04 * s.keyIntensity;
    this.vaporMat.uniforms.uAmb.value.setRGB(0.25, 0.22, 0.2).multiplyScalar(s.envIntensity);
  }
}
