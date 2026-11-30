// Deterministic ballistic debris with plate collisions, scraper sweep and
// slot disposal. Trajectories are integrated in SIM time (so 0.5x slow-mo
// windows slow them correctly) and sampled per output frame.
import * as THREE from "three";
import {
  PLATE_Y, PLATE_W, PLATE_D, BED_TOP, SLOT_X0, cycleStart, simOf, CONTACT_S, sweptX, FPS,
} from "../sim/timeline";
import { mulberry32 } from "../sim/util";

export interface Particle {
  t0: number; // sim-local frame it spawns (relative to cycle)
  p0: THREE.Vector3; // world
  v0: THREE.Vector3; // m/s
  w0: THREE.Vector3; // angular velocity rad/s
  size: number; // characteristic radius (for floor contact)
  restitution: number;
  friction: number; // per-second velocity damping while sliding
  life?: number; // sim frames until it fades (sparks)
  gravityScale?: number;
}

export interface ParticleState {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  alive: boolean;
  fade: number;
}

const SUB = 8;
const G = 9.81;

/** Precompute a particle set for cycle k: returns sampler(frame, i). */
export function buildDebris(k: number, parts: Particle[]) {
  // sim-local frames covered: contact-10 .. 140
  const S0 = 0;
  const S1 = 360;
  const traj = parts.map((p) => {
    const arr: { pos: THREE.Vector3; vel: THREE.Vector3; ang: THREE.Vector3; onPlate: boolean }[] = [];
    let pos = p.p0.clone();
    let vel = p.v0.clone();
    let ang = new THREE.Vector3();
    let w = p.w0.clone();
    let rest = false;
    const dt = 1 / FPS / SUB;
    for (let s = S0; s <= S1; s++) {
      if (s >= p.t0) {
        for (let q = 0; q < SUB; q++) {
          if (rest) break;
          vel.y -= G * (p.gravityScale ?? 1) * dt;
          pos.addScaledVector(vel, dt);
          ang.addScaledVector(w, dt);
          const onTop = Math.abs(pos.x) <= PLATE_W / 2 && Math.abs(pos.z) <= PLATE_D / 2;
          const floorY = onTop ? PLATE_Y : pos.x > SLOT_X0 && pos.x < SLOT_X0 + 0.14 && Math.abs(pos.z) < PLATE_D / 2 ? -10 : BED_TOP;
          if (pos.y - p.size < floorY && floorY > -1) {
            pos.y = floorY + p.size;
            if (vel.y < 0) vel.y = -vel.y * p.restitution;
            const damp = Math.exp(-p.friction * dt);
            vel.x *= damp;
            vel.z *= damp;
            w.multiplyScalar(Math.exp(-p.friction * 1.2 * dt));
            if (Math.abs(vel.y) < 0.05 && vel.lengthSq() < 0.0004) {
              rest = true;
              vel.set(0, 0, 0);
            }
          }
        }
      }
      arr.push({ pos: pos.clone(), vel: vel.clone(), ang: ang.clone(), onPlate: rest || pos.y - p.size <= PLATE_Y + 0.002 });
    }
    return arr;
  });

  return (frame: number, i: number, out: ParticleState) => {
    const L = frame - cycleStart(k);
    const s = simOf(L);
    const p = parts[i];
    if (s < p.t0) {
      out.alive = false;
      return out;
    }
    const tr = traj[i];
    const si = Math.max(0, Math.min(S1 - S0 - 1, Math.floor(s - S0)));
    const f = Math.min(1, Math.max(0, s - S0 - si));
    const A = tr[si];
    const B = tr[si + 1];
    out.pos.copy(A.pos).lerp(B.pos, f);
    out.vel.copy(A.vel).lerp(B.vel, f);
    out.rot.set(A.ang.x + (B.ang.x - A.ang.x) * f, A.ang.y + (B.ang.y - A.ang.y) * f, A.ang.z + (B.ang.z - A.ang.z) * f);
    out.alive = true;
    out.fade = 1;
    if (p.life !== undefined) {
      const age = s - p.t0;
      out.fade = Math.max(0, 1 - age / p.life);
      if (out.fade <= 0) out.alive = false;
    }
    // scraper sweep: pushed along +x, then drops into the slot
    const bx = sweptX(k, frame);
    if (bx === Infinity) {
      out.alive = false;
      return out;
    }
    if (bx > -Infinity && out.pos.x < bx + p.size && Math.abs(out.pos.z) < PLATE_D / 2 + 0.01 && out.pos.y < PLATE_Y + 0.06) {
      out.pos.x = bx + p.size;
      out.vel.set(1.2, 0, 0);
      if (out.pos.x > PLATE_W / 2) {
        const over = out.pos.x - PLATE_W / 2;
        out.pos.y -= over * 3;
        if (out.pos.y < BED_TOP - 0.03) out.alive = false;
      }
    }
    return out;
  };
}

export type DebrisSampler = ReturnType<typeof buildDebris>;

/** Spray helper: n particles from an origin with a velocity fan. */
export function spray(
  seed: number,
  n: number,
  opts: {
    origin: THREE.Vector3;
    jitter: number;
    t0: number;
    t1: number;
    speed: [number, number];
    yaw: [number, number];
    pitch: [number, number];
    size: [number, number];
    restitution?: number;
    friction?: number;
    spin?: number;
    life?: [number, number];
    gravityScale?: number;
  },
): Particle[] {
  const rnd = mulberry32(seed);
  const out: Particle[] = [];
  for (let i = 0; i < n; i++) {
    const yaw = opts.yaw[0] + rnd() * (opts.yaw[1] - opts.yaw[0]);
    const pitch = opts.pitch[0] + rnd() * (opts.pitch[1] - opts.pitch[0]);
    const sp = opts.speed[0] + rnd() * (opts.speed[1] - opts.speed[0]);
    const v = new THREE.Vector3(Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)).multiplyScalar(sp);
    const p0 = opts.origin
      .clone()
      .add(new THREE.Vector3((rnd() - 0.5) * opts.jitter, (rnd() - 0.5) * opts.jitter * 0.4, (rnd() - 0.5) * opts.jitter));
    const spin = opts.spin ?? 20;
    out.push({
      t0: opts.t0 + rnd() * (opts.t1 - opts.t0),
      p0,
      v0: v,
      w0: new THREE.Vector3((rnd() - 0.5) * spin, (rnd() - 0.5) * spin, (rnd() - 0.5) * spin),
      size: opts.size[0] + rnd() * (opts.size[1] - opts.size[0]),
      restitution: opts.restitution ?? 0.3,
      friction: opts.friction ?? 6,
      life: opts.life ? opts.life[0] + rnd() * (opts.life[1] - opts.life[0]) : undefined,
      gravityScale: opts.gravityScale,
    });
  }
  return out;
}
export { CONTACT_S };
