import * as THREE from 'three';

/*
 * Physical setup (geometrised units, Schwarzschild radius r_s = 1, so M = 1/2):
 *   M_BH            = 2000 solar masses  -> r_s = 2.95 km * 2000 = 5,900 km
 *   photon sphere   = 1.5 r_s
 *   shadow radius   = sqrt(27)/2 r_s = 2.598 r_s (critical impact parameter)
 *   ISCO            = 3 r_s (inner disk edge)
 *   tidal accel across a 2 m body at the horizon:  dA = L c^6 / (4 G^2 M^2) ~ 525 g  (lethal)
 */
export const BH_MASS_SUN = 2000;
export const RS_METERS = 2953.25 * BH_MASS_SUN;
export const R_ISCO = 3.0;
export const R_DISK_OUT = 14.0;
export const B_CRIT = Math.sqrt(27) / 2;

// ---------- CIE 1931 2deg colour-matching functions (Wyman, Sloan & Shirley 2013 multi-lobe fit)
const g = (l: number, mu: number, s1: number, s2: number) => {
  const t = (l - mu) / (l < mu ? s1 : s2);
  return Math.exp(-0.5 * t * t);
};
const xbar = (l: number) => 1.056 * g(l, 599.8, 37.9, 31.0) + 0.362 * g(l, 442.0, 16.0, 26.7) - 0.065 * g(l, 501.1, 20.4, 26.2);
const ybar = (l: number) => 0.821 * g(l, 568.8, 46.9, 40.5) + 0.286 * g(l, 530.9, 16.3, 31.1);
const zbar = (l: number) => 1.217 * g(l, 437.0, 11.8, 36.0) + 0.681 * g(l, 459.0, 26.0, 13.8);

/** Planck spectral radiance (arbitrary consistent units) at wavelength in nm. */
const planck = (lnm: number, T: number) => {
  const l = lnm * 1e-9;
  const c2 = 1.4387769e-2; // hc/k  [m K]
  return 1 / (Math.pow(l, 5) * (Math.exp(c2 / (l * T)) - 1));
};

export function blackbodyXYZ(T: number): [number, number, number] {
  let X = 0, Y = 0, Z = 0;
  for (let l = 360; l <= 830; l += 2.5) {
    const b = planck(l, T);
    X += b * xbar(l);
    Y += b * ybar(l);
    Z += b * zbar(l);
  }
  return [X, Y, Z];
}

export const BB_TMIN = 600;
export const BB_TMAX = 80000;
export const BB_N = 1024;

/**
 * Blackbody look-up texture. u = log(T/TMIN)/log(TMAX/TMIN).
 * rgb = linear-sRGB chromaticity scaled so luminance Y = 1; a = log2(Y(T) / Y(6500 K)).
 * The observed visible-band intensity of a thermal emitter seen with redshift factor g is exactly
 * a blackbody at g*T (I_nu / nu^3 is invariant), so the shader just looks up T_obs.
 */
export function makeBlackbodyLUT(): THREE.DataTexture {
  const [, Yref] = blackbodyXYZ(6500);
  const data = new Float32Array(BB_N * 4);
  for (let i = 0; i < BB_N; i++) {
    const T = BB_TMIN * Math.pow(BB_TMAX / BB_TMIN, i / (BB_N - 1));
    const [X, Y, Z] = blackbodyXYZ(T);
    let r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
    let gg = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
    let b = 0.0557 * X - 0.204 * Y + 1.057 * Z;
    // out-of-gamut (very low T): desaturate towards grey of equal luminance
    const m = Math.min(r, gg, b);
    if (m < 0) {
      const k = Y / (Y - m);
      r = Y + (r - Y) * k;
      gg = Y + (gg - Y) * k;
      b = Y + (b - Y) * k;
    }
    data[i * 4 + 0] = r / Y;
    data[i * 4 + 1] = gg / Y;
    data[i * 4 + 2] = b / Y;
    data[i * 4 + 3] = Math.log2(Math.max(Y / Yref, 1e-30));
  }
  const tex = new THREE.DataTexture(data, BB_N, 1, THREE.RGBAFormat, THREE.FloatType);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Novikov-Thorne / Shakura-Sunyaev effective temperature profile (non-spinning), normalised to 1 at peak. */
export function diskTempProfile(r: number) {
  const f = (x: number) => Math.pow(x, -0.75) * Math.pow(Math.max(1 - Math.sqrt(R_ISCO / x), 0), 0.25);
  return f(r) / f((49 / 36) * R_ISCO);
}
