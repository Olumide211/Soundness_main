// ---------------------------------------------------------------------------
// Characters: villagers (SkeletonUtils clones, tinted, wool accessories),
// the innkeeper, the procedural dog, and the player's hand + lantern.
// All animation is set from T (no mixer clock).
// ---------------------------------------------------------------------------
const CHAR_FILES = ['villager_male_peasant', 'villager_female_peasant', 'villager_male_hooded', 'villager_female_hooded'];
const CHAR_GLB = [];
const VILL = []; // runtime villagers
const _v1 = V3(), _v2 = V3(), _v3 = V3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();

const PLAYER_HIDE_LEFT = { value: 1 };
function tintMaterial(src, tint, amt, { rough = 0.88, lumMul = 2.3, envInt = 0.55, leftMask = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ map: src.map, normalMap: src.normalMap || null, roughness: rough, metalness: 0, envMapIntensity: envInt, transparent: src.transparent, alphaTest: src.alphaTest || 0, side: src.side });
  if (src.map) src.map.colorSpace = THREE.SRGBColorSpace;
  const uT = { value: new THREE.Color(tint) }, uA = { value: amt }, uL = { value: lumMul };
  m.onBeforeCompile = (s) => {
    s.uniforms.uTint = uT; s.uniforms.uTintAmt = uA; s.uniforms.uLumMul = uL;
    s.fragmentShader = 'uniform vec3 uTint; uniform float uTintAmt; uniform float uLumMul;\n' + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(diffuseColor.rgb, lum * uTint * uLumMul, uTintAmt); }`);
    if (leftMask) {
      s.uniforms.uHideLeft = PLAYER_HIDE_LEFT;
      // aLeft: weight of left-arm bones; aArm: weight of the (sleeved) upper/lower arm bones -> the wool sleeves replace that skin
      s.vertexShader = 'attribute float aLeft; attribute float aArm; varying float vLeft; varying float vArm;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeft = aLeft; vArm = aArm;');
      s.fragmentShader = 'varying float vLeft; varying float vArm; uniform float uHideLeft;\n' + s.fragmentShader.replace('void main() {', 'void main() {\n if ((uHideLeft > 0.5 && vLeft > 0.35) || vArm > 0.6) discard;');
    }
  };
  m.customProgramCacheKey = () => leftMask ? 'tint-left' : 'tint';
  m.userData.tint = uT;
  return m;
}

// wool accessory materials (wool_boucle, tinted)
function woolMat(color, tile = 3) { const m = pbr('wool_boucle', { tile, color, roughMul: 1.05 }); m.side = THREE.DoubleSide; m.envMapIntensity = 0.5; return m; }

function attachToBone(bone, obj, worldMatrix, rootInv) {
  // worldMatrix is given in the character's bind-pose space (root at identity)
  bone.updateWorldMatrix(true, false);
  const local = new THREE.Matrix4().copy(rootInv).multiply(bone.matrixWorld).invert().multiply(worldMatrix);
  local.decompose(obj.position, obj.quaternion, obj.scale);
  bone.add(obj);
}
function boneMap(root) { const b = {}; root.traverse(o => { if (o.isBone) b[o.name] = o; }); return b; }

async function loadCharacters() {
  for (let i = 0; i < 4; i++) CHAR_GLB[i] = await loadGLB(`assets/models/characters/${CHAR_FILES[i]}.glb`);
}

function makeVillager(def) {
  const src = CHAR_GLB[def.model];
  const root = SkeletonUtils.clone(src.scene);
  const bones = boneMap(root);
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const coat = new THREE.Color(def.coat);
  const skinTint = new THREE.Color(0xd9b8a0);
  root.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const conv = (m) => {
      const n = m.name || '';
      if (/Hair/.test(n)) return tintMaterial(m, def.hair, 0.92, { lumMul: 1.7, rough: 0.7 });
      if (/Eyes/.test(n)) { const mm = m.clone(); mm.roughness = 0.25; mm.envMapIntensity = 0.6; return mm; }
      if (/Regular|Superhero/.test(n)) return tintMaterial(m, skinTint, 0.18, { rough: 0.62, lumMul: 1.4 });
      return tintMaterial(m, coat, def.model >= 2 ? 0.82 : 0.6);
    };
    o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
  });
  // wool accessories (bind pose → bone space)
  const wool = woolMat(new THREE.Color(def.coat).offsetHSL(0.02, -0.05, 0.08));
  const headP = bones.Head.getWorldPosition(V3()), neckP = bones.neck_01.getWorldPosition(V3()), sp3 = bones.spine_03.getWorldPosition(V3());
  const female = def.model === 1 || def.model === 3;
  if (def.hat && def.model === 0) {
    const g = new THREE.Group();
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.118, 18, 10, 0, Math.PI * 2, 0, 1.75), wool); cap.scale.set(1, 1.05, 1.08); g.add(cap);
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.024, 8, 22), wool); brim.rotation.x = Math.PI / 2; brim.position.y = -0.005; g.add(brim);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), wool); pom.position.y = 0.12; g.add(pom);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    attachToBone(bones.Head, g, new THREE.Matrix4().makeTranslation(headP.x, headP.y + 0.155, headP.z + 0.0), rootInv);
  }
  if (def.scarf || def.hat) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.034, 8, 20), wool); ring.rotation.x = Math.PI / 2 - 0.25; g.add(ring);
    const tail = new THREE.Mesh(new RoundedBoxGeometry(0.07, 0.24, 0.025, 2, 0.01), wool); tail.position.set(0.05, -0.12, 0.075); tail.rotation.z = 0.1; g.add(tail);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    attachToBone(bones.neck_01, g, new THREE.Matrix4().makeTranslation(neckP.x, neckP.y - 0.0, neckP.z + 0.01), rootInv);
  }
  if (def.shawl) {
    const shawlMat = woolMat(new THREE.Color(def.coat).offsetHSL(-0.03, 0.05, 0.12), 4);
    const g = new THREE.CylinderGeometry(0.11, 0.25, 0.26, 20, 1, true);
    const m = new THREE.Mesh(g, shawlMat); m.castShadow = true;
    const M = new THREE.Matrix4().compose(V3(sp3.x, sp3.y + 0.1, sp3.z + 0.01), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.08, 0, 0)), V3(1.0, 1, 0.82));
    attachToBone(bones.spine_03, m, M, rootInv);
  }
  if (def.apron) {
    const am = pbr('fabric_pattern_07', { tile: 1.2, color: 0xcfc4b0 }); am.map = loadTex('assets/textures/fabric_pattern_07/fabric_pattern_07_col_2_1k.jpg', true); am.side = THREE.DoubleSide;
    am.color = new THREE.Color(0x9a8f80);
    const pg = new THREE.CylinderGeometry(0.2, 0.25, 0.62, 16, 1, true, -1.1, 2.2);
    const ap = new THREE.Mesh(pg, am); ap.castShadow = true;
    const pel = bones.pelvis.getWorldPosition(V3());
    attachToBone(bones.spine_01, ap, new THREE.Matrix4().makeTranslation(pel.x, pel.y - 0.1, pel.z + 0.02), rootInv);
  }
  // held props
  let lantern = null, goblet = null;
  const mixer = new THREE.AnimationMixer(root);
  const actions = {};
  for (const clip of src.animations) { const a = mixer.clipAction(clip); a.play(); a.setEffectiveWeight(0); actions[clip.name] = a; }
  const wrap = new THREE.Group(); wrap.add(root); root.scale.setScalar(def.scale);
  (def.interior ? GROUPS.hall : GROUPS.ext).add(wrap);
  const v = { def, wrap, root, bones, mixer, actions, lantern, goblet, seed: (def.id.length * 7919 + def.id.charCodeAt(0) * 31) % 1000 };
  // exhale times
  const r = mulberry32(v.seed + 5); v.exhales = []; let t = r() * 2;
  while (t < 60) { v.exhales.push(t); t += 2 + r() * 2; }
  VILL.push(v);
  return v;
}

let LANTERN_SRC = null;
function lanternModel(scale = 1.25, withLight = false) {
  // Lantern_01 with plain PBR brass (no transmission pass) + glowing glass + flame card
  const g = LANTERN_SRC.scene.clone(true);
  g.traverse(o => {
    if (!o.isMesh) return;
    const src = o.material;
    if (/glass/i.test(src.name)) {
      o.material = new THREE.MeshStandardMaterial({ color: 0xfff0d8, emissive: 0xffa040, emissiveIntensity: 2.2, roughness: 0.15, metalness: 0, transparent: true, opacity: 0.55, depthWrite: false });
      o.userData.glass = true;
    } else {
      o.material = new THREE.MeshStandardMaterial({ map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap, metalnessMap: src.metalnessMap, metalness: 1, roughness: 1, envMapIntensity: 0.9 });
    }
    o.castShadow = false; o.receiveShadow = false;
  });
  const fl = new THREE.Mesh(FLAME_GEO, flameMaterial(17, 'candle')); fl.position.set(0, 0.068, 0); fl.scale.setScalar(0.9); fl.frustumCulled = false; g.add(fl);
  const s = new THREE.Group(); s.add(g); g.scale.setScalar(scale); g.position.y = -0.29 * scale; // pivot at the handle top
  s.userData.flame = fl;
  return s;
}

async function buildVillagers() {
  LANTERN_SRC = await loadGLB('assets/models/props/Lantern_01.glb');
  const gob = await loadGLB('assets/models/props/brass_goblets.glb');
  for (const def of TL.VILLAGERS) {
    const v = makeVillager(def);
    if (def.lantern) {
      const l = lanternModel(1.2); v.lantern = l;
      v.bones.hand_r.add(l); l.position.set(0, 0.09, 0.02); // re-oriented each frame to hang plumb
      VSOURCES.push({ obj: l, offset: V3(0, -0.2, 0), color: 0xffa456, intensity: 2.4, distance: 9, decay: 2, seed: v.seed, group: 'ext', kind: 'lantern' });
    }
    if (def.goblet) {
      let node = null; gob.scene.traverse(o => { if (o.isMesh && !node) node = o; });
      const gm = node.clone(); gm.position.set(0, 0, 0); gm.rotation.set(0, 0, 0); gm.scale.setScalar(1);
      const box = new THREE.Box3().setFromObject(gm); const c = box.getCenter(V3());
      gm.position.set(-c.x, -box.min.y, -c.z);
      const gg = new THREE.Group(); gg.add(gm); gg.scale.setScalar(1.0);
      v.bones.hand_r.add(gg); gg.position.set(0, 0.08, 0.04); v.goblet = gg;
    }
  }
}

// ----- villager pose from T -----------------------------------------------
function angLerp(a, b, t) { let d = ((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; return a + d * t; }
function villagerHeading(v, T) {
  const [x1, z1] = TL.villagerPos(v.def, T - 0.25), [x2, z2] = TL.villagerPos(v.def, T + 0.25);
  const sp = Math.hypot(x2 - x1, z2 - z1) / 0.5;
  const mv = Math.atan2(x2 - x1, z2 - z1);
  const idle = (v.def.faceIdle ?? 0) * DEG;
  return { yaw: sp > 0.02 ? angLerp(idle, mv, smoothstep(0.08, 0.4, sp)) : idle, speed: sp };
}
function rotateBoneWorld(bone, q) {
  bone.parent.getWorldQuaternion(_q1);
  _q2.copy(_q1).invert().multiply(q).multiply(_q1);
  bone.quaternion.premultiply(_q2);
  bone.updateMatrixWorld(true);
}
function twoBoneIK(upper, lower, hand, target, weight = 1) {
  if (weight <= 0.001) return;
  const a = upper.getWorldPosition(V3()), b = lower.getWorldPosition(V3()), c = hand.getWorldPosition(V3());
  const t = V3().lerpVectors(c, target, weight);
  const lab = a.distanceTo(b), lbc = b.distanceTo(c);
  const d = clamp(a.distanceTo(t), Math.abs(lab - lbc) + 1e-3, lab + lbc - 1e-3);
  const ba = V3().subVectors(a, b), bc = V3().subVectors(c, b);
  const th0 = ba.angleTo(bc);
  const th1 = Math.acos(clamp((lab * lab + lbc * lbc - d * d) / (2 * lab * lbc), -1, 1));
  let axis = V3().crossVectors(bc, ba);
  if (axis.lengthSq() < 1e-8) axis.set(1, 0, 0); axis.normalize();
  rotateBoneWorld(lower, _q3.setFromAxisAngle(axis, th0 - th1));
  const c2 = hand.getWorldPosition(V3());
  const from = c2.sub(a).normalize(), to = V3().subVectors(t, a).normalize();
  rotateBoneWorld(upper, _q3.setFromUnitVectors(from, to));
}

const CAMPOS = V3();
function updateVillager(v, T) {
  const d = v.def;
  if (d.hideAfter && T > d.hideAfter) { v.wrap.visible = false; return; }
  v.wrap.visible = true;
  const [x, z] = TL.villagerPos(d, T);
  const { yaw, speed } = villagerHeading(v, T);
  const y = d.interior ? TL.INN.floor : TL.groundY(x, z);
  v.wrap.position.set(x, y, z); v.wrap.rotation.set(0, yaw, 0);
  // weights: walk vs idle vs act
  const A = v.actions; for (const k in A) A[k].setEffectiveWeight(0);
  const walkW = smoothstep(0.12, 0.55, speed);
  const actsW = [];
  let S = 0;
  for (const a of d.acts || []) {
    const w = smoothstep(a.t0 - 0.2, a.t0 + 0.2, T) * (1 - smoothstep(a.t1 - 0.2, a.t1 + 0.2, T));
    if (w > 0.001) { actsW.push([a, w]); S += w; }
  }
  if (S > 1) for (const e of actsW) e[1] /= S;
  const actW = Math.min(1, S);
  const idleName = d.idle;
  const walkName = 'Walk_Loop';
  const set = (name, w, time) => { const a = A[name]; if (!a || w <= 0) return; a.setEffectiveWeight(a.getEffectiveWeight() + w); a.time = time; };
  const dist = TL.villagerDistAt(d, T);
  const walkDur = A[walkName].getClip().duration;
  set(walkName, walkW * (1 - actW), ((dist / (TL.WALK_CYCLE * d.scale)) % 1) * walkDur);
  const idleClip = A[idleName].getClip();
  set(idleName, (1 - walkW) * (1 - actW), (T + v.seed * 0.013) % idleClip.duration);
  for (const [act, w] of actsW) {
    const c = A[act.clip].getClip();
    const loop = /Loop/.test(act.clip);
    const tt = loop ? (T - act.t0) % c.duration : clamp((T - act.t0) * (act.clip === 'PickUp_Table' ? 0.9 : 1), 0, c.duration - 0.001);
    set(act.clip, w, tt);
  }
  v.mixer.update(0);
  v.wrap.updateMatrixWorld(true);
  // head turns: look at the camera (the stranger) within a window
  if (d.lookCam && !d.lookDown) {
    const w = smoothstep(d.lookCam[0], d.lookCam[0] + 0.8, T) * (1 - smoothstep(d.lookCam[1] - 0.8, d.lookCam[1], T)) * (1 - actW * 0.6);
    if (w > 0.01) {
      const hp = v.bones.Head.getWorldPosition(_v1);
      const dx = CAMPOS.x - hp.x, dz = CAMPOS.z - hp.z;
      let rel = Math.atan2(dx, dz) - yaw; rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const ry = clamp(rel, -1.2, 1.2) * w;
      const pitch = clamp(Math.atan2(CAMPOS.y - hp.y, Math.hypot(dx, dz)), -0.4, 0.4) * w;
      const right = V3(Math.cos(yaw + ry), 0, -Math.sin(yaw + ry));
      rotateBoneWorld(v.bones.neck_01, _q3.setFromAxisAngle(V3(0, 1, 0), ry * 0.4));
      rotateBoneWorld(v.bones.Head, _q3.setFromAxisAngle(V3(0, 1, 0), ry * 0.6));
      rotateBoneWorld(v.bones.Head, _q3.setFromAxisAngle(right, -pitch * 0.8));
    }
  }
  if (d.lookDown) {
    const right = V3(Math.cos(yaw), 0, -Math.sin(yaw));
    rotateBoneWorld(v.bones.Head, _q3.setFromAxisAngle(right, 0.28));
  }
  // crossing oneself (forehead -> chest -> left shoulder -> right shoulder)
  for (const a of d.acts || []) {
    if (!a.cross) continue;
    const [c0, c1] = a.cross;
    if (T < c0 || T > c1) continue;
    const B = v.bones;
    const fwd = V3(Math.sin(yaw), 0, Math.cos(yaw)), rgt = V3(-Math.cos(yaw), 0, Math.sin(yaw)); // character's right = -x when facing +z
    const head = B.Head.getWorldPosition(V3()), chest = B.spine_03.getWorldPosition(V3());
    const shL = B.upperarm_l.getWorldPosition(V3()), shR = B.upperarm_r.getWorldPosition(V3());
    const s = d.scale;
    const P = [
      head.clone().addScaledVector(fwd, 0.13 * s).add(V3(0, 0.07 * s, 0)),   // forehead
      chest.clone().addScaledVector(fwd, 0.17 * s).add(V3(0, -0.05 * s, 0)), // chest
      shL.clone().addScaledVector(fwd, 0.13 * s).addScaledVector(rgt, 0.06 * s), // left shoulder
      shR.clone().addScaledVector(fwd, 0.13 * s).addScaledVector(rgt, -0.06 * s), // right shoulder
    ];
    const k = (T - c0) / (c1 - c0); // 0..1
    // key times within the gesture
    const ks = [0.18, 0.38, 0.56, 0.74];
    let tgt;
    if (k < ks[0]) tgt = P[0];
    else if (k < ks[1]) tgt = V3().lerpVectors(P[0], P[1], smootherstep(ks[0] + 0.06, ks[1], k));
    else if (k < ks[2]) tgt = V3().lerpVectors(P[1], P[2], smootherstep(ks[1] + 0.05, ks[2], k));
    else if (k < ks[3]) tgt = V3().lerpVectors(P[2], P[3], smootherstep(ks[2] + 0.05, ks[3], k));
    else tgt = P[3];
    const w = smoothstep(0, 0.16, k) * (1 - smoothstep(0.82, 1.0, k));
    twoBoneIK(B.upperarm_r, B.lowerarm_r, B.hand_r, tgt, w);
  }
  // lantern hangs plumb from the hand
  if (v.lantern) {
    v.lantern.parent.getWorldQuaternion(_q1);
    v.lantern.quaternion.copy(_q1.invert()).multiply(_q2.setFromEuler(new THREE.Euler(0.05 * Math.sin(T * 1.7 + v.seed), 0, 0.05 * Math.sin(T * 1.3 + v.seed))));
  }
}

// breath puffs (closed form from exhale times; origin at the mouth at exhale time)
function updateBreath(T) {
  PUFFS.begin();
  const wind = U.uWind.value;
  for (const v of VILL) {
    const d = v.def; if (d.interior) continue;
    if (d.hideAfter && T > d.hideAfter + 1.6) continue;
    for (const te of v.exhales) {
      const age = T - te; if (age < 0 || age > 1.9) continue;
      if (d.hideAfter && te > d.hideAfter) continue;
      const [x, z] = TL.villagerPos(d, te);
      const { yaw } = villagerHeading(v, te);
      let ly = yaw;
      if (d.lookCam && te > d.lookCam[0] && te < d.lookCam[1]) { const rel = Math.atan2(CAM_AT(te).x - x, CAM_AT(te).z - z) - yaw; ly = yaw + clamp(Math.atan2(Math.sin(rel), Math.cos(rel)), -1.2, 1.2); }
      const fx = Math.sin(ly), fz = Math.cos(ly);
      const mY = TL.groundY(x, z) + 1.6 * d.scale;
      const r = mulberry32(Math.floor(te * 1000) + v.seed);
      for (let i = 0; i < 6; i++) {
        const a2 = age - i * 0.05; if (a2 < 0) continue;
        const k = a2 / 1.8;
        const out = 0.12 + (1 - Math.exp(-a2 * 2.6)) * (0.32 + 0.1 * r());
        const px = x + fx * out * d.scale + wind.x * a2 * 0.25 + (r() - 0.5) * 0.06;
        const pz = z + fz * out * d.scale + wind.y * a2 * 0.25 + (r() - 0.5) * 0.06;
        const py = mY - 0.03 + a2 * 0.09 + (r() - 0.5) * 0.04;
        const size = (0.07 + a2 * 0.32) * d.scale;
        const alpha = smoothstep(0, 0.12, a2) * (1 - smoothstep(0.35, 1.0, k)) * 0.34;
        PUFFS.push(px, py, pz, size, alpha, 2, r() * 6);
      }
    }
  }
  // the dog breathes too, in bursts while barking
  for (const tb of [...TL.DOG.barks, TL.DOG.whimper]) {
    const age = T - tb - 0.05; if (age < 0 || age > 1.4) continue;
    const p = DOGX.mouthAt ? DOGX.mouthAt(tb + 0.1) : null; if (!p) continue;
    for (let i = 0; i < 4; i++) {
      const a2 = age - i * 0.05; if (a2 < 0) continue; const k = a2 / 1.3;
      PUFFS.push(p.x + p.fx * (0.06 + a2 * 0.3), p.y + a2 * 0.06, p.z + p.fz * (0.06 + a2 * 0.3), 0.03 + a2 * 0.16, smoothstep(0, 0.1, a2) * (1 - smoothstep(0.25, 1, k)) * 0.13, 2, i);
    }
  }
}
function CAM_AT(T) { return TL.cameraAt(T); }

// ---------------------------------------------------------------------------
// The dog (procedural): body, neck, head with snout + jaw + ears, 4 two-segment legs, tail
// ---------------------------------------------------------------------------
const DOGX = {};
function buildDog() {
  const fur = pbr('wool_boucle', { tile: 9, color: 0x6a4428, roughMul: 1.1, normalScale: 0.55 });
  const furDark = pbr('wool_boucle', { tile: 9, color: 0x2e1d12, roughMul: 1.1, normalScale: 0.55 });
  // short coat: keep the boucle normal/roughness detail but not its blotchy albedo (reads as a checker at distance)
  for (const m of [fur, furDark]) { m.map = null; m.color.multiplyScalar(0.62); }
  const nose = new THREE.MeshStandardMaterial({ color: 0x0b0908, roughness: 0.35, metalness: 0 });
  const eyeM = new THREE.MeshStandardMaterial({ color: 0x120c06, roughness: 0.1, metalness: 0, envMapIntensity: 1.5 });
  const mouthM = new THREE.MeshStandardMaterial({ color: 0x4a1612, roughness: 0.5 });
  const toothM = new THREE.MeshStandardMaterial({ color: 0xe8e0cc, roughness: 0.4 });
  const M = (g, m, p, r, s) => { const o = new THREE.Mesh(g, m); if (p) o.position.set(...p); if (r) o.rotation.set(...r); if (s) o.scale.set(...s); o.castShadow = true; o.receiveShadow = true; return o; };
  const root = new THREE.Group(); GROUPS.ext.add(root);
  const body = new THREE.Group(); body.position.y = 0.5; root.add(body);
  // torso: lathe profile along z
  const prof = [[0.0, -0.36], [0.09, -0.35], [0.13, -0.28], [0.14, -0.12], [0.15, 0.05], [0.17, 0.2], [0.15, 0.3], [0.09, 0.36], [0.0, 0.37]].map(([r, z]) => new THREE.Vector2(r, z));
  const tg = new THREE.LatheGeometry(prof, 20); tg.rotateX(Math.PI / 2); tg.scale(0.95, 1.12, 1); // y axis -> z
  body.add(M(tg, fur, [0, 0.01, 0]));
  body.add(M(new THREE.SphereGeometry(0.13, 14, 10), furDark, [0, 0.07, -0.05], null, [0.9, 0.5, 1.9])); // dark saddle
  // neck
  const neckP = new THREE.Group(); neckP.position.set(0, 0.08, 0.3); body.add(neckP);
  const ng = new THREE.CylinderGeometry(0.075, 0.1, 0.26, 12); ng.translate(0, 0.13, 0);
  const neck = M(ng, fur); neck.rotation.x = 0.75; neckP.add(neck);
  const headP = new THREE.Group(); headP.position.set(0, 0.2, 0.15); neckP.add(headP);
  headP.add(M(new THREE.SphereGeometry(0.1, 16, 12), fur, [0, 0.02, 0], null, [0.95, 0.9, 1.05]));
  const sn = new THREE.CylinderGeometry(0.048, 0.066, 0.15, 12); sn.rotateX(Math.PI / 2);
  headP.add(M(sn, fur, [0, -0.005, 0.135]));
  headP.add(M(new THREE.SphereGeometry(0.026, 10, 8), nose, [0, 0.012, 0.212], null, [1.1, 0.8, 0.8]));
  for (const s of [-1, 1]) {
    headP.add(M(new THREE.SphereGeometry(0.013, 8, 6), eyeM, [s * 0.048, 0.05, 0.075]));
    const eg = new THREE.ConeGeometry(0.045, 0.11, 4); eg.translate(0, 0.055, 0); eg.scale(1, 1, 0.35);
    const earP = new THREE.Group(); earP.position.set(s * 0.06, 0.08, -0.01); headP.add(earP);
    earP.add(M(eg, furDark, null, [0, 0, -s * 0.25])); earP.userData.side = s;
    (DOGX.ears ||= []).push(earP);
  }
  const jawP = new THREE.Group(); jawP.position.set(0, -0.04, 0.07); headP.add(jawP);
  const jg = new THREE.BoxGeometry(0.075, 0.025, 0.14); jg.translate(0, -0.012, 0.07);
  jawP.add(M(jg, fur));
  jawP.add(M(new THREE.BoxGeometry(0.06, 0.006, 0.12), mouthM, [0, 0.003, 0.06]));
  for (const s of [-1, 1]) { jawP.add(M(new THREE.ConeGeometry(0.006, 0.02, 5), toothM, [s * 0.026, 0.012, 0.125])); headP.add(M(new THREE.ConeGeometry(0.006, 0.022, 5), toothM, [s * 0.028, -0.045, 0.19], [Math.PI, 0, 0])); }
  headP.add(M(new THREE.BoxGeometry(0.062, 0.006, 0.12), mouthM, [0, -0.04, 0.14]));
  // legs
  const legs = [];
  for (const [lx, lz, front] of [[-0.085, 0.24, 1], [0.085, 0.24, 1], [-0.085, -0.25, 0], [0.085, -0.25, 0]]) {
    const hip = new THREE.Group(); hip.position.set(lx, -0.02, lz); body.add(hip);
    const ug = new THREE.CylinderGeometry(0.045, 0.035, 0.26, 10); ug.translate(0, -0.13, 0);
    hip.add(M(ug, fur, null, null, front ? [1, 1, 1] : [1.25, 1, 1.4]));
    const knee = new THREE.Group(); knee.position.y = -0.25; hip.add(knee);
    const lg = new THREE.CylinderGeometry(0.03, 0.026, 0.23, 10); lg.translate(0, -0.115, 0);
    knee.add(M(lg, fur));
    const paw = M(new THREE.SphereGeometry(0.035, 10, 8), furDark, [0, -0.235, 0.02], null, [1, 0.6, 1.4]); knee.add(paw);
    legs.push({ hip, knee, front, side: lx < 0 ? -1 : 1 });
  }
  // tail
  const tailP = new THREE.Group(); tailP.position.set(0, 0.1, -0.35); body.add(tailP);
  let parent = tailP; const tail = [];
  for (let i = 0; i < 5; i++) {
    const seg = new THREE.Group(); if (i) seg.position.y = 0.075; parent.add(seg);
    const g = new THREE.CylinderGeometry(0.03 - i * 0.004, 0.034 - i * 0.004, 0.08, 8); g.translate(0, 0.04, 0);
    seg.add(M(g, i > 2 ? furDark : fur)); tail.push(seg); parent = seg;
  }
  Object.assign(DOGX, { root, body, neckP, headP, jawP, legs, tailP, tail });
  // precompute gait phase table (signed distance along the facing direction)
  const N = 60 * 60 + 1; DOGX.phase = new Float32Array(N); let ph = 0; let prev = TL.dogPos(0);
  for (let i = 1; i < N; i++) {
    const T = i / 60; const p = TL.dogPos(T); const f = dogFacing(T);
    const dx = p[0] - prev[0], dz = p[1] - prev[1];
    ph += (dx * Math.sin(f) + dz * Math.cos(f)) / 0.62; DOGX.phase[i] = ph; prev = p;
  }
  DOGX.mouthAt = (T) => {
    const [x, z] = TL.dogPos(T); const f = dogFacing(T);
    return { x: x + Math.sin(f) * 0.62, y: TL.groundY(x, z) + 0.8, z: z + Math.cos(f) * 0.62, fx: Math.sin(f), fz: Math.cos(f) };
  };
}
function dogFacing(T) {
  const [x1, z1] = TL.dogPos(T - 0.3), [x2, z2] = TL.dogPos(T + 0.3);
  const mv = Math.atan2(x2 - x1, z2 - z1); const sp = Math.hypot(x2 - x1, z2 - z1) / 0.6;
  const c = TL.cameraAt(T); const [x, z] = TL.dogPos(T);
  const toCam = Math.atan2(c.x - x, c.z - z);
  const face = smoothstep(16.5, 18.0, T) * (1 - smoothstep(23.3, 24.2, T));
  const base = sp > 0.05 ? mv : -1.0;
  return angLerp(base, toCam, face);
}
function dogPhaseAt(T) { const f = clamp(T, 0, 60) * 60; const i = Math.min(Math.floor(f), DOGX.phase.length - 2); return lerp(DOGX.phase[i], DOGX.phase[i + 1], f - i); }
function updateDog(T) {
  const D = DOGX, DG = TL.DOG;
  const [x, z] = TL.dogPos(T); const yaw = dogFacing(T);
  const [xa, za] = TL.dogPos(T - 0.15), [xb, zb] = TL.dogPos(T + 0.15);
  const speed = Math.hypot(xb - xa, zb - za) / 0.3;
  D.root.position.set(x, TL.groundY(x, z), z); D.root.rotation.set(0, yaw, 0);
  const ph = dogPhaseAt(T) * Math.PI; // half-cycle per stride
  const gait = smoothstep(0.05, 0.4, speed);
  const back = smoothstep(DG.backAway[0], DG.backAway[0] + 0.4, T) * (1 - smoothstep(DG.turnRun + 0.2, DG.turnRun + 0.8, T));
  const fear = smoothstep(DG.backAway[0], DG.backAway[0] + 0.5, T);
  const alert = smoothstep(16.8, 18.0, T) * (1 - fear);
  // bark envelope
  let bark = 0, jaw = 0;
  for (const tb of DG.barks) { const a = T - tb; if (a > -0.08 && a < 0.34) { const e = a < 0.06 ? smoothstep(-0.08, 0.06, a) : 1 - smoothstep(0.06, 0.34, a); bark = Math.max(bark, e); } }
  const wh = T - DG.whimper; if (wh > 0 && wh < 1.2) jaw = Math.max(jaw, 0.08 * Math.sin(wh * Math.PI / 1.2));
  jaw = Math.max(jaw, bark * 0.5);
  // legs: trot (diagonal pairs)
  for (const L of D.legs) {
    const off = (L.front ? 0 : Math.PI) + (L.side > 0 ? Math.PI : 0);
    const s = Math.sin(ph + off), c = Math.cos(ph + off);
    const swing = 0.42 * gait * s;
    const lift = Math.max(0, c) * gait; // swing phase lifts the knee
    L.hip.rotation.x = -swing + (L.front ? 0 : 0.15) + (L.front ? -0.12 : 0.22) * fear;
    L.knee.rotation.x = (L.front ? 0.55 : -0.7) * lift + (L.front ? 0.02 : -0.12) - (L.front ? 0 : 0.25) * fear;
  }
  // body: crouch with fear, recoil with barks
  D.body.position.y = 0.5 - 0.06 * fear + 0.015 * gait * Math.abs(Math.sin(ph));
  D.body.position.z = -0.06 * bark;
  D.body.rotation.x = 0.06 * fear - 0.04 * bark;
  // head: alert up, bark thrust forward, fear low
  D.neckP.rotation.x = -0.15 * alert - 0.32 * bark + 0.3 * fear + 0.05 * Math.sin(T * 1.3);
  D.neckP.position.z = 0.3 + 0.05 * bark;
  D.headP.rotation.x = 0.1 * bark - 0.3 * fear + 0.04 * gait * Math.sin(ph * 2);
  D.headP.rotation.y = 0.12 * Math.sin(T * 0.7) * (1 - alert) * (1 - fear);
  D.jawP.rotation.x = jaw;
  for (const e of D.ears) { e.rotation.x = -0.15 * alert + 0.9 * fear; e.rotation.z = e.userData.side * (0.1 + 0.5 * fear); }
  // tail: wag when calm, stiff up when alert, tucked when afraid
  const wag = (1 - alert) * (1 - fear) * 0.5 * Math.sin(T * 9);
  D.tailP.rotation.x = lerp(lerp(-1.95, -1.55, alert), -2.8, fear); // tucked: hangs down between the hind legs
  D.tailP.rotation.z = wag;
  D.tail.forEach((s, i) => { if (i) { s.rotation.x = lerp(-0.16, -0.05, alert) + 0.12 * fear; s.rotation.z = wag * 0.4; } });
  // whimper tremble
  if (fear > 0) D.root.rotation.z = 0.012 * fear * Math.sin(T * 41);
}

// ---------------------------------------------------------------------------
// Player: right hand + forearm (layer 1, invisible to the mirror) holding Lantern_01 (layer 0)
// ---------------------------------------------------------------------------
const PLAYER = {};
async function buildPlayer() {
  const src = CHAR_GLB[0]; // male peasant: bare hands (the hooded rig wears gloves)
  const root = SkeletonUtils.clone(src.scene);
  const bones = boneMap(root);
  const sleeve = new THREE.Color(0x2a2529), skin = new THREE.Color(0xb3a6a3);
  root.traverse(o => {
    if (!o.isMesh) return;
    o.visible = /Arms/.test(o.name);
    o.castShadow = false; o.receiveShadow = true; o.frustumCulled = false;
    const conv = (m) => /Regular|Superhero/.test(m.name) ? tintMaterial(m, skin, 0.5, { rough: 0.62, lumMul: 1.02, envInt: 0.3, leftMask: true }) : tintMaterial(m, sleeve, 0.94, { rough: 0.97, lumMul: 1.5, leftMask: true });
    // per-vertex weight of the left-arm bones (lets the shader hide the left arm without collapsing bones)
    if (o.isSkinnedMesh && o.visible) {
      const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight; const bonesArr = o.skeleton.bones;
      const isLeft = bonesArr.map(b => /(clavicle|upperarm|lowerarm|hand|index|middle|pinky|ring|thumb).*_l$/.test(b.name) ? 1 : 0);
      const isArm = bonesArr.map(b => /(upperarm|lowerarm|clavicle|spine|neck|head|pelvis|root)/i.test(b.name) ? 1 : 0); // all skin the sleeves/body cover
      const wsum = (flags, i) => flags[si.getX(i)] * sw.getX(i) + flags[si.getY(i)] * sw.getY(i) + flags[si.getZ(i)] * sw.getZ(i) + flags[si.getW(i)] * sw.getW(i);
      const a = new Float32Array(si.count), b = new Float32Array(si.count);
      for (let i = 0; i < si.count; i++) { a[i] = wsum(isLeft, i); b[i] = wsum(isArm, i); }
      o.geometry = o.geometry.clone(); o.geometry.setAttribute('aLeft', new THREE.BufferAttribute(a, 1)); o.geometry.setAttribute('aArm', new THREE.BufferAttribute(b, 1));
    }
    o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
  });
  // dark wool sleeves over the forearms/upper arms (hands stay pale)
  const wool = woolMat(new THREE.Color(0x2b272b), 2.5); wool.side = THREE.FrontSide;
  for (const sd of ['r', 'l']) {
    const fg = new THREE.CylinderGeometry(0.033, 0.043, 0.25, 16, 1, false); fg.translate(0, 0.12, 0);
    const fs = new THREE.Mesh(fg, wool); bones['lowerarm_' + sd].add(fs);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.008, 8, 18), wool); cuff.rotation.x = Math.PI / 2; cuff.position.y = 0.243; bones['lowerarm_' + sd].add(cuff);
    const ug = new THREE.CylinderGeometry(0.044, 0.052, 0.31, 16, 1, true); ug.translate(0, 0.14, 0);
    const um = new THREE.Mesh(ug, wool); um.name = 'upperSleeve_' + sd; bones['upperarm_' + sd].add(um);
    if (sd === 'l') { fs.userData.left = cuff.userData.left = true; (PLAYER.leftSleeves ||= []).push(fs, cuff, bones.upperarm_l.children[bones.upperarm_l.children.length - 1]); }
  }
  root.traverse(o => { o.layers.set(LAYER_PLAYER); if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
  const mixer = new THREE.AnimationMixer(root);
  const act = mixer.clipAction(src.animations.find(a => a.name === 'Idle_Lantern_Loop')); act.play(); act.time = 0.6; mixer.update(0);
  const rig = new THREE.Group(); rig.add(root); scene.add(rig);
  const lantern = lanternModel(1.3);
  scene.add(lantern); // layer 0: the mirror sees the lantern, not the hand
  const light = new THREE.PointLight(0xffa651, 3.2, 12, 1.7); light.castShadow = true;
  light.shadow.mapSize.set(QUALITY === 'low' ? 256 : 512, QUALITY === 'low' ? 256 : 512); light.shadow.bias = -0.003; light.shadow.normalBias = 0.02; light.shadow.camera.near = 0.12; light.shadow.radius = 3;
  scene.add(light);
  Object.assign(PLAYER, { root, bones, mixer, act, rig, lantern, light });
}
const _cq = new THREE.Quaternion(), _ce = new THREE.Euler(0, 0, 0, 'YXZ');
function updatePlayer(T, C) {
  const P = PLAYER;
  P.act.time = 0.6 + 0.4 * Math.sin(T * 0.4); P.mixer.update(0);
  // rig follows the camera yaw (and part of the pitch), body pushed forward so the hand reaches comfortably
  const yaw = C.yaw * DEG, pitch = C.pitch * DEG;
  const fwd = V3(Math.sin(yaw), 0, Math.cos(yaw));
  P.rig.position.set(C.x, C.y - 1.8, C.z).addScaledVector(fwd, 0.27);
  P.rig.rotation.set(0, yaw, 0);
  P.rig.updateMatrixWorld(true);
  // hide the left arm (collapsed into the shoulder) except while taking the key
  const kp = TL.EVENTS.keyPick;
  const leftW = smoothstep(38.9, 39.3, T) * (1 - smoothstep(40.35, 40.95, T));
  PLAYER_HIDE_LEFT.value = leftW > 0.001 ? 0 : 1;
  for (const m of P.leftSleeves || []) m.visible = leftW > 0.001;
  P.root.updateMatrixWorld(true);
  // camera basis
  _ce.set(-pitch, yaw, C.roll * DEG); _cq.setFromEuler(_ce);
  const cR = V3(-1, 0, 0).applyQuaternion(_cq), cU = V3(0, 1, 0).applyQuaternion(_cq), cF = V3(0, 0, 1).applyQuaternion(_cq);
  // the camera looks along +z of its frame in our yaw convention: three's camera looks -z, so we build look direction explicitly
  const ph = C.phase * Math.PI; const amp = smoothstep(0.1, 0.8, C.speed);
  const bobX = 0.012 * amp * Math.sin(ph), bobY = 0.01 * amp * Math.abs(Math.cos(ph));
  // hand target in camera space: right, down, forward (+ walk sway); lowered while looking down at the snow
  const down = smoothstep(-15, -35, C.pitch);
  const raise = FREE.on ? 0 : smoothstep(49.3, 51.8, T); // lifts the lantern towards the mirror
  const hand = V3(C.x, C.y, C.z)
    .addScaledVector(cR, (window.__P?.hx ?? lerp(0.27, 0.2, raise)) + bobX - 0.03 * down)
    .addScaledVector(cU, (window.__P?.hy ?? lerp(-0.1, 0.03, raise)) - bobY + 0.05 * down)
    .addScaledVector(cF, (window.__P?.hz ?? lerp(0.7, 0.62, raise)) - 0.08 * down);
  const B = P.bones;
  twoBoneIK(B.upperarm_r, B.lowerarm_r, B.hand_r, hand, 1);
  // orient the hand (debug-tunable): fingers forward/inward, gripping the lantern ring
  if (window.__P?.hr) {
    const [a, b, c] = window.__P.hr;
    B.hand_r.parent.getWorldQuaternion(_q1);
    const want = new THREE.Quaternion().setFromEuler(new THREE.Euler(a, yaw + b, c, 'YXZ'));
    B.hand_r.quaternion.copy(_q1.clone().invert().multiply(want)); B.hand_r.updateMatrixWorld(true);
  }
  // left hand: reaches for the key, lifts it before the eyes, then pockets it (pure function of T)
  if (leftW > 0.001 && KEY.obj) {
    const Ik = TL.INN.key;
    const keyRest = V3(Ik.x1, TL.INN.counter.top + 0.035, Ik.z1);
    const cam = V3(C.x, C.y, C.z);
    const rest = cam.clone().addScaledVector(cR, -0.32).addScaledVector(cU, -0.55).addScaledVector(cF, 0.1);
    const show = cam.clone().addScaledVector(cR, -0.07).addScaledVector(cU, -0.17).addScaledVector(cF, 0.42);
    const tgt = rest.clone().lerp(keyRest, smootherstep(38.9, kp[0], T)).lerp(show, smootherstep(kp[1], 40.15, T)).lerp(rest, smoothstep(40.35, 40.95, T));
    twoBoneIK(B.upperarm_l, B.lowerarm_l, B.hand_l, tgt, 1);
    const g = smoothstep(kp[0], kp[1], T);
    if (g > 0) {
      const hp = B.hand_l.getWorldPosition(V3()).addScaledVector(cU, -0.01).addScaledVector(cR, 0.03);
      KEY.obj.position.lerp(hp, g);
      KEY.obj.rotation.set(-0.5 * g, Math.PI * 0.5 + 0.45 + C.yaw * DEG * g * 0.0, 0.35 * g);
    }
  }
  if (KEY.obj) KEY.obj.visible = T < 40.9;
  // lantern: hangs from the grip, swings like a pendulum with the walk
  const grip = B.hand_r.getWorldPosition(V3()).addScaledVector(cU, -0.01).addScaledVector(cF, 0.02).addScaledVector(cR, -0.035);
  P.lantern.position.copy(grip);
  const sw = 0.11 * amp * Math.sin(ph - 0.7) + 0.02 * Math.sin(T * 1.9);
  const sw2 = 0.06 * amp * Math.cos(ph * 0.5 - 0.4) + 0.015 * Math.sin(T * 1.3 + 1);
  P.lantern.rotation.set(sw2, yaw, sw, 'YXZ');
  // lantern light at the flame
  const flame = P.lantern.userData.flame.getWorldPosition(V3());
  P.light.position.copy(flame).add(V3(0, 0.05, 0));
  P.light.intensity = 3.0 * (0.86 + 0.14 * flicker(T, 3, 1.0)) * FLAME_UNI.uGutter.value;
}
