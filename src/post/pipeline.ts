// HDR pipeline: MSAA HalfFloat main pass with a float depth texture (logarithmic depth),
// a linear-depth/colour copy for the water, horizon-based AO applied to opaques only, the
// ocean pass, the particle pass, selective (emissive-threshold) bloom, cinematic DOF,
// underwater absorption + god rays, then ACES filmic tonemapping, seeded grain, vignette and
// edge-only chromatic aberration.
import * as THREE from 'three';
import { FullscreenPass, rawPass } from '../util/fullscreen';
import { OCEAN_LAYER } from '../ocean/ocean';

export const PARTICLE_LAYER = 3;

const HEAD = 'precision highp float; precision highp int;\nin vec2 vUv;\n';

const COPY_FRAG = `${HEAD}
uniform sampler2D uColor; uniform sampler2D uDepth;
uniform float uFar; uniform float uOrtho; uniform float uNear;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  oColor = texture(uColor, vUv);
  float d = texture(uDepth, vUv).r;
  float lin = uOrtho > 0.5 ? uNear + d * (uFar - uNear) : exp2(d * log2(uFar + 1.0)) - 1.0;
  if (d >= 0.99999) lin = 1e6;
  oDepth = vec4(lin, 0.0, 0.0, 1.0);
}`;

const AO_FRAG = `${HEAD}
uniform sampler2D uDepth; uniform mat4 uProjInv; uniform mat4 uProj; uniform vec2 uTexel; uniform float uRadius; uniform float uFrame;
out vec4 oAO;
vec3 viewPos(vec2 uv) {
  float z = texture(uDepth, uv).r;
  vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 dir = v.xyz / v.w;
  return dir / -dir.z * z;
}
float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  float z = texture(uDepth, vUv).r;
  if (z > 5000.0) { oAO = vec4(1.0); return; }
  vec3 P = viewPos(vUv);
  vec3 N = normalize(cross(dFdx(P), dFdy(P)));
  float rad = uRadius;
  // project radius to screen
  vec4 pr = uProj * vec4(P + vec3(rad, 0.0, 0.0), 1.0);
  vec4 pc = uProj * vec4(P, 1.0);
  float sr = clamp(abs(pr.x / pr.w - pc.x / pc.w) * 0.5, 0.002, 0.08);
  float occ = 0.0;
  float rot = h12(gl_FragCoord.xy) * 6.2831;
  const int DIRS = 6; const int STEPS = 4;
  for (int d = 0; d < DIRS; d++) {
    float a = rot + float(d) * 6.2831 / float(DIRS);
    vec2 dir = vec2(cos(a), sin(a));
    float maxH = -1.0;
    for (int s = 1; s <= STEPS; s++) {
      vec2 uv = vUv + dir * sr * (float(s) / float(STEPS));
      vec3 S = viewPos(uv);
      vec3 D = S - P;
      float l = length(D);
      if (l > rad * 1.5) continue;
      float h = dot(D / l, N);
      maxH = max(maxH, h);
    }
    occ += clamp(maxH, 0.0, 1.0);
  }
  occ /= float(DIRS);
  oAO = vec4(vec3(1.0 - occ * 0.75), 1.0);
}`;

const AO_APPLY = `${HEAD}
uniform sampler2D uAO; uniform vec2 uTexel;
out vec4 o;
void main() {
  float a = 0.0; float w = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { a += texture(uAO, vUv + vec2(x, y) * uTexel).r; w += 1.0; }
  o = vec4(vec3(a / w), 1.0);
}`;

