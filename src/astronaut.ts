import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {View} from './shots';
import {Gore} from './gore';

/* =====================================================================================
 * Procedural EVA astronaut.
 * Local space: +Y head, -Y feet, +Z front (visor), origin at the pelvis (~centre of mass).
 * Every vertex carries aSeg (rigid body segment) and aInfo (u around, v along, material sub-id, rand).
 * All deformation happens in the vertex shader:
 *     rest -> segment rigid transform (limb swing) -> tidal stretch along the radial axis
 *     (stretch s along A, squeeze 1/sqrt(s) across) -> per-segment separation (joints tear apart)
 * ===================================================================================== */

import {SEG, NSEG, J, PIVOT, PARENT} from './rig';
export {SEG, NSEG, J};

// ------------------------------------------------------------------ tiny JS noise for geometry folds
function hash3(x: number, y: number, z: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function vnoise3(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t: number) => t * t * (3 - 2 * t);
  const u = s(xf), v = s(yf), w = s(zf);
  let r = 0;
  for (let k = 0; k < 2; k++) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    r += hash3(xi + i, yi + j, zi + k) * (i ? u : 1 - u) * (j ? v : 1 - v) * (k ? w : 1 - w);
  }
  return r;
}
let seedCounter = 1;
const rnd = () => {
  seedCounter = (seedCounter * 16807) % 2147483647;
  return (seedCounter - 1) / 2147483646;
};

function tag(geo: THREE.BufferGeometry, seg: number, sub: number) {
  const g = geo.index ? geo : geo;
  const n = g.attributes.position.count;
  const segA = new Float32Array(n).fill(seg);
  const info = new Float32Array(n * 4);
  const uv = g.attributes.uv;
  const r = rnd();
  for (let i = 0; i < n; i++) {
    info[i * 4] = uv ? uv.getX(i) : 0;
    info[i * 4 + 1] = uv ? uv.getY(i) : 0;
    info[i * 4 + 2] = sub;
    info[i * 4 + 3] = r;
  }
  g.setAttribute('aSeg', new THREE.BufferAttribute(segA, 1));
  g.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

/** Fold displacement along normals: ring-like creases + irregular wrinkles. */
function wrinkle(geo: THREE.BufferGeometry, amp: number, freqAlong: number, seed: number) {
  const p = geo.attributes.position, nrm = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    const ca = Math.cos(u * Math.PI * 2), sa = Math.sin(u * Math.PI * 2);
    const n1 = vnoise3(v * freqAlong + seed, ca * 1.6, sa * 1.6);
    const n2 = vnoise3(v * freqAlong * 2.7 + 7 + seed, ca * 3.5, sa * 3.5);
    const crease = Math.pow(Math.abs(Math.sin((v * freqAlong + n1 * 1.8) * Math.PI)), 0.6);
    const d = amp * ((crease - 0.6) * 0.8 + (n2 - 0.5) * 0.7);
    p.setXYZ(i, p.getX(i) + nrm.getX(i) * d, p.getY(i) + nrm.getY(i) * d, p.getZ(i) + nrm.getZ(i) * d);
  }
  geo.computeVertexNormals();
}

/** Lathe limb from a to b with radius profile r(v). */
function limb(a: THREE.Vector3, b: THREE.Vector3, prof: (v: number) => number, radial = 28, along = 40, squash = 1) {
  const pts: THREE.Vector2[] = [];
  const L = a.distanceTo(b);
  for (let i = 0; i <= along; i++) {
    const v = i / along;
    pts.push(new THREE.Vector2(Math.max(prof(v), 0.0005), v * L));
  }
  const geo = new THREE.LatheGeometry(pts, radial);
  geo.scale(1, 1, squash);
  const dir = b.clone().sub(a).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  geo.applyQuaternion(q);
  geo.translate(a.x, a.y, a.z);
  // lathe uv: x around, y along (0..1)
  return geo;
}
const capsuleProf = (r0: number, r1: number, cap0 = true, cap1 = true, L = 1) => (v: number) => {
  const r = r0 + (r1 - r0) * v;
  const c0 = r0 / L, c1 = r1 / L;
  if (cap0 && v < c0) return r0 * Math.sqrt(Math.max(0, 1 - Math.pow((c0 - v) / c0, 2)));
  if (cap1 && v > 1 - c1) return r1 * Math.sqrt(Math.max(0, 1 - Math.pow((v - (1 - c1)) / c1, 2)));
  return r;
};

