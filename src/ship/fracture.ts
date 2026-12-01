// Pre-authored procedural fracture between funnels 3 and 4: the hull meets at a plate-shaped
// tear (hullLoft.tearOffset). Here: exposed deck cross-sections at every deck level with torn
// plate edges, broken frames sticking out, bent/curled shell plates, hanging pipes and cables.
import * as THREE from 'three';
import { Collector } from './collector';
import { BREAK_X, DECK, DeckName, sheer } from '../titanicSpec';
import { deckSurface, rod, tube, hullHB } from './geom';
import { tearOffset } from './hullLoft';
import { hash1 } from '../util/rng';
import { reg } from '../qa/registry';

const LEVELS: DeckName[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'orlop', 'tankTop'];

export function buildFracture(col: Collector): void {
  let s = 0;
  const r = () => hash1(s++, 515);
  for (const name of LEVELS) {
    const y0 = DECK[name];
    const yFn = (x: number) => y0 + sheer(x) - 0.15;
    const span = 9;
    // internal deck slabs reaching the torn edge (both sections), steel underside + timber top
    const bow = deckSurface(BREAK_X + span, BREAK_X, yFn, 0.25, 10, { tearAft: true, seed: 40 + y0 * 3 });
    const stern = deckSurface(BREAK_X, BREAK_X - span, yFn, 0.25, 10, { tearFwd: true, seed: 40 + y0 * 3 });
    reg(`deck:${name}`, bow);
    col.add('bow', name === 'A' ? 'deck' : 'interior', bow);
    col.add('stern', name === 'A' ? 'deck' : 'interior', stern);
    const under = (x: number) => yFn(x) - 0.3;
    col.add('bow', 'interior', deckSurface(BREAK_X + span, BREAK_X, under, 0.25, 6, { tearAft: true, seed: 41 + y0 * 3 }));
    col.add('stern', 'interior', deckSurface(BREAK_X, BREAK_X - span, under, 0.25, 6, { tearFwd: true, seed: 41 + y0 * 3 }));
  }
  // broken frames (vertical ribs) and bent shell plates at the tear
  for (const [sec, dir] of [['bow', 1], ['stern', -1]] as const) {
    for (let k = 0; k < 26; k++) {
      const side = r() < 0.5 ? -1 : 1;
      const y = -9 + r() * 22;
      const x = BREAK_X + tearOffset(y + 11) + dir * (0.3 + r() * 1.5);
      const z = side * (hullHB(x, y) - 0.35);
      const len = 1.5 + r() * 4;
      const bend = new THREE.Vector3((r() - 0.2) * dir * -2.5, (r() - 0.5) * 1.5, side * r() * 1.5);
      col.add(sec, 'interior', rod(new THREE.Vector3(x, y, z), new THREE.Vector3(x, y + len, z).add(bend), 0.09, 5));
    }
    for (let k = 0; k < 9; k++) {
      // curled plate: a curved strip peeled off the shell
      const side = r() < 0.5 ? -1 : 1;
      const y = -6 + r() * 18;
      const x0 = BREAK_X + tearOffset(y + 11) - dir * 0.2;
      const pts: number[] = [], idx: number[] = [];
      const W = 1.8, L = 2.5 + r() * 2.5, curl = 0.6 + r() * 0.8;
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const a = t * curl * Math.PI;
        const along = Math.sin(a) / Math.max(curl * Math.PI, 0.1) * L;
        const out = (1 - Math.cos(a)) / Math.max(curl * Math.PI, 0.1) * L;
        for (const j of [0, 1]) {
          const yy = y + j * W;
          const zz = side * (hullHB(x0, yy) + out * 0.8);
          pts.push(x0 - dir * along, yy, zz);
        }
      }
      for (let i = 0; i < 8; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      col.add(sec, 'hullx', g);
    }
    // hanging pipes and cables
    for (let k = 0; k < 14; k++) {
      const y = -2 + r() * 16, z = (r() - 0.5) * 22;
      const x = BREAK_X + dir * 0.5;
      const drop = 2 + r() * 6;
      const pts = [new THREE.Vector3(x + dir * 2, y, z), new THREE.Vector3(x - dir * 0.5, y - drop * 0.4, z + (r() - 0.5)), new THREE.Vector3(x - dir * 1.2, y - drop, z + (r() - 0.5) * 2)];
      col.add(sec, 'interior', tube(pts, k % 3 === 0 ? 0.18 : 0.05, 6));
    }
  }
}
