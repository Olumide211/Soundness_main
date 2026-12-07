import * as THREE from 'three';

const fsVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// 13-tap downsample (Jimenez, "Next generation post processing in Call of Duty")
const downFrag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uFirst;
vec3 s(vec2 o) { return texture2D(tSrc, vUv + o * uTexel).rgb; }
vec3 karis(vec3 c) { return c / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.25); }
void main() {
  vec3 a = s(vec2(-2, 2)), b = s(vec2(0, 2)), c = s(vec2(2, 2));
  vec3 d = s(vec2(-2, 0)), e = s(vec2(0, 0)), f = s(vec2(2, 0));
  vec3 g = s(vec2(-2, -2)), h = s(vec2(0, -2)), i = s(vec2(2, -2));
  vec3 j = s(vec2(-1, 1)), k = s(vec2(1, 1)), l = s(vec2(-1, -1)), m = s(vec2(1, -1));
  vec3 o;
  if (uFirst > 0.5) {
    // Karis average on the first level suppresses fireflies (single hot pixels)
    o = karis((j + k + l + m) * 0.25) * 0.5 + karis((a + b + d + e) * 0.25) * 0.125 + karis((b + c + e + f) * 0.25) * 0.125
      + karis((d + e + g + h) * 0.25) * 0.125 + karis((e + f + h + i) * 0.25) * 0.125;
  } else {
    o = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  gl_FragColor = vec4(max(o, 0.0), 1.0);
}
`;

const upFrag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uRadius;
vec3 s(vec2 o) { return texture2D(tSrc, vUv + o * uTexel * uRadius).rgb; }
void main() {
  vec3 o = s(vec2(0)) * 4.0 + (s(vec2(-1,0)) + s(vec2(1,0)) + s(vec2(0,-1)) + s(vec2(0,1))) * 2.0
         + s(vec2(-1,-1)) + s(vec2(1,-1)) + s(vec2(-1,1)) + s(vec2(1,1));
  gl_FragColor = vec4(o / 16.0, 1.0);
}
`;

const compFrag = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform vec2 uRes;
uniform float uExposure;
uniform float uBloom;
uniform float uFade;
uniform float uFrame;
uniform float uGrain;
uniform float uVignette;
uniform float uCrack;      // 0 = no helmet overlay, >0 = first-person cracked visor
uniform float uCrackGrow;  // crack propagation 0..1
uniform float uFrost;      // frost / blood film on the visor 0..1
uniform float uRedTint;

vec2 hash22(vec2 p) {
  vec3 a = fract(p.xyx * vec3(123.34, 234.34, 345.65));
  a += dot(a, a + 34.45);
  return fract(vec2(a.x * a.y, a.y * a.z));
}
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x),f.y); }
float fbm2(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.1+7.3; a*=.5;} return s; }

// Voronoi cracks: returns (edge distance, cell id)
vec3 voro(vec2 p) {
  vec2 n = floor(p), f = fract(p);
  vec2 mg, mr; float md = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(i, j); vec2 o = hash22(n + g); vec2 r = g + o - f;
    float d = dot(r, r); if (d < md) { md = d; mr = r; mg = g; }
  }
  md = 8.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 g = mg + vec2(i, j); vec2 o = hash22(n + g); vec2 r = g + o - f;
    if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
  }
  return vec3(md, hash12(n + mg), hash12(n + mg + 3.1));
}

vec3 aces(vec3 x) {
  // ACES fitted (Stephen Hill): sRGB -> AP1-ish, RRT+ODT fit, back to sRGB
  const mat3 i = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 o = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  x = i * x;
  vec3 a = x * (x + 0.0245786) - 0.000090537;
  vec3 b = x * (0.983729 * x + 0.4329510) + 0.238081;
  return clamp(o * (a / b), 0.0, 1.0);
}
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

