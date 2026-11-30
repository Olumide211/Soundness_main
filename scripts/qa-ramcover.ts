// QA: how much of the frame the ram/die covers per frame (9:16), and how fast it changes.
// A sudden reveal (ram sweeping past the lens) reads as a cut to scene detection.
import * as THREE from "three";
import { cameraAt, fovFor } from "../src/sim/camera";
import { TOTAL_FRAMES } from "../src/sim/util";
import { cycleAt, ramClearance, PLATE_Y, RAM, DIE } from "../src/sim/timeline";
const aspect = Number(process.argv[2] || 9 / 16);
const NX = 27, NY = 48;
const cover: number[] = [];
for (let f = 0; f < TOTAL_FRAMES; f++) {
  const c = cameraAt(f);
  const cam = new THREE.PerspectiveCamera(fovFor(f, aspect), aspect, 0.001, 50);
  cam.position.copy(c.pos); cam.lookAt(c.look); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const cy = cycleAt(f);
  const dieB = PLATE_Y + ramClearance(cy.k, cy.s);
  const boxes = [
    new THREE.Box3(new THREE.Vector3(-DIE.w / 2, dieB, -DIE.d / 2), new THREE.Vector3(DIE.w / 2, dieB + DIE.h, DIE.d / 2)),
    new THREE.Box3(new THREE.Vector3(-RAM.w / 2, dieB + DIE.h, -RAM.d / 2), new THREE.Vector3(RAM.w / 2, dieB + DIE.h + RAM.h + 0.3, RAM.d / 2)),
  ];
  const rc = new THREE.Raycaster(); let hit = 0; const tmp = new THREE.Vector3();
  for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) {
    rc.setFromCamera(new THREE.Vector2(((i + 0.5) / NX) * 2 - 1, ((j + 0.5) / NY) * 2 - 1), cam);
    if (boxes.some((b) => rc.ray.intersectBox(b, tmp))) hit++;
  }
  cover.push(hit / (NX * NY));
}
const d = cover.map((v, f) => ({ f, v, dv: f ? Math.abs(v - cover[f - 1]) : 0, d3: f > 2 ? Math.abs(v - cover[f - 3]) : 0 }));
console.log("max coverage:", d.slice().sort((a, b) => b.v - a.v).slice(0, 6).map((r) => `${r.f}:${r.v.toFixed(2)}`).join("  "));
console.log("max 3-frame coverage change:", d.slice().sort((a, b) => b.d3 - a.d3).slice(0, 8).map((r) => `${r.f}:${r.d3.toFixed(2)}`).join("  "));
if (process.argv[3]) for (const r of d) if (r.f >= Number(process.argv[3]) && r.f < Number(process.argv[4])) console.log(r.f, r.v.toFixed(2));