const BLOOM_PRE = `${HEAD}
uniform sampler2D uSrc; uniform float uThreshold; uniform vec2 uTexel;
out vec4 o;
void main() {
  vec3 c = vec3(0.0);
  c += texture(uSrc, vUv + uTexel * vec2(-1, -1)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(1, -1)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(-1, 1)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(1, 1)).rgb;
  c *= 0.25;
  c = min(c, vec3(400.0));
  float br = max(c.r, max(c.g, c.b));
  float knee = uThreshold * 0.5;
  float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-5);
  float contrib = max(soft, br - uThreshold) / max(br, 1e-5);
  o = vec4(c * contrib, 1.0);
}`;
const BLOOM_DOWN = `${HEAD}
uniform sampler2D uSrc; uniform vec2 uTexel;
out vec4 o;
void main() {
  vec3 a = texture(uSrc, vUv + uTexel * vec2(-2, -2)).rgb, b = texture(uSrc, vUv + uTexel * vec2(0, -2)).rgb, c = texture(uSrc, vUv + uTexel * vec2(2, -2)).rgb;
  vec3 d = texture(uSrc, vUv + uTexel * vec2(-2, 0)).rgb, e = texture(uSrc, vUv).rgb, f = texture(uSrc, vUv + uTexel * vec2(2, 0)).rgb;
  vec3 g = texture(uSrc, vUv + uTexel * vec2(-2, 2)).rgb, h = texture(uSrc, vUv + uTexel * vec2(0, 2)).rgb, i = texture(uSrc, vUv + uTexel * vec2(2, 2)).rgb;
  vec3 j = texture(uSrc, vUv + uTexel * vec2(-1, -1)).rgb, k = texture(uSrc, vUv + uTexel * vec2(1, -1)).rgb;
  vec3 l = texture(uSrc, vUv + uTexel * vec2(-1, 1)).rgb, m = texture(uSrc, vUv + uTexel * vec2(1, 1)).rgb;
  vec3 r = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  o = vec4(r, 1.0);
}`;
const BLOOM_UP = `${HEAD}
uniform sampler2D uSrc; uniform sampler2D uBase; uniform vec2 uTexel; uniform float uRadius;
out vec4 o;
void main() {
  vec3 s = vec3(0.0);
  s += texture(uSrc, vUv + uTexel * vec2(-1, -1) * uRadius).rgb;
  s += texture(uSrc, vUv + uTexel * vec2(0, -1) * uRadius).rgb * 2.0;
  s += texture(uSrc, vUv + uTexel * vec2(1, -1) * uRadius).rgb;
  s += texture(uSrc, vUv + uTexel * vec2(-1, 0) * uRadius).rgb * 2.0;
  s += texture(uSrc, vUv).rgb * 4.0;
  s += texture(uSrc, vUv + uTexel * vec2(1, 0) * uRadius).rgb * 2.0;
  s += texture(uSrc, vUv + uTexel * vec2(-1, 1) * uRadius).rgb;
  s += texture(uSrc, vUv + uTexel * vec2(0, 1) * uRadius).rgb * 2.0;
  s += texture(uSrc, vUv + uTexel * vec2(1, 1) * uRadius).rgb;
  o = vec4(texture(uBase, vUv).rgb + s / 16.0, 1.0);
}`;

const DOF_FRAG = `${HEAD}
uniform sampler2D uColor; uniform sampler2D uDepth; uniform float uFocus; uniform float uAperture; uniform vec2 uTexel;
out vec4 o;
float coc(float z) { float c = abs(z - uFocus) / max(z, 0.1) * uAperture; if (z < uFocus) c *= 0.45; return clamp(c, 0.0, 1.0); }
void main() {
  float z = texture(uDepth, vUv).r;
  float c = coc(min(z, 20000.0));
  vec3 acc = texture(uColor, vUv).rgb; float w = 1.0;
  const int N = 16;
  for (int i = 0; i < N; i++) {
    float a = float(i) * 2.39996;
    float r = sqrt(float(i) + 0.5) / sqrt(float(N));
    vec2 off = vec2(cos(a), sin(a)) * r * c * 14.0 * uTexel;
    float zs = texture(uDepth, vUv + off).r;
    float cs = coc(min(zs, 20000.0));
    float ww = cs >= c * r ? 1.0 : cs;
    acc += texture(uColor, vUv + off).rgb * ww; w += ww;
  }
  o = vec4(acc / w, c);
}`;

