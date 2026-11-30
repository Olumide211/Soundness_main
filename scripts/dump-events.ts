import { ev1, contactFrame } from "../src/sim/timeline";
import fs from "node:fs";
const o: Record<string, number> = {};
for (let k = 0; k < 8; k++) { o["contact" + k] = ev1("contact", k).frame; o["descend" + k] = ev1("descend", k).frame; o["contactExact" + k] = contactFrame(k); }
for (const n of ["glassShatter", "canCrush", "metalCrack", "grindStart"] as const) o[n] = ev1(n).frame;
fs.mkdirSync("out", { recursive: true });
fs.writeFileSync("out/events.json", JSON.stringify(o, null, 1));
console.log(JSON.stringify(o));
