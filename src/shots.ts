import * as THREE from 'three';
import {lookQuat, sph, spline, smooth, smoother, lerp, clamp01, H, W} from './timeline';
import type {AstroState} from './astronaut';
import {NSEG, SEG} from './rig';

export type View = {
  rect: {x: number; y: number; w: number; h: number};
  camPos: THREE.Vector3;
  quat: THREE.Quaternion;
  fov: number;
  camVel: THREE.Vector3;
  diskTime: number;
  spp: number;
  rCap: number;
  exposure: number;
  bloom: number;
  vignette: number;
  grain: number;
  fade: number;
  redTint: number;
  starGain: number;
  mwGain: number;
  galGain: number;
  galDir: THREE.Vector3;
  diskGain: number;
  stream?: {a: THREE.Vector3; b: THREE.Vector3; width: number; intensity: number; T: number};
  crack?: {grow: number; frost: number};
  astro?: AstroState;
};

export type Shot = {views: View[]; black: boolean; divider: boolean};

export const SPP = 6;
const UP = new THREE.Vector3(0, 1, 0);
// a distant galaxy placed almost exactly behind the hole as seen from the opening camera -> Einstein ring
const GAL_DIR = sph(1, -21.5, 181.5).normalize();
// disk texture runs on a slowed clock so the turbulence drifts rather than whirls
const diskClock = (t: number) => 30 + t * 4.0;

function base(): Omit<View, 'camPos' | 'quat'> {
  return {
    rect: {x: 0, y: 0, w: W, h: H},
    fov: 40,
    camVel: new THREE.Vector3(),
    diskTime: 0,
    spp: SPP,
    rCap: 1.45,
    exposure: 1,
    bloom: 0.09,
    vignette: 0.55,
    grain: 0.022,
    fade: 1,
    redTint: 0,
    starGain: 1,
    mwGain: 0.035,
    galGain: 1.2,
    galDir: GAL_DIR,
    diskGain: 0.24,
  };
}

/** Key light: the brightest (Doppler-boosted, approaching) inner disk region as seen from P. */
function diskKey(P: THREE.Vector3) {
  let best = new THREE.Vector3(), bs = -1e9;
  for (let i = 0; i < 64; i++) {
    const ph = (i / 64) * Math.PI * 2;
    const Q = new THREE.Vector3(4.5 * Math.cos(ph), 0, 4.5 * Math.sin(ph));
    const vel = new THREE.Vector3(Math.sin(ph), 0, -Math.cos(ph));
    const to = P.clone().sub(Q).normalize();
    const sc = vel.dot(to);
    if (sc > bs) { bs = sc; best = Q; }
  }
  return best.clone().sub(P).normalize();
}

function tears(f: (seg: number) => number) {
  const a: number[] = [];
  for (let i = 0; i < NSEG; i++) a.push(f(i));
  return a;
}

function intactAstro(over: Partial<AstroState>): AstroState {
  return {
    pos: new THREE.Vector3(), quat: new THREE.Quaternion(), axisWorld: new THREE.Vector3(0, -1, 0),
    stretch: 1, nonlin: 0, sep: 0, align: 0, tear: new Array(NSEG).fill(0), strain: 0, blood: 0, heat: 0,
    crack: 0, shatter: -1, time: 0, gore: 0, keyDir: new THREE.Vector3(0, 0, -1), keyColor: new THREE.Color(1, 0.9, 0.78),
    keyIntensity: 2, envIntensity: 1, scale: 1, fill: 0.12,
    ...over,
  };
}