const COMPOSITE = `${HEAD}
uniform sampler2D uScene; uniform sampler2D uBloom; uniform sampler2D uDof; uniform sampler2D uDepth;
uniform float uExposure; uniform float uBloomStrength; uniform float uDofOn; uniform float uGrainT; uniform float uGrain;
uniform vec2 uRes; uniform float uUnder; uniform vec3 uGodLight; uniform float uGodI; uniform float uVignette; uniform float uCA; uniform float uDebugRaw;
out vec4 o;
vec3 aces(vec3 x) {
  const mat3 ACESIn = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 ACESOut = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  x = ACESIn * x;
  vec3 a = x * (x + 0.0245786) - 0.000090537;
  vec3 b = x * (0.983729 * x + 0.4329510) + 0.238081;
  return clamp(ACESOut * (a / b), 0.0, 1.0);
}
float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 uv = vUv;
  if (uDebugRaw > 0.5) {
    // ?debug=clip: no tonemapping, so pure magenta / cyan markers stay exactly pure
    vec3 raw = texture(uScene, uv).rgb;
    bool marker = (raw.r > 0.99 && raw.g < 0.01 && raw.b > 0.99) || (raw.r < 0.01 && raw.g > 0.99 && raw.b > 0.99);
    o = vec4(marker ? raw : clamp(raw * uExposure * 4.0, 0.0, 0.9) * vec3(0.9, 0.85, 0.85), 1.0);
    return;
  }
  vec2 cc = uv - 0.5;
  float r2 = dot(cc, cc);
  if (uUnder > 0.5) uv += vec2(sin(uv.y * 40.0 + uGrainT * 2.0), cos(uv.x * 37.0 + uGrainT * 1.7)) * 0.0015;
  // chromatic aberration only towards the edges
  float ca = uCA * smoothstep(0.08, 0.5, r2);
  vec3 col;
  col.r = texture(uScene, uv + cc * ca).r;
  col.g = texture(uScene, uv).g;
  col.b = texture(uScene, uv - cc * ca).b;
  if (uDofOn > 0.5) { vec4 d = texture(uDof, uv); col = mix(col, d.rgb, smoothstep(0.05, 0.4, d.a)); }
  col += texture(uBloom, uv).rgb * uBloomStrength;
  if (uUnder > 0.5) {
    float z = min(texture(uDepth, uv).r, 400.0);
    vec3 absorb = vec3(0.45, 0.09, 0.06);
    vec3 fogc = vec3(0.0016, 0.0068, 0.0092) * (1.0 + uGodI * 0.2) * (0.6 + 0.8 * smoothstep(0.0, 1.0, uv.y));
    col = col * exp(-absorb * z * 0.12) + fogc * (1.0 - exp(-z * 0.06));
    // god rays: radial march towards the light's screen position
    if (uGodI > 0.0) {
      vec2 dl = (uGodLight.xy - uv) / 24.0;
      float acc = 0.0; vec2 p = uv;
      for (int i = 0; i < 24; i++) { p += dl; acc += h12(floor(p * vec2(90.0, 20.0)) + floor(uGrainT * 2.0)) * 0.3 + 0.7 * smoothstep(0.6, 1.0, sin(p.x * 60.0 + uGrainT) * 0.5 + 0.5); }
      col += vec3(0.6, 0.85, 1.0) * acc / 24.0 * uGodI * 0.004 * exp(-length(uv - uGodLight.xy) * 2.0);
    }
  }
  col *= uExposure;
  col = aces(col);
  // vignette
  col *= mix(1.0, 1.0 - uVignette, smoothstep(0.15, 0.75, r2 * 1.6));
  col = toSRGB(col);
  // film grain, seeded by timeline time (deterministic)
  float g = h12(gl_FragCoord.xy + fract(uGrainT * 13.17) * 1000.0) - 0.5;
  col += g * uGrain * (0.6 + 0.4 * (1.0 - dot(col, vec3(0.33))));
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

export interface PostSettings {
  exposure: number;
  bloom: number;
  dof: boolean;
  focus: number;
  aperture: number;
  grain: number;
  ao: boolean;
  vignette: number;
  ca: number;
}

export class Pipeline {
  main: THREE.WebGLRenderTarget;
  copy: THREE.WebGLRenderTarget;
  aoRT: THREE.WebGLRenderTarget;
  dofRT: THREE.WebGLRenderTarget;
  bloomDown: THREE.WebGLRenderTarget[] = [];
  bloomUp: THREE.WebGLRenderTarget[] = [];
  private pass = new FullscreenPass();
  private copyMat = rawPass(COPY_FRAG, { uColor: { value: null }, uDepth: { value: null }, uFar: { value: 40000 }, uOrtho: { value: 0 }, uNear: { value: 0.1 } });
  private aoMat = rawPass(AO_FRAG, { uDepth: { value: null }, uProjInv: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1.2 }, uFrame: { value: 0 } });
  private aoApply = rawPass(AO_APPLY, { uAO: { value: null }, uTexel: { value: new THREE.Vector2() } });
  private preMat = rawPass(BLOOM_PRE, { uSrc: { value: null }, uThreshold: { value: 1 }, uTexel: { value: new THREE.Vector2() } });
  private downMat = rawPass(BLOOM_DOWN, { uSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
  private upMat = rawPass(BLOOM_UP, { uSrc: { value: null }, uBase: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1 } });
  private dofMat = rawPass(DOF_FRAG, { uColor: { value: null }, uDepth: { value: null }, uFocus: { value: 50 }, uAperture: { value: 1 }, uTexel: { value: new THREE.Vector2() } });
  readonly compMat = rawPass(COMPOSITE, {
    uScene: { value: null }, uBloom: { value: null }, uDof: { value: null }, uDepth: { value: null },
    uExposure: { value: 1 }, uBloomStrength: { value: 0.6 }, uDofOn: { value: 0 }, uGrainT: { value: 0 }, uGrain: { value: 0.03 },
    uRes: { value: new THREE.Vector2() }, uUnder: { value: 0 }, uGodLight: { value: new THREE.Vector3() }, uGodI: { value: 0 },
    uVignette: { value: 0.35 }, uCA: { value: 0.004 }, uDebugRaw: { value: 0 },
  });
  width = 1; height = 1;
  samples = 4;
  renderScale = 1;
  settings: PostSettings = { exposure: 1, bloom: 0.22, dof: false, focus: 60, aperture: 1, grain: 0.025, ao: true, vignette: 0.35, ca: 0.004 };
  info = { calls: 0, triangles: 0 };

  constructor(private renderer: THREE.WebGLRenderer) {
    this.main = this.makeMain(4, 4);
    this.copy = new THREE.WebGLRenderTarget(4, 4, { count: 2, type: THREE.HalfFloatType, depthBuffer: false });
    this.copy.textures[1].type = THREE.FloatType;
    this.copy.textures[1].format = THREE.RedFormat;
    this.copy.textures[1].internalFormat = 'R32F';
    this.copy.textures[1].minFilter = this.copy.textures[1].magFilter = THREE.NearestFilter;
    this.aoRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedByteType, depthBuffer: false });
    this.dofRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    for (let i = 0; i < 6; i++) {
      this.bloomDown.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
      this.bloomUp.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    }
  }
  private makeMain(w: number, h: number): THREE.WebGLRenderTarget {
    const depth = new THREE.DepthTexture(w, h, THREE.FloatType);
    depth.format = THREE.DepthFormat;
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples, depthTexture: depth, depthBuffer: true });
    rt.texture.minFilter = THREE.LinearFilter;
    rt.texture.generateMipmaps = false;
    return rt;
  }
  setSize(w: number, h: number): void {
    const sw = Math.max(2, Math.round(w * this.renderScale)), sh = Math.max(2, Math.round(h * this.renderScale));
    this.width = sw; this.height = sh;
    if (this.main.samples !== this.samples) { this.main.dispose(); this.main = this.makeMain(sw, sh); }
    this.main.setSize(sw, sh);
    this.copy.setSize(sw, sh);
    this.aoRT.setSize(Math.max(2, sw >> 1), Math.max(2, sh >> 1));
    this.dofRT.setSize(Math.max(2, sw >> 1), Math.max(2, sh >> 1));
    let bw = sw >> 1, bh = sh >> 1;
    for (let i = 0; i < 6; i++) {
      this.bloomDown[i].setSize(Math.max(2, bw), Math.max(2, bh));
      this.bloomUp[i].setSize(Math.max(2, bw), Math.max(2, bh));
      bw >>= 1; bh >>= 1;
    }
    this.compMat.uniforms.uRes.value.set(sw, sh);
  }

  /** Render one frame. `beforeWater` lets the caller set ocean uniforms that depend on the copy. */
  render(scene: THREE.Scene, camera: THREE.Camera, hooks: { beforeWater: (sceneColor: THREE.Texture, depth: THREE.Texture) => void; reflection: () => void }): void {
    const r = this.renderer;
    const st = this.settings;
    r.info.autoReset = false;
    r.info.reset();
    hooks.reflection();
    const cam = camera as THREE.PerspectiveCamera;
    const prevMask = camera.layers.mask;
    // 1. opaque world (sky, ship, ice, boats ...)
    camera.layers.set(0);
    r.setRenderTarget(this.main);
    r.setClearColor(0x000000, 1);
    r.clear(true, true, true);
    r.render(scene, camera);
    // 2. copy colour + linear depth
    const isOrtho = (camera as THREE.OrthographicCamera).isOrthographicCamera ? 1 : 0;
    this.copyMat.uniforms.uColor.value = this.main.texture;
    this.copyMat.uniforms.uDepth.value = this.main.depthTexture;
    this.copyMat.uniforms.uFar.value = cam.far;
    this.copyMat.uniforms.uNear.value = cam.near;
    this.copyMat.uniforms.uOrtho.value = isOrtho;
    this.pass.render(r, this.copyMat, this.copy);
    // 3. AO on opaques only, multiplied into the main target
    if (st.ao && !isOrtho) {
      const u = this.aoMat.uniforms;
      u.uDepth.value = this.copy.textures[1];
      u.uProjInv.value.copy(cam.projectionMatrixInverse);
      u.uProj.value.copy(cam.projectionMatrix);
      u.uTexel.value.set(1 / this.aoRT.width, 1 / this.aoRT.height);
      this.pass.render(r, this.aoMat, this.aoRT);
      this.aoApply.uniforms.uAO.value = this.aoRT.texture;
      this.aoApply.uniforms.uTexel.value.set(1 / this.aoRT.width, 1 / this.aoRT.height);
      this.aoApply.blending = THREE.CustomBlending;
      this.aoApply.blendSrc = THREE.DstColorFactor;
      this.aoApply.blendDst = THREE.ZeroFactor;
      this.aoApply.transparent = true;
      r.autoClear = false;
      this.pass.render(r, this.aoApply, this.main);
    }
    // 4. water
    hooks.beforeWater(this.copy.textures[0], this.copy.textures[1]);
    r.autoClear = false;
    camera.layers.set(OCEAN_LAYER);
    r.setRenderTarget(this.main);
    r.render(scene, camera);
    // 5. particles / transparent fx
    camera.layers.set(PARTICLE_LAYER);
    r.render(scene, camera);
    r.autoClear = true;
    camera.layers.mask = prevMask;
    // 6. bloom
    const src = this.main.texture;
    this.preMat.uniforms.uSrc.value = src;
    this.preMat.uniforms.uThreshold.value = 3.0 / Math.max(st.exposure, 0.05);
    this.preMat.uniforms.uTexel.value.set(1 / this.width, 1 / this.height);
    this.pass.render(r, this.preMat, this.bloomDown[0]);
    for (let i = 1; i < 6; i++) {
      this.downMat.uniforms.uSrc.value = this.bloomDown[i - 1].texture;
      this.downMat.uniforms.uTexel.value.set(1 / this.bloomDown[i - 1].width, 1 / this.bloomDown[i - 1].height);
      this.pass.render(r, this.downMat, this.bloomDown[i]);
    }
    let up = this.bloomDown[5];
    for (let i = 4; i >= 0; i--) {
      this.upMat.uniforms.uSrc.value = up.texture;
      this.upMat.uniforms.uBase.value = this.bloomDown[i].texture;
      this.upMat.uniforms.uTexel.value.set(1 / up.width, 1 / up.height);
      this.pass.render(r, this.upMat, this.bloomUp[i]);
      up = this.bloomUp[i];
    }
    // 7. DOF
    if (st.dof && !isOrtho) {
      const u = this.dofMat.uniforms;
      u.uColor.value = this.main.texture;
      u.uDepth.value = this.copy.textures[1];
      u.uFocus.value = st.focus;
      u.uAperture.value = st.aperture;
      u.uTexel.value.set(1 / this.width, 1 / this.height);
      this.pass.render(r, this.dofMat, this.dofRT);
    }
    // 8. composite to screen
    const c = this.compMat.uniforms;
    c.uScene.value = this.main.texture;
    c.uBloom.value = this.bloomUp[0].texture;
    c.uDof.value = this.dofRT.texture;
    c.uDepth.value = this.copy.textures[1];
    c.uExposure.value = st.exposure;
    c.uBloomStrength.value = st.bloom;
    c.uDofOn.value = st.dof && !isOrtho ? 1 : 0;
    c.uGrain.value = st.grain;
    c.uVignette.value = st.vignette;
    c.uCA.value = st.ca;
    this.pass.render(r, this.compMat, null);
    this.info.calls = r.info.render.calls;
    this.info.triangles = r.info.render.triangles;
  }
}
