import { useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import * as THREE from "three";
import { cameraAt, fovFor } from "../sim/camera";
import { pressure } from "../sim/timeline";
import { usePressMaterials } from "./materials";
import { Press, AnvilCracks } from "./Press";
import { Stage } from "./Stage";
import { Post, PostParams } from "./Post";
import { Egg, Duck, Crayons, Marble } from "./Objects1";
import { Gummy, SodaCan, WoodBlock, Diamond } from "./Objects2";

export const PressScene: React.FC<{ frame: number }> = ({ frame }) => {
  const { camera, size } = useThree();
  const mats = usePressMaterials();
  const cs = cameraAt(frame);
  const fov = fovFor(frame, size.width / size.height);
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.position.copy(cs.pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(cs.look);
    cam.fov = fov;
    cam.near = 0.01;
    cam.far = 30;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  });
  const dist = cs.pos.distanceTo(cs.focus);
  const params: PostParams = {
    focus: cs.focus,
    bokeh: 2.4,
    focusRange: 0.03 + dist * 0.12,
    bloom: 0.5 + 0.25 * pressure(frame),
    frame,
  };
  return (
    <>
      <Stage frame={frame} mats={mats} aspect={size.width / size.height} />
      <Press frame={frame} mats={mats} />
      <AnvilCracks frame={frame} />
      <Egg frame={frame} />
      <Duck frame={frame} />
      <Crayons frame={frame} />
      <Marble frame={frame} />
      <Gummy frame={frame} />
      <SodaCan frame={frame} />
      <WoodBlock frame={frame} mats={mats} />
      <Diamond frame={frame} />
      <Post params={params} />
    </>
  );
};
