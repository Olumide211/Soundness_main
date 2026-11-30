// All sound cues derived from the ONE shared EVENTS array.
import { EVENTS, ChainEvent, OBJECTS, pressure, evOf, cycleStart } from "../sim/timeline";
import { clamp, TOTAL_FRAMES } from "../sim/util";

export interface Cue {
  file: string;
  from: number;
  dur?: number;
  volume: number;
  rate: number;
  fadeIn?: number;
  fadeOut?: number;
  tag: string;
  effectiveRate?: number;
}
const SLOW_RATE = 0.6;
const f = (n: string) => `sfx/${n}.wav`;
export const cues: Cue[] = [];
// In the 0.5x slow-mo windows one-shots play at ~0.6x speed (lower, heavier).
// The 0.6x is baked into "-slow" copies (ffmpeg asetrate on the same recording)
// because runtime resampling added ~1.5 frames of latency; onsets stay exact.
const SLOW_BAKED = new Set(["ram-clunk", "anvil-hit", "egg-crack", "egg-squish", "rubber-squash", "crayon-snap", "glass-tension", "glass-shatter", "gummy-squish", "can-crush", "wood-splinter"]);
const add = (e: ChainEvent, file: string, volume: number, extra: Partial<Cue> = {}) => {
  const baked = e.slow && SLOW_BAKED.has(file) && extra.rate === undefined;
  cues.push({
    file: f(baked ? `${file}-slow` : file),
    from: e.frame,
    volume,
    rate: baked ? 1 : e.slow && extra.rate === undefined ? SLOW_RATE : 1,
    effectiveRate: baked ? SLOW_RATE : undefined,
    tag: `${e.name}:${e.k}`,
    ...extra,
  });
};

for (const e of EVENTS) {
  const kind = OBJECTS[e.k].kind;
  switch (e.name) {
    case "land":
      if (["marble", "can", "wood", "diamond"].includes(kind)) add(e, "anvil-hit", 0.08, { rate: 1.5 });
      break;
    case "contact": {
      const soft = kind === "egg" || kind === "gummy" || kind === "duck";
      if (kind !== "diamond") add(e, "ram-clunk", soft ? 0.3 : 0.48);
      break;
    }
    case "eggCrack": add(e, "egg-crack", 0.75); break;
    case "eggSquish": add(e, "egg-squish", 0.7); break;
    case "duckSquash": add(e, "rubber-squash", 0.62); break;
    case "duckSpring": add(e, "rubber-spring", 0.5); break;
    case "crayonSnap": add(e, "crayon-snap", 0.65); break;
    case "glassTension": add(e, "glass-tension", 0.55); break;
    case "glassShatter": add(e, "glass-shatter", 0.33); break;
    case "gummySquish": add(e, "gummy-squish", 3.2); break;
    case "canCrush": add(e, "can-crush", 0.26); break;
    case "canFizz": add(e, "soda-fizz", 0.45); break;
    case "woodSplinter": add(e, "wood-splinter", 0.72); break;
    case "diamondContact": add(e, "anvil-hit", 0.5); add(e, "ram-clunk", 0.45); break;
    case "grindStart": {
      const lift = evOf("lift", 7)[0].frame;
      add(e, "metal-grind", 1.6, { dur: lift - e.frame + 10, fadeIn: 12, fadeOut: 14, rate: 0.85 });
      break;
    }
    case "sparks": {
      const lift = evOf("lift", 7)[0].frame;
      add(e, "sparks", 0.32, { dur: Math.min(126, lift - e.frame), fadeIn: 6, fadeOut: 12 });
      break;
    }
    case "metalCrack": add(e, "metal-crack", 0.74); break;
    case "lift": add(e, "pressure-hiss", 0.32, { rate: 0.9 }); break;
    case "sweep": add(e, "metal-grind", 0.22, { dur: 16, fadeIn: 3, fadeOut: 5, rate: 1.25 }); break;
    default:
      break;
  }
}

// hydraulic hum under each descent/press, pitch rising with pressure (stepwise, crossfaded)
export interface LoopSeg { from: number; dur: number; volume: number; rate: number; trimBefore: number; fadeIn: number; fadeOut: number }
export const humSegs: LoopSeg[] = [];
{
  const SEG = 8;
  const XF = 4;
  const descends = evOf("descend");
  const lifts = evOf("lift");
  descends.forEach((d, i) => {
    const end = lifts[i].frame + 10;
    let n = 0;
    for (let s = d.frame; s < end; s += SEG) {
      const e = Math.min(end, s + SEG);
      const p = pressure((s + e) / 2);
      const first = s === d.frame;
      const last = e >= end;
      humSegs.push({
        from: s,
        dur: e - s + (last ? 8 : XF),
        volume: clamp(0.12 + 0.16 * p, 0.1, 0.3),
        rate: clamp(0.82 + 0.4 * p, 0.8, 1.25),
        trimBefore: 30 + ((n * 37 + i * 91) % 420),
        fadeIn: first ? 8 : XF,
        fadeOut: last ? 8 : XF,
      });
      n++;
    }
  });
}
export const ROOM = { file: f("room-tone"), volume: 0.55, fade: 10 };
export { TOTAL_FRAMES, cycleStart };
