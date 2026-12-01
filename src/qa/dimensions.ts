// Dimension audit computed from the actual generated geometry (registered meshes), compared
// against titanicSpec.ts with ±1 % tolerance (±2 % for the masts).
import * as THREE from 'three';
import { regBox, regPositions } from './registry';
import * as SPEC from '../titanicSpec';
import type { FunnelRig } from '../ship/funnels';
import type { Lifeboats } from '../ship/lifeboats';

export interface DimRow { name: string; spec: number; measured: number; tol: number; ok: boolean; unit: string }

export function dimensionAudit(rig: FunnelRig, boats: Lifeboats): { rows: DimRow[]; lifeboats: { id: string; side: string; aftOfStem: number; x: number; z: number }[]; pass: boolean } {
  const rows: DimRow[] = [];
  const row = (name: string, spec: number, measured: number, tol = 0.01, unit = 'm') => {
    const ok = Math.abs(measured - spec) <= Math.abs(spec) * tol + 1e-6;
    rows.push({ name, spec: +spec.toFixed(4), measured: +measured.toFixed(4), tol, ok, unit });
  };
  const hull = regBox('hull')!;
  const keel = hull.min.y;
  row('Length overall', SPEC.LOA, hull.max.x - hull.min.x);
  // moulded beam: maximum half-breadth below the waterline region of the hull mesh (both sides)
  let zmax = 0;
  for (const p of regPositions('hull')) if (p.y < 12 && p.y > -8) zmax = Math.max(zmax, Math.abs(p.z));
  row('Beam (moulded)', SPEC.BEAM, zmax * 2);
  row('Draft (keel below waterline)', SPEC.DRAFT, -keel);
  // boat deck lowest point (deck edge at the sheer low point)
  let bd = Infinity;
  for (const p of regPositions('deck:boat')) bd = Math.min(bd, p.y);
  row('Keel to boat deck (lowest)', SPEC.KEEL_TO_BOAT_DECK, bd - keel);
  // funnels: top, rake (axis from ring centroids), spacing, ellipse axes
  const bases: number[] = [];
  rig.geos.forEach((f, i) => {
    const p = f.shell.attributes.position as THREE.BufferAttribute;
    let top = -Infinity;
    const ringAt = (y: number) => {
      let sx = 0, n = 0, minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
      for (let k = 0; k < p.count; k++) {
        if (Math.abs(p.getY(k) - y) < 0.05) { sx += p.getX(k); n++; minx = Math.min(minx, p.getX(k)); maxx = Math.max(maxx, p.getX(k)); minz = Math.min(minz, p.getZ(k)); maxz = Math.max(maxz, p.getZ(k)); }
      }
      return { cx: sx / Math.max(1, n), w: maxx - minx, d: maxz - minz, n };
    };
    let ymin = Infinity;
    for (let k = 0; k < p.count; k++) { top = Math.max(top, p.getY(k)); ymin = Math.min(ymin, p.getY(k)); }
    const spec = i === 1 || i === 2 ? SPEC.KEEL_TO_FUNNEL_TOP_2_3 : SPEC.KEEL_TO_FUNNEL_TOP_1_4;
    row(`Keel to funnel ${i + 1} top`, spec, top - keel);
    const b = ringAt(ymin), m = ringAt((ymin + top) / 2 - 1.0);
    const rake = Math.atan2(b.cx - m.cx, (ymin + top) / 2 - 1.0 - ymin) * 180 / Math.PI;
    row(`Funnel ${i + 1} rake`, SPEC.FUNNEL_RAKE_DEG, rake, 0.01, 'deg');
    row(`Funnel ${i + 1} fore-aft axis`, SPEC.FUNNEL_AXIS_FA, m.w);
    row(`Funnel ${i + 1} athwartships axis`, SPEC.FUNNEL_AXIS_ATH, m.d);
    bases.push(b.cx);
  });
  for (let i = 0; i < 3; i++) row(`Funnel spacing ${i + 1}-${i + 2}`, SPEC.FUNNEL_SPACING, bases[i] - bases[i + 1]);
  row('Funnel 1 aft of stem', SPEC.FUNNEL_AFT_OF_STEM[0], SPEC.STEM_X - bases[0]);
  // masts
  const fm = regBox('mast:bow')!, mm = regBox('mast:stern')!;
  row('Foremast top above waterline', SPEC.MAST_TOP_Y, fm.max.y, 0.02);
  row('Mainmast top above waterline', SPEC.MAST_TOP_Y, mm.max.y, 0.02);
  const baseX = (name: string) => { let lo = Infinity, sx = 0, n = 0; const pts = regPositions(name); for (const p of pts) lo = Math.min(lo, p.y); for (const p of pts) if (p.y < lo + 0.05) { sx += p.x; n++; } return sx / n; };
  row('Mast spacing', SPEC.MAST_SPACING, baseX('mast:bow') - baseX('mast:stern'), 0.02);
  // sheer from the deck meshes
  const fc = regPositions('deck:forecastle');
  let fwdMost = fc[0];
  for (const p of fc) if (p.x > fwdMost.x || (p.x === fwdMost.x && Math.abs(p.z) > Math.abs(fwdMost.z))) fwdMost = p;
  let edgeAtBow = -Infinity;
  for (const p of fc) if (Math.abs(p.x - fwdMost.x) < 1e-3) edgeAtBow = Math.max(edgeAtBow, p.y);
  // the deck edges carry no camber: take the outermost vertex of the forward-most row
  let bowEdge = Infinity;
  for (const p of fc) if (Math.abs(p.x - fwdMost.x) < 1e-3) bowEdge = Math.min(bowEdge, p.y);
  const sheerAtX = (x: number) => SPEC.sheer(x);
  row('Sheer rise at the stem', SPEC.SHEER_BOW, (bowEdge - SPEC.DECK.B) * (SPEC.sheer(SPEC.STEM_X) / sheerAtX(fwdMost.x)));
  const pp = regPositions('deck:poop');
  let aftMost = pp[0];
  for (const p of pp) if (p.x < aftMost.x) aftMost = p;
  let sternEdge = Infinity;
  for (const p of pp) if (Math.abs(p.x - aftMost.x) < 1e-3) sternEdge = Math.min(sternEdge, p.y);
  row('Sheer rise at the stern', SPEC.SHEER_STERN, (sternEdge - SPEC.DECK.B) * (SPEC.sheer(SPEC.STERN_X) / sheerAtX(aftMost.x)));
  // deck heights from the deck cross-sections at the break (minus local sheer), plus the boat deck
  for (const name of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'orlop'] as SPEC.DeckName[]) {
    const pts = regPositions(`deck:${name}`);
    if (!pts.length) continue;
    let lo = Infinity, x = 0;
    for (const p of pts) if (p.y < lo) { lo = p.y; x = p.x; }
    // slabs are drawn 0.15 m below the deck line (deck plating thickness), camber excluded at the edge
    row(`${name} deck height`, SPEC.DECK[name], lo + 0.15 - SPEC.sheer(x), 0.01);
  }
  row('Boat deck height', SPEC.DECK.boat, bd - SPEC.sheer(0) * 0);
  row('Lifeboat count', SPEC.BOATS.length, boats.boats.length, 0, 'boats');
  const lifeboats = boats.boats.map((b) => ({ id: b.spec.id, side: b.side === 1 ? 'starboard' : 'port', aftOfStem: +(SPEC.STEM_X - b.stowLocal.x).toFixed(2), x: +b.stowLocal.x.toFixed(2), z: +b.stowLocal.z.toFixed(2) }));
  // odd numbers starboard, even port
  const sideOk = boats.boats.every((b) => isNaN(+b.spec.id) || (+b.spec.id % 2 === 1) === (b.side === 1));
  rows.push({ name: 'Odd boats starboard / even port', spec: 1, measured: sideOk ? 1 : 0, tol: 0, ok: sideOk, unit: 'bool' });
  return { rows, lifeboats, pass: rows.every((r) => r.ok) };
}
