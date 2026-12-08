// ---------------------------------------------------------------------------
// Inn exterior, fortified church with belfry + bell, market, trees
// ---------------------------------------------------------------------------
const EXT_LIGHTS = [];   // {light, base, seed, kind}
function warmLight(color = 0xffa45a, intensity = 4, distance = 14, decay = 2) {
  const l = new THREE.PointLight(color, intensity, distance, decay); l.castShadow = false; return l;
}

// generic gable roof (ridge along local z, body from z=0 to z=-d, eave height h)
function gableRoof(batch, M, w, d, h, pitch, { tilesMat = MAT.roof, ovE = 0.55, ovG = 0.45, snow = 0.85 } = {}) {
  const rise = (w / 2) * Math.tan(pitch); const thick = 0.18;
  const Ls = (w / 2 + 0.16) / Math.cos(pitch) + ovE, Lz = d + ovG * 2;
  for (const side of [-1, 1]) {
    const RM = new THREE.Matrix4().compose(V3(0, h + rise + 0.2, -d / 2), new THREE.Quaternion().setFromAxisAngle(V3(0, 0, 1), side > 0 ? -pitch : pitch), V3(1, 1, 1));
    const at = (g, x, y) => applyM(g, new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().multiplyMatrices(RM, new THREE.Matrix4().makeTranslation(x, y, 0))));
    const tiles = new THREE.BoxGeometry(Ls, thick * 0.55, Lz);
    { const p = tiles.attributes.position; const uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getZ(i); uv[i * 2 + 1] = p.getX(i) * side; } tiles.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
    batch.add(tilesMat, at(tiles, side * (Ls / 2 - 0.02), thick * 0.28));
    batch.add(MAT.roofUnder, at(boxProjectUV(new THREE.BoxGeometry(Ls - 0.05, thick * 0.45, Lz - 0.02), 1), side * (Ls / 2 - 0.02), -thick * 0.22));
    if (snow > 0) {
      const sc = new RoundedBoxGeometry(Ls * snow, 0.2, Lz - 0.2, 2, 0.07); boxProjectUV(sc, 1);
      batch.add(MAT.snow, at(sc, side * (Ls * snow / 2 + 0.02), thick * 0.55 + 0.06));
    }
    for (const zz of [ovG - 0.02, -d - ovG + 0.02]) {
      const bb = boxProjectUV(new THREE.BoxGeometry(Ls, 0.28, 0.07), 1);
      batch.add(MAT.timber, applyM(bb, new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().multiplyMatrices(RM, new THREE.Matrix4().makeTranslation(side * Ls / 2, -0.02, zz + d / 2)))));
    }
  }
  const ridge = new THREE.CylinderGeometry(0.14, 0.14, Lz, 10, 1, false, 0, Math.PI); ridge.rotateX(Math.PI / 2); ridge.rotateZ(-Math.PI / 2); boxProjectUV(ridge, 1);
  batch.add(tilesMat, applyM(place(ridge, 0, h + rise + 0.2 + thick * 0.4, -d / 2), M));
  return rise;
}