function roundedBox(sx: number, sy: number, sz: number, rad: number, seg = 10) {
  const geo = new THREE.BoxGeometry(sx, sy, sz, seg, seg, seg);
  const p = geo.attributes.position;
  const hx = sx / 2 - rad, hy = sy / 2 - rad, hz = sz / 2 - rad;
  const v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    c.set(THREE.MathUtils.clamp(v.x, -hx, hx), THREE.MathUtils.clamp(v.y, -hy, hy), THREE.MathUtils.clamp(v.z, -hz, hz));
    const d = v.clone().sub(c);
    if (d.lengthSq() < 1e-12) continue;
    d.normalize().multiplyScalar(rad);
    p.setXYZ(i, c.x + d.x, c.y + d.y, c.z + d.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function torus(r: number, tube: number, at: THREE.Vector3, axis: THREE.Vector3, radialSeg = 12, tubSeg = 48) {
  const g = new THREE.TorusGeometry(r, tube, radialSeg, tubSeg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis.clone().normalize()));
  g.translate(at.x, at.y, at.z);
  return g;
}

function place(g: THREE.BufferGeometry, pos: THREE.Vector3, quat?: THREE.Quaternion) {
  if (quat) g.applyQuaternion(quat);
  g.translate(pos.x, pos.y, pos.z);
  return g;
}

// ------------------------------------------------------------------ shader injection
export type SharedUniforms = Record<string, {value: any}>;

export function makeShared(): SharedUniforms {
  return {
    uSegMat: {value: Array.from({length: NSEG}, () => new THREE.Matrix4())},
    uSegOff: {value: Array.from({length: NSEG}, () => new THREE.Vector3())},
    uSegTear: {value: new Array(NSEG).fill(0)},
    uAxis: {value: new THREE.Vector3(0, -1, 0)},
    uStretch: {value: 1},
    uNonlin: {value: 0},
    uStrain: {value: 0},
    uHeat: {value: 0},
    uTime: {value: 0},
    uBlood: {value: 0},
    uCrack: {value: 0},
    uShatter: {value: -1},
  };
}

const deformPars = /* glsl */ `
uniform mat4 uSegMat[${NSEG}];
uniform vec3 uSegOff[${NSEG}];
uniform vec3 uAxis;
uniform float uStretch;
uniform float uNonlin;
uniform float uTime;
attribute float aSeg;
attribute vec4 aInfo;
varying vec3 vObj;
varying vec4 vInfo;
varying float vSeg;
vec3 tidal(vec3 p) {
  float x = dot(p, uAxis);
  vec3 pt = p - x * uAxis;
  float xp = max(x, 0.0);
  float xn = x * uStretch + uNonlin * xp * xp;
  return xn * uAxis + pt * inversesqrt(uStretch);
}
vec3 tidalN(vec3 p, vec3 n) {
  float x = dot(p, uAxis);
  float dxn = uStretch + 2.0 * uNonlin * max(x, 0.0);
  float nA = dot(n, uAxis);
  vec3 nT = n - nA * uAxis;
  return normalize(nA / dxn * uAxis + nT * sqrt(uStretch));
}
`;

const noiseGLSL = /* glsl */ `
float eh13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float evn(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(eh13(i), eh13(i + vec3(1,0,0)), f.x), mix(eh13(i + vec3(0,1,0)), eh13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(eh13(i + vec3(0,0,1)), eh13(i + vec3(1,0,1)), f.x), mix(eh13(i + vec3(0,1,1)), eh13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float efbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * evn(p); p = p * 2.07 + 5.3; a *= 0.5; } return s / 0.9375; }
vec3 bumpN(vec3 surf_pos, vec3 surf_norm, float h, float faceDir) {
  vec3 vSigmaX = dFdx(surf_pos);
  vec3 vSigmaY = dFdy(surf_pos);
  vec3 vN = surf_norm;
  vec3 R1 = cross(vSigmaY, vN);
  vec3 R2 = cross(vN, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec2 dHdxy = vec2(dFdx(h), dFdy(h));
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}
`;

/**
 * kind: 0 fabric, 1 hard shell, 2 metal ring, 3 glove, 4 boot, 5 dark interior, 6 patch
 */
function injectBody(mat: THREE.MeshPhysicalMaterial, U: SharedUniforms, kind: number) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + deformPars)
      .replace('#include <beginnormal_vertex>', `
        int si = int(aSeg + 0.5);
        mat4 SM = uSegMat[si];
        vec3 restP = (SM * vec4(position, 1.0)).xyz;
        vec3 objectNormal = tidalN(restP, normalize(mat3(SM) * normal));
        #ifdef USE_TANGENT
        vec3 objectTangent = vec3(tangent.xyz);
        #endif
      `)
      .replace('#include <begin_vertex>', `
        vec3 transformed = tidal(restP) + uSegOff[si];
        vObj = position;
        vInfo = aInfo;
        vSeg = aSeg;
      `);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uSegTear[${NSEG}];
        uniform float uStrain;
        uniform float uHeat;
        uniform float uBlood;
        uniform float uTime;
        varying vec3 vObj;
        varying vec4 vInfo;
        varying float vSeg;
        ${noiseGLSL}
        float gTorn; float gEdge; float gStain; float gSeam;
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          int si = int(vSeg + 0.5);
          float tear = uSegTear[si];
          float u = vInfo.x, v = vInfo.y;
          // seams: two longitudinal seams + three circumferential seams per limb panel
          float sU = abs(fract(u * 2.0) - 0.5) * 2.0;
          float sV = abs(fract(v * 3.0) - 0.5) * 2.0;
          float seamD = min(sU * 1.4, sV * 0.9);
          gSeam = ${kind === 0 ? '1.0 - smoothstep(0.012, 0.03, seamD)' : '0.0'};
          // tearability: seams and noisy weak spots go first
          float n = efbm(vObj * 11.0 + vSeg * 3.7);
          float T = 0.62 * n + 0.38 * clamp(seamD * 3.0, 0.0, 1.0);
          float tt = tear * 1.15;
          gTorn = ${kind <= 1 || kind === 3 || kind === 4 ? '1.0 - smoothstep(tt - 0.03, tt, T)' : '0.0'};
          gEdge = ${kind <= 1 || kind === 3 || kind === 4 ? 'smoothstep(tt - 0.03, tt, T) * (1.0 - smoothstep(tt, tt + 0.035, T))' : '0.0'};
          gStain = ${kind <= 1 || kind === 3 || kind === 4 ? '(1.0 - smoothstep(tt, tt + 0.34, T)) * step(0.001, tear)' : '0.0'};
          vec3 base = diffuseColor.rgb;
          // seam piping and stitches; strain pulls stitches apart (light gaps)
          float stitch = step(0.5, fract(v * 140.0 + u * 3.0));
          base *= 1.0 - gSeam * (0.25 + 0.15 * stitch);
          base = mix(base, base * 1.08, gSeam * uStrain * stitch);
          // frozen blood soaking into the fabric
          vec3 bloodDry = vec3(0.16, 0.012, 0.012);
          base = mix(base, bloodDry * (0.7 + 0.6 * n), clamp(gStain * (0.55 + 0.45 * n) * uBlood, 0.0, 0.92));
          // exposed tissue
          float fib = evn(vec3(vObj.x * 60.0, vObj.y * 9.0, vObj.z * 60.0));
          float fat = smoothstep(0.62, 0.8, efbm(vObj * 23.0 + 9.0));
          vec3 flesh = mix(vec3(0.32, 0.018, 0.02), vec3(0.11, 0.004, 0.006), fib);
          flesh = mix(flesh, vec3(0.62, 0.42, 0.33), fat * 0.6);
          base = mix(base, flesh, gTorn);
          // frayed white fibres at the tear edge
          base = mix(base, vec3(0.92, 0.9, 0.86), gEdge * 0.8);
          diffuseColor.rgb = base;
        }
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.28, gTorn);
        roughnessFactor = mix(roughnessFactor, 0.5, gStain * uBlood * 0.6);
      `)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float hgt = 0.0;
          ${kind === 0 ? `
          // woven ortho-fabric + soft wrinkles (wrinkles flatten as the suit is pulled taut)
          hgt += (evn(vec3(vInfo.x * 220.0, vInfo.y * 260.0, vSeg)) - 0.5) * 0.00035;
          hgt += (efbm(vec3(vInfo.x * 9.0, vInfo.y * 18.0, vSeg * 2.0)) - 0.5) * 0.004 * (1.0 - 0.8 * uStrain);
          hgt -= gSeam * 0.0012;` : ''}
          ${kind === 3 || kind === 4 ? `hgt += (efbm(vObj * 120.0) - 0.5) * 0.0008;` : ''}
          hgt += (evn(vObj * 90.0) - 0.5) * 0.0015 * gTorn;
          hgt -= gTorn * 0.004;
          normal = bumpN(-vViewPosition, normal, hgt, faceDirection);
        }
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.36, 0.08) * uHeat * (0.6 + 0.8 * gTorn) * (0.5 + efbm(vObj * 7.0 + uTime));
      `);
  };
  mat.customProgramCacheKey = () => 'body' + kind;
}

