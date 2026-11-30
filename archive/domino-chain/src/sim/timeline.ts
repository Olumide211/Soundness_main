// Single source of truth: every animation and every sound reads from here.
import * as THREE from "three";
import {
  dominoSim, dominoPlacements, IDX, LEVER, leverBetaF, DOM_T, PEG_FRAME, N_DOMINOES, minTopple,
} from "./dominoes";
import { simulateChain, TItem, TResult } from "./toppler";
import { FPS, TOTAL_FRAMES, clamp, mulberry32, SEED, smoothstep, lerp } from "./util";

// ---------------------------------------------------------------------------
// Static layout
// ---------------------------------------------------------------------------
const lastDom = dominoPlacements[IDX.last];
export const LEVER_BASE_Z = lastDom.pos.z - DOM_T / 2; // last domino pivot edge (forward = -z)
export const leverWorld = (f: number, y: number) => new THREE.Vector3(0, y, LEVER_BASE_Z - f);
const leverDirLen = Math.hypot(LEVER.pivotF - LEVER.nearF, LEVER.pivotY - LEVER.nearY);
export const LEVER_DIR = {
  f: (LEVER.pivotF - LEVER.nearF) / leverDirLen,
  y: (LEVER.pivotY - LEVER.nearY) / leverDirLen,
  nearLen: leverDirLen,
};
const farRelF = LEVER_DIR.f * LEVER.farLen;
const farRelY = LEVER_DIR.y * LEVER.farLen;
export const LEVER_FAR_F0 = LEVER.pivotF + farRelF;
export const LEVER_FAR_Y0 = LEVER.pivotY + farRelY;

export const HELIX = {
  R: 1.0,
  cx: 0,
  cz: LEVER_BASE_Z - LEVER_FAR_F0 - 1.0,
  top: 1.7,
  bottom: 0.95,
  loops: 3,
};
export const LINE_Z = HELIX.cz + HELIX.R; // the machine line (+x) after the helix
export const HELIX_LEN = HELIX.loops * Math.hypot(2 * Math.PI * HELIX.R, (HELIX.top - HELIX.bottom) / HELIX.loops);
export const MARBLE_R = 0.08;
export const LEADIN = 0.32;
export const RAMP_LEN = 1.42; // exit ramp from helix bottom to car platform
export const PLATFORM = { x0: RAMP_LEN, x1: 2.6, y: 1.0 };
export const SLOPE = { x0: 2.6, x1: 5.0, y0: 1.0, y1: 0.65 };
export const PLANK = { x0: 5.0, x1: 8.1, y: 0.65 };
export const BOOK_START_X = 8.15;

/** Track surface along the marble path parameter s (s=0 at the gate). */
export function trackPoint(s: number): { p: THREE.Vector3; t: THREE.Vector3 } {
  if (s < 0) {
    return { p: new THREE.Vector3(s, HELIX.top, LINE_Z), t: new THREE.Vector3(1, 0, 0) };
  }
  if (s <= HELIX_LEN) {
    const u = s / HELIX_LEN;
    const psi = Math.PI / 2 - u * HELIX.loops * 2 * Math.PI;
    const y = HELIX.top - (HELIX.top - HELIX.bottom) * u;
    const p = new THREE.Vector3(HELIX.cx + HELIX.R * Math.cos(psi), y, HELIX.cz + HELIX.R * Math.sin(psi));
    const dy = -(HELIX.top - HELIX.bottom) / HELIX_LEN;
    const t = new THREE.Vector3(Math.sin(psi), 0, -Math.cos(psi)).multiplyScalar(Math.sqrt(1 - dy * dy));
    t.y = dy;
    return { p, t: t.normalize() };
  }
  const x = s - HELIX_LEN;
  return { p: new THREE.Vector3(x, rampY(x), LINE_Z), t: new THREE.Vector3(1, 0, 0) };
}
export function rampY(x: number): number {
  if (x <= 0) return HELIX.bottom;
  if (x >= RAMP_LEN) return PLATFORM.y;
  // gentle concave rise onto the platform
  const u = x / RAMP_LEN;
  return HELIX.bottom + (PLATFORM.y - HELIX.bottom) * u * u;
}

