// Decks, bulwarks, well-deck faces, A-deck promenade (enclosed window screen forward, open
// arched openings aft), navigating bridge, deckhouses, domes, skylights, vents, cranes, hatches,
// docking bridge and railings. Also exports window / lamp layouts used by the light systems.
import * as THREE from 'three';
import { Collector, sectionOf } from './collector';
import {
  BOAT_DECK_AFT_X, BOAT_DECK_FWD_X, BREAK_X, B_DECK_AFT_X, B_DECK_FWD_X, DECK, FORECASTLE_AFT_X, FUNNEL_X,
  FWD_WELL_AFT_X, AFT_WELL_FWD_X, POOP_FWD_X, STEM_X, STERN_X, aftOfStem, deckY, sheer, BOATS,
} from '../titanicSpec';
import { at, bbox, deckSurface, endFace, extrudeOnSide, hullHB, rod, roundedRectPath, sideStrip, tube } from './geom';
import { yTopHull, yTopLower } from './hullForm';
import { stream } from '../util/rng';
import { reg } from '../qa/registry';

export const A_DECK_FWD_X = 79.5;
export const A_DECK_AFT_X = -82.0;
export const A_ENCLOSED_AFT_X = 8.0;

export interface WindowSpec { x: number; y: number; z: number; w: number; h: number; nx: number; nz: number; warmth: number; kind: number; deck: number }
export interface LampSpec { x: number; y: number; z: number; i: number }

export interface SuperResult { windows: WindowSpec[]; lamps: LampSpec[]; railPaths: THREE.Vector3[][]; houses: { x0: number; x1: number; z0: number; z1: number; y: number }[] }

const boatDeckY = (x: number) => deckY('boat', x);
const aDeckY = (x: number) => deckY('A', x);