// ---------------- the inn (exterior shell) ----------------------------------
const INN_DYN = {};
async function buildInnExteriorProps() {
  const I = TL.INN;
  // door (large castle door) hinged on the north side, opening inwards
  const door = await prop('large_castle_door', { scale: 1 });
  const bb = new THREE.Box3().setFromObject(door); const sz = bb.getSize(V3());
  door.scale.set(1.62 / sz.x, 2.62 / sz.y, 0.8);
  const pivot = new THREE.Group();
  door.position.set(0, -bb.min.y * door.scale.y, 0);
  door.rotation.y = Math.PI / 2;            // door face along z, facing +x (lane)
  door.position.z = 0.81;                    // leaf spans z from the (south) hinge (0) to +1.62
  pivot.add(door);
  pivot.position.set(I.door.x - 0.32, I.floor, I.door.hingeZ);
  GROUPS.always.add(pivot);
  INN_DYN.door = pivot;
  // hanging sign with text (IM Fell English)
  const signTex = canvasTex(1024, 640, (c, w, h) => {
    const img = loadTex.__planks; void img;
    c.fillStyle = '#4a3322'; c.fillRect(0, 0, w, h);
    // painted wood grain
    const rr = mulberry32(5);
    for (let y = 0; y < h; y += 2) { c.fillStyle = `rgba(${90 + rr() * 30},${62 + rr() * 20},${38 + rr() * 14},0.35)`; c.fillRect(0, y, w, 1 + rr() * 2); }
    c.strokeStyle = '#2a1a10'; c.lineWidth = 18; c.strokeRect(22, 22, w - 44, h - 44);
    c.strokeStyle = '#b8924a'; c.lineWidth = 5; c.strokeRect(46, 46, w - 92, h - 92);
    c.fillStyle = '#e2c07a'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '150px "IM Fell English"'; c.fillText('Gasthaus', w / 2, h * 0.38);
    c.font = '96px "IM Fell English"'; c.fillText('zum Hirschen', w / 2, h * 0.68);
  });
  const pl = texSet('weathered_planks');
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, normalMap: pl.nor, roughnessMap: pl.arm, roughness: 1, metalness: 0 });
  addSnow(signMat, 1, 0.6);
  const sign = new THREE.Group();
  const board = new THREE.Mesh(new RoundedBoxGeometry(1.15, 0.72, 0.06, 2, 0.015), signMat);
  // map UVs per face (front/back show text)
  board.castShadow = true;
  sign.add(board);
  const bracket = new THREE.Mesh(bx(1.6, 0.08, 0.08), MAT.timber); bracket.position.set(0, 0.55, 0); sign.add(bracket);
  for (const s of [-1, 1]) { const ch = new THREE.Mesh(bx(0.02, 0.18, 0.02), MAT.timberDark); ch.position.set(s * 0.45, 0.44, 0); sign.add(ch); }
  sign.position.set(I.door.x + 0.95, 3.35, I.door.z + 2.05);
  sign.rotation.y = Math.PI / 2;
  GROUPS.ext.add(sign);
  INN_DYN.sign = board;
  // lanterns either side of the door
  for (const dz of [-1.25, 1.25]) {
    const lan = await prop('wooden_lantern_01', { scale: 1, x: I.door.x + 0.32, y: 2.25, z: I.door.z + dz, parent: GROUPS.ext });
    const br = new THREE.Mesh(bx(0.36, 0.05, 0.05), MAT.timberDark); br.position.set(I.door.x + 0.16, 2.8, I.door.z + dz); GROUPS.ext.add(br);
    const l = warmLight(0xffa458, 3.2, 12); l.position.set(I.door.x + 0.34, 2.42, I.door.z + dz);
    GROUPS.ext.add(l); EXT_LIGHTS.push({ light: l, base: 3.2, seed: 40 + dz, kind: 'lamp' }); void lan;
  }
  // bench + barrels by the inn
  await prop('painted_wooden_bench', { x: I.door.x + 0.45, y: 0, z: I.door.z + 3.2, ry: -Math.PI / 2, parent: GROUPS.ext });
  await prop('wine_barrel_01', { x: I.door.x + 0.5, y: 0, z: I.door.z - 2.3, ry: 0.4, parent: GROUPS.ext });
  await prop('Barrel_01', { x: I.door.x + 0.45, y: 0, z: I.door.z - 3.1, ry: 1.2, parent: GROUPS.ext });
}
function buildInnExterior(batch) {
  const I = TL.INN;
  const w = I.x1 - I.x0, d = I.z1 - I.z0, h = I.eave;
  const M = new THREE.Matrix4().compose(V3((I.x0 + I.x1) / 2, I.floor, I.z1), new THREE.Quaternion(), V3(1, 1, 1)); // front = north gable (+z)
  const pitch = 47 * DEG; const r = mulberry32(808);
  const plaster = MAT.plaster.yellow;
  batch.add(MAT.stone, applyM(place(bx(w + 0.2, 1.0, d + 0.2, { bevel: 0.03 }), 0, 0.0, -d / 2), M));
  // north gable (with the room window) and south gable
  const roomWinX = I.window.x - (I.x0 + I.x1) / 2;
  const nh = [[roomWinX, I.upper + I.window.sill + I.window.h / 2, I.window.w / 2, I.window.h / 2, false], [-2.5, 1.6, 0.45, 0.62, false], [2.5, 1.6, 0.45, 0.62, false]];
  batch.add(plaster, applyM(extrudeWall(wallShape(w, 0.3, h, w / 2 * Math.tan(pitch), nh), 0.45), M));
  batch.add(plaster, applyM(place(extrudeWall(wallShape(w, 0.3, h, w / 2 * Math.tan(pitch), [[0, 1.6, 0.45, 0.62, false], [0, 4.6, 0.45, 0.6, false]]), 0.45), 0, 0, -d + 0.45), M));
  const shutterMat = MAT.shutter[0];
  for (const [lx, y, ww, hh, lit] of [[roomWinX, I.upper + I.window.sill, I.window.w, I.window.h, true], [-2.5, 0.98, 0.9, 1.24, true], [2.5, 0.98, 0.9, 1.24, true]]) {
    windowParts(batch, M, { lx, y, w: ww, h: hh }, { lit: lx === roomWinX ? false : lit, darkT: 999, seed: Math.floor(lx * 100) & 255, shutterMat, wallDepth: 0.45 });
  }
  // side walls: west (blank-ish) and lane (east) with door + windows
  for (const side of [-1, 1]) {
    const SM = new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().compose(V3(side * w / 2, 0, -d / 2), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), side * Math.PI / 2), V3(1, 1, 1)));
    // wall-local a: for side +1, world z = (I.z1 - d/2) - a
    const zc = I.z1 - d / 2;
    const A = (zw) => side > 0 ? zc - zw : zw - zc;
    const wins = [];
    if (side > 0) {
      for (const zw of [18.6, 23.7, 26.3, 28.9]) wins.push({ lx: A(zw), y: 0.95, w: 0.95, h: 1.3, lit: true });
      for (const zw of [18.6, 21.0, 23.7, 26.3, 28.9]) wins.push({ lx: A(zw), y: 3.95, w: 0.9, h: 1.25, lit: true });
    } else {
      for (const zw of [20.0, 24.5, 29.0]) wins.push({ lx: A(zw), y: 3.95, w: 0.9, h: 1.25, lit: r() < 0.5 });
    }
    const holes = wins.map(wi => [wi.lx, wi.y + wi.h / 2, wi.w / 2 + 0.01, wi.h / 2 + 0.01, false]);
    if (side > 0) holes.push([A(I.door.z), I.door.h / 2 - 0.02, I.door.w / 2 + 0.04, I.door.h / 2 + 0.02, false]); // rectangular: the planked leaf swings through it
    batch.add(plaster, applyM(extrudeWall(wallShape(d - 0.9, 0.3, h, 0, holes), 0.45), SM));
    for (const wi of wins) windowParts(batch, SM, wi, { lit: wi.lit, darkT: 999, seed: Math.floor(wi.lx * 37) & 1023, shutterMat, wallDepth: 0.45 });
    batch.add(MAT.timber, applyM(place(bx(d + 0.1, 0.18, 0.24), 0, h - 0.09, 0.06), SM));
    batch.add(MAT.timber, applyM(place(bx(d - 0.9, 0.2, 0.12), 0, 3.35, 0.05), SM));
    if (side > 0) {
      const a = A(I.door.z);
      batch.add(MAT.stone, applyM(place(bx(0.2, I.door.h + 0.1, 0.5, { bevel: 0.02 }), a - I.door.w / 2 - 0.12, I.door.h / 2, -0.08), SM));
      batch.add(MAT.stone, applyM(place(bx(0.2, I.door.h + 0.1, 0.5, { bevel: 0.02 }), a + I.door.w / 2 + 0.12, I.door.h / 2, -0.08), SM));
      batch.add(MAT.stone, applyM(place(bx(I.door.w + 0.6, 0.28, 0.5, { bevel: 0.02 }), a, I.door.h + 0.12, -0.08), SM));
      batch.add(MAT.stone, applyM(place(bx(I.door.w + 0.8, 0.14, 0.7, { bevel: 0.03 }), a, -0.05, 0.3), SM));
      for (const s of [-1, 1]) addGarlicBraid(new THREE.Matrix4().multiplyMatrices(SM, new THREE.Matrix4().makeTranslation(a + s * (I.door.w / 2 + 0.38), I.door.h - 0.05, 0.14)), 0.8);
      // snowbanks
      const bank = new THREE.CapsuleGeometry(0.34, 3.2, 4, 10); bank.rotateZ(Math.PI / 2); bank.scale(1, 0.5, 1); boxProjectUV(bank, 1);
      for (const aa of [a - 4.2, a + 5.6]) batch.add(MAT.snow, applyM(place(bank, aa, -0.1, 0.3), SM));
    }
  }
  batch.add(MAT.timber, applyM(place(bx(w + 0.06, 0.22, 0.14), 0, h + 0.02, 0.05), M));
  gableRoof(batch, M, w, d, h, pitch, { snow: 0.8 });
  // two chimneys
  for (const [cx, cz] of [[-2.0, -3.0], [2.4, -10.0]]) {
    const rise = w / 2 * Math.tan(pitch);
    const yr = h + rise + 0.2 - Math.abs(cx) * Math.tan(pitch);
    batch.add(MAT.stone, applyM(place(bx(0.8, (h + rise + 1.2) - (yr - 1.5), 0.8, { bevel: 0.02 }), cx, (yr - 1.5 + h + rise + 1.2) / 2, cz), M));
    batch.add(MAT.snow, applyM(place(new RoundedBoxGeometry(0.9, 0.12, 0.9, 2, 0.05), cx, h + rise + 1.26, cz), M));
    DYN.smoke.push({ pos: applyMPoint(M, cx, h + rise + 1.3, cz), seed: 900 + cx, rate: 1.1 });
  }
  houseColliders.push({ x0: I.x0 - 0.2, x1: I.x1 + 0.2, z0: I.z0 - 0.2, z1: I.z1 + 0.2, inn: true });
}