/** Car support surface height along x (platform, slope, plank), with filleted corners. */
export function carSurfaceY(x: number): number {
  const raw = (xx: number) => {
    if (xx <= SLOPE.x0) return PLATFORM.y;
    if (xx >= SLOPE.x1) return PLANK.y;
    return lerp(SLOPE.y0, SLOPE.y1, (xx - SLOPE.x0) / (SLOPE.x1 - SLOPE.x0));
  };
  // smooth with a small box filter to round the kinks
  const r = 0.12;
  let s = 0;
  const K = 8;
  for (let k = -K; k <= K; k++) s += raw(x + (k / K) * r);
  return s / (2 * K + 1);
}

// ---------------------------------------------------------------------------
// Events container
// ---------------------------------------------------------------------------
export interface ImpactEvent {
  frame: number; // integer frame for sound + reference
  t: number; // exact frame (fractional) for physics
  index: number;
  pos: THREE.Vector3;
  strength: number;
}

// ---------------------------------------------------------------------------
// Dominoes + lever
// ---------------------------------------------------------------------------
const dominoImpacts: ImpactEvent[] = dominoSim.impacts.map((im) => {
  const a = dominoPlacements[im.from];
  const b = dominoPlacements[im.to[0]];
  const pos = a.pos.clone().lerp(b.pos, 0.5);
  pos.y = 0.3;
  return { frame: Math.round(im.t * FPS), t: im.t * FPS, index: im.from, pos, strength: im.to.length > 1 ? 1.15 : 1 };
});
const leverHitT = dominoSim.preContact * FPS;
dominoImpacts.push({
  frame: Math.round(leverHitT),
  t: leverHitT,
  index: IDX.last,
  pos: leverWorld(LEVER.nearF, LEVER.nearY),
  strength: 1.1,
});

export function leverLift(beta: number): number {
  const y = farRelF * Math.sin(beta) + farRelY * Math.cos(beta);
  return y - farRelY;
}

// marble release: when the gate has lifted enough for the marble to pass
let marbleStartT = leverHitT;
for (let f = Math.floor(leverHitT); f < leverHitT + 40; f += 0.05) {
  if (leverLift(leverBetaF(f)) >= 0.155) {
    marbleStartT = f;
    break;
  }
}

// ---------------------------------------------------------------------------
// Marble: spiral (3 loops), exit ramp, tap the car
// ---------------------------------------------------------------------------
const MARBLE_REST_S = -(MARBLE_R + 0.016);
const CAR_LEN = 0.78;
export const CAR = {
  len: CAR_LEN,
  width: 0.34,
  wheelR: 0.062,
  wheelBase: 0.47,
  startCx: PLATFORM.x0 + 0.17 + CAR_LEN / 2,
};
const marbleTapS = HELIX_LEN + (CAR.startCx - CAR_LEN / 2) - MARBLE_R - 0.004;

interface MarbleFrame {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  speed: number;
}