// ---------------------------------------------------------------- 0-12 s: wide + swing
function wideShot(t: number): View {
  const r = spline([[0, 72], [6, 48], [12, 26]], t);
  const el = spline([[0, 23], [6, 18.5], [12, 4.2]], t);
  const az = spline([[0, 0], [6, 5], [12, 38]], t);
  const p = sph(r, el, az);
  const toBH = p.clone().negate().normalize();
  const right = new THREE.Vector3().crossVectors(toBH, UP).normalize();
  const up = new THREE.Vector3().crossVectors(right, toBH).normalize();
  // aim slightly below the hole early (hole sits high in the frame), centre it during the swing
  const aimY = spline([[0, -0.07], [6, -0.06], [12, -0.03]], t);
  const look = toBH.clone().addScaledVector(up, aimY).normalize();
  const roll = spline([[0, -2], [6, -1], [12, 3]], t);
  const quat = lookQuat(look, up, roll);

  // astronaut: tens of metres in front of the camera, drifting away towards the hole
  const D = spline([[0, 15], [6, 21], [12, 24]], t);
  const X = spline([[0, -1.05], [6, -0.75], [12, 0.55]], t);
  const Y = spline([[0, -1.55], [6, -1.7], [12, -1.15]], t);
  const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
  const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
  const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
  const pos = camFwd.clone().multiplyScalar(D).addScaledVector(camRight, X).addScaledVector(camUp, Y);
  // slow tumble, gradually tidally locking feet-first towards the hole
  const tumble = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35 + t * 0.09, -0.9 + t * 0.07, 0.6 - t * 0.05));
  const feetToHole = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), toBH);
  const bodyQ = tumble.clone().slerp(feetToHole.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 2.2)), smooth(4, 12, t) * 0.55);

  return {
    ...base(),
    camPos: p,
    quat,
    fov: spline([[0, 38], [12, 42]], t),
    diskTime: diskClock(t),
    exposure: spline([[0, 1.05], [12, 0.95]], t),
    astro: intactAstro({pos, quat: bodyQ, axisWorld: toBH, keyDir: diskKey(p), keyIntensity: 2.4, envIntensity: 1.2, time: t, align: 0.15}),
  };
}

// ---------------------------------------------------------------- 12-18 s: close-up and spaghettification
export const N_FALL = sph(1, 13, 58).normalize();

