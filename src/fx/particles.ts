// Stateless GPU particles: every particle has a spawn time, start position, initial velocity,
// drag, gravity/buoyancy and seed baked at load; its state at time T is evaluated analytically
// (x = x0 + vt·a + (v0−vt)(1−e^{−k a})/k), so scrubbing in either direction is exact.
// Rendered as soft, depth-faded, velocity-stretched impostors with lit shading (HG phase,
// self-shadow approximation, back-scatter) and water collision via the shared Gerstner set.
import * as THREE from 'three';
import { GERSTNER_GLSL } from '../ocean/gerstnerShared';
import { PARTICLE_LAYER } from '../post/pipeline';
import { REFLECT_LAYER } from '../ocean/reflection';

export const enum PKind { Smoke = 0, Spray = 1, Spark = 2, Star = 3, Sheet = 4, Bubble = 5, Steam = 6 }

export interface Particle {
  x: number; y: number; z: number; t0: number;
  vx: number; vy: number; vz: number; life: number;
  s0: number; s1: number; drag: number; buoy: number;
  seed: number; kind: PKind; turb: number; bright: number;
}

const vert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${GERSTNER_GLSL}
attribute vec4 a0; attribute vec4 a1; attribute vec4 a2; attribute vec4 a3;
uniform float uTime;
uniform vec3 uWind;
uniform float uStretch;
uniform vec4 uRocket;       // pos, intensity
uniform vec4 uShipGlow;     // xyz, intensity
uniform vec3 uAmbient;
uniform float uElectric;
uniform float uCountScale;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vLight;
varying float vKind;
varying float vViewZ;
varying float vSeed;
varying vec3 vLdir;
varying float vSize;
void main() {
  float kind = a3.y;
  vKind = kind;
  vSeed = a3.x;
  float age = uTime - a0.w;
  float life = a1.w;
  // quality scaling drops a deterministic subset of particles
  if (age < 0.0 || age > life || a3.x > uCountScale) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float k = max(a2.z, 0.02);
  vec3 g = vec3(uWind.x, -9.81 + a2.w, uWind.z) * (kind == 2.0 || kind == 3.0 ? 1.0 : 1.0);
  if (kind == 0.0 || kind == 6.0) g = vec3(uWind.x, a2.w, uWind.z);
  vec3 vt = g / k;
  vec3 v0 = a1.xyz;
  float e = exp(-k * age);
  vec3 p = a0.xyz + vt * age + (v0 - vt) * (1.0 - e) / k;
  vec3 vel = vt + (v0 - vt) * e;
  // turbulence (divergence-free-ish swirl from sines, grows with age)
  float tb = a3.z * age;
  p += tb * vec3(sin(age * 0.9 + a3.x * 40.0) + 0.5 * sin(age * 2.3 + a3.x * 13.0),
                 0.4 * sin(age * 1.3 + a3.x * 23.0),
                 cos(age * 0.8 + a3.x * 31.0) + 0.5 * cos(age * 2.1 + a3.x * 17.0));
  float t = age / life;
  float size = mix(a2.x, a2.y, sqrt(t));
  float alpha = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.55, 1.0, t));
  // water collision: spray / sparks / sheets vanish into the sea, bubbles stop at the surface
  if (kind == 1.0 || kind == 2.0 || kind == 4.0 || kind == 3.0) {
    vec3 wd = gerstnerDisp(p.xz, uWaterTime);
    float wy = wd.y;
    if (p.y < wy) { alpha *= clamp(1.0 - (wy - p.y) * 3.0, 0.0, 1.0); }
  }
  if (kind == 5.0) {
    vec3 wd = gerstnerDisp(p.xz, uWaterTime);
    p.y = min(p.y, wd.y - size * 0.5);
  }
  if (kind == 3.0) alpha = (1.0 - smoothstep(0.2, 1.0, t)) * (0.6 + 0.4 * sin(uTime * 40.0 + a3.x * 60.0));
  if (kind == 2.0) alpha = 1.0 - t;
  vAlpha = alpha * a3.w;
  // lighting (per particle): ambient sky + rocket + ship glow, Henyey–Greenstein phase
  vec3 V = normalize(cameraPosition - p);
  vec3 lsum = uAmbient;
  vLdir = vec3(0.0, 1.0, 0.0);
  float gph = (kind == 0.0 || kind == 6.0) ? 0.55 : 0.75;
  if (uRocket.w > 0.0) {
    vec3 ld = uRocket.xyz - p; float dl = length(ld); vec3 l = ld / dl;
    float c = dot(-V, l);
    float hg = (1.0 - gph * gph) / pow(1.0 + gph * gph - 2.0 * gph * c, 1.5) / 12.566;
    lsum += vec3(1.0, 0.97, 0.92) * uRocket.w * (0.25 + 4.0 * hg) * 1500.0 / (dl * dl + 400.0);
    vLdir = l;
  }
  {
    vec3 ld = uShipGlow.xyz - p; float dl = length(ld); vec3 l = ld / dl;
    float c = dot(-V, l);
    float hg = (1.0 - gph * gph) / pow(1.0 + gph * gph - 2.0 * gph * c, 1.5) / 12.566;
    lsum += vec3(1.0, 0.78, 0.58) * uShipGlow.w * uElectric * (0.3 + 3.0 * hg) * 900.0 / (dl * dl + 900.0);
    if (uRocket.w <= 0.0) vLdir = l;
  }
  // hot steam / funnel haze glows faintly warm when young
  if (kind == 6.0) lsum += vec3(0.02, 0.012, 0.006) * (1.0 - t) * a3.w;
  vLight = lsum;
  // velocity-stretched impostor
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vec3 vv = mat3(viewMatrix) * vel;
  vec2 axis = length(vv.xy) > 1e-4 ? normalize(vv.xy) : vec2(0.0, 1.0);
  vec2 sideDir = vec2(axis.y, -axis.x); // keeps the quad counter-clockwise
  float stretch = 1.0 + length(vv.xy) * uStretch * (kind == 2.0 || kind == 3.0 || kind == 1.0 || kind == 4.0 ? 1.0 : 0.15) / max(size, 0.05);
  vec2 corner = position.xy;
  vec2 off = axis * corner.y * size * min(stretch, kind == 4.0 ? 14.0 : 8.0) + sideDir * corner.x * size;
  mv.xy += off;
  vUv = position.xy * 0.5 + 0.5;
  vViewZ = -mv.z;
  vSize = size;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

