// Procedural night sky (one shader): gradient + cold horizon haze, airglow, a Milky Way at the
// correct orientation for 41.7°N, mid-April ~02:00 local, dust lanes, optional ray-marched aurora
// and rocket glow in the haze. Stars are a separate deterministic point field (stars.ts).
import * as THREE from 'three';
import { NOISE_GLSL } from '../util/noise';
import { LATITUDE } from '../titanicSpec';

const DEG = Math.PI / 180;
/** World +X = ship heading 266° true, +Z = starboard (≈ north), +Y up. */
export const HEADING = 266;
export function azAltToWorld(azDeg: number, altDeg: number): THREE.Vector3 {
  const a = (azDeg - HEADING) * DEG, h = altDeg * DEG;
  return new THREE.Vector3(Math.cos(h) * Math.cos(a), Math.sin(h), Math.cos(h) * Math.sin(a));
}
/** Equatorial (RA hours, Dec deg) -> world direction at local sidereal time lstHours. */
export function raDecToWorld(raH: number, decDeg: number, lstH = 15.6, lat = LATITUDE): THREE.Vector3 {
  const ha = (lstH - raH) * 15 * DEG, dec = decDeg * DEG, phi = lat * DEG;
  const sinAlt = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha);
  const alt = Math.asin(sinAlt);
  let cosAz = (Math.sin(dec) - sinAlt * Math.sin(phi)) / (Math.cos(alt) * Math.cos(phi));
  cosAz = Math.max(-1, Math.min(1, cosAz));
  let az = Math.acos(cosAz);
  if (Math.sin(ha) > 0) az = 2 * Math.PI - az;
  return azAltToWorld(az / DEG, alt / DEG);
}
// Galactic frame: north galactic pole (RA 12h51m, Dec +27.13) and centre (17h45.6m, −28.94)
export const NGP = raDecToWorld(12.857, 27.13);
export const GC = raDecToWorld(17.76, -28.94);
{
  // orthogonalise GC against NGP
  GC.addScaledVector(NGP, -GC.dot(NGP)).normalize();
}
export const GY = new THREE.Vector3().crossVectors(NGP, GC).normalize();

