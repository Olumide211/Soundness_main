// Builds every sound cue from the ONE shared EVENTS array (same data that
// drives the animation). Pure data so it can be inspected by QA scripts.
import * as THREE from "three";
import { EVENTS, ev, evAll, marbleAt, carAt, ballState, ChainEvent } from "../sim/timeline";
import { cameraAt, fovFor } from "../sim/camera";
import { FPS, TOTAL_FRAMES, clamp, mulberry32, SEED } from "../sim/util";

export interface OneShot {
  kind: "clack" | "thud" | "snap" | "bell";
  file: string;
  from: number; // start frame == event frame
  volume: number;
  rate: number;
  trimBefore?: number;
  fadeOutAt?: number; // frame (absolute) to start fading to silence
  fadeOutEnd?: number;
  count: number;
}
export interface LoopSeg {
  kind: "marble" | "car" | "ball";
  file: string;
  from: number;
  dur: number;
  volume: number;
  rate: number;
  trimBefore: number; // frames into the source
  fadeIn: number;
  fadeOut: number;
}

const rnd = mulberry32(SEED + 101);
const cam = new THREE.PerspectiveCamera(40, 1080 / 1920, 0.03, 140);

function camInfo(frame: number, pos: THREE.Vector3) {
  const c = cameraAt(frame);
  cam.fov = fovFor(frame, 1080 / 1920);
  cam.position.copy(c.pos);
  cam.lookAt(c.look);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  const p = pos.clone().project(cam);
  return { dist: c.pos.distanceTo(pos), x: clamp(p.x, -1, 1) };
}

/** Group impacts that land within 2 frames of each other into one sound. */
function group(events: ChainEvent[]): ChainEvent[][] {
  const sorted = [...events].sort((a, b) => a.frame - b.frame);
  const out: ChainEvent[][] = [];
  for (const e of sorted) {
    const g = out[out.length - 1];
    if (g && e.frame - g[0].frame <= 2) g.push(e);
    else out.push([e]);
  }
  return out;
}

export const oneShots: OneShot[] = [];

// --- dominoes (peg nudge quieter, every impact, lever hit) ---
{
  const peg = ev("pegNudge");
  const dom = [...evAll("dominoImpact"), ev("leverHit")];
  const groups = group(dom);
  const all: { g: ChainEvent[]; peg: boolean }[] = [{ g: [peg], peg: true }, ...groups.map((g) => ({ g, peg: false }))];
  for (const { g, peg: isPeg } of all) {
    const e = g[0];
    const pos = e.pos ?? new THREE.Vector3();
    const ci = camInfo(e.frame, pos);
    const falloff = clamp(Math.pow(3.0 / Math.max(ci.dist, 0.5), 0.5), 0.5, 1.12);
    const pan = clamp(ci.x * 0.55, -0.5, 0.5);
    const panIdx = Math.round((pan + 0.5) * 4);
    const rate = 0.9 + rnd() * 0.22;
    const vary = 0.85 + rnd() * 0.3;
    const multi = g.length > 1 ? 1.18 : 1;
    const base = isPeg ? 0.5 : 1.2;
    oneShots.push({
      kind: "clack",
      file: `sfx/domino-clack-pan${panIdx}.mp3`,
      from: e.frame,
      volume: base * vary * falloff * multi * (e.name === "leverHit" ? 1.1 : 1),
      rate,
      count: g.length,
    });
  }
}

// --- books (car bump, each book impact, last book onto trigger) ---
{
  const bookEvents = [ev("carHitBook"), ...evAll("bookImpact"), ev("bookHitsTrigger")];
  for (const g of group(bookEvents)) {
    const e = g[0];
    const idx = e.name === "carHitBook" ? 0 : (e.index ?? 0) + 1;
    const heavy = clamp(idx / 12, 0, 1);
    const rate = e.name === "carHitBook" ? 1.06 : 1.0 - 0.15 * heavy;
    const vol = e.name === "carHitBook" ? 0.24 : 0.44 + 0.16 * heavy;
    oneShots.push({ kind: "thud", file: "sfx/book-thud.mp3", from: e.frame, volume: vol, rate, count: g.length });
  }
}

