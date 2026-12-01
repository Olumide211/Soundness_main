// Camera modes: Cinematic (auto-directed shots synced to the timeline, handheld noise, focus
// pulls, aspect-safe framing), Orbit, Free flight (pointer lock, inertia, water/hull collision),
// Lifeboat POV (seated in boat 6) and orthographic Profile / Top views for QA. Mode switches use
// critically-damped springs; cinematic shots blend as a pure function of timeline time.
import * as THREE from 'three';
import { T_at } from '../timeline/shipTime';
import { waterHeight } from '../ocean/sampleWater';
import { halfBreadth } from '../ship/hullForm';
import { HALF_LOA } from '../titanicSpec';

export type CamMode = 'cinematic' | 'orbit' | 'free' | 'lifeboat' | 'profile' | 'top';

export interface SceneRefs {
  shipPos: () => THREE.Vector3; // world position of the ship reference (amidships, intact) / centroid
  bowMatrix: THREE.Matrix4;
  sternMatrix: THREE.Matrix4;
  boatMatrix: (id: string) => THREE.Matrix4;
  boatPos: (id: string) => THREE.Vector3;
  plunge: () => THREE.Vector3;
}

interface Shot {
  t0: number; t1: number;
  /** returns eye, target (world), subject radius, focus distance multiplier, aperture */
  fn: (T: number, k: number, r: SceneRefs) => { eye: THREE.Vector3; target: THREE.Vector3; radius: number; aperture: number; shake: number };
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const L = (local: THREE.Vector3, m: THREE.Matrix4) => local.clone().applyMatrix4(m);

function buildShots(): Shot[] {
  const S: Shot[] = [];
  const add = (t0: number, t1: number, fn: Shot['fn']) => S.push({ t0, t1, fn });
  // 1. Intro push across the dark water towards the lit ship
  add(-5, 9, (_T, k, r) => {
    const s = r.shipPos();
    return { eye: v3(s.x + 420 - 210 * k, 9 - 3 * k, s.z - 640 + 300 * k), target: v3(s.x + 10, 12, s.z), radius: 150, aperture: 0.3, shake: 0.4 };
  });
  // 2. Wide hero shot, 3/4 bow
  add(9, 12, (_T, k, r) => {
    const s = r.shipPos();
    return { eye: v3(s.x + 260 - 40 * k, 30, s.z - 250 - 20 * k), target: v3(s.x + 20, 14, s.z), radius: 150, aperture: 0.3, shake: 0.4 };
  });
  // 3. Steam blowing off: low over the water at wave height
  add(12, 29, (_T, k, r) => {
    const s = r.shipPos();
    return { eye: v3(s.x + 40 - 30 * k, 1.4, s.z + 150), target: v3(s.x + 20 - 10 * k, 34, s.z), radius: 120, aperture: 0.5, shake: 0.9 };
  });
  // 4. First boat: aerial top-down over the starboard boat deck
  add(29, 41, (_T, k, r) => {
    const e = L(v3(36 - 8 * k, 95, 32), r.bowMatrix);
    const t = L(v3(38 - 6 * k, 10, 17), r.bowMatrix);
    return { eye: e, target: t, radius: 45, aperture: 0.4, shake: 0.3 };
  });
  // 5. Rockets: wide, sky and ship
  add(41, 55, (_T, k, r) => {
    const s = r.shipPos();
    return { eye: v3(s.x + 120 + 80 * k, 6, s.z + 520), target: v3(s.x + 20, 70, s.z), radius: 180, aperture: 0.2, shake: 0.5 };
  });
  // 6. Lifeboats rowing (boat POV)
  add(55, 72, (_T, _k, r) => {
    const m = r.boatMatrix('6');
    const e = L(v3(-4.4, 1.7, 0.0), m);
    const s = r.shipPos();
    return { eye: e, target: v3(s.x - 10, 10, s.z), radius: 140, aperture: 0.6, shake: 0.2 };
  });
  // 7. Slow dolly along the lit portholes (starboard side)
  add(72, 102, (_T, k, r) => {
    const e = L(v3(-70 + 150 * k, 4.5, 34), r.bowMatrix);
    const t = L(v3(-50 + 150 * k, 5.5, 14), r.bowMatrix);
    return { eye: e, target: t, radius: 22, aperture: 0.8, shake: 0.5 };
  });
  // 8. Wide from the port quarter: the slow settling
  add(102, 130, (_T, k, r) => {
    const s = r.shipPos();
    return { eye: v3(s.x - 280 + 60 * k, 22, s.z - 300), target: v3(s.x + 10, 8, s.z), radius: 150, aperture: 0.3, shake: 0.4 };
  });
  // 9. The forecastle awash, last boats
  add(130, 148, (_T, k, r) => {
    const e = L(v3(150 - 10 * k, 22, 75), r.bowMatrix);
    const t = L(v3(85, 10, 0), r.bowMatrix);
    return { eye: e, target: t, radius: 55, aperture: 0.5, shake: 0.6 };
  });
  // 10. Bridge under: low water level near the bridge
  add(148, 165, (_T, k, r) => {
    const t = L(v3(70, 18, 0), r.bowMatrix);
    return { eye: v3(t.x + 30 - 10 * k, 1.6, t.z + 60), target: t, radius: 35, aperture: 0.8, shake: 1.0 };
  });
  // 11. Funnel 1 collapse, seen from the water
  add(165, 179, (_T, k, r) => {
    const t = L(v3(42, 24, 0), r.bowMatrix);
    return { eye: v3(t.x - 45 + 10 * k, 2.2, t.z + 135), target: t, radius: 48, aperture: 0.5, shake: 1.2 };
  });
  // 12. Close on the breaking hull
  add(179, 196, (_T, k, r) => {
    const t = L(v3(-27, 4, 0), r.bowMatrix).lerp(L(v3(-27, 4, 0), r.sternMatrix), 0.5);
    return { eye: v3(t.x + 20 - 10 * k, t.y + 14, t.z + 95), target: t, radius: 40, aperture: 0.9, shake: 1.4 };
  });
  // 13. Vertical stern silhouette from a lifeboat
  add(196, 224, (_T, _k, r) => {
    const m = r.boatMatrix('13');
    const e = L(v3(-4.4, 1.75, 0.0), m);
    const t = L(v3(-100, 0, 0), r.sternMatrix);
    t.y = Math.max(t.y, 18);
    return { eye: e, target: t, radius: 70, aperture: 0.4, shake: 0.3 };
  });
  // 14. The plunge vortex and debris field
  add(224, 260, (_T, k, r) => {
    const p = r.plunge();
    return { eye: v3(p.x + 120 - 30 * k, 48 - 10 * k, p.z + 140), target: v3(p.x, 0, p.z), radius: 60, aperture: 0.4, shake: 0.4 };
  });
  return S;
}

function noise1(t: number, seed: number): number {
  return Math.sin(t * 1.31 + seed) * 0.5 + Math.sin(t * 2.17 + seed * 3.1) * 0.3 + Math.sin(t * 4.53 + seed * 7.7) * 0.2;
}

export class CameraRig {
  readonly persp: THREE.PerspectiveCamera;
  readonly ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000);
  mode: CamMode = 'cinematic';
  private shots = buildShots();
  // spring state
  private pos = new THREE.Vector3();
  private tgt = new THREE.Vector3();
  private vPos = new THREE.Vector3();
  private vTgt = new THREE.Vector3();
  private snapped = false;
  focus = 60;
  aperture = 0.4;
  // orbit
  orbit = { theta: 0.9, phi: 1.25, dist: 380, tTheta: 0.9, tPhi: 1.25, tDist: 380 };
  // free flight
  free = { pos: new THREE.Vector3(200, 25, 300), vel: new THREE.Vector3(), yaw: 2.3, pitch: -0.1, keys: new Set<string>() };
  aspect = 16 / 9;

