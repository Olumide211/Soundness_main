import { ni } from './geom';
// Running gear and hull fittings: twisted-airfoil propellers (two 3-bladed wing screws 7.2 m,
// one 4-bladed centre screw 5.0 m), shaft bossings, the 23.9 m rudder on the sternpost, bilge
// keels, stowed anchors in hawse pipes, and the gold-relief stern name baked from code.
import * as THREE from 'three';
import { Collector } from './collector';
import { AFT_PERP_X, BILGE_KEEL_LEN, CENTER_PROP_DIAM, DECK, KEEL_Y, RUDDER_CHORD, RUDDER_HEIGHT, STEM_X, STERN_X, WING_PROP_DIAM, sheer } from '../titanicSpec';
import { halfBreadth } from './hullForm';
import { at, bbox, tube } from './geom';

export function propellerGeometry(diam: number, blades: number, pitchRatio = 1.05): THREE.BufferGeometry {
  const R = diam / 2, hubR = R * 0.17;
  const NR = 14, NC = 14;
  const pos: number[] = [], idx: number[] = [];
  for (let b = 0; b < blades; b++) {
    const base = pos.length / 3;
    const bAng = (b / blades) * Math.PI * 2;
    for (let i = 0; i <= NR; i++) {
      const t = i / NR;
      const r = hubR * 0.9 + t * (R - hubR * 0.9);
      // elliptical blade outline, widest ~60% radius, tip rounded
      const chord = R * 0.95 * Math.sqrt(Math.max(0.0, 1 - Math.pow((t - 0.45) / 0.58, 2))) + 0.08;
      const pitch = Math.atan2(pitchRatio * diam, 2 * Math.PI * r); // geometric pitch angle
      const skew = 0.25 * t * t; // blade skew back (rad)
      const thick = chord * (0.11 * (1 - t) + 0.02);
      for (let k = 0; k <= NC; k++) {
        // closed airfoil loop: upper (k<NC/2) and lower surface
        const u = k / NC;
        const s = u < 0.5 ? u * 2 : (1 - u) * 2; // 0 (LE) -> 1 (TE) -> 0
        const upper = u < 0.5 ? 1 : -1;
        const cx = (s - 0.38) * chord; // chordwise position
        const camber = 0.03 * chord * Math.sin(Math.PI * s);
        const th = thick * 0.5 * (1.4845 * Math.sqrt(s + 1e-4) - 0.63 * s - 1.758 * s * s + 1.4215 * s * s * s - 0.5075 * s ** 4) / 0.6;
        const cy = camber + upper * th;
        // rotate chord line by pitch angle around the radial axis; arrange around the shaft (x axis)
        const ang = bAng + skew + cx / r * Math.cos(pitch);
        const ax = -cx * Math.sin(pitch) + cy * Math.cos(pitch);
        pos.push(ax, Math.cos(ang) * r, Math.sin(ang) * r);
      }
    }
    for (let i = 0; i < NR; i++) for (let k = 0; k < NC; k++) {
      const a = base + i * (NC + 1) + k, c = a + NC + 1;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // hub: streamlined boss
  const hubPts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; hubPts.push(new THREE.Vector2(hubR * Math.sin(Math.min(1, t * 1.6) * Math.PI / 2) * (t > 0.7 ? 1 - (t - 0.7) * 2.4 : 1), (t - 0.5) * R * 0.75)); }
  const hub = new THREE.LatheGeometry(hubPts, 20).rotateZ(Math.PI / 2);
  const list = [ni(g), ni(hub)];
  return mergePN(list);
}

function mergePN(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const q of list) { for (const k of Object.keys(q.attributes)) if (!['position', 'normal'].includes(k)) q.deleteAttribute(k); n += q.attributes.position.count; }
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3);
  let o = 0;
  for (const q of list) { P.set(q.attributes.position.array as Float32Array, o * 3); N.set(q.attributes.normal.array as Float32Array, o * 3); o += q.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return out;
}

