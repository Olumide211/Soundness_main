// Four elliptical, raked funnels (7.47 × 5.79 m, 9.46° aft), lofted in horizontal rings with a
// flared rolled lip, black tops, rivet bands, inner wall, steam pipes + whistles on the forward
// face. Each funnel is its own group so No. 1 can collapse and No. 4 tilt at the breakup.
import * as THREE from 'three';
import { FUNNEL_AXIS_ATH, FUNNEL_AXIS_FA, FUNNEL_BLACK_TOP, FUNNEL_RAKE_DEG, FUNNEL_TOP_Y, FUNNEL_X, deckY } from '../titanicSpec';
import { DEG } from '../util/rng';
import { at, rod } from './geom';

export interface FunnelGeo {
  index: number;
  baseX: number;
  baseY: number;
  topY: number;
  shell: THREE.BufferGeometry; // buff/black funnel material
  dark: THREE.BufferGeometry; // inner wall + pipes (dark)
  brass: THREE.BufferGeometry; // whistles
  stayAnchors: { top: THREE.Vector3; deck: THREE.Vector3; fwd: boolean }[];
  blackFrom: number;
}

export function funnelCentre(baseX: number, baseY: number, y: number): number {
  return baseX - (y - baseY) * Math.tan(FUNNEL_RAKE_DEG * DEG);
}

