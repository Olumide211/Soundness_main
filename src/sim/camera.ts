// One continuous camera: spherical keyframes per crush, CatmullRom spline
// through positions, monotone eased time map, smoothed look target,
// seeded shake on impacts. No cuts.
import * as THREE from "three";
import {
  OBJECTS, PLATE_Y, cycleStart, CONTACT_L, contactFrame, EVENTS, ramClearance, simOf, TOTAL_FRAMES, cycleAt, RAM,
  frameOfSim, CONTACT_S, DIA, entryAt, DIE,
} from "./timeline";
import { clamp, gaussianSmooth, monotoneCubic, mulberry32, SEED, smoothstep } from "./util";

interface Pose { az: number; el: number; d: number; fov: number }
const deg = Math.PI / 180;

// angle plan per crush: [pre-drop/arrival, contact (low), post]
const PLAN: { pre: Pose; contact: Pose; post: Pose; topDown?: boolean }[] = [
  // 1 egg: top-down, swoops down for the contact, back top-down for the splat
  { pre: { az: 10, el: 80, d: 0.26, fov: 56 }, contact: { az: 8, el: 9, d: 0.5, fov: 30 }, post: { az: 0, el: 70, d: 0.27, fov: 56 }, topDown: true },
  // 2 duck: front
  { pre: { az: -6, el: 18, d: 0.78, fov: 32 }, contact: { az: 0, el: 7, d: 0.8, fov: 30 }, post: { az: 6, el: 16, d: 0.74, fov: 32 } },
  // 3 crayons: 3/4 right
  { pre: { az: 42, el: 30, d: 0.62, fov: 34 }, contact: { az: 38, el: 12, d: 0.68, fov: 30 }, post: { az: 36, el: 32, d: 0.6, fov: 36 } },
  // 4 marble: low
  { pre: { az: -24, el: 8, d: 0.34, fov: 32 }, contact: { az: -18, el: 6, d: 0.32, fov: 30 }, post: { az: -10, el: 30, d: 0.4, fov: 38 } },
  // 5 gummy: top-down
  { pre: { az: -8, el: 80, d: 0.24, fov: 52 }, contact: { az: -12, el: 8, d: 0.44, fov: 30 }, post: { az: 0, el: 70, d: 0.26, fov: 52 }, topDown: true },
  // 6 can: 3/4 left
  { pre: { az: -40, el: 18, d: 0.78, fov: 34 }, contact: { az: -36, el: 7, d: 0.76, fov: 32 }, post: { az: -30, el: 18, d: 0.72, fov: 34 } },
  // 7 wood: low front-right
  { pre: { az: 24, el: 10, d: 0.7, fov: 32 }, contact: { az: 20, el: 5, d: 0.72, fov: 30 }, post: { az: 14, el: 14, d: 0.66, fov: 32 } },
  // 8 diamond: low hero
  { pre: { az: -18, el: 12, d: 0.4, fov: 30 }, contact: { az: -14, el: 3, d: 0.36, fov: 30 }, post: { az: -8, el: 8, d: 0.24, fov: 30 } },
];

const target = (k: number, clear: number) => {
  const o = OBJECTS[k];
  const h = Math.min(o.h, Math.max(clear, 0.004));
  return new THREE.Vector3(0, PLATE_Y + h * 0.5, 0);
};
const toPos = (p: Pose, t: THREE.Vector3) =>
  new THREE.Vector3(
    t.x + p.d * Math.cos(p.el * deg) * Math.sin(p.az * deg),
    t.y + p.d * Math.sin(p.el * deg),
    t.z + p.d * Math.cos(p.el * deg) * Math.cos(p.az * deg),
  );

