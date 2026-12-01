// ~9,000 stars from a magnitude distribution (few bright, many faint), B−V colours,
// concentration towards the galactic plane, horizon extinction and scintillation.
import * as THREE from 'three';
import { stream } from '../util/rng';
import { NGP } from './sky';

export const STAR_COUNT = 9000;

function bvToRgb(bv: number): [number, number, number] {
  const T = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  // approximate blackbody -> linear sRGB
  const t = T / 100;
  let r: number, g: number, b: number;
  if (t <= 66) { r = 255; g = 99.47 * Math.log(t) - 161.12; b = t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04; }
  else { r = 329.7 * Math.pow(t - 60, -0.1332); g = 288.12 * Math.pow(t - 60, -0.0755); b = 255; }
  const c = (v: number) => Math.pow(Math.max(0, Math.min(255, v)) / 255, 2.2);
  return [c(r), c(g), c(b)];
}

export function makeStars(): THREE.Points {
  const rng = stream('stars');
  const pos = new Float32Array(STAR_COUNT * 3);
  const col = new Float32Array(STAR_COUNT * 3);
  const mag = new Float32Array(STAR_COUNT);
  const seed = new Float32Array(STAR_COUNT);
  const ngp = NGP.clone();
  const v = new THREE.Vector3();
  for (let i = 0; i < STAR_COUNT; i++) {
    // N(<m) ∝ 10^(0.5 m): inverse CDF between m = -1.4 and 6.6
    const u = rng();
    const a = Math.pow(10, 0.5 * -1.4), b = Math.pow(10, 0.5 * 6.6);
    const m = Math.log10(a + u * (b - a)) / 0.5;
    // direction: uniform, with faint stars biased towards the galactic plane
    for (let k = 0; k < 8; k++) {
      const z = rng() * 2 - 1, th = rng() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      v.set(r * Math.cos(th), z, r * Math.sin(th));
      const bb = Math.abs(v.dot(ngp));
      if (rng() < 0.45 + 0.55 * Math.exp(-bb * bb * 10) || m < 3) break;
    }
    pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
    const bv = Math.max(-0.3, Math.min(1.9, 0.62 + 0.45 * (rng() + rng() + rng() - 1.5)));
    const c = bvToRgb(bv);
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    mag[i] = m;
    seed[i] = rng();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('mag', new THREE.BufferAttribute(mag, 1));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uStarBright: { value: 1 },
      uTime: { value: 0 },
      uPixel: { value: 1 },
      uHaze: { value: 0.5 },
      uFadeLight: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float mag; attribute float seed; attribute vec3 color;
      uniform float uStarBright; uniform float uTime; uniform float uPixel; uniform float uHaze; uniform float uFadeLight;
      varying vec3 vCol; varying float vI;
      void main() {
        vec3 d = normalize(position);
        float alt = d.y;
        // extinction towards the horizon (airmass) and haze
        float airmass = 1.0 / max(alt + 0.025, 0.025);
        float ext = exp(-0.12 * (1.0 + 2.0 * uHaze) * min(airmass, 40.0));
        ext *= smoothstep(-0.01, 0.06, alt);
        // scintillation stronger near the horizon (deterministic in t)
        float sc = 1.0 + (0.15 + 0.7 * (1.0 - smoothstep(0.0, 0.5, alt))) * sin(uTime * (9.0 + 13.0 * seed) + seed * 60.0) * sin(uTime * 3.1 + seed * 17.0);
        float flux = pow(10.0, -0.4 * (mag - 1.0));
        vI = flux * ext * sc * uStarBright * 0.06 * (1.0 - 0.85 * uFadeLight);
        vCol = color;
        vec4 vp = viewMatrix * vec4(d, 0.0);
        vec4 cp = projectionMatrix * vec4(vp.xyz * 1000.0, 1.0);
        gl_Position = cp;
        gl_Position.z = gl_Position.w * 0.999999;
        gl_PointSize = clamp(1.6 + 1.4 * (2.5 - mag) * 0.5, 1.2, 4.0) * uPixel;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol; varying float vI;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(p, p);
        float a = exp(-r2 * 3.5);
        if (a < 0.01) discard;
        gl_FragColor = vec4(vCol * vI * a, 0.0);
      }`,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendEquation: THREE.AddEquation,
    depthTest: false,
    depthWrite: false,
    transparent: false,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = -999;
  return pts;
}
