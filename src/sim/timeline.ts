// Single source of truth for every animation and every sound.
// Units: metres. Frames: 30 fps, 1080 total.
import { FPS, TOTAL_FRAMES, clamp, lerp, smoothstep, smootherstep } from "./util";

// ---------------- Layout ----------------
export const BED_TOP = 0.76;
export const PLATE_T = 0.05;
export const PLATE_Y = BED_TOP + PLATE_T; // anvil plate top surface
export const PLATE_W = 0.52; // x
export const PLATE_D = 0.5; // z
export const RAM_REST = 0.3; // ram bottom clearance above plate at rest
export const RAM = { w: 0.56, h: 0.16, d: 0.42, plateT: 0.022 };
/** Pressing die bolted under the ram (its face plate is what cracks on the diamond). */
export const DIE = { w: 0.17, d: 0.17, h: 0.06, faceT: 0.014 };
export const COLUMN_X = 0.47;
export const SLOT_X0 = PLATE_W / 2 + 0.01; // debris slot in the bed (right side)
export const BLADE = { park: -0.34, end: SLOT_X0 + 0.05, len: 0.5 };
export const CHUTE = { z0: -0.66, z1: -0.27, y0: 0.24, y1: 0.03 }; // relative to PLATE_Y

// ---------------- Objects ----------------
export type ObjKind = "egg" | "duck" | "crayons" | "marble" | "gummy" | "can" | "wood" | "diamond";
export interface ObjSpec {
  kind: ObjKind;
  label: string;
  h: number; // rest height above plate (contact height)
  r: number; // framing radius
  crushTo: number; // ram clearance at max crush
  crushFrames: number; // sim frames from contact to max crush
}
export const OBJECTS: ObjSpec[] = [
  { kind: "egg", label: "Raw egg", h: 0.058, r: 0.036, crushTo: 0.004, crushFrames: 12 },
  { kind: "duck", label: "Rubber duck", h: 0.096, r: 0.062, crushTo: 0.03, crushFrames: 14 },
  { kind: "crayons", label: "Crayon box", h: 0.024, r: 0.058, crushTo: 0.004, crushFrames: 10 },
  { kind: "marble", label: "Glass marble", h: 0.035, r: 0.03, crushTo: 0.003, crushFrames: 9 },
  { kind: "gummy", label: "Gummy bear", h: 0.034, r: 0.03, crushTo: 0.006, crushFrames: 12 },
  { kind: "can", label: "Soda can", h: 0.122, r: 0.066, crushTo: 0.034, crushFrames: 16 },
  { kind: "wood", label: "Wooden block", h: 0.06, r: 0.058, crushTo: 0.012, crushFrames: 12 },
  { kind: "diamond", label: "Diamond", h: 0.0215, r: 0.022, crushTo: 0.0215, crushFrames: 1 },
];

// ---------------- Cycles & 0.5x slow-mo time map ----------------
export const CYCLE = 105; // output frames per crush (3.5 s)
export const FIRST = 6;
export const SLOW_A = 42; // slow-mo window in output-local frames [SLOW_A, SLOW_B)
export const SLOW_B = 72;
export const CONTACT_S = 44; // contact in sim-local frames
export const cycleStart = (k: number) => FIRST + CYCLE * k;

/** output-local -> sim-local */
export function simOf(L: number): number {
  if (L <= SLOW_A) return L;
  if (L <= SLOW_B) return SLOW_A + 0.5 * (L - SLOW_A);
  return SLOW_A + 0.5 * (SLOW_B - SLOW_A) + (L - SLOW_B);
}
/** sim-local -> output-local */
export function outOf(s: number): number {
  const sA = SLOW_A;
  const sB = SLOW_A + 0.5 * (SLOW_B - SLOW_A);
  if (s <= sA) return s;
  if (s <= sB) return SLOW_A + 2 * (s - sA);
  return SLOW_B + (s - sB);
}
export const CONTACT_L = outOf(CONTACT_S); // 46

export interface CycleState {
  k: number;
  spec: ObjSpec;
  L: number; // output-local frame
  s: number; // sim-local frame
  tau: number; // sim frames since contact
  slow: boolean;
}
/** Which object cycle owns this frame (the diamond owns everything after its start). */
export function cycleAt(frame: number): CycleState {
  let k = Math.floor((frame - FIRST) / CYCLE);
  k = clamp(k, 0, 7);
  const L = frame - cycleStart(k);
  const s = simOf(L);
  return { k, spec: OBJECTS[k], L, s, tau: s - CONTACT_S, slow: L >= SLOW_A && L < SLOW_B };
}
/** Local state of a specific cycle k at an absolute frame (may be negative / beyond). */
export function cycleLocal(k: number, frame: number) {
  const L = frame - cycleStart(k);
  const s = simOf(L);
  return { L, s, tau: s - CONTACT_S };
}

