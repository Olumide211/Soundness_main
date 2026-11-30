import { leverBetaF } from "../../src/sim/dominoes";
import { dominoAngle } from "../../src/sim/timeline";
let s=""; for (let f=262; f<275; f++) s+=`${f}:${(dominoAngle(119,f)*57.3).toFixed(0)}/${leverBetaF(f).toFixed(2)} `; console.log(s);