export const WING_PROP = { x: -111.5, y: -6.6, z: 5.95 };
export const CENTRE_PROP = { x: -121.6, y: KEEL_Y + CENTER_PROP_DIAM / 2 + 0.45 };

export function buildRunningGear(col: Collector): { props: { geo: THREE.BufferGeometry; pos: THREE.Vector3 }[] } {
  const props: { geo: THREE.BufferGeometry; pos: THREE.Vector3 }[] = [];
  const wing = propellerGeometry(WING_PROP_DIAM, 3, 1.1);
  const centre = propellerGeometry(CENTER_PROP_DIAM, 4, 0.95);
  for (const s of [1, -1]) props.push({ geo: wing, pos: new THREE.Vector3(WING_PROP.x, WING_PROP.y, s * WING_PROP.z) });
  props.push({ geo: centre, pos: new THREE.Vector3(CENTRE_PROP.x, CENTRE_PROP.y, 0) });
  // manganese-bronze screws (engines stopped: blades fixed at a deterministic angle)
  props.forEach((p, i) => col.add('stern', 'brass', p.geo.clone().applyMatrix4(new THREE.Matrix4().makeRotationX(0.4 + i * 0.7)).translate(p.pos.x, p.pos.y, p.pos.z)));
  // shaft bossings: faired tubes from the hull to the wing propeller hubs
  for (const s of [1, -1]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const x = -84 + t * (WING_PROP.x + 2.0 + 84);
      const zHull = halfBreadth(x, WING_PROP.y) - 0.45;
      const z = s * (zHull * (1 - t) + WING_PROP.z * t);
      pts.push(new THREE.Vector3(x, WING_PROP.y, z));
    }
    const boss = tube(pts, 0.85, 14);
    // taper toward the hub
    const p = boss.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const t = THREE.MathUtils.clamp((x + 84) / (WING_PROP.x + 2.0 + 84), 0, 1);
      const k = 1 - 0.35 * t;
      const cz = s * (halfBreadth(x, WING_PROP.y) * (1 - t) + WING_PROP.z * t);
      p.setY(i, WING_PROP.y + (p.getY(i) - WING_PROP.y) * k);
      p.setZ(i, cz + (p.getZ(i) - cz) * k);
    }
    boss.computeVertexNormals();
    col.add('stern', 'hullx', boss);
    // shaft tail
    col.add('stern', 'dark', at(new THREE.CylinderGeometry(0.32, 0.32, 2.2, 10).rotateZ(Math.PI / 2), WING_PROP.x + 1.4, WING_PROP.y, s * WING_PROP.z));
  }
  // sole piece below the centre aperture
  col.add('stern', 'hullx', at(bbox(5.8, 0.6, 0.7, 0.12), (AFT_PERP_X - 119) / 2 - 0.2, KEEL_Y + 0.3, 0));
  // rudder (streamlined plate, 23.9 × 4.6) hung on the rudder post; upper part inside the counter
  {
    const shape = new THREE.Shape();
    const c = RUDDER_CHORD, h = RUDDER_HEIGHT;
    shape.moveTo(0, 0); shape.lineTo(c - 0.6, 0); shape.quadraticCurveTo(c, 0, c, 0.8); shape.lineTo(c, h * 0.55);
    shape.quadraticCurveTo(c * 0.98, h * 0.62, c * 0.55, h * 0.66); shape.lineTo(0.5, h * 0.66); shape.lineTo(0.5, h); shape.lineTo(0, h); shape.lineTo(0, 0);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.55, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 3, curveSegments: 6 });
    g.translate(0, 0, -0.275);
    // rudder chord points aft (−x)
    g.scale(-1, 1, 1);
    const idx = g.index;
    if (idx) for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, a); }
    g.computeVertexNormals();
    col.add('stern', 'hullx', at(g, AFT_PERP_X - 0.05, KEEL_Y + 0.05, 0));
  }
  // bilge keels along ~90 m of the midbody, normal to the turn of the bilge
  for (const s of [1, -1]) {
    const pts: [THREE.Vector3, THREE.Vector3][] = [];
    for (let i = 0; i <= 30; i++) {
      const x = -BILGE_KEEL_LEN / 2 + (i / 30) * BILGE_KEEL_LEN;
      const y = KEEL_Y + 1.65;
      const z = halfBreadth(x, y);
      const depth = 0.6 * Math.sin(Math.min(1, Math.min(i, 30 - i) / 4) * Math.PI / 2);
      pts.push([new THREE.Vector3(x, y, s * (z - 0.05)), new THREE.Vector3(x, y - depth * 0.7, s * (z + depth * 0.7))]);
    }
    const P: number[] = [], I: number[] = [];
    pts.forEach(([a, b]) => P.push(a.x, a.y, a.z, b.x, b.y, b.z));
    for (let i = 0; i < pts.length - 1; i++) { const a = i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    col.add('bow', 'hullx', ni(g));
  }
  // side anchors stowed in their hawse pipes
  for (const s of [1, -1]) {
    const x = STEM_X - 7.5, y = DECK.B + sheer(STEM_X - 7.5) - 3.6;
    const hb = halfBreadth(x, y);
    const ring = new THREE.TorusGeometry(0.62, 0.12, 8, 18);
    const n = new THREE.Vector3((halfBreadth(x - 0.2, y) - halfBreadth(x + 0.2, y)) / 0.4, 0, 1).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(n.x, 0, s * n.z));
    ring.applyQuaternion(q).translate(x, y, s * (hb + 0.02));
    col.add('bow', 'black', ring);
    // stockless anchor: shank in the pipe, crown and two flukes against the plating
    const shank = bbox(0.32, 2.6, 0.3, 0.06);
    shank.applyQuaternion(q).translate(x, y - 1.2, s * (hb + 0.18));
    col.add('bow', 'black', shank);
    const crown = bbox(2.4, 0.5, 0.45, 0.12);
    crown.applyQuaternion(q).translate(x, y - 2.6, s * (hb + 0.25));
    col.add('bow', 'black', crown);
    for (const dx of [-1, 1]) {
      const fl = new THREE.ConeGeometry(0.45, 1.6, 4);
      fl.rotateZ(dx * 0.25).applyQuaternion(q).translate(x + dx * 1.0, y - 2.0, s * (hb + 0.3));
      col.add('bow', 'black', fl);
    }
  }
  return { props };
}

