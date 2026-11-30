// 12 hardcover books: cloth-bound boards, rounded spine with gilt bands,
// cream page block with visible page edges.
import { useMemo } from "react";
import * as THREE from "three";
import { books, bookAngle, LINE_Z } from "../sim/timeline";
import { clothTexture, pageEdgeTexture } from "./textures";

const BOARD = 0.018;
const gilt = new THREE.MeshPhysicalMaterial({ color: "#d1a94e", metalness: 1, roughness: 0.28 });
const pagesMat = new THREE.MeshPhysicalMaterial({ map: pageEdgeTexture(), roughness: 0.8 });
const pagesTopMat = (() => {
  const t = pageEdgeTexture().clone();
  t.rotation = Math.PI / 2;
  t.needsUpdate = true;
  return new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.8 });
})();
const labelMat = new THREE.MeshPhysicalMaterial({ color: "#151515", roughness: 0.4, clearcoat: 0.3 });

function coverMat(color: string) {
  return new THREE.MeshPhysicalMaterial({
    color,
    map: clothTexture(),
    roughness: 0.55,
    clearcoat: 0.25,
    clearcoatRoughness: 0.5,
    sheen: 0.4,
    sheenColor: new THREE.Color(color).multiplyScalar(1.4),
  });
}

const Book: React.FC<{ i: number; frame: number }> = ({ i, frame }) => {
  const b = books[i];
  const mats = useMemo(() => ({ cover: coverMat(b.color) }), [b.color]);
  const th = bookAngle(i, frame);
  const { H, T, D } = b;
  const spineR = T / 2;
  const pageInsetFore = 0.012;
  const pageZ0 = -D / 2 + pageInsetFore; // fore-edge side (-z)
  const pageZ1 = D / 2 - spineR * 0.45; // up to the spine
  return (
    <group position={[b.pivotX, 0, LINE_Z]} rotation-z={-th}>
      {/* front & back boards (body spans x in [-T, 0]) */}
      <mesh position={[-BOARD / 2, H / 2, 0]} material={mats.cover} castShadow receiveShadow>
        <boxGeometry args={[BOARD, H, D]} />
      </mesh>
      <mesh position={[-T + BOARD / 2, H / 2, 0]} material={mats.cover} castShadow receiveShadow>
        <boxGeometry args={[BOARD, H, D]} />
      </mesh>
      {/* page block */}
      <mesh
        position={[-T / 2, H / 2, (pageZ0 + pageZ1) / 2]}
        material={[pagesMat, pagesMat, pagesTopMat, pagesTopMat, pagesMat, pagesMat]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[T - 2 * BOARD + 0.002, H - 0.024, pageZ1 - pageZ0]} />
      </mesh>
      {/* rounded spine (faces +z, towards the camera side) */}
      <group position={[-T / 2, H / 2, D / 2 - spineR * 0.3]} scale={[1, 1, 0.55]}>
        <mesh material={mats.cover} castShadow receiveShadow rotation-y={0}>
          <cylinderGeometry args={[spineR, spineR, H, 20, 1, false, -Math.PI / 2, Math.PI]} />
        </mesh>
        {[0.12, 0.17, H - 0.17, H - 0.12].map((y, k) => (
          <mesh key={k} position={[0, y - H / 2, 0]} material={gilt}>
            <cylinderGeometry args={[spineR * 1.02, spineR * 1.02, 0.012, 20, 1, true, -Math.PI / 2, Math.PI]} />
          </mesh>
        ))}
        {/* title label */}
        <mesh position={[0, H * 0.06, spineR * 0.98]} material={labelMat}>
          <boxGeometry args={[T * 0.62, H * 0.26, 0.01]} />
        </mesh>
        <mesh position={[0, H * 0.06, spineR * 0.98 + 0.006]} material={gilt}>
          <boxGeometry args={[T * 0.4, 0.008, 0.004]} />
        </mesh>
        <mesh position={[0, H * 0.06 + 0.05, spineR * 0.98 + 0.006]} material={gilt}>
          <boxGeometry args={[T * 0.3, 0.006, 0.004]} />
        </mesh>
      </group>
    </group>
  );
};

export const Books: React.FC<{ frame: number }> = ({ frame }) => (
  <group>
    {books.map((_, i) => (
      <Book key={i} i={i} frame={frame} />
    ))}
  </group>
);
