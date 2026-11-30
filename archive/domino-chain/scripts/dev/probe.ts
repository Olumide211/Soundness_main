import * as THREE from "three";
import { cameraAt, fovFor, activeObject } from "../../src/sim/camera";
const fm = { w: 1080, h: 1920 };
const cam = new THREE.PerspectiveCamera(40, fm.w / fm.h, 0.02, 200);
for (const f of [30,32,34,36,38,40,686,690,695,700,705,708]) {
  const c = cameraAt(f); cam.fov = fovFor(f, fm.w/fm.h); cam.position.copy(c.pos); cam.lookAt(c.look); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  const a = activeObject(f); const p = a.raw.clone().project(cam);
  const dist = cam.position.distanceTo(a.raw);
  const pr = (a.r / (2 * dist * Math.tan((cam.fov * Math.PI) / 360))) * fm.h;
  console.log(f, "sx", ((p.x*0.5+0.5)*fm.w).toFixed(0), "sy", ((-p.y*0.5+0.5)*fm.h).toFixed(0), "pr", pr.toFixed(0), "dist", dist.toFixed(2), "z", p.z.toFixed(3));
}