void main() {
  vec2 uv = vUv;
  vec2 px = uv * uRes;
  float aspect = uRes.x / uRes.y;
  vec2 cp = (uv - 0.5) * vec2(aspect, 1.0);
  float crackLine = 0.0;
  float rim = 0.0;
  vec3 shardTint = vec3(1.0);
  if (uCrack > 0.0) {
    // helmet rim: rounded visor opening
    vec2 q = cp * vec2(1.0, 0.92);
    float rr = length(q * vec2(1.25, 1.0));
    rim = smoothstep(0.42, 0.62, rr + 0.04 * fbm2(cp * 6.0));
    // laminated visor glass: radial cracks from an impact point + concentric ring cracks,
    // a blown-out hole at the impact (that glass left with the shards) and refraction per shard
    vec2 imp = vec2(0.16, 0.11);
    vec2 d = cp - imp;
    float rd = length(d);
    float an = atan(d.y, d.x);
    float reach = uCrackGrow;
    float hole = 0.085 + 0.02 * sin(an * 5.0) + 0.015 * sin(an * 11.0 + 1.0);
    float lines = 0.0;
    float px1 = 1.0 / uRes.y;
    for (int i = 0; i < 18; i++) {
      float fi = float(i);
      float ai = hash12(vec2(fi, 3.7)) * 6.2832;
      float len = 0.25 + 0.85 * hash12(vec2(fi, 9.1));
      float kink = floor(rd * 7.0 + hash12(vec2(fi, 4.4)) * 3.0);
      float wob = (hash12(vec2(fi, kink)) - 0.5) * 0.07 / (rd * 4.0 + 0.5) + 0.06 * (hash12(vec2(fi, 1.3)) - 0.5);
      float da = abs(mod(an - ai - wob + 3.14159, 6.28318) - 3.14159) * rd;
      float w = px1 * (1.1 + 1.5 * hash12(vec2(fi, 5.5))) * (1.0 - 0.5 * rd / len);
      lines = max(lines, (1.0 - smoothstep(0.0, w, da)) * step(rd, len * reach) * step(hole, rd));
    }
    for (int k = 0; k < 6; k++) {
      float fk = float(k);
      float rk = hole + 0.05 + 0.075 * fk + 0.03 * hash12(vec2(fk, 2.2));
      float dr = abs(rd - rk - 0.012 * sin(an * 6.0 + fk * 1.7));
      float arc = smoothstep(0.35, 0.45, fract(an / 6.2832 * (2.0 + fk) + hash12(vec2(fk, 8.8))));
      lines = max(lines, (1.0 - smoothstep(0.0, px1 * 1.3, dr)) * arc * step(rk, reach * 0.9) * 0.8);
    }
    // crushed glass right around the hole
    float crush = smoothstep(hole + 0.035, hole, rd) * step(hole, rd);
    vec3 vc = voro(cp * 70.0);
    lines = max(lines, crush * (1.0 - smoothstep(0.0, 1.2 * fwidth(vc.x), vc.x)));
    crackLine = lines;
    vec2 off = (vec2(hash12(floor(vec2(an * 3.0, rd * 9.0))), hash12(floor(vec2(an * 3.0, rd * 9.0)) + 4.0)) - 0.5) * 0.008 * step(hole, rd);
    uv += off;
    shardTint = mix(vec3(1.0), vec3(1.0, 0.9, 0.78), step(hole, rd) * 0.35);
  }
  vec3 col = texture2D(tScene, uv).rgb;
  vec3 bl = texture2D(tBloom, uv).rgb / 7.0;
  col = mix(col, bl, uBloom);
  col *= uExposure * shardTint;
  if (uCrack > 0.0) {
    // light scattered by the crack faces picks up the surrounding brightness
    float lum = dot(bl, vec3(0.2126, 0.7152, 0.0722)) * uExposure;
    // glass faces catch the light of the shrinking circle: use the heavily blurred scene as the source
    vec3 wide = texture2D(tBloom, vec2(0.5)).rgb / 7.0 * uExposure;
    float amb = dot(wide, vec3(0.2126, 0.7152, 0.0722));
    col += crackLine * (0.035 + 1.4 * lum + 1.2 * amb) * vec3(1.0, 0.97, 0.93);
    // frozen blood & frost film near the rim
    float fr = fbm2(cp * 9.0 + 2.0);
    float film = smoothstep(0.55, 0.85, fr + rim * 0.6) * uFrost;
    col = mix(col, col * vec3(0.55, 0.08, 0.06) + vec3(0.05, 0.004, 0.003) * (0.3 + 2.0 * lum + 3.0 * amb), film * 0.85);
    col *= 1.0 - rim * 0.985;
    col += rim * (1.0 - rim) * 4.0 * vec3(0.05, 0.045, 0.04) * (0.2 + 3.0 * amb);
  }
  col *= mix(vec3(1.0), vec3(1.0, 0.45, 0.35), uRedTint);
  // vignette
  float v = length(cp * vec2(1.0, 0.85));
  col *= mix(1.0, smoothstep(0.95, 0.25, v), uVignette);
  col = aces(col);
  col = srgb(col);
  // film grain + dither (deterministic per frame)
  float n1 = hash12(px + fract(uFrame * 0.618) * 913.0);
  float n2 = hash12(px * 1.37 + fract(uFrame * 0.414) * 517.0);
  col += (n1 + n2 - 1.0) * (1.0 / 255.0);
  col += (n1 - 0.5) * uGrain * (0.25 + 0.75 * (1.0 - col));
  col *= uFade;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export type PostParams = {
  exposure: number;
  bloom: number;
  fade: number;
  frame: number;
  grain: number;
  vignette: number;
  crack: number;
  crackGrow: number;
  frost: number;
  redTint: number;
};

export class Post {
  gl: THREE.WebGLRenderer;
  scene: THREE.WebGLRenderTarget;
  mips: THREE.WebGLRenderTarget[] = [];
  ups: THREE.WebGLRenderTarget[] = [];
  quad: THREE.Mesh;
  cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  qscene = new THREE.Scene();
  down: THREE.ShaderMaterial;
  up: THREE.ShaderMaterial;
  comp: THREE.ShaderMaterial;
  w: number;
  h: number;

  constructor(gl: THREE.WebGLRenderer, w: number, h: number) {
    this.gl = gl;
    this.w = w;
    this.h = h;
    this.scene = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthBuffer: true,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    let mw = w, mh = h;
    for (let i = 0; i < 7; i++) {
      mw = Math.max(1, Math.floor(mw / 2));
      mh = Math.max(1, Math.floor(mh / 2));
      const o = {type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter};
      this.mips.push(new THREE.WebGLRenderTarget(mw, mh, o));
      this.ups.push(new THREE.WebGLRenderTarget(mw, mh, o));
    }
    this.down = new THREE.ShaderMaterial({vertexShader: fsVert, fragmentShader: downFrag, uniforms: {tSrc: {value: null}, uTexel: {value: new THREE.Vector2()}, uFirst: {value: 0}}, depthTest: false, depthWrite: false});
    this.up = new THREE.ShaderMaterial({vertexShader: fsVert, fragmentShader: upFrag, uniforms: {tSrc: {value: null}, uTexel: {value: new THREE.Vector2()}, uRadius: {value: 1}}, depthTest: false, depthWrite: false});
    this.comp = new THREE.ShaderMaterial({
      vertexShader: fsVert,
      fragmentShader: compFrag,
      uniforms: {
        tScene: {value: null}, tBloom: {value: null}, uRes: {value: new THREE.Vector2(w, h)},
        uExposure: {value: 1}, uBloom: {value: 0.08}, uFade: {value: 1}, uFrame: {value: 0}, uGrain: {value: 0.02},
        uVignette: {value: 0.6}, uCrack: {value: 0}, uCrackGrow: {value: 0}, uFrost: {value: 0}, uRedTint: {value: 0},
      },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.down);
    this.quad.frustumCulled = false;
    this.qscene.add(this.quad);
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.gl.setRenderTarget(target);
    this.gl.render(this.qscene, this.cam);
  }

  /** Bloom + tonemap the HDR scene target into the given canvas viewport (pixels, origin bottom-left). */
  finish(p: PostParams, vx: number, vy: number) {
    const gl = this.gl;
    // downsample chain
    let src: THREE.Texture = this.scene.texture;
    let sw = this.w, sh = this.h;
    for (let i = 0; i < this.mips.length; i++) {
      this.down.uniforms.tSrc.value = src;
      this.down.uniforms.uTexel.value.set(1 / sw, 1 / sh);
      this.down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.pass(this.down, this.mips[i]);
      src = this.mips[i].texture;
      sw = this.mips[i].width;
      sh = this.mips[i].height;
    }
    // upsample, accumulating each level (tent filter)
    let acc: THREE.Texture = this.mips[this.mips.length - 1].texture;
    for (let i = this.mips.length - 2; i >= 0; i--) {
      // ups[i] = mip[i] + upsample(acc)
      this.up.uniforms.tSrc.value = acc;
      const t = this.mips[i + 1];
      this.up.uniforms.uTexel.value.set(1 / t.width, 1 / t.height);
      this.up.uniforms.uRadius.value = 1.0;
      this.up.blending = THREE.NoBlending;
      this.pass(this.up, this.ups[i]);
      // add the level itself
      this.down.uniforms.tSrc.value = this.mips[i].texture;
      // simple copy-add via upsample shader with radius 0
      this.up.uniforms.tSrc.value = this.mips[i].texture;
      this.up.uniforms.uRadius.value = 0.0;
      this.up.blending = THREE.AdditiveBlending;
      this.up.transparent = true;
      this.pass(this.up, this.ups[i]);
      this.up.blending = THREE.NoBlending;
      this.up.transparent = false;
      acc = this.ups[i].texture;
    }
    const u = this.comp.uniforms;
    u.tScene.value = this.scene.texture;
    u.tBloom.value = acc;
    u.uRes.value.set(this.w, this.h);
    u.uExposure.value = p.exposure;
    u.uBloom.value = p.bloom;
    u.uFade.value = p.fade;
    u.uFrame.value = p.frame;
    u.uGrain.value = p.grain;
    u.uVignette.value = p.vignette;
    u.uCrack.value = p.crack;
    u.uCrackGrow.value = p.crackGrow;
    u.uFrost.value = p.frost;
    u.uRedTint.value = p.redTint;
    gl.setRenderTarget(null);
    gl.setViewport(vx, vy, this.w, this.h);
    gl.setScissor(vx, vy, this.w, this.h);
    gl.setScissorTest(true);
    this.quad.material = this.comp;
    gl.render(this.qscene, this.cam);
    gl.setScissorTest(false);
  }
}