export function buildSuperstructure(col: Collector): SuperResult {
  const rng = stream('superstructure');
  const windows: WindowSpec[] = [];
  const lamps: LampSpec[] = [];
  const railPaths: THREE.Vector3[][] = [];
  const houses: SuperResult['houses'] = [];

  // ---------------- weather decks ----------------
  const fcY = (x: number) => DECK.B + sheer(x);
  const wellY = (x: number) => DECK.C + sheer(x);
  col.add('bow', 'deck', reg('deck:forecastle', deckSurface(STEM_X - 0.25, FORECASTLE_AFT_X, fcY, 0.3, 14)));
  col.add('bow', 'deck', deckSurface(FORECASTLE_AFT_X, FWD_WELL_AFT_X, wellY, 0.3, 14));
  col.add('stern', 'deck', deckSurface(AFT_WELL_FWD_X, POOP_FWD_X, wellY, 0.3, 14));
  col.add('stern', 'deck', reg('deck:poop', deckSurface(POOP_FWD_X, STERN_X + 0.4, fcY, 0.3, 14)));
  // boat deck (split at the break with a torn edge) with a white underside (promenade ceiling)
  const bdW = (x: number) => Math.max(0, hullHB(x, 17) - 0.05);
  col.add('bow', 'deck', reg('deck:boat', deckSurface(BOAT_DECK_FWD_X, BREAK_X, boatDeckY, 0, 18, { tearAft: true, seed: 3, width: bdW })));
  col.add('stern', 'deck', reg('deck:boat', deckSurface(BREAK_X, BOAT_DECK_AFT_X, boatDeckY, 0, 18, { tearFwd: true, seed: 3, width: bdW })));
  const under = (x: number) => boatDeckY(x) - 0.32;
  col.add('bow', 'white', deckSurface(BOAT_DECK_FWD_X, BREAK_X, under, 0, 6, { tearAft: true, seed: 5, width: bdW }));
  col.add('stern', 'white', deckSurface(BREAK_X, BOAT_DECK_AFT_X, under, 0, 6, { tearFwd: true, seed: 5, width: bdW }));
  // boat deck edge fascia (bevelled slab edge)
  for (const side of [1, -1] as const) {
    for (const [a, b, sec] of [[BOAT_DECK_FWD_X, BREAK_X, 'bow'], [BREAK_X, BOAT_DECK_AFT_X, 'stern']] as const) {
      col.add(sec, 'white', sideStrip(a, b, (x) => boatDeckY(x) - 0.34, (x) => boatDeckY(x) + 0.12, -0.04, side));
    }
  }
  // A-deck promenade floor (visible through the openings) and the exposed aft A/B deck terraces
  col.add('bow', 'deck', deckSurface(A_DECK_FWD_X, BREAK_X, aDeckY, 0.25, 10, { tearAft: true, seed: 9 }));
  col.add('stern', 'deck', deckSurface(BREAK_X, A_DECK_AFT_X, aDeckY, 0.25, 10, { tearFwd: true, seed: 9 }));
  col.add('stern', 'deck', deckSurface(A_DECK_AFT_X, B_DECK_AFT_X + 0.2, (x) => DECK.B + sheer(x), 0.3, 10));

  // ---------------- bulwarks (inner face + cap rail) at forecastle, wells, poop -------------
  const bulwark = (x0: number, x1: number, deck: (x: number) => number, top: (x: number) => number, sec: 'bow' | 'stern') => {
    for (const side of [1, -1] as const) {
      col.add(sec, 'white', sideStrip(x0, x1, deck, top, 0.22, side));
      const pts: THREE.Vector3[] = [];
      const n = Math.max(2, Math.ceil((x0 - x1) / 1.5));
      for (let i = 0; i <= n; i++) {
        const x = x0 - (i / n) * (x0 - x1);
        const y = top(x) + 0.04;
        pts.push(new THREE.Vector3(x, y, side * (hullHB(x, y - 0.1) - 0.1)));
      }
      col.add(sec, 'white', tube(pts, 0.11, 6));
    }
  };
  bulwark(STEM_X - 1.2, FORECASTLE_AFT_X, fcY, yTopHull, 'bow');
  bulwark(FORECASTLE_AFT_X, FWD_WELL_AFT_X, wellY, yTopLower, 'bow');
  bulwark(AFT_WELL_FWD_X, POOP_FWD_X, wellY, yTopLower, 'stern');
  bulwark(POOP_FWD_X, STERN_X + 1.5, fcY, yTopHull, 'stern');
  // well-deck end faces (forecastle break, superstructure fronts, poop front)
  col.add('bow', 'white', endFace(FORECASTLE_AFT_X, wellY(FORECASTLE_AFT_X), yTopHull(FORECASTLE_AFT_X + 0.01), 1));
  col.add('bow', 'white', endFace(B_DECK_FWD_X, wellY(B_DECK_FWD_X), yTopHull(B_DECK_FWD_X - 0.01), -1));
  col.add('stern', 'white', endFace(B_DECK_AFT_X, wellY(B_DECK_AFT_X), yTopHull(B_DECK_AFT_X + 0.01), 1));
  col.add('stern', 'white', endFace(POOP_FWD_X, wellY(POOP_FWD_X), yTopHull(POOP_FWD_X - 0.01), -1));
  // doors and portholes on the well faces
  for (const [x, dir, sec] of [[FORECASTLE_AFT_X, -1, 'bow'], [B_DECK_FWD_X, 1, 'bow'], [B_DECK_AFT_X, -1, 'stern'], [POOP_FWD_X, 1, 'stern']] as const) {
    for (const z of [-4.5, 4.5]) {
      col.add(sec, 'dark', at(bbox(0.12, 1.9, 1.0, 0.03), x + dir * 0.03, wellY(x) + 1.1, z));
    }
  }

  // ---------------- A-deck promenade walls (bent onto the hull side) ----------------
  const aBase = (x: number) => yTopHull(x);
  for (const side of [1, -1] as const) {
    for (const [x0, x1, , enclosed] of [
      [A_DECK_FWD_X, BREAK_X, 'bow', true],
      [BREAK_X, A_DECK_AFT_X, 'stern', false],
    ] as const) {
      // build in ~20 m panels so the ExtrudeGeometry stays planar enough to bend
      const panelLen = 12;
      for (let px = x0; px > x1 + 0.01; px -= panelLen) {
        const pa = px, pb = Math.max(x1, px - panelLen);
        const y0 = Math.min(aBase(pa), aBase(pb)) - 0.05;
        const y1 = Math.max(boatDeckY(pa), boatDeckY(pb)) - 0.3;
        const shape = new THREE.Shape();
        shape.moveTo(pb, y0); shape.lineTo(pa, y0); shape.lineTo(pa, y1); shape.lineTo(pb, y1); shape.lineTo(pb, y0);
        const isEnclosed = enclosed && (pa + pb) / 2 > A_ENCLOSED_AFT_X;
        const sp = isEnclosed ? 1.95 : 3.15;
        const start = Math.ceil((pb + 0.9) / sp) * sp;
        for (let wx = start; wx < pa - 0.9; wx += sp) {
          if (Math.abs(wx - BREAK_X) < 1.4) continue;
          const sh = sheer(wx);
          const hole = new THREE.Path();
          if (isEnclosed) {
            roundedRectPath(hole, wx - 0.66, DECK.A + sh + 0.82, 1.32, 1.22, 0.12);
            windows.push({ x: wx, y: DECK.A + sh + 1.43, z: side * (hullHB(wx, 16) - 0.16), w: 1.32, h: 1.22, nx: 0, nz: side, warmth: 0.8 + 0.2 * rng(), kind: 2, deck: 1 });
          } else {
            roundedRectPath(hole, wx - 1.22, DECK.A + sh + 0.25, 2.44, 2.2, 0.55, false);
          }
          shape.holes.push(hole);
        }
        const g = extrudeOnSide(shape, side, 0.22, 0.035, 0.0);
        col.add(sectionOf((pa + pb) / 2), 'white', g);
      }
    }
  }
  // A-deck inner house wall (seen through the aft arches) with lit windows
  for (const side of [1, -1] as const) {
    const zz = 10.6;
    for (const [x0, x1, sec] of [[A_ENCLOSED_AFT_X + 2, BREAK_X, 'bow'], [BREAK_X, A_DECK_AFT_X + 2, 'stern']] as const) {
      const len = x0 - x1;
      const g = bbox(len, 2.6, 0.3, 0.05);
      col.add(sec, 'white', at(g, (x0 + x1) / 2, DECK.A + sheer((x0 + x1) / 2) + 1.45, side * zz));
      for (let wx = x1 + 1.5; wx < x0 - 1; wx += 2.4) {
        windows.push({ x: wx, y: DECK.A + sheer(wx) + 1.55, z: side * (zz + 0.16), w: 0.9, h: 1.0, nx: 0, nz: side, warmth: 0.85, kind: 3, deck: 1 });
      }
    }
  }
  // A-deck front and aft walls
  col.add('bow', 'white', endFace(A_DECK_FWD_X, aBase(A_DECK_FWD_X) - 0.05, boatDeckY(A_DECK_FWD_X) - 0.2, -1, 0.05));
  col.add('stern', 'white', endFace(A_DECK_AFT_X, aBase(A_DECK_AFT_X) - 0.05, aDeckY(A_DECK_AFT_X) + 2.6, 1, 0.05));

  // ---------------- boat-deck houses ----------------
  const house = (dFrom: number, dTo: number, halfW: number, h: number, zc = 0, opts: { windows?: boolean; roofDeck?: boolean; warm?: number } = {}) => {
    const x0 = aftOfStem(dFrom), x1 = aftOfStem(dTo);
    const len = x0 - x1, xc = (x0 + x1) / 2;
    const y = boatDeckY(xc);
    const g = bbox(len, h, halfW * 2, 0.09, 3);
    col.add(sectionOf(xc), 'white', at(g, xc, y + h / 2, zc));
    // roof overhang lip
    const lip = bbox(len + 0.3, 0.14, halfW * 2 + 0.3, 0.05);
    col.add(sectionOf(xc), 'white', at(lip, xc, y + h + 0.05, zc));
    houses.push({ x0, x1, z0: zc - halfW, z1: zc + halfW, y: y + h + 0.12 });
    if (opts.windows !== false) {
      for (const s of [1, -1]) {
        for (let wx = x1 + 1.2; wx < x0 - 0.8; wx += 2.1 + rng() * 0.6) {
          windows.push({ x: wx, y: y + h * 0.55, z: zc + s * (halfW + 0.02), w: 0.75, h: 0.85, nx: 0, nz: s, warmth: 0.7 + 0.3 * rng(), kind: 1, deck: 0 });
        }
      }
      for (let wz = zc - halfW + 1.2; wz < zc + halfW - 1.0; wz += 2.4) {
        windows.push({ x: x0 + 0.02, y: y + h * 0.55, z: wz, w: 0.75, h: 0.85, nx: 1, nz: 0, warmth: 0.8, kind: 1, deck: 0 });
      }
    }
    return { x0, x1, xc, y, h };
  };
  // navigating bridge: wheelhouse with rounded front, wings to the sides with cabs overhanging
  {
    const x0 = BOAT_DECK_FWD_X, y = boatDeckY(x0);
    const wh = new THREE.Shape();
    wh.moveTo(-3.2, -4.0); wh.lineTo(0.6, -4.0); wh.quadraticCurveTo(1.6, 0, 0.6, 4.0); wh.lineTo(-3.2, 4.0); wh.lineTo(-3.2, -4.0);
    const g = new THREE.ExtrudeGeometry(wh, { depth: 2.9, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2 });
    g.rotateX(-Math.PI / 2);
    col.add('bow', 'white', at(g, x0 - 1.2, y, 0));
    for (let z = -3.2; z <= 3.2; z += 1.07) windows.push({ x: x0 - 0.15, y: y + 1.85, z, w: 0.7, h: 0.75, nx: 1, nz: 0, warmth: 0.5, kind: 1, deck: 0 });
    // bridge wing platform across the full beam + 0.6 m overhang each side
    const span = hullHB(x0, 17) + 0.6;
    const plat = bbox(2.6, 0.22, span * 2, 0.05);
    col.add('bow', 'white', at(plat, x0 - 1.0, y + 0.12, 0));
    for (const s of [1, -1]) {
      const cab = bbox(2.0, 2.4, 1.8, 0.08);
      col.add('bow', 'white', at(cab, x0 - 1.1, y + 1.3, s * (span - 0.95)));
      windows.push({ x: x0 - 0.08, y: y + 1.7, z: s * (span - 0.95), w: 1.2, h: 0.7, nx: 1, nz: 0, warmth: 0.4, kind: 1, deck: 0 });
      railPaths.push([new THREE.Vector3(x0 + 0.25, y + 0.24, s * 4.3), new THREE.Vector3(x0 + 0.25, y + 0.24, s * (span - 2.0))]);
      railPaths.push([new THREE.Vector3(x0 - 2.25, y + 0.24, s * 4.3), new THREE.Vector3(x0 - 2.25, y + 0.24, s * (span - 2.0))]);
      // brass binnacle / telegraphs on the wings
      col.add('bow', 'brass', at(new THREE.CylinderGeometry(0.22, 0.28, 1.1, 10), x0 - 0.5, y + 0.8, s * 6.5));
    }
    lamps.push({ x: x0 - 1, y: y + 3.2, z: 0, i: 3 });
  }
  // officers' quarters behind the bridge
  const oq = house(60.4, 88.6, 6.4, 2.75);
  lamps.push({ x: oq.xc, y: oq.y + 3.2, z: 7.5, i: 4 }, { x: oq.xc, y: oq.y + 3.2, z: -7.5, i: 4 });
  // forward first-class entrance (grand staircase) with the glass dome
  const gse = house(98.5, 116.0, 5.6, 2.8);
  dome(col, (gse.x0 + gse.x1) / 2, gse.y + gse.h + 0.1, 4.0, 3.2, 2.2, windows);
  lamps.push({ x: gse.xc, y: gse.y + 3.5, z: 7, i: 4 }, { x: gse.xc, y: gse.y + 3.5, z: -7, i: 4 });
  // gymnasium (starboard, aft of the entrance)
  const gym = house(116.8, 130.5, 2.6, 2.9, 9.6);
  void gym;
  // engineers' house between funnels 2 and 3
  house(124.0, 140.0, 3.6, 2.7, -2.0);
  // first-class lounge raised roof + aft staircase dome between funnels 3 and 4
  const lounge = house(154.2, 168.5, 6.8, 1.6, 0, { windows: false });
  for (const s of [1, -1]) for (let wx = lounge.x1 + 0.8; wx < lounge.x0 - 0.6; wx += 1.4) windows.push({ x: wx, y: lounge.y + 1.0, z: s * 6.82, w: 0.9, h: 0.6, nx: 0, nz: s, warmth: 0.9, kind: 1, deck: 0 });
  const aftDome = house(150.5, 154.0, 4.2, 0.8, 0, { windows: false });
  dome(col, aftDome.xc, aftDome.y + 0.9, 2.6, 2.4, 1.6, windows);
  // second-class entrance & engine room skylight casing aft
  house(185.0, 196.0, 4.2, 2.7);
  house(201.0, 208.5, 3.5, 2.6);
  lamps.push({ x: aftOfStem(178), y: boatDeckY(aftOfStem(178)) + 3.5, z: 8, i: 4 }, { x: aftOfStem(178), y: boatDeckY(aftOfStem(178)) + 3.5, z: -8, i: 4 });
  lamps.push({ x: aftOfStem(140), y: boatDeckY(aftOfStem(140)) + 3.5, z: 9, i: 4 }, { x: aftOfStem(140), y: boatDeckY(aftOfStem(140)) + 3.5, z: -9, i: 4 });
  // engine room skylights (low glazed casings)
  for (const d of [134.0, 141.0, 172.5]) {
    const x = aftOfStem(d), y = boatDeckY(x);
    col.add(sectionOf(x), 'white', at(bbox(4.2, 0.9, 3.2, 0.06), x, y + 0.45, 0));
    const roof = new THREE.CylinderGeometry(1.7, 1.7, 4.0, 4, 1, false, 0, Math.PI);
    roof.rotateZ(Math.PI / 2).rotateX(Math.PI / 2).scale(1, 0.45, 1);
    col.add(sectionOf(x), 'dark', at(roof, x, y + 0.9, 0));
    windows.push({ x, y: y + 1.25, z: 0.9, w: 3.6, h: 0.5, nx: 0, nz: 1, warmth: 0.6, kind: 4, deck: 0 });
    windows.push({ x, y: y + 1.25, z: -0.9, w: 3.6, h: 0.5, nx: 0, nz: -1, warmth: 0.6, kind: 4, deck: 0 });
  }
  // funnel casings (white bases)
  for (let i = 0; i < 4; i++) {
    const x = FUNNEL_X[i], y = boatDeckY(x);
    const casing = new THREE.CylinderGeometry(1, 1, 2.2, 28, 1);
    casing.scale(4.4, 1, 3.6);
    col.add(sectionOf(x), 'white', at(casing, x, y + 1.1, 0));
  }
  // vent cowls (bent necks with bell mouths) scattered on the boat deck
  const cowlSpots: [number, number][] = [[67, 8.5], [67, -8.5], [92, 6.5], [92, -6.5], [111, 8], [111, -8], [121, 7.5], [121, -7.2], [139, 8.5], [139, -8.5], [145, 7], [145, -7], [170, 8.4], [170, -8.4], [182, 6.5], [182, -6.5], [196, 8.8], [196, -8.8], [205, 6.8], [205, -6.8]];
  for (const [d, z] of cowlSpots) {
    const x = aftOfStem(d), y = boatDeckY(x);
    cowl(col, x, y, z, 0.55 + rng() * 0.25, Math.atan2(-z, rng() - 0.5));
  }
  // forecastle & poop fittings: capstans, bitts, anchor crane, hatches, cargo cranes in the wells
  forecastleFittings(col, fcY);
  const wells: [number, 'bow' | 'stern'][] = [[(FORECASTLE_AFT_X + FWD_WELL_AFT_X) / 2, 'bow'], [(AFT_WELL_FWD_X + POOP_FWD_X) / 2, 'stern']];
  for (const [x, sec] of wells) {
    const y = wellY(x);
    col.add(sec, 'dark', at(bbox(6.0, 0.9, 5.0, 0.08), x, y + 0.45, 0));
    col.add(sec, 'black', at(bbox(6.2, 0.12, 5.2, 0.04), x, y + 0.95, 0));
    for (const s of [1, -1]) crane(col, x + s * 4.6, y, s * 2.6, sec);
    lamps.push({ x, y: y + 4.0, z: 0, i: 3 });
  }
  // docking bridge on the poop + a few poop deckhouses
  {
    const x = aftOfStem(255.5), y = fcY(x);
    const plat = bbox(1.8, 0.25, hullHB(x, y) * 2 + 0.4, 0.05);
    col.add('stern', 'white', at(plat, x, y + 3.2, 0));
    for (const s of [1, -1]) col.add('stern', 'white', rod(new THREE.Vector3(x, y, s * 6), new THREE.Vector3(x, y + 3.2, s * 6), 0.12, 8));
    col.add('stern', 'white', at(bbox(1.6, 2.0, 2.0, 0.06), x, y + 4.3, 0));
    railPaths.push([new THREE.Vector3(x + 0.85, y + 3.33, -hullHB(x, y)), new THREE.Vector3(x + 0.85, y + 3.33, hullHB(x, y))]);
    railPaths.push([new THREE.Vector3(x - 0.85, y + 3.33, -hullHB(x, y)), new THREE.Vector3(x - 0.85, y + 3.33, hullHB(x, y))]);
    const ph = aftOfStem(240.0);
    col.add('stern', 'white', at(bbox(7.0, 2.6, 9.0, 0.08), ph, fcY(ph) + 1.3, 0));
    lamps.push({ x: aftOfStem(250), y: fcY(aftOfStem(250)) + 4, z: 0, i: 3.5 });
    lamps.push({ x: aftOfStem(232), y: fcY(aftOfStem(232)) + 4, z: 0, i: 3 });
  }
  // aft end of the A deck/boat-deck terraces
  lamps.push({ x: A_DECK_AFT_X + 2, y: DECK.A + 3, z: 0, i: 3 });
  lamps.push({ x: aftOfStem(42), y: fcY(aftOfStem(42)) + 3.5, z: 0, i: 3 });
  lamps.push({ x: aftOfStem(20), y: fcY(aftOfStem(20)) + 3.5, z: 0, i: 2.5 });

  // ---------------- railings: boat deck edges (gaps at davits), poop, forecastle head -------
  const edge = (x0: number, x1: number, yFn: (x: number) => number, inset: number, side: 1 | -1, skip?: (x: number) => boolean) => {
    let cur: THREE.Vector3[] = [];
    const n = Math.ceil((x0 - x1) / 1.5);
    for (let i = 0; i <= n; i++) {
      const x = x0 - (i / n) * (x0 - x1);
      if ((skip && skip(x)) || Math.abs(x - BREAK_X) < 0.8) {
        if (cur.length > 1) railPaths.push(cur);
        cur = [];
        continue;
      }
      const y = yFn(x);
      cur.push(new THREE.Vector3(x, y, side * (hullHB(x, Math.min(y, yTopHull(x))) - inset)));
    }
    if (cur.length > 1) railPaths.push(cur);
  };
  const davitXs = BOATS.filter((b) => b.davit).map((b) => aftOfStem(b.aftOfStem));
  const nearDavit = (x: number) => davitXs.some((d) => Math.abs(x - d) < 5.0);
  for (const s of [1, -1] as const) {
    edge(BOAT_DECK_FWD_X - 2.6, BOAT_DECK_AFT_X + 0.3, boatDeckY, 0.35, s, nearDavit);
    edge(A_DECK_AFT_X - 0.3, B_DECK_AFT_X + 0.5, (x) => DECK.B + sheer(x), 0.4, s);
  }
  // aft end of the boat deck
  {
    const x = BOAT_DECK_AFT_X + 0.3, y = boatDeckY(x), w = hullHB(x, 17) - 0.35;
    railPaths.push([new THREE.Vector3(x, y, -w), new THREE.Vector3(x, y, w)]);
  }
  return { windows, lamps, railPaths, houses };
}

