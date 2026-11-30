// QA: project the active object for every frame in both aspect ratios and
// verify it stays inside a 72px safe margin.
import * as THREE from "three";
import { cameraAt, fovFor, activeObject } from "../src/sim/camera";
import { TOTAL_FRAMES } from "../src/sim/util";

const formats = [
  { name: "9x16", w: 1080, h: 1920 },
  { name: "4x5", w: 1080, h: 1350 },
];
const M = 72;
let fails = 0;
for (const fm of formats) {
  const cam = new THREE.PerspectiveCamera(40, fm.w / fm.h, 0.02, 200);
  let worst = Infinity;
  let worstF = -1;
  const bad: number[] = [];
  for (let f = 0; f < TOTAL_FRAMES; f++) {
    const c = cameraAt(f);
    cam.fov = fovFor(f, fm.w / fm.h);
    cam.position.copy(c.pos);
    cam.lookAt(c.look);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const a = activeObject(f);
    const p = a.raw.clone().project(cam);
    const sx = (p.x * 0.5 + 0.5) * fm.w;
    const sy = (-p.y * 0.5 + 0.5) * fm.h;
    // pixel radius of the object's bounding sphere
    const dist = cam.position.distanceTo(a.raw);
    const pr = (a.r / (2 * dist * Math.tan((cam.fov * Math.PI) / 360))) * fm.h;
    const margin = Math.min(sx - pr, fm.w - sx - pr, sy - pr, fm.h - sy - pr);
    if (p.z > 1 || margin < M) bad.push(f);
    if (margin < worst) {
      worst = margin;
      worstF = f;
    }
  }
  console.log(`${fm.name}: worst margin ${worst.toFixed(0)}px at frame ${worstF}; frames below ${M}px: ${bad.length}`);
  if (bad.length) {
    const ranges: string[] = [];
    let s = bad[0];
    for (let i = 1; i <= bad.length; i++) {
      if (i === bad.length || bad[i] !== bad[i - 1] + 1) {
        ranges.push(`${s}-${bad[i - 1]}`);
        s = bad[i];
      }
    }
    console.log("  ranges:", ranges.join(", "));
    fails++;
  }
}
process.exit(fails ? 1 : 0);
