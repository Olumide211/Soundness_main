// 3-cascade GPU FFT ocean (256² each), Stockham radix-2 in fragment shaders with
// ping-pong MRT targets. Produces per-cascade displacement (Dx,Dy,Dz,J) and slope textures.
import * as THREE from 'three';
import { FullscreenPass, rawPass } from '../util/fullscreen';
import { G, SeaParams, energyScale, jonswap, spreading } from './spectrum';
import { gaussian, stream } from '../util/rng';
import { MIN_LAMBDA } from './gerstnerShared';

export const FFT_N = 256;
export const CASCADE_SIZES = [250, 37, 5];
const LOG_N = 8;

const HEAD = /* glsl */ `precision highp float; precision highp int;`;

const SPECTRUM_FRAG = /* glsl */ `${HEAD}
in vec2 vUv;
uniform sampler2D uH0;
uniform float uTime;
uniform vec3 uSizes;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int cascade = p.x / ${FFT_N};
  int lx = p.x - cascade * ${FFT_N};
  float L = cascade == 0 ? uSizes.x : (cascade == 1 ? uSizes.y : uSizes.z);
  vec2 kv = 6.28318530718 * vec2(float(lx - ${FFT_N / 2}), float(p.y - ${FFT_N / 2})) / L;
  float k = max(length(kv), 1e-5);
  float w = sqrt(9.81 * k);
  vec4 h0 = texelFetch(uH0, p, 0); // h0(k).xy, conj(h0(-k)).zw
  float c = cos(w * uTime), s = sin(w * uTime);
  vec2 h = cmul(h0.xy, vec2(c, s)) + cmul(h0.zw, vec2(c, -s));
  vec2 ih = vec2(-h.y, h.x); // i*h
  vec2 dx = (kv.x / k) * vec2(h.y, -h.x); // -i (kx/k) h
  vec2 dz = (kv.y / k) * vec2(h.y, -h.x);
  vec2 sx = kv.x * ih;
  vec2 sz = kv.y * ih;
  vec2 dxx = (kv.x * kv.x / k) * h;
  vec2 dzz = (kv.y * kv.y / k) * h;
  vec2 dxz = (kv.x * kv.y / k) * h;
  // pack pairs of real fields into complex: A + iB
  o0 = vec4(h + vec2(-dx.y, dx.x), dz + vec2(-sx.y, sx.x));
  o1 = vec4(sz + vec2(-dxx.y, dxx.x), dzz + vec2(-dxz.y, dxz.x));
}`;

const FFT_FRAG = /* glsl */ `${HEAD}
in vec2 vUv;
uniform sampler2D uSrc0;
uniform sampler2D uSrc1;
uniform int uStage;
uniform int uHorizontal;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int cascade = p.x / ${FFT_N};
  int base = cascade * ${FFT_N};
  int i = uHorizontal == 1 ? p.x - base : p.y;
  int Ns = 1 << uStage;
  int k = i & (Ns - 1);
  int grp = i / (2 * Ns);
  int within = i - grp * 2 * Ns;
  int j = grp * Ns + k;
  float sgn = within < Ns ? 1.0 : -1.0;
  float ang = 6.28318530718 * float(k) / float(2 * Ns);
  vec2 w = vec2(cos(ang), sin(ang)) * sgn;
  ivec2 pa = uHorizontal == 1 ? ivec2(base + j, p.y) : ivec2(p.x, j);
  ivec2 pb = uHorizontal == 1 ? ivec2(base + j + ${FFT_N / 2}, p.y) : ivec2(p.x, j + ${FFT_N / 2});
  vec4 a0 = texelFetch(uSrc0, pa, 0), b0 = texelFetch(uSrc0, pb, 0);
  vec4 a1 = texelFetch(uSrc1, pa, 0), b1 = texelFetch(uSrc1, pb, 0);
  o0 = vec4(a0.xy + cmul(w, b0.xy), a0.zw + cmul(w, b0.zw));
  o1 = vec4(a1.xy + cmul(w, b1.xy), a1.zw + cmul(w, b1.zw));
}`;