const VMAX = 6.5;
const TAU_C = 1.6;
const marbleFrames: MarbleFrame[] = [];
let marbleExitT = 0;
let marbleHitCarT = 0;
let marbleTapSpeed = 0;
{
  const dt = 1 / (FPS * 20);
  let s = MARBLE_REST_S;
  let v = 0;
  let tau = 0;
  let phase: "wait" | "spiral" | "ramp" | "back" | "rest" = "wait";
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  let backT = 0;
  let hitS = 0;
  for (let f = 0; f < TOTAL_FRAMES; f++) {
    for (let k = 0; k < 20; k++) {
      const tf = f + k / 20; // time in frames
      if (phase === "wait" && tf >= marbleStartT) {
        phase = "spiral";
        tau = 0;
      }
      if (phase === "spiral") {
        tau += dt;
        v = VMAX * (1 - Math.exp(-tau / TAU_C));
        if (s >= HELIX_LEN) {
          phase = "ramp";
          marbleExitT = tf;
        }
      } else if (phase === "ramp") {
        // climbs the gentle kicker onto the platform: decelerates
        const x = s - HELIX_LEN;
        const decel = 7.2 + 4.0 * (x / RAMP_LEN);
        v = Math.max(1.4, v - decel * dt);
        if (s >= marbleTapS) {
          marbleHitCarT = tf;
          marbleTapSpeed = v;
          phase = "back";
          v = -0.28 * v;
          hitS = s;
          backT = 0;
        }
      } else if (phase === "back") {
        backT += dt;
        // settles into the shallow catch groove just behind the impact point
        const target = hitS - 0.07;
        const k2 = 60;
        const c = 9;
        const a = -k2 * (s - target) - c * v;
        v += a * dt;
        if (backT > 2.5) phase = "rest";
      } else if (phase === "rest") {
        v = 0;
      }
      const prevS = s;
      s += v * dt;
      const tp = trackPoint(s);
      const dir = tp.t.clone();
      const ds = s - prevS;
      if (Math.abs(ds) > 1e-9) {
        const axis = new THREE.Vector3().crossVectors(up, dir).normalize();
        const dq = new THREE.Quaternion().setFromAxisAngle(axis, ds / MARBLE_R);
        q.premultiply(dq);
      }
    }
    const tp = trackPoint(s);
    marbleFrames.push({
      pos: tp.p.clone().add(new THREE.Vector3(0, MARBLE_R + 0.002, 0)),
      quat: q.clone(),
      speed: Math.abs(v),
    });
  }
}

// ---------------------------------------------------------------------------
// Car: tapped by marble, rolls down the slope, along the plank, hits book 1
// ---------------------------------------------------------------------------
interface CarFrame {
  cx: number;
  y: number;
  pitch: number;
  wheelAngle: number;
  speed: number;
}
const CAR_V0 = 0.85;
const CAR_HIT_TARGET = 540;
const CAR_HIT_CX = BOOK_START_X - CAR_LEN / 2 - 0.004;

function runCar(kSlope: number, record: boolean): { hitT: number; frames: CarFrame[]; hitV: number } {
  const frames: CarFrame[] = [];
  const sub = 20;
  const dt = 1 / (FPS * sub);
  let cx = CAR.startCx;
  let v = 0;
  let started = false;
  let hit = false;
  let hitT = Infinity;
  let hitV = 0;
  let wheel = 0;
  for (let f = 0; f < TOTAL_FRAMES; f++) {
    for (let k = 0; k < sub; k++) {
      const tf = f + k / sub;
      if (!started && tf >= marbleHitCarT) {
        started = true;
        v = CAR_V0;
      }
      if (started) {
        const xr = cx - CAR.wheelBase / 2;
        const xf = cx + CAR.wheelBase / 2;
        const slope = Math.atan2(carSurfaceY(xr) - carSurfaceY(xf), CAR.wheelBase);
        const a = kSlope * Math.sin(slope) - 0.11 * Math.sign(v);
        if (!hit) {
          v += a * dt;
          v = Math.max(v, 0.05);
          if (cx >= CAR_HIT_CX) {
            hit = true;
            hitT = tf;
            hitV = v;
            v = -0.18 * v;
          }
        } else {
          // rebound, rolling friction brings it to rest
          const dec = 0.9;
          if (v < 0) v = Math.min(0, v + dec * dt);
          else v = 0;
        }
        cx += v * dt;
        wheel += (v * dt) / CAR.wheelR;
      }
    }
    if (record) {
      const xr = cx - CAR.wheelBase / 2;
      const xf = cx + CAR.wheelBase / 2;
      const yr = carSurfaceY(xr);
      const yf = carSurfaceY(xf);
      frames.push({ cx, y: (yr + yf) / 2, pitch: Math.atan2(yf - yr, CAR.wheelBase), wheelAngle: wheel, speed: Math.abs(v) });
    }
  }
  return { hitT, frames, hitV };
}
let kSlope = 10;
{
  let lo = 0.5;
  let hi = 200;
  for (let it = 0; it < 50; it++) {
    const mid = Math.sqrt(lo * hi);
    const r = runCar(mid, false);
    if (r.hitT > CAR_HIT_TARGET) lo = mid;
    else hi = mid;
    kSlope = mid;
  }
}
const carRun = runCar(kSlope, true);
const carFrames = carRun.frames;
const carHitBookT = carRun.hitT;