// --- mousetrap (onset in the clip is ~1.6 frames in: trim 1 frame) ---
oneShots.push({ kind: "snap", file: "sfx/mousetrap-snap.mp3", from: ev("mousetrapSnap").frame, volume: 0.74, rate: 1, trimBefore: 1, count: 1 });

// --- bell: loudest, full length, faded to silence by frame 1079 ---
oneShots.push({
  kind: "bell",
  file: "sfx/bell-ding.mp3",
  from: ev("ballHitsBell").frame,
  volume: 1.1,
  rate: 1,
  fadeOutAt: 985,
  fadeOutEnd: TOTAL_FRAMES - 1,
  count: 1,
});

// --- rolling loops: stepwise rate/volume following speed, crossfaded ---
const SEG = 8;
const XF = 4;
// steady regions of the marble-roll recording (seconds), avoiding a click near 1.0s
const MARBLE_WINDOWS = [1.3, 1.75, 3.05, 3.5, 4.0, 5.05, 5.5, 7.05];
const CAR_WINDOWS = [0.05, 0.5, 0.95, 1.4, 1.85, 2.3];

function buildLoop(
  kind: LoopSeg["kind"],
  file: string,
  start: number,
  end: number,
  speedAt: (f: number) => number,
  rateOf: (v: number) => number,
  volOf: (v: number) => number,
  windows: number[],
  firstFade: number,
  lastFade: number,
): LoopSeg[] {
  const segs: LoopSeg[] = [];
  let k = 0;
  for (let f = start; f < end; f += SEG) {
    const segEnd = Math.min(end, f + SEG);
    const mid = (f + segEnd) / 2;
    const v = speedAt(mid);
    const isFirst = f === start;
    const isLast = segEnd >= end;
    segs.push({
      kind,
      file,
      from: f,
      dur: segEnd - f + (isLast ? lastFade : XF),
      volume: volOf(v),
      rate: rateOf(v),
      trimBefore: Math.round(windows[k % windows.length] * FPS),
      fadeIn: isFirst ? firstFade : XF,
      fadeOut: isLast ? lastFade : XF,
    });
    k++;
  }
  return segs;
}

const mStart = ev("marbleStart").frame;
const mHit = ev("marbleHitCar").frame;
const cHit = ev("carHitBook").frame;
const bStart = ev("ballLaunch").frame;
const bHit = ev("ballHitsStriker").frame;

export const loopSegs: LoopSeg[] = [
  ...buildLoop(
    "marble",
    "sfx/marble-roll.mp3",
    mStart,
    mHit,
    (f) => marbleAt(f).speed,
    (v) => clamp(0.82 + 0.075 * v, 0.8, 1.32),
    (v) => clamp(0.55 + 0.18 * v, 0.55, 1.6),
    MARBLE_WINDOWS,
    6,
    5,
  ),
  ...buildLoop(
    "car",
    "sfx/toy-car-roll.mp3",
    mHit,
    cHit,
    (f) => carAt(f).speed,
    (v) => clamp(0.78 + 0.2 * v, 0.8, 1.3),
    (v) => clamp(0.35 + 0.18 * v, 0.35, 0.75),
    CAR_WINDOWS,
    3,
    6,
  ),
  ...buildLoop(
    "ball",
    "sfx/marble-roll.mp3",
    bStart,
    bHit,
    (f) => ballState(f).speed,
    (v) => clamp(0.66 + 0.06 * v, 0.66, 0.76),
    (v) => clamp(0.55 + 0.45 * v, 0.55, 1.3),
    MARBLE_WINDOWS,
    3,
    3,
  ),
];

export const ROOM_TONE = { file: "sfx/room-tone.mp3", volume: 7.5, fade: 10 };
export { EVENTS };