// ---------------- Ram ----------------
const DESC_S = 22; // descent start (sim-local)
const LIFT_S = 66;
const LIFT_E = 88; // slow, heavy lift (fast lifts read as cuts)
// diamond: long strain then lift
export const DIA = { crackTau: 62, liftTau: 82, liftEndTau: 104 };

function hermite(p0: number, p1: number, m0: number, m1: number, t: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * m1;
}

/** Ram bottom clearance above the plate for cycle k at sim-local s. */
export function ramClearance(k: number, s: number): number {
  const o = OBJECTS[k];
  const vC = -0.0016; // m per sim frame at contact (slow, heavy)
  if (s < DESC_S) return RAM_REST;
  if (s < CONTACT_S) {
    const D = CONTACT_S - DESC_S;
    const t = (s - DESC_S) / D;
    return hermite(RAM_REST, o.h, 0, vC * D, t);
  }
  const tau = s - CONTACT_S;
  const lifting = o.kind === "diamond" ? [CONTACT_S + DIA.liftTau, CONTACT_S + DIA.liftEndTau] : [LIFT_S, LIFT_E];
  if (s < lifting[0]) {
    if (o.kind === "diamond") return o.h; // cannot crush a diamond
    const u = clamp(tau / o.crushFrames, 0, 1);
    // decelerating crush (resistance builds), starts at contact speed
    const e = 1 - Math.pow(1 - u, 2.2);
    return lerp(o.h, o.crushTo, e);
  }
  const bottom = o.kind === "diamond" ? o.h : o.crushTo;
  const u = (o.kind === "diamond" ? smootherstep : smoothstep)(lifting[0], lifting[1], s);
  return lerp(bottom, RAM_REST, u);
}

/** Absolute ram bottom height at a frame (handles the cycle boundary). */
export function ramBottomY(frame: number): number {
  const c = cycleAt(frame);
  return PLATE_Y + ramClearance(c.k, c.s);
}

/** Pressure 0..1 (drives hum pitch, shake, strain). */
export function pressure(frame: number): number {
  const c = cycleAt(frame);
  if (c.s < DESC_S) return 0;
  if (c.tau < 0) return 0.25 + 0.35 * smoothstep(DESC_S, CONTACT_S, c.s);
  if (c.spec.kind === "diamond") {
    if (c.tau < DIA.liftTau) return clamp(0.6 + 0.4 * (c.tau / DIA.crackTau), 0, 1);
    return 0;
  }
  if (c.s < LIFT_S) return 0.6 + 0.4 * clamp(c.tau / c.spec.crushFrames, 0, 1);
  return 0;
}

// ---------------- Scraper blade ----------------
const SWEEP_A = 92;
const SWEEP_B = 104;
const RET_B = 115;
/** blade x and lift for an absolute frame */
export function bladeAt(frame: number): { x: number; lift: number; active: boolean } {
  // the blade belongs to the previous cycle while returning
  for (let k = 0; k < 7; k++) {
    const L = frame - cycleStart(k);
    if (L >= SWEEP_A && L < SWEEP_B) {
      const u = smootherstep(SWEEP_A, SWEEP_B, L);
      return { x: lerp(BLADE.park, BLADE.end, u), lift: 0, active: true };
    }
    if (L >= SWEEP_B && L < RET_B) {
      const u = smootherstep(SWEEP_B, RET_B, L);
      const lift = 0.07 * Math.sin(Math.PI * u);
      return { x: lerp(BLADE.end, BLADE.park, u), lift: Math.max(lift, u < 0.15 ? 0.07 * (u / 0.15) : lift), active: false };
    }
  }
  return { x: BLADE.park, lift: 0.0, active: false };
}
export const sweepFrame = (k: number) => cycleStart(k) + SWEEP_A;
/** Has the blade passed x (clearing debris) in cycle k by frame? returns blade x if sweeping else +inf/-inf */
export function sweptX(k: number, frame: number): number {
  if (k >= 7) return -Infinity; // the diamond is never swept
  const L = frame - cycleStart(k);
  if (L < SWEEP_A) return -Infinity;
  if (L >= SWEEP_B) return Infinity;
  return lerp(BLADE.park, BLADE.end, smootherstep(SWEEP_A, SWEEP_B, L));
}