// ---------------------------------------------------------------------------
// Books: 12 standing hardcovers, toppled like big dominoes
// ---------------------------------------------------------------------------
export interface BookSpec {
  H: number;
  T: number;
  D: number;
  pivotX: number; // front-bottom edge x
  color: string;
  bandColor: string;
}
const BOOK_COLORS = [
  "#7a1f24", "#1f3a5c", "#2f5a3a", "#b0862a", "#3c3c44", "#1d5b63",
  "#5a2a4a", "#8c3b1e", "#24324f", "#4b5a2a", "#6b1a1a", "#2a2a30",
];
export const PADDLE_TOP_Y = 0.118;
export const books: BookSpec[] = (() => {
  const rnd = mulberry32(SEED + 7);
  const out: BookSpec[] = [];
  let x = BOOK_START_X;
  for (let i = 0; i < 12; i++) {
    const u = i / 11;
    const H = 1.22 + 0.32 * u + (rnd() - 0.5) * 0.05;
    const T = 0.2 + 0.2 * u + (rnd() - 0.5) * 0.03;
    const D = 0.86 + 0.16 * u + (rnd() - 0.5) * 0.04;
    if (i > 0) x += 0.56 * out[i - 1].H; // gap from previous pivot to this back face
    const pivotX = x + T;
    out.push({ H, T, D, pivotX, color: BOOK_COLORS[i], bandColor: "#c8a24a" });
    x = pivotX;
  }
  return out;
})();
const lastBook = books[11];
const BOOK_TERMINAL = Math.acos(PADDLE_TOP_Y / lastBook.H);
const bookItems: TItem[] = books.map((b, i) => ({
  H: b.H,
  T: b.T,
  next: i < 11 ? [i + 1] : [],
  gap: i < 11 ? books[i + 1].pivotX - books[i + 1].T - b.pivotX : 0,
  transfer: 0.07 * Math.sqrt(b.T / (books[Math.min(11, i + 1)].T)),
  terminal: i === 11 ? { angle: BOOK_TERMINAL, restitution: 0.18 } : undefined,
}));
const BOOK_LAND_TARGET = 700.2;
function runBooks(g: number): TResult {
  // car impulse: angular velocity from the bumper hit high on the cover
  const b0 = books[0];
  const hitH = PLANK.y + 0.1;
  const omega0 = Math.max(
    ((carRun.hitV * 1.25 * hitH) / ((b0.H * b0.H + b0.T * b0.T) / 3)) * 0.12,
    1.3 * minTopple(b0.H, b0.T, g),
  );
  return simulateChain(bookItems, {
    g,
    firstIndex: 0,
    startTime: carHitBookT / FPS,
    startOmega: omega0,
    endTime: 34,
    nFrames: TOTAL_FRAMES,
  });
}
let bookG = 20;
let bookSim: TResult = runBooks(bookG);
{
  let lo = 1;
  let hi = 600;
  for (let it = 0; it < 45; it++) {
    const g = Math.sqrt(lo * hi);
    const r = runBooks(g);
    const f = r.terminalLand * FPS;
    if (f > BOOK_LAND_TARGET) lo = g;
    else hi = g;
    bookG = g;
    bookSim = r;
  }
}
const bookImpacts: ImpactEvent[] = bookSim.impacts.map((im) => ({
  frame: Math.round(im.t * FPS),
  t: im.t * FPS,
  index: im.from,
  pos: new THREE.Vector3(books[im.from].pivotX + 0.4, 1.0, LINE_Z),
  strength: books[im.from].T / 0.4,
}));
const bookLandT = bookSim.terminalLand * FPS;
const bookLandX = lastBook.pivotX + lastBook.H * Math.sin(BOOK_TERMINAL);
bookImpacts.push({
  frame: Math.round(bookLandT),
  t: bookLandT,
  index: 11,
  pos: new THREE.Vector3(bookLandX, 0.2, LINE_Z),
  strength: 1,
});

