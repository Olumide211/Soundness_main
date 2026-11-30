// Real Poly Haven PBR textures (CC0), loaded with drei useTexture.
import { useTexture } from "@react-three/drei";
import { useMemo } from "react";
import { staticFile } from "remotion";
import * as THREE from "three";

const A = (f: string) => staticFile(`assets/${f}`);

function prep(
  set: Record<string, THREE.Texture>,
  repeat: [number, number],
  colorKeys: string[] = ["map"],
  rotation = 0,
) {
  for (const [k, t] of Object.entries(set)) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
    t.anisotropy = 8;
    t.rotation = rotation;
    t.colorSpace = colorKeys.includes(k) ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
  }
  return set;
}

export function usePressMaterials() {
  const plate = useTexture({
    map: A("metal_plate_02_diffuse_2k.jpg"),
    normalMap: A("metal_plate_02_nor_gl_2k.jpg"),
    roughnessMap: A("metal_plate_02_rough_2k.jpg"),
    metalnessMap: A("metal_plate_02_metal_2k.jpg"),
    aoMap: A("metal_plate_02_ao_2k.jpg"),
  });
  const ram = useTexture({
    map: A("steel_ram_albedo_2k.jpg"),
    normalMap: A("metal_plate_02_nor_gl_2k.jpg"),
    roughnessMap: A("metal_plate_02_rough_2k.jpg"),
    aoMap: A("metal_plate_02_ao_2k.jpg"),
  });
  const paint = useTexture({
    map: A("yellow_painted_metal_albedo_2k.jpg"),
    normalMap: A("blue_metal_plate_nor_gl_2k.jpg"),
    roughnessMap: A("blue_metal_plate_rough_2k.jpg"),
    aoMap: A("blue_metal_plate_ao_2k.jpg"),
  });
  const wood = useTexture({
    map: A("fine_grained_wood_diffuse_2k.jpg"),
    normalMap: A("fine_grained_wood_nor_gl_2k.jpg"),
    roughnessMap: A("fine_grained_wood_rough_2k.jpg"),
    aoMap: A("fine_grained_wood_ao_2k.jpg"),
  });
  const concrete = useTexture({
    map: A("concrete_floor_worn_001_diffuse_2k.jpg"),
    normalMap: A("concrete_floor_worn_001_nor_gl_2k.jpg"),
    roughnessMap: A("concrete_floor_worn_001_rough_2k.jpg"),
    aoMap: A("concrete_floor_worn_001_ao_2k.jpg"),
  });

  return useMemo(() => {
    // texture density: ~1 tile per 0.5 m for metal/paint, 2 m for concrete
    const clone = (s: Record<string, THREE.Texture>) =>
      Object.fromEntries(Object.entries(s).map(([k, t]) => [k, t.clone()])) as Record<string, THREE.Texture>;
    const anvilT = prep(clone(plate), [1.1, 1.05]);
    const ramT = prep(clone(ram), [1.2, 0.9]);
    const ramSideT = prep(clone(ram), [1.2, 0.35]);
    const paintT = prep(clone(paint), [0.6, 2.2]);
    const paintWideT = prep(clone(paint), [2.0, 1.0]);
    const woodT = prep(clone(wood), [0.22, 0.22]);
    const floorT = prep(clone(concrete), [7, 7]);

    const anvil = new THREE.MeshPhysicalMaterial({
      ...anvilT,
      color: "#c9c4bc",
      metalness: 1,
      roughness: 1,
      envMapIntensity: 1.0,
      normalScale: new THREE.Vector2(1.2, 1.2),
    });
    const ramMat = (t: Record<string, THREE.Texture>) =>
      new THREE.MeshPhysicalMaterial({
        ...t,
        color: "#e4e6ea",
        metalness: 1,
        roughness: 0.9,
        anisotropy: 0.7,
        anisotropyRotation: 0,
        envMapIntensity: 1.25,
        clearcoat: 0.15,
        clearcoatRoughness: 0.35,
        normalScale: new THREE.Vector2(0.6, 0.6),
      });
    const paintMat = (t: Record<string, THREE.Texture>) =>
      new THREE.MeshPhysicalMaterial({
        ...t,
        color: "#ffffff",
        metalness: 0.15,
        roughness: 1,
        clearcoat: 0.45,
        clearcoatRoughness: 0.35,
        envMapIntensity: 0.8,
      });
    const chrome = new THREE.MeshPhysicalMaterial({
      color: "#f2f3f5",
      metalness: 1,
      roughness: 0.06,
      roughnessMap: ramT.roughnessMap, // fingerprints / wear modulate the polish
      envMapIntensity: 1.7,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      iridescence: 0.18, // thin oil film sheen
      iridescenceIOR: 1.45,
      iridescenceThicknessRange: [180, 420],
    });
    const darkSteel = new THREE.MeshPhysicalMaterial({
      ...prep(clone(ram), [1, 1]),
      color: "#5b5f66",
      metalness: 1,
      roughness: 0.8,
      envMapIntensity: 1.0,
    });
    const woodMat = new THREE.MeshPhysicalMaterial({ ...woodT, color: "#ffffff", roughness: 1, clearcoat: 0.1 });
    const floor = new THREE.MeshPhysicalMaterial({
      ...floorT,
      color: "#8b8986",
      roughness: 1,
      envMapIntensity: 0.35,
    });
    return {
      anvil,
      ram: ramMat(ramT),
      ramSide: ramMat(ramSideT),
      paint: paintMat(paintT),
      paintWide: paintMat(paintWideT),
      chrome,
      darkSteel,
      wood: woodMat,
      woodTextures: woodT,
      floor,
    };
  }, [plate, ram, paint, wood, concrete]);
}
export type PressMaterials = ReturnType<typeof usePressMaterials>;
