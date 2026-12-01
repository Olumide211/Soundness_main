// ~1,500 small procedural figures on deck plus seated lifeboat occupants, all animated in the
// vertex shader (idle sway, walking, moving aft, holding the rails, seated, and — past ~20° of
// trim — losing footing and sliding down the decks with friction). Figures are hidden the
// moment they would reach the water: tasteful, distant, no bodies in the sea.
import * as THREE from 'three';
import { stream } from '../util/rng';
import { BOAT_DECK_AFT_X, BOAT_DECK_FWD_X, BREAK_X, DECK, POOP_FWD_X, STERN_X, deckY, sheer, BOATS, FORECASTLE_AFT_X, FWD_WELL_AFT_X, AFT_WELL_FWD_X } from '../titanicSpec';
import { hullHB } from '../ship/geom';
import { parseClock as P, timelineAt } from '../timeline/shipTime';
import { SLIDE_GLSL, SlideTable } from '../fx/debris';
import { dims, BOAT_DRAFT } from '../ship/lifeboats';
import { trimDeg } from '../timeline/keys';
import { shipSecondsAt } from '../timeline/shipTime';

function bodyGeometry(): THREE.BufferGeometry {
  const parts: { g: THREE.BufferGeometry; id: number }[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, id: number, taper = 1) => {
    const g = new THREE.BoxGeometry(w, h, d, 1, 2, 1);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * taper); p.setZ(i, p.getZ(i) * taper); }
    g.translate(x, y, z);
    parts.push({ g: g.toNonIndexed(), id });
  };
  box(0.36, 0.62, 0.22, 0, 1.12, 0, 0, 1.15); // torso (coat)
  box(0.42, 0.35, 0.28, 0, 0.78, 0, 0, 0.9); // coat skirt / hips
  const head = new THREE.IcosahedronGeometry(0.11, 1);
  head.translate(0, 1.56, 0);
  parts.push({ g: head.index ? head.toNonIndexed() : head, id: 1 });
  box(0.13, 0.8, 0.14, -0.1, 0.4, 0, 2, 1.1); // legs
  box(0.13, 0.8, 0.14, 0.1, 0.4, 0, 3, 1.1);
  box(0.1, 0.62, 0.1, -0.24, 1.12, 0, 4, 1.1); // arms
  box(0.1, 0.62, 0.1, 0.24, 1.12, 0, 5, 1.1);
  let n = 0;
  for (const p of parts) n += p.g.attributes.position.count;
  const P2 = new Float32Array(n * 3), N2 = new Float32Array(n * 3), ID = new Float32Array(n);
  let o = 0;
  for (const p of parts) {
    P2.set(p.g.attributes.position.array as Float32Array, o * 3);
    N2.set(p.g.attributes.normal.array as Float32Array, o * 3);
    ID.fill(p.id, o, o + p.g.attributes.position.count);
    o += p.g.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P2, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N2, 3));
  g.setAttribute('part', new THREE.BufferAttribute(ID, 1));
  return g;
}

