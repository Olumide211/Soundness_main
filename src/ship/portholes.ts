import { ni } from './geom';
// ~1,500+ instanced lit openings: portholes deck by deck (C, D with grouped pairs at the
// dining saloon, E, F, partial G, forecastle & poop), the irregular B-deck windows, the A-deck
// screen, house windows and domes. Each is a recessed brass ring with tungsten (2700 K) glass
// that fails with its compartment's flood level (0.5 s fade + flicker) and the global power.
import * as THREE from 'three';
import { BULKHEAD_X, B_DECK_AFT_X, B_DECK_FWD_X, DECK, FORECASTLE_AFT_X, FWD_WELL_AFT_X, AFT_WELL_FWD_X, POOP_FWD_X, STEM_X, STERN_X, compartmentOf, sheer, BREAK_X } from '../titanicSpec';
import { halfBreadth, yTopHull } from './hullForm';
import { stream } from '../util/rng';
import { WindowSpec } from './superstructure';
import type { StreakSource } from './textures';
import { girthAt } from './hullLoft';
import { REFLECT_LAYER } from '../ocean/reflection';
import { SHIP_GLSL_COMMON } from './materials';

export interface Opening {
  x: number; y: number; z: number; nx: number; ny: number; nz: number;
  w: number; h: number; round: boolean; deck: number; comp: number; warmth: number; level: number; section: 0 | 1;
}

const DECK_IDS: Record<string, number> = { boat: 0, A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7 };

/** Hull porthole layout with realistic gaps at bulkheads, hatches, wells and machinery. */
export function porthLayout(): Opening[] {
  const rng = stream('portholes');
  const out: Opening[] = [];
  const add = (x: number, y: number, side: 1 | -1, deck: string, round = true, w = 0.4, h = 0.4) => {
    const top = yTopHull(x);
    if (y > top - 0.35 && round) return;
    const hb = halfBreadth(x, y);
    if (hb < 0.5) return;
    const e = 0.15;
    const dbdx = (halfBreadth(x + e, y) - halfBreadth(x - e, y)) / (2 * e);
    const dbdy = (halfBreadth(x, Math.min(y + e, top - 0.01)) - halfBreadth(x, y - e)) / (2 * e);
    const n = new THREE.Vector3(-dbdx, -dbdy, 1).normalize();
    const r = rng();
    let level = 1;
    if (r < 0.08) level = 0;
    else if (r < 0.24) level = 0.18 + 0.25 * rng();
    out.push({
      x, y, z: side * hb, nx: n.x, ny: n.y, nz: side * n.z, w, h, round, deck: DECK_IDS[deck], comp: compartmentOf(x),
      warmth: 0.85 + 0.15 * rng(), level, section: x >= BREAK_X ? 0 : 1,
    });
  };
  const nearBulkhead = (x: number) => BULKHEAD_X.some((b) => Math.abs(x - b) < 0.9);
  const row = (deck: 'C' | 'D' | 'E' | 'F' | 'G', x0: number, x1: number, sp: number, opts: { minY?: number; skip?: (x: number) => boolean; pairs?: [number, number] } = {}) => {
    for (const side of [1, -1] as const) {
      for (let x = x0; x > x1; x -= sp) {
        if (nearBulkhead(x) || (opts.skip && opts.skip(x))) continue;
        const y = DECK[deck] + sheer(x) + 1.3;
        if (opts.minY !== undefined && y < opts.minY) continue;
        if (opts.pairs && x < opts.pairs[0] && x > opts.pairs[1]) {
          // dining saloon: grouped pairs
          add(x + 0.3, y, side, deck); add(x - 0.3, y, side, deck);
          continue;
        }
        add(x, y, side, deck);
      }
    }
  };
  const hatch = (x: number) => [112, 104, 88, -96, -108].some((h) => Math.abs(x - h) < 2.2);
  const wellGap = (x: number) => (x < FORECASTLE_AFT_X && x > FWD_WELL_AFT_X) || (x < AFT_WELL_FWD_X && x > POOP_FWD_X);
  row('C', STEM_X - 9, STERN_X + 6, 1.45, { skip: (x) => wellGap(x) || hatch(x) });
  row('D', STEM_X - 11, STERN_X + 8, 1.5, { skip: hatch, pairs: [52, 12] });
  row('E', STEM_X - 13, STERN_X + 10, 1.4, { skip: hatch });
  row('F', STEM_X - 16, STERN_X + 12, 1.5, { skip: (x) => hatch(x) || (x < 20 && x > -10) });
  row('G', STEM_X - 18, STERN_X + 14, 1.75, { minY: 1.6, skip: (x) => (x < 72 && x > -84) || hatch(x) });
  // forecastle and poop sides (B level)
  for (const [x0, x1] of [[STEM_X - 7, FORECASTLE_AFT_X + 1], [POOP_FWD_X - 1, STERN_X + 6]]) {
    for (const side of [1, -1] as const) for (let x = x0; x > x1; x -= 2.3) add(x, DECK.B + sheer(x) + 0.75, side, 'B');
  }
  // B deck: irregularly spaced first-class suite windows (rectangular) in the shell plating
  {
    const r2 = stream('bdeck-windows');
    for (const side of [1, -1] as const) {
      let x = B_DECK_FWD_X - 3;
      while (x > B_DECK_AFT_X + 3) {
        const group = 1 + Math.floor(r2() * 4);
        for (let g = 0; g < group && x > B_DECK_AFT_X + 3; g++) {
          if (!nearBulkhead(x)) add(x, DECK.B + sheer(x) + 1.05, side, 'B', false, 0.85, 1.0);
          x -= 1.35 + r2() * 0.5;
        }
        x -= 1.8 + r2() * 4.5;
      }
    }
  }
  return out;
}

