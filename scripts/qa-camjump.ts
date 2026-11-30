// QA: camera continuity — max per-frame translation and rotation (no hidden cuts).
import * as THREE from "three";
import { cameraAt } from "../src/sim/camera";
import { TOTAL_FRAMES } from "../src/sim/util";
const rows: { f: number; dp: number; da: number }[] = [];
let prevP: THREE.Vector3 | null = null, prevD: THREE.Vector3 | null = null;
for (let f = 0; f < TOTAL_FRAMES; f++) {
  const c = cameraAt(f);
  const d = c.look.clone().sub(c.pos).normalize();
  if (prevP && prevD) rows.push({ f, dp: c.pos.distanceTo(prevP), da: (Math.acos(Math.min(1, d.dot(prevD))) * 180) / Math.PI });
  prevP = c.pos; prevD = d;
}
rows.sort((a, b) => b.da - a.da);
console.log("top rotation jumps (deg/frame):", rows.slice(0, 6).map((r) => `${r.f}:${r.da.toFixed(2)}`).join("  "));
rows.sort((a, b) => b.dp - a.dp);
console.log("top translation jumps (m/frame):", rows.slice(0, 6).map((r) => `${r.f}:${r.dp.toFixed(3)}`).join("  "));