const frag = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uDepth;
uniform vec2 uResolution;
uniform float uSoft;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vLight;
varying float vKind;
varying float vViewZ;
varying float vSeed;
varying vec3 vLdir;
varying float vSize;
float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(h12(i), h12(i + vec2(1, 0)), u.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), u.x), u.y); }
void main() {
  #include <logdepthbuf_fragment>
  vec2 q = vUv * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  float sceneZ = texture2D(uDepth, gl_FragCoord.xy / uResolution).r;
  float soft = clamp((sceneZ - vViewZ) / max(uSoft * vSize, 0.05), 0.0, 1.0);
  vec3 col; float a;
  if (vKind < 0.5 || vKind > 5.5) {
    // volumetric puff: noisy density, sphere-impostor normal for self-shadowing
    float n = vn(q * 2.3 + vSeed * 37.0) * 0.6 + vn(q * 5.1 + vSeed * 11.0) * 0.4;
    float dens = (1.0 - r2) * (0.55 + 0.9 * n);
    vec3 N = vec3(q, sqrt(max(0.0, 1.0 - r2)));
    float selfShadow = 0.45 + 0.55 * clamp(dot(N, normalize(vec3(0.3, 0.8, 0.5))) * 0.5 + 0.5, 0.0, 1.0);
    col = vLight * selfShadow * (vKind > 5.5 ? 1.25 : 0.9);
    a = clamp(dens, 0.0, 1.0) * vAlpha;
  } else if (vKind < 1.5 || (vKind > 3.5 && vKind < 4.5)) {
    // spray / sheets: bright edges (back-scatter), droplets
    float n = vn(q * 6.0 + vSeed * 19.0);
    float dens = (1.0 - r2) * (0.4 + 0.8 * n);
    col = vLight * 1.6 + vec3(0.002, 0.003, 0.004);
    a = clamp(dens, 0.0, 1.0) * vAlpha * 0.8;
  } else if (vKind < 2.5) {
    // sparks: hot core
    float c = exp(-r2 * 6.0);
    col = vec3(1.0, 0.55, 0.18) * 40.0 * c;
    a = c * vAlpha;
  } else if (vKind < 3.5) {
    float c = exp(-r2 * 5.0);
    col = vec3(1.0, 0.97, 0.9) * 45.0 * c;
    a = c * vAlpha;
  } else {
    // bubbles: refraction-like rim and specular highlight
    float rim = smoothstep(0.55, 0.95, r2);
    float spec = exp(-dot(q - vec2(-0.35, 0.35), q - vec2(-0.35, 0.35)) * 30.0);
    col = vLight * (0.5 + 2.0 * rim) + vec3(0.6, 0.8, 1.0) * spec * 0.05;
    a = (rim * 0.6 + spec * 0.8 + 0.08) * vAlpha;
  }
  a *= soft;
  if (a < 0.002) discard;
  gl_FragColor = vec4(col * a, a);
}`;

export class ParticleSystem {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly tMin: number;
  readonly tMax: number;
  constructor(list: Particle[], additive: boolean, shared: Record<string, THREE.IUniform>, opts: { reflect?: boolean; name?: string } = {}) {
    const quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    const n = list.length;
    const A0 = new Float32Array(n * 4), A1 = new Float32Array(n * 4), A2 = new Float32Array(n * 4), A3 = new Float32Array(n * 4);
    let tMin = Infinity, tMax = -Infinity;
    list.forEach((p, i) => {
      A0.set([p.x, p.y, p.z, p.t0], i * 4);
      A1.set([p.vx, p.vy, p.vz, p.life], i * 4);
      A2.set([p.s0, p.s1, p.drag, p.buoy], i * 4);
      A3.set([p.seed, p.kind, p.turb, p.bright], i * 4);
      tMin = Math.min(tMin, p.t0);
      tMax = Math.max(tMax, p.t0 + p.life);
    });
    this.tMin = tMin; this.tMax = tMax;
    g.setAttribute('a0', new THREE.InstancedBufferAttribute(A0, 4));
    g.setAttribute('a1', new THREE.InstancedBufferAttribute(A1, 4));
    g.setAttribute('a2', new THREE.InstancedBufferAttribute(A2, 4));
    g.setAttribute('a3', new THREE.InstancedBufferAttribute(A3, 4));
    g.instanceCount = n;
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: shared,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(PARTICLE_LAYER);
    if (opts.reflect) this.mesh.layers.enable(REFLECT_LAYER);
    this.mesh.name = opts.name ?? 'particles';
    this.mesh.renderOrder = additive ? 20 : 10;
  }
  setTime(T: number): void { this.mesh.visible = T >= this.tMin && T <= this.tMax; }
}

export function makeSharedParticleUniforms(): Record<string, THREE.IUniform> {
  return {
    uTime: { value: 0 },
    uWaterTime: { value: 0 },
    uWaveA: { value: [] as THREE.Vector4[] },
    uWaveB: { value: [] as THREE.Vector4[] },
    uWind: { value: new THREE.Vector3(-1.2, 0, -0.6) },
    uStretch: { value: 0.05 },
    uRocket: { value: new THREE.Vector4() },
    uShipGlow: { value: new THREE.Vector4() },
    uAmbient: { value: new THREE.Color(0.0015, 0.0018, 0.0024) },
    uElectric: { value: 1 },
    uCountScale: { value: 1 },
    uDepth: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uSoft: { value: 1.0 },
  };
}
