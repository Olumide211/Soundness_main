// Instanced debris with analytic motion: the 2,000+ piece breakup burst (plates, coal, wood,
// furniture), deck chairs & crates that slide down the decks as the trim increases and are
// swept overboard, the lingering plunge field (wood, chairs, crates, cork lifebelts, doors) that
// bobs on the exact rendered surface and slowly spreads, swirled by the plunge vortex.
import * as THREE from 'three';
import { GERSTNER_GLSL } from '../ocean/gerstnerShared';
import { hash1 } from '../util/rng';
import { parseClock as P, timelineAt, shipSecondsAt } from '../timeline/shipTime';
import { EV, bowPose, sternPose, trimDeg } from '../timeline/keys';
import { poseMatrix } from '../ship/ship';
import { BREAK_X, deckY, BOAT_DECK_AFT_X, BOAT_DECK_FWD_X, DECK, sheer, FORECASTLE_AFT_X, FWD_WELL_AFT_X } from '../titanicSpec';
import { bbox } from '../ship/geom';
import { hullHB } from '../ship/geom';
import { REFLECT_LAYER } from '../ocean/reflection';

/** Shared slide table: distance slid (m) down an inclined deck since T=0 for a unit start. */
export class SlideTable {
  readonly tex: THREE.DataTexture;
  readonly N = 1024;
  readonly A1: Float32Array;
  readonly A2: Float32Array;
  constructor(mu: number) {
    const N = this.N;
    this.A1 = new Float32Array(N); this.A2 = new Float32Array(N);
    const dt = 240 / N;
    let a1 = 0, a2 = 0;
    for (let i = 0; i < N; i++) {
      const T = i * dt;
      const th = (trimDeg(shipSecondsAt(T)) * Math.PI) / 180;
      // deck-down acceleration in presentation time (accelerated by the time compression)
      const acc = Math.max(0, 9.81 * (Math.sin(th) - mu * Math.cos(th))) * 0.6;
      a1 += acc * dt; a2 += acc * T * dt;
      this.A1[i] = a1; this.A2[i] = a2;
    }
    const data = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) { data[i * 4] = this.A1[i]; data[i * 4 + 1] = this.A2[i]; }
    this.tex = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.tex.needsUpdate = true;
  }
  /** s(T) - slide since Tstart: ∫_{Ts}^{T} (T-τ) a dτ = T(A1(T)-A1(Ts)) - (A2(T)-A2(Ts)). */
  slide(Ts: number, T: number): number {
    if (T <= Ts) return 0;
    const f = (arr: Float32Array, t: number) => { const x = Math.max(0, Math.min(this.N - 1.001, (t / 240) * this.N)); const i = Math.floor(x); return arr[i] + (arr[i + 1] - arr[i]) * (x - i); };
    return T * (f(this.A1, T) - f(this.A1, Ts)) - (f(this.A2, T) - f(this.A2, Ts));
  }
}
export const SLIDE_GLSL = /* glsl */ `
uniform sampler2D uSlide;
vec2 slideA(float t) { return texture2D(uSlide, vec2(clamp(t / 240.0, 0.0, 1.0), 0.5)).xy; }
float slideDist(float Ts, float T) {
  if (T <= Ts) return 0.0;
  vec2 a = slideA(T), b = slideA(Ts);
  return T * (a.x - b.x) - (a.y - b.y);
}
`;

