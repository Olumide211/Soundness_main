import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { cameraAt, fovFor } from "../sim/camera";
import { BELL, BELL_FRAME, bellShimmer } from "../sim/timeline";
import { clamp } from "../sim/util";
import { Books } from "./Books";
import { CarTrack, ToyCar } from "./Car";
import { Dominoes } from "./Dominoes";
import { Floor } from "./Floor";
import { Lever, Peg } from "./Lever";
import { Lighting } from "./Lighting";
import { Post, PostParams } from "./Post";
import { Marble, SpiralTrack } from "./Spiral";
import { BellStand, Mousetrap, WoodBall } from "./Trap";

const _v = new THREE.Vector3();

export const ChainScene: React.FC<{ frame: number }> = ({ frame }) => {
  const { camera, size } = useThree();
  const cs = cameraAt(frame);

  // Camera is placed in a layout effect, i.e. before Remotion's ThreeCanvas
  // advances/renders the frame (that happens in a passive effect).
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.position.copy(cs.pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(cs.look);
    cam.fov = fovFor(frame, size.width / size.height);
    cam.near = 0.03;
    cam.far = 140;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  });

  const params: PostParams = useMemo(() => {
    // ring waves centred on the bell, in screen uv
    const cam = camera as THREE.PerspectiveCamera;
    cam.position.copy(cs.pos);
    cam.lookAt(cs.look);
    cam.fov = fovFor(frame, size.width / size.height);
    cam.aspect = size.width / size.height;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    _v.set(BELL.x, BELL.hangY - 0.3, BELL.z).project(cam);
    const center = new THREE.Vector2(_v.x * 0.5 + 0.5, _v.y * 0.5 + 0.5);
    const radii = new THREE.Vector4(-1, -1, -1, -1);
    const amps = new THREE.Vector4(0, 0, 0, 0);
    const starts = [0, 7, 14, 21];
    starts.forEach((s, i) => {
      const t = (frame - BELL_FRAME - s) / 30;
      if (t >= 0 && t < 1.6) {
        const r = 0.035 + t * 0.42;
        const a = 0.0028 * Math.exp(-t * 2.2) * (1 - i * 0.18) * clamp(t * 12, 0, 1);
        radii.setComponent(i, r);
        amps.setComponent(i, a);
      }
    });
    const sh = bellShimmer(frame);
    return {
      focus: cs.focus,
      bokeh: cs.bokeh,
      focusRange: 0.55 + cs.pos.distanceTo(cs.focus) * 0.28,
      bloom: 0.55 + 1.1 * sh,
      ringCenter: center,
      ringRadii: radii,
      ringAmps: amps,
      frame,
    };
  }, [frame, camera, size, cs.pos, cs.look, cs.focus, cs.bokeh]);

  return (
    <>
      <Lighting frame={frame} />
      <Floor />
      <Peg frame={frame} />
      <Dominoes frame={frame} />
      <Lever frame={frame} />
      <SpiralTrack />
      <Marble frame={frame} />
      <CarTrack />
      <ToyCar frame={frame} />
      <Books frame={frame} />
      <Mousetrap frame={frame} />
      <WoodBall frame={frame} />
      <BellStand frame={frame} />
      <Post params={params} />
    </>
  );
};