export function openingsFromWindows(ws: WindowSpec[]): Opening[] {
  return ws.map((w) => {
    const n = new THREE.Vector3(w.nx, 0, w.nz);
    let ny = 0;
    if (n.lengthSq() < 1e-6) { n.set(0, 0, 0); ny = 1; } else n.normalize();
    return {
      x: w.x, y: w.y, z: w.z, nx: n.x, ny, nz: n.z, w: w.w, h: w.h, round: false, deck: w.deck, comp: compartmentOf(w.x),
      warmth: w.warmth, level: w.kind === 4 ? 0.5 : 1, section: (w.x >= BREAK_X ? 0 : 1) as 0 | 1,
    };
  });
}

/** Rust streaks from the portholes and scuppers for the hull atlas bake. */
export function streakSources(ops: Opening[]): StreakSource[] {
  const r = stream('streaks');
  const out: StreakSource[] = [];
  for (const o of ops) {
    if (o.z <= 0 || o.y > 15) continue; // atlas is shared by both sides
    if (r() < 0.55) out.push({ x: o.x, girth: girthAt(o.x, o.y - o.h * 0.5), strength: 0.25 + 0.55 * r(), width: 0.08 + 0.1 * r(), length: 1.0 + 3.5 * r(), kind: 0 });
  }
  // scuppers along the decks
  for (let x = STEM_X - 6; x > STERN_X + 4; x -= 6.5 + r() * 5) {
    const y = DECK.C + sheer(x) + 0.15;
    out.push({ x, girth: girthAt(x, y), strength: 0.5 + 0.5 * r(), width: 0.12 + 0.12 * r(), length: 3 + 6 * r(), kind: 0 });
    out.push({ x: x + 0.6, girth: girthAt(x, y), strength: 0.4, width: 0.3, length: 2 + 4 * r(), kind: 1 });
  }
  return out;
}

