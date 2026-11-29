// One unbroken camera move: CatmullRom spline through keyframed positions,
// time-mapped with a monotone (eased) curve. Look target blends keyframed
// framing with the smoothed active object so the action never leaves frame.
import * as THREE from "three";
import {
  ev, dominoPlacements, IDX, marbleAt, carAt, dominoFront, bookFront, books, TRAP, ballState, BELL,
  LINE_Z, HELIX, leverWorld, BALL_R, STRIKER, bookAngle, bookStartFrame,
} from "./timeline";
import { LEVER } from "./dominoes";
import { TOTAL_FRAMES, clamp, gaussianSmooth, monotoneCubic, smoothstep, lerp } from "./util";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ---------------- active object (what the viewer must see) ----------------
const E = {
  lever: ev("leverHit").t,
  marbleStart: ev("marbleStart").t,
  marbleHitCar: ev("marbleHitCar").t,
  carHitBook: ev("carHitBook").t,
  trigger: ev("bookHitsTrigger").t,
  snap: ev("mousetrapSnap").t,
  launch: ev("ballLaunch").t,
  striker: ev("ballHitsStriker").t,
  bell: ev("ballHitsBell").t,
};

function bookTop(f: number): THREE.Vector3 {
  // top-front corner of the book currently falling (the wave front)
  let i = 0;
  for (let k = 0; k < 12; k++) if (bookStartFrame(k) <= f) i = k;
  const b = books[i];
  const th = bookAngle(i, f);
  return V(b.pivotX + b.H * Math.sin(th) * 0.8, b.H * Math.cos(th) * 0.8 + 0.1, LINE_Z);
}
function rawActive(f: number): { p: THREE.Vector3; r: number } {
  const d0 = dominoPlacements[0];
  if (f < 30) return { p: d0.pos.clone().setY(0.3), r: 0.16 };
  if (f < 46) return { p: dominoFront(f).setY(0.25), r: 0.14 };
  if (f < E.lever - 4) return { p: dominoFront(f).setY(0.22), r: 0.22 };
  if (f < E.marbleStart + 4) return { p: leverWorld(LEVER.nearF + 0.3, 0.6), r: 0.3 };
  if (f < E.marbleHitCar + 6) return { p: marbleAt(f).pos.clone(), r: 0.1 };
  if (f < E.carHitBook - 2) {
    const c = carAt(f);
    return { p: V(c.cx, c.y + 0.12, LINE_Z), r: 0.36 };
  }
  if (f < E.trigger) return { p: bookTop(f), r: 0.25 };
  if (f < E.launch + 6) {
    const k = smoothstep(E.trigger, E.trigger + 6, f);
    return { p: bookTop(E.trigger - 0.01).lerp(V(TRAP.axisX + 0.15, 0.12, LINE_Z), k), r: 0.27 };
  }
  if (f < E.striker) {
    const b = ballState(f);
    return { p: V(b.x, BALL_R, LINE_Z), r: BALL_R + 0.02 };
  }
  return { p: V(BELL.x, BELL.hangY - 0.3, BELL.z), r: 0.34 };
}

const activeRawArr = Array.from({ length: TOTAL_FRAMES }, (_, f) => rawActive(f));
const smoothCh = (k: "x" | "y" | "z") => gaussianSmooth(activeRawArr.map((a) => a.p[k]), 5);
const sx = smoothCh("x");
const sy = smoothCh("y");
const sz = smoothCh("z");
export function activeObject(f: number): { p: THREE.Vector3; raw: THREE.Vector3; r: number } {
  const i = clamp(Math.round(f), 0, TOTAL_FRAMES - 1);
  return { p: V(sx[i], sy[i], sz[i]), raw: activeRawArr[i].p.clone(), r: activeRawArr[i].r };
}

// ---------------- keyframes ----------------
interface KF {
  f: number;
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov: number; // vertical fov for 9x16
  track: number; // 0..1 weight of active-object look
  bokeh: number;
}

const d0 = dominoPlacements[0];
const fwd0 = d0.fwd.clone();
const right0 = V(-fwd0.z, 0, fwd0.x).negate(); // camera on the right side of travel
const at = (base: THREE.Vector3, f: number, r: number, u: number) =>
  base.clone().addScaledVector(fwd0, f).addScaledVector(right0, r).add(V(0, u, 0));