  constructor(persp: THREE.PerspectiveCamera) {
    this.persp = persp;
  }
  get active(): THREE.Camera { return this.mode === 'profile' || this.mode === 'top' ? this.ortho : this.persp; }
  setMode(m: CamMode): void {
    if (m === this.mode) return;
    if (m === 'free') {
      this.free.pos.copy(this.persp.position);
      const d = new THREE.Vector3();
      this.persp.getWorldDirection(d);
      this.free.yaw = Math.atan2(d.x, d.z);
      this.free.pitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
      this.free.vel.set(0, 0, 0);
    }
    if (m === 'orbit') {
      this.orbit.tDist = this.orbit.dist = THREE.MathUtils.clamp(this.persp.position.distanceTo(this.tgt), 60, 1500);
    }
    this.mode = m;
  }
  snap(): void { this.snapped = false; }

  private cinematic(T: number, r: SceneRefs): { eye: THREE.Vector3; target: THREE.Vector3; radius: number; aperture: number; shake: number } {
    let i = this.shots.findIndex((s) => T >= s.t0 && T < s.t1);
    if (i < 0) i = T < this.shots[0].t0 ? 0 : this.shots.length - 1;
    const s = this.shots[i];
    const k = THREE.MathUtils.clamp((T - s.t0) / (s.t1 - s.t0), 0, 1);
    const ease = k * k * (3 - 2 * k) * 0.6 + k * 0.4;
    const a = s.fn(T, ease, r);
    // blend into the next shot over the last 2.2 s
    const blendT = 2.2;
    if (i < this.shots.length - 1 && T > s.t1 - blendT) {
      const n = this.shots[i + 1];
      const b = n.fn(T, 0, r);
      const w = THREE.MathUtils.smoothstep(T, s.t1 - blendT, s.t1);
      // cut for very different shots (distance > 400 m): crossfade target only near the end
      if (a.eye.distanceTo(b.eye) > 400) {
        if (w > 0.97) return b;
        return a;
      }
      return {
        eye: a.eye.lerp(b.eye, w), target: a.target.lerp(b.target, w),
        radius: THREE.MathUtils.lerp(a.radius, b.radius, w), aperture: THREE.MathUtils.lerp(a.aperture, b.aperture, w), shake: THREE.MathUtils.lerp(a.shake, b.shake, w),
      };
    }
    return a;
  }