export function buildFunnel(i: number, quality = 1): FunnelGeo {
  const baseX = FUNNEL_X[i];
  const baseY = deckY('boat', baseX) + 0.0;
  const topY = FUNNEL_TOP_Y[i];
  const a = FUNNEL_AXIS_FA / 2, b = FUNNEL_AXIS_ATH / 2;
  const radial = Math.round(64 * quality);
  const H = topY - baseY;
  const rings: { y: number; s: number; inward: number }[] = [];
  const nBody = Math.round(30 * quality);
  for (let k = 0; k <= nBody; k++) rings.push({ y: baseY + (k / nBody) * (H - 0.55), s: 1, inward: 0 });
  // flared lip: widen, roll over the top and back down inside
  const lip = [
    { y: topY - 0.4, s: 1.012, inward: 0 }, { y: topY - 0.25, s: 1.03, inward: 0 }, { y: topY - 0.1, s: 1.055, inward: 0 },
    { y: topY - 0.02, s: 1.06, inward: 0 }, { y: topY + 0.03, s: 1.045, inward: 0 }, { y: topY + 0.04, s: 1.02, inward: 0 },
    { y: topY + 0.0, s: 0.985, inward: 1 }, { y: topY - 0.25, s: 0.975, inward: 1 },
  ];
  rings.push(...lip);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const perim = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  let vAcc = 0;
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    if (r > 0) vAcc += Math.abs(ring.y - rings[r - 1].y) + Math.abs(ring.s - rings[r - 1].s) * a;
    const cx = funnelCentre(baseX, baseY, Math.min(ring.y, topY));
    for (let k = 0; k <= radial; k++) {
      const th = (k / radial) * Math.PI * 2;
      const x = cx + Math.cos(th) * a * ring.s;
      const z = Math.sin(th) * b * ring.s;
      pos.push(x, ring.y, z);
      // ellipse normal (tilted by the rake)
      const n = new THREE.Vector3(Math.cos(th) / a, Math.tan(FUNNEL_RAKE_DEG * DEG) * Math.cos(th) / a * 0.0 + 0.0, Math.sin(th) / b).normalize();
      n.y = Math.cos(th) * Math.sin(FUNNEL_RAKE_DEG * DEG) * 0.9;
      n.normalize();
      if (ring.inward) n.negate();
      nor.push(n.x, n.y, n.z);
      uv.push((k / radial) * perim / 21.0 * 21.0, ring.y - baseY + (ring.inward ? 0.2 : 0));
    }
  }
  const cols = radial + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let k = 0; k < radial; k++) {
      const a0 = r * cols + k, a1 = a0 + 1, b0 = a0 + cols, b1 = b0 + 1;
      idx.push(a0, a1, b0, a1, b1, b0);
    }
  }
  void vAcc;
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  shell.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  shell.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  shell.setIndex(idx);
  shell.computeVertexNormals();
  // inner wall (dark, sooty) down 4 m and a dark baffle
  const inner = new THREE.CylinderGeometry(1, 1, 4.0, 40, 1, true);
  inner.scale(a * 0.97, 1, b * 0.97);
  const ic = funnelCentre(baseX, baseY, topY - 2.2);
  inner.translate(ic, topY - 2.2, 0);
  const flip = inner.index!;
  for (let k = 0; k < flip.count; k += 3) { const t = flip.getX(k + 1); flip.setX(k + 1, flip.getX(k + 2)); flip.setX(k + 2, t); }
  inner.computeVertexNormals();
  const baffle = new THREE.CircleGeometry(1, 40);
  baffle.rotateX(-Math.PI / 2);
  baffle.scale(a * 0.97, 1, b * 0.97);
  baffle.translate(funnelCentre(baseX, baseY, topY - 4), topY - 4.0, 0);
  const darkParts: THREE.BufferGeometry[] = [inner, baffle];
  // steam pipes up the forward face
  const brassParts: THREE.BufferGeometry[] = [];
  for (const [dz, rr] of [[-0.75, 0.16], [0, 0.22], [0.75, 0.16]] as const) {
    const y0 = baseY + 2.4, y1 = topY - 0.6 + (dz === 0 ? 0.9 : 0.4);
    const x0 = funnelCentre(baseX, baseY, y0) + a * Math.sqrt(1 - (dz / b) ** 2) + 0.32;
    const x1 = funnelCentre(baseX, baseY, Math.min(y1, topY)) + a * Math.sqrt(1 - (dz / b) ** 2) + 0.32;
    darkParts.push(rod(new THREE.Vector3(x0, y0, dz), new THREE.Vector3(x1, y1, dz), rr, 10));
    // pipe clamps
    for (let t = 0.15; t < 1; t += 0.2) {
      const p = new THREE.Vector3().lerpVectors(new THREE.Vector3(x0, y0, dz), new THREE.Vector3(x1, y1, dz), t);
      darkParts.push(at(new THREE.CylinderGeometry(rr + 0.05, rr + 0.05, 0.12, 10), p.x, p.y, p.z));
    }
  }
  // whistle cluster (3 bells) near the top on the forward face
  {
    const y = topY - 4.2;
    const x = funnelCentre(baseX, baseY, y) + a + 0.55;
    for (const [dz, h] of [[-0.35, 1.0], [0, 1.4], [0.35, 0.8]] as const) {
      brassParts.push(at(new THREE.CylinderGeometry(0.16, 0.2, h, 12), x, y + h / 2, dz));
      brassParts.push(at(new THREE.SphereGeometry(0.2, 10, 6), x, y + h + 0.05, dz));
    }
  }
  // stay anchors: ring at 62% height → deck points
  const stayY = baseY + H * 0.62;
  const cxs = funnelCentre(baseX, baseY, stayY);
  const stays: FunnelGeo['stayAnchors'] = [];
  const dirs: [number, number, boolean][] = [[1, 0.35, true], [1, -0.35, true], [0.2, 1, false], [0.2, -1, false], [-0.5, 1, false], [-0.5, -1, false], [-1, 0.3, false], [-1, -0.3, false]];
  for (const [dx, dz, fwd] of dirs) {
    const l = Math.hypot(dx, dz);
    const ux = dx / l, uz = dz / l;
    const th = Math.atan2(uz / b, ux / a);
    const top = new THREE.Vector3(cxs + Math.cos(th) * a, stayY, Math.sin(th) * b);
    const reach = 11.5;
    let dzp = uz * reach;
    dzp = Math.max(-12.6, Math.min(12.6, dzp));
    const deckX = baseX + ux * reach * 1.1;
    const deck = new THREE.Vector3(deckX, deckY('boat', deckX) + 0.15, dzp);
    stays.push({ top, deck, fwd });
    brassParts.push(rod(deck.clone(), deck.clone().lerp(top, 0.06), 0.06, 6));
  }
  const merge = (arr: THREE.BufferGeometry[]) => {
    const list = arr.map((g) => { let q = g.index ? g.toNonIndexed() : g; for (const n of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(n)) q.deleteAttribute(n); if (!q.attributes.uv) q.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(q.attributes.position.count * 2), 2)); return q; });
    return list;
  };
  const dark = mergeList(merge(darkParts));
  const brass = mergeList(merge(brassParts));
  return { index: i, baseX, baseY, topY, shell, dark, brass, stayAnchors: stays, blackFrom: topY - baseY - FUNNEL_BLACK_TOP };
}

