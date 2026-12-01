// Builds every timeline-keyed particle system and ripple source at load (deterministic),
// plus the analytic rocket light used for the shadow-casting key light, sky haze and sea.
import * as THREE from 'three';
import { Particle, PKind, ParticleSystem } from './particles';
import { parseClock as P, timelineAt, shipSecondsAt } from '../timeline/shipTime';
import { EV, ROCKET_TIMES, bowPose, sternPose, ROCKET_CLIMB, ROCKET_BURST_LIFE } from '../timeline/keys';
import { poseMatrix } from '../ship/ship';
import { hash1 } from '../util/rng';
import { FUNNEL_TOP_Y, FUNNEL_X, BOAT_DECK_FWD_X, deckY, BREAK_X, DECK, sheer, STERN_X, BOATS } from '../titanicSpec';
import { funnelCentre, FUNNEL_IMPACT_S, FunnelRig } from '../ship/funnels';
import { RippleSource, setRippleSources } from '../ocean/ripples';
import type { Lifeboats } from '../ship/lifeboats';

const m4 = new THREE.Matrix4();
function worldAt(local: THREE.Vector3, S: number, section: 'bow' | 'stern'): THREE.Vector3 {
  poseMatrix(section === 'bow' ? bowPose(S) : sternPose(S), m4);
  return local.clone().applyMatrix4(m4);
}
function funnelTop(i: number): THREE.Vector3 {
  const by = deckY('boat', FUNNEL_X[i]);
  return new THREE.Vector3(funnelCentre(FUNNEL_X[i], by, FUNNEL_TOP_Y[i]), FUNNEL_TOP_Y[i] + 0.4, 0);
}

export const ROCKET_LAUNCH_LOCAL = new THREE.Vector3(BOAT_DECK_FWD_X - 1.2, deckY('boat', BOAT_DECK_FWD_X) + 1.2, 15.2);
export interface RocketInfo { T: number; launch: THREE.Vector3; apex: THREE.Vector3 }

let salt = 0;
const rnd = () => hash1(salt++, 77);

export interface FxBuild { systems: ParticleSystem[]; rockets: RocketInfo[]; plunge: THREE.Vector3 }