/** Gold-relief stern name baked from code (Canvas2D text → alpha/bump decal on the counter). */
export function sternNameMesh(): THREE.Mesh {
  const W = 2048, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  c.clearRect(0, 0, W, H);
  c.fillStyle = '#fff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = 'bold 230px Georgia, "Times New Roman", serif';
  c.fillText('TITANIC', W / 2, H * 0.33);
  c.font = 'bold 120px Georgia, "Times New Roman", serif';
  c.fillText('LIVERPOOL', W / 2, H * 0.78);
  const tex = new THREE.CanvasTexture(cv);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  // strip that follows the elliptical counter at y ≈ 10.4 .. 12.0
  const y0 = DECK.C + sheer(STERN_X) - 1.0, y1 = y0 + 2.4;
  const width = 15.0;
  const NX = 48, NY = 4;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= NY; j++) {
    const y = y0 + (j / NY) * (y1 - y0);
    for (let i = 0; i <= NX; i++) {
      const zz = (i / NX - 0.5) * width;
      // find hull x at |z| = zz on the counter near the stern
      let lo = STERN_X, hi = STERN_X + 18;
      for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (halfBreadth(m, y) < Math.abs(zz)) lo = m; else hi = m; }
      pos.push(lo - 0.03, y, zz);
      uv.push(i / NX, j / NY);
    }
  }
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + NX + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ color: 0xd8a24a, metalness: 0.85, roughness: 0.32, alphaMap: tex, alphaTest: 0.5, bumpMap: tex, bumpScale: 2.5, transparent: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'sternName';
  return mesh;
}