function dome(col: Collector, x: number, y: number, ax: number, az: number, h: number, windows: WindowSpec[]): void {
  // glazed elliptical dome: lathe cap scaled to an ellipse + iron ribs + lit glazing
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * 1.0, Math.sin(a) * 1.0)); }
  const cap = new THREE.LatheGeometry(pts, 28);
  cap.scale(ax, h, az);
  col.add(sectionOf(x), 'dark', at(cap, x, y + 0.35, 0));
  const base = new THREE.CylinderGeometry(1, 1.04, 0.4, 28);
  base.scale(ax + 0.12, 1, az + 0.12);
  col.add(sectionOf(x), 'white', at(base, x, y + 0.18, 0));
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    const rib: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = (i / 8) * Math.PI / 2;
      rib.push(new THREE.Vector3(x + Math.cos(a) * Math.cos(t) * (ax + 0.03), y + 0.35 + Math.sin(t) * (h + 0.03), Math.sin(a) * Math.cos(t) * (az + 0.03)));
    }
    col.add(sectionOf(x), 'white', tube(rib, 0.045, 5));
  }
  // the glazing glows from the staircase below (instanced window panels around the dome)
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const t = 0.45;
    windows.push({ x: x + Math.cos(a) * Math.cos(t) * ax, y: y + 0.35 + Math.sin(t) * h, z: Math.sin(a) * Math.cos(t) * az, w: ax * 0.5, h: h * 0.7, nx: Math.cos(a), nz: Math.sin(a), warmth: 1.0, kind: 5, deck: 0 });
  }
  windows.push({ x, y: y + 0.35 + h + 0.01, z: 0, w: ax * 0.9, h: az * 0.9, nx: 0, nz: 0, warmth: 1, kind: 6, deck: 0 });
}