function closeShot(t: number): View {
  const tau = t - 12;
  const r = spline([[0, 6.2], [3, 4.6], [6, 3.1]], tau);
  const P = N_FALL.clone().multiplyScalar(r);
  const R = N_FALL.clone().negate(); // towards the hole
  const S = new THREE.Vector3().crossVectors(R, UP).normalize();
  const T = new THREE.Vector3().crossVectors(S, R).normalize();
  // camera orbits slowly around the body, pulling back as the body lengthens
  const D = spline([[0, 3.9], [2, 4.0], [3.5, 4.3], [4.8, 5.4], [6, 8.0]], tau);
  const orb = spline([[0, -0.55], [6, 0.25]], tau);
  const lift = spline([[0, 0.5], [3, 0.42], [6, 0.2]], tau);
  const off = S.clone().multiplyScalar(Math.cos(orb)).addScaledVector(T, Math.sin(orb)).addScaledVector(R, -lift).normalize().multiplyScalar(D);
  // handheld-like drift (deterministic)
  const hx = 0.03 * Math.sin(t * 1.7) + 0.02 * Math.sin(t * 3.1 + 1);
  const hy = 0.03 * Math.sin(t * 1.3 + 2) + 0.015 * Math.sin(t * 2.7);
  // framing: whole body first, then hold on the upper body (helmet, torso tearing) while the legs
  // stream down towards the hole, finally tilt down along the stream
  const stretchF = spline([[0, 1.0], [1.0, 1.06], [2.0, 1.25], [3.0, 1.75], [3.8, 2.6], [4.6, 4.2], [5.3, 7.5], [6, 15]], tau);
  const sepF = spline([[0, 0], [1.6, 0], [2.4, 0.06], [3.4, 0.22], [4.4, 0.6], [5.2, 1.3], [6, 2.6]], tau);
  const headX = 0.62 * stretchF * (1 + sepF);
  const up01 = smooth(1.6, 3.6, tau) * (1 - smooth(4.9, 5.9, tau));
  const aimUp = headX * 0.78 * up01 - 0.15 - smooth(4.9, 6, tau) * 3.0;
  const look = off.clone().negate().addScaledVector(R, -aimUp).normalize();
  const camUpHint = R.clone().negate();
  const right = new THREE.Vector3().crossVectors(look, camUpHint).normalize();
  const up = new THREE.Vector3().crossVectors(right, look).normalize();
  const quat = lookQuat(look.clone().addScaledVector(right, hx).addScaledVector(up, hy).normalize(), up, spline([[0, 4], [6, -6]], tau));
  const pos = off.clone().negate();
  // body: feet to the hole, front three-quarter to camera, slow spin about the long axis
  const qa = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), R);
  const front = new THREE.Vector3(0, 0, 1).applyQuaternion(qa);
  const wantFront = off.clone().normalize();
  wantFront.sub(R.clone().multiplyScalar(wantFront.dot(R))).normalize();
  let ang = Math.atan2(new THREE.Vector3().crossVectors(front, wantFront).dot(R.clone().negate()), front.dot(wantFront));
  ang += -0.55 + tau * 0.06;
  const bodyQ = new THREE.Quaternion().setFromAxisAngle(R.clone().negate(), ang).multiply(qa)
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12 * (1 - smooth(0, 3, tau)), 0, 0.08)));

  // ---- tidal schedule (stretch along radial axis, squeeze across)
  const stretch = spline([[0, 1.0], [1.0, 1.06], [2.0, 1.25], [3.0, 1.75], [3.8, 2.6], [4.6, 4.2], [5.3, 7.5], [6, 15]], tau);
  const sep = spline([[0, 0], [1.6, 0], [2.4, 0.06], [3.4, 0.22], [4.4, 0.6], [5.2, 1.3], [6, 2.6]], tau);
  const onset: Record<number, number> = {
    [SEG.shinL]: 1.5, [SEG.shinR]: 1.7, [SEG.thighL]: 1.85, [SEG.thighR]: 2.0, [SEG.pelvis]: 2.3, [SEG.torso]: 2.6,
    [SEG.uArmL]: 2.7, [SEG.fArmL]: 2.8, [SEG.uArmR]: 2.9, [SEG.fArmR]: 3.0, [SEG.head]: 3.2, [SEG.visor]: 99,
  };
  const maxTear = (i: number) => (i === SEG.torso ? 0.5 : i === SEG.head ? 0.3 : 0.7);
  const tear = tears((i) => clamp01((tau - onset[i]) / 1.9) ** 0.8 * maxTear(i));
  // radial free fall from rest at R0 = 9 r_s: v_static = sqrt(1/r - 1/R0) (c = r_s = 1)
  const beta = Math.sqrt(Math.max(0, 1 / r - 1 / 9));
  const fadeOut = 1 - smooth(5.75, 6.0, tau) * 0.92;
  return {
    ...base(),
    camPos: P,
    quat,
    fov: spline([[0, 44], [4, 48], [6, 54]], tau),
    camVel: R.clone().multiplyScalar(beta),
    diskTime: diskClock(t),
    exposure: spline([[0, 0.5], [6, 0.45]], tau),
    bloom: 0.1,
    fade: fadeOut,
    rCap: 1.45,
    astro: {
      pos, quat: bodyQ, axisWorld: R,
      stretch, nonlin: 0.12 * (stretch - 1), sep,
      align: spline([[0, 0.1], [2.5, 0.45], [4.2, 0.9]], tau),
      tear,
      strain: smooth(0.7, 2.2, tau),
      blood: smooth(1.5, 2.8, tau),
      heat: spline([[0, 0], [4.4, 0], [5.4, 0.6], [6, 2.2]], tau),
      crack: smoother(1.6, 2.85, tau),
      shatter: tau >= 2.9 ? tau - 2.9 : -1,
      time: tau,
      gore: tau > 1.45 ? 1 : 0,
      keyDir: diskKey(P),
      keyColor: new THREE.Color(1.0, 0.88, 0.74),
      keyIntensity: 22,
      envIntensity: 1.0,
      fill: 1.2,
      scale: 1,
    },
  };
}

// ---------------------------------------------------------------- 18-26 s: split screen
const DIV = 4; // divider thickness (px)
const HALF = (H - DIV) / 2;

