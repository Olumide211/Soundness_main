// The ocean surface: camera-centred projected grid out to a 20 km horizon, displaced by the
// shared Gerstner set (+ ripples + Kelvin wakes) with distance fading, FFT detail cascades,
// planar reflection + SSR, star glitter, Beer–Lambert absorption, foam (whitecaps from the
// Jacobian, intersection foam from scene depth, wakes, plunge vortex) and the dry-volume mask.
import * as THREE from 'three';
import { GERSTNER_GLSL, WAVE_COUNT, WaveSet } from './gerstnerShared';
import { RIPPLE_GLSL, MAX_RIPPLES } from './ripples';
import { WAKE_GLSL, MAX_WAKES } from './wakes';
import { MASK_GLSL } from './mask';
import { CASCADE_SIZES } from './fft';
import { SKY_GLSL } from '../sky/sky';

export const OCEAN_LAYER = 2;

const vert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
${GERSTNER_GLSL}
${RIPPLE_GLSL}
${WAKE_GLSL}
uniform mat4 uProjInv;
uniform mat4 uCamWorld;
uniform float uOrtho;
uniform vec2 uOrthoCenter;
uniform float uOrthoSize;
uniform sampler2D uDisp1;
uniform sampler2D uDisp2;
uniform float uFarDist;
varying vec3 vWorld;
varying vec2 vX0;
varying float vDist;
varying vec3 vGN;
varying float vJ;
varying float vViewZ;
varying float vRipple;
void main() {
  vec2 x0;
  if (uOrtho > 0.5) {
    x0 = uOrthoCenter + (position.xy - 0.5) * uOrthoSize;
  } else {
    vec2 ndc = (position.xy * 2.0 - 1.0) * vec2(1.25, 1.3);
    vec4 v = uProjInv * vec4(ndc, 1.0, 1.0);
    vec3 dir = normalize((uCamWorld * vec4(v.xyz / v.w, 0.0)).xyz);
    vec3 o = cameraPosition;
    float t = -o.y / (abs(dir.y) < 1e-5 ? -1e-5 : dir.y);
    vec2 hd = normalize(dir.xz + 1e-6);
    if (t < 0.0 || t > uFarDist) x0 = o.xz + hd * uFarDist;
    else x0 = o.xz + dir.xz * t;
  }
  float dist = length(x0 - cameraPosition.xz);
  float detail = 1.0 - smoothstep(250.0, 2200.0, dist);
  vec3 dPdx, dPdz;
  vec3 d = gerstnerFull(x0, uWaterTime, detail, dPdx, dPdz);
  // FFT detail cascades (sub-decimetre), faded with distance
  float f1 = 1.0 - smoothstep(30.0, 160.0, dist);
  float f2 = 1.0 - smoothstep(6.0, 40.0, dist);
  vec4 d1 = texture2D(uDisp1, x0 / ${CASCADE_SIZES[1].toFixed(1)}) * f1;
  vec4 d2 = texture2D(uDisp2, x0 / ${CASCADE_SIZES[2].toFixed(1)}) * f2;
  d += d1.xyz + d2.xyz;
  vec3 p = vec3(x0.x, 0.0, x0.y) + d;
  float rp = rippleHeight(p.xz, uWaterTime) * (1.0 - smoothstep(1500.0, 4000.0, dist));
  float wk = wakeHeight(p.xz) * (1.0 - smoothstep(300.0, 900.0, dist));
  p.y += rp + wk;
  vRipple = rp;
  vGN = normalize(cross(dPdz, dPdx));
  vJ = dPdx.x * dPdz.z - dPdx.z * dPdz.x;
  vWorld = p;
  vX0 = x0;
  vDist = dist;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vViewZ = -mv.z;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

const frag = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${SKY_GLSL}
${MASK_GLSL}
${WAKE_GLSL}
uniform float uWaterTime;
uniform mat4 uProjInv;
uniform mat4 uCamWorldF;
uniform vec3 uCamFwd;
uniform sampler2D uSlope0;
uniform sampler2D uSlope1;
uniform sampler2D uSlope2;
uniform sampler2D uFoamTex;
uniform sampler2D uReflection;
uniform mat4 uReflMatrix;
uniform sampler2D uSceneColor;
uniform sampler2D uSceneDepth;
uniform samplerCube uStarCube;
uniform vec2 uResolution;
uniform float uLogDepthFar;
uniform float uIsOrtho;
uniform float uCamNear; uniform float uCamFar;
uniform mat4 uProj;
uniform float uSeaRough;
uniform float uWhitecap;
uniform float uSSR;
uniform float uDebugClip;
uniform float uUnderwater;
uniform vec4 uLights[8];      // xyz, intensity (lanterns, rocket)
uniform vec3 uLightCols[8];
uniform vec4 uVortex;          // x, z, strength, radius
uniform vec4 uShipGlow;        // ship centre xz, radius, intensity (warm lights scatter)
uniform float uFogDensity;
varying vec3 vWorld;
varying vec2 vX0;
varying float vDist;
varying vec3 vGN;
varying float vJ;
varying float vViewZ;
varying float vRipple;

float linearDepth(float d) {
  if (uIsOrtho > 0.5) return uCamNear + d * (uCamFar - uCamNear);
  return exp2(d * log2(uLogDepthFar + 1.0)) - 1.0;
}
vec3 viewPosFromDepth(vec2 uv, float vz) {
  vec4 c = vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec4 v = uProjInv * c;
  vec3 dir = v.xyz / v.w;
  return dir / -dir.z * vz;
}
void main() {
  #include <logdepthbuf_fragment>
  vec3 V = normalize(cameraPosition - vWorld);
  bool fromBelow = !gl_FrontFacing || cameraPosition.y < vWorld.y - 0.02;
  int dry = dryVolume(vWorld, 0.03);
  if (dry > 0) discard;
  // ?debug=clip: a water fragment that survived the mask but lies inside the hull's dry volume
  // (independent bilinear reconstruction, 8 cm margin) or inside a boat is painted magenta
  if (uDebugClip > 0.5 && (insideHullCheck(vWorld, 0.08) || dryVolume(vWorld, 0.08) == 2)) { gl_FragColor = vec4(1.0, 0.0, 1.0, 1.0); return; }
  // ---- normal: Gerstner (per-vertex) + FFT slope cascades ----
  float w0 = 0.35 * (1.0 - smoothstep(400.0, 3000.0, vDist));
  float w1 = 1.0 - smoothstep(60.0, 420.0, vDist);
  float w2 = 1.0 - smoothstep(8.0, 70.0, vDist);
  vec4 s0 = texture2D(uSlope0, vX0 / ${CASCADE_SIZES[0].toFixed(1)});
  vec4 s1 = texture2D(uSlope1, vX0 / ${CASCADE_SIZES[1].toFixed(1)});
  vec4 s2 = texture2D(uSlope2, vX0 / ${CASCADE_SIZES[2].toFixed(1)});
  vec2 slope = -vGN.xz / max(vGN.y, 0.2);
  slope += s0.xy * w0 + s1.xy * w1 + s2.xy * w2;
  // ripple rings add slope (finite difference of the analytic ring height is in vRipple via dFdx)
  slope += vec2(dFdx(vRipple), dFdy(vRipple)) * 0.0;
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  // Toksvig-style roughness from unresolved slope variance at distance
  float sigma = 0.02 + uSeaRough * 0.06 + 0.12 * smoothstep(200.0, 6000.0, vDist);
  if (fromBelow) N = -N;
  vec2 suv = gl_FragCoord.xy / uResolution;
  float NoV = clamp(dot(N, V), 0.0, 1.0);
  // Fresnel (Schlick, IOR 1.333)
  float F0 = 0.0204;
  float F = F0 + (1.0 - F0) * pow(1.0 - NoV, 5.0);

  // ---- reflection: planar (mirrored camera) distorted by wave normals, anisotropic taps ----
  vec2 distort = N.xz * (0.9 / (1.0 + vViewZ * 0.004)) * vec2(0.06, 0.1);
  vec3 refl = vec3(0.0);
  float reflA = 0.0;
  float stretch = (0.004 + sigma * 0.08) * (0.4 + 0.6 * (1.0 - NoV));
  float wsum = 0.0;
  vec4 rc = uReflMatrix * vec4(vWorld.x, 0.0, vWorld.z, 1.0);
  vec2 ruvR = rc.xy / rc.w;
  for (int i = -3; i <= 3; i++) {
    float o = float(i) / 3.0;
    float w = exp(-o * o * 2.0);
    vec4 r = texture2D(uReflection, ruvR + distort + vec2(0.0, o * stretch));
    refl += r.rgb * w; reflA += r.a * w; wsum += w;
  }
  refl /= wsum; reflA /= wsum;
  vec3 R = reflect(-V, N);
  if (R.y < 0.0) R.y = -R.y * 0.3;
  vec3 skyR = skyColorLite(normalize(R));
  refl = mix(skyR, refl, clamp(reflA * 4.0, 0.0, 1.0)) ;
  refl = max(refl, skyR * (1.0 - reflA));
  // ---- star glitter: sharp stars from the star cube, jittered by sub-pixel normals ----
  vec3 starR = textureCube(uStarCube, normalize(R)).rgb;
  refl += starR * (1.0 - clamp(reflA * 4.0, 0.0, 1.0)) * 0.7;

  // ---- SSR near field (lifeboats, ice) ----
  if (uSSR > 0.5 && vViewZ < 220.0 && !fromBelow) {
    vec3 vpos = (viewMatrix * vec4(vWorld, 1.0)).xyz;
    vec3 vR = normalize((viewMatrix * vec4(R, 0.0)).xyz);
    float stepLen = 0.8 + vViewZ * 0.01;
    vec3 rp = vpos;
    for (int i = 0; i < 20; i++) {
      rp += vR * stepLen;
      stepLen *= 1.18;
      vec4 cp = uProj * vec4(rp, 1.0);
      vec2 uv = cp.xy / cp.w * 0.5 + 0.5;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || rp.z > -0.1) break;
      float sd = texture2D(uSceneDepth, uv).r;
      float rz = -rp.z;
      if (rz > sd + 0.05 && rz < sd + stepLen * 1.5 + 0.5) {
        vec3 hit = texture2D(uSceneColor, uv).rgb;
        float edge = 1.0 - smoothstep(0.8, 1.0, max(abs(uv.x * 2.0 - 1.0), abs(uv.y * 2.0 - 1.0)));
        refl = mix(refl, hit, edge * 0.85);
        break;
      }
    }
  }

  // ---- refraction & absorption (Beer–Lambert, -2°C North Atlantic) ----
  float sceneD = texture2D(uSceneDepth, suv).r;
  float thick = max(sceneD - vViewZ, 0.0);
  vec2 ruv = suv + N.xz * 0.02 * clamp(thick * 0.2, 0.0, 1.0);
  float sceneD2 = texture2D(uSceneDepth, ruv).r;
  if (sceneD2 < vViewZ) { ruv = suv; sceneD2 = sceneD; }
  // only things actually below the surface may be seen through it
  vec3 behind = vec3(0.0);
  if (uIsOrtho < 0.5 && sceneD2 < 1e5) {
    vec4 vr = uProjInv * vec4(ruv * 2.0 - 1.0, 1.0, 1.0);
    vec3 dv = vr.xyz / vr.w;
    vec3 dirW = normalize(mat3(uCamWorldF) * dv);
    vec3 pB = cameraPosition + dirW * (sceneD2 / max(-normalize(dv).z, 0.05));
    if (pB.y < vWorld.y - 0.05) behind = texture2D(uSceneColor, ruv).rgb;
  }
  vec3 absorb = vec3(0.45, 0.09, 0.06);
  vec3 trans = exp(-absorb * thick * 1.2);
  vec3 deep = vec3(0.0004, 0.0016, 0.0024);
  // subsurface tint on crests near the ship's lights
  float crest = clamp((vWorld.y - 0.0) * 2.0 + 0.3, 0.0, 1.0);
  float glowD = length(vWorld.xz - uShipGlow.xy);
  vec3 sss = vec3(0.0006, 0.0022, 0.0026) * uShipGlow.w * exp(-glowD / uShipGlow.z) * crest;
  vec3 water = behind * trans + deep * (1.0 - trans.g) + sss;

  // ---- local lights: lanterns & rocket glints (GGX specular, stretched on the swell) ----
  vec3 spec = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    vec4 L = uLights[i];
    if (L.w <= 0.0) continue;
    vec3 ld = L.xyz - vWorld;
    float dl = length(ld);
    vec3 l = ld / dl;
    vec3 H = normalize(l + V);
    float NoH = max(dot(N, H), 0.0);
    float a2 = pow(0.06 + sigma, 2.0);
    float dd = NoH * NoH * (a2 - 1.0) + 1.0;
    float D = a2 / (3.14159 * dd * dd);
    spec += uLightCols[i] * L.w * D * F * max(dot(N, l), 0.0) / (dl * dl + 1.0);
    // diffuse-ish scattering into the water body
    water += uLightCols[i] * L.w * 0.00006 * max(dot(N, l), 0.0) / (dl * dl * 0.02 + 1.0) * vec3(0.2, 0.5, 0.55);
  }

  vec3 col = mix(water, refl, F) + spec;

  // ---- foam ----
  vec2 fuv = vWorld.xz / 14.0 + vec2(uWaterTime * 0.004, uWaterTime * -0.003);
  vec4 ft = texture2D(uFoamTex, fuv);
  vec4 ft2 = texture2D(uFoamTex, vWorld.xz / 9.0 - vec2(uWaterTime * 0.01, 0.0));
  float foam = 0.0;
  // (a) whitecaps from the Jacobian (rough seas only)
  float jac = min(vJ, s0.z);
  foam += uWhitecap * smoothstep(0.75, 0.2, jac) * ft.g * 1.4;
  // (b) intersection foam at every contact (hull, boats, ice, debris)
  if (uIsOrtho < 0.5) {
    vec3 viewDir = normalize(vWorld - cameraPosition);
    vec3 fwd = uCamFwd;
    vec3 pScene = cameraPosition + viewDir * (sceneD / max(dot(viewDir, fwd), 0.05));
    float below = vWorld.y - pScene.y;
    float horiz = length(pScene.xz - vWorld.xz);
    float contact = (1.0 - smoothstep(0.0, 0.9, below)) * (1.0 - smoothstep(0.4, 1.6, horiz)) * step(0.0, below);
    foam += contact * (0.35 + 0.65 * ft2.r * (0.6 + 0.8 * ft.b)) * 1.1;
  }
  // (c) wake foam & oar swirls
  float wf = wakeFoam(vWorld.xz);
  foam += wf * ft2.r * 1.4;
  // ripple-ring crest foam and the plunge vortex
  foam += smoothstep(0.25, 0.9, vRipple) * ft.r;
  if (uVortex.z > 0.0) {
    vec2 rv = vWorld.xz - uVortex.xy;
    float rr = length(rv);
    float ang = atan(rv.y, rv.x) + uVortex.z * 6.0 / (rr * 0.15 + 1.0) * uWaterTime * 0.05;
    vec2 sw = vec2(cos(ang), sin(ang)) * rr;
    float swirl = fbm(sw * 0.12 + uWaterTime * 0.05);
    float ring = exp(-pow(rr / uVortex.w, 2.0));
    foam += uVortex.z * ring * smoothstep(0.35, 0.75, swirl) * 1.4;
  }
  foam = clamp(foam, 0.0, 1.0);
  vec3 foamCol = vec3(0.012, 0.014, 0.016) + skyR * 2.0;
  // foam is lit by the same local lights
  for (int i = 0; i < 8; i++) {
    vec4 L = uLights[i];
    if (L.w <= 0.0) continue;
    vec3 ld = L.xyz - vWorld;
    foamCol += uLightCols[i] * L.w * 0.02 / (dot(ld, ld) * 0.05 + 1.0);
  }
  foamCol += vec3(1.0, 0.75, 0.45) * uShipGlow.w * 0.01 * exp(-glowD / uShipGlow.z);
  col = mix(col, foamCol, foam * 0.9);

  // ---- underwater view of the surface: Snell's window ----
  if (fromBelow) {
    float cosT = dot(-V, -N);
    float crit = 0.66; // cos(48.6°)
    vec3 above = skyColorLite(normalize(refract(-V, N, 1.333))) * 1.6;
    // the ship's lights shine down through the surface near the hull
    above += vec3(1.0, 0.7, 0.42) * uShipGlow.w * 0.05 * exp(-glowD / 60.0);
    vec3 tir = vec3(0.0012, 0.0045, 0.006) + vec3(0.6, 0.45, 0.3) * uShipGlow.w * 0.004 * exp(-glowD / 80.0);
    col = mix(tir, above, smoothstep(crit - 0.04, crit + 0.04, abs(cosT)));
  }

  // ---- distance fog & horizon haze matched to the sky ----
  float fogAmt = 1.0 - exp(-pow(vViewZ * uFogDensity, 1.4));
  vec3 fogC = skyColorLite(normalize(vec3(-V.x, 0.015, -V.z)));
  col = mix(col, fogC, clamp(fogAmt, 0.0, 1.0));
  if (uDebugClip > 0.5) col = col * 0.25;
  col = clamp(col, 0.0, 200.0);
  if (any(isnan(col))) col = vec3(0.0);
  gl_FragColor = vec4(col, 1.0);
}
`;

export interface OceanUniforms { [k: string]: THREE.IUniform }

export class Ocean {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  constructor(res: [number, number]) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        uWaveA: { value: Array.from({ length: WAVE_COUNT }, () => new THREE.Vector4()) },
        uWaveB: { value: Array.from({ length: WAVE_COUNT }, () => new THREE.Vector4()) },
        uWaterTime: { value: 0 },
        uRippleA: { value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4()) },
        uRippleB: { value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(1, 1, 1, 1)) },
        uRippleCount: { value: 0 },
        uWakeA: { value: Array.from({ length: MAX_WAKES }, () => new THREE.Vector4()) },
        uWakeB: { value: Array.from({ length: MAX_WAKES }, () => new THREE.Vector4()) },
        uWakeCount: { value: 0 },
        uProjInv: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
        uOrtho: { value: 0 },
        uOrthoCenter: { value: new THREE.Vector2() },
        uOrthoSize: { value: 1600 },
        uFarDist: { value: 20000 },
        uDisp1: { value: null }, uDisp2: { value: null },
        uSlope0: { value: null }, uSlope1: { value: null }, uSlope2: { value: null },
        uFoamTex: { value: null },
        uReflection: { value: null },
        uReflMatrix: { value: new THREE.Matrix4() },
        uSceneColor: { value: null },
        uSceneDepth: { value: null },
        uStarCube: { value: null },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uLogDepthFar: { value: 40000 },
        uIsOrtho: { value: 0 },
        uCamNear: { value: 0.1 }, uCamFar: { value: 40000 },
        uProj: { value: new THREE.Matrix4() },
        uCamFwd: { value: new THREE.Vector3() },
        uCamWorldF: { value: new THREE.Matrix4() },
        uSeaRough: { value: 0 },
        uWhitecap: { value: 0 },
        uSSR: { value: 1 },
        uDebugClip: { value: 0 },
        uUnderwater: { value: 0 },
        uLights: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
        uLightCols: { value: Array.from({ length: 8 }, () => new THREE.Color()) },
        uVortex: { value: new THREE.Vector4() },
        uShipGlow: { value: new THREE.Vector4(0, 0, 120, 0) },
        uFogDensity: { value: 0.00012 },
        // sky
        uNGP: { value: new THREE.Vector3() }, uGC: { value: new THREE.Vector3() }, uGY: { value: new THREE.Vector3() },
        uStarBright: { value: 1 }, uHaze: { value: 0.5 }, uAurora: { value: 0 }, uSkyTime: { value: 0 },
        uRocket: { value: new THREE.Vector4() }, uStarsOnly: { value: 0 },
        // mask
        uHalfBreadth: { value: null },
        uSecInv: { value: [new THREE.Matrix4(), new THREE.Matrix4()] },
        uSecRange: { value: [new THREE.Vector2(-1, -1), new THREE.Vector2(-1, -1)] },
        uFloodLevels: { value: new Array(16).fill(-20) },
        uFloodTilt: { value: [0, 0] },
        uBoatInv: { value: Array.from({ length: 20 }, () => new THREE.Matrix4()) },
        uBoatDim: { value: Array.from({ length: 20 }, () => new THREE.Vector4()) },
        uBoatCount: { value: 0 },
      },
      side: THREE.DoubleSide,
    });
    this.material.extensions = { clipCullDistance: false, multiDraw: false } as never;
    const [nx, ny] = res;
    const g = new THREE.PlaneGeometry(1, 1, nx, ny);
    // positions in [0,1]^2, denser rows towards the bottom of the screen
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5, v = p.getY(i) + 0.5;
      p.setXYZ(i, u, v, 0);
    }
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(OCEAN_LAYER);
    this.mesh.onBeforeRender = (_r, _s, cam) => {
      const u = this.material.uniforms;
      u.uProjInv.value.copy(cam.projectionMatrixInverse);
      u.uCamWorld.value.copy(cam.matrixWorld);
      u.uCamWorldF.value.copy(cam.matrixWorld);
      u.uProj.value.copy(cam.projectionMatrix);
      cam.getWorldDirection(u.uCamFwd.value);
      const ortho = (cam as THREE.OrthographicCamera).isOrthographicCamera ? 1 : 0;
      u.uOrtho.value = ortho;
      u.uIsOrtho.value = ortho;
      { const f = new THREE.Vector3(); cam.getWorldDirection(f); u.uOrthoCenter.value.set(cam.position.x + f.x * 900, cam.position.z + f.z * 900); }
      u.uCamNear.value = (cam as THREE.PerspectiveCamera).near;
      u.uCamFar.value = (cam as THREE.PerspectiveCamera).far;
      u.uLogDepthFar.value = (cam as THREE.PerspectiveCamera).far;
    };
  }
  setWaves(w: WaveSet): void {
    const A = this.material.uniforms.uWaveA.value as THREE.Vector4[];
    const B = this.material.uniforms.uWaveB.value as THREE.Vector4[];
    for (let i = 0; i < WAVE_COUNT; i++) {
      A[i].set(w.a[i * 4], w.a[i * 4 + 1], w.a[i * 4 + 2], w.a[i * 4 + 3]);
      B[i].set(w.b[i * 4], w.b[i * 4 + 1], w.b[i * 4 + 2], w.b[i * 4 + 3]);
    }
  }
}