function cowl(col: Collector, x: number, y: number, z: number, r: number, yaw: number): void {
  const sec = sectionOf(x);
  const neckH = 1.6 + r;
  col.add(sec, 'white', at(new THREE.CylinderGeometry(r * 0.75, r * 0.8, neckH, 14), x, y + neckH / 2, z));
  // bent neck (quarter torus) + flared bell mouth
  const bend = new THREE.TorusGeometry(r * 1.0, r * 0.75, 10, 14, Math.PI / 2);
  bend.rotateY(Math.PI / 2);
  bend.translate(0, 0, -r);
  const mouthPts: THREE.Vector2[] = [];
  for (let i = 0; i <= 6; i++) { const t = i / 6; mouthPts.push(new THREE.Vector2(r * (0.75 + 0.75 * t * t), t * r * 1.0)); }
  const mouth = new THREE.LatheGeometry(mouthPts, 16);
  mouth.rotateX(Math.PI / 2);
  mouth.translate(0, r, -r);
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y + neckH, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(1, 1, 1));
  col.add(sec, 'white', bend.applyMatrix4(m));
  col.add(sec, 'dark', mouth.applyMatrix4(m));
}

function crane(col: Collector, x: number, y: number, z: number, sec: 'bow' | 'stern'): void {
  col.add(sec, 'buff', at(new THREE.CylinderGeometry(0.45, 0.6, 3.0, 12), x, y + 1.5, z));
  col.add(sec, 'buff', at(bbox(1.4, 1.1, 1.2, 0.08), x, y + 3.4, z));
  const jib = rod(new THREE.Vector3(x, y + 3.6, z), new THREE.Vector3(x - Math.sign(z) * 0.5, y + 8.5, z * 1.4), 0.16, 8, 0.1);
  col.add(sec, 'buff', jib);
}