// ---------------- the fortified church --------------------------------------
const BELL = {};
function buildChurch(batch) {
  const C = TL.CHURCH; const by = C.base;
  const cx = C.x, cz = C.z;
  // ring wall with merlons
  const N = 14; const pts = [];
  for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2; pts.push([cx + Math.cos(a) * C.wallR * 1.05, cz + Math.sin(a) * C.wallR * 1.18]); }
  for (let i = 0; i < N; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % N];
    const L = Math.hypot(x1 - x0, z1 - z0), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, ang = Math.atan2(x1 - x0, z1 - z0);
    const gy = Math.min(TL.groundY(x0, z0), TL.groundY(x1, z1), TL.groundY(mx, mz)) - 1.2;
    const top = Math.max(TL.groundY(x0, z0), TL.groundY(x1, z1)) + 6.2;
    const g = bx(1.2, top - gy, L + 0.6); batch.add(MAT.slate, place(g, mx, (top + gy) / 2, mz, 0, ang, 0));
    const nm = Math.floor(L / 1.25);
    for (let k = 0; k < nm; k++) {
      const t = (k + 0.5) / nm - 0.5;
      batch.add(MAT.slate, place(bx(1.25, 0.85, 0.62, { bevel: 0.03 }), mx + Math.sin(ang) * t * L, top + 0.42, mz + Math.cos(ang) * t * L, 0, ang, 0));
    }
    batch.add(MAT.planks, place(bx(0.5, 0.08, L + 0.3), mx - Math.cos(ang) * 0.4, top - 0.9, mz + Math.sin(ang) * 0.4, 0, ang, 0));
  }
  // round corner towers with conical slate roofs
  for (const i of [2, 5, 9, 12]) {
    const [x, z] = pts[i]; const gy = TL.groundY(x, z) - 1;
    const tg = new THREE.CylinderGeometry(2.3, 2.5, 10.5, 20); boxProjectUV(tg, 1);
    batch.add(MAT.slate, place(tg, x, gy + 5.25, z));
    const cg = new THREE.ConeGeometry(2.9, 4.6, 20); boxProjectUV(cg, 1);
    batch.add(MAT.spire, place(cg, x, gy + 10.5 + 2.3, z));
  }
  // gate tower (north, facing the village)
  {
    const [x, z] = [cx, cz - C.wallR * 1.18]; const gy = TL.groundY(x, z) - 1.0;
    const gw = 5.4, gh = 11.5;
    for (const s of [-1, 1]) {
      const f = extrudeWall(wallShape(gw, 0, gh, 0, [[0, 2.3, 1.3, 2.3, true]]), 0.8);
      batch.add(MAT.slate, place(f, x, gy, z + s * 2.3 + (s > 0 ? 0.8 : 0), 0, 0, 0));
    }
    for (const s of [-1, 1]) batch.add(MAT.slate, place(bx(0.8, gh, 4.6 + 0.8), x + s * (gw / 2 - 0.4), gy + gh / 2, z + 0.4));
    const rg = new THREE.ConeGeometry(4.3, 5.2, 4, 1); rg.rotateY(Math.PI / 4); boxProjectUV(rg, 1);
    batch.add(MAT.spire, place(rg, x, gy + gh + 2.6, z + 0.4));
  }
  // nave (white plaster, buttresses, steep slate roof)
  const nx0 = cx - 4.6, nx1 = cx + 4.6, nz0 = cz - 6.5, nz1 = cz + 11;
  {
    const w = nx1 - nx0, d = nz1 - nz0, h = 9.5;
    const M = new THREE.Matrix4().compose(V3(cx, by - 0.4, nz1), new THREE.Quaternion(), V3(1, 1, 1));
    const holes = [];
    batch.add(MAT.plaster.white, applyM(extrudeWall(wallShape(w, 0, h, w / 2 * Math.tan(55 * DEG), [[0, 5.5, 0.9, 2.6, true]]), 0.6), M));
    for (const side of [-1, 1]) {
      const SM = new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().compose(V3(side * w / 2, 0, -d / 2), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), side * Math.PI / 2), V3(1, 1, 1)));
      const hs = [-5.5, -1.5, 2.5, 6.5].map(a => [a, 5.6, 0.7, 2.4, true]);
      batch.add(MAT.plaster.white, applyM(extrudeWall(wallShape(d - 1.2, 0, h, 0, hs), 0.6), SM));
      for (const a of [-7.5, -3.5, 0.5, 4.5, 8.0]) batch.add(MAT.stone, applyM(place(bx(0.8, h - 1, 0.9, { bevel: 0.04 }), a, (h - 1) / 2, 0.45), SM));
      for (const [a] of hs) { addGlass(applyM(place(new THREE.PlaneGeometry(1.4, 4.8 - 0.7), a, 5.4, -0.3), SM), 1, 999, 300 + a * 10); }
    }
    void holes;
    gableRoof(batch, M, w, d, h, 55 * DEG, { tilesMat: MAT.spire, snow: 0.7 });
  }
  // tower: solid shaft, open belfry (4 arched faces), wooden defensive gallery, spire with corner turrets
  {
    const tw = 6.0, tz = nz0 - tw / 2 + 0.4; const ty0 = by - 0.6;
    const shaftH = C.bellY - 2.4; // belfry opens above
    batch.add(MAT.slate, place(bx(tw, shaftH, tw), cx, ty0 + shaftH / 2, tz));
    // string course
    batch.add(MAT.stone, place(bx(tw + 0.3, 0.3, tw + 0.3, { bevel: 0.04 }), cx, ty0 + shaftH, tz));
    const belfH = 5.2;
    for (let k = 0; k < 4; k++) {
      const ang = k * Math.PI / 2;
      const f = extrudeWall(wallShape(tw, 0, belfH, 0, [[0, 2.1, 1.25, 2.1, true]]), 0.7);
      batch.add(MAT.slate, place(f, cx + Math.sin(ang) * tw / 2, ty0 + shaftH, tz + Math.cos(ang) * tw / 2, 0, ang, 0));
    }
    batch.add(MAT.planks, place(bx(tw - 1.2, 0.2, tw - 1.2), cx, ty0 + shaftH + 0.05, tz));
    // defensive gallery (overhanging timber storey)
    const gy = ty0 + shaftH + belfH;
    batch.add(MAT.timberDark, place(bx(tw + 1.6, 0.35, tw + 1.6), cx, gy + 0.15, tz));
    for (let k = 0; k < 4; k++) {
      const ang = k * Math.PI / 2;
      batch.add(MAT.planks, place(bx(tw + 1.6, 2.0, 0.12), cx + Math.sin(ang) * (tw / 2 + 0.75), gy + 1.3, tz + Math.cos(ang) * (tw / 2 + 0.75), 0, ang, 0));
      for (let j = -2; j <= 2; j++) batch.add(MAT.timber, place(bx(0.14, 0.14, 0.9), cx + Math.sin(ang) * (tw / 2 + 0.3) + Math.cos(ang) * j * 1.6, gy - 0.1, tz + Math.cos(ang) * (tw / 2 + 0.3) - Math.sin(ang) * j * 1.6, -0.5, ang, 0));
    }
    // spire: tall octagonal pyramid + four corner turrets + finial
    const sp = new THREE.ConeGeometry(4.6, C.spireH, 8, 4); sp.rotateY(Math.PI / 8); boxProjectUV(sp, 1);
    batch.add(MAT.spire, place(sp, cx, gy + 2.3 + C.spireH / 2, tz));
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const t = new THREE.ConeGeometry(0.75, 4.2, 8, 1); boxProjectUV(t, 1);
      batch.add(MAT.spire, place(t, cx + sx * (tw / 2 + 0.55), gy + 2.3 + 2.1, tz + sz * (tw / 2 + 0.55)));
      batch.add(MAT.planks, place(bx(1.0, 1.0, 1.0), cx + sx * (tw / 2 + 0.55), gy + 1.8, tz + sz * (tw / 2 + 0.55)));
    }
    BELL.top = V3(cx, ty0 + shaftH + 4.3, tz);
    BELL.gallery = gy;
    // bell yoke (axis along z → bell swings left/right as seen from the village)
    batch.add(MAT.timberDark, place(bx(0.42, 0.4, tw - 0.4), cx, BELL.top.y + 0.2, tz));
  }
}
async function buildBell() {
  const g = await loadGLB('assets/models/props/brass_pot_01.glb');
  let brass; g.scene.traverse(o => { if (o.isMesh && !brass) brass = o.material; });
  const m = brass.clone();
  for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (m[k]) { m[k] = m[k].clone(); m[k].wrapS = m[k].wrapT = THREE.RepeatWrapping; m[k].repeat.set(3, 1.5); m[k].needsUpdate = true; }
  m.color = new THREE.Color(0xc9a46a);
  const prof = [[0.0, -1.32], [0.3, -1.32], [0.4, -1.27], [0.46, -1.12], [0.5, -0.8], [0.56, -0.5], [0.66, -0.25], [0.78, -0.07], [0.8, 0.0], [0.74, 0.0], [0.62, -0.18], [0.52, -0.4], [0.44, -0.8], [0.38, -1.15], [0.0, -1.2]]
    .map(([r, y]) => new THREE.Vector2(r * 1.1, y * 1.1 + 1.32 * 1.1));
  // lathe profile is outer→inner; flip so the mouth is at the bottom
  const lg = new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p.x, -p.y + 1.45)), 40);
  lg.computeVertexNormals();
  const bell = new THREE.Mesh(lg, m); bell.castShadow = true;
  const pivot = new THREE.Group(); pivot.position.copy(BELL.top);
  bell.position.y = -1.6; pivot.add(bell);
  // headstock + clapper
  const hs = new THREE.Mesh(bx(0.5, 0.36, 0.7), MAT.timberDark); hs.position.y = -0.05; pivot.add(hs);
  const clap = new THREE.Group(); clap.position.y = -0.3;
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.05, 8), m); rod.position.y = -0.52; clap.add(rod);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), m); ball.position.y = -1.05; clap.add(ball);
  pivot.add(clap);
  GROUPS.ext.add(pivot);
  BELL.pivot = pivot; BELL.clapper = clap;
  const l = warmLight(0xffb070, 2.2, 10); l.position.copy(BELL.top).add(V3(0, -1.0, -2.2));
  GROUPS.ext.add(l); EXT_LIGHTS.push({ light: l, base: 2.2, seed: 77, kind: 'lamp' });
}

