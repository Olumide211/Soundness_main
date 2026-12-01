// Assembles the procedural ship into bow and stern section groups (merged per material) and
// drives their poses, wetness history, lamps and lighting state from the timeline.
import * as THREE from 'three';
import { Collector, SectionId } from './collector';
import { buildHull } from './hullLoft';
import { ShipTextures } from './textures';
import { SectionUniforms, makeSectionUniforms, makeShipMaterial, MAX_LAMPS } from './materials';
import { Pose, bowPose, sternPose, electrical, EV } from '../timeline/keys';
const EV_BREAK_GET = () => EV.breakup;
import { REFLECT_LAYER } from '../ocean/reflection';
import { reg } from '../qa/registry';

export function poseMatrix(p: Pose, out: THREE.Matrix4): THREE.Matrix4 {
  const T = new THREE.Matrix4().makeTranslation(p.x, p.y, p.z);
  const Ry = new THREE.Matrix4().makeRotationY(p.yaw);
  const Rz = new THREE.Matrix4().makeRotationZ(-p.pitch);
  const Rx = new THREE.Matrix4().makeRotationX(p.roll);
  const Tr = new THREE.Matrix4().makeTranslation(-p.refX, -p.refY, 0);
  return out.copy(T).multiply(Ry).multiply(Rz).multiply(Rx).multiply(Tr);
}

export type MatKey = 'hull' | 'white' | 'deck' | 'buff' | 'black' | 'dark' | 'brass' | 'wood' | 'canvas' | 'interior' | `funnel${number}`;

export interface ShipBuildHooks {
  /** Called with the collector so other modules (superstructure, funnels, ...) can add geometry. */
  extra: ((c: Collector) => void)[];
}

export class Ship {
  readonly root = new THREE.Group();
  readonly bow = new THREE.Group();
  readonly stern = new THREE.Group();
  readonly uniforms: Record<SectionId, SectionUniforms> = { bow: makeSectionUniforms(), stern: makeSectionUniforms() };
  readonly materials = new Map<string, THREE.Material>();
  readonly meshes: THREE.Mesh[] = [];
  lamps: { x: number; y: number; z: number; i: number }[] = [];
  private prevTimes = [6, 12, 20];

  constructor(private tex: ShipTextures) {
    this.root.add(this.bow, this.stern);
    this.bow.name = 'bow';
    this.stern.name = 'stern';
  }

  readonly lodBands = new Map<string, { value: THREE.Vector2 }>();
  private setupLod(mesh: THREE.Mesh, section: SectionId, lod: number): void {
    const band = this.lodBands.get(section + '|' + (lod === 0 ? 'hull' : lod === 1 ? 'hull_l1' : 'hull_l2'))!;
    const inv = new THREE.Matrix4(), cp = new THREE.Vector3();
    mesh.onBeforeRender = (_r, _s, cam) => {
      inv.copy(mesh.parent!.matrixWorld).invert();
      cp.setFromMatrixPosition(cam.matrixWorld).applyMatrix4(inv);
      const dx = Math.max(0, Math.abs(cp.x) - 134.55), dy = Math.max(0, Math.abs(cp.y - 5) - 15), dz = Math.max(0, Math.abs(cp.z) - 14.1);
      const d = (cam as THREE.OrthographicCamera).isOrthographicCamera ? 0 : Math.hypot(dx, dy, dz);
      const f = THREE.MathUtils.smoothstep(d, 130, 170), g = THREE.MathUtils.smoothstep(d, 560, 640);
      if (lod === 0) band.value.set(f, 1.0001);
      else if (lod === 1) band.value.set(g, f);
      else band.value.set(-0.0001, g);
      mesh.visible = true;
    };
  }
  material(section: SectionId, key: string): THREE.Material {
    const k = section + '|' + key;
    let m = this.materials.get(k);
    if (!m) {
      const isLod = key === 'hull' || key === 'hull_l1' || key === 'hull_l2';
      if (isLod) this.lodBands.set(k, { value: new THREE.Vector2(0, 2) });
      const kind = key.startsWith('funnel') ? 'funnel' : key.startsWith('hull') ? 'hull' : key;
      m = makeShipMaterial({
        kind: kind as never,
        tex: this.tex,
        section: this.uniforms[section],
        side: key.startsWith('hull') || key === 'white' || key === 'interior' || key === 'deck' ? THREE.DoubleSide : THREE.FrontSide,
        lodBand: isLod ? this.lodBands.get(k) : undefined,
      });
      this.materials.set(k, m);
    }
    return m;
  }