function forecastleFittings(col: Collector, fcY: (x: number) => number): void {
  // centre anchor crane, capstans, bitts, hawse pipe deck fittings
  const xc = aftOfStem(9.5), y = fcY(xc);
  col.add('bow', 'black', at(new THREE.CylinderGeometry(0.35, 0.5, 2.2, 12), xc, y + 1.1, 0));
  col.add('bow', 'black', rod(new THREE.Vector3(xc, y + 2.0, 0), new THREE.Vector3(xc + 4.0, y + 4.6, 0), 0.18, 8, 0.12));
  for (const s of [1, -1]) {
    const x = aftOfStem(13.5);
    col.add('bow', 'black', at(new THREE.CylinderGeometry(0.55, 0.7, 0.9, 16), x, y + 0.45, s * 2.6));
    col.add('bow', 'black', at(new THREE.CylinderGeometry(0.4, 0.4, 0.5, 12), x - 2.8, y + 0.25, s * 3.8));
    for (const d of [20, 28, 34]) col.add('bow', 'black', at(new THREE.CylinderGeometry(0.2, 0.22, 0.75, 10), aftOfStem(d), fcY(aftOfStem(d)) + 0.37, s * (hullHB(aftOfStem(d), 12) - 1.2)));
    // hawse pipe deck openings with chain leading to the windlass
    const hx = aftOfStem(6.5);
    col.add('bow', 'black', at(new THREE.CylinderGeometry(0.45, 0.45, 0.2, 14), hx, fcY(hx) + 0.1, s * 2.2));
  }
  // forecastle houses (galley vents, crew access)
  const fh = aftOfStem(30);
  col.add('bow', 'white', at(bbox(3.2, 2.2, 4.2, 0.08), fh, fcY(fh) + 1.1, 0));
}
