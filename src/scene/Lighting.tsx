import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { smoothstep } from "../sim/util";
import { BELL, LINE_Z, HELIX, dominoPlacements } from "../sim/timeline";

const d0 = dominoPlacements[0];
const START_KEY = d0.pos
  .clone()
  .addScaledVector(d0.fwd, -2.2)
  .add(new THREE.Vector3(d0.fwd.z, 0, -d0.fwd.x).multiplyScalar(-1.6))
  .add(new THREE.Vector3(0, 2.6, 0));

/** Dark studio environment with warm/cool softboxes, baked to PMREM. */
function buildEnv(gl: THREE.WebGLRenderer) {
  const env = new THREE.Scene();
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(40, 20, 40),
    new THREE.MeshBasicMaterial({ color: new THREE.Color("#0b0b0d"), side: THREE.BackSide }),
  );
  room.position.y = 8;
  env.add(room);
  const panel = (w: number, h: number, color: string, k: number, pos: [number, number, number], look: [number, number, number]) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }),
    );
    m.position.set(...pos);
    m.lookAt(...look);
    env.add(m);
  };
  panel(10, 6, "#ffd2a0", 5, [0, 15, 4], [0, 0, 0]); // warm overhead softbox
  panel(3, 14, "#a9c6ff", 3.2, [-17, 6, -6], [0, 2, 0]); // cool strip left
  panel(3, 14, "#a9c6ff", 2.4, [17, 6, -10], [0, 2, 0]); // cool strip right
  panel(8, 3, "#ffe6c8", 3.5, [6, 5, 18], [0, 1, 0]); // warm front kicker
  panel(6, 2, "#ffffff", 2.0, [-4, 9, -18], [0, 1, 0]); // back rim
  const pm = new THREE.PMREMGenerator(gl);
  const rt = pm.fromScene(env, 0.035);
  pm.dispose();
  return rt.texture;
}

export const Lighting: React.FC<{ frame: number }> = ({ frame }) => {
  const { gl, scene } = useThree();
  const envTex = useMemo(() => buildEnv(gl), [gl]);
  useEffect(() => {
    scene.environment = envTex;
    scene.environmentIntensity = 0.55;
    scene.background = new THREE.Color("#050506");
    scene.fog = new THREE.FogExp2("#050506", 0.012);
  }, [scene, envTex]);

  const targets = useMemo(
    () => ({
      dom: new THREE.Object3D(),
      mach: new THREE.Object3D(),
      books: new THREE.Object3D(),
      bell: new THREE.Object3D(),
      rim: new THREE.Object3D(),
      start: new THREE.Object3D(),
    }),
    [],
  );
  targets.dom.position.set(0, 0, 1);
  targets.mach.position.set(2.8, 0.6, LINE_Z - 0.5);
  targets.books.position.set(17, 0.4, LINE_Z);
  targets.bell.position.set(BELL.x - 0.2, 0.9, BELL.z);
  targets.rim.position.set(6, 0, -4);
  targets.start.position.copy(d0.pos).add(new THREE.Vector3(0, 0.2, 0));

  const shadow = (l: THREE.SpotLight | null, near: number, far: number) => {
    if (!l) return;
    l.shadow.mapSize.set(2048, 2048);
    l.shadow.bias = -0.00025;
    l.shadow.normalBias = 0.012;
    l.shadow.camera.near = near;
    l.shadow.camera.far = far;
  };
  return (
    <group>
      {Object.values(targets).map((t, i) => (
        <primitive key={i} object={t} />
      ))}
      <hemisphereLight args={["#3a4458", "#1a110a", 0.55]} />
      {/* warm key over the domino field (from behind the start, lights the pip faces) */}
      <spotLight
        ref={(l) => shadow(l, 8, 50)}
        position={[-9, 19, 19]}
        target={targets.dom}
        angle={0.6}
        penumbra={0.65}
        intensity={5200}
        decay={2}
        color="#ffd4a3"
        castShadow
      />
      {/* macro key for the opening close-up of the first domino and peg */}
      <spotLight
        ref={(l) => shadow(l, 0.5, 12)}
        position={[START_KEY.x, START_KEY.y, START_KEY.z]}
        target={targets.start}
        angle={0.42}
        penumbra={0.95}
        intensity={26 * (1 - smoothstep(55, 105, frame))}
        distance={7}
        decay={2}
        color="#ffd9b0"
        castShadow
      />
      {/* warm key over spiral / car */}
      <spotLight
        ref={(l) => shadow(l, 4, 30)}
        position={[HELIX.cx + 6.5, 12.5, LINE_Z + 6]}
        target={targets.mach}
        angle={0.62}
        penumbra={0.6}
        intensity={1300}
        decay={2}
        color="#ffd2a0"
        castShadow
      />
      {/* warm key over books / trap / bell */}
      <spotLight
        ref={(l) => shadow(l, 4, 30)}
        position={[18, 12, LINE_Z + 7]}
        target={targets.books}
        angle={0.68}
        penumbra={0.6}
        intensity={1400}
        decay={2}
        color="#ffd6a8"
        castShadow
      />
      {/* dedicated bell key */}
      <spotLight
        ref={(l) => shadow(l, 1, 12)}
        position={[BELL.x - 1.8, 4.2, BELL.z + 3.8]}
        target={targets.bell}
        angle={0.36}
        penumbra={0.8}
        intensity={130}
        decay={2}
        color="#ffe0b8"
        castShadow
      />
      {/* cool rim light from behind */}
      <directionalLight position={[-4, 7, -34]} target={targets.rim} intensity={2.4} color="#8db3ff" />
      <directionalLight position={[30, 5, -30]} target={targets.rim} intensity={0.9} color="#9fbcff" />
    </group>
  );
};
