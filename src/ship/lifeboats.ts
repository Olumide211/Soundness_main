import { ni } from './geom';
// 20 boats (14 lifeboats, 2 cutters, 4 Engelhardt collapsibles): lofted clinker hulls with
// gunwales, thwarts, keel and rudder; Welin davits with falls; deterministic lowering, rowing
// tracks (Kelvin wakes, surge per stroke), synced oars, lanterns and multi-point buoyancy.
import * as THREE from 'three';
import { BOATS, BoatSpec, CUTTER, COLLAPSIBLE, LIFEBOAT, aftOfStem, deckY, BoatKind } from '../titanicSpec';
import { hullHB } from './geom';
import { parseClock, timelineAt, shipSecondsAt } from '../timeline/shipTime';
import { Pose, bowPose, sternPose } from '../timeline/keys';
import { poseMatrix } from './ship';
import { hash1, smoothstep, clamp } from '../util/rng';
import { waterHeight } from '../ocean/sampleWater';
import { WakeEmitter } from '../ocean/wakes';
import { WireSet } from './wires';
import type { ShipTextures } from './textures';
import { BREAK_X } from '../titanicSpec';
import { REFLECT_LAYER } from '../ocean/reflection';

export const dims = (k: BoatKind) => (k === 'lifeboat' ? LIFEBOAT : k === 'cutter' ? CUTTER : COLLAPSIBLE);
export const BOAT_DRAFT = 0.42;

