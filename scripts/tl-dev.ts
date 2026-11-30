import { EVENTS, contactFrame, cycleStart, ramBottomY, PLATE_Y } from "../src/sim/timeline";
console.log(EVENTS.filter(e=>!["drop","land","sweep","descend"].includes(e.name)).map(e=>`${e.k}:${e.name}@${e.frame}${e.slow?"(slow)":""}`).join("  "));
console.log([0,1,2,3,4,5,6,7].map(k=>`${k}:start ${cycleStart(k)} contact ${contactFrame(k)}`).join(" | "));
let s=""; for (let f=787; f<930; f+=8) s+=`${f}:${(ramBottomY(f)-PLATE_Y).toFixed(3)} `; console.log(s);