function makeDepthMat(U: SharedUniforms) {
  const m = new THREE.MeshDepthMaterial({depthPacking: THREE.RGBADepthPacking});
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + deformPars)
      .replace('#include <begin_vertex>', `
        int si = int(aSeg + 0.5);
        vec3 restP = (uSegMat[si] * vec4(position, 1.0)).xyz;
        vec3 transformed = tidal(restP) + uSegOff[si];
      `);
  };
  m.customProgramCacheKey = () => 'bodyDepth';
  return m;
}

// ------------------------------------------------------------------ patch texture (fictional mission emblem)
function patchTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c9a54a';
  g.beginPath(); g.arc(128, 128, 126, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#0d1a33';
  g.beginPath(); g.arc(128, 128, 112, 0, Math.PI * 2); g.fill();
  // stylised accretion ring around a black disc
  g.strokeStyle = '#f2e6c8'; g.lineWidth = 9;
  g.beginPath(); g.ellipse(128, 132, 88, 26, -0.25, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#000000';
  g.beginPath(); g.arc(128, 128, 38, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#f2e6c8'; g.lineWidth = 9;
  g.beginPath(); g.ellipse(128, 132, 88, 26, -0.25, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
  g.fillStyle = '#ffffff';
  for (const [x, y, r] of [[70, 70, 4], [190, 80, 3], [175, 190, 3.5], [60, 175, 2.5]] as const) {
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export type AstroState = {
  pos: THREE.Vector3;        // camera-relative world position (m)
  quat: THREE.Quaternion;    // body orientation in world
  axisWorld: THREE.Vector3;  // unit direction to the hole (world)
  stretch: number;
  nonlin: number;
  sep: number;               // joint separation gain
  align: number;             // limbs swing to align with the tidal axis 0..1
  tear: number[];            // per segment
  strain: number;
  blood: number;
  heat: number;
  crack: number;
  shatter: number;           // seconds since visor shatter (-1 = intact)
  time: number;              // seconds (shot time)
  gore: number;              // particle emission master 0..1
  keyDir: THREE.Vector3;     // direction *towards* the key light (world)
  keyColor: THREE.Color;
  keyIntensity: number;
  envIntensity: number;
  scale: number;
  fill?: number;
};

export class Astronaut {
  root = new THREE.Group();
  body = new THREE.Group();
  U = makeShared();
  key: THREE.DirectionalLight;
  fillL: THREE.DirectionalLight;
  mats: THREE.MeshPhysicalMaterial[] = [];
  visorMat: THREE.MeshPhysicalMaterial;
  segMats: THREE.Matrix4[] = [];
  gore: Gore;
  ribbons: THREE.Mesh[] = [];

  constructor() {
    seedCounter = 7;
    const U = this.U;
    const fabric = new THREE.MeshPhysicalMaterial({color: new THREE.Color(0.8, 0.79, 0.76), roughness: 0.82, sheen: 0.6, sheenRoughness: 0.55, sheenColor: new THREE.Color(0.9, 0.9, 0.88)});
    const hard = new THREE.MeshPhysicalMaterial({color: new THREE.Color(0.83, 0.83, 0.82), roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.3});
    const metal = new THREE.MeshPhysicalMaterial({color: new THREE.Color(0.62, 0.64, 0.68), metalness: 1, roughness: 0.32});
    const metalRed = new THREE.MeshPhysicalMaterial({color: new THREE.Color(0.55, 0.09, 0.07), metalness: 0.9, roughness: 0.35});
    const metalBlue = new THREE.MeshPhysicalMaterial({color: new THREE.Color(0.12, 0.2, 0.45), metalness: 0.9, roughness: 0.35});
    const glove = new THREE.MeshPhysicalMaterial({color: new THREE.Color(0.72, 0.71, 0.68), roughness: 0.75, sheen: 0.4});
    const sole = new THREE.MeshPhysicalMaterial({color: new THREE.Color(0.07, 0.07, 0.075), roughness: 0.8});
    const dark = new THREE.MeshPhysicalMaterial({color: new THREE.Color(0.03, 0.028, 0.026), roughness: 0.9, side: THREE.DoubleSide});
    const patch = new THREE.MeshPhysicalMaterial({map: patchTexture(), roughness: 0.7, sheen: 0.3});
    this.visorMat = new THREE.MeshPhysicalMaterial({color: new THREE.Color(1.0, 0.76, 0.33), metalness: 1, roughness: 0.07, side: THREE.DoubleSide, envMapIntensity: 1.4});

    const kinds: [THREE.MeshPhysicalMaterial, number][] = [[fabric, 0], [hard, 1], [metal, 2], [metalRed, 2], [metalBlue, 2], [glove, 3], [sole, 4], [dark, 5], [patch, 6]];
    for (const [m, k] of kinds) injectBody(m, U, k);
    this.mats = kinds.map((k) => k[0]);

    const geos = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const add = (m: THREE.Material, g: THREE.BufferGeometry, seg: number, sub = 0) => {
      tag(g, seg, sub);
      if (!geos.has(m)) geos.set(m, []);
      geos.get(m)!.push(g.index ? g.toNonIndexed() : g);
    };

    // ---------------- torso (hard upper torso + fabric lower torso)
    const hut = limb(new THREE.Vector3(0, 0.08, 0), new THREE.Vector3(0, 0.56, 0), (v) => {
      const w = 0.2 + 0.07 * Math.sin(Math.min(v * 1.25, 1) * Math.PI * 0.85);
      return v > 0.86 ? w * Math.sqrt(Math.max(0, 1 - Math.pow((v - 0.86) / 0.16, 2))) + 0.065 : w;
    }, 40, 40, 0.68);
    add(hard, hut, SEG.torso);
    // display & control module on the chest
    add(hard, place(roundedBox(0.27, 0.13, 0.09, 0.02, 6), new THREE.Vector3(0, 0.3, 0.17)), SEG.torso);
    for (let i = 0; i < 4; i++) {
      const knob = new THREE.CylinderGeometry(0.012, 0.012, 0.025, 14);
      knob.rotateX(Math.PI / 2);
      add(i % 2 ? metalBlue : metal, place(knob, new THREE.Vector3(-0.09 + i * 0.06, 0.32, 0.225)), SEG.torso);
    }
    const hoseL = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.1, 0.27, 0.2), new THREE.Vector3(0.17, 0.2, 0.17), new THREE.Vector3(0.21, 0.12, 0.08), new THREE.Vector3(0.18, 0.05, -0.08)]), 24, 0.011, 8);
    add(metal, hoseL, SEG.torso);
    // PLSS backpack
    add(hard, place(roundedBox(0.5, 0.66, 0.22, 0.05, 10), new THREE.Vector3(0, 0.27, -0.27)), SEG.torso);
    add(hard, place(roundedBox(0.42, 0.18, 0.08, 0.03, 6), new THREE.Vector3(0, 0.62, -0.25)), SEG.torso);
    add(metal, place(roundedBox(0.38, 0.03, 0.18, 0.01, 4), new THREE.Vector3(0, 0.0, -0.27)), SEG.torso);
    // neck ring & waist ring
    add(metal, torus(0.12, 0.016, J.neck.clone().add(new THREE.Vector3(0, 0.03, 0.01)), new THREE.Vector3(0, 1, 0.12)), SEG.torso);
    add(metal, torus(0.2, 0.016, new THREE.Vector3(0, 0.075, 0), new THREE.Vector3(0, 1, 0), 10, 64), SEG.torso);
    // lower torso / brief
    const brief = limb(new THREE.Vector3(0, -0.2, 0), new THREE.Vector3(0, 0.09, 0), (v) => 0.15 + 0.045 * Math.sin(v * Math.PI * 0.9) + 0.012 * Math.sin(v * 30), 36, 30, 0.82);
    wrinkle(brief, 0.006, 4, 3);
    add(fabric, brief, SEG.pelvis);

    // ---------------- helmet
    // shell: crown, back and chin; the front opening is filled by the visor
    const crown = new THREE.SphereGeometry(0.168, 48, 10, 0, Math.PI * 2, 0, Math.PI * 0.23);
    const back = new THREE.SphereGeometry(0.168, 48, 24, Math.PI * 0.84, Math.PI * 1.32, Math.PI * 0.2, Math.PI * 0.52);
    const chin = new THREE.SphereGeometry(0.168, 48, 6, 0, Math.PI * 2, Math.PI * 0.68, Math.PI * 0.12);
    for (const g of [crown, back, chin]) { g.rotateX(0.12); add(hard, place(g, J.head), SEG.head); }
    // visor (front cap) - separate mesh for cracking / shattering
    const visorGeo = new THREE.SphereGeometry(0.173, 72, 48, Math.PI * 0.16, Math.PI * 0.68, Math.PI * 0.2, Math.PI * 0.5);
    const visorIdx = this.buildVisor(visorGeo);
    // interior (comm cap / head), dark
    add(dark, place(new THREE.SphereGeometry(0.115, 24, 18), J.head.clone().add(new THREE.Vector3(0, -0.01, -0.01))), SEG.head);
    add(dark, place(new THREE.SphereGeometry(0.164, 32, 20), J.head), SEG.head);
    // helmet lights
    for (const s of [1, -1]) {
      const lg = new THREE.CylinderGeometry(0.03, 0.03, 0.06, 18);
      lg.rotateX(Math.PI / 2);
      add(hard, place(lg, J.head.clone().add(new THREE.Vector3(s * 0.165, 0.06, 0.01))), SEG.head);
      const lens = new THREE.CircleGeometry(0.024, 18);
      add(metal, place(lens, J.head.clone().add(new THREE.Vector3(s * 0.165, 0.06, 0.042))), SEG.head);
    }

    // ---------------- arms
    for (const side of ['L', 'R'] as const) {
      const sh = side === 'L' ? J.shoulderL : J.shoulderR;
      const el = side === 'L' ? J.elbowL : J.elbowR;
      const wr = side === 'L' ? J.wristL : J.wristR;
      const sU = side === 'L' ? SEG.uArmL : SEG.uArmR;
      const sF = side === 'L' ? SEG.fArmL : SEG.fArmR;
      const sgn = side === 'L' ? 1 : -1;
      const ua = limb(sh.clone().add(new THREE.Vector3(-sgn * 0.02, 0.03, 0)), el, (v) => {
        const base = 0.083 - 0.012 * v;
        const bell = v > 0.82 ? 0.006 * Math.sin((v - 0.82) * 90) : 0;
        return (v < 0.08 ? base * Math.sqrt(v / 0.08) * 0.4 + base * 0.6 : base) + bell;
      }, 30, 44);
      wrinkle(ua, 0.0055, 5, sgn * 11);
      add(fabric, ua, sU);
      const fa = limb(el, wr, (v) => {
        const base = 0.071 - 0.014 * v;
        const bell = v < 0.2 ? 0.006 * Math.sin(v * 90) : 0;
        return base + bell;
      }, 30, 40);
      wrinkle(fa, 0.005, 6, sgn * 23);
      add(fabric, fa, sF);
      // wrist disconnect ring
      const dir = wr.clone().sub(el).normalize();
      add(side === 'L' ? metalRed : metalBlue, torus(0.06, 0.013, wr.clone().sub(dir.clone().multiplyScalar(0.01)), dir), sF);
      // glove: gauntlet + palm + fingers + thumb
      const gaunt = limb(wr, wr.clone().add(dir.clone().multiplyScalar(0.07)), (v) => 0.056 - 0.012 * v, 24, 10);
      add(glove, gaunt, sF);
      const palmC = wr.clone().add(dir.clone().multiplyScalar(0.12));
      const qPalm = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
      const palm = roundedBox(0.085, 0.1, 0.038, 0.016, 6);
      add(glove, place(palm, palmC, qPalm), sF);
      for (let f = 0; f < 4; f++) {
        const off = new THREE.Vector3((f - 1.5) * 0.021, -0.05, 0.004).applyQuaternion(qPalm);
        const base = palmC.clone().add(off);
        const curl = new THREE.Vector3(0, 0, 0.35 + 0.08 * f).normalize();
        const fd = dir.clone().add(curl.applyQuaternion(qPalm).multiplyScalar(0.5)).normalize();
        const len = f === 1 || f === 2 ? 0.085 : 0.072;
        add(glove, limb(base, base.clone().add(fd.multiplyScalar(len)), capsuleProf(0.0115, 0.0105, true, true, len), 12, 10), sF);
      }
      const tb = palmC.clone().add(new THREE.Vector3(sgn * 0.04, 0.0, 0.02).applyQuaternion(qPalm));
      const td = dir.clone().add(new THREE.Vector3(0, 0, 0.6).applyQuaternion(qPalm)).normalize();
      add(glove, limb(tb, tb.clone().add(td.multiplyScalar(0.065)), capsuleProf(0.013, 0.011, true, true, 0.065), 12, 10), sF);
      // shoulder bearing
      add(metal, torus(0.085, 0.012, sh.clone().add(new THREE.Vector3(-sgn * 0.01, 0.03, 0)), new THREE.Vector3(sgn, -0.25, 0)), sU);
      // mission patch on the left shoulder
      if (side === 'L') {
        const pd = new THREE.CylinderGeometry(0.042, 0.042, 0.004, 32);
        // map top cap uvs
        const n = el.clone().sub(sh).normalize();
        const out = new THREE.Vector3(1, 0, 0.25).normalize();
        const outP = out.clone().sub(n.clone().multiplyScalar(out.dot(n))).normalize();
        pd.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), outP));
        const at = sh.clone().lerp(el, 0.35).add(outP.clone().multiplyScalar(0.08));
        pd.translate(at.x, at.y, at.z);
        add(patch, pd, sU);
      }
    }

    // ---------------- legs
    for (const side of ['L', 'R'] as const) {
      const hp = side === 'L' ? J.hipL : J.hipR;
      const kn = side === 'L' ? J.kneeL : J.kneeR;
      const an = side === 'L' ? J.ankleL : J.ankleR;
      const sT = side === 'L' ? SEG.thighL : SEG.thighR;
      const sS = side === 'L' ? SEG.shinL : SEG.shinR;
      const sgn = side === 'L' ? 1 : -1;
      const th = limb(hp.clone().add(new THREE.Vector3(0, 0.06, 0)), kn, (v) => {
        const base = 0.105 - 0.025 * v;
        const bell = v > 0.8 ? 0.007 * Math.sin((v - 0.8) * 80) : 0;
        return base + bell;
      }, 32, 48);
      wrinkle(th, 0.006, 5, sgn * 31);
      add(fabric, th, sT);
      const sn = limb(kn, an, (v) => {
        const base = 0.083 - 0.017 * v;
        const bell = v < 0.18 ? 0.007 * Math.sin(v * 80) : 0;
        return base + bell;
      }, 32, 44);
      wrinkle(sn, 0.0055, 6, sgn * 47);
      add(fabric, sn, sS);
      // boot
      const bootC = an.clone().add(new THREE.Vector3(0, -0.05, 0.06));
      add(hard, place(roundedBox(0.12, 0.13, 0.27, 0.05, 8), bootC), sS);
      add(sole, place(roundedBox(0.125, 0.03, 0.28, 0.012, 6), bootC.clone().add(new THREE.Vector3(0, -0.075, 0.005))), sS);
      add(metal, torus(0.07, 0.012, an.clone().add(new THREE.Vector3(0, 0.03, 0)), new THREE.Vector3(0, 1, 0.1)), sS);
      // thigh pocket
      add(fabric, place(roundedBox(0.09, 0.12, 0.03, 0.01, 4), hp.clone().lerp(kn, 0.45).add(new THREE.Vector3(sgn * 0.085, 0, 0.03)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), sgn * 1.1)), sT);
    }

    // build meshes
    const depth = makeDepthMat(U);
    for (const [m, list] of geos) {
      const merged = mergeGeometries(list.map((g) => {
        // keep only the attributes we need so merging works
        const ng = new THREE.BufferGeometry();
        for (const a of ['position', 'normal', 'uv', 'aSeg', 'aInfo']) ng.setAttribute(a, g.getAttribute(a));
        return ng;
      }));
      const mesh = new THREE.Mesh(merged!, m);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = depth;
      mesh.frustumCulled = false;
      this.body.add(mesh);
    }
    this.body.add(visorIdx);

    // key light
    this.key = new THREE.DirectionalLight(0xffffff, 3);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.01;
    this.key.shadow.radius = 3;
    this.root.add(this.key);
    this.root.add(this.key.target);
    this.fillL = new THREE.DirectionalLight(0xc8d4ff, 0.1);
    this.root.add(this.fillL);
    this.root.add(this.fillL.target);
    this.root.add(this.body);

    this.gore = new Gore(this);
    this.root.add(this.gore.group);
    for (let i = 0; i < NSEG; i++) this.segMats.push(new THREE.Matrix4());
  }

  /** Visor: split into shards (Voronoi on the surface) that can crack and blow outward. */
  buildVisor(g0: THREE.BufferGeometry) {
    // orient: SphereGeometry phi from +X... we want the visor centred on +Z, slightly downward
    const g = g0.toNonIndexed();
    g.rotateX(0.12);
    g.translate(J.head.x, J.head.y, J.head.z);
    const pos = g.attributes.position;
    const n = pos.count;
    const seeds: THREE.Vector3[] = [];
    seedCounter = 99;
    const c = J.head.clone();
    for (let i = 0; i < 40; i++) {
      const a = (rnd() - 0.5) * 2.0, b = (rnd() - 0.5) * 1.4;
      seeds.push(c.clone().add(new THREE.Vector3(Math.sin(a) * 0.17, Math.sin(b) * 0.15, Math.cos(a) * 0.17)));
    }
    const shard = new Float32Array(n * 4);
    const tri = new THREE.Vector3(), p = new THREE.Vector3();
    for (let t = 0; t < n; t += 3) {
      tri.set(0, 0, 0);
      for (let k = 0; k < 3; k++) tri.add(p.fromBufferAttribute(pos, t + k));
      tri.multiplyScalar(1 / 3);
      let best = 0, bd = 1e9;
      seeds.forEach((s, i) => {
        const d = s.distanceToSquared(tri);
        if (d < bd) { bd = d; best = i; }
      });
      const s = seeds[best];
      for (let k = 0; k < 3; k++) {
        shard[(t + k) * 4] = s.x; shard[(t + k) * 4 + 1] = s.y; shard[(t + k) * 4 + 2] = s.z; shard[(t + k) * 4 + 3] = best / 40;
      }
    }
    g.setAttribute('aShard', new THREE.BufferAttribute(shard, 4));
    tag(g, SEG.visor, 9);
    const U = this.U;
    const m = this.visorMat;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + deformPars + `
          attribute vec4 aShard;
          uniform float uShatter;
          varying vec4 vShard;
          mat3 rotAx(vec3 a, float t) { float c = cos(t), s = sin(t); return mat3(c + a.x*a.x*(1.-c), a.y*a.x*(1.-c) + a.z*s, a.z*a.x*(1.-c) - a.y*s,
            a.x*a.y*(1.-c) - a.z*s, c + a.y*a.y*(1.-c), a.z*a.y*(1.-c) + a.x*s, a.x*a.z*(1.-c) + a.y*s, a.y*a.z*(1.-c) - a.x*s, c + a.z*a.z*(1.-c)); }
        `)
        .replace('#include <beginnormal_vertex>', `
          int si = int(aSeg + 0.5);
          mat4 SM = uSegMat[si];
          vec3 lp = position; vec3 ln = normal;
          vec3 head = vec3(${J.head.x.toFixed(3)}, ${J.head.y.toFixed(3)}, ${J.head.z.toFixed(3)});
          vec3 imp = head + vec3(0.06, 0.03, 0.16);
          float dImp = length(aShard.xyz - imp);
          float tl = uShatter - dImp * 0.6;  // shards near the impact go first
          float frees = step(0.0, tl) * step(dImp, 0.2);
          if (frees > 0.5) {
            vec3 outd = normalize(aShard.xyz - head + vec3(0.0, 0.0, 0.05));
            float r = fract(aShard.w * 7.13);
            mat3 R = rotAx(normalize(vec3(r - 0.5, 0.7, fract(r * 3.1) - 0.5)), tl * (4.0 + 9.0 * r));
            lp = R * (position - aShard.xyz) + aShard.xyz + outd * tl * (0.9 + 1.8 * r) + vec3(0.0, -1.0, 0.0) * tl * tl * 0.4;
            ln = R * normal;
          }
          vShard = vec4(aShard.xyz, frees);
          vec3 restP = (SM * vec4(lp, 1.0)).xyz;
          vec3 objectNormal = tidalN(restP, normalize(mat3(SM) * ln));
        `)
        .replace('#include <begin_vertex>', `
          vec3 transformed = tidal(restP) + uSegOff[si];
          vObj = position; vInfo = aInfo; vSeg = aSeg;
        `);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uCrack;
          varying vec3 vObj; varying vec4 vInfo; varying float vSeg; varying vec4 vShard;
          ${noiseGLSL}
          vec2 vh(vec2 p) { vec3 a = fract(p.xyx * vec3(123.34, 234.34, 345.65)); a += dot(a, a + 34.45); return fract(vec2(a.x * a.y, a.y * a.z)); }
          float crackDist(vec2 p) {
            vec2 n = floor(p), f = fract(p); vec2 mr; float md = 8.0; vec2 mg;
            for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(i, j); vec2 r = g + vh(n + g) - f; float d = dot(r, r); if (d < md) { md = d; mr = r; mg = g; } }
            md = 8.0;
            for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) { vec2 g = mg + vec2(i, j); vec2 r = g + vh(n + g) - f; if (dot(mr - r, mr - r) > 1e-5) md = min(md, dot(0.5 * (mr + r), normalize(r - mr))); }
            return md;
          }
          float gCrack;
        `)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          {
            vec3 head = vec3(${J.head.x.toFixed(3)}, ${J.head.y.toFixed(3)}, ${J.head.z.toFixed(3)});
            vec3 imp = head + vec3(0.06, 0.03, 0.16);
            vec3 d = vObj - imp;
            float rd = length(d);
            vec2 pp = vec2(atan(d.y, d.x) * 3.0, log(rd + 0.01) * 5.0);
            float cd = crackDist(pp * 1.3);
            float cd2 = crackDist(vObj.xy * 90.0);
            float reach = uCrack * 0.32;
            float m = smoothstep(reach, reach - 0.03, rd);
            float w = fwidth(cd) * 1.2 + 0.01;
            gCrack = (1.0 - smoothstep(0.0, w, cd)) * m + 0.6 * (1.0 - smoothstep(0.0, fwidth(cd2) * 1.2 + 0.01, cd2)) * smoothstep(reach * 0.6, reach * 0.6 - 0.03, rd);
            gCrack = clamp(gCrack + smoothstep(0.025, 0.0, rd) * step(0.01, uCrack), 0.0, 1.0);
            roughnessFactor = mix(roughnessFactor, 0.7, gCrack);
          }
        `)
        .replace('#include <color_fragment>', `#include <color_fragment>`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += gCrack * vec3(0.5, 0.45, 0.4) * 0.25;
        `)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor = mix(metalnessFactor, 0.2, gCrack);
        `);
    };
    m.customProgramCacheKey = () => 'visor';
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    const depth = new THREE.MeshDepthMaterial({depthPacking: THREE.RGBADepthPacking});
    depth.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + deformPars).replace('#include <begin_vertex>', `
        int si = int(aSeg + 0.5);
        vec3 transformed = tidal((uSegMat[si] * vec4(position, 1.0)).xyz) + uSegOff[si];`);
    };
    depth.customProgramCacheKey = () => 'visorDepth';
    mesh.customDepthMaterial = depth;
    return mesh;
  }

  /** JS mirror of the vertex-shader tidal map (for ribbons / particles). */
  tidal(p: THREE.Vector3, out = new THREE.Vector3()) {
    const A = this.U.uAxis.value as THREE.Vector3;
    const s = this.U.uStretch.value as number;
    const nl = this.U.uNonlin.value as number;
    const x = p.dot(A);
    const pt = p.clone().sub(A.clone().multiplyScalar(x));
    const xp = Math.max(x, 0);
    const xn = x * s + nl * xp * xp;
    return out.copy(A).multiplyScalar(xn).add(pt.multiplyScalar(1 / Math.sqrt(s)));
  }

  /** deformed position of a rest-pose point that belongs to segment seg */
  deformPoint(p: THREE.Vector3, seg: number) {
    const r = p.clone().applyMatrix4(this.segMats[seg]);
    return this.tidal(r).add(this.U.uSegOff.value[seg]);
  }

  update(s: AstroState, env: THREE.Texture, _cube: THREE.Texture, v: View) {
    const U = this.U;
    this.root.position.copy(s.pos);
    this.body.quaternion.copy(s.quat);
    this.body.scale.setScalar(s.scale);
    // tidal axis in body space
    const inv = s.quat.clone().invert();
    const A = s.axisWorld.clone().applyQuaternion(inv).normalize();
    U.uAxis.value.copy(A);
    U.uStretch.value = s.stretch;
    U.uNonlin.value = s.nonlin;
    U.uStrain.value = s.strain;
    U.uBlood.value = s.blood;
    U.uHeat.value = s.heat;
    U.uTime.value = s.time;
    U.uCrack.value = s.crack;
    U.uShatter.value = s.shatter;
    for (let i = 0; i < NSEG; i++) U.uSegTear.value[i] = s.tear[i] ?? 0;

    // ---- limb swing: segments rotate about their proximal joint towards the tidal axis (hierarchical)
    const world: THREE.Matrix4[] = [];
    const order = [1, 2, 0, 11, 3, 4, 5, 6, 7, 8, 9, 10];
    const restDir: Record<number, THREE.Vector3> = {
      3: J.elbowL.clone().sub(J.shoulderL), 4: J.wristL.clone().sub(J.elbowL),
      5: J.elbowR.clone().sub(J.shoulderR), 6: J.wristR.clone().sub(J.elbowR),
      7: J.kneeL.clone().sub(J.hipL), 8: J.ankleL.clone().sub(J.kneeL),
      9: J.kneeR.clone().sub(J.hipR), 10: J.ankleR.clone().sub(J.kneeR),
      0: J.head.clone().sub(J.neck), 11: J.head.clone().sub(J.neck),
    };
    for (const i of order) {
      const par = PARENT[i];
      const P = par >= 0 ? world[par] : new THREE.Matrix4();
      let local = new THREE.Matrix4();
      if (restDir[i] && s.align > 0) {
        // desired direction: limbs hanging along +A (towards the hole) for legs/arms, head away from it
        const target = i === 0 || i === 11 ? A.clone().negate() : A.clone();
        // current direction after parent transform
        const cur = restDir[i].clone().transformDirection(P).normalize();
        const k = i === 0 || i === 11 ? 0.5 : (i === 3 || i === 5 ? 1.0 : 0.8);
        const q = new THREE.Quaternion().setFromUnitVectors(cur, target);
        const qa = new THREE.Quaternion().slerp(q, Math.min(1, s.align * k));
        const pv = PIVOT[i].clone().applyMatrix4(P);
        local = new THREE.Matrix4().makeTranslation(pv.x, pv.y, pv.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(qa)).multiply(new THREE.Matrix4().makeTranslation(-pv.x, -pv.y, -pv.z));
      }
      world[i] = local.multiply(P);
    }
    for (let i = 0; i < NSEG; i++) {
      this.segMats[i].copy(world[i]);
      U.uSegMat.value[i].copy(world[i]);
    }
    // ---- joint separation: each segment is pushed along A proportionally to its position along A
    const centers = [J.head, new THREE.Vector3(0, 0.3, 0), new THREE.Vector3(0, -0.05, 0), J.shoulderL.clone().lerp(J.elbowL, 0.5), J.elbowL.clone().lerp(J.wristL, 0.6),
      J.shoulderR.clone().lerp(J.elbowR, 0.5), J.elbowR.clone().lerp(J.wristR, 0.6), J.hipL.clone().lerp(J.kneeL, 0.5), J.kneeL.clone().lerp(J.ankleL, 0.6),
      J.hipR.clone().lerp(J.kneeR, 0.5), J.kneeR.clone().lerp(J.ankleR, 0.6), J.head];
    for (let i = 0; i < NSEG; i++) {
      const c = centers[i].clone().applyMatrix4(world[i]);
      const x = c.dot(A) * s.stretch;
      U.uSegOff.value[i].copy(A).multiplyScalar(x * s.sep * (1 + 0.25 * Math.sin(i * 12.9898) ));
    }

    // ---- lighting
    for (const m of this.mats) {
      m.envMap = env;
      m.envMapIntensity = s.envIntensity * (m.metalness > 0.5 ? 1.0 : 1.0);
    }
    this.visorMat.envMap = env;
    this.visorMat.envMapIntensity = s.envIntensity * 1.3;
    this.key.color.copy(s.keyColor);
    this.key.intensity = s.keyIntensity;
    const L = Math.max(2.5, 1.2 * s.stretch * s.scale + 1.5 + s.sep * 4);
    this.key.position.copy(s.keyDir).multiplyScalar(30);
    this.key.target.position.set(0, 0, 0);
    // faint cool fill from the camera side (starlight / spacecraft spill) so the silhouette reads
    this.fillL.intensity = s.fill ?? 0.12;
    this.fillL.position.copy(s.pos).negate().normalize().multiplyScalar(30).add(new THREE.Vector3(0, 8, 0));
    const cam = this.key.shadow.camera as THREE.OrthographicCamera;
    cam.left = -L; cam.right = L; cam.top = L; cam.bottom = -L; cam.near = 1; cam.far = 80;
    cam.updateProjectionMatrix();
    this.key.shadow.needsUpdate = true;

    this.gore.update(s, env, v);
  }
}