// ---------------- hull geometry ----------------
function boatParts(kind: BoatKind): { white: THREE.BufferGeometry; wood: THREE.BufferGeometry; canvas: THREE.BufferGeometry | null; dark: THREE.BufferGeometry } {
  const d = dims(kind);
  const L = d.length, B = d.beam, D = d.depth;
  const NS = 30, NG = 10;
  const keelY = -BOAT_DRAFT;
  const hullTopFrac = kind === 'collapsible' ? 0.42 : 1.0;
  const shape = (s: number, h: number) => {
    // s in [-1,1] along length, h in [0,1] keel->gunwale
    const end = Math.pow(1 - Math.min(1, Math.abs(s)), 0.62);
    const bilge = Math.pow(h, 0.42);
    return (B / 2) * end * bilge * (kind === 'collapsible' ? 1.0 : 0.98);
  };
  const sheerAt = (s: number) => 0.22 * s * s;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const posI: number[] = [], uvI: number[] = [], idxI: number[] = [];
  const build = (inner: boolean, side: 1 | -1, P: number[], U: number[], I: number[], hFrom: number, hTo: number) => {
    const base = P.length / 3;
    for (let i = 0; i <= NS; i++) {
      const s = -1 + (2 * i) / NS;
      for (let k = 0; k <= NG; k++) {
        const h = hFrom + (k / NG) * (hTo - hFrom);
        let z = shape(s, h);
        if (inner) z = Math.max(0, z - 0.035);
        const y = keelY + h * D + sheerAt(s) * h + (inner ? 0.035 * (1 - h) : 0);
        P.push(s * L / 2, y, side * z);
        U.push(s * L / 2, h * D);
      }
    }
    for (let i = 0; i < NS; i++) for (let k = 0; k < NG; k++) {
      const a = base + i * (NG + 1) + k, b = a + NG + 1;
      const flip = (side === 1) !== inner;
      if (flip) I.push(a, b, a + 1, a + 1, b, b + 1);
      else I.push(a, a + 1, b, a + 1, b + 1, b);
    }
  };
  for (const side of [1, -1] as const) {
    build(false, side, pos, uv, idx, 0, hullTopFrac);
    build(true, side, posI, uvI, idxI, 0.04, hullTopFrac);
  }
  const mk = (P: number[], U: number[], I: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(I);
    g.computeVertexNormals();
    return ni(g);
  };
  const white = mk(pos, uv, idx);
  const woodParts: THREE.BufferGeometry[] = [mk(posI, uvI, idxI)];
  // gunwale cap rails
  const gunY = (s: number) => keelY + hullTopFrac * D + sheerAt(s) * hullTopFrac;
  for (const side of [1, -1]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 24; i++) { const s = -0.985 + (1.97 * i) / 24; pts.push(new THREE.Vector3(s * L / 2, gunY(s) + 0.02, side * shape(s, hullTopFrac))); }
    woodParts.push(ni(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.045, 5)));
  }
  // thwarts
  const nT = kind === 'lifeboat' ? 6 : 4;
  for (let t = 0; t < nT; t++) {
    const s = -0.62 + (1.24 * t) / (nT - 1);
    const y = keelY + D * 0.62;
    const w = shape(s, 0.62) * 2 - 0.05;
    const g = new THREE.BoxGeometry(0.22, 0.04, w);
    g.translate(s * L / 2, y, 0);
    woodParts.push(ni(g));
  }
  // floor boards
  const fb = new THREE.BoxGeometry(L * 0.78, 0.03, B * 0.45);
  fb.translate(0, keelY + 0.14, 0);
  woodParts.push(ni(fb));
  const darkParts: THREE.BufferGeometry[] = [];
  // keel bar, stem and stern posts
  const keel = new THREE.BoxGeometry(L * 0.96, 0.1, 0.09);
  keel.translate(0, keelY - 0.03, 0);
  darkParts.push(ni(keel));
  // rudder hung on the stern post
  const rud = new THREE.BoxGeometry(0.42, D * 0.85, 0.045);
  rud.translate(-L / 2 - 0.2, keelY + D * 0.35, 0);
  darkParts.push(ni(rud));
  const tiller = new THREE.CylinderGeometry(0.025, 0.025, 0.9, 6);
  tiller.rotateZ(Math.PI / 2).translate(-L / 2 + 0.25, keelY + D * 0.85, 0);
  darkParts.push(ni(tiller));
  // lantern pole
  const pole = new THREE.CylinderGeometry(0.02, 0.025, 1.0, 6);
  pole.translate(L / 2 - 0.7, keelY + D + 0.45, 0);
  darkParts.push(ni(pole));
  let canvas: THREE.BufferGeometry | null = null;
  if (kind === 'collapsible') {
    // canvas sides raised from the wooden bottom to the gunwale
    const cp: number[] = [], cu: number[] = [], ci: number[] = [];
    for (const side of [1, -1] as const) build(false, side, cp, cu, ci, hullTopFrac, 1.0);
    canvas = mk(cp, cu, ci);
    for (const side of [1, -1]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 24; i++) { const s = -0.985 + (1.97 * i) / 24; pts.push(new THREE.Vector3(s * L / 2, keelY + D + sheerAt(s), side * shape(s, 1))); }
      woodParts.push(ni(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.04, 5)));
    }
  }
  const merge = (arr: THREE.BufferGeometry[]) => {
    for (const g of arr) for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
    let n = 0;
    for (const g of arr) n += g.attributes.position.count;
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2);
    let o = 0;
    for (const g of arr) {
      if (!g.attributes.normal) g.computeVertexNormals();
      P.set(g.attributes.position.array as Float32Array, o * 3);
      N.set(g.attributes.normal.array as Float32Array, o * 3);
      if (g.attributes.uv) U.set(g.attributes.uv.array as Float32Array, o * 2);
      o += g.attributes.position.count;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(P, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    return out;
  };
  return { white, wood: merge(woodParts), canvas, dark: merge(darkParts) };
}