// ---------------- instanced rendering ----------------
function portholeGeometry(): THREE.BufferGeometry {
  // profile (r, z): recess wall -> brass rim -> back to hull; then the glass disc (marked)
  const prof = [[0.168, 0.004], [0.172, 0.018], [0.19, 0.03], [0.215, 0.034], [0.24, 0.024], [0.252, 0.0], [0.255, -0.03]];
  const rim = new THREE.LatheGeometry(prof.map(([r, z]) => new THREE.Vector2(r, z)), 24);
  rim.rotateX(Math.PI / 2);
  const glass = new THREE.CircleGeometry(0.172, 24);
  glass.translate(0, 0, 0.012);
  return mergeMarked(ni(rim), ni(glass));
}
function windowGeometry(): THREE.BufferGeometry {
  // unit rounded-rect frame (scaled per instance) + glass
  const s = new THREE.Shape();
  const hole = new THREE.Path();
  const r = 0.08;
  const rr = (p: THREE.Path, w: number, h: number, rad: number) => {
    p.moveTo(-w / 2 + rad, -h / 2); p.lineTo(w / 2 - rad, -h / 2); p.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + rad);
    p.lineTo(w / 2, h / 2 - rad); p.quadraticCurveTo(w / 2, h / 2, w / 2 - rad, h / 2); p.lineTo(-w / 2 + rad, h / 2);
    p.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - rad); p.lineTo(-w / 2, -h / 2 + rad); p.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + rad, -h / 2);
  };
  rr(s, 1.12, 1.12, r * 1.3);
  rr(hole, 1.0, 1.0, r);
  s.holes.push(hole);
  const frame = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1 });
  const glass = new THREE.PlaneGeometry(1.0, 1.0);
  glass.translate(0, 0, 0.012);
  return mergeMarked(ni(frame), ni(glass));
}
function mergeMarked(rim: THREE.BufferGeometry, glass: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const g of [rim, glass]) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  const n1 = rim.attributes.position.count, n2 = glass.attributes.position.count;
  const P = new Float32Array((n1 + n2) * 3), N = new Float32Array((n1 + n2) * 3), U = new Float32Array((n1 + n2) * 2), M = new Float32Array(n1 + n2);
  P.set(rim.attributes.position.array as Float32Array, 0); P.set(glass.attributes.position.array as Float32Array, n1 * 3);
  N.set(rim.attributes.normal.array as Float32Array, 0); N.set(glass.attributes.normal.array as Float32Array, n1 * 3);
  U.set(rim.attributes.uv.array as Float32Array, 0); U.set(glass.attributes.uv.array as Float32Array, n1 * 2);
  for (let i = n1; i < n1 + n2; i++) M[i] = 1;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  g.setAttribute('glass', new THREE.BufferAttribute(M, 1));
  return g;
}

export interface LightUniforms {
  uFlood: { value: number[] };
  uFloodRate: { value: number[] };
  uElectric: { value: THREE.Vector3 };
  uTime: { value: number };
  uIntensity: { value: number };
}

export function makeLightUniforms(): LightUniforms {
  return {
    uFlood: { value: new Array(16).fill(-20) },
    uFloodRate: { value: new Array(16).fill(0.1) },
    uElectric: { value: new THREE.Vector3(1, 0, 0) },
    uTime: { value: 0 },
    uIntensity: { value: 1 },
  };
}