export const SKY_GLSL = /* glsl */ `
${NOISE_GLSL}
uniform vec3 uNGP; uniform vec3 uGC; uniform vec3 uGY;
uniform float uStarBright;
uniform float uHaze;
uniform float uAurora;
uniform float uSkyTime;
uniform vec4 uRocket; // world pos xyz, intensity
uniform float uStarsOnly;
vec3 hazeColor() { return vec3(0.0042, 0.0052, 0.0068) * (0.7 + 0.6 * uHaze); }
vec3 aurora(vec3 d) {
  if (uAurora < 0.01 || d.y < 0.01) return vec3(0.0);
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 18; i++) {
    float h = 95.0 + float(i) * 14.0; // km
    float t = h / max(d.y, 0.03);
    vec2 p = d.xz * t;
    // curtains: folded east-west sheets towards the north (+Z)
    float fold = p.y * 0.012 + 1.3 * sin(p.x * 0.004 + uSkyTime * 0.05) + 0.6 * fbm(vec2(p.x * 0.006, uSkyTime * 0.03));
    float sheet = exp(-pow(abs(sin(fold * 1.7)), 1.0) * 7.0);
    float rays = 0.55 + 0.45 * vnoise(vec2(p.x * 0.09 + uSkyTime * 0.4, h * 0.02));
    float band = smoothstep(500.0, 1400.0, p.y) * (1.0 - smoothstep(2600.0, 4200.0, p.y));
    float hn = float(i) / 17.0;
    vec3 col = mix(vec3(0.15, 1.0, 0.35), vec3(0.9, 0.15, 0.25), smoothstep(0.45, 0.95, hn));
    acc += col * sheet * rays * band * (1.0 - hn * 0.5);
  }
  return acc * 0.0012 * uAurora * smoothstep(0.0, 0.12, d.y);
}
// cheap variant for the ocean's fog / fallback reflection (no noise octaves)
vec3 skyColorLite(vec3 d) {
  float alt = d.y;
  vec3 zen = vec3(0.00045, 0.0007, 0.0015);
  vec3 hz = hazeColor();
  vec3 c = mix(zen, hz, exp(-max(alt, 0.0) * (9.0 - 4.0 * uHaze)));
  c += vec3(0.0006, 0.0011, 0.0005) * exp(-pow((alt - 0.17) / 0.12, 2.0));
  float b = asin(clamp(dot(d, uNGP), -1.0, 1.0));
  float l = atan(dot(d, uGY), dot(d, uGC) + 1e-6);
  c += vec3(0.85, 0.85, 0.95) * exp(-(b * b) / 0.04) * (0.35 + 1.2 * exp(-l * l * 2.0)) * 0.0022 * uStarBright * smoothstep(-0.02, 0.35, alt);
  if (uRocket.w > 0.0) {
    vec3 rd = uRocket.xyz - cameraPosition; float rl = length(rd);
    float cosT = dot(d, rd / rl); float g = 0.6;
    float hg = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * cosT, 1.5);
    c += vec3(1.0, 0.97, 0.92) * uRocket.w * (0.02 + hg) * 0.0006 * (0.3 + uHaze) * (1.0 + 600.0 / (rl + 100.0));
  }
  if (alt < 0.0) c = mix(c, hz * 0.6, smoothstep(0.0, -0.05, alt));
  return c;
}
vec3 skyColor(vec3 d) {
  float alt = d.y;
  vec3 zen = vec3(0.00045, 0.0007, 0.0015);
  vec3 hz = hazeColor();
  float hzw = exp(-max(alt, 0.0) * (9.0 - 4.0 * uHaze));
  vec3 c = mix(zen, hz, hzw);
  // airglow band (~10° altitude), faint green
  c += vec3(0.0006, 0.0011, 0.0005) * exp(-pow((alt - 0.17) / 0.12, 2.0));
  // Milky Way
  float b = asin(clamp(dot(d, uNGP), -1.0, 1.0));
  float l = atan(dot(d, uGY), dot(d, uGC));
  float width = 0.16 + 0.12 * exp(-l * l * 1.2);
  float band = exp(-(b * b) / (width * width));
  float core = 0.35 + 1.2 * exp(-l * l * 2.0) + 0.3 * exp(-pow(l - 1.4, 2.0) * 3.0);
  float n = fbm3(d * 9.0) * 0.8 + fbm3(d * 31.0) * 0.4;
  float clumps = smoothstep(0.35, 1.0, n);
  // dust lanes and the Great Rift (Cygnus to Sagittarius)
  float rift = exp(-pow((b - 0.035 - 0.02 * sin(l * 3.0)) / 0.035, 2.0)) * smoothstep(1.6, 0.0, abs(l - 0.6)) * (0.55 + 0.5 * fbm3(d * 22.0));
  float dust = smoothstep(0.45, 0.8, fbm3(d * 14.0 + 3.0)) * 0.6;
  float mw = band * core * (0.35 + 1.1 * clumps) * (1.0 - clamp(rift * 1.4 + dust * band, 0.0, 0.92));
  vec3 mwc = mix(vec3(0.75, 0.8, 1.0), vec3(1.0, 0.88, 0.72), exp(-l * l * 3.0));
  float ext = smoothstep(-0.02, 0.35, alt);
  c += mwc * mw * 0.0034 * uStarBright * ext;
  c += aurora(d);
  // rocket burst lighting the haze
  if (uRocket.w > 0.0) {
    vec3 rd = uRocket.xyz - cameraPosition;
    float rl = length(rd);
    float cosT = dot(d, rd / rl);
    float g = 0.6;
    float hg = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * cosT, 1.5);
    c += vec3(1.0, 0.97, 0.92) * uRocket.w * (0.02 + hg) * 0.0006 * (0.3 + uHaze) * (1.0 + 600.0 / (rl + 100.0));
  }
  if (alt < 0.0) c = mix(c, hz * 0.6, smoothstep(0.0, -0.05, alt));
  return c;
}
`;

export function makeSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uInvProj: { value: new THREE.Matrix4() },
      uCamWorld: { value: new THREE.Matrix4() },
      uNGP: { value: NGP.clone() },
      uGC: { value: GC.clone() },
      uGY: { value: GY.clone() },
      uStarBright: { value: 1 },
      uHaze: { value: 0.5 },
      uAurora: { value: 0 },
      uSkyTime: { value: 0 },
      uRocket: { value: new THREE.Vector4() },
      uStarsOnly: { value: 0 },
      uOrthoDir: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform mat4 uInvProj; uniform mat4 uCamWorld;
      varying vec3 vDir;
      void main() {
        vec4 v = uInvProj * vec4(position.xy, 1.0, 1.0);
        bool ortho = abs(uInvProj[3][3] - 1.0) < 1e-4 && abs(uInvProj[2][3]) < 1e-6;
        if (ortho) vDir = (uCamWorld * vec4(position.x * 0.35, position.y * 0.2, -1.0, 0.0)).xyz;
        else vDir = (uCamWorld * vec4(v.xyz / max(abs(v.w), 1e-6) * sign(v.w), 0.0)).xyz;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform float uOrthoDir;
      ${SKY_GLSL}
      void main() {
        vec3 d = normalize(vDir);
        gl_FragColor = vec4(skyColor(d), 0.0);
      }`,
    depthTest: false,
    depthWrite: false,
  });
}

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.material = makeSkyMaterial();
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.onBeforeRender = (_r, _s, cam) => {
      this.material.uniforms.uInvProj.value.copy(cam.projectionMatrixInverse);
      this.material.uniforms.uCamWorld.value.copy(cam.matrixWorld);
    };
  }
}
