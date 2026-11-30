import * as THREE from "three";
import {
  cycleStart, simOf, CONTACT_S, entryAt, ramClearance, OBJECTS, sweptX, PLATE_Y, PLATE_W, LIFT_S,
} from "../sim/timeline";
import { clamp } from "../sim/util";

export interface ObjState {
  L: number;
  s: number;
  tau: number;
  visible: boolean;
  base: THREE.Vector3; // world position of the object's base centre
  pitch: number;
  roll: number;
  clear: number; // ram clearance now
  crush: number; // 0..1 how far the ram has crushed it (monotonic during the press)
  squash: number; // current height factor imposed by the ram (<=1)
  lifted: boolean;
  clipX: number; // world x below which residue is wiped (-inf none)
}

export function objState(k: number, frame: number): ObjState {
  const o = OBJECTS[k];
  const L = frame - cycleStart(k);
  const s = simOf(L);
  const tau = s - CONTACT_S;
  const isLast = k === 7;
  const bx = isLast ? -Infinity : sweptX(k, frame);
  const visible = L >= -1 && bx !== Infinity;
  const e = entryAt(k, frame);
  const clear = ramClearance(k, s);
  const minClear = tau < 0 ? o.h : tau < o.crushFrames ? clear : o.crushTo;
  const crush = o.h > o.crushTo ? clamp((o.h - Math.min(minClear, o.h)) / (o.h - o.crushTo), 0, 1) : 0;
  const squash = clamp(Math.min(clear, o.h) / o.h, 0.02, 1);
  return {
    L,
    s,
    tau,
    visible,
    base: new THREE.Vector3(e.x, PLATE_Y + e.y, e.z),
    pitch: e.pitch,
    roll: e.roll,
    clear,
    crush,
    squash,
    lifted: s >= LIFT_S,
    clipX: bx,
  };
}

/** One clipping plane per cycle: keeps x > blade (residue is wiped by the scraper). */
export function clipPlaneFor(k: number) {
  const plane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 1000);
  const update = (clipX: number) => {
    plane.constant = clipX === -Infinity ? 1000 : -clipX;
  };
  return { planes: [plane], update };
}

/** Squash/bulge vertex deformation injected into a physical material. */
export function squashable(mat: THREE.MeshPhysicalMaterial, height: number, bulge: number) {
  const u = { uSquash: { value: 1 }, uH: { value: height }, uBulge: { value: bulge }, uSpread: { value: 1 } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uSquash; uniform float uH; uniform float uBulge; uniform float uSpread;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float yn = clamp(transformed.y / uH, 0.0, 1.0);
        float k = 1.0 - uSquash;
        float bump = 4.0 * yn * (1.0 - yn);
        float sideScale = uSpread * (1.0 + uBulge * k * bump) / pow(max(uSquash, 0.05), 0.42);
        transformed.xz *= mix(1.0, sideScale, smoothstep(0.0, 0.02, k));
        transformed.y *= uSquash;`,
      );
  };
  mat.customProgramCacheKey = () => "squash" + height.toFixed(4) + bulge;
  return u;
}
export { PLATE_W, clamp };
