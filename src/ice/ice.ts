// The iceberg (displaced, faceted icosphere with a wave-cut waterline notch, sharp eroded
// facets, subsurface blue in thin areas, wet glossy waterline and its underwater mass) and
// ~150 growlers / bergy bits that ride the water with multi-point buoyancy (sampleWater).
import * as THREE from 'three';
import { NOISE_GLSL } from '../util/noise';
import { stream } from '../util/rng';
import { waterHeight } from '../ocean/sampleWater';
import { REFLECT_LAYER } from '../ocean/reflection';

export const ICEBERG_WORLD = new THREE.Vector3(70, 0, 96);

function noise3(x: number, y: number, z: number, seed: number): number {
  // cheap deterministic value noise for CPU displacement
  const h = (i: number, j: number, k: number) => {
    let n = (i * 73856093) ^ (j * 19349663) ^ (k * 83492791) ^ seed;
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t: number) => t * t * (3 - 2 * t);
  const u = s(xf), v = s(yf), w = s(zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w);
}
function ridged(x: number, y: number, z: number, seed: number): number {
  let a = 0.5, f = 1, s = 0;
  for (let o = 0; o < 4; o++) { s += a * (1 - Math.abs(noise3(x * f, y * f, z * f, seed + o) * 2 - 1)); f *= 2.1; a *= 0.5; }
  return s;
}

export function icebergGeometry(radii: THREE.Vector3, detail: number, seed: number, notch = true): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const n = ridged(v.x * 2.2 + 5, v.y * 2.2, v.z * 2.2, seed);
    let r = 0.72 + 0.55 * n;
    // terraced / sheared facets: quantise the radius a little
    r = Math.round(r * 9) / 9 * 0.6 + r * 0.4;
    let x = v.x * radii.x * r, y = v.y * radii.y * r, z = v.z * radii.z * r;
    // flatter top (old snow surface) with eroded pinnacles
    if (y > radii.y * 0.25) y = radii.y * 0.25 + (y - radii.y * 0.25) * (0.55 + 0.6 * noise3(x * 0.05, 0, z * 0.05, seed + 9));
    p.setXYZ(i, x, y, z);
  }
  // wave-cut notch at the waterline once placed (local y offset known by caller via userData)
  g.userData.notch = notch;
  const out = g.index ? g.toNonIndexed() : g;
  out.computeVertexNormals();
  return out;
}

function iceMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xc9d8e2, roughness: 0.55, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vIceW;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vIceW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vIceW = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vIceW;\n${NOISE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float nz = fbm3(vIceW * 0.08);
        diffuseColor.rgb = mix(vec3(0.62, 0.74, 0.82), vec3(0.85, 0.9, 0.94), nz);
        // below the surface the ice is a deep glassy blue
        float under = smoothstep(0.2, -2.5, vIceW.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.3, 0.42), under);
        float wetBand = 1.0 - smoothstep(0.0, 1.6, abs(vIceW.y - 0.3));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.08, max(wetBand, under));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // subsurface blue scattering in thin, grazing areas
        float thin = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.0);
        totalEmissiveRadiance += vec3(0.01, 0.06, 0.09) * thin * (0.4 + 0.6 * fbm3(vIceW * 0.15)) * 0.03;`);
  };
  return m;
}

export class Ice {
  readonly group = new THREE.Group();
  readonly berg: THREE.Mesh;
  readonly chunks: { mesh: THREE.InstancedMesh; items: { pos: THREE.Vector3; yaw: number; size: number; matrix: THREE.Matrix4 }[] }[] = [];
  constructor() {
    const mat = iceMaterial();
    const g = icebergGeometry(new THREE.Vector3(62, 64, 40), 4, 1912);
    this.berg = new THREE.Mesh(g, mat);
    this.berg.position.copy(ICEBERG_WORLD).add(new THREE.Vector3(0, -30, 0));
    this.berg.castShadow = true;
    this.berg.layers.enable(REFLECT_LAYER);
    this.group.add(this.berg);
    const rng = stream('growlers');
    const variants = 6;
    for (let k = 0; k < variants; k++) {
      const geo = icebergGeometry(new THREE.Vector3(1, 0.8, 0.8), 1, 300 + k, false);
      const im = new THREE.InstancedMesh(geo, mat, 25);
      im.frustumCulled = false;
      im.castShadow = true;
      im.layers.enable(REFLECT_LAYER);
      const items: { pos: THREE.Vector3; yaw: number; size: number; matrix: THREE.Matrix4 }[] = [];
      for (let i = 0; i < 25; i++) {
        let x: number, z: number;
        if (rng() < 0.55) { const a = rng() * Math.PI * 2, r = 70 + rng() * 420; x = ICEBERG_WORLD.x + Math.cos(a) * r; z = ICEBERG_WORLD.z + Math.sin(a) * r; }
        else { const a = rng() * Math.PI * 2, r = 120 + rng() * 900; x = 1300 + Math.cos(a) * r; z = Math.sin(a) * r * 0.8; }
        const size = 0.8 + Math.pow(rng(), 2) * 4.5;
        items.push({ pos: new THREE.Vector3(x, 0, z), yaw: rng() * Math.PI * 2, size, matrix: new THREE.Matrix4() });
      }
      this.chunks.push({ mesh: im, items });
      this.group.add(im);
    }
  }
  /** Multi-point buoyancy (4 points, 2 time taps) near the camera, single-point far away. */
  update(T: number, cam: THREE.Vector3): void {
    const S = Math.max(0, T);
    this.berg.position.set(ICEBERG_WORLD.x + S * 0.05, -30 + 0.25 * waterHeight(ICEBERG_WORLD.x, ICEBERG_WORLD.z, T), ICEBERG_WORLD.z);
    this.berg.rotation.set(0.004 * Math.sin(T * 0.3), 0.6, 0.004 * Math.cos(T * 0.23));
    const q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
    for (const c of this.chunks) {
      c.items.forEach((it, i) => {
        const x = it.pos.x + T * 0.04, z = it.pos.z;
        const d = Math.hypot(x - cam.x, z - cam.z);
        let y: number, pitch = 0, roll = 0;
        const h = it.size * 0.42;
        if (d < 400) {
          const cy = Math.cos(it.yaw), sy = Math.sin(it.yaw);
          const pts: [number, number][] = [[h, 0], [-h, 0], [0, h], [0, -h]];
          y = 0;
          for (const [tap, w] of [[0, 0.88], [0.06, 0.12]] as const) {
            // offsets rotated exactly like the instance matrix (rotation about +Y by yaw)
            const hs = pts.map(([lx, lz]) => waterHeight(x + lx * cy + lz * sy, z - lx * sy + lz * cy, T - tap));
            y += w * (hs[0] + hs[1] + hs[2] + hs[3]) / 4;
            pitch += w * Math.atan2(hs[0] - hs[1], 2 * h);
            roll -= w * Math.atan2(hs[2] - hs[3], 2 * h);
          }
        } else y = waterHeight(x, z, T);
        q.setFromEuler(e.set(roll, it.yaw, pitch, 'YXZ'));
        it.matrix.compose(new THREE.Vector3(x, y - it.size * 0.25, z), q, sc.set(it.size, it.size, it.size));
        c.mesh.setMatrixAt(i, it.matrix);
      });
      c.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  /** World sample points of chunks near the camera (for the clip test). */
  samplePoints(cam: THREE.Vector3): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (const c of this.chunks) for (const it of c.items) {
      const p = new THREE.Vector3().setFromMatrixPosition(it.matrix);
      if (p.distanceTo(cam) > 400) continue;
      const h = it.size * 0.42;
      for (const [lx, lz] of [[h, 0], [-h, 0], [0, h], [0, -h]]) {
        const v = new THREE.Vector3(lx / it.size, it.size * 0.25 / it.size, lz / it.size).applyMatrix4(it.matrix);
        out.push(v);
      }
    }
    return out;
  }
}

// ---------------- ice shed onto the forward well deck at the strike ----------------
import { DECK, FORECASTLE_AFT_X, FWD_WELL_AFT_X, sheer } from '../titanicSpec';
export class DeckIce {
  readonly mesh: THREE.InstancedMesh;
  private items: { x: number; z0: number; z1: number; y0: number; t0: number; size: number; spin: THREE.Vector3 }[] = [];
  constructor() {
    const rng = stream('deck-ice');
    const geo = icebergGeometry(new THREE.Vector3(1, 0.7, 0.8), 1, 777, false);
    const mat = new THREE.MeshStandardMaterial({ color: 0xd4e2ea, roughness: 0.35 });
    const N = 36;
    this.mesh = new THREE.InstancedMesh(geo, mat, N);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.layers.enable(REFLECT_LAYER);
    for (let i = 0; i < N; i++) {
      this.items.push({
        x: FWD_WELL_AFT_X + 1.5 + rng() * (FORECASTLE_AFT_X - FWD_WELL_AFT_X - 3),
        z0: 13.2, z1: 13.6 - (2 + rng() * 8), y0: DECK.C + 6 + rng() * 9, t0: 0.08 + rng() * 0.9,
        size: 0.15 + Math.pow(rng(), 2) * 0.55, spin: new THREE.Vector3(rng(), rng(), rng()).normalize(),
      });
    }
  }
  /** Analytic fall (timeline seconds) from over the starboard bulwark onto the deck, then rest. */
  update(T: number): void {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    this.items.forEach((it, i) => {
      const a = T - it.t0;
      const floor = DECK.C + sheer(it.x) + 0.15 + it.size * 0.3;
      if (a < 0) { m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, m); return; }
      const fallT = Math.sqrt((2 * (it.y0 - floor)) / 9.81);
      const k = Math.min(1, a / fallT);
      const y = a < fallT ? it.y0 - 0.5 * 9.81 * a * a : floor;
      const z = it.z0 + (it.z1 - it.z0) * k;
      q.setFromAxisAngle(it.spin, Math.min(a, fallT) * 6 + i);
      m.compose(new THREE.Vector3(it.x, y, z), q, new THREE.Vector3(it.size, it.size, it.size));
      this.mesh.setMatrixAt(i, m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