  update(T: number, dt: number, r: SceneRefs, freeze: boolean): void {
    const cam = this.persp;
    let eye = new THREE.Vector3(), target = new THREE.Vector3();
    let fovV = 40;
    let shake = 0;
    if (this.mode === 'profile' || this.mode === 'top') {
      this.setupOrtho(r);
      return;
    }
    if (this.mode === 'cinematic') {
      const c = this.cinematic(T, r);
      eye = c.eye; target = c.target; shake = c.shake;
      // aspect-safe framing: fit the subject radius inside 80% of the smaller screen dimension
      const dist = Math.max(1, eye.distanceTo(target));
      const half = Math.atan((c.radius * 1.15) / dist);
      fovV = THREE.MathUtils.radToDeg(2 * half);
      if (this.aspect < 1) fovV = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(half) / this.aspect));
      fovV = THREE.MathUtils.clamp(fovV, 14, 75);
      this.aperture = c.aperture;
      this.focus = dist;
    } else if (this.mode === 'orbit') {
      const o = this.orbit;
      const k = 1 - Math.exp(-dt * 8);
      o.theta += (o.tTheta - o.theta) * k;
      o.phi += (o.tPhi - o.phi) * k;
      o.dist += (o.tDist - o.dist) * k;
      target.copy(r.shipPos()).add(new THREE.Vector3(0, 8, 0));
      eye.set(Math.sin(o.phi) * Math.sin(o.theta), Math.cos(o.phi), Math.sin(o.phi) * Math.cos(o.theta)).multiplyScalar(o.dist).add(target);
      eye.y = Math.max(eye.y, waterHeight(eye.x, eye.z, T) + 1.5);
      fovV = 40;
      this.focus = o.dist;
    } else if (this.mode === 'free') {
      const f = this.free;
      const fwd = new THREE.Vector3(Math.sin(f.yaw) * Math.cos(f.pitch), Math.sin(f.pitch), Math.cos(f.yaw) * Math.cos(f.pitch));
      const right = new THREE.Vector3(Math.cos(f.yaw), 0, -Math.sin(f.yaw)).negate();
      const acc = new THREE.Vector3();
      const K = f.keys;
      if (K.has('KeyW')) acc.add(fwd);
      if (K.has('KeyS')) acc.sub(fwd);
      if (K.has('KeyD')) acc.add(right);
      if (K.has('KeyA')) acc.sub(right);
      if (K.has('KeyE')) acc.y += 1;
      if (K.has('KeyQ')) acc.y -= 1;
      const boost = K.has('ShiftLeft') || K.has('ShiftRight') ? 5 : 1;
      f.vel.addScaledVector(acc, 60 * boost * dt);
      f.vel.multiplyScalar(Math.exp(-dt * 3.0));
      f.pos.addScaledVector(f.vel, dt);
      // collisions: stay above the water surface (or allow diving below it deliberately with Q)
      const wh = waterHeight(f.pos.x, f.pos.z, T);
      if (f.pos.y < wh + 0.4 && !K.has('KeyQ')) { f.pos.y = wh + 0.4; f.vel.y = Math.max(0, f.vel.y); }
      this.pushOutOfHull(f.pos, r);
      eye.copy(f.pos);
      target.copy(f.pos).add(fwd);
      fovV = 50;
      this.focus = 50;
    } else if (this.mode === 'lifeboat') {
      const m = r.boatMatrix('6');
      eye = L(v3(-4.4, 1.7, 0.0), m);
      const s = r.shipPos();
      target = v3(s.x, 12, s.z);
      // look-at softened towards the boat's own heading so the swell is felt
      const fwdB = L(v3(-12, 1.2, 0), m);
      target.lerp(fwdB, 0.05);
      fovV = 50;
      shake = 0.15;
      this.focus = eye.distanceTo(target);
    }
    // handheld noise (deterministic in T)
    if (shake > 0) {
      const d = eye.distanceTo(target);
      const amp = shake * 0.004 * d;
      target.x += noise1(T, 1.7) * amp;
      target.y += noise1(T, 4.2) * amp * 0.7;
      target.z += noise1(T, 9.1) * amp;
      eye.y += noise1(T * 0.7, 2.2) * shake * 0.08;
    }
    // spring-damped transitions (snap when frozen or after a scrub / cinematic mode)
    if (!this.snapped || freeze || this.mode === 'cinematic' || this.mode === 'free' || this.mode === 'lifeboat') {
      if (!this.snapped || freeze) { this.pos.copy(eye); this.tgt.copy(target); this.vPos.set(0, 0, 0); this.vTgt.set(0, 0, 0); this.snapped = true; }
    }
    const w = 6.0;
    const step = (x: THREE.Vector3, v: THREE.Vector3, goal: THREE.Vector3) => {
      // critically damped spring
      const a = goal.clone().sub(x).multiplyScalar(w * w).sub(v.clone().multiplyScalar(2 * w));
      v.addScaledVector(a, dt);
      x.addScaledVector(v, dt);
    };
    if (freeze) { this.pos.copy(eye); this.tgt.copy(target); }
    else {
      const sub = Math.max(1, Math.ceil(dt / 0.01));
      for (let i = 0; i < sub; i++) { step(this.pos, this.vPos, eye); step(this.tgt, this.vTgt, target); }
    }
    // never inside the hull or below the water in the non-free modes
    if (this.mode !== 'free') {
      this.pushOutOfHull(this.pos, r);
      if (this.mode !== 'lifeboat') this.pos.y = Math.max(this.pos.y, waterHeight(this.pos.x, this.pos.z, T) + 0.6);
    }
    cam.position.copy(this.pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.tgt);
    cam.fov += (fovV - cam.fov) * (freeze ? 1 : 1 - Math.exp(-dt * 4));
    cam.aspect = this.aspect;
    cam.near = 0.1;
    cam.far = 40000;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  private pushOutOfHull(p: THREE.Vector3, r: SceneRefs): void {
    for (const m of [r.bowMatrix, r.sternMatrix]) {
      const inv = m.clone().invert();
      const lp = p.clone().applyMatrix4(inv);
      if (Math.abs(lp.x) > HALF_LOA + 2) continue;
      const hb = halfBreadth(lp.x, Math.min(lp.y, 14));
      const margin = 3.0;
      if (lp.y < 20 && lp.y > -12 && hb > 0 && Math.abs(lp.z) < hb + margin) {
        lp.z = Math.sign(lp.z || 1) * (hb + margin);
        p.copy(lp.applyMatrix4(m));
      }
    }
  }

  private setupOrtho(r: SceneRefs): void {
    const o = this.ortho;
    const s = r.shipPos();
    const halfW = 150;
    const halfH = halfW / this.aspect;
    o.left = -halfW; o.right = halfW; o.top = halfH; o.bottom = -halfH;
    o.near = 1; o.far = 4000;
    if (this.mode === 'profile') {
      o.position.set(s.x, 20, s.z + 900);
      o.up.set(0, 1, 0);
      o.lookAt(s.x, 20, s.z);
    } else {
      o.position.set(s.x, 900, s.z);
      o.up.set(0, 0, -1);
      o.lookAt(s.x, 0, s.z);
    }
    o.updateProjectionMatrix();
    o.updateMatrixWorld();
  }

  // ---------- input ----------
  attach(el: HTMLElement): void {
    let dragging = false, lx = 0, ly = 0;
    el.addEventListener('pointerdown', (e) => {
      if (this.mode === 'free') { el.requestPointerLock?.(); return; }
      dragging = true; lx = e.clientX; ly = e.clientY;
    });
    window.addEventListener('pointerup', () => { dragging = false; });
    window.addEventListener('pointermove', (e) => {
      if (this.mode === 'free' && document.pointerLockElement === el) {
        this.free.yaw -= e.movementX * 0.0022;
        this.free.pitch = THREE.MathUtils.clamp(this.free.pitch - e.movementY * 0.0022, -1.45, 1.45);
        return;
      }
      if (!dragging || this.mode !== 'orbit') return;
      const dx = e.clientX - lx, dy = e.clientY - ly;
      lx = e.clientX; ly = e.clientY;
      this.orbit.tTheta -= dx * 0.005;
      this.orbit.tPhi = THREE.MathUtils.clamp(this.orbit.tPhi - dy * 0.004, 0.12, 1.62);
    });
    el.addEventListener('wheel', (e) => {
      if (this.mode !== 'orbit') return;
      this.orbit.tDist = THREE.MathUtils.clamp(this.orbit.tDist * Math.exp(e.deltaY * 0.001), 70, 2500);
    }, { passive: true });
    window.addEventListener('keydown', (e) => { this.free.keys.add(e.code); });
    window.addEventListener('keyup', (e) => { this.free.keys.delete(e.code); });
  }
}
export { T_at };