export function buildEventFx(shared: Record<string, THREE.IUniform>, boats: Lifeboats, rig: FunnelRig): FxBuild {
  salt = 0;
  const systems: ParticleSystem[] = [];
  const add = (list: Particle[], additive: boolean, name: string, reflect = true) => { if (list.length) systems.push(Object.assign(new ParticleSystem(list, additive, shared, { reflect, name }), {})); };
  const part = (o: Partial<Particle> & { x: number; y: number; z: number; t0: number }): Particle => ({
    vx: 0, vy: 0, vz: 0, life: 3, s0: 0.5, s1: 1, drag: 0.5, buoy: 0, seed: rnd(), kind: PKind.Spray, turb: 0, bright: 1, ...o,
  });
  // -------- steam blowing off at 00:05 (dense, loud) --------
  const steam: Particle[] = [];
  {
    const T0 = timelineAt(EV.steam), T1 = timelineAt(P('00:42'));
    for (let f = 0; f < 3; f++) {
      const rate = 42;
      for (let T = T0; T < T1; T += 1 / rate) {
        const t = T + rnd() / rate;
        const S = shipSecondsAt(t);
        const w = worldAt(funnelTop(f).add(new THREE.Vector3(4.0, 1.5, (rnd() - 0.5) * 1.2)), S, 'bow');
        const fade = Math.min(1, (t - T0) / 1.5) * Math.min(1, (T1 - t) / 3);
        steam.push(part({ x: w.x, y: w.y, z: w.z, t0: t, vx: (rnd() - 0.5) * 3, vy: 16 + 8 * rnd(), vz: (rnd() - 0.5) * 3, life: 6 + 3 * rnd(), s0: 1.2, s1: 10 + 6 * rnd(), drag: 0.55, buoy: 2.2, kind: PKind.Steam, turb: 0.9, bright: 1.1 * fade }));
      }
    }
  }
  add(steam, false, 'steam');
  // -------- thin smoke from funnels 1–3, warm haze from the dummy funnel 4 --------
  const smoke: Particle[] = [];
  {
    const T0 = timelineAt(P('00:30')), T1 = timelineAt(EV.funnelCollapse);
    for (let f = 0; f < 4; f++) {
      const rate = f === 3 ? 2.2 : 3.2;
      const a = f === 3 ? -6 : T0;
      const b = f === 3 ? timelineAt(EV.breakup) : T1;
      for (let T = a; T < b; T += 1 / rate) {
        const t = T + rnd() / rate;
        const S = shipSecondsAt(Math.max(0, t));
        const w = worldAt(funnelTop(f), S, f === 3 ? 'stern' : 'bow');
        smoke.push(part({ x: w.x + (rnd() - 0.5) * 3, y: w.y, z: w.z + (rnd() - 0.5) * 2, t0: t, vy: 3 + 2 * rnd(), life: 12 + 6 * rnd(), s0: 2.0, s1: 9 + 4 * rnd(), drag: 0.35, buoy: 0.9, kind: f === 3 ? PKind.Steam : PKind.Smoke, turb: 0.5, bright: f === 3 ? 0.06 : 0.11 }));
      }
    }
  }
  add(smoke, false, 'smoke');
  // -------- distress rockets --------
  const rk: Particle[] = [];
  const rockets: RocketInfo[] = [];
  for (const S of ROCKET_TIMES) {
    const T = timelineAt(S);
    const launch = worldAt(ROCKET_LAUNCH_LOCAL, S, 'bow');
    const apex = launch.clone().add(new THREE.Vector3(12, 240 - launch.y, 18));
    rockets.push({ T, launch, apex });
    // trail: sparks shed along the climb
    for (let i = 0; i < 60; i++) {
      const f = i / 60;
      const t = T + f * ROCKET_CLIMB;
      const ease = 1 - Math.pow(1 - f, 1.6);
      const p = launch.clone().lerp(apex, ease);
      rk.push(part({ x: p.x, y: p.y, z: p.z, t0: t, vx: (rnd() - 0.5) * 2, vy: -4 - 4 * rnd(), vz: (rnd() - 0.5) * 2, life: 0.7 + 0.5 * rnd(), s0: 0.6, s1: 0.2, drag: 1.5, kind: PKind.Spark, bright: 1 }));
    }
    // burst: ~12 white stars that fall and fade over ~4 s, plus a crackle of sparks
    for (let i = 0; i < 12; i++) {
      const th = rnd() * Math.PI * 2, ph = Math.acos(2 * rnd() - 1);
      const sp = 20 + 10 * rnd();
      rk.push(part({ x: apex.x, y: apex.y, z: apex.z, t0: T + ROCKET_CLIMB, vx: Math.sin(ph) * Math.cos(th) * sp, vy: Math.cos(ph) * sp * 0.6 + 4, vz: Math.sin(ph) * Math.sin(th) * sp, life: ROCKET_BURST_LIFE * (0.85 + 0.3 * rnd()), s0: 2.2, s1: 1.4, drag: 0.9, kind: PKind.Star, bright: 1 }));
    }
    for (let i = 0; i < 40; i++) {
      const th = rnd() * Math.PI * 2, ph = Math.acos(2 * rnd() - 1);
      const sp = 12 + 22 * rnd();
      rk.push(part({ x: apex.x, y: apex.y, z: apex.z, t0: T + ROCKET_CLIMB + rnd() * 0.2, vx: Math.sin(ph) * Math.cos(th) * sp, vy: Math.cos(ph) * sp, vz: Math.sin(ph) * Math.sin(th) * sp, life: 0.8 + 0.8 * rnd(), s0: 0.7, s1: 0.3, drag: 1.4, kind: PKind.Spark, bright: 1 }));
    }
  }
  add(rk, true, 'rockets');
  // -------- big splashes: funnel collapse, stern fall-back, plunge; boat entries --------
  const spray: Particle[] = [];
  const ripples: RippleSource[] = [];
  const splash = (c: THREE.Vector3, T: number, n: number, radius: number, up: number, out: number, mist: number, along?: THREE.Vector3, len = 0) => {
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * radius;
      const o = along ? along.clone().multiplyScalar((rnd() - 0.5) * len) : new THREE.Vector3();
      const x = c.x + Math.cos(a) * r + o.x, z = c.z + Math.sin(a) * r + o.z;
      const u = up * (0.4 + 0.8 * rnd());
      spray.push(part({ x, y: 0.2, z, t0: T + rnd() * 0.6, vx: Math.cos(a) * out * (0.3 + rnd()), vy: u, vz: Math.sin(a) * out * (0.3 + rnd()), life: 2 * u / 9.81 + 0.6, s0: 0.5 + rnd() * 0.8, s1: 1.5 + rnd() * 2, drag: 0.35, kind: PKind.Spray, bright: 1 }));
    }
    for (let i = 0; i < mist; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * radius * 1.2;
      const o = along ? along.clone().multiplyScalar((rnd() - 0.5) * len) : new THREE.Vector3();
      spray.push(part({ x: c.x + Math.cos(a) * r + o.x, y: 1 + rnd() * up * 0.4, z: c.z + Math.sin(a) * r + o.z, t0: T + 0.3 + rnd() * 1.2, vx: Math.cos(a) * 3, vy: 2 + rnd() * 3, vz: Math.sin(a) * 3, life: 5 + 3 * rnd(), s0: 3, s1: 12 + 8 * rnd(), drag: 0.6, buoy: 9.81 * 0.97, kind: PKind.Smoke, turb: 0.6, bright: 0.35 }));
    }
  };
  {
    const T = timelineAt(FUNNEL_IMPACT_S);
    const m = new THREE.Matrix4();
    poseMatrix(bowPose(FUNNEL_IMPACT_S), m);
    const lm = new THREE.Matrix4();
    rig.localMatrix(0, FUNNEL_IMPACT_S, lm);
    const top = funnelTop(0).applyMatrix4(lm).applyMatrix4(m);
    const mid = new THREE.Vector3(FUNNEL_X[0] + 2, 28, 4).applyMatrix4(lm).applyMatrix4(m);
    splash(top, T, 700, 6, 26, 9, 90, mid.clone().sub(top).setY(0).normalize(), 22);
    ripples.push({ x: top.x, z: top.z, t0: T, amp: 0.9, k: 0.35, sigma: 9, life: 9 });
  }
  {
    const S = EV.breakup;
    const brk = worldAt(new THREE.Vector3(BREAK_X, 0, 0), S, 'bow');
    ripples.push({ x: brk.x, z: brk.z, t0: timelineAt(S), amp: 0.6, k: 0.25, sigma: 14, life: 10 });
    // stern falls back: displacement wave along the whole section
    const Sf = P('02:18:24');
    const c = worldAt(new THREE.Vector3(-80, 0, 0), Sf, 'stern');
    const dir = worldAt(new THREE.Vector3(-30, 0, 0), Sf, 'stern').sub(worldAt(new THREE.Vector3(-130, 0, 0), Sf, 'stern')).setY(0).normalize();
    for (const side of [1, -1]) splash(c.clone().add(new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(side * 15)), timelineAt(Sf), 650, 4, 22, 12, 90, dir, 100);
    ripples.push({ x: c.x, z: c.z, t0: timelineAt(Sf), amp: 1.4, k: 0.12, sigma: 20, life: 14 });
    // bow dive
    const bd = worldAt(new THREE.Vector3(40, 0, 0), P('02:18:20'), 'bow');
    ripples.push({ x: bd.x, z: bd.z, t0: timelineAt(P('02:18:20')), amp: 0.7, k: 0.2, sigma: 12, life: 10 });
  }
  const plunge = worldAt(new THREE.Vector3(-80, 0, 0), EV.sternGone, 'stern').setY(0);
  {
    splash(plunge, timelineAt(EV.sternGone) - 0.6, 500, 10, 18, 7, 120);
    ripples.push({ x: plunge.x, z: plunge.z, t0: timelineAt(EV.sternGone), amp: 1.0, k: 0.18, sigma: 14, life: 12 });
    ripples.push({ x: plunge.x, z: plunge.z, t0: timelineAt(EV.plunge), amp: 0.5, k: 0.25, sigma: 10, life: 9 });
  }
  // the sinking ship keeps sending out small rings in the finale
  for (let S = P('02:15'); S < EV.breakup; S += 12) {
    const w = worldAt(new THREE.Vector3(60, 0, 0), S, 'bow');
    ripples.push({ x: w.x, z: w.z, t0: timelineAt(S), amp: 0.12, k: 0.6, sigma: 6, life: 6 });
  }
  // boats meeting the water
  for (const b of boats.boats) {
    if (!b.spec.lowered) continue;
    const T = timelineAt(b.L);
    splash(new THREE.Vector3(b.p0.x, 0, b.p0.y), T, 40, 2, 3.5, 2, 4);
  }
  add(spray, false, 'spray');
  setRippleSources(ripples);
  // -------- breakup: sparks, coal dust & steam cloud --------
  const sparks: Particle[] = [];
  const cloud: Particle[] = [];
  {
    for (let i = 0; i < 700; i++) {
      const S = EV.breakup + rnd() * 8;
      const local = new THREE.Vector3(BREAK_X + (rnd() - 0.5) * 3, -6 + rnd() * 24, (rnd() - 0.5) * 26);
      const w = worldAt(local, S, 'bow');
      const a = rnd() * Math.PI * 2;
      sparks.push(part({ x: w.x, y: w.y, z: w.z, t0: timelineAt(S), vx: Math.cos(a) * (4 + 10 * rnd()), vy: 3 + 12 * rnd(), vz: Math.sin(a) * (4 + 10 * rnd()), life: 0.6 + 1.2 * rnd(), s0: 0.25, s1: 0.1, drag: 0.6, kind: PKind.Spark, bright: 1 }));
    }
    for (let i = 0; i < 420; i++) {
      const S = EV.breakup + rnd() * 20;
      const local = new THREE.Vector3(BREAK_X + (rnd() - 0.5) * 6, rnd() * 20, (rnd() - 0.5) * 20);
      const w = worldAt(local, S, 'bow');
      cloud.push(part({ x: w.x, y: Math.max(w.y, 0.5), z: w.z, t0: timelineAt(S), vx: (rnd() - 0.5) * 4, vy: 3 + 6 * rnd(), vz: (rnd() - 0.5) * 4, life: 6 + 5 * rnd(), s0: 3, s1: 14 + 8 * rnd(), drag: 0.5, buoy: 1.6, kind: rnd() < 0.5 ? PKind.Smoke : PKind.Steam, turb: 0.8, bright: 0.5 }));
    }
  }
  add(sparks, true, 'sparks');
  add(cloud, false, 'cloud');
  // -------- water sheeting off the decks and out of the portholes as the stern rises --------
  const sheets: Particle[] = [];
  {
    const S0 = P('02:18:36'), S1 = P('02:19:20');
    for (let i = 0; i < 1600; i++) {
      const S = S0 + rnd() * (S1 - S0);
      const x = STERN_X + 4 + rnd() * (BREAK_X - STERN_X - 6);
      const side = rnd() < 0.5 ? -1 : 1;
      const deckLevel = [DECK.boat, DECK.A, DECK.B, DECK.C, DECK.D, DECK.E][Math.floor(rnd() * 6)];
      const local = new THREE.Vector3(x, deckLevel + sheer(x) + 0.3, side * 13.9);
      const w = worldAt(local, S, 'stern');
      if (w.y < 1) continue;
      const out = worldAt(local.clone().add(new THREE.Vector3(0, 0, side * 2)), S, 'stern').sub(w).normalize();
      sheets.push(part({ x: w.x, y: w.y, z: w.z, t0: timelineAt(S), vx: out.x * (1 + rnd()), vy: -1 - rnd() * 2, vz: out.z * (1 + rnd()), life: Math.sqrt((2 * w.y) / 9.81) + 0.4, s0: 0.35 + rnd() * 0.3, s1: 0.8, drag: 0.15, kind: PKind.Sheet, bright: 0.9 }));
    }
  }
  add(sheets, false, 'sheets');
  // -------- the boil: rising bubbles at the plunge point --------
  const bubbles: Particle[] = [];
  {
    const T0 = timelineAt(EV.plunge);
    for (let i = 0; i < 1400; i++) {
      const t = T0 + rnd() * 22;
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 18;
      bubbles.push(part({ x: plunge.x + Math.cos(a) * r, y: -2 - rnd() * 10, z: plunge.z + Math.sin(a) * r, t0: t, vy: 1 + rnd() * 2, life: 4 + 4 * rnd(), s0: 0.08 + rnd() * 0.35, s1: 0.25 + rnd() * 0.5, drag: 2.0, buoy: 9.81 + 3 + rnd() * 4, kind: PKind.Bubble, turb: 0.3, bright: 1 }));
    }
  }
  add(bubbles, false, 'bubbles');
  // -------- oar-blade splashes at every catch --------
  const oar: Particle[] = [];
  for (const b of boats.boats) {
    if (!b.spec.lowered) continue;
    const Tend = Math.min(240, b.T0 + 200);
    for (let T = b.T0 + 2; T < Tend; T += 0.25) {
      const tr = boats.track(b, T);
      if (tr.rowing < 0.15) continue;
      const ph = ((tr.phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const dphi = b.strokeW * 0.25;
      if (!(ph < dphi)) continue; // catch happens once per cycle
      const c = Math.cos(tr.yaw), s = Math.sin(tr.yaw);
      for (const side of [1, -1]) {
        for (let k = 0; k < 2; k++) {
          const lx = -1.5 + k * 2.6, lz = side * 4.2;
          const x = tr.x + lx * c - lz * s, z = tr.z + lx * s + lz * c;
          for (let q = 0; q < 3; q++) oar.push(part({ x, y: 0.05, z, t0: T + rnd() * 0.1, vx: (rnd() - 0.5) * 1.2, vy: 1.2 + rnd() * 1.4, vz: (rnd() - 0.5) * 1.2, life: 0.6 + 0.3 * rnd(), s0: 0.12, s1: 0.3, drag: 0.4, kind: PKind.Spray, bright: 0.8 }));
        }
      }
    }
  }
  add(oar, false, 'oars');
  void BOATS;
  return { systems, rockets, plunge };
}

/** Rocket light at timeline T: brightest active burst (pooled single light). */
export function rocketLight(rockets: RocketInfo[], T: number, out: THREE.Vector4): THREE.Vector4 {
  out.set(0, 0, 0, 0);
  for (const r of rockets) {
    const a = T - r.T;
    if (a < 0 || a > ROCKET_CLIMB + ROCKET_BURST_LIFE + 0.5) continue;
    let I = 0;
    const p = new THREE.Vector3();
    if (a < ROCKET_CLIMB) { I = 0.008; p.copy(r.launch).lerp(r.apex, 1 - Math.pow(1 - a / ROCKET_CLIMB, 1.6)); }
    else {
      const b = a - ROCKET_CLIMB;
      I = Math.exp(-b * 0.75) * (b < 0.08 ? b / 0.08 : 1) * (0.9 + 0.1 * Math.sin(T * 47));
      p.copy(r.apex).add(new THREE.Vector3(0, -b * b * 2.5, 0));
    }
    if (I > out.w) out.set(p.x, p.y, p.z, I);
  }
  return out;
}