// ---------------- davit arm geometry (Welin quadrant davit) ----------------
function davitGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    // up from the quadrant then curving outboard (+z) into the head
    const a = t * Math.PI * 0.62;
    pts.push(new THREE.Vector3(0, Math.sin(a) * 3.2 + t * 0.6, (1 - Math.cos(a)) * 1.6));
  }
  const g = ni(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.11, 8));
  const quad = new THREE.CylinderGeometry(0.55, 0.55, 0.12, 16, 1, false, 0, Math.PI);
  quad.rotateZ(Math.PI / 2).rotateY(Math.PI / 2);
  const block = new THREE.SphereGeometry(0.16, 8, 6).translate(0, 3.6, 2.0);
  const list = [g, ni(quad), ni(block)];
  let n = 0;
  for (const q of list) { for (const k of Object.keys(q.attributes)) if (!['position', 'normal'].includes(k)) q.deleteAttribute(k); n += q.attributes.position.count; }
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3);
  let o = 0;
  for (const q of list) { P.set(q.attributes.position.array as Float32Array, o * 3); N.set(q.attributes.normal.array as Float32Array, o * 3); o += q.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  return out;
}

// ---------------- per-boat schedule & tracks ----------------
export interface BoatState {
  spec: BoatSpec;
  index: number;
  L: number;          // ship seconds when waterborne (null boats: float-off time)
  section: 'bow' | 'stern';
  davitX: number;
  side: 1 | -1;
  stowLocal: THREE.Vector3;
  outLocal: THREE.Vector3;
  waterLocalY: number;
  p0: THREE.Vector2;  // world xz when waterborne
  heading0: number;
  curv: number;
  maxDist: number;
  speed: number;
  T0: number;         // timeline time when waterborne
  strokeW: number;
  strokeOff: number;
  matrix: THREE.Matrix4;
  inWater: boolean;
  afloat: number;     // 0..1 blend to free floating
  rowing: number;     // 0..1 rowing intensity
  phase: number;      // stroke phase
  worldPos: THREE.Vector3;
  yaw: number;
  vel: number;
}

const tmpM = new THREE.Matrix4();
const tmpV = new THREE.Vector3();

export class Lifeboats {
  readonly group = new THREE.Group();
  readonly boats: BoatState[] = [];
  readonly kinds: BoatKind[] = ['lifeboat', 'cutter', 'collapsible'];
  private meshes: { kind: BoatKind; mesh: THREE.InstancedMesh; ids: number[] }[] = [];
  readonly davits: THREE.InstancedMesh;
  readonly oars: THREE.InstancedMesh;
  readonly lanterns: THREE.InstancedMesh;
  readonly lights: THREE.PointLight[] = [];
  readonly falls: WireSet;
  private davitBoats: BoatState[] = [];
  readonly materials: THREE.MeshStandardMaterial[] = [];