// ---------------------------------------------------------------------------
// Mousetrap
// ---------------------------------------------------------------------------
export const TRAP = (() => {
  const paddleTip = bookLandX - 0.08;
  const x0 = paddleTip + 0.36; // base start (-x end)
  return {
    x0,
    len: 1.0,
    width: 0.46,
    thick: 0.06,
    axisX: x0 + 0.5,
    axisY: 0.075,
    barR: 0.4,
    flickLen: 0.55,
    flickBend: 0.05,
    paddleTip,
    pedalX: x0 + 0.3,
  };
})();
const snapStartT = bookLandT; // book hits the trigger paddle -> catch releases
const mousetrapSnapFrame = Math.round(snapStartT + 3.5);
const SNAP_DUR = mousetrapSnapFrame - snapStartT;

/** Bar angle: 0 = set (lying towards -x), PI = sprung (lying towards +x). */
export function barAngle(frame: number): number {
  if (frame <= snapStartT) return 0;
  const u = (frame - snapStartT) / SNAP_DUR;
  if (u <= 1) return Math.PI * u * u; // spring-accelerated sweep
  // slight recoil bounce after slamming down
  const t = (frame - mousetrapSnapFrame) / FPS;
  return Math.PI - 0.32 * Math.abs(Math.sin(t * 9.5 * Math.PI)) * Math.exp(-t * 11);
}
export function catchAngle(frame: number): number {
  // catch arm swings back as the pedal tips (starts on paddle hit)
  return 0.9 * smoothstep(snapStartT - 0.5, snapStartT + 1.5, frame);
}
export function pedalTilt(frame: number): number {
  return 0.045 * smoothstep(snapStartT - 0.6, snapStartT + 0.8, frame);
}
// trap jump/recoil (whole trap kicks slightly on snap)
export function trapJump(frame: number): { y: number; x: number; rot: number } {
  const t = (frame - mousetrapSnapFrame) / FPS;
  if (t < 0) return { y: 0, x: 0, rot: 0 };
  const e = Math.exp(-t * 9);
  return {
    y: Math.max(0, Math.sin(t * 22) * 0.025 * e),
    x: -0.012 * (1 - Math.exp(-t * 20)),
    rot: Math.sin(t * 25) * 0.035 * e,
  };
}

// ---------------------------------------------------------------------------
// Wooden ball -> bell striker -> bell
// ---------------------------------------------------------------------------
export const BALL_R = 0.1;
export const BELL_FRAME = 810;
const BALL_HIT_TARGET = 805.4;
const ballX0 = TRAP.axisX + 0.672;
const BALL_TRAVEL = 3.6;
export const STRIKER = {
  rodX: ballX0 + BALL_TRAVEL + BALL_R + 0.03,
  pivotY: 1.58,
  hammerY: 1.07,
  paddleBottom: 0.04,
  paddleTop: 0.19,
};
export const BELL = {
  x: STRIKER.rodX + 0.376,
  z: LINE_Z,
  hangY: 1.56,
  lipR: 0.3,
  height: 0.5,
};
const GAMMA_HIT = 0.03 / (STRIKER.pivotY - STRIKER.hammerY);
const ballLaunchT = mousetrapSnapFrame - 0.15;
const ballT = (BALL_HIT_TARGET - ballLaunchT) / FPS;
const BALL_DECEL = 0.32;
const ballV0 = BALL_TRAVEL / ballT + 0.5 * BALL_DECEL * ballT;
const ballVHit = ballV0 - BALL_DECEL * ballT;