const vert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${SLIDE_GLSL}
attribute float part;
attribute vec4 p0;   // local x, y, z, frame (0 bow, 1 stern, 2+ boat index+2)
attribute vec4 pb;   // behaviour (0 idle,1 walk,2 rail,3 seated), seed, appearT, moveAftT
attribute vec4 pc;   // slideT (when footing is lost; 1e9 = secured), xMin, xMax, aft speed
uniform float uTime;
uniform mat4 uSec[2];
uniform mat4 uBoats[20];
uniform float uCountScale;
varying vec3 vN;
varying vec3 vW;
varying float vShade;
mat3 rx(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 rz(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
mat3 ry(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
void main() {
  float T = uTime;
  float beh = pb.x, seed = pb.y;
  bool hide = T < pb.z || seed > uCountScale;
  vec3 pos = position;
  vec3 nor = normal;
  vec3 local = p0.xyz;
  float facing = seed * 6.28;
  float walkPhase = 0.0, walking = 0.0;
  float sliding = 0.0;
  // moving aft (towards the stern) late in the night
  if (pb.w < 1e8 && T > pb.w && beh < 2.5) {
    float d = (T - pb.w) * pc.w;
    local.x = max(pc.y, local.x - d);
    walking = local.x > pc.y + 0.01 ? 1.0 : 0.0;
    facing = 1.5708 * 2.0;
    walkPhase = d * 3.4;
  } else if (beh > 0.5 && beh < 1.5) {
    // pacing back and forth along the deck
    float ph = T * 0.22 + seed * 40.0;
    local.x += sin(ph) * 7.0;
    walking = 1.0;
    facing = cos(ph) > 0.0 ? 3.1416 : 0.0;
    walkPhase = T * 6.5 + seed * 10.0;
  }
  // losing footing: slide down towards the bow with friction (precomputed table)
  if (T > pc.x) {
    float s = slideDist(pc.x, T);
    local.x += s;
    sliding = clamp(s * 0.4, 0.0, 1.0);
    if (local.x > pc.z) hide = true; // over the edge / into the water
  }
  // limb animation about hip / shoulder pivots
  float swing = sin(walkPhase) * 0.55 * walking;
  if (part > 1.5 && part < 3.5) {
    float s = part < 2.5 ? swing : -swing;
    if (beh > 2.5) s = -1.35; // seated: thighs forward
    pos.y -= 0.8; pos = rx(s) * pos; pos.y += 0.8;
    if (beh > 2.5) { pos.y += 0.35; }
  }
  if (part > 3.5) {
    float s = part < 4.5 ? -swing : swing;
    if (beh > 1.5 && beh < 2.5) s = -1.2; // holding the rail
    if (sliding > 0.0) s = -2.4 * sliding * (part < 4.5 ? 1.0 : 0.7) + sin(T * 9.0 + seed * 20.0) * 0.4 * sliding;
    pos.y -= 1.4; pos = rx(s) * pos; pos.y += 1.4;
  }
  if (beh > 2.5 && part < 1.5) pos.y -= 0.0;
  // idle sway / cold, huddled breathing
  pos = rz(sin(T * 1.1 + seed * 30.0) * 0.03) * pos;
  if (sliding > 0.0) pos = rx(-sliding * 1.2) * pos;
  pos = ry(facing) * pos;
  nor = ry(facing) * nor;
  vec3 w;
  int fr = int(p0.w + 0.5);
  if (fr < 2) {
    w = (uSec[fr] * vec4(local + pos * 0.97, 1.0)).xyz;
    nor = mat3(uSec[fr]) * nor;
  } else {
    mat4 B = uBoats[fr - 2];
    w = (B * vec4(local + pos * 0.97, 1.0)).xyz;
    nor = mat3(B) * nor;
  }
  // no figures in the water
  if (fr < 2 && w.y < 0.15) hide = true;
  vN = nor; vW = w;
  vShade = part > 0.5 && part < 1.5 ? 1.6 : (part < 0.5 ? 0.8 + 0.4 * fract(seed * 7.0) : 0.6);
  gl_Position = hide ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(w, 1.0);
  #include <logdepthbuf_vertex>
}`;
const frag = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec4 uRocket;
uniform vec4 uShipGlow;
uniform float uElectric;
uniform vec3 uAmbient;
uniform vec4 uLights[6];
varying vec3 vN; varying vec3 vW; varying float vShade;
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN);
  vec3 c = vec3(0.05, 0.045, 0.04) * vShade;
  vec3 l = uAmbient * 2.0;
  vec3 d = uShipGlow.xyz - vW; float dl = length(d);
  l += vec3(1.0, 0.62, 0.32) * uShipGlow.w * uElectric * (0.4 + 0.6 * max(dot(N, d / dl), 0.0)) * 60.0 / (dl * dl * 0.05 + 30.0);
  if (uRocket.w > 0.0) { vec3 r = uRocket.xyz - vW; float rl = length(r); l += vec3(1.0, 0.97, 0.92) * uRocket.w * max(dot(N, r / rl), 0.0) * 9000.0 / (rl * rl + 100.0); }
  for (int i = 0; i < 6; i++) { if (uLights[i].w <= 0.0) continue; vec3 q = uLights[i].xyz - vW; l += vec3(1.0, 0.62, 0.32) * uLights[i].w * max(dot(N, normalize(q)), 0.0) * 1.5 / (dot(q, q) + 1.0); }
  gl_FragColor = vec4(c * l, 1.0);
}`;

export class People {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  readonly slide = new SlideTable(0.36);
  count = 0;
  occupants = 0;
  constructor() {
    const rng = stream('people');
    const P0: number[] = [], PB: number[] = [], PC: number[] = [];
    const Tslide20 = (() => { for (let T = 150; T < 240; T += 0.1) if (trimDeg(shipSecondsAt(T)) > 20) return T; return 1e9; })();
    const addDeck = (x: number, y: number, z: number, beh: number, appear: number, moveAft: number, xMin: number, xMax: number, secured: boolean) => {
      const fr = x >= BREAK_X ? 0 : 1;
      P0.push(x, y, z, fr);
      PB.push(beh, rng(), appear, moveAft);
      const slideT = secured ? 1e9 : Tslide20 + rng() * 6;
      PC.push(slideT, xMin, xMax, 0.25 + rng() * 0.35);
    };
    // boat deck crowds (grow after the order to uncover the boats), forecastle/well walkers,
    // poop deck & aft terraces where everyone gathers at the end
    const tBoats = timelineAt(P('00:20'));
    for (let i = 0; i < 1500; i++) {
      const r = rng();
      let x: number, y: number, z: number, xMin: number, xMax: number;
      let appear = tBoats + rng() * (timelineAt(P('01:50')) - tBoats);
      let beh = rng() < 0.3 ? 1 : rng() < 0.6 ? 0 : 2;
      let moveAft = timelineAt(P('02:00')) + rng() * 30;
      if (i < 60) { appear = -10; beh = 1; moveAft = 1e9; } // a few on deck from the start
      if (r < 0.55) {
        x = BOAT_DECK_AFT_X + 2 + rng() * (BOAT_DECK_FWD_X - BOAT_DECK_AFT_X - 8);
        y = deckY('boat', x) + 0.12;
        const hb = hullHB(x, 17) - 1.2;
        z = (rng() < 0.5 ? -1 : 1) * (hb - (beh === 2 ? 0.1 : rng() * 3.5));
        xMin = BOAT_DECK_AFT_X + 1; xMax = BOAT_DECK_FWD_X;
      } else if (r < 0.85) {
        x = STERN_X + 4 + rng() * (POOP_FWD_X - STERN_X - 6);
        y = DECK.B + sheer(x) + 0.12;
        const hb = hullHB(x, 12) - 1.0;
        z = (rng() * 2 - 1) * hb;
        xMin = STERN_X + 3; xMax = POOP_FWD_X + 0.5;
        if (moveAft < 1e8) appear = Math.min(appear, timelineAt(P('01:30')) + rng() * 40);
      } else if (r < 0.93) {
        x = POOP_FWD_X + 1 + rng() * (AFT_WELL_FWD_X - POOP_FWD_X - 2);
        y = DECK.C + sheer(x) + 0.12;
        z = (rng() * 2 - 1) * (hullHB(x, 10) - 1);
        xMin = POOP_FWD_X + 0.5; xMax = AFT_WELL_FWD_X;
      } else {
        x = FWD_WELL_AFT_X + 1 + rng() * (FORECASTLE_AFT_X - FWD_WELL_AFT_X - 2);
        y = DECK.C + sheer(x) + 0.12;
        z = (rng() * 2 - 1) * (hullHB(x, 10) - 1);
        xMin = FWD_WELL_AFT_X; xMax = FORECASTLE_AFT_X;
        moveAft = 1e9;
      }
      // rail-holders are secured (until the deck goes under)
      addDeck(x, y, z, beh, appear, moveAft, xMin, xMax, beh === 2 && rng() < 0.7);
    }
    this.count = 1500;
    // seated lifeboat occupants
    BOATS.forEach((b, bi) => {
      if (!b.lowered) return;
      const d = dims(b.kind);
      const appear = timelineAt(P(b.lowered) - 420);
      for (let k = 0; k < Math.max(10, Math.min(60, b.occupants)); k++) {
        const row = k % 8, col = Math.floor(k / 8);
        const lx = -d.length * 0.38 + (row / 7) * d.length * 0.72 + (rng() - 0.5) * 0.15;
        const lz = ((col % 3) - 1) * d.beam * 0.28 + (rng() - 0.5) * 0.1;
        P0.push(lx, -BOAT_DRAFT + 0.2, lz, 2 + bi);
        PB.push(3, rng(), appear, 1e9);
        PC.push(1e9, -100, 100, 0);
        this.occupants++;
      }
    });
    const base = bodyGeometry();
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', base.attributes.position);
    g.setAttribute('normal', base.attributes.normal);
    g.setAttribute('part', base.attributes.part);
    g.setAttribute('p0', new THREE.InstancedBufferAttribute(new Float32Array(P0), 4));
    g.setAttribute('pb', new THREE.InstancedBufferAttribute(new Float32Array(PB), 4));
    g.setAttribute('pc', new THREE.InstancedBufferAttribute(new Float32Array(PC), 4));
    g.instanceCount = P0.length / 4;
    this.uniforms = {
      uTime: { value: 0 }, uSec: { value: [new THREE.Matrix4(), new THREE.Matrix4()] },
      uBoats: { value: Array.from({ length: 20 }, () => new THREE.Matrix4()) },
      uSlide: { value: this.slide.tex }, uCountScale: { value: 1 },
      uRocket: { value: new THREE.Vector4() }, uShipGlow: { value: new THREE.Vector4() }, uElectric: { value: 1 },
      uAmbient: { value: new THREE.Color(0.003, 0.004, 0.005) }, uLights: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) },
    };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: this.uniforms }));
    this.mesh.frustumCulled = false;
    this.mesh.name = 'people';
  }
  update(T: number, bowM: THREE.Matrix4, sternM: THREE.Matrix4, boatMs: THREE.Matrix4[]): void {
    this.uniforms.uTime.value = T;
    this.uniforms.uSec.value[0].copy(bowM);
    this.uniforms.uSec.value[1].copy(sternM);
    boatMs.forEach((m, i) => this.uniforms.uBoats.value[i].copy(m));
  }
}
