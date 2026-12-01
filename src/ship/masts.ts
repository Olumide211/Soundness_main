// Two raked masts (tapered lofted poles), crow's nest, cargo booms; rigging (shrouds with
// ratlines, fore/back stays) and the four Marconi aerial wires with the lead-in are emitted
// as wire segments.
import * as THREE from 'three';
import { Collector } from './collector';
import { CROWS_NEST_Y, DECK, FOREMAST_X, MAINMAST_X, MAST_RAKE_DEG, MAST_TOP_Y, STEM_X, sheer, aftOfStem } from '../titanicSpec';
import { DEG } from '../util/rng';
import { at, hullHB, rod } from './geom';
import { WireSet } from './wires';
import { reg } from '../qa/registry';

export function mastAxisX(baseX: number, baseY: number, y: number): number {
  return baseX - (y - baseY) * Math.tan(MAST_RAKE_DEG * DEG);
}

export interface MastInfo { baseX: number; baseY: number; topX: number; topY: number }

export function buildMasts(col: Collector): MastInfo[] {
  const out: MastInfo[] = [];
  const defs: [number, 'bow' | 'stern'][] = [[FOREMAST_X, 'bow'], [MAINMAST_X, 'stern']];
  for (const [bx, sec] of defs) {
    const baseY = DECK.B + sheer(bx);
    const topY = MAST_TOP_Y;
    // tapered pole: lathe of radius vs height, then sheared aft for the rake
    const pts: THREE.Vector2[] = [];
    const H = topY - baseY;
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      pts.push(new THREE.Vector2(0.42 * (1 - t) + 0.13 * t, t * H));
    }
    pts.push(new THREE.Vector2(0.17, H + 0.05), new THREE.Vector2(0.0, H + 0.12));
    const g = new THREE.LatheGeometry(pts, 16);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) - p.getY(i) * Math.tan(MAST_RAKE_DEG * DEG));
    g.translate(bx, baseY, 0);
    g.computeVertexNormals();
    col.add(sec, 'buff', reg('mast:' + sec, g));
    const topX = mastAxisX(bx, baseY, topY);
    out.push({ baseX: bx, baseY, topX, topY });
    // mast table / tabernacle at the base
    col.add(sec, 'buff', at(new THREE.CylinderGeometry(0.7, 0.85, 0.9, 16), bx, baseY + 0.45, 0));
    // aerial spreader (yard) near the top
    col.add(sec, 'black', rod(new THREE.Vector3(mastAxisX(bx, baseY, topY - 1.2), topY - 1.2, -1.6), new THREE.Vector3(mastAxisX(bx, baseY, topY - 1.2), topY - 1.2, 1.6), 0.06, 6));
    // cargo booms (derricks) resting fore/aft
    for (const dir of [1, -1]) {
      const a = new THREE.Vector3(mastAxisX(bx, baseY, baseY + 1.6), baseY + 1.6, 0);
      const b = new THREE.Vector3(bx + dir * 11, baseY + 3.8, dir * 0.4);
      col.add(sec, 'buff', rod(a, b, 0.17, 8, 0.12));
    }
    if (sec === 'bow') {
      // crow's nest: a barrel around the mast with a rim and an access hatch
      const y = CROWS_NEST_Y;
      const cx = mastAxisX(bx, baseY, y);
      const barrel = new THREE.CylinderGeometry(0.95, 0.85, 1.3, 20, 1, true);
      col.add(sec, 'white', at(barrel, cx, y + 0.65, 0));
      col.add(sec, 'white', at(new THREE.TorusGeometry(0.95, 0.06, 6, 20).rotateX(Math.PI / 2), cx, y + 1.3, 0));
      col.add(sec, 'dark', at(new THREE.CylinderGeometry(0.86, 0.86, 0.08, 20), cx, y + 0.04, 0));
    }
  }
  return out;
}

export function addRigging(w: WireSet, masts: MastInfo[], section: 'bow' | 'stern', breakOK = true): void {
  const fore = masts[0], main = masts[1];
  const m = section === 'bow' ? fore : main;
  const R = 0.018;
  // shrouds: 4 per side from 70% height to the ship side, with ratlines between them
  const y0 = m.baseY + (m.topY - m.baseY) * 0.42;
  for (const s of [1, -1]) {
    const shrouds: [THREE.Vector3, THREE.Vector3][] = [];
    for (let k = 0; k < 4; k++) {
      const top = new THREE.Vector3(mastAxisX(m.baseX, m.baseY, y0) - k * 0.12, y0, s * 0.35);
      const dx = m.baseX - 2.4 - k * 1.3;
      const dy = DECK.B + sheer(dx) + (section === 'bow' ? 1.1 : 0.3);
      const bot = new THREE.Vector3(dx, dy, s * (hullHB(dx, 12.5) - 0.2));
      w.add(bot, top, R * 1.3);
      shrouds.push([bot, top]);
    }
    for (let t = 0.06; t < 0.9; t += 0.045) {
      for (let k = 0; k < 3; k++) {
        const a = shrouds[k][0].clone().lerp(shrouds[k][1], t);
        const b = shrouds[k + 1][0].clone().lerp(shrouds[k + 1][1], t);
        w.add(a, b, 0.009);
      }
    }
  }
  if (section === 'bow') {
    // forestay to the stem head
    const top = new THREE.Vector3(mastAxisX(m.baseX, m.baseY, m.topY - 2), m.topY - 2, 0);
    w.add(top, new THREE.Vector3(STEM_X - 0.8, DECK.B + sheer(STEM_X) + 1.3, 0), R * 1.5);
    // Marconi aerial: 4 parallel wires between the mast tops + lead-in to the wireless room
    if (breakOK) {
      const ft = new THREE.Vector3(fore.topX, fore.topY - 1.2, 0), mt = new THREE.Vector3(main.topX, main.topY - 1.2, 0);
      for (const z of [-1.35, -0.45, 0.45, 1.35]) {
        w.addSag(new THREE.Vector3(ft.x, ft.y, z), new THREE.Vector3(mt.x, mt.y, z), 2.2, 24, 0.012);
      }
      const wx = aftOfStem(96), wy = DECK.boat + sheer(wx) + 2.8;
      w.addSag(new THREE.Vector3(fore.topX - 40, fore.topY - 3.3, 0), new THREE.Vector3(wx, wy, -3), 0.6, 8, 0.014);
    }
  } else {
    const top = new THREE.Vector3(mastAxisX(m.baseX, m.baseY, m.topY - 2), m.topY - 2, 0);
    w.add(top, new THREE.Vector3(m.baseX - 40, DECK.B + sheer(m.baseX - 40) + 1.2, 0), R * 1.4);
  }
}
