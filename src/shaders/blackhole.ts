import {BB_N} from '../physics';

/*
 * Schwarzschild black-hole sky shader.
 *
 * Units: r_s = 1 (M = 1/2). Every pixel shoots N sub-pixel rays. Each ray is a null geodesic,
 * integrated with classic RK4 in Cartesian form:
 *      d2x/dl2 = -3/2 * h^2 * x / r^5 ,   h = |x cross dx/dl| (conserved)
 * whose orbits satisfy exactly the Schwarzschild photon orbit equation  u'' + u = 3/2 u^2 (u = r_s/r).
 * The initial coordinate velocity is built from the local static-frame direction so that the
 * impact parameter is b = r sin(psi)/sqrt(1 - 1/r) (correct for a static observer at r), after
 * relativistic aberration from the camera's own velocity (free fall) has been applied.
 */
export const skyVertex = /* glsl */ `
out vec3 vDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDir = wp.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * wp;
  gl_Position.z = gl_Position.w * 0.99999; // far plane
}
`;

export const skyFragment = /* glsl */ `
precision highp float;
precision highp int;
in vec3 vDir;
layout(location = 0) out highp vec4 outColor;

uniform vec3  uCamPos;     // camera position, BH frame (r_s units)
uniform vec3  uCamVel;     // camera 3-velocity relative to the local static observer (|v|<1)
uniform float uDiskTime;   // co-moving time used for the disk texture
uniform int   uSpp;        // sub-samples per pixel
uniform sampler2D uBB;     // blackbody LUT
uniform float uBBlogMin;
uniform float uBBlogRange;
uniform float uTpeak;      // disk peak effective temperature [K]
uniform float uDiskGain;
uniform float uStarGain;
uniform float uMWGain;
uniform float uGalGain;
uniform vec3  uMWNormal;
uniform vec3  uGalDir;
uniform float uRFar;
uniform float uRCap;
uniform int   uMaxSteps;
uniform vec4  uStreamA;    // xyz endpoint (BH frame), w = half width
uniform vec4  uStreamB;    // xyz endpoint, w = intensity (0 = off)
uniform float uStreamT;    // observed colour temperature of the stream [K]
uniform float uFrame;

const float R_ISCO = 3.0;
const float R_OUT  = 14.0;
const int BBN = ${BB_N};

vec3 bb(float T) {
  float u = clamp((log(max(T, 1.0)) - uBBlogMin) / uBBlogRange, 0.0, 1.0) * float(BBN - 1);
  int i0 = int(floor(u));
  int i1 = min(i0 + 1, BBN - 1);
  float f = u - float(i0);
  vec4 c = mix(texelFetch(uBB, ivec2(i0, 0), 0), texelFetch(uBB, ivec2(i1, 0), 0), f);
  return c.rgb * exp2(c.a);
}
vec3 bbChroma(float T) {
  float u = clamp((log(max(T, 1.0)) - uBBlogMin) / uBBlogRange, 0.0, 1.0) * float(BBN - 1);
  return texelFetch(uBB, ivec2(int(u), 0), 0).rgb;
}

// ---------------------------------------------------------------- noise
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = hash13(i);
  float b = hash13(i + vec3(1, 0, 0));
  float c = hash13(i + vec3(0, 1, 0));
  float d = hash13(i + vec3(1, 1, 0));
  float e = hash13(i + vec3(0, 0, 1));
  float g = hash13(i + vec3(1, 0, 1));
  float h = hash13(i + vec3(0, 1, 1));
  float k = hash13(i + vec3(1, 1, 1));
  return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, g, u.x), mix(h, k, u.x), u.y), u.z);
}
float fbm(vec3 p, int oct) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= oct) break;
    s += a * vnoise(p);
    n += a;
    p = p * 2.03 + vec3(17.1, 3.7, 9.2);
    a *= 0.5;
  }
  return s / n;
}

// ---------------------------------------------------------------- accretion disk
float tempProfile(float r) {
  // Novikov-Thorne (a=0):  T ~ r^-3/4 (1 - sqrt(r_in/r))^1/4, normalised at r_peak = 49/36 r_in
  float f  = pow(r, -0.75) * pow(max(1.0 - sqrt(R_ISCO / r), 0.0), 0.25);
  float rp = 4.0833333;
  float fp = pow(rp, -0.75) * pow(1.0 - sqrt(R_ISCO / rp), 0.25);
  return f / fp;
}

// Shade one crossing of the equatorial plane. Ly = photon angular momentum about +y (per unit energy at infinity).
void shadeDisk(vec3 p, float Ly, float gCam, int order, float lod, inout vec3 col, inout float trans) {
  float r = length(p.xz);
  if (r < R_ISCO || r > R_OUT) return;
  float Om = sqrt(0.5 / (r * r * r));                  // Keplerian angular velocity (c/r_s units)
  // Disk flows with dphi/dt = -Om in the atan(z,x) convention (angular momentum along +y)
  float phi = atan(p.z, p.x) + Om * uDiskTime;
  vec2 cs = vec2(cos(phi), sin(phi)) * r;
  int oct = order == 0 ? 5 : (order == 1 ? 4 : 2);
  oct = max(2, oct - int(lod));
  // turbulence: fine azimuthal streaks (orbital shear) over gentle large-scale clumping
  vec3 q = vec3(r * 2.4, cs.x * 0.42, cs.y * 0.42);
  float n1 = fbm(q, oct);
  float n2 = fbm(vec3(r * 7.5, cs.x * 0.9, cs.y * 0.9) + 11.0, max(oct - 1, 2));
  float n3 = vnoise(vec3(r * 0.8, cs.x * 0.3, cs.y * 0.3) + 5.0);
  float dens = clamp(0.5 + (n1 - 0.5) * 1.3 + (n2 - 0.5) * 0.7 + (n3 - 0.5) * 0.35, 0.0, 1.0);

  float fadeIn  = smoothstep(R_ISCO, R_ISCO + 0.3, r);
  float fadeOut = 1.0 - smoothstep(6.0, R_OUT, r);
  float alpha = clamp((0.5 + 0.7 * dens) * fadeIn * mix(fadeOut, fadeOut * fadeOut, 0.5), 0.0, 0.97);

  float Tem = uTpeak * tempProfile(r) * (0.88 + 0.22 * dens);
  float ut  = 1.0 / sqrt(1.0 - 1.5 / r);                 // emitter u^t on a circular geodesic
  float g   = gCam / (ut * (1.0 - Om * Ly));             // nu_obs / nu_emit
  vec3 I = bb(g * Tem) * uDiskGain;                      // thermal: observed = blackbody at g*T
  col += trans * alpha * I;
  trans *= 1.0 - alpha;
}

// ---------------------------------------------------------------- celestial sphere
vec3 cubeUV(vec3 d, out int face) {
  vec3 a = abs(d);
  if (a.x >= a.y && a.x >= a.z) { face = d.x > 0.0 ? 0 : 1; return vec3(d.zy / a.x, a.x); }
  if (a.y >= a.z)               { face = d.y > 0.0 ? 2 : 3; return vec3(d.xz / a.y, a.y); }
  face = d.z > 0.0 ? 4 : 5; return vec3(d.xy / a.z, a.z);
}
vec3 faceDir(int face, vec2 uv) {
  if (face == 0) return normalize(vec3(1.0, uv.y, uv.x));
  if (face == 1) return normalize(vec3(-1.0, uv.y, uv.x));
  if (face == 2) return normalize(vec3(uv.x, 1.0, uv.y));
  if (face == 3) return normalize(vec3(uv.x, -1.0, uv.y));
  if (face == 4) return normalize(vec3(uv.x, uv.y, 1.0));
  return normalize(vec3(uv.x, uv.y, -1.0));
}

// One star layer. fp = angular footprint of a sub-sample in sky space (rad).
vec3 starLayer(vec3 d, float N, float density, float seed, float fp, float g) {
  int face;
  vec3 uvw = cubeUV(d, face);
  vec2 cell = floor((uvw.xy * 0.5 + 0.5) * N);
  vec3 acc = vec3(0.0);
  float cellAng = 2.0 / N;
  for (int j = -1; j <= 1; j++)
  for (int i = -1; i <= 1; i++) {
    vec2 c = cell + vec2(i, j);
    vec3 h = hash33(vec3(c, float(face) * 131.0 + seed));
    if (h.z > density) continue;
    vec3 h2 = hash33(vec3(c.yx + 7.3, float(face) * 17.0 + seed * 3.1));
    vec2 suv = (c + 0.15 + 0.7 * h.xy) / N * 2.0 - 1.0;
    vec3 sd = faceDir(face, suv);
    float ang = length(d - sd);
    // magnitude distribution: many faint, few bright
    float mag = pow(h2.x, 7.0) * 60.0 + h2.y * 0.6;
    float Tst = 3000.0 + 9000.0 * pow(h2.z, 1.6);
    float sz = 0.00012 + 0.00008 * h2.y;
    float s2 = sz * sz + fp * fp;
    float w = exp(-0.5 * ang * ang / s2) * (sz * sz / s2);
    if (w < 1e-4) continue;
    acc += w * mag * bb(g * Tst) / max(bb(Tst).g, 1e-6) * 0.1;
  }
  return acc;
}

vec3 sky(vec3 d, float fp, float g) {
  // Milky Way band: thin disk of stars + dust lanes, faint
  float lat = dot(d, uMWNormal);
  float band = exp(-lat * lat / (2.0 * 0.11 * 0.11));
  float core = exp(-lat * lat / (2.0 * 0.04 * 0.04));
  int oct = fp > 0.01 ? 2 : (fp > 0.004 ? 3 : 5);
  float n = fbm(d * 7.0 + 3.0, oct);
  float dust = smoothstep(0.42, 0.68, fbm(d * 13.0 + 21.0, max(oct - 1, 2)));
  vec3 bulgeAxis = normalize(cross(uMWNormal, vec3(0.3, 0.1, 0.95)));
  float bulge = exp(-pow(1.0 - max(dot(d, bulgeAxis), 0.0), 2.0) * 9.0);
  float mw = (band * (0.35 + 0.9 * n) + core * 0.8 * n) * (1.0 - 0.75 * dust * core) * (0.55 + 1.6 * bulge);
  vec3 col = mw * bb(g * 5200.0) / bb(5200.0).g * uMWGain;
  // unresolved faint star haze in the band
  col += band * fbm(d * 60.0, max(oct - 2, 1)) * 0.3 * uMWGain * bb(g * 6000.0) / bb(6000.0).g;

  // Background galaxy (compact source behind the hole -> Einstein ring)
  float ga = length(d - uGalDir);
  vec3 gc = (exp(-ga * ga / (2.0 * 0.0016 * 0.0016)) * 1.0 + exp(-ga / 0.004) * 0.08) * uGalGain * bb(g * 6800.0) / bb(6800.0).g;
  col += gc;

  col += uStarGain * (starLayer(d, 70.0, 0.55, 1.0, fp, g) + starLayer(d, 240.0, 0.6, 7.0, fp, g) * 0.4);
  return col;
}

// ---------------------------------------------------------------- integrator
vec3 accel(vec3 x, float h2) {
  float r2 = dot(x, x);
  float r = sqrt(r2);
  return -1.5 * h2 * x / (r2 * r2 * r);
}

float pointSegDist(vec3 p, vec3 a, vec3 b) {
  vec3 ab = b - a;
  float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
  return length(p - a - ab * t);
}
float segSegDist(vec3 p1, vec3 q1, vec3 p2, vec3 q2) {
  vec3 d1 = q1 - p1, d2 = q2 - p2, r = p1 - p2;
  float a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  float c = dot(d1, r), b = dot(d1, d2);
  float den = a * e - b * b;
  float s = den > 1e-9 ? clamp((b * f - c * e) / den, 0.0, 1.0) : 0.0;
  float t = (b * s + f) / max(e, 1e-12);
  if (t < 0.0) { t = 0.0; s = clamp(-c / max(a, 1e-12), 0.0, 1.0); }
  else if (t > 1.0) { t = 1.0; s = clamp((b - c) / max(a, 1e-12), 0.0, 1.0); }
  return length((p1 + d1 * s) - (p2 + d2 * t));
}

// Returns radiance for camera-frame direction dc
vec3 radiance(vec3 dc, float pixAng, out float hitShadow) {
  // --- aberration: camera frame -> local static frame
  float beta = length(uCamVel);
  vec3 d = dc;
  float D = 1.0; // E_camera / E_static
  if (beta > 1e-5) {
    vec3 n = uCamVel / beta;
    float gam = 1.0 / sqrt(1.0 - beta * beta);
    float c = dot(n, dc);
    float E = gam * (1.0 - beta * c);
    vec3 kpar = gam * (beta - c) * n;
    vec3 kperp = -(dc - c * n);
    d = -(kpar + kperp) / E;
    d = normalize(d);
    D = 1.0 / E;
  }
  vec3 x = uCamPos;
  float r0 = length(x);
  vec3 rh = x / r0;
  float dr = dot(d, rh);
  float lapse = sqrt(1.0 - 1.0 / r0);
  vec3 v = dr * rh + (d - dr * rh) / lapse;
  vec3 Lv = cross(x, v);
  float h2 = dot(Lv, Lv);
  float Ly = -Lv.y;                 // physical photon travels opposite to the traced direction
  float gCam = D / lapse;           // static-frame gravitational blueshift x camera Doppler

  vec3 col = vec3(0.0);
  float trans = 1.0;
  int order = 0;
  bool escaped = false;
  float lod = log2(max(pixAng / 0.0008, 1.0));
  bool stream = uStreamB.w > 0.0;

  for (int i = 0; i < 400; i++) {
    if (i >= uMaxSteps) break;
    float r = length(x);
    float sp = length(v);
    float dt = 0.075 * r / max(sp, 1.0);
    if (r > 20.0) dt *= 1.6;
    float ds = 1e9;
    if (stream) {
      ds = pointSegDist(x, uStreamA.xyz, uStreamB.xyz);
      dt = min(dt, max(0.45 * ds, 0.25 * uStreamA.w) / sp);
    }
    vec3 k1x = v,                    k1v = accel(x, h2);
    vec3 k2x = v + 0.5 * dt * k1v,   k2v = accel(x + 0.5 * dt * k1x, h2);
    vec3 k3x = v + 0.5 * dt * k2v,   k3v = accel(x + 0.5 * dt * k2x, h2);
    vec3 k4x = v + dt * k3v,         k4v = accel(x + dt * k3x, h2);
    vec3 xn = x + dt / 6.0 * (k1x + 2.0 * k2x + 2.0 * k3x + k4x);
    vec3 vn = v + dt / 6.0 * (k1v + 2.0 * k2v + 2.0 * k3v + k4v);

    if (stream) {
      float dd = segSegDist(x, xn, uStreamA.xyz, uStreamB.xyz);
      float w = uStreamA.w;
      float seg = length(xn - x);
      float k = exp(-dd * dd / (w * w)) * min(seg, 1.772 * w) / w;
      col += trans * k * uStreamB.w * bb(uStreamT);
    }

    if (x.y * xn.y < 0.0) {
      float f = x.y / (x.y - xn.y);
      vec3 p = mix(x, xn, f);
      shadeDisk(p, Ly, gCam, order, lod, col, trans);
      order++;
      if (trans < 0.004) break;
    }
    x = xn;
    v = vn;
    float rn = length(x);
    if (rn < uRCap) break;
    if (rn > uRFar && dot(x, v) > 0.0) { escaped = true; break; }
  }
  vec3 ed = normalize(v);
  // sky-space footprint of this sub-sample (lensing magnification enters here)
  vec3 ex = dFdx(ed), ey = dFdy(ed);
  float fp = clamp(0.5 * max(length(ex), length(ey)), pixAng * 0.25, 0.03);
  hitShadow = escaped ? 0.0 : 1.0;
  if (escaped && trans > 0.004) col += trans * sky(ed, fp, gCam);
  return col;
}

void main() {
  vec3 dxv = dFdx(vDir), dyv = dFdy(vDir);
  float pixAng = length(dxv) / length(vDir);
  vec3 acc = vec3(0.0);
  float sh = 0.0;
  for (int s = 0; s < 16; s++) {
    if (s >= uSpp) break;
    vec2 o;
    if (uSpp == 1) o = vec2(0.0);
    else if (uSpp == 4) {
      o = s == 0 ? vec2(-0.125, -0.375) : s == 1 ? vec2(0.375, -0.125) : s == 2 ? vec2(0.125, 0.375) : vec2(-0.375, 0.125);
    } else {
      // R2 low-discrepancy sequence
      o = fract(vec2(0.5) + float(s) * vec2(0.7548776662, 0.5698402910)) - 0.5;
    }
    vec3 dc = normalize(vDir + dxv * o.x + dyv * o.y);
    float hs;
    acc += radiance(dc, pixAng, hs);
    sh += hs;
  }
  acc /= float(uSpp);
  outColor = vec4(acc, 1.0);
}
`;