  constructor(tex: ShipTextures) {
    const white = new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.5, normalMap: tex.boatNormal, normalScale: new THREE.Vector2(0.6, 0.6) });
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a4e2c, roughness: 0.55, normalMap: tex.boatNormal, normalScale: new THREE.Vector2(0.5, 0.5) });
    const canvas = new THREE.MeshStandardMaterial({ color: 0xa39c88, roughness: 0.92 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1612, roughness: 0.6, metalness: 0.2 });
    this.materials.push(white, wood, canvas, dark);
    for (const kind of this.kinds) {
      const parts = boatParts(kind);
      const ids = BOATS.map((b, i) => (b.kind === kind ? i : -1)).filter((i) => i >= 0);
      const add = (g: THREE.BufferGeometry | null, m: THREE.Material) => {
        if (!g) return;
        const im = new THREE.InstancedMesh(g, m, ids.length);
        im.castShadow = true;
        im.receiveShadow = true;
        im.frustumCulled = false;
        im.layers.enable(REFLECT_LAYER);
        this.meshes.push({ kind, mesh: im, ids });
        this.group.add(im);
      };
      add(parts.white, white);
      add(parts.wood, wood);
      add(parts.canvas, canvas);
      add(parts.dark, dark);
    }
    const davitMat = new THREE.MeshStandardMaterial({ color: 0xe6e0d2, roughness: 0.45 });
    this.materials.push(davitMat);
    this.davits = new THREE.InstancedMesh(davitGeometry(), davitMat, 32);
    this.davits.frustumCulled = false;
    this.davits.castShadow = true;
    this.davits.layers.enable(REFLECT_LAYER);
    this.group.add(this.davits);
    const oarG = new THREE.CylinderGeometry(0.03, 0.03, 4.2, 6);
    oarG.translate(0, -2.1, 0);
    const blade = new THREE.BoxGeometry(0.16, 0.8, 0.02);
    blade.translate(0, -3.8, 0);
    const oarGeo = mergeSimple([ni(oarG), ni(blade)]);
    this.oars = new THREE.InstancedMesh(oarGeo, wood, 20 * 8);
    this.oars.frustumCulled = false;
    this.oars.layers.enable(REFLECT_LAYER);
    this.group.add(this.oars);
    const lg = new THREE.SphereGeometry(0.12, 10, 8);
    const lm = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(1.0, 0.62, 0.28), emissiveIntensity: 60 });
    this.lanterns = new THREE.InstancedMesh(lg, lm, 20);
    this.lanterns.frustumCulled = false;
    this.lanterns.layers.enable(REFLECT_LAYER);
    this.group.add(this.lanterns);
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffa860, 0, 60, 2);
      this.lights.push(l);
      this.group.add(l);
    }
    this.falls = new WireSet(256, new THREE.Color(0.12, 0.1, 0.08));
    this.group.add(this.falls.mesh);
    this.initSchedule();
  }

  private initSchedule(): void {
    BOATS.forEach((spec, index) => {
      let davitX = aftOfStem(spec.aftOfStem);
      const side = spec.side;
      const section: 'bow' | 'stern' = davitX >= BREAK_X ? 'bow' : 'stern';
      const deck = deckY('boat', davitX);
      const hb = hullHB(davitX, 17);
      let stow = new THREE.Vector3(davitX, deck + 0.75 + BOAT_DRAFT, side * (hb - 2.3));
      if (spec.kind === 'collapsible' && !spec.onRoof) stow = new THREE.Vector3(davitX - 0.4, deck + 0.35 + BOAT_DRAFT, side * (hb - 5.6));
      if (spec.onRoof) stow = new THREE.Vector3(davitX, deck + 2.75 + 0.3 + BOAT_DRAFT, side * 3.2);
      if (spec.kind === 'collapsible' && !spec.onRoof) davitX = aftOfStem(spec.aftOfStem);
      const out = new THREE.Vector3(davitX, deck + 1.6 + BOAT_DRAFT, side * (hb + 1.55));
      const r1 = hash1(index, 31), r2 = hash1(index, 32), r3 = hash1(index, 33);
      let L: number;
      if (spec.lowered) L = parseClock(spec.lowered);
      else L = this.floatOffTime(stow, section);
      // waterborne point: lowering target in ship frame (sea level at L)
      const pose = section === 'bow' ? bowPose(L) : sternPose(L);
      poseMatrix(pose, tmpM);
      const inv = tmpM.clone().invert();
      const wp = (spec.lowered ? out : stow).clone().applyMatrix4(tmpM);
      const wl = new THREE.Vector3(wp.x, 0.0, wp.z).applyMatrix4(inv);
      const st: BoatState = {
        spec, index, L, section, davitX, side, stowLocal: stow, outLocal: out, waterLocalY: wl.y + BOAT_DRAFT * 0.0,
        p0: new THREE.Vector2(wp.x, wp.z),
        heading0: side * (Math.PI / 2) + (r1 - 0.5) * 1.1 + (spec.aftOfStem > 120 ? -side * 0.25 : side * 0.2),
        curv: (r2 - 0.5) / 500,
        maxDist: spec.lowered ? 170 + 260 * r3 + (spec.id === '6' ? 60 : 0) : 30 + 40 * r3,
        speed: spec.lowered ? (spec.kind === 'collapsible' ? 1.0 : 1.45) + 0.4 * r2 : 0.15,
        T0: timelineAt(L),
        strokeW: (2 * Math.PI) / (2.6 + 0.5 * r1),
        strokeOff: r2 * 10,
        matrix: new THREE.Matrix4(),
        inWater: false, afloat: 0, rowing: 0, phase: 0, worldPos: new THREE.Vector3(), yaw: 0, vel: 0,
      };
      // boats lowered on the ship's side head away perpendicular from it
      if (spec.onRoof) st.heading0 = side * Math.PI / 2;
      if (spec.kind === 'collapsible' && spec.lowered) st.davitX = aftOfStem(spec.aftOfStem);
      this.boats.push(st);
      if (spec.davit) this.davitBoats.push(st);
    });
  }

  /** First ship time at which the sea reaches a stowed position on the roof (A & B float off). */
  private floatOffTime(local: THREE.Vector3, section: 'bow' | 'stern'): number {
    for (let S = parseClock('02:05'); S < parseClock('02:18'); S += 2) {
      poseMatrix(section === 'bow' ? bowPose(S) : sternPose(S), tmpM);
      const w = local.clone().applyMatrix4(tmpM);
      if (w.y < 0.1) return S;
    }
    return parseClock('02:16');
  }

  /** Distance rowed along the track at timeline time T (analytic, with a surge per stroke). */
  track(b: BoatState, T: number): { x: number; z: number; yaw: number; s: number; v: number; rowing: number; phase: number } {
    const tau = Math.max(0, T - b.T0 - 1.0);
    const D = b.maxDist;
    const base = D * Math.tanh((b.speed * tau) / D);
    const rowing = b.spec.lowered ? (1 - Math.pow(Math.tanh((b.speed * tau) / D), 6)) * smoothstep(0, 2, tau) : 0;
    const phase = b.strokeW * tau + b.strokeOff;
    const surge = 0.11 * rowing * (Math.sin(phase) - Math.sin(b.strokeOff));
    const s = base + surge;
    const v = b.speed * (1 - Math.pow(Math.tanh((b.speed * tau) / D), 2)) * (1 + 0.35 * Math.cos(phase) * rowing);
    let th = b.heading0 + b.curv * s;
    let x: number, z: number;
    if (Math.abs(b.curv) < 1e-6) { x = b.p0.x + Math.cos(b.heading0) * s; z = b.p0.y + Math.sin(b.heading0) * s; }
    else {
      x = b.p0.x + (Math.sin(th) - Math.sin(b.heading0)) / b.curv;
      z = b.p0.y - (Math.cos(th) - Math.cos(b.heading0)) / b.curv;
    }
    // slow drift after rowing stops
    x += Math.max(0, T - b.T0) * 0.05;
    if (!b.spec.lowered) th += 0.2 * Math.sin(T * 0.05 + b.index);
    return { x, z, yaw: th, s, v, rowing, phase };
  }

  wakeProvider = (T: number, out: WakeEmitter[]): void => {
    out.length = 0;
    for (const b of this.boats) {
      if (!b.spec.lowered || T < b.T0 + 0.5) continue;
      const tr = this.track(b, T);
      // the trailing wave pattern starts at the transom
      const half = dims(b.spec.kind).length / 2 + 0.3;
      const dx = Math.cos(tr.yaw), dz = Math.sin(tr.yaw);
      out.push({ x: tr.x - dx * half, z: tr.z - dz * half, dx, dz, speed: tr.v * (0.3 + 0.7 * tr.rowing), amp: 0.035, s: tr.s - half });
    }
  };

  /** Stateless multi-point buoyancy: least-squares plane through 6 hull-quarter points, low-passed over 3 time taps. */
  buoyancy(b: BoatState, x: number, z: number, yaw: number, T: number): { y: number; pitch: number; roll: number } {
    const pts = this.localSamples(b);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    let y = 0, pitch = 0, roll = 0;
    const taps = [0, 0.05, 0.1], w = [0.85, 0.1, 0.05];
    for (let k = 0; k < 3; k++) {
      const t = T - taps[k];
      // plane h = a + bx·lx + bz·lz fitted in the boat frame (points are symmetric, so the normal equations decouple)
      let sa = 0, sx = 0, sz = 0, sxx = 0, szz = 0;
      for (const [lx, lz] of pts) {
        const h = waterHeight(x + lx * c - lz * s, z + lx * s + lz * c, t);
        sa += h; sx += h * lx; sz += h * lz; sxx += lx * lx; szz += lz * lz;
      }
      y += w[k] * sa / pts.length;
      pitch += w[k] * Math.atan(sx / sxx);
      // +X rotation lowers the +z (starboard) side, so higher water to starboard means negative roll
      roll -= w[k] * Math.atan(sz / szz);
    }
    return { y, pitch, roll };
  }
  /** Buoyancy sample points (boat frame xz): centroids of the hull quarters plus the ends. */
  localSamples(b: BoatState): [number, number][] {
    const d = dims(b.spec.kind);
    const hl = d.length * 0.2, hb = d.beam * 0.25;
    return [[hl, 0], [-hl, 0], [hl * 0.5, hb], [hl * 0.5, -hb], [-hl * 0.5, hb], [-hl * 0.5, -hb]];
  }

  /** Sample points (world) for the clip test. */
  samplePoints(b: BoatState): THREE.Vector3[] {
    return this.localSamples(b).map(([lx, lz]) => new THREE.Vector3(lx, 0, lz).applyMatrix4(b.matrix));
  }

  update(S: number, T: number, bowM: THREE.Matrix4, sternM: THREE.Matrix4, camPos: THREE.Vector3): void {
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1);
    // ----- each boat's world matrix -----
    for (const b of this.boats) {
      const secM = b.section === 'bow' ? bowM : sternM;
      const spec = b.spec;
      const tWater = b.L;
      let local: THREE.Vector3;
      const swingStart = tWater - 260, swingEnd = tWater - 200, lowerStart = tWater - 170;
      if (!spec.lowered) {
        local = b.stowLocal.clone();
      } else if (S < swingStart) local = b.stowLocal.clone();
      else if (S < swingEnd) {
        const f = smoothstep(swingStart, swingEnd, S);
        local = b.stowLocal.clone().lerp(b.outLocal, f);
        local.y += Math.sin(f * Math.PI) * 0.8;
      } else if (S < lowerStart) local = b.outLocal.clone();
      else {
        const f = clamp((S - lowerStart) / (tWater - lowerStart), 0, 1);
        local = b.outLocal.clone();
        local.y = b.outLocal.y + (b.waterLocalY - b.outLocal.y) * (f * f * (3 - 2 * f));
      }
      // attached matrix (ship frame) — slight pendulum while hanging (cosmetic, analytic)
      const sway = spec.lowered && S > swingEnd && S < tWater ? 0.03 * Math.sin(T * 1.7 + b.index) : 0;
      tmpM.compose(local, q.setFromEuler(e.set(sway, 0, 0)), one);
      const attached = secM.clone().multiply(tmpM);
      const Tw = timelineAt(tWater);
      const afloat = smoothstep(Tw, Tw + 2.0, T);
      b.afloat = afloat;
      b.inWater = T >= Tw;
      if (afloat <= 0) {
        b.matrix.copy(attached);
      } else {
        const tr = this.track(b, T);
        const by = this.buoyancy(b, tr.x, tr.z, tr.yaw, T);
        const strokePitch = tr.rowing * 0.012 * Math.sin(tr.phase);
        let roll = by.roll;
        let yOff = 0;
        if (spec.id === 'B') roll += Math.PI; // overturned
        if (spec.id === 'A') yOff = -0.45; // swamped
        tmpV.set(tr.x, by.y + yOff, tr.z);
        q.setFromEuler(e.set(roll, -tr.yaw, by.pitch + strokePitch, 'YXZ'));
        const free = new THREE.Matrix4().compose(tmpV, q, one);
        if (afloat >= 1) b.matrix.copy(free);
        else {
          // blend attached -> free (position lerp + quaternion slerp)
          const p1 = new THREE.Vector3(), q1 = new THREE.Quaternion(), s1 = new THREE.Vector3();
          const p2 = new THREE.Vector3(), q2 = new THREE.Quaternion(), s2 = new THREE.Vector3();
          attached.decompose(p1, q1, s1); free.decompose(p2, q2, s2);
          b.matrix.compose(p1.lerp(p2, afloat), q1.slerp(q2, afloat), one);
        }
        b.rowing = tr.rowing;
        b.phase = tr.phase;
        b.vel = tr.v;
        b.yaw = tr.yaw;
      }
      b.worldPos.setFromMatrixPosition(b.matrix);
    }
    // the ship's sections sink: boats still attached go down with them (hidden once deep)
    for (const m of this.meshes) {
      m.ids.forEach((bi, k) => {
        const b = this.boats[bi];
        const hidden = !b.inWater && b.worldPos.y < -6;
        m.mesh.setMatrixAt(k, hidden ? new THREE.Matrix4().makeScale(0, 0, 0) : b.matrix);
      });
      m.mesh.instanceMatrix.needsUpdate = true;
    }
    // ----- davits: swing out with their boat, swing back in for the collapsibles -----
    let di = 0;
    for (const b of this.davitBoats) {
      const secM = b.section === 'bow' ? bowM : sternM;
      const swingStart = b.L - 260, swingEnd = b.L - 200;
      let f = smoothstep(swingStart, swingEnd, S);
      // cutters' davits are reused for C and D
      const reuse = this.boats.find((o) => o.spec.kind === 'collapsible' && !o.spec.onRoof && o.spec.side === b.side && Math.abs(o.davitX - b.davitX) < 1);
      if (reuse) {
        const back = smoothstep(b.L + 60, b.L + 160, S);
        const out2 = smoothstep(reuse.L - 260, reuse.L - 200, S);
        f = Math.max(0, f - back) + out2;
        f = Math.min(1, f);
      }
      const ang = -0.55 + f * 1.05;
      const hb = hullHB(b.davitX, 17);
      for (const dx of [-b.spec.aftOfStem * 0 + dims(b.spec.kind).length * 0.42, -dims(b.spec.kind).length * 0.42]) {
        const x = b.davitX + dx;
        const y = deckY('boat', x);
        tmpM.compose(new THREE.Vector3(x, y, b.side * (hb - 0.5)), q.setFromEuler(e.set(b.side * ang * -1 * -1, b.side === 1 ? 0 : Math.PI, 0, 'YXZ')), one);
        // rotation about x so the arm leans in (stowed) or out (swung)
        const rot = new THREE.Matrix4().makeRotationX(ang * -1 * (b.side === 1 ? -1 : -1));
        const m = secM.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, b.side * (hb - 0.5)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, b.side === 1 ? 0 : Math.PI, 0)), one)).multiply(rot);
        const wy = new THREE.Vector3().setFromMatrixPosition(m).y;
        this.davits.setMatrixAt(di++, wy < -8 ? new THREE.Matrix4().makeScale(0, 0, 0) : m);
      }
    }
    this.davits.count = di;
    this.davits.instanceMatrix.needsUpdate = true;
    // ----- falls (ropes) from davit heads to boats while lowering -----
    this.falls.clear();
    for (const b of this.davitBoats.concat(this.boats.filter((o) => o.spec.kind === 'collapsible' && !o.spec.onRoof))) {
      if (!b.spec.lowered) continue;
      const secM = b.section === 'bow' ? bowM : sternM;
      if (S < b.L - 200 || S > b.L + 40) continue;
      const hb = hullHB(b.davitX, 17);
      for (const dx of [dims(b.spec.kind).length * 0.42, -dims(b.spec.kind).length * 0.42]) {
        const head = new THREE.Vector3(b.davitX + dx, deckY('boat', b.davitX) + 3.6, b.side * (hb + 1.5)).applyMatrix4(secM);
        const hook = new THREE.Vector3(dx, 0.6, 0).applyMatrix4(b.matrix);
        for (const o of [-0.08, 0.08]) this.falls.add(head.clone().add(new THREE.Vector3(o, 0, 0)), hook.clone().add(new THREE.Vector3(o, 0, 0)), 0.02);
      }
    }
    this.falls.commit();
    // ----- oars -----
    let oi = 0;
    for (const b of this.boats) {
      if (!b.inWater || b.afloat < 1 || !b.spec.lowered) continue;
      const d = dims(b.spec.kind);
      const n = b.spec.kind === 'lifeboat' ? 4 : 3;
      const ph = b.phase;
      // catch → drive (blade buried, sweeping aft) → release → recovery (feathered, above water)
      const drive = Math.sin(ph) > 0 ? 1 : 0;
      const sweep = (Math.cos(ph) * 0.55) * b.rowing + (1 - b.rowing) * -1.2;
      const lift = drive ? -0.18 : 0.12 + 0.12 * Math.sin(ph) * -1;
      for (let k = 0; k < n; k++) {
        const lx = -d.length * 0.3 + (k / Math.max(1, n - 1)) * d.length * 0.55;
        for (const side of [1, -1]) {
          const lock = new THREE.Vector3(lx, BOAT_DRAFT * 0 + d.depth * 0.55 - BOAT_DRAFT + 0.05, side * d.beam * 0.47);
          const rest = b.rowing < 0.05;
          const yawO = rest ? 0 : sweep;
          const pitchO = rest ? 0.25 : 0.42 + lift;
          const m = new THREE.Matrix4().compose(lock, new THREE.Quaternion().setFromEuler(new THREE.Euler(side * (Math.PI / 2 - pitchO), side * yawO, 0, 'YXZ')), one);
          // oar points outboard: rotate geometry (−y) to +z/−z
          this.oars.setMatrixAt(oi++, b.matrix.clone().multiply(m).multiply(new THREE.Matrix4().makeTranslation(0, 0.9, 0)));
        }
      }
    }
    this.oars.count = oi;
    this.oars.instanceMatrix.needsUpdate = true;
    // ----- lanterns (+ point lights on the nearest six) -----
    const lit: { b: BoatState; d: number; p: THREE.Vector3 }[] = [];
    let li = 0;
    for (const b of this.boats) {
      if (!b.inWater || !b.spec.lowered) continue;
      const d = dims(b.spec.kind);
      const p = new THREE.Vector3(d.length / 2 - 0.7, d.depth - BOAT_DRAFT + 0.95, 0).applyMatrix4(b.matrix);
      this.lanterns.setMatrixAt(li++, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z));
      lit.push({ b, d: p.distanceTo(camPos), p });
    }
    this.lanterns.count = li;
    this.lanterns.instanceMatrix.needsUpdate = true;
    lit.sort((a, b) => a.d - b.d);
    for (let i = 0; i < 6; i++) {
      const l = this.lights[i];
      if (lit[i]) {
        l.position.copy(lit[i].p);
        l.intensity = 2.2 * (0.92 + 0.08 * Math.sin(T * 7.0 + i));
      } else l.intensity = 0;
    }
    void shipSecondsAt;
  }

  lanternPositions(): THREE.Vector3[] {
    return this.lights.filter((l) => l.intensity > 0).map((l) => l.position.clone());
  }
  get povBoat(): BoatState { return this.boats.find((b) => b.spec.id === '6')!; }
  setPose(_p: Pose): void { /* reserved */ }
}

function mergeSimple(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const q of list) { for (const k of Object.keys(q.attributes)) if (!['position', 'normal'].includes(k)) q.deleteAttribute(k); n += q.attributes.position.count; }
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3);
  let o = 0;
  for (const q of list) { P.set(q.attributes.position.array as Float32Array, o * 3); N.set(q.attributes.normal.array as Float32Array, o * 3); o += q.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  return out;
}