// ---------------- Object entry (chute -> plate) ----------------
const SLIDE_E = 10;
const AIR_E = 15;
const SETTLE_E = 26;
export interface Entry {
  x: number;
  y: number; // base height above plate
  z: number;
  pitch: number; // about x
  roll: number; // rolling objects
  landed: boolean;
}
export function entryAt(k: number, frame: number): Entry {
  const L = frame - cycleStart(k);
  const slope = Math.atan2(CHUTE.y0 - CHUTE.y1, CHUTE.z1 - CHUTE.z0);
  if (L <= 0) return { x: 0, y: CHUTE.y0, z: CHUTE.z0, pitch: slope, roll: 0, landed: false };
  if (L < SLIDE_E) {
    const u = (L / SLIDE_E) ** 2; // accelerate down the chute
    const z = lerp(CHUTE.z0, CHUTE.z1, u);
    return { x: 0, y: lerp(CHUTE.y0, CHUTE.y1, u), z, pitch: slope, roll: (z - CHUTE.z0) / 0.03, landed: false };
  }
  if (L < AIR_E) {
    const u = (L - SLIDE_E) / (AIR_E - SLIDE_E);
    const z = lerp(CHUTE.z1, -0.11, u);
    const y = CHUTE.y1 * (1 - u) + 0.022 * Math.sin(Math.PI * u) * (1 - u * 0.3);
    return { x: 0, y: Math.max(0, y), z, pitch: slope * (1 - u), roll: (z - CHUTE.z0) / 0.03, landed: false };
  }
  if (L < SETTLE_E) {
    const u = (L - AIR_E) / (SETTLE_E - AIR_E);
    const e = 1 - Math.pow(1 - u, 2.5);
    const z = lerp(-0.11, 0, e);
    const bounce = 0.006 * Math.abs(Math.sin(u * Math.PI * 2.2)) * (1 - u);
    return { x: 0, y: bounce, z, pitch: 0.12 * Math.sin(u * 9) * (1 - u), roll: (z - CHUTE.z0) / 0.03, landed: true };
  }
  return { x: 0, y: 0, z: 0, pitch: 0, roll: (0 - CHUTE.z0) / 0.03, landed: true };
}
export const landFrame = (k: number) => cycleStart(k) + AIR_E;

// ---------------- Events (one shared array) ----------------
export type EventName =
  | "drop"
  | "land"
  | "descend"
  | "contact"
  | "eggCrack"
  | "eggSquish"
  | "duckSquash"
  | "duckSpring"
  | "crayonSnap"
  | "glassTension"
  | "glassShatter"
  | "gummySquish"
  | "canCrush"
  | "canFizz"
  | "woodSplinter"
  | "diamondContact"
  | "grindStart"
  | "sparks"
  | "metalCrack"
  | "lift"
  | "sweep";
export interface ChainEvent {
  name: EventName;
  frame: number; // integer output frame (sound start, visual anchor)
  k: number;
  slow: boolean; // inside a 0.5x window
}

export const EVENTS: ChainEvent[] = (() => {
  const ev: ChainEvent[] = [];
  const at = (k: number, sLocal: number, name: EventName) => {
    const L = outOf(sLocal);
    const frame = Math.round(cycleStart(k) + L);
    ev.push({ name, frame, k, slow: L >= SLOW_A && L < SLOW_B });
  };
  OBJECTS.forEach((o, k) => {
    ev.push({ name: "drop", frame: cycleStart(k), k, slow: false });
    ev.push({ name: "land", frame: landFrame(k), k, slow: false });
    at(k, DESC_S, "descend");
    at(k, CONTACT_S, "contact");
    switch (o.kind) {
      case "egg":
        at(k, CONTACT_S, "eggCrack");
        at(k, CONTACT_S + 3, "eggSquish");
        break;
      case "duck":
        at(k, CONTACT_S, "duckSquash");
        at(k, LIFT_S + 2, "duckSpring");
        break;
      case "crayons":
        at(k, CONTACT_S, "crayonSnap");
        break;
      case "marble":
        at(k, CONTACT_S, "glassTension");
        at(k, CONTACT_S + 3, "glassShatter");
        break;
      case "gummy":
        at(k, CONTACT_S, "gummySquish");
        break;
      case "can":
        at(k, CONTACT_S, "canCrush");
        at(k, CONTACT_S + 7, "canFizz");
        break;
      case "wood":
        at(k, CONTACT_S, "woodSplinter");
        break;
      case "diamond":
        at(k, CONTACT_S, "diamondContact");
        at(k, CONTACT_S + 6, "grindStart");
        at(k, CONTACT_S + 14, "sparks");
        at(k, CONTACT_S + DIA.crackTau, "metalCrack");
        break;
    }
    at(k, o.kind === "diamond" ? CONTACT_S + DIA.liftTau : LIFT_S, "lift");
    if (k < 7) ev.push({ name: "sweep", frame: sweepFrame(k), k, slow: false });
  });
  return ev.sort((a, b) => a.frame - b.frame);
})();
export const evOf = (name: EventName, k?: number) =>
  EVENTS.filter((e) => e.name === name && (k === undefined || e.k === k));
export const ev1 = (name: EventName, k?: number) => {
  const e = evOf(name, k)[0];
  if (!e) throw new Error("missing event " + name);
  return e;
};
/** Exact (fractional) output frame of a sim-local time in cycle k */
export const frameOfSim = (k: number, s: number) => cycleStart(k) + outOf(s);
export const contactFrame = (k: number) => frameOfSim(k, CONTACT_S);

// Ending
export const HOLD_START = 960;
export const CREDIT_START = 1020;
export { FPS, TOTAL_FRAMES, LIFT_S, LIFT_E, DESC_S };
