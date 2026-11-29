import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, DepthOfFieldEffect, ToneMappingEffect,
  ToneMappingMode, Effect, BlendFunction,
} from "postprocessing";

/** Faint concentric ring-wave distortion (bell shimmer in the air). */
class RingWaveEffect extends Effect {
  constructor() {
    super(
      "RingWaveEffect",
      /* glsl */ `
uniform vec2 center;
uniform float aspect;
uniform vec4 radii;
uniform vec4 amps;
uniform float width;
float ringField(vec2 uv) {
  vec2 d = uv - center; d.x *= aspect;
  float r = length(d);
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    float x = (r - radii[i]) / width;
    s += amps[i] * x * exp(-x * x);
  }
  return s;
}
void mainUv(inout vec2 uv) {
  vec2 d = uv - center; d.x *= aspect;
  float r = max(length(d), 1e-4);
  vec2 dir = d / r; dir.x /= aspect;
  uv -= dir * ringField(uv);
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 d = uv - center; d.x *= aspect;
  float r = length(d);
  float g = 0.0;
  for (int i = 0; i < 4; i++) { float x = (r - radii[i]) / width; g += abs(amps[i]) * exp(-x * x); }
  outputColor = vec4(inputColor.rgb + vec3(1.0, 0.85, 0.6) * g * 2.2, inputColor.a);
}`,
      {
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map<string, THREE.Uniform>([
          ["center", new THREE.Uniform(new THREE.Vector2(0.5, 0.5))],
          ["aspect", new THREE.Uniform(1)],
          ["radii", new THREE.Uniform(new THREE.Vector4(-1, -1, -1, -1))],
          ["amps", new THREE.Uniform(new THREE.Vector4(0, 0, 0, 0))],
          ["width", new THREE.Uniform(0.02)],
        ]),
      },
    );
  }
}

/** Deterministic film grain (frame-seeded) + vignette + fade, after tone mapping. */
class GrainVignetteEffect extends Effect {
  constructor() {
    super(
      "GrainVignetteEffect",
      /* glsl */ `
uniform float seed;
uniform float grain;
uniform float vignette;
uniform vec2 res;
float hash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 px = floor(uv * res / 2.0);
  float n = hash(px * 0.001 + vec2(seed * 0.1234, seed * 0.5678)) - 0.5;
  float lum = dot(inputColor.rgb, vec3(0.299, 0.587, 0.114));
  float amt = grain * (0.6 + 0.8 * (1.0 - lum)) ;
  vec3 c = inputColor.rgb + n * amt;
  vec2 q = uv - 0.5;
  q.x *= res.x / res.y;
  float v = smoothstep(0.95, 0.25, length(q));
  c *= mix(1.0 - vignette, 1.0, v);
  outputColor = vec4(max(c, 0.0), inputColor.a);
}`,
      {
        blendFunction: BlendFunction.NORMAL,
        uniforms: new Map<string, THREE.Uniform>([
          ["seed", new THREE.Uniform(0)],
          ["grain", new THREE.Uniform(0.018)],
          ["vignette", new THREE.Uniform(0.42)],
          ["res", new THREE.Uniform(new THREE.Vector2(1080, 1920))],
        ]),
      },
    );
  }
}

export interface PostParams {
  focus: THREE.Vector3;
  bokeh: number;
  focusRange: number;
  bloom: number;
  ringCenter: THREE.Vector2;
  ringRadii: THREE.Vector4;
  ringAmps: THREE.Vector4;
  frame: number;
}

export const Post: React.FC<{ params: PostParams }> = ({ params }) => {
  const { gl, scene, camera, size } = useThree();
  const fx = useMemo(() => {
    const composer = new EffectComposer(gl, { frameBufferType: THREE.HalfFloatType, multisampling: 4 });
    composer.addPass(new RenderPass(scene, camera));
    const dof = new DepthOfFieldEffect(camera, { focusDistance: 3, focusRange: 1.5, bokehScale: 3, resolutionScale: 0.5 });
    const rings = new RingWaveEffect();
    const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.82, luminanceSmoothing: 0.25, intensity: 0.7, radius: 0.72 });
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    const grain = new GrainVignetteEffect();
    composer.addPass(new EffectPass(camera, dof));
    composer.addPass(new EffectPass(camera, rings));
    composer.addPass(new EffectPass(camera, bloom, tone, grain));
    return { composer, dof, rings, bloom, grain };
  }, [gl, scene, camera]);

  useEffect(() => {
    fx.composer.setSize(size.width, size.height);
    (fx.grain.uniforms.get("res")!.value as THREE.Vector2).set(size.width, size.height);
    fx.rings.uniforms.get("aspect")!.value = size.width / size.height;
  }, [fx, size]);

  useFrame(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const dist = cam.position.distanceTo(params.focus);
    fx.dof.cocMaterial.focusDistance = dist;
    fx.dof.cocMaterial.focusRange = params.focusRange;
    fx.dof.bokehScale = params.bokeh;
    fx.bloom.intensity = params.bloom;
    (fx.rings.uniforms.get("center")!.value as THREE.Vector2).copy(params.ringCenter);
    (fx.rings.uniforms.get("radii")!.value as THREE.Vector4).copy(params.ringRadii);
    (fx.rings.uniforms.get("amps")!.value as THREE.Vector4).copy(params.ringAmps);
    fx.grain.uniforms.get("seed")!.value = (params.frame % 97) + 1;
    fx.composer.render();
    gl.shadowMap.autoUpdate = true;
  }, 2);
  return null;
};