const ASSEMBLE_FRAG = /* glsl */ `${HEAD}
in vec2 vUv;
uniform sampler2D uSrc0;
uniform sampler2D uSrc1;
uniform int uCascade;
uniform float uChop;
uniform float uDispScale;
layout(location = 0) out vec4 oDisp;
layout(location = 1) out vec4 oSlope;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 q = ivec2(p.x + uCascade * ${FFT_N}, p.y);
  float sgn = ((p.x + p.y) & 1) == 0 ? 1.0 : -1.0;
  vec4 a = texelFetch(uSrc0, q, 0) * sgn;
  vec4 b = texelFetch(uSrc1, q, 0) * sgn;
  float Dy = a.x, Dx = a.y, Dz = a.z, sx = a.w;
  float sz = b.x, dxx = b.y, dzz = b.z, dxz = b.w;
  float J = (1.0 + uChop * dxx) * (1.0 + uChop * dzz) - uChop * uChop * dxz * dxz;
  oDisp = vec4(Dx * uChop * uDispScale, Dy * uDispScale, Dz * uChop * uDispScale, J);
  oSlope = vec4(sx / (1.0 + uChop * dxx), sz / (1.0 + uChop * dzz), J, 0.0);
}`;

export class OceanFFT {
  readonly cascades: THREE.WebGLRenderTarget[] = [];
  private ping: THREE.WebGLRenderTarget;
  private pong: THREE.WebGLRenderTarget;
  private h0: THREE.DataTexture;
  private pass = new FullscreenPass();
  private specMat: THREE.RawShaderMaterial;
  private fftMat: THREE.RawShaderMaterial;
  private asmMat: THREE.RawShaderMaterial;
  chop = 1.0;

  constructor(private renderer: THREE.WebGLRenderer, params: SeaParams) {
    const mk = (w: number, h: number, type: THREE.TextureDataType, filter: THREE.MagnificationTextureFilter, mips: boolean) => {
      const rt = new THREE.WebGLRenderTarget(w, h, {
        count: 2,
        type,
        format: THREE.RGBAFormat,
        depthBuffer: false,
        stencilBuffer: false,
        magFilter: filter,
        minFilter: mips ? THREE.LinearMipmapLinearFilter : (filter as THREE.MinificationTextureFilter),
        generateMipmaps: mips,
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.RepeatWrapping,
      });
      for (const t of rt.textures) {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = mips ? 4 : 1;
      }
      return rt;
    };
    this.ping = mk(FFT_N * 3, FFT_N, THREE.FloatType, THREE.NearestFilter, false);
    this.pong = mk(FFT_N * 3, FFT_N, THREE.FloatType, THREE.NearestFilter, false);
    for (let c = 0; c < 3; c++) this.cascades.push(mk(FFT_N, FFT_N, THREE.HalfFloatType, THREE.LinearFilter, true));
    this.h0 = new THREE.DataTexture(new Float32Array(FFT_N * 3 * FFT_N * 4), FFT_N * 3, FFT_N, THREE.RGBAFormat, THREE.FloatType);
    this.h0.minFilter = this.h0.magFilter = THREE.NearestFilter;
    this.setParams(params);
    this.specMat = rawPass(SPECTRUM_FRAG, {
      uH0: { value: this.h0 },
      uTime: { value: 0 },
      uSizes: { value: new THREE.Vector3(...CASCADE_SIZES) },
    });
    this.fftMat = rawPass(FFT_FRAG, {
      uSrc0: { value: null }, uSrc1: { value: null }, uStage: { value: 0 }, uHorizontal: { value: 1 },
    });
    this.asmMat = rawPass(ASSEMBLE_FRAG, {
      uSrc0: { value: null }, uSrc1: { value: null }, uCascade: { value: 0 }, uChop: { value: 1 }, uDispScale: { value: 1 },
    });
  }