const vert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
${GERSTNER_GLSL}
${SLIDE_GLSL}
attribute vec4 d0; // spawn pos (world) / local deck pos, T0
attribute vec4 d1; // velocity, Tfloat (when it reaches the water)
attribute vec4 d2; // spin axis xyz, spin rate
attribute vec4 d3; // mode (0 burst, 1 deck item, 2 plunge field), section, sink (0 float,1 sink), seed
uniform float uTime;
uniform mat4 uSec[2];
uniform vec4 uVortex;
uniform float uCountScale;
varying vec3 vN;
varying vec3 vWorld;
varying float vSeed;
varying float vSub;
mat3 rotAxis(vec3 a, float ang) {
  float c = cos(ang), s = sin(ang), t = 1.0 - c;
  return mat3(t*a.x*a.x + c, t*a.x*a.y + s*a.z, t*a.x*a.z - s*a.y,
              t*a.x*a.y - s*a.z, t*a.y*a.y + c, t*a.y*a.z + s*a.x,
              t*a.x*a.z + s*a.y, t*a.y*a.z - s*a.x, t*a.z*a.z + c);
}
void main() {
  float T = uTime;
  float mode = d3.x;
  vSeed = d3.w;
  vec3 p; mat3 R = rotAxis(normalize(d2.xyz), d2.w * T);
  float hide = 0.0;
  if (T < d0.w || d3.w > uCountScale) hide = 1.0;
  if (mode < 0.5) {
    // ballistic from the break until it hits the water, then floats (or sinks)
    float a = T - d0.w;
    float Tf = d1.w;
    if (T < Tf) {
      p = d0.xyz + d1.xyz * a + vec3(0.0, -4.9, 0.0) * a * a;
    } else {
      float af = Tf - d0.w;
      vec3 pf = d0.xyz + d1.xyz * af + vec3(0.0, -4.9, 0.0) * af * af;
      float b = T - Tf;
      vec2 drift = d1.xz * 0.25 * (1.0 - exp(-b * 0.4)) / 0.4;
      p = vec3(pf.x + drift.x, 0.0, pf.z + drift.y);
      if (d3.z > 0.5) { p.y = -min(b * 1.5, 30.0); hide = step(25.0, b * 1.5); }
      else {
        vec3 dp, dz; vec3 w = gerstnerFull(p.xz, uWaterTime, 1.0, dp, dz);
        p.y = w.y - 0.05;
        vec3 nn = normalize(cross(dz, dp));
        R = mat3(1.0) * rotAxis(vec3(0.0, 1.0, 0.0), d2.w * 0.2 + vSeed * 6.28);
        R = rotAxis(normalize(cross(vec3(0.0, 1.0, 0.0), nn) + 1e-5), acos(clamp(nn.y, -1.0, 1.0))) * R;
      }
    }
  } else if (mode < 1.5) {
    // deck item: slides down the inclined deck in the ship frame, then is swept overboard
    float Tf = d1.w;
    if (T < Tf) {
      float s = slideDist(d1.y, T);
      vec3 lp = d0.xyz + vec3(s, 0.0, 0.0);
      int sec = int(d3.y + 0.5);
      p = (uSec[sec] * vec4(lp, 1.0)).xyz;
      R = mat3(uSec[sec]) * rotAxis(vec3(0.0, 1.0, 0.0), vSeed * 6.28);
    } else {
      float b = T - Tf;
      p = vec3(d2.x + d1.x * 0.0, 0.0, d2.z);
      p.xz += vec2(cos(vSeed * 30.0), sin(vSeed * 30.0)) * (1.0 - exp(-b * 0.2)) * 6.0;
      vec3 dp, dz; vec3 w = gerstnerFull(p.xz, uWaterTime, 1.0, dp, dz);
      p.y = w.y - 0.04;
      vec3 nn = normalize(cross(dz, dp));
      R = rotAxis(normalize(cross(vec3(0.0, 1.0, 0.0), nn) + 1e-5), acos(clamp(nn.y, -1.0, 1.0))) * rotAxis(vec3(0.0, 1.0, 0.0), vSeed * 6.28 + b * 0.05);
    }
  } else {
    // plunge field: rises from below, spreads outward and swirls in the vortex
    float a = T - d0.w;
    float rise = clamp(a / 2.5, 0.0, 1.0);
    vec2 rel = d0.xz - uVortex.xy;
    float r = length(rel) * (1.0 + 0.03 * a);
    float ang = atan(rel.y, rel.x) + uVortex.z * 2.0 * (1.0 - exp(-a * 0.15)) / (1.0 + r * 0.05);
    p = vec3(uVortex.x + cos(ang) * r, 0.0, uVortex.y + sin(ang) * r);
    vec3 dp, dz; vec3 w = gerstnerFull(p.xz, uWaterTime, 1.0, dp, dz);
    p.y = mix(-6.0, w.y - 0.05, rise * rise * (3.0 - 2.0 * rise));
    vec3 nn = normalize(cross(dz, dp));
    R = rotAxis(normalize(cross(vec3(0.0, 1.0, 0.0), nn) + 1e-5), acos(clamp(nn.y, -1.0, 1.0))) * rotAxis(vec3(0.0, 1.0, 0.0), vSeed * 6.28 + a * 0.1 * (vSeed - 0.5));
  }
  vec3 wp = p + R * position;
  vN = R * normal;
  vWorld = wp;
  vSub = step(wp.y, -0.3);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  gl_Position = hide > 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

const frag = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform vec3 uAmbient;
uniform vec4 uRocket;
uniform vec4 uLights[6];
varying vec3 vN;
varying vec3 vWorld;
varying float vSeed;
varying float vSub;
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 c = uColor * (0.75 + 0.5 * vSeed);
  vec3 l = uAmbient * (0.6 + 0.4 * N.y);
  if (uRocket.w > 0.0) { vec3 d = uRocket.xyz - vWorld; float dl = length(d); l += vec3(1.0, 0.97, 0.92) * uRocket.w * max(dot(N, d / dl), 0.0) * 9000.0 / (dl * dl + 100.0); }
  for (int i = 0; i < 6; i++) { if (uLights[i].w <= 0.0) continue; vec3 d = uLights[i].xyz - vWorld; float d2 = dot(d, d); l += vec3(1.0, 0.62, 0.32) * uLights[i].w * max(dot(N, normalize(d)), 0.0) * 1.2 / (d2 + 1.0); }
  vec3 col = c * l;
  // wet & darker below the waterline
  col *= mix(1.0, 0.35, vSub);
  gl_FragColor = vec4(col, 1.0);
}`;

type Kind = 'plate' | 'coal' | 'plank' | 'crate' | 'chair' | 'belt' | 'door';
function kindGeo(k: Kind): THREE.BufferGeometry {
  switch (k) {
    case 'plate': { const g = new THREE.BoxGeometry(1.6, 0.025, 1.0, 4, 1, 2); const p = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + 0.15 * Math.pow(p.getX(i), 2)); g.computeVertexNormals(); return g; }
    case 'coal': return new THREE.IcosahedronGeometry(0.18, 0);
    case 'plank': return bbox(2.4, 0.06, 0.22, 0.02, 1);
    case 'crate': return bbox(0.8, 0.6, 0.6, 0.04, 1);
    case 'chair': {
      const a = bbox(1.4, 0.06, 0.55, 0.02, 1).translate(0, 0.0, 0);
      const b = bbox(0.06, 0.7, 0.55, 0.02, 1).rotateZ(-0.4).translate(-0.75, 0.3, 0);
      const parts = [a, b].map((g) => g.index ? g.toNonIndexed() : g);
      return mergeN(parts);
    }
    case 'belt': return new THREE.TorusGeometry(0.33, 0.1, 8, 16).rotateX(Math.PI / 2);
    case 'door': return bbox(0.9, 0.06, 2.0, 0.02, 1);
  }
}
function mergeN(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const P2 = new Float32Array(n * 3), N2 = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) { P2.set(g.attributes.position.array as Float32Array, o * 3); N2.set(g.attributes.normal.array as Float32Array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P2, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N2, 3));
  return out;
}
const COLORS: Record<Kind, number> = { plate: 0x1a1816, coal: 0x0b0b0b, plank: 0x6b4a2c, crate: 0x7a5a36, chair: 0x8a6a42, belt: 0xd8d0c0, door: 0xc8c0b0 };

interface Inst { d0: number[]; d1: number[]; d2: number[]; d3: number[] }

export class Debris {
  readonly group = new THREE.Group();
  readonly uniforms: Record<string, THREE.IUniform>;
  readonly slide = new SlideTable(0.28);
  count = 0;
  constructor(shared: { uWaveA: THREE.IUniform; uWaveB: THREE.IUniform; uWaterTime: THREE.IUniform }, plunge: THREE.Vector3) {
    this.uniforms = {
      ...shared,
      uTime: { value: 0 },
      uSec: { value: [new THREE.Matrix4(), new THREE.Matrix4()] },
      uVortex: { value: new THREE.Vector4(plunge.x, plunge.z, 0, 30) },
      uCountScale: { value: 1 },
      uSlide: { value: this.slide.tex },
      uAmbient: { value: new THREE.Color(0.004, 0.005, 0.007) },
      uRocket: { value: new THREE.Vector4() },
      uLights: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
    };
    const lists: Record<Kind, Inst[]> = { plate: [], coal: [], plank: [], crate: [], chair: [], belt: [], door: [] };
    let s = 0;
    const r = () => hash1(s++, 991);
    const m = new THREE.Matrix4();
    // ---- breakup burst ----
    const Tb = timelineAt(EV.breakup);
    const kinds: Kind[] = ['plate', 'plate', 'coal', 'coal', 'coal', 'plank', 'plank', 'crate', 'chair', 'door'];
    for (let i = 0; i < 2100; i++) {
      const S = EV.breakup + r() * 14;
      poseMatrix(bowPose(S), m);
      const lp = new THREE.Vector3(BREAK_X + (r() - 0.5) * 6, -8 + r() * 26, (r() - 0.5) * 26);
      const w = lp.applyMatrix4(m);
      const T0 = timelineAt(S);
      const a = r() * Math.PI * 2;
      const v = new THREE.Vector3(Math.cos(a) * (2 + 9 * r()), 2 + 10 * r(), Math.sin(a) * (2 + 9 * r()));
      // time to reach y = 0 (presentation seconds, g = 9.81)
      let Tf = T0 + 30;
      if (w.y > 0) { const disc = v.y * v.y + 2 * 4.9 * 2 * w.y; Tf = T0 + (v.y + Math.sqrt(disc)) / 9.81; }
      else Tf = T0;
      const k = kinds[Math.floor(r() * kinds.length)];
      const sink = k === 'plate' || k === 'coal' ? 1 : 0;
      lists[k].push({ d0: [w.x, w.y, w.z, T0], d1: [v.x, v.y, v.z, Tf], d2: [r() - 0.5, r() - 0.5, r() - 0.5, 1 + 5 * r()], d3: [0, 0, sink, r()] });
    }
    void Tb;
    // ---- deck chairs & crates on the boat deck / well deck: slide, then swept overboard ----
    for (let i = 0; i < 160; i++) {
      const onWell = i < 30;
      const x = onWell ? FWD_WELL_AFT_X + r() * (FORECASTLE_AFT_X - FWD_WELL_AFT_X) : BOAT_DECK_AFT_X + 4 + r() * (BOAT_DECK_FWD_X - BOAT_DECK_AFT_X - 8);
      const y = onWell ? DECK.C + sheer(x) + 0.35 : deckY('boat', x) + 0.35;
      const hb = hullHB(x, Math.min(y, 14)) - 1.2;
      const z = (r() < 0.5 ? -1 : 1) * (hb - r() * 3.5);
      const sec = x >= BREAK_X ? 0 : 1;
      const Tstart = timelineAt(P('02:14')) + r() * 6;
      // find when it leaves the deck: water reaches it, or it slides off the forward end
      let Tf = 240, wpos = new THREE.Vector3();
      for (let T = Tstart; T < 230; T += 0.25) {
        const S = shipSecondsAt(T);
        const sd = this.slide.slide(Tstart, T);
        const lp = new THREE.Vector3(x + sd, y, z);
        poseMatrix(sec === 0 ? bowPose(S) : sternPose(S), m);
        const wp = lp.clone().applyMatrix4(m);
        if (wp.y < 0.3 || x + sd > BOAT_DECK_FWD_X) { Tf = T; wpos = wp; break; }
      }
      const k: Kind = r() < 0.7 ? 'chair' : 'crate';
      lists[k].push({ d0: [x, y, z, 0], d1: [0, Tstart, 0, Tf], d2: [wpos.x, 0, wpos.z, 0], d3: [1, sec, 0, r()] });
    }
    // ---- plunge debris field ----
    const Tp = timelineAt(EV.sternGone);
    const fieldKinds: Kind[] = ['plank', 'plank', 'plank', 'chair', 'chair', 'crate', 'belt', 'belt', 'door', 'plank'];
    for (let i = 0; i < 650; i++) {
      const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * 45;
      const k = fieldKinds[Math.floor(r() * fieldKinds.length)];
      lists[k].push({ d0: [plunge.x + Math.cos(a) * rr, -6, plunge.z + Math.sin(a) * rr, Tp - 1 + r() * 6], d1: [0, 0, 0, 0], d2: [0, 1, 0, 0], d3: [2, 0, 0, r()] });
    }
    for (const k of Object.keys(lists) as Kind[]) {
      const list = lists[k];
      if (!list.length) continue;
      const base = kindGeo(k);
      const g = new THREE.InstancedBufferGeometry();
      g.index = base.index;
      g.setAttribute('position', base.attributes.position);
      g.setAttribute('normal', base.attributes.normal);
      for (const name of ['d0', 'd1', 'd2', 'd3'] as const) {
        const arr = new Float32Array(list.length * 4);
        list.forEach((it, i) => arr.set(it[name], i * 4));
        g.setAttribute(name, new THREE.InstancedBufferAttribute(arr, 4));
      }
      g.instanceCount = list.length;
      this.count += list.length;
      const mat = new THREE.ShaderMaterial({
        vertexShader: vert, fragmentShader: frag,
        uniforms: { ...this.uniforms, uColor: { value: new THREE.Color(COLORS[k]) } },
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(g, mat);
      mesh.frustumCulled = false;
      mesh.layers.enable(REFLECT_LAYER);
      mesh.name = 'debris-' + k;
      this.group.add(mesh);
    }
  }
  update(T: number, bowM: THREE.Matrix4, sternM: THREE.Matrix4, vortex: number): void {
    this.uniforms.uTime.value = T;
    this.uniforms.uSec.value[0].copy(bowM);
    this.uniforms.uSec.value[1].copy(sternM);
    this.uniforms.uVortex.value.z = vortex;
  }
}