// ---------------- the market ---------------------------------------------------
const MARKET = { bulbs: [], steam: [], lanterns: [] };
function catenary(a, b, sag, n = 24) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const t = i / n; const p = a.clone().lerp(b, t); p.y -= sag * 4 * t * (1 - t); pts.push(p); }
  return pts;
}
const garlandGeos = [];
function garland(a, b, sag, bulbs = true, thick = 0.05) {
  const pts = catenary(a, b, sag);
  const curve = new THREE.CatmullRomCurve3(pts);
  const g = new THREE.TubeGeometry(curve, 40, thick, 6, false);
  // tube UVs: u along length (m), v around
  const L = curve.getLength(); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * L * 2.5, uv.getY(i) * 0.4);
  garlandGeos.push(g);
  if (bulbs) { const n = Math.floor(L / 0.32); for (let i = 1; i < n; i++) { const p = curve.getPointAt(i / n); p.y -= 0.06; MARKET.bulbs.push(p); } }
}
async function buildStall(batch, st) {
  const yaw = st.rot * DEG; const r = mulberry32(Math.round(st.x * 100 + st.z * 7));
  const M = new THREE.Matrix4().compose(V3(st.x, TL.groundY(st.x, st.z), st.z), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), yaw), V3(1, 1, 1));
  const W2 = 1.55, D2 = 0.95;
  const pk = st.goods === 'wine' || st.goods === 'goblets' ? MAT.planksWarm : MAT.planks;
  // counter (front), sides, back wall
  batch.add(pk, applyM(place(bx(W2 * 2, 0.95, 0.5, { bevel: 0.02 }), 0, 0.475, D2 - 0.25), M));
  batch.add(MAT.timber, applyM(place(bx(W2 * 2 + 0.16, 0.07, 0.68, { bevel: 0.015 }), 0, 0.98, D2 - 0.22), M));
  batch.add(pk, applyM(place(bx(W2 * 2, 2.3, 0.07), 0, 1.15, -D2 + 0.04), M));
  for (const s of [-1, 1]) batch.add(pk, applyM(place(bx(0.07, 1.1, D2 * 2), s * W2, 0.55, 0), M));
  // posts
  for (const [px, pz, ph] of [[-W2, D2, 2.35], [W2, D2, 2.35], [-W2, -D2, 2.6], [W2, -D2, 2.6]]) batch.add(MAT.timber, applyM(place(bx(0.13, ph, 0.13, { bevel: 0.015 }), px, ph / 2, pz), M));
  // back shelves
  batch.add(MAT.timber, applyM(place(bx(W2 * 2 - 0.2, 0.05, 0.28), 0, 1.55, -D2 + 0.2), M));
  // roof (ridge along x, front slope longer), snow on top
  const roofPitch = 24 * DEG;
  for (const s of [-1, 1]) {
    const L = 1.4;
    const RM = new THREE.Matrix4().compose(V3(0, 2.75, -0.1), new THREE.Quaternion().setFromAxisAngle(V3(1, 0, 0), s * roofPitch), V3(1, 1, 1));
    const g = boxProjectUV(new THREE.BoxGeometry(W2 * 2 + 0.5, 0.06, L), 1); g.translate(0, 0, s * L / 2);
    batch.add(pk, applyM(g, new THREE.Matrix4().multiplyMatrices(M, RM)));
    const sg = new RoundedBoxGeometry(W2 * 2 + 0.3, 0.13, L - 0.12, 2, 0.05); boxProjectUV(sg, 1); sg.translate(0, 0.08, s * (L / 2 - 0.02));
    batch.add(MAT.snow, applyM(sg, new THREE.Matrix4().multiplyMatrices(M, RM)));
  }
  batch.add(MAT.timber, applyM(place(bx(W2 * 2 + 0.3, 0.14, 0.14), 0, 2.36, D2), M));
  // scalloped fabric awning along the front edge
  const fab = r() < 0.5 ? MAT.fabricRedAw : MAT.fabricGreenAw;
  const aw = new THREE.PlaneGeometry(W2 * 2 + 0.5, 0.42, 8, 1); boxProjectUV(aw, 1);
  const awM = new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().compose(V3(0, 2.38, D2 + 0.33), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.15, 0, 0)), V3(1, 1, 1)));
  const awMesh = new THREE.Mesh(aw, fab); awMesh.matrixAutoUpdate = false; awMesh.matrix.copy(awM); awMesh.castShadow = true;
  GROUPS.ext.add(awMesh);
  // garland + bulbs along the front beam
  const a = applyMPoint(M, -W2 - 0.1, 2.35, D2 + 0.1), b = applyMPoint(M, W2 + 0.1, 2.35, D2 + 0.1);
  garland(a, b, 0.22);
  // lantern hanging at the front corner, with light
  const lp = applyMPoint(M, W2 - 0.35, 1.72, D2 + 0.16);
  await prop('wooden_lantern_01', { x: lp.x, y: lp.y, z: lp.z, ry: yaw, parent: GROUPS.ext });
  const l = warmLight(0xffa04c, 4.5, 13); l.position.copy(lp).add(V3(0, 0.22, 0));
  GROUPS.ext.add(l); EXT_LIGHTS.push({ light: l, base: 4.5, seed: st.x * 3 + st.z, kind: 'lantern' });
  MARKET.lanterns.push(l);
  // goods on the counter / around
  const C = (dx, dz) => applyMPoint(M, dx, 1.015, D2 - 0.22 + dz);
  const G = (dx, dz) => { const p = applyMPoint(M, dx, 0, dz); p.y = TL.groundY(p.x, p.z); return p; };
  const put = async (name, p, opts = {}) => prop(name, { x: p.x, y: p.y, z: p.z, ry: yaw + (opts.ry || 0), scale: opts.scale || 1, parent: GROUPS.ext });
  if (st.goods === 'apples') {
    for (const dx of [-0.9, 0, 0.9]) {
      await put('wicker_basket_01', C(dx, 0));
      for (let k = 0; k < 9; k++) { const p = C(dx + (r() - 0.5) * 0.22, (r() - 0.5) * 0.15); p.y += 0.05 + (k > 5 ? 0.05 : 0); await put('food_apple_01', p, { ry: r() * 6 }); }
    }
    await put('wooden_crate_01', G(-0.8, D2 + 0.6), { ry: 0.2 }); await put('wooden_crate_02', G(1.9, 0.2), { ry: 1.6 });
  } else if (st.goods === 'jugs') {
    for (const dx of [-1.1, -0.6, 0.6]) await put('jug_01', C(dx, 0), { ry: r() * 6 });
    await put('metal_jug', C(1.05, 0)); await put('carved_wooden_plate', C(-0.05, 0.05)); await put('wooden_bowl_01', C(0.1, -0.05));
    await put('Barrel_01', G(-2.0, 0.4)); await put('wooden_bucket_01', G(1.95, 0.6));
  } else if (st.goods === 'baskets') {
    await put('wicker_basket_01', C(-0.8, 0)); await put('pot_enamel_01', C(0.1, 0)); await put('wicker_basket_01', C(0.85, 0), { ry: 0.6 });
    await put('wooden_bucket_01', G(-2.0, 0.6)); await put('wooden_crate_02', G(2.0, -0.2), { ry: 1.5 });
  } else if (st.goods === 'wine') {
    const pot = C(-0.55, 0); await put('brass_pot_01', pot, { scale: 1.25 });
    MARKET.steam.push(V3(pot.x, pot.y + 0.38, pot.z));
    await put('brass_goblets', C(0.55, 0.02)); await put('wine_bottles_01', C(0.0, -0.05), { ry: 0.1, scale: 0.9 });
    await put('wine_barrel_01', G(-2.05, 0.3), { ry: 0.5 }); await put('wooden_barrels_01', G(2.7, -0.6), { scale: 0.55, ry: 1.2 });
  } else if (st.goods === 'goblets') {
    await put('brass_goblets', C(-0.7, 0)); await put('brass_goblets', C(0.5, 0.02), { ry: 2 }); await put('carved_wooden_plate', C(-0.05, 0));
    await put('wine_bottles_01', C(0.9, -0.1), { scale: 0.8 });
    await put('Barrel_01', G(2.0, 0.5));
  } else {
    await put('wooden_crate_01', C(-0.6, 0)); await put('wooden_crate_01', C(0.6, 0), { ry: 0.1 });
    await put('wooden_crate_02', G(-2.1, 0.5)); await put('Barrel_01', G(2.0, 0.3)); await put('Barrel_01', G(2.35, -0.4));
  }
  houseColliders.push({ x0: st.x - 2.0, x1: st.x + 2.0, z0: st.z - 2.0, z1: st.z + 2.0, small: true });
}

