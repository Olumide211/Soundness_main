// Polished dark walnut floor: MeshPhysicalMaterial (roughness ~0.25, clearcoat)
// plus a real planar reflection (mirrored-camera render) blurred for the
// clearcoat sheen, injected into the physical shader.
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { walnutTextures } from "./textures";

const _pos = new THREE.Vector3();
const _cam = new THREE.Vector3();
const _n = new THREE.Vector3();
const _rot = new THREE.Matrix4();
const _look = new THREE.Vector3();
const _target = new THREE.Vector3();
const _view = new THREE.Vector3();
const _plane = new THREE.Plane();
const _clip = new THREE.Vector4();
const _q = new THREE.Vector4();

export const Floor: React.FC<{ reflectionScale?: number }> = ({ reflectionScale = 0.5 }) => {
  const { gl, scene, camera, size } = useThree();
  const meshRef = useRef<THREE.Mesh>(null);
  const { rt, virtualCam, uniforms, material } = useMemo(() => {
    const rt = new THREE.WebGLRenderTarget(
      Math.round(size.width * reflectionScale),
      Math.round(size.height * reflectionScale),
      { type: THREE.HalfFloatType, samples: 0 },
    );
    const virtualCam = new THREE.PerspectiveCamera();
    const uniforms = {
      tReflect: { value: rt.texture },
      reflMatrix: { value: new THREE.Matrix4() },
      reflStrength: { value: 0.55 },
      reflTexel: { value: new THREE.Vector2(1 / rt.width, 1 / rt.height) },
    };
    const { map, rough } = walnutTextures();
    map.repeat.set(7, 7);
    rough.repeat.set(7, 7);
    const material = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#ffffff"),
      map,
      roughnessMap: rough,
      roughness: 0.25,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      reflectivity: 0.45,
      envMapIntensity: 0.06,
    });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform mat4 reflMatrix;\nvarying vec4 vReflUv;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvReflUv = reflMatrix * vec4(transformed, 1.0);");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
uniform sampler2D tReflect;
uniform float reflStrength;
uniform vec2 reflTexel;
varying vec4 vReflUv;`,
        )
        .replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
// Tame point-light glints on the lacquer (they read as glare streaks); the
// floor's sheen comes from the planar reflection + environment instead.
reflectedLight.directSpecular *= 0.0;
clearcoatSpecularDirect *= 0.0;`,
        )
        .replace(
          "#include <opaque_fragment>",
          `#include <opaque_fragment>
{
  vec2 ruv = vReflUv.xy / vReflUv.w;
  // slight wood-grain perturbation + clearcoat blur (roughness ~0.25)
  ruv += (normal.xy) * 0.004;
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = -2; i <= 2; i++) {
    for (int j = -2; j <= 2; j++) {
      vec2 o = vec2(float(i), float(j));
      float w = exp(-dot(o, o) / 3.0);
      acc += texture2D(tReflect, ruv + o * reflTexel * 2.2).rgb * w;
      wsum += w;
    }
  }
  vec3 refl = acc / wsum;
  vec3 V = normalize(vViewPosition);
  float ndv = clamp(dot(normalize(normal), V), 0.0, 1.0);
  float fres = 0.08 + 0.92 * pow(1.0 - ndv, 4.0);
  gl_FragColor.rgb += refl * reflStrength * fres;
}`,
        );
    };
    return { rt, virtualCam, uniforms, material };
  }, [gl, size.width, size.height, reflectionScale]);

  // Render mirrored scene before the main composer pass (priority 1 < 2).
  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const cam = camera as THREE.PerspectiveCamera;
    mesh.updateMatrixWorld();
    _pos.setFromMatrixPosition(mesh.matrixWorld);
    _cam.setFromMatrixPosition(cam.matrixWorld);
    _rot.extractRotation(mesh.matrixWorld);
    _n.set(0, 0, 1).applyMatrix4(_rot);
    _view.subVectors(_pos, _cam);
    if (_view.dot(_n) > 0) return;
    _view.reflect(_n).negate().add(_pos);
    _rot.extractRotation(cam.matrixWorld);
    _look.set(0, 0, -1).applyMatrix4(_rot).add(_cam);
    _target.subVectors(_pos, _look).reflect(_n).negate().add(_pos);
    virtualCam.position.copy(_view);
    virtualCam.up.set(0, 1, 0).applyMatrix4(_rot).reflect(_n);
    virtualCam.lookAt(_target);
    virtualCam.near = cam.near;
    virtualCam.far = cam.far;
    virtualCam.updateMatrixWorld();
    virtualCam.projectionMatrix.copy(cam.projectionMatrix);
    const tm = uniforms.reflMatrix.value;
    tm.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    tm.multiply(virtualCam.projectionMatrix);
    tm.multiply(virtualCam.matrixWorldInverse);
    tm.multiply(mesh.matrixWorld);
    _plane.setFromNormalAndCoplanarPoint(_n, _pos);
    _plane.applyMatrix4(virtualCam.matrixWorldInverse);
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const pm = virtualCam.projectionMatrix;
    _q.x = (Math.sign(_clip.x) + pm.elements[8]) / pm.elements[0];
    _q.y = (Math.sign(_clip.y) + pm.elements[9]) / pm.elements[5];
    _q.z = -1.0;
    _q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    _clip.multiplyScalar(2.0 / _clip.dot(_q));
    pm.elements[2] = _clip.x;
    pm.elements[6] = _clip.y;
    pm.elements[10] = _clip.z + 1.0 - 0.003;
    pm.elements[14] = _clip.w;

    mesh.visible = false;
    const prevRT = gl.getRenderTarget();
    // Shadow maps are computed here for the current frame, then reused by the
    // main pass (Post re-enables autoUpdate after compositing).
    gl.shadowMap.autoUpdate = true;
    gl.setRenderTarget(rt);
    gl.clear();
    gl.render(scene, virtualCam);
    gl.setRenderTarget(prevRT);
    gl.shadowMap.autoUpdate = false;
    mesh.visible = true;
  }, 1);

  return (
    <mesh ref={meshRef} rotation-x={-Math.PI / 2} position={[8, 0, -2]} receiveShadow material={material}>
      <planeGeometry args={[90, 90]} />
    </mesh>
  );
};
