import * as THREE from 'three';

export const FPS = 30;
export const W = 1080;
export const H = 1920;

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const smoother = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

/** Catmull-Rom spline through keys (t, v) with zero end tangents (ease in/out at ends). */
export function spline(keys: [number, number][], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  const n = keys.length;
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (i < n - 2 && t > keys[i + 1][0]) i++;
  const [t0, v0] = keys[i];
  const [t1, v1] = keys[i + 1];
  const tan = (k: number) => {
    if (k <= 0 || k >= n - 1) return 0;
    return (keys[k + 1][1] - keys[k - 1][1]) / (keys[k + 1][0] - keys[k - 1][0]);
  };
  const h = t1 - t0;
  const s = (t - t0) / h;
  const m0 = tan(i) * h;
  const m1 = tan(i + 1) * h;
  const s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * m1;
}

/** Spherical position: r, elevation above disk plane (deg), azimuth (deg). Disk plane = xz, axis = +y. */
export function sph(r: number, elDeg: number, azDeg: number) {
  const e = THREE.MathUtils.degToRad(elDeg);
  const a = THREE.MathUtils.degToRad(azDeg);
  return new THREE.Vector3(r * Math.cos(e) * Math.cos(a), r * Math.sin(e), r * Math.cos(e) * Math.sin(a));
}

export function lookQuat(dir: THREE.Vector3, up: THREE.Vector3, rollDeg = 0) {
  // Matrix4.lookAt(eye, target, up) builds z = eye - target; camera looks down -Z, i.e. along dir.
  const m = new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), dir.clone().normalize(), up);
  const q = new THREE.Quaternion().setFromRotationMatrix(m);
  if (rollDeg) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(rollDeg)));
  return q;
}