const marbleP = (f: number) => marbleAt(f).pos.clone();
const carP = (f: number) => {
  const c = carAt(f);
  return V(c.cx, c.y, LINE_Z);
};
const hc = V(HELIX.cx, 0, HELIX.cz);
const onCircle = (angDeg: number, rad: number, y: number) =>
  V(hc.x + rad * Math.cos((angDeg * Math.PI) / 180), y, hc.z + rad * Math.sin((angDeg * Math.PI) / 180));

const lastBook = books[11];
const bt = (f: number) => bookTop(f);
const KFS: KF[] = [
  { f: 0, pos: at(d0.pos, -1.15, 1.0, 0.4), look: at(d0.pos, -0.12, 0, 0.28), fov: 34, track: 0.75, bokeh: 5 },
  { f: 30, pos: at(d0.pos, -1.2, 1.08, 0.44), look: at(d0.pos, -0.1, 0, 0.27), fov: 34, track: 0.6, bokeh: 5 },
  { f: 50, pos: at(d0.pos, -0.9, 1.4, 0.75), look: at(d0.pos, 1.2, 0, 0.2), fov: 36, track: 0.85, bokeh: 4.5 },
  { f: 92, pos: at(d0.pos, -1.6, 3.2, 4.2), look: at(d0.pos, 5.0, 0, 0), fov: 40, track: 0.6, bokeh: 3 },
  { f: 148, pos: V(1.4, 23, 10), look: V(0.2, 0, 2.4), fov: 46, track: 0.25, bokeh: 1.0 },
  { f: 182, pos: V(0.2, 31.5, 5.6), look: V(-0.1, 0, 1.0), fov: 50, track: 0.0, bokeh: 0.6 },
  { f: 214, pos: V(-0.2, 22, -0.5), look: V(-1.2, 0, -3.2), fov: 46, track: 0.25, bokeh: 1.0 },
  { f: 248, pos: V(4.2, 7.0, -5.0), look: V(0.0, 0.5, -9.6), fov: 40, track: 0.7, bokeh: 2.2 },
  { f: 270, pos: V(4.4, 3.4, -8.2), look: V(0, 1.2, -11.0), fov: 38, track: 0.8, bokeh: 2.6 },
  { f: 300, pos: onCircle(32, 6.0, 3.7), look: V(hc.x, 1.45, hc.z), fov: 38, track: 0.85, bokeh: 2.6 },
  { f: 335, pos: onCircle(8, 6.0, 3.3), look: V(hc.x, 1.3, hc.z), fov: 38, track: 0.85, bokeh: 2.6 },
  { f: 370, pos: onCircle(-14, 5.8, 2.9), look: V(hc.x, 1.1, hc.z), fov: 38, track: 0.85, bokeh: 2.6 },
  { f: 398, pos: V(2.2, 2.4, LINE_Z + 4.6), look: V(0.6, 1.0, LINE_Z), fov: 38, track: 0.85, bokeh: 2.8 },
  { f: 425, pos: carP(425).add(V(-0.6, 0.95, 3.9)), look: carP(425).add(V(0.15, 0.1, 0)), fov: 36, track: 0.85, bokeh: 3 },
  { f: 465, pos: carP(465).add(V(-0.4, 0.9, 3.8)), look: carP(465).add(V(0.2, 0.1, 0)), fov: 36, track: 0.85, bokeh: 3 },
  { f: 505, pos: carP(505).add(V(-0.2, 0.85, 3.8)), look: carP(505).add(V(0.3, 0.1, 0)), fov: 36, track: 0.85, bokeh: 3 },
  { f: 538, pos: V(BOOK_X(0) - 0.7, 0.9, LINE_Z + 4.2), look: V(BOOK_X(0) + 0.3, 0.75, LINE_Z), fov: 38, track: 0.9, bokeh: 3 },
  { f: 575, pos: bt(575).add(V(-0.6, 0.15, 4.2)).setY(0.85), look: bt(575).setY(0.7), fov: 40, track: 0.85, bokeh: 2.6 },
  { f: 615, pos: bt(615).add(V(-0.6, 0.15, 4.2)).setY(0.85), look: bt(615).setY(0.7), fov: 40, track: 0.85, bokeh: 2.6 },
  { f: 655, pos: bt(655).add(V(-0.6, 0.15, 4.2)).setY(0.85), look: bt(655).setY(0.7), fov: 40, track: 0.85, bokeh: 2.6 },
  { f: 684, pos: V(lastBook.pivotX - 2.6, 2.6, LINE_Z + 3.1), look: V(lastBook.pivotX + 1.0, 0.45, LINE_Z), fov: 40, track: 1.0, bokeh: 3 },
  { f: 708, pos: V(TRAP.axisX - 2.0, 1.6, LINE_Z + 1.45), look: V(TRAP.axisX + 0.25, 0.05, LINE_Z), fov: 34, track: 0.9, bokeh: 4 },
  { f: 735, pos: V(ballState(735).x - 1.35, 1.05, LINE_Z + 1.5), look: V(ballState(735).x + 0.4, 0.1, LINE_Z), fov: 34, track: 0.8, bokeh: 3.5 },
  { f: 775, pos: V(ballState(775).x - 1.15, 1.1, LINE_Z + 2.3), look: V(ballState(775).x + 0.6, 0.35, LINE_Z), fov: 34, track: 0.7, bokeh: 3 },
  { f: 812, pos: V(BELL.x - 1.7, 1.3, LINE_Z + 3.3), look: V(BELL.x + 0.05, 1.0, LINE_Z), fov: 34, track: 0.5, bokeh: 3 },
  { f: 900, pos: V(BELL.x - 1.45, 1.32, LINE_Z + 2.95), look: V(BELL.x, 1.1, LINE_Z), fov: 34, track: 0.5, bokeh: 3.2 },
  { f: 1000, pos: V(BELL.x - 1.2, 1.32, LINE_Z + 2.55), look: V(BELL.x, 1.15, LINE_Z), fov: 34, track: 0.5, bokeh: 3.4 },
  { f: 1079, pos: V(BELL.x - 1.1, 1.32, LINE_Z + 2.4), look: V(BELL.x, 1.15, LINE_Z), fov: 34, track: 0.5, bokeh: 3.4 },
];
function BOOK_X(i: number) {
  return books[i].pivotX;
}