async function buildMarket() {
  // awning materials (alpha-cut scallops)
  const alpha = canvasTex(512, 128, (c, w, h) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.fillRect(0, 0, w, h * 0.55);
    const n = 9; for (let i = 0; i < n; i++) { c.beginPath(); c.arc((i + 0.5) * w / n, h * 0.55, w / n / 2, 0, Math.PI); c.fill(); }
  }, false);
  for (const [k, src] of [['fabricRedAw', MAT.fabricRed], ['fabricGreenAw', MAT.fabricGreen]]) {
    const m = src.clone(); m.alphaMap = alpha; m.alphaTest = 0.5; m.side = THREE.DoubleSide; m.onBeforeCompile = src.onBeforeCompile; m.customProgramCacheKey = src.customProgramCacheKey;
    MAT[k] = m;
  }
  const batch = new Batch(GROUPS.ext);
  for (const st of TL.STALLS) await buildStall(batch, st);
  // Christmas tree: fir sapling scaled up, with bulbs, apple baubles and a garland
  const T = TL.CHRISTMAS_TREE;
  const tree = await prop('fir_sapling', { node: 'fir_sapling_b', x: T.x, y: 0, z: T.z, scale: T.h / 1.3, parent: GROUPS.ext });
  tree.updateMatrixWorld(true);
  const tb = new THREE.Box3().setFromObject(tree);
  tree.position.x += T.x - (tb.min.x + tb.max.x) / 2; tree.position.z += T.z - (tb.min.z + tb.max.z) / 2;
  const rr = mulberry32(4242);
  const H2 = tb.max.y - tb.min.y, R0 = Math.max(tb.max.x - tb.min.x, tb.max.z - tb.min.z) * 0.42;
  for (let i = 0; i < 120; i++) {
    const t = Math.pow(rr(), 0.8) * 0.88; const a = i * 2.399 + rr() * 0.3; const rad = R0 * (1 - t) * (0.75 + rr() * 0.2);
    MARKET.bulbs.push(V3(T.x + Math.cos(a) * rad, 0.4 + t * H2, T.z + Math.sin(a) * rad));
  }
  for (let i = 0; i < 16; i++) {
    const t = 0.1 + rr() * 0.6; const a = i * 2.1 + rr(); const rad = R0 * (1 - t) * 0.9;
    await prop('food_apple_01', { x: T.x + Math.cos(a) * rad, y: 0.3 + t * H2, z: T.z + Math.sin(a) * rad, scale: 1.3, parent: GROUPS.ext });
  }
  batch.add(MAT.stone, place(new THREE.CylinderGeometry(1.0, 1.15, 0.45, 18).translate(0, 0.22, 0), T.x, 0, T.z));
  boxProjectUV(batch.items.get(MAT.stone).at(-1), 1);
  const tl = warmLight(0xffb468, 5.0, 12); tl.position.set(T.x, 2.6, T.z + 0.2); GROUPS.ext.add(tl); EXT_LIGHTS.push({ light: tl, base: 5.0, seed: 3, kind: 'tree' });
  // garlands across the square between houses (high) and between stalls
  const gH = 5.0;
  for (const [a, b] of [[V3(-11.8, gH, -3.4), V3(11.8, gH, -3.0)], [V3(-11.8, gH, 4.4), V3(11.8, gH, 4.0)], [V3(-11.8, gH - 0.3, 0.6), V3(T.x, T.h + 0.1, T.z)], [V3(11.8, gH - 0.3, 0.6), V3(T.x, T.h + 0.1, T.z)], [V3(-4.6, 4.6, 9.3), V3(4.6, 4.6, 9.3)], [V3(-5.0, 4.4, 14.5), V3(5.0, 4.4, 15.0)]])
    garland(a, b, 0.7);
  // benches + extra props around the square
  await prop('painted_wooden_bench', { x: -1.0, y: 0, z: -2.4, ry: 0.1, parent: GROUPS.ext });
  await prop('painted_wooden_bench', { x: -5.2, y: 0, z: 3.2, ry: 1.9, parent: GROUPS.ext });
  await prop('painted_wooden_bench', { x: 10.6, y: 0, z: 2.6, ry: -Math.PI / 2, parent: GROUPS.ext });
  await prop('tree_stump_01', { x: -9.5, y: TL.groundY(-9.5, -9.0), z: -9.0, scale: 0.8, parent: GROUPS.ext });
  await prop('wooden_axe', { x: -9.4, y: 0.5, z: -9.0, rz: 0.4, parent: GROUPS.ext });
  await prop('dead_tree_trunk', { x: 9.0, y: 0.12, z: -8.6, ry: 0.3, rz: Math.PI / 2, parent: GROUPS.ext });
  await prop('boulder_01', { x: -6.8, y: TL.groundY(-6.8, -24), z: -24, scale: 1.3, parent: GROUPS.ext });
  batch.flush();
  // garlands (fir-green wool) + bulbs
  const gm = pbr('wool_boucle', { tile: 0.25, color: 0x3d5a34, snow: 1, snowThresh: 0.5, normalScale: 1.6 });
  const gmesh = new THREE.Mesh(mergeGeometries(garlandGeos.map(g => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g; }), false), gm);
  gmesh.castShadow = true; GROUPS.ext.add(gmesh);
  const bulbTex = canvasTex(32, 32, (c, w, h) => { const g = c.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2); g.addColorStop(0, '#fff6d8'); g.addColorStop(1, '#ffb050'); c.fillStyle = g; c.fillRect(0, 0, w, h); });
  const bulbMat = new THREE.MeshStandardMaterial({ map: bulbTex, emissiveMap: bulbTex, emissive: 0xffc070, emissiveIntensity: 6, roughness: 0.3, metalness: 0 });
  bulbMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vBulb;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBulb = float(gl_InstanceID);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vBulb; uniform float uTime;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= 0.75 + 0.25 * sin(uTime * 2.1 + vBulb * 1.7) * sin(uTime * 0.7 + vBulb);');
  };
  bulbMat.customProgramCacheKey = () => 'bulb';
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.03, 8, 6), bulbMat, MARKET.bulbs.length);
  MARKET.bulbs.forEach((p, i) => bulbs.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)));
  bulbs.castShadow = false; GROUPS.ext.add(bulbs);
}