interface KF { f: number; pose: Pose; k: number }
const KFS: KF[] = [];
OBJECTS.forEach((o, k) => {
  const c0 = cycleStart(k);
  const pl = PLAN[k];
  const push = (p: Pose, s: number): Pose => ({ ...p, d: p.d * s });
  if (k === 0) KFS.push({ f: 0, pose: pl.pre, k });
  KFS.push({ f: c0 + 22, pose: pl.pre, k });
  if (pl.topDown) KFS.push({ f: c0 + 30, pose: { az: pl.contact.az, el: 34, d: pl.contact.d * 0.85, fov: 40 }, k });
  KFS.push({ f: c0 + 38, pose: push(pl.contact, 1.0), k });
  KFS.push({ f: c0 + CONTACT_L, pose: push(pl.contact, 0.94), k });
  KFS.push({ f: c0 + 72, pose: push(pl.contact, 0.8), k });
  // hold low until the ram has fully lifted clear (lift = L 81-89), then rise
  if (k < 7) KFS.push({ f: c0 + 92, pose: { ...push(pl.contact, 1.05), el: pl.contact.el + 4 }, k });
  if (k < 7) {
    if (pl.topDown) {
      KFS.push({ f: c0 + 102, pose: { az: pl.post.az, el: 40, d: 0.36, fov: 44 }, k });
      KFS.push({ f: c0 + 110, pose: pl.post, k });
    } else KFS.push({ f: c0 + 108, pose: pl.post, k });
  } else {
    // diamond: strain (keep low), crack, lift, hold push-in, credit
    const crackF = frameOfSim(7, CONTACT_S + DIA.crackTau);
    KFS.push({ f: crackF - 10, pose: push(pl.contact, 0.72), k });
    KFS.push({ f: crackF + 14, pose: push(pl.contact, 0.76), k });
    KFS.push({ f: 905, pose: { az: -10, el: 11, d: 0.27, fov: 30 }, k });
    KFS.push({ f: 1000, pose: { az: -4, el: 13, d: 0.22, fov: 30 }, k });
    KFS.push({ f: 1079, pose: { az: -2, el: 14, d: 0.21, fov: 30 }, k });
  }
});
KFS.sort((a, b) => a.f - b.f);

// sample raw poses per frame (interpolated in spherical space, eased)
const fs = KFS.map((k) => k.f);
const ease = (key: keyof Pose) => monotoneCubic(fs, KFS.map((k) => k.pose[key]));
const azF = ease("az");
const elF = ease("el");
const dF = ease("d");
const fovF = ease("fov");

function rawTarget(k: number, f: number): THREE.Vector3 {
  const L = f - cycleStart(k);
  const s = simOf(L);
  const t = target(k, ramClearance(k, s));
  if (L < 30) {
    // follow the object down the chute onto the plate
    const e = entryAt(k, f);
    const w = 1 - smoothstep(14, 30, L);
    t.lerp(new THREE.Vector3(e.x, PLATE_Y + e.y + OBJECTS[k].h * 0.5, e.z), w);
  }
  return t;
}
/** Look target: blends from the swept-away object to the next arrival. */
function focusPoint(f: number): THREE.Vector3 {
  // blend window spans the cycle boundary: previous object -> next arrival
  for (let k = 0; k < 7; k++) {
    const Lp = f - cycleStart(k);
    if (Lp >= 94 && Lp < 122) {
      const w = smoothstep(94, 122, Lp);
      return rawTarget(k, f).lerp(rawTarget(k + 1, f), w);
    }
  }
  return rawTarget(cycleAt(f).k, f);
}
const tgtRaw = Array.from({ length: TOTAL_FRAMES }, (_, f) => focusPoint(f));
const sm = (a: number[], s: number) => gaussianSmooth(a, s);
const tx = sm(tgtRaw.map((v) => v.x), 4);
const ty = sm(tgtRaw.map((v) => v.y), 4);
const tz = sm(tgtRaw.map((v) => v.z), 4);