export const BALL_X0 = ballX0;
export function ballState(frame: number): { x: number; roll: number; speed: number } {
  if (frame <= ballLaunchT) return { x: ballX0, roll: 0, speed: 0 };
  const t = (frame - ballLaunchT) / FPS;
  if (frame <= BALL_HIT_TARGET) {
    const x = ballX0 + ballV0 * t - 0.5 * BALL_DECEL * t * t;
    return { x, roll: (x - ballX0) / BALL_R, speed: ballV0 - BALL_DECEL * t };
  }
  // bounce back off the striker paddle and settle
  const xh = ballX0 + BALL_TRAVEL;
  const tb = (frame - BALL_HIT_TARGET) / FPS;
  const back = 0.09 * (1 - Math.exp(-tb * 3.2));
  const x = xh - back;
  return { x, roll: (x - ballX0) / BALL_R, speed: 0.29 * Math.exp(-tb * 3.2) };
}
export function strikerAngle(frame: number): number {
  if (frame <= BALL_HIT_TARGET) return 0;
  if (frame <= BELL_FRAME) return (GAMMA_HIT * (frame - BALL_HIT_TARGET)) / (BELL_FRAME - BALL_HIT_TARGET);
  const t = (frame - BELL_FRAME) / FPS;
  return GAMMA_HIT * Math.exp(-t / 0.35) * Math.cos((2 * Math.PI * t) / 1.15);
}
export function bellSwing(frame: number): number {
  if (frame <= BELL_FRAME) return 0;
  const t = (frame - BELL_FRAME) / FPS;
  return 0.11 * Math.exp(-t / 1.3) * Math.sin((2 * Math.PI * t) / 0.95);
}
export function bellShimmer(frame: number): number {
  if (frame < BELL_FRAME) return 0;
  const t = (frame - BELL_FRAME) / FPS;
  return Math.exp(-t / 0.9) * (0.85 + 0.15 * Math.cos(t * 26));
}

// ---------------------------------------------------------------------------
// EVENTS — the one shared array of frame numbers (animation + sound)
// ---------------------------------------------------------------------------
export type EventName =
  | "pegNudge"
  | "dominoImpact"
  | "leverHit"
  | "marbleStart"
  | "marbleExitSpiral"
  | "marbleHitCar"
  | "carHitBook"
  | "bookImpact"
  | "bookHitsTrigger"
  | "mousetrapSnap"
  | "ballLaunch"
  | "ballHitsStriker"
  | "ballHitsBell";

export interface ChainEvent {
  name: EventName;
  frame: number;
  t: number;
  pos?: THREE.Vector3;
  strength?: number;
  index?: number;
}