function outsideView(t: number): View {
  const s = t - 18;
  const p = sph(27, 5.5, 34);
  const toBH = p.clone().negate().normalize();
  const right = new THREE.Vector3().crossVectors(toBH, UP).normalize();
  const up = new THREE.Vector3().crossVectors(right, toBH).normalize();
  // aim so the hole sits in the centre of the top panel
  const look = toBH.clone().addScaledVector(right, 0.0).addScaledVector(up, -0.005).normalize();
  const quat = lookQuat(look, up, 0);
  // remains fall in from the observer's right, slightly in front of the hole.
  // Seen from far away the approach to the horizon is exponential in the observer's time:
  //   r - r_s ~ exp(-t c / 2 r_s) and the redshift factor g ~ exp(-t c / 2 r_s)  (frozen, reddened, fading)
  const dirE = right.clone().multiplyScalar(0.82).addScaledVector(toBH, -0.45).addScaledVector(up, 0.36).normalize();
  const k = 0.62; // display-time e-folding rate (1/s)
  const re = 1.0 + 3.4 * Math.exp(-k * s);
  const g = Math.exp(-k * 0.5 * s) * 0.95;
  const a = dirE.clone().multiplyScalar(re);
  const len = 0.05 + 0.6 * (re - 1) / 3.4;
  // trailing stream, stretched radially and slightly sheared along the orbit
  const b = dirE.clone().multiplyScalar(re + len).addScaledVector(new THREE.Vector3(0, 1, 0).cross(dirE).normalize(), -len * 0.35);
  // pulsing of the glowing debris slows with the redshift (time dilation made visible)
  const phase = (1 - Math.exp(-k * s)) / k * 9.0;
  const pulse = 0.75 + 0.25 * Math.sin(phase * 2.0) * Math.sin(phase * 0.77 + 1.0);
  return {
    ...base(),
    rect: {x: 0, y: HALF + DIV, w: W, h: HALF},
    camPos: p,
    quat,
    fov: 30,
    diskTime: diskClock(t),
    exposure: 0.95,
    vignette: 0.5,
    stream: {a, b, width: 0.05, intensity: 6.0 * pulse, T: 7500 * g},
    rCap: 1.0005,
  };
}

function insideView(t: number): View {
  const s = t - 18;
  // first person, looking back out along the radial direction, falling towards r_s.
  // The escape cone of a (momentarily) static observer near the horizon: sin(psi) = (sqrt(27)/2) sqrt(1-1/r)/r
  const r = 1.0 + 0.12 * Math.exp(-s * 0.66);
  const nOut = sph(1, 32, 70).normalize();
  const P = nOut.clone().multiplyScalar(r);
  const right = new THREE.Vector3().crossVectors(nOut, UP).normalize();
  const up = new THREE.Vector3().crossVectors(right, nOut).normalize();
  const wob = 0.05 * Math.sin(s * 0.9) + 0.03 * Math.sin(s * 2.3);
  const look = nOut.clone().addScaledVector(right, wob).addScaledVector(up, 0.04 * Math.sin(s * 0.7)).normalize();
  const quat = lookQuat(look, up, s * 9 + 10 * Math.sin(s * 0.5));
  const lapse = Math.sqrt(1 - 1 / r);
  const fade = 1 - smooth(6.4, 7.3, s);
  return {
    ...base(),
    rect: {x: 0, y: 0, w: W, h: HALF},
    camPos: P,
    quat,
    fov: 80,
    diskTime: diskClock(t),
    // blueshift ~ 1/lapse makes the shrinking circle blinding; partially compensate exposure (eye adapts)
    exposure: 0.8 * Math.pow(lapse / Math.sqrt(1 - 1 / 1.12), 0.9),
    rCap: 1 + (r - 1) * 0.5,
    crack: {grow: 1, frost: smooth(0, 6, s) * 0.8 + 0.2},
    fade,
    vignette: 0.7,
  };
}

export function getShot(frame: number): Shot {
  const t = frame / 30;
  if (t < 12) return {black: false, divider: false, views: [wideShot(t)]};
  if (t < 18) return {black: false, divider: false, views: [closeShot(t)]};
  if (t < 26) return {black: false, divider: true, views: [outsideView(t), insideView(t)]};
  return {black: true, divider: false, views: []};
}

export {lerp};