const ctr = Array.from({ length: TOTAL_FRAMES }, (_, f) => {
  const c = cycleAt(f);
  return target(c.k, ramClearance(c.k, c.s)).y;
});
const cty = sm(ctr, 6);
const posRaw = Array.from({ length: TOTAL_FRAMES }, (_, f) => {
  const t = new THREE.Vector3(0, cty[f], 0);
  const p = toPos({ az: azF(f), el: elF(f), d: dF(f), fov: fovF(f) }, t);
  return p;
});
// keep the camera out of the ram (never inside its volume) and above the plate
function constrain(p: THREE.Vector3, f: number) {
  const c = cycleAt(f);
  const dieB = PLATE_Y + ramClearance(c.k, c.s);
  const bodyB = dieB + DIE.h;
  if (Math.abs(p.x) < DIE.w / 2 + 0.02 && Math.abs(p.z) < DIE.d / 2 + 0.02 && p.y > dieB - 0.012) p.y = dieB - 0.012;
  if (Math.abs(p.x) < RAM.w / 2 + 0.02 && Math.abs(p.z) < RAM.d / 2 + 0.02 && p.y > bodyB - 0.012) p.y = bodyB - 0.012;
  if (Math.abs(p.x) < 0.27 && Math.abs(p.z) < 0.26) p.y = Math.max(p.y, PLATE_Y + 0.006);
  return p;
}
// a spline through the sampled path (smoothed) => one unbroken CatmullRom move
// constrain first, then smooth: the path bends around the ram without kinks
posRaw.forEach((p, f) => constrain(p, f));
const pxs = sm(posRaw.map((v) => v.x), 4);
const pys = sm(posRaw.map((v) => v.y), 4);
const pzs = sm(posRaw.map((v) => v.z), 4);
const ctrl: THREE.Vector3[] = [];
for (let f = 0; f < TOTAL_FRAMES; f += 3) ctrl.push(new THREE.Vector3(pxs[f], pys[f], pzs[f]));
ctrl.push(new THREE.Vector3(pxs[TOTAL_FRAMES - 1], pys[TOTAL_FRAMES - 1], pzs[TOTAL_FRAMES - 1]));
const spline = new THREE.CatmullRomCurve3(ctrl, false, "centripetal");

// seeded shake on impacts
const rnd = mulberry32(SEED + 777);
const shakeEvents = EVENTS.filter((e) => ["contact", "glassShatter", "canCrush", "woodSplinter", "metalCrack"].includes(e.name)).map((e) => ({
  f: e.frame,
  amp: e.name === "metalCrack" ? 0.0042 : e.name === "contact" ? 0.0011 : 0.0016,
  decay: e.name === "metalCrack" ? 16 : 7,
  ph: [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28],
}));
function shakeAt(f: number) {
  const out = new THREE.Vector3();
  for (const s of shakeEvents) {
    const t = f - s.f;
    if (t < 0 || t > s.decay * 5) continue;
    const a = s.amp * Math.exp(-t / s.decay);
    out.x += a * Math.sin(t * 1.7 + s.ph[0]);
    out.y += a * Math.sin(t * 2.3 + s.ph[1]);
    out.z += a * 0.6 * Math.sin(t * 1.9 + s.ph[2]);
  }
  // continuous strain tremor on the diamond
  const c = cycleAt(f);
  if (c.k === 7 && c.tau >= 0 && c.tau < DIA.liftTau) {
    const a = 0.0004 + 0.0012 * clamp(c.tau / DIA.crackTau, 0, 1);
    out.x += a * Math.sin(f * 2.9);
    out.y += a * Math.sin(f * 3.7 + 1);
  }
  return out;
}

export interface CamState { pos: THREE.Vector3; look: THREE.Vector3; fov: number; focus: THREE.Vector3; bokeh: number }
export function cameraAt(frame: number): CamState {
  const f = clamp(Math.round(frame), 0, TOTAL_FRAMES - 1);
  const u = f / (TOTAL_FRAMES - 1);
  const p = constrain(spline.getPoint(u), f);
  const look = new THREE.Vector3(tx[f], ty[f], tz[f]);
  const sh = shakeAt(f);
  return {
    pos: p.add(sh),
    look: look.add(sh.clone().multiplyScalar(0.5)),
    fov: fovF(f),
    focus: new THREE.Vector3(tx[f], ty[f], tz[f]),
    bokeh: 2.2,
  };
}
export function fovFor(frame: number, aspect: number) {
  const f = cameraAt(frame).fov;
  return aspect < 0.6 ? f : f * 0.94;
}
/** What must stay in frame (object centre + radius). */
export function activeObject(frame: number) {
  const c = cycleAt(frame);
  const o = OBJECTS[c.k];
  const p = focusPoint(frame);
  const r = c.tau > 0 && (o.kind === "duck" || o.kind === "gummy") ? o.r * 1.15 : o.r;
  return { p, r };
}
export { contactFrame };
