import * as THREE from "three";
import { cameraAt, fovFor, activeObject } from "../src/sim/camera";
const fm = { w: 1080, h: 1920 };
const cam = new THREE.PerspectiveCamera(40, fm.w / fm.h, 0.005, 50);
const frames = process.argv.slice(2).map(Number);
for (const f of frames) {
  const c = cameraAt(f); cam.fov = fovFor(f, fm.w/fm.h); cam.position.copy(c.pos); cam.lookAt(c.look); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  const a = activeObject(f); const p = a.p.clone().project(cam); const dist = cam.position.distanceTo(a.p);
  const pr = (a.r / (2 * dist * Math.tan((cam.fov * Math.PI) / 360))) * fm.h;
  console.log(f, "sx", ((p.x*0.5+0.5)*fm.w).toFixed(0), "sy", ((-p.y*0.5+0.5)*fm.h).toFixed(0), "pr", pr.toFixed(0), "d", dist.toFixed(3), "fov", cam.fov.toFixed(1), "cam", c.pos.toArray().map(v=>v.toFixed(3)).join(","), "obj", a.p.toArray().map(v=>v.toFixed(3)).join(","));
}