const firstDom = dominoPlacements[0];
export const EVENTS: ChainEvent[] = (
  [
  { name: "pegNudge", frame: PEG_FRAME, t: PEG_FRAME, pos: firstDom.pos.clone().setY(0.38), strength: 0.45 },
  ...dominoImpacts.slice(0, -1).map((e) => ({ name: "dominoImpact" as const, frame: e.frame, t: e.t, pos: e.pos, strength: e.strength, index: e.index })),
  { name: "leverHit", frame: Math.round(leverHitT), t: leverHitT, pos: leverWorld(LEVER.nearF, LEVER.nearY), strength: 1.1 },
  { name: "marbleStart", frame: Math.round(marbleStartT), t: marbleStartT },
  { name: "marbleExitSpiral", frame: Math.round(marbleExitT), t: marbleExitT },
  { name: "marbleHitCar", frame: Math.round(marbleHitCarT), t: marbleHitCarT },
  { name: "carHitBook", frame: Math.round(carHitBookT), t: carHitBookT, pos: new THREE.Vector3(BOOK_START_X, 0.75, LINE_Z), strength: 0.55 },
  ...bookImpacts.slice(0, -1).map((e) => ({ name: "bookImpact" as const, frame: e.frame, t: e.t, pos: e.pos, strength: e.strength, index: e.index })),
  { name: "bookHitsTrigger", frame: Math.round(bookLandT), t: bookLandT, pos: new THREE.Vector3(bookLandX, 0.2, LINE_Z), strength: 1 },
  { name: "mousetrapSnap", frame: mousetrapSnapFrame, t: mousetrapSnapFrame },
  { name: "ballLaunch", frame: Math.round(ballLaunchT), t: ballLaunchT },
  { name: "ballHitsStriker", frame: Math.round(BALL_HIT_TARGET), t: BALL_HIT_TARGET },
  { name: "ballHitsBell", frame: BELL_FRAME, t: BELL_FRAME },
  ] as ChainEvent[]
).sort((a, b) => a.t - b.t);

export const ev = (name: EventName): ChainEvent => {
  const e = EVENTS.find((x) => x.name === name);
  if (!e) throw new Error("missing event " + name);
  return e;
};
export const evAll = (name: EventName) => EVENTS.filter((x) => x.name === name);

// ---------------------------------------------------------------------------
// Per-frame accessors
// ---------------------------------------------------------------------------
const fi = (frame: number) => clamp(Math.round(frame), 0, TOTAL_FRAMES - 1);
export const dominoAngle = (i: number, frame: number) => dominoSim.angles[i][fi(frame)];
export const bookAngle = (i: number, frame: number) => bookSim.angles[i][fi(frame)];
export const bookStartFrame = (i: number) => bookSim.start[i] * FPS;
export const dominoStartFrame = (i: number) => dominoSim.start[i] * FPS;
export const marbleAt = (frame: number) => marbleFrames[fi(frame)];
export const carAt = (frame: number) => carFrames[fi(frame)];
export { leverBetaF, dominoPlacements, IDX, N_DOMINOES };

export const DEBUG = {
  dominoG: dominoSim.g,
  bookG,
  kSlope,
  marbleTapSpeed,
  carHitV: carRun.hitV,
  ballV0,
  ballVHit,
  snapDur: SNAP_DUR,
  marbleExitT,
  bookLandX,
};

/** Wave-front helpers for the camera / audio. */
export function dominoFront(frame: number): THREE.Vector3 {
  // continuous wave-front position: the most recently started domino, blended
  // towards the one it is about to hit
  let best = 0;
  for (let i = 0; i < N_DOMINOES; i++) if (dominoSim.start[i] * FPS <= frame) best = Math.max(best, i);
  const posOf = (i: number) => {
    const p = dominoPlacements[i].pos.clone();
    if (i >= IDX.L0 && i <= IDX.Rlast) {
      const other = i <= IDX.Llast ? i + 27 : i - 27;
      p.lerp(dominoPlacements[other].pos, 0.5);
    }
    return p;
  };
  const p = posOf(best);
  const st = dominoSim.start[best] * FPS;
  const ct = dominoSim.contact[best] * FPS;
  if (Number.isFinite(ct) && ct > st) {
    const nx = best === IDX.split ? IDX.L0 : best === IDX.Llast || best === IDX.Rlast ? IDX.M0 : best + 1;
    if (nx < N_DOMINOES) p.lerp(posOf(nx), clamp((frame - st) / (ct - st), 0, 1));
  }
  return p;
}
export function bookFront(frame: number): number {
  let best = 0;
  for (let i = 0; i < 12; i++) if (bookSim.start[i] * FPS <= frame) best = i;
  return books[best].pivotX;
}