// door lamps on houses (wooden lanterns + light)
async function buildDoorLamps() {
  for (const dl of DYN.doorLamps) {
    await prop('wooden_lantern_01', { x: dl.pos.x, y: dl.pos.y - 0.45, z: dl.pos.z, ry: dl.yaw, parent: GROUPS.ext });
    const br = new THREE.Mesh(bx(0.06, 0.06, 0.4), MAT.timberDark); br.position.copy(dl.pos).add(V3(0, 0.18, 0)); br.rotation.y = dl.yaw; br.translateZ(-0.18); GROUPS.ext.add(br);
    const l = warmLight(0xffa458, 3.2, 11); l.position.copy(dl.pos).add(V3(0, -0.22, 0));
    GROUPS.ext.add(l); EXT_LIGHTS.push({ light: l, base: 3.2, seed: dl.pos.x * 7, kind: 'lamp', id: dl.id });
  }
}

// garlic braids: instanced recoloured onion bulbs
async function buildGarlic() {
  const g = await loadGLB('assets/models/props/yellow_onion.glb');
  let mesh; g.scene.traverse(o => { if (o.isMesh && !mesh) mesh = o; });
  const m = mesh.material.clone();
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { float l = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
        vec3 garlic = vec3(0.93, 0.9, 0.84) * (0.55 + 0.7 * l);
        garlic = mix(garlic, garlic * vec3(0.92, 0.78, 0.9), smoothstep(0.35, 0.15, l) * 0.6);
        diffuseColor.rgb = garlic; }`);
  };
  m.customProgramCacheKey = () => 'garlic';
  const geo = mesh.geometry.clone();
  geo.applyMatrix4(mesh.matrixWorld);
  const inst = new THREE.InstancedMesh(geo, m, garlicMatrices.length);
  garlicMatrices.forEach((mm, i) => inst.setMatrixAt(i, mm));
  inst.castShadow = true; inst.receiveShadow = true;
  // braids cast into both exterior and the hall doorway area
  GROUPS.ext.add(inst);
  // straw cords
  const cords = [];
  for (let i = 0; i < garlicMatrices.length; i += 1) { if (i % 17) continue; }
  void cords;
}

// trees on the slopes (instanced fir / pine saplings, scaled up)
async function buildForest() {
  const src = [];
  for (const [file, node] of [['fir_sapling', 'fir_sapling_a'], ['fir_sapling', 'fir_sapling_c'], ['pine_sapling_small', null]]) {
    const g = await loadGLB(`assets/models/props/${file}.glb`);
    const root = node ? g.scene.getObjectByName(node) : g.scene;
    root.updateMatrixWorld(true);
    const parts = [];
    root.traverse(o => { if (o.isMesh) { const geo = o.geometry.clone(); const mw = o.matrixWorld.clone(); if (node) mw.premultiply(new THREE.Matrix4().makeTranslation(-root.position.x, 0, -root.position.z)); geo.applyMatrix4(mw); parts.push({ geo, mat: o.material }); } });
    // pine file contains several saplings; use the whole set's first mesh group
    src.push(parts);
  }
  const r = mulberry32(555);
  const spots = [];
  const tryAdd = (x, z, s) => { for (const c of houseColliders) if (x > c.x0 - 2 && x < c.x1 + 2 && z > c.z0 - 2 && z < c.z1 + 2) return; spots.push([x, z, s]); };
  for (let i = 0; i < 400 && spots.length < 130; i++) {
    const side = r() < 0.5 ? -1 : 1;
    const x = side * (19 + r() * 70), z = -70 + r() * 140;
    if (Math.abs(x) < 24 && z > -12 && z < 36) continue;
    tryAdd(x, z, 3.2 + r() * 4.5);
  }
  for (let i = 0; i < 40; i++) { const a = r() * Math.PI * 2, rad = 22 + r() * 18; tryAdd(Math.cos(a) * rad, 60 + Math.sin(a) * rad, 3 + r() * 4); }
  for (let i = 0; i < 30; i++) { const x = (r() < 0.5 ? -1 : 1) * (6 + r() * 10), z = -28 - r() * 40; tryAdd(x, z, 2.6 + r() * 3.5); }
  // window-view trees north of the inn
  for (const [x, z] of [[-14, 37], [-17.5, 40], [-11, 42], [-20, 35.5], [-15.5, 46]]) spots.push([x, z, 3.5 + r() * 2]);
  const perVariant = [[], [], []];
  spots.forEach((s, i) => perVariant[i % 3].push(s));
  perVariant.forEach((list, vi) => {
    for (const part of src[vi]) {
      const mat = part.mat.clone();
      addSnow(mat, 0.8, 0.45);
      const im = new THREE.InstancedMesh(part.geo, mat, list.length);
      list.forEach(([x, z, s], k) => {
        const m4 = new THREE.Matrix4().compose(V3(x, TL.groundY(x, z) - 0.05, z), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), r() * 6.28), V3(s, s * (0.9 + r() * 0.3), s));
        im.setMatrixAt(k, m4);
      });
      im.castShadow = true; im.receiveShadow = true;
      GROUPS.ext.add(im);
    }
  });
}