  setParams(p: SeaParams): void {
    this.chop = p.choppiness;
    const data = this.h0.image.data as Float32Array;
    const scale = energyScale(p);
    const rng = stream('fft-h0');
    const kSplit = (2 * Math.PI) / MIN_LAMBDA;
    for (let c = 0; c < 3; c++) {
      const L = CASCADE_SIZES[c];
      const dk = (2 * Math.PI) / L;
      // band limits: cascade 0 = 2..12 m (slope/foam detail only), 1 = 0.29..2 m, 2 = <0.29 m
      const kLo = c === 0 ? (2 * Math.PI) / 12 : c === 1 ? kSplit : (Math.PI * FFT_N) / CASCADE_SIZES[1];
      const kHi = c === 0 ? kSplit : c === 1 ? (Math.PI * FFT_N) / L : 1e9;
      const amps = new Float32Array(FFT_N * FFT_N * 2);
      for (let y = 0; y < FFT_N; y++) {
        for (let x = 0; x < FFT_N; x++) {
          const kx = (x - FFT_N / 2) * dk, kz = (y - FFT_N / 2) * dk;
          const k = Math.hypot(kx, kz);
          const g1 = gaussian(rng), g2 = gaussian(rng);
          let amp = 0;
          if (k >= kLo && k < kHi && k > 1e-6) {
            const w = Math.sqrt(G * k);
            const dwdk = G / (2 * w);
            const th = Math.atan2(kz, kx);
            let dth = th - p.windDir;
            dth = Math.atan2(Math.sin(dth), Math.cos(dth));
            const E = jonswap(w, p) * scale * spreading(dth, p.spread) * dwdk / k * Math.exp(-k * k * 1e-5);
            amp = Math.sqrt(E * dk * dk) * 0.5;
          }
          const i = (y * FFT_N + x) * 2;
          amps[i] = g1 * amp;
          amps[i + 1] = g2 * amp;
        }
      }
      for (let y = 0; y < FFT_N; y++) {
        for (let x = 0; x < FFT_N; x++) {
          const i = (y * FFT_N + x) * 2;
          const mx = (FFT_N - x) % FFT_N, my = (FFT_N - y) % FFT_N;
          const j = (my * FFT_N + mx) * 2;
          const o = (y * FFT_N * 3 + c * FFT_N + x) * 4;
          data[o] = amps[i];
          data[o + 1] = amps[i + 1];
          data[o + 2] = amps[j];
          data[o + 3] = -amps[j + 1];
        }
      }
    }
    this.h0.needsUpdate = true;
  }

  update(time: number): void {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    this.specMat.uniforms.uTime.value = time;
    this.pass.render(r, this.specMat, this.ping);
    let src = this.ping, dst = this.pong;
    for (let dir = 0; dir < 2; dir++) {
      for (let s = 0; s < LOG_N; s++) {
        const u = this.fftMat.uniforms;
        u.uSrc0.value = src.textures[0];
        u.uSrc1.value = src.textures[1];
        u.uStage.value = s;
        u.uHorizontal.value = dir === 0 ? 1 : 0;
        this.pass.render(r, this.fftMat, dst);
        const t = src; src = dst; dst = t;
      }
    }
    for (let c = 0; c < 3; c++) {
      const u = this.asmMat.uniforms;
      u.uSrc0.value = src.textures[0];
      u.uSrc1.value = src.textures[1];
      u.uCascade.value = c;
      u.uChop.value = this.chop;
      // the two short cascades only add sub-decimetre detail: vertical displacement kept small,
      // slopes (normals) keep their full strength
      u.uDispScale.value = c === 0 ? 0 : 0.45;
      this.pass.render(r, this.asmMat, this.cascades[c]);
    }
    r.setRenderTarget(prev);
  }
}