  build(hooks: ShipBuildHooks, lod: { stations: number; girth: number }): void {
    const col = new Collector();
    const hull = buildHull(lod.stations, lod.girth);
    for (const g of hull.bow) col.add('bow', 'hull', reg('hull', g));
    for (const g of hull.stern) col.add('stern', 'hull', reg('hull', g));
    for (const f of hooks.extra) f(col);
    // LOD1 / LOD2 hull silhouettes, cross-faded by dithering against LOD0
    const lodCol = new Collector();
    const l1 = buildHull(160, 40), l2 = buildHull(64, 18);
    for (const g of l1.bow) lodCol.add('bow', 'hull_l1', g);
    for (const g of l1.stern) lodCol.add('stern', 'hull_l1', g);
    for (const g of l2.bow) lodCol.add('bow', 'hull_l2', g);
    for (const g of l2.stern) lodCol.add('stern', 'hull_l2', g);
    col.merge(lodCol);
    const built = col.build();
    for (const [k, g] of built) {
      const [section, key] = k.split('|') as [SectionId, string];
      const mesh = new THREE.Mesh(g, this.material(section, key));
      if (key === 'hull' || key === 'hull_l1' || key === 'hull_l2') this.setupLod(mesh, section, key === 'hull' ? 0 : key === 'hull_l1' ? 1 : 2);
      mesh.name = k;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.layers.enable(REFLECT_LAYER);
      (section === 'bow' ? this.bow : this.stern).add(mesh);
      this.meshes.push(mesh);
    }
  }

  setLamps(lamps: { x: number; y: number; z: number; i: number }[]): void {
    this.lamps = lamps;
    for (const s of ['bow', 'stern'] as SectionId[]) {
      const arr = this.uniforms[s].uLamps.value;
      const mine = lamps.filter((l) => (s === 'bow' ? l.x >= -27 : l.x < -27)).slice(0, MAX_LAMPS);
      for (let i = 0; i < MAX_LAMPS; i++) {
        const l = mine[i];
        if (l) arr[i].set(l.x, l.y, l.z, l.i);
        else arr[i].set(0, -1000, 0, 0);
      }
    }
  }

  readonly bowMatrix = new THREE.Matrix4();
  readonly sternMatrix = new THREE.Matrix4();

  update(S: number, T: number, shipSecondsAt: (T: number) => number): void {
    poseMatrix(bowPose(S), this.bowMatrix);
    poseMatrix(sternPose(S), this.sternMatrix);
    this.bow.matrixAutoUpdate = false;
    this.stern.matrixAutoUpdate = false;
    this.bow.matrix.copy(this.bowMatrix);
    this.stern.matrix.copy(this.sternMatrix);
    this.bow.matrixWorldNeedsUpdate = true;
    this.stern.matrixWorldNeedsUpdate = true;
    const [ei, warm] = electrical(S);
    for (const s of ['bow', 'stern'] as SectionId[]) {
      const u = this.uniforms[s];
      u.uTime.value = T;
      u.uElectric.value.set(ei, warm, 0);
      const EV_BREAK = EV_BREAK_GET();
      u.uBreakGlow.value = S > EV_BREAK ? Math.exp(-(S - EV_BREAK) / 9) * Math.min(1, (S - EV_BREAK) * 2) : 0;
      for (let k = 0; k < 3; k++) {
        const Tp = Math.max(0, T - this.prevTimes[k]);
        const Sp = shipSecondsAt(Tp);
        poseMatrix(s === 'bow' ? bowPose(Sp) : sternPose(Sp), u.uPrevModel.value[k]);
        (u.uPrevAge.value as THREE.Vector3).setComponent(k, this.prevTimes[k]);
      }
    }
  }
}
