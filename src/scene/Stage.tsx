// Workshop stage: HDRI environment (lighting + reflections, background off),
// hard top spot with a volumetric beam + dust motes, orange rim, cool fill,
// low front key, concrete floor.
import { Environment } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { staticFile } from "remotion";
import * as THREE from "three";
import { PLATE_Y } from "../sim/timeline";
import { mulberry32, SEED } from "../sim/util";
import { PressMaterials } from "./materials";

const TOP = new THREE.Vector3(0.18, 3.35, 1.25);
const TOP_TARGET = new THREE.Vector3(0, PLATE_Y, 0.05);

function beamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(1.0, 0.92, 0.8) }, uStrength: { value: 0.09 }, uLen: { value: 1 } },
    vertexShader: `
      varying vec3 vPos; varying vec3 vNormalV; varying vec3 vViewDir;
      void main(){
        vPos = position;
        vec4 mv = modelViewMatrix * vec4(position,1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uColor; uniform float uStrength; uniform float uLen;
      varying vec3 vPos; varying vec3 vNormalV; varying vec3 vViewDir;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y); }
      void main(){
        // cone local y: +0.5 top (light) .. -0.5 bottom
        float t = clamp(0.5 - vPos.y / uLen, 0.0, 1.0);
        float edge = pow(abs(dot(vNormalV, vViewDir)), 1.6);
        float shafts = 0.65 + 0.35 * noise(vec2(atan(vPos.x, vPos.z) * 6.0, vPos.y * 2.0 + uTime * 0.05));
        float fall = (1.0 - t * 0.55) * smoothstep(0.0, 0.12, t);
        float a = edge * shafts * fall * uStrength;
        gl_FragColor = vec4(uColor * a, a);
      }`,
  });
}

export const Stage: React.FC<{ frame: number; mats: PressMaterials; aspect: number }> = ({ frame, mats }) => {
  const { scene, gl } = useThree();
  useEffect(() => {
    scene.background = new THREE.Color("#040405");
    scene.fog = new THREE.FogExp2("#050506", 0.09);
    gl.localClippingEnabled = true;
  }, [scene, gl]);

  const targets = useMemo(() => {
    const top = new THREE.Object3D();
    top.position.copy(TOP_TARGET);
    const key = new THREE.Object3D();
    key.position.set(0, PLATE_Y + 0.03, 0);
    return { top, key };
  }, []);

  const beam = useMemo(() => {
    const dir = TOP_TARGET.clone().sub(TOP);
    const len = dir.length();
    const angle = 0.3;
    const geo = new THREE.CylinderGeometry(0.02, Math.tan(angle) * len * 0.92, len, 48, 16, true);
    const mat = beamMaterial();
    mat.uniforms.uLen.value = len;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.clone().normalize());
    const pos = TOP.clone().add(dir.clone().multiplyScalar(0.5));
    // dust motes inside the beam
    const rnd = mulberry32(SEED + 501);
    const N = 650;
    const motes = Array.from({ length: N }, () => {
      const u = rnd();
      const r = Math.sqrt(rnd()) * Math.tan(angle) * len * u * 0.85;
      const a = rnd() * Math.PI * 2;
      return { u, r, a, ph: rnd() * 6.28, sp: 0.2 + rnd() * 0.8, size: 0.0012 + rnd() * 0.0028 };
    });
    const pts = new Float32Array(N * 3);
    const sizes = new Float32Array(N);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute("position", new THREE.BufferAttribute(pts, 3));
    pg.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    const pm = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uScale: { value: 1000 } },
      vertexShader: `attribute float aSize; uniform float uScale; varying float vA;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = aSize * uScale / -mv.z; vA = clamp(gl_PointSize/3.0, 0.2, 1.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c,c); if (d > 0.25) discard; float a = smoothstep(0.25, 0.0, d) * 0.55 * vA; gl_FragColor = vec4(vec3(1.0,0.93,0.82) * a, a); }`,
    });
    return { geo, mat, q, pos, len, motes, pg, pts, sizes, pm, dir: dir.clone().normalize() };
  }, []);
  beam.mat.uniforms.uTime.value = frame;
  // deterministic drift of dust motes
  const axis = beam.dir;
  const side = new THREE.Vector3(1, 0, 0).cross(axis).normalize();
  const side2 = axis.clone().cross(side).normalize();
  beam.motes.forEach((m, i) => {
    const t = frame / 30;
    const uu = (m.u + t * 0.004 * m.sp) % 1;
    const a = m.a + t * 0.05 * m.sp;
    const p = TOP.clone()
      .addScaledVector(axis, uu * beam.len)
      .addScaledVector(side, Math.cos(a) * m.r + Math.sin(t * 0.7 + m.ph) * 0.01)
      .addScaledVector(side2, Math.sin(a) * m.r);
    beam.pts[i * 3] = p.x;
    beam.pts[i * 3 + 1] = p.y;
    beam.pts[i * 3 + 2] = p.z;
    beam.sizes[i] = m.size * (0.6 + 0.4 * Math.sin(t * 2 + m.ph));
  });
  (beam.pg.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  (beam.pg.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
  const { size } = useThree();
  beam.pm.uniforms.uScale.value = size.height * 0.9;

  const sh = (l: THREE.SpotLight | null, near: number, far: number) => {
    if (!l) return;
    l.shadow.mapSize.set(2048, 2048);
    l.shadow.bias = -0.00008;
    l.shadow.normalBias = 0.002;
    l.shadow.camera.near = near;
    l.shadow.camera.far = far;
    l.shadow.radius = 2;
  };
  return (
    <group>
      <Environment files={staticFile("assets/industrial_workshop_foundry_2k.hdr")} background={false} environmentIntensity={0.42} />
      <primitive object={targets.top} />
      <primitive object={targets.key} />
      {/* hard top spotlight */}
      <spotLight ref={(l) => sh(l, 1.5, 5)} position={TOP} target={targets.top} angle={0.3} penumbra={0.18} intensity={70} decay={2} color="#fff1dc" castShadow />
      {/* low front key that reaches under the ram */}
      <spotLight ref={(l) => sh(l, 0.3, 3)} position={[0.62, PLATE_Y + 0.2, 1.05]} target={targets.key} angle={0.32} penumbra={0.7} intensity={4.2} decay={2} color="#fff4e6" castShadow />
      {/* orange rim from behind */}
      <spotLight ref={(l) => sh(l, 0.3, 3)} position={[-0.55, PLATE_Y + 0.32, -1.05]} target={targets.key} angle={0.42} penumbra={0.6} intensity={5.5} decay={2} color="#ff7a2a" castShadow />
      <spotLight position={[0.9, PLATE_Y + 0.5, -0.9]} target={targets.key} angle={0.5} penumbra={0.8} intensity={4} decay={2} color="#ff9a4a" />
      {/* cool fill */}
      <pointLight position={[-1.3, 1.5, 0.9]} intensity={1.6} decay={2} color="#8fb2ff" />
      <hemisphereLight args={["#2a3240", "#120d0a", 0.25]} />
      {/* volumetric beam + dust */}
      <mesh geometry={beam.geo} material={beam.mat} position={beam.pos} quaternion={beam.q} renderOrder={10} />
      <points geometry={beam.pg} material={beam.pm} renderOrder={11} frustumCulled={false} />
      {/* concrete floor */}
      <mesh rotation-x={-Math.PI / 2} material={mats.floor} receiveShadow>
        <planeGeometry args={[14, 14]} />
      </mesh>
    </group>
  );
};