function mergeList(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    uv.set(g.attributes.uv.array as Float32Array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

// ---------------- funnel rig: groups, funnel 1 collapse, funnel 4 tilt, stays -------------
import { parseClock } from '../timeline/shipTime';
import { smoothstep as sstep } from '../util/rng';
import { WireSet } from './wires';
import { REFLECT_LAYER } from '../ocean/reflection';

export const FUNNEL_COLLAPSE_S = parseClock('02:17:00');
export const FUNNEL_IMPACT_S = parseClock('02:17:13');
const BREAK_S = parseClock('02:18:05');

export class FunnelRig {
  readonly groups: THREE.Group[] = [];
  readonly geos: FunnelGeo[] = [];
  readonly stayWires: [WireSet, WireSet];
  private fallAxis = new THREE.Vector3(0.5, 0, -0.85).normalize(); // topple forward & to starboard
  private impactWorld = new THREE.Matrix4();
  private impactReady = false;
  constructor(mats: (i: number, kind: 'shell' | 'dark' | 'brass') => THREE.Material, quality = 1) {
    for (let i = 0; i < 4; i++) {
      const f = buildFunnel(i, quality);
      this.geos.push(f);
      const g = new THREE.Group();
      g.name = 'funnel' + (i + 1);
      for (const [geo, kind] of [[f.shell, 'shell'], [f.dark, 'dark'], [f.brass, 'brass']] as const) {
        const m = new THREE.Mesh(geo, mats(i, kind));
        m.castShadow = true;
        m.layers.enable(REFLECT_LAYER);
        g.add(m);
      }
      g.matrixAutoUpdate = false;
      this.groups.push(g);
    }
    this.stayWires = [new WireSet(64), new WireSet(64)];
  }
  /** Local (section-frame) matrix of funnel i at ship time S. */
  localMatrix(i: number, S: number, out: THREE.Matrix4): THREE.Matrix4 {
    out.identity();
    const f = this.geos[i];
    const pivot = new THREE.Vector3(f.baseX + (i === 0 ? 3.0 : -3.4), f.baseY, i === 0 ? 1.5 : 0);
    let ang = 0;
    let axis = this.fallAxis;
    if (i === 0 && S > FUNNEL_COLLAPSE_S) {
      const tau = Math.min(1, (S - FUNNEL_COLLAPSE_S) / (FUNNEL_IMPACT_S - FUNNEL_COLLAPSE_S));
      ang = (Math.PI * 0.5) * tau * tau + 0.02 * Math.sin(S * 3) * (1 - tau);
    }
    if (i === 3 && S > BREAK_S) {
      axis = new THREE.Vector3(0, 0, 1);
      ang = 0.62 * sstep(BREAK_S, BREAK_S + 12, S);
    }
    if (ang !== 0) {
      out.makeTranslation(pivot.x, pivot.y, pivot.z)
        .multiply(new THREE.Matrix4().makeRotationAxis(axis, -ang))
        .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
    }
    return out;
  }
  /** Funnel 1 after impact floats in the world frame, settling and sinking. */
  update(S: number, T: number, bowM: THREE.Matrix4, sternM: THREE.Matrix4, impactBowM: THREE.Matrix4, root: THREE.Object3D): void {
    const tmp = new THREE.Matrix4();
    for (let i = 0; i < 4; i++) {
      const g = this.groups[i];
      const secM = i < 3 ? bowM : sternM;
      this.localMatrix(i, Math.min(S, i === 0 ? FUNNEL_IMPACT_S : S), tmp);
      if (i === 0 && S >= FUNNEL_IMPACT_S) {
        if (!this.impactReady) { this.localMatrix(0, FUNNEL_IMPACT_S, tmp); this.impactWorld.copy(impactBowM).multiply(tmp); this.impactReady = true; }
        const d = S - FUNNEL_IMPACT_S;
        const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
        this.impactWorld.decompose(p, q, s);
        const sink = Math.min(40, d * 0.22) + 2.0 * sstep(0, 6, d);
        const bob = 0.25 * Math.sin(T * 1.3) * Math.exp(-d / 60);
        const m = new THREE.Matrix4().compose(new THREE.Vector3(p.x + d * 0.08, p.y - sink + bob, p.z + d * 0.05), q, s);
        if (g.parent !== root) root.add(g);
        g.matrix.copy(m);
      } else {
        const parentWanted = root;
        if (g.parent !== parentWanted) parentWanted.add(g);
        g.matrix.copy(secM).multiply(tmp);
      }
      g.matrixWorldNeedsUpdate = true;
      g.visible = !(i === 0 && S > FUNNEL_IMPACT_S + 200);
    }
    // stays: follow the funnel tops; funnel 1's forestays snap first, then the rest whip slack
    for (let s = 0; s < 2; s++) this.stayWires[s].clear();
    for (let i = 0; i < 4; i++) {
      const sec = i < 3 ? 0 : 1;
      const w = this.stayWires[sec];
      this.localMatrix(i, Math.min(S, FUNNEL_IMPACT_S), tmp);
      for (const st of this.geos[i].stayAnchors) {
        const top = st.top.clone().applyMatrix4(tmp);
        let snapS = Infinity;
        if (i === 0) snapS = FUNNEL_COLLAPSE_S + (st.fwd ? 0.6 : 3.5);
        if (i === 3) snapS = BREAK_S + 1.5;
        if (S < snapS) { w.add(st.deck, top, 0.022); continue; }
        // snapped: a whipping slack length hanging from the deck anchor
        const d = S - snapS;
        const dir = top.clone().sub(st.deck).normalize();
        const len = 7.5;
        const whip = Math.exp(-d * 0.9) * Math.sin(d * 9.0);
        const end = st.deck.clone().add(dir.multiplyScalar(len * (0.5 + 0.5 * Math.exp(-d * 1.5))));
        end.y = st.deck.y - Math.min(len * 0.6, d * 4.0) + whip * 2.5;
        end.x += whip * 2.0;
        w.addSag(st.deck, end, 0.8 * (1 - Math.exp(-d)), 6, 0.022);
      }
    }
    for (let s = 0; s < 2; s++) this.stayWires[s].commit();
  }
}