function lightMaterial(u: LightUniforms, round: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: round ? 0x8a6a35 : 0xdedad0, roughness: round ? 0.32 : 0.45, metalness: round ? 1.0 : 0.0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float glass;
      attribute vec4 iInfo;   // comp, warmth, level, deck
      attribute vec3 iLocal;  // ship-frame position
      uniform float uFlood[16];
      uniform float uFloodRate[16];
      uniform vec3 uElectric;
      uniform float uTime;
      uniform float uIntensity;
      varying float vGlass;
      varying vec3 vEmit;
      float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
      ${SHIP_GLSL_COMMON}
    `).replace('#include <begin_vertex>', `#include <begin_vertex>
      vGlass = glass;
      {
        int c = int(iInfo.x + 0.5);
        float lvl = uFlood[c];
        float rate = max(uFloodRate[c], 0.01);
        float age = (lvl - iLocal.y) / rate; // timeline seconds since the water reached it
        float on = 1.0;
        float seed = h11(iLocal.x * 13.1 + iLocal.y * 7.3 + iLocal.z * 3.7);
        if (age > 0.0) {
          float fl = step(0.5, fract(sin(uTime * 37.0 + seed * 91.0) * 43758.5));
          on = age < 0.5 ? (1.0 - age / 0.5) * mix(0.3, 1.0, fl) : 0.0;
        }
        float e = uElectric.x;
        // global decay flicker varies per light
        if (uElectric.y > 0.3 && h11(seed * 17.0 + floor(uTime * 9.0)) < uElectric.y * 0.25) e *= 0.4;
        vec3 col = lampColor(uElectric.y) * vec3(1.0, mix(0.95, 1.0, iInfo.y), mix(0.85, 1.0, iInfo.y));
        vEmit = col * on * e * iInfo.z * uIntensity * (0.85 + 0.3 * seed);
      }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying float vGlass;
      varying vec3 vEmit;`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      if (vGlass > 0.5) {
        diffuseColor.rgb = vec3(0.02);
        totalEmissiveRadiance = vEmit * 4.0;
      }`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      if (vGlass > 0.5) roughnessFactor = 0.08;`).replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      if (vGlass > 0.5) metalnessFactor = 0.0;`);
  };
  m.customProgramCacheKey = () => 'shiplight-' + round;
  return m;
}

export class ShipLights {
  readonly meshes: { section: 0 | 1; mesh: THREE.InstancedMesh }[] = [];
  readonly uniforms: [LightUniforms, LightUniforms] = [makeLightUniforms(), makeLightUniforms()];
  readonly count: number;
  constructor(readonly openings: Opening[]) {
    this.count = openings.length;
    const pg = portholeGeometry(), wg = windowGeometry();
    for (const section of [0, 1] as const) {
      for (const round of [true, false]) {
        const list = openings.filter((o) => o.section === section && o.round === round);
        if (!list.length) continue;
        const g = (round ? pg : wg).clone();
        const info = new Float32Array(list.length * 4), loc = new Float32Array(list.length * 3);
        const mesh = new THREE.InstancedMesh(g, lightMaterial(this.uniforms[section], round), list.length);
        const m = new THREE.Matrix4(), q = new THREE.Quaternion();
        list.forEach((o, i) => {
          info.set([o.comp, o.warmth, o.level, o.deck], i * 4);
          loc.set([o.x, o.y, o.z], i * 3);
          const n = new THREE.Vector3(o.nx, o.ny, o.nz).normalize();
          q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
          if (!round && Math.abs(o.ny) < 0.5) {
            // keep rectangular windows upright
            const up = new THREE.Vector3(0, 1, 0);
            const xAxis = new THREE.Vector3().crossVectors(up, n).normalize();
            const yAxis = new THREE.Vector3().crossVectors(n, xAxis);
            m.makeBasis(xAxis, yAxis, n);
            q.setFromRotationMatrix(m);
          }
          m.compose(new THREE.Vector3(o.x + o.nx * 0.01, o.y, o.z + o.nz * 0.01), q, round ? new THREE.Vector3(1, 1, 1) : new THREE.Vector3(o.w, o.h, 1));
          mesh.setMatrixAt(i, m);
        });
        g.setAttribute('iInfo', new THREE.InstancedBufferAttribute(info, 4));
        g.setAttribute('iLocal', new THREE.InstancedBufferAttribute(loc, 3));
        mesh.layers.enable(REFLECT_LAYER);
        mesh.frustumCulled = false;
        this.meshes.push({ section, mesh });
      }
    }
  }
}
