import { ev } from "../src/sim/timeline";
import fs from "node:fs";
const names = ["marbleStart", "marbleHitCar", "carHitBook", "bookHitsTrigger", "mousetrapSnap", "ballLaunch", "ballHitsStriker", "ballHitsBell"] as const;
const o: Record<string, number> = {};
for (const n of names) o[n] = ev(n).frame;
fs.writeFileSync("out/events.json", JSON.stringify(o, null, 1));
console.log(o);