const posCurve = new THREE.CatmullRomCurve3(KFS.map((k) => k.pos), false, "centripetal", 0.5);
const lookCurve = new THREE.CatmullRomCurve3(KFS.map((k) => k.look), false, "centripetal", 0.5);
const kfFrames = KFS.map((k) => k.f);
const kfIdx = KFS.map((_, i) => i / (KFS.length - 1));
const uOfFrame = monotoneCubic(kfFrames, kfIdx);
const fovOf = monotoneCubic(kfFrames, KFS.map((k) => k.fov));
const trackOf = monotoneCubic(kfFrames, KFS.map((k) => k.track));
const bokehOf = monotoneCubic(kfFrames, KFS.map((k) => k.bokeh));

export interface CameraState {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov9x16: number;
  focus: THREE.Vector3;
  bokeh: number;
}

// Precompute and lightly smooth so the move has no jerks.
const camRaw = Array.from({ length: TOTAL_FRAMES }, (_, f) => {
  const u = clamp(uOfFrame(f), 0, 1);
  const pos = posCurve.getPoint(u);
  const keyLook = lookCurve.getPoint(u);
  const a = activeObject(f);
  const look = keyLook.clone().lerp(a.p, clamp(trackOf(f), 0, 1));
  return { pos, look };
});
const smoothVec = (arr: THREE.Vector3[], s: number) => {
  const xs = gaussianSmooth(arr.map((v) => v.x), s);
  const ys = gaussianSmooth(arr.map((v) => v.y), s);
  const zs = gaussianSmooth(arr.map((v) => v.z), s);
  return arr.map((_, i) => V(xs[i], ys[i], zs[i]));
};
const camPos = smoothVec(camRaw.map((c) => c.pos), 4);
const camLook = smoothVec(camRaw.map((c) => c.look), 3);

export function cameraAt(frame: number): CameraState {
  const f = clamp(Math.round(frame), 0, TOTAL_FRAMES - 1);
  return {
    pos: camPos[f].clone(),
    look: camLook[f].clone(),
    fov9x16: fovOf(f),
    focus: activeObject(f).raw.clone(),
    bokeh: bokehOf(f),
  };
}

/** Vertical FOV for a given output aspect (w/h). Keeps 9:16 framing vertically; 4:5 gains width. */
export function fovFor(frame: number, aspect: number): number {
  const base = cameraAt(frame).fov9x16;
  if (aspect < 0.6) return base;
  // slightly wider in 4:5 so vertical compositions keep their headroom
  return base * 1.04;
}
export { smoothstep, lerp, STRIKER };
