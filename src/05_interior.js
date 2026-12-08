// ---------------------------------------------------------------------------
// Inn interior: hall (counter, fireplace, chandelier, stairs) and the room
// upstairs (fireplace, bed, candles, window, the mirror)
// ---------------------------------------------------------------------------
const INT_LIGHTS = []; // {light, base, seed, kind, group}
const FLAMES = [];     // flame cards {mesh, base, seed, scale, group, kind}
const FIRES = [];      // {pos, group, light, scale}
let mirror = null, mirrorFrame = null;

function wallWithHoles(batch, mat, x0, z0, x1, z1, y0, y1, holes, thick = 0.12) {
  // vertical wall from (x0,z0) to (x1,z1); holes: [along, yc, halfW, halfH, arch]
  const L = Math.hypot(x1 - x0, z1 - z0); const ang = Math.atan2(x1 - x0, z1 - z0);
  const s = wallShape(L, y0, y1, 0, holes.map(([a, yc, hw, hh, ar]) => [a - L / 2, yc, hw, hh, ar]));
  const g = extrudeWall(s, thick);
  // shape x → along wall; place with x axis along (x1-x0)
  const m = new THREE.Matrix4().compose(V3((x0 + x1) / 2, 0, (z0 + z1) / 2), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), ang - Math.PI / 2), V3(1, 1, 1));
  batch.add(mat, applyM(g, m));
}

function addFlameCard(group, pos, scale = 1, seed = 0, kind = 'candle') {
  const mesh = new THREE.Mesh(FLAME_GEO, flameMaterial(seed, kind));
  mesh.position.copy(pos); mesh.scale.setScalar(scale);
  mesh.renderOrder = 5; mesh.frustumCulled = false;
  group.add(mesh);
  FLAMES.push({ mesh, base: pos.clone(), seed, scale, group, kind });
  return mesh;
}

async function buildHall() {
  const I = TL.INN, Hh = I.hall, G = GROUPS.hall;
  const batch = new Batch(G);
  const y0 = I.floor, y1 = Hh.ceil;
  // floor
  const fl = new THREE.PlaneGeometry(Hh.x1 - Hh.x0, Hh.z1 - Hh.z0); fl.rotateX(-Math.PI / 2); boxProjectUV(fl, 1);
  batch.add(MAT.floor, place(fl, (Hh.x0 + Hh.x1) / 2, y0, (Hh.z0 + Hh.z1) / 2));
  // walls (inner faces), with door + window openings
  const winY = y0 + 0.95 + 0.65;
  wallWithHoles(batch, MAT.plasterIn, Hh.x1, Hh.z0, Hh.x1, Hh.z1, y0, y1 + 0.3,
    [[I.door.z - Hh.z0, y0 + I.door.h / 2, I.door.w / 2 + 0.04, I.door.h / 2, false], ...[18.6, 23.7, 26.3, 28.9].map(z => [z - Hh.z0, winY, 0.48, 0.66, false])]);
  wallWithHoles(batch, MAT.plasterIn, Hh.x0, Hh.z1, Hh.x0, Hh.z0, y0, y1 + 0.3, []);
  wallWithHoles(batch, MAT.plasterIn, Hh.x1, Hh.z1, Hh.x0, Hh.z1, y0, y1 + 0.3, [[-5.75 - (-8.625), winY, 0.46, 0.63, false], [-5.75 - (-13.625), winY, 0.46, 0.63, false]]);
  wallWithHoles(batch, MAT.plasterIn, Hh.x0, Hh.z0, Hh.x1, Hh.z0, y0, y1 + 0.3, [[-11.125 - Hh.x0, winY, 0.46, 0.63, false]]);
  // window glass (night outside) for the hall windows + reveals
  const nightGlass = new THREE.MeshStandardMaterial({ color: 0x0c1420, roughness: 0.05, metalness: 0.0, envMapIntensity: 0.6, emissive: 0x0a1426, emissiveIntensity: 0.4 });
  for (const z of [18.6, 23.7, 26.3, 28.9]) { const g = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 1.32), nightGlass); g.position.set(-5.52, winY, z); g.rotation.y = -Math.PI / 2; G.add(g); }
  // wainscot (planks, lower 1.05 m) along all walls except openings
  for (const [x0, z0, x1, z1] of [[Hh.x0 + 0.06, Hh.z0, Hh.x0 + 0.06, Hh.z1], [Hh.x0, Hh.z1 - 0.06, Hh.x1, Hh.z1 - 0.06], [Hh.x0, Hh.z0 + 0.06, Hh.x1, Hh.z0 + 0.06]]) {
    const L = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0);
    batch.add(MAT.planksWarm, place(bx(0.04, 1.05, L), (x0 + x1) / 2, y0 + 0.525, (z0 + z1) / 2, 0, ang, 0));
    batch.add(MAT.timber, place(bx(0.07, 0.07, L), (x0 + x1) / 2, y0 + 1.07, (z0 + z1) / 2, 0, ang, 0));
  }
  // ceiling boards + beams, with a stairwell opening above the stairs
  const S = I.stairs; const swZ0 = S.zBottom + 0.6, swZ1 = S.zBottom + S.n * S.run + 0.7;
  const ceil = (xa, xb, za, zb) => { const g = new THREE.PlaneGeometry(xb - xa, zb - za); g.rotateX(Math.PI / 2); boxProjectUV(g, 1); batch.add(MAT.roofUnder, place(g, (xa + xb) / 2, y1, (za + zb) / 2)); };
  ceil(Hh.x0, S.x0 - 0.05, Hh.z0, Hh.z1); ceil(S.x1 + 0.05, Hh.x1, Hh.z0, Hh.z1); ceil(S.x0 - 0.05, S.x1 + 0.05, Hh.z0, swZ0); ceil(S.x0 - 0.05, S.x1 + 0.05, swZ1, Hh.z1);
  for (let x = Hh.x0 + 0.9; x < Hh.x1; x += 1.55) {
    if (x > S.x0 - 0.2 && x < S.x1 + 0.2) continue;
    batch.add(MAT.timber, place(bx(0.24, 0.3, Hh.z1 - Hh.z0, { bevel: 0.02 }), x, y1 - 0.15, (Hh.z0 + Hh.z1) / 2));
  }
  batch.add(MAT.timber, place(bx(Hh.x1 - Hh.x0, 0.34, 0.3, { bevel: 0.02 }), (Hh.x0 + Hh.x1) / 2, y1 - 0.32, 25.0));
  // posts holding the main beam
  for (const x of [-14.0, -11.0]) batch.add(MAT.timber, place(bx(0.26, y1 - y0, 0.26, { bevel: 0.02 }), x, (y0 + y1) / 2, 25.0));
  // counter (runs along x) with top slab & foot rail
  const C = I.counter;
  batch.add(MAT.planksWarm, place(bx(C.x1 - C.x0, C.top - y0 - 0.06, C.z1 - C.z0, { bevel: 0.015 }), (C.x0 + C.x1) / 2, y0 + (C.top - y0 - 0.06) / 2, (C.z0 + C.z1) / 2));
  batch.add(MAT.timber, place(bx(C.x1 - C.x0 + 0.12, 0.07, C.z1 - C.z0 + 0.22, { bevel: 0.015 }), (C.x0 + C.x1) / 2, C.top - 0.035, (C.z0 + C.z1) / 2));
  batch.add(MAT.timberDark, place(bx(C.x1 - C.x0, 0.06, 0.06), (C.x0 + C.x1) / 2, y0 + 0.2, C.z0 - 0.15));
  // back shelf wall behind the innkeeper
  batch.add(MAT.planks, place(bx(3.0, 2.6, 0.08), -7.0, y0 + 1.3, 24.75));
  for (const yy of [1.2, 1.65, 2.1]) batch.add(MAT.timber, place(bx(2.8, 0.05, 0.3), -7.0, y0 + yy, 24.6));
  // stairs (13 steps, rising +z), stringers, balustrade
  for (let i = 0; i < S.n; i++) {
    const ty = y0 + (i + 1) * S.rise, tz = S.zBottom + i * S.run + S.run / 2;
    batch.add(MAT.stairs, place(bx(S.x1 - S.x0, 0.055, S.run + 0.04, { bevel: 0.01 }), (S.x0 + S.x1) / 2, ty - 0.028, tz));
    batch.add(MAT.stairs, place(bx(S.x1 - S.x0 - 0.04, S.rise, 0.03), (S.x0 + S.x1) / 2, ty - S.rise / 2 - 0.03, tz - S.run / 2 + 0.02));
  }
  const sl = Math.hypot(S.n * S.run, S.n * S.rise), sa = Math.atan2(S.n * S.rise, S.n * S.run);
  for (const x of [S.x0 - 0.04, S.x1 + 0.04]) {
    batch.add(MAT.timber, place(bx(0.07, 0.3, sl + 0.4), x, y0 + S.n * S.rise / 2, S.zBottom + S.n * S.run / 2, -sa, 0, 0));
  }
  for (let i = 0; i <= S.n; i += 2) batch.add(MAT.timber, place(bx(0.045, 0.95, 0.045), S.x0 - 0.04, y0 + i * S.rise + 0.5, S.zBottom + i * S.run));
  batch.add(MAT.timber, place(bx(0.08, 0.06, sl + 0.3), S.x0 - 0.04, y0 + S.n * S.rise / 2 + 0.98, S.zBottom + S.n * S.run / 2, -sa, 0, 0));
  // under-stair boarding
  batch.add(MAT.planks, place(bx(0.04, 1.6, 2.6), S.x1 + 0.06, y0 + 0.8, S.zBottom + 2.3));
  // hall fireplace on the west wall
  await buildFireplace(batch, G, V3(Hh.x0, y0, I.hallFireplace.z), 1, 'hall', y1);
  batch.flush();
  // props
  const P = async (n, o) => prop(n, { parent: G, ...o });
  for (const [x, z, ry] of [[-13.6, 20.0, 0.2], [-13.4, 27.8, -0.1], [-10.6, 29.2, 1.5]]) {
    await P('wooden_table_02', { x, y: y0, z, ry });
    for (const [dx, dz] of [[0.8, 0.5], [-0.8, -0.5], [0.7, -0.6], [-0.75, 0.55]]) await P('wooden_stool_01', { x: x + dx * Math.cos(ry) + dz * Math.sin(ry), y: y0, z: z + dz * Math.cos(ry) - dx * Math.sin(ry), ry: dx * 2 });
    const cs = await P('wooden_candlestick', { x: x + 0.15, y: y0 + 0.8, z: z - 0.05 });
    addFlameCard(G, V3(x + 0.15, y0 + 0.8 + 0.235, z - 0.05), 0.55, x * 3 + z, 'candle'); void cs;
  }
  await P('brass_goblets', { x: -13.4, y: y0 + 0.8, z: 27.6, ry: 1 });
  await P('jug_01', { x: -13.9, y: y0 + 0.8, z: 20.2 });
  await P('carved_wooden_plate', { x: -10.4, y: y0 + 0.8, z: 29.0 });
  await P('vintage_grandfather_clock_01', { x: -14.6, y: y0, z: Hh.z0 + 0.25, ry: 0 });
  await P('GothicCabinet_01', { x: -12.0, y: y0, z: Hh.z1 - 0.6, ry: Math.PI });
  await P('Rockingchair_01', { x: -15.2, y: y0 - 0.1, z: 24.6, ry: 2.3 });
  await P('wine_barrel_01', { x: -5.95 - 0.5, y: y0, z: 24.2, ry: 0.3 });
  await P('wooden_barrels_01', { x: -12.5, y: y0, z: 30.2, scale: 0.5, ry: 0.0 });
  await P('Barrel_01', { x: -9.8, y: y0, z: 30.9 });
  await P('wooden_display_shelves_01', { x: -8.3, y: y0, z: 24.45, ry: -Math.PI / 2, scale: 0.95 });
  await P('wine_bottles_01', { x: -7.0, y: y0 + 1.66, z: 24.6, scale: 0.95 });
  await P('wine_bottles_01', { x: -6.4, y: y0 + 2.11, z: 24.6, scale: 0.9 });
  await P('jug_01', { x: -7.6, y: y0 + 1.21, z: 24.6, ry: 1 });
  await P('metal_jug', { x: -6.2, y: y0 + 1.21, z: 24.6 });
  await P('hanging_picture_frame_01', { x: Hh.x0 + 0.04, y: 1.9, z: 27.6, ry: Math.PI / 2 });
  await P('hanging_picture_frame_01', { x: -9.6, y: 1.9, z: Hh.z1 - 0.04, ry: Math.PI });
  // counter items: oil lamp + goblets
  await P('vintage_oil_lamp', { x: -6.35, y: I.counter.top, z: 22.85, scale: 0.75 });
  addFlameCard(G, V3(-6.35, I.counter.top + 0.39, 22.85), 0.42, 9, 'candle');
  await P('brass_goblets', { x: -7.55, y: I.counter.top, z: 22.95, ry: 2.4, scale: 0.9 });
  // chandelier
  const ch = await P('lantern_chandelier_01', { x: -12.5, y: y1 - 0.02, z: 24.0 });
  void ch;
  // lights
  const chl = warmLight(0xffb26a, 7, 9); chl.position.set(-12.5, y1 - 0.65, 24.0); chl.castShadow = false; G.add(chl);
  INT_LIGHTS.push({ light: chl, base: 7, seed: 21, kind: 'chandelier', group: 'hall' });
  for (const [x, z] of [[-13.45, 19.95], [-10.45, 29.15]]) { const l = warmLight(0xffa456, 1.6, 5); l.position.set(x, y0 + 1.2, z); G.add(l); INT_LIGHTS.push({ light: l, base: 1.6, seed: x + z, kind: 'candle', group: 'hall' }); }
  const ol = warmLight(0xffb067, 2.2, 6); ol.position.set(-6.35, I.counter.top + 0.45, 22.85); G.add(ol); INT_LIGHTS.push({ light: ol, base: 2.2, seed: 5, kind: 'candle', group: 'hall' });
  // the key (iron key, procedural, textured)
  await buildKey(G);
}

// stone fireplace with fire; dir = +1 (fireplace on a wall facing +x)
async function buildFireplace(batch, G, wallPos, dir, tag, ceilY) {
  const fw = 2.3, fh = 1.65, fd = 0.75;
  const M = new THREE.Matrix4().compose(wallPos, new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), dir * Math.PI / 2), V3(1, 1, 1));
  // surround (extruded with arched opening)
  const s = wallShape(fw, 0, fh, 0, [[0, 0.52, 0.62, 0.52, true]]);
  const g = new THREE.ExtrudeGeometry(s, { depth: fd, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 }); boxProjectUV(g, 1);
  batch.add(MAT.stone, applyM(g, M));
  // firebox back + floor (dark stone), hearth slab, mantel beam, chimney breast
  batch.add(MAT.stone, applyM(place(bx(1.3, 1.05, 0.08), 0, 0.52, 0.06), M));
  batch.add(MAT.stone, applyM(place(bx(fw + 0.4, 0.08, 0.6, { bevel: 0.02 }), 0, 0.04, fd + 0.28), M));
  batch.add(MAT.timber, applyM(place(bx(fw + 0.35, 0.2, 0.36, { bevel: 0.02 }), 0, fh + 0.1, fd - 0.1), M));
  batch.add(MAT.stone, applyM(place(bx(fw - 0.3, ceilY - fh - 0.2, fd - 0.15), 0, fh + 0.2 + (ceilY - fh - 0.2) / 2, (fd - 0.15) / 2), M));
  // logs
  const logPos = applyMPoint(M, 0, 0.12, 0.38);
  for (const [dx, ry, rz] of [[-0.12, 0.25, 0.05], [0.14, -0.3, -0.05], [0.0, 1.55, 0.0]]) {
    const lp = applyMPoint(M, dx, 0.11 + (ry > 1 ? 0.12 : 0), 0.36);
    await prop('dead_tree_trunk', { x: lp.x, y: lp.y, z: lp.z, ry: dir * Math.PI / 2 + ry + Math.PI / 2, rz, scale: 0.2, parent: G });
  }
  // flames: several cards, plus ember particles (handled globally)
  const fire = { pos: logPos, group: tag, cards: [] };
  for (let i = 0; i < 5; i++) {
    const p = applyMPoint(M, -0.33 + i * 0.165, 0.2, 0.36 + (i % 2) * 0.06);
    fire.cards.push(addFlameCard(G, p, 1.35 + (i % 3) * 0.25, 100 + i * 7 + (tag === 'room' ? 50 : 0), 'fire'));
  }
  const l = warmLight(0xff8a3a, 22, 11, 1.6); l.position.copy(applyMPoint(M, 0, 0.75, 0.95));
  l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.bias = -0.002; l.shadow.radius = 4; l.shadow.camera.near = 0.15;
  G.add(l); fire.light = l;
  INT_LIGHTS.push({ light: l, base: 22, seed: tag === 'room' ? 61 : 31, kind: 'fire', group: tag });
  FIRES.push(fire);
  // mantel deco
  return M;
}

// procedural iron key (lathe shaft + bow ring + bit), brass-textured from the brass pot maps
const KEY = {};
async function buildKey(G) {
  const g = await loadGLB('assets/models/props/brass_candleholders.glb');
  let met; g.scene.traverse(o => { if (o.isMesh && !met) met = Array.isArray(o.material) ? o.material[0] : o.material; });
  const m = met.clone(); m.color = new THREE.Color(0x8a7a66); m.roughness = 0.6;
  const key = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.085, 10), m); shaft.rotation.z = Math.PI / 2; shaft.position.x = 0.02; key.add(shaft);
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.005, 8, 18), m); bow.rotation.x = Math.PI / 2; bow.position.x = -0.04; key.add(bow);
  const bit = new THREE.Mesh(bx(0.018, 0.004, 0.02), m); bit.position.set(0.055, 0, 0.01); key.add(bit);
  const bit2 = new THREE.Mesh(bx(0.006, 0.004, 0.012), m); bit2.position.set(0.048, 0, 0.022); key.add(bit2);
  key.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  key.scale.setScalar(1.6);
  G.add(key);
  KEY.obj = key;
}

async function buildRoom() {
  const I = TL.INN, R = I.room, G = GROUPS.room;
  const batch = new Batch(G);
  const y0 = R.floor, y1 = R.ceil;
  const fl = new THREE.PlaneGeometry(R.x1 - R.x0, R.z1 - R.z0); fl.rotateX(-Math.PI / 2); boxProjectUV(fl, 1);
  batch.add(MAT.floor, place(fl, (R.x0 + R.x1) / 2, y0, (R.z0 + R.z1) / 2));
  // landing floor (top of the stairs) + stair opening surround
  batch.add(MAT.floor, place(bx(2.4, 0.08, 1.2), -8.85, y0 - 0.04, 25.4));
  for (const x of [-10.1, -7.6]) batch.add(MAT.plasterIn, place(bx(0.12, y1 - y0, 1.4), x, (y0 + y1) / 2, 25.35));
  batch.add(MAT.timber, place(bx(1.3, 0.08, 0.08), -8.85, y0 + 0.95, 24.8));
  // walls
  const W = I.window; const winYC = y0 + W.sill + W.h / 2;
  wallWithHoles(batch, MAT.plasterIn, R.x0, R.z0, R.x1, R.z0, y0, y1, [[R.doorX - R.x0, y0 + 1.07, 0.52, 1.07, false]]);
  wallWithHoles(batch, MAT.plasterIn, R.x1, R.z1, R.x0, R.z1, y0, y1, [[R.x1 - W.x, winYC, W.w / 2 + 0.01, W.h / 2 + 0.01, false]]);
  wallWithHoles(batch, MAT.plasterIn, R.x0, R.z1, R.x0, R.z0, y0, y1, []);
  wallWithHoles(batch, MAT.plasterIn, R.x1, R.z0, R.x1, R.z1, y0, y1, []);
  // ceiling + beams
  { const g = new THREE.PlaneGeometry(R.x1 - R.x0, R.z1 - R.z0); g.rotateX(Math.PI / 2); boxProjectUV(g, 1); batch.add(MAT.roofUnder, place(g, (R.x0 + R.x1) / 2, y1, (R.z0 + R.z1) / 2)); }
  for (let x = R.x0 + 0.8; x < R.x1; x += 1.6) batch.add(MAT.timber, place(bx(0.22, 0.26, R.z1 - R.z0, { bevel: 0.02 }), x, y1 - 0.13, (R.z0 + R.z1) / 2));
  // wainscot
  for (const [x0, z0, x1, z1] of [[R.x0 + 0.06, R.z0, R.x0 + 0.06, R.z1], [R.x1 - 0.06, R.z0, R.x1 - 0.06, R.z1]]) {
    const L = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0);
    batch.add(MAT.planksWarm, place(bx(0.04, 0.95, L), (x0 + x1) / 2, y0 + 0.475, (z0 + z1) / 2, 0, ang, 0));
    batch.add(MAT.timber, place(bx(0.07, 0.07, L), (x0 + x1) / 2, y0 + 0.97, (z0 + z1) / 2, 0, ang, 0));
  }
  // window: frame, sill, panes (glass shows the night outside)
  const wM = new THREE.Matrix4().compose(V3(W.x, 0, R.z1 - 0.01), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), Math.PI), V3(1, 1, 1));
  for (const [g, x, y, z] of [[bx(W.w + 0.16, 0.08, 0.16), 0, y0 + W.sill + W.h + 0.04, 0.02], [bx(W.w + 0.3, 0.07, 0.3, { bevel: 0.015 }), 0, y0 + W.sill - 0.035, 0.08], [bx(0.08, W.h, 0.16), -W.w / 2 - 0.04, winYC, 0.02], [bx(0.08, W.h, 0.16), W.w / 2 + 0.04, winYC, 0.02], [bx(0.04, W.h, 0.04), 0, winYC, -0.2], [bx(W.w, 0.04, 0.04), 0, y0 + W.sill + W.h * 0.6, -0.2]])
    batch.add(MAT.timber, applyM(place(g, x, y, z), wM));
  const pane = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.04, metalness: 0, transmission: 0, transparent: true, opacity: 0.12, envMapIntensity: 0.5, depthWrite: false });
  const pm = new THREE.Mesh(new THREE.PlaneGeometry(W.w, W.h), pane); pm.position.set(W.x, winYC, R.z1 + 0.18); pm.rotation.y = Math.PI; G.add(pm);
  // curtains (fabric) either side of the window
  for (const s of [-1, 1]) {
    const cg = new THREE.PlaneGeometry(0.42, 1.9, 6, 1); const p = cg.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 22) * 0.025); cg.computeVertexNormals(); boxProjectUV(cg, 1);
    const c = new THREE.Mesh(cg, MAT.fabricRed); c.position.set(W.x + s * (W.w / 2 + 0.26), y0 + W.sill + W.h / 2 + 0.1, R.z1 - 0.1); c.rotation.y = Math.PI; c.castShadow = true; G.add(c);
  }
  // room fireplace on the west wall
  const FM = await buildFireplace(batch, G, V3(R.x0, y0, I.fireplace.z), 1, 'room', y1);
  batch.flush();
  // furniture
  const P = async (n, o) => prop(n, { parent: G, ...o });
  await P('GothicBed_01', { x: -12.0, y: y0, z: R.z0 + 1.05, ry: 0 });
  await P('painted_wooden_nightstand', { x: -13.15, y: y0, z: R.z0 + 0.32 });
  await P('wooden_candlestick', { x: -13.1, y: y0 + 0.616, z: R.z0 + 0.3 });
  addFlameCard(G, V3(-13.1, y0 + 0.616 + 0.235, R.z0 + 0.3), 0.55, 71, 'candle');
  await P('GothicCommode_01', { x: -9.35, y: y0, z: R.z1 - 0.32, ry: Math.PI });
  // brass candleholders on the commode (their candles carry flame meshes of their own; we add flame cards above)
  const chs = await P('brass_candleholders', { x: -9.35, y: y0 + 1.212, z: R.z1 - 0.3, ry: Math.PI, scale: 0.85 });
  chs.traverse(o => { if (o.isMesh) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(mm => { if (/flame/.test(mm.name)) { mm.visible = false; } }); } });
  chs.updateMatrixWorld(true);
  {
    const bb = new THREE.Box3().setFromObject(chs); void bb;
    for (const dx of [-0.34, 0.0, 0.34]) addFlameCard(G, V3(-9.35 - dx, y0 + 1.212 + 0.0, R.z1 - 0.3), 0.6, 80 + dx * 10, 'candle').userData.findTop = true;
  }
  await P('mantel_clock_01', { x: R.x0 + 0.42, y: y0 + 1.86, z: I.fireplace.z + 0.6, ry: Math.PI / 2 });
  await P('wooden_candlestick', { x: R.x0 + 0.4, y: y0 + 1.86, z: I.fireplace.z - 0.7 });
  addFlameCard(G, V3(R.x0 + 0.4, y0 + 1.86 + 0.235, I.fireplace.z - 0.7), 0.55, 91, 'candle');
  await P('Rockingchair_01', { x: -14.6, y: y0 - 0.1, z: 30.2, ry: 2.6 });
  await P('wooden_bucket_01', { x: R.x0 + 0.5, y: y0, z: I.fireplace.z + 1.6 });
  await P('hanging_picture_frame_01', { x: R.x1 - 0.03, y: y0 + 1.75, z: 28.4, ry: -Math.PI / 2 });
  await P('wicker_basket_01', { x: -10.6, y: y0, z: 29.6, ry: 0.4 });
  void FM;
  // lights: commode candles, nightstand candle, mantel candle
  for (const [x, y, z, s] of [[-9.35, y0 + 1.55, R.z1 - 0.45, 81], [-13.1, y0 + 0.95, R.z0 + 0.38, 72], [R.x0 + 0.5, y0 + 2.2, I.fireplace.z - 0.7, 92]]) {
    const l = warmLight(0xffa456, 2.0, 7); l.position.set(x, y, z); G.add(l); INT_LIGHTS.push({ light: l, base: 2.0, seed: s, kind: 'candle', group: 'room' });
  }
  // cold moonlight through the window (+ visible shaft card)
  const moon = new THREE.SpotLight(0x8fb0ff, 6, 12, 0.5, 0.6, 1.2); moon.position.set(W.x - 0.8, y0 + 4.2, R.z1 + 3.5); moon.target.position.set(W.x + 0.3, y0, R.z1 - 2.6);
  G.add(moon); G.add(moon.target); INT_LIGHTS.push({ light: moon, base: 6, seed: 0, kind: 'moon', group: 'room' });
  // the mirror
  await buildMirror(G);
  // the window view: snowy ground + firs outside (cheap, room only)
  const view = new THREE.Group(); G.add(view);
  const vg = new THREE.PlaneGeometry(40, 30, 20, 15); vg.rotateX(-Math.PI / 2); const vp = vg.attributes.position;
  for (let i = 0; i < vp.count; i++) vp.setY(i, TL.groundY(vp.getX(i) - 13, vp.getZ(i) + 47));
  vg.computeVertexNormals(); boxProjectUV(vg, 1);
  const vgm = new THREE.Mesh(vg, MAT.snow); vgm.position.set(-13, 0, 47); vgm.receiveShadow = true; view.add(vgm);
  for (const [x, z, s] of [[-14.5, 37.5, 4.2], [-17.5, 40.5, 5.0], [-11.0, 42.5, 4.4], [-20.5, 36.0, 3.6], [-15.5, 46.5, 5.4], [-9.5, 39.5, 3.4]]) {
    await prop('fir_sapling', { node: 'fir_sapling_a', x, y: TL.groundY(x, z), z, scale: s, parent: view });
  }
}

async function buildMirror(G) {
  const I = TL.INN, R = I.room, Mi = I.mirror;
  const frame = await prop('ornate_mirror_01', { parent: G, scale: Mi.scale, cast: true });
  frame.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(frame); const sz = bb.getSize(V3());
  // stand the mirror on the floor (with two feet), flush against the north wall, facing -z
  frame.rotation.y = Math.PI;
  frame.position.set(Mi.x, R.floor + 0.14 - bb.min.y, Mi.z);
  frame.updateMatrixWorld(true);
  mirrorFrame = frame;
  const fb = new THREE.Box3().setFromObject(frame);
  MIRROR_INFO.frameBox = fb;
  // feet
  for (const s of [-1, 1]) { const f = new THREE.Mesh(bx(0.16, 0.14, 0.2, { bevel: 0.02 }), MAT.timberDark); f.position.set(Mi.x + s * sz.x * 0.36, R.floor + 0.07, Mi.z - 0.08); f.castShadow = true; G.add(f); }
  // reflector glass: arched shape filling the frame's opening
  const gw = sz.x * MIRROR_INFO.glassW, gh = sz.y * MIRROR_INFO.glassH;
  const sh = new THREE.Shape(); const rr = gw / 2;
  sh.moveTo(-gw / 2, -gh / 2); sh.lineTo(gw / 2, -gh / 2); sh.lineTo(gw / 2, gh / 2 - rr); sh.absarc(0, gh / 2 - rr, rr, 0, Math.PI, false); sh.lineTo(-gw / 2, -gh / 2);
  const geo = new THREE.ShapeGeometry(sh, 24);
  const smudge = loadTex('assets/textures/white_rough_plaster/white_rough_plaster_arm_2k.jpg');
  const shader = {
    name: 'AgedMirror',
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, smudge: { value: smudge } },
    vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec2 vLocal;
      void main(){ vUv = textureMatrix * vec4(position, 1.0); vLocal = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform sampler2D smudge; varying vec4 vUv; varying vec2 vLocal;
      void main(){
        vec3 base = texture2DProj(tDiffuse, vUv).rgb;
        float s = texture2D(smudge, vLocal * 0.35 + 0.2).g;
        float edge = smoothstep(0.25, 0.65, length(vLocal * vec2(1.6, 0.9)));
        vec3 col = base * vec3(0.84, 0.86, 0.88) * (1.0 - 0.18 * edge * s) + vec3(0.004, 0.005, 0.007) * s;
        gl_FragColor = vec4(col, 1.0);
      }`,
  };
  const ref = new Reflector(geo, { textureWidth: QUALITY === 'low' ? 512 : 900, textureHeight: QUALITY === 'low' ? 768 : 1350, clipBias: 0.003, multisample: 4, shader });
  ref.position.set(Mi.x, fb.min.y + (fb.max.y - fb.min.y) * MIRROR_INFO.glassCY, Mi.z - 0.012 - MIRROR_INFO.glassDZ);
  ref.rotation.y = Math.PI;
  ref.camera.layers.set(0); // the mirror never sees layer 1 (the player's hand, arm and body)
  // the ornate frame's own opaque glass/back must not occlude its reflection
  const obr = ref.onBeforeRender;
  ref.onBeforeRender = function (...a) { frame.visible = false; obr.apply(this, a); frame.visible = true; };
  G.add(ref);
  mirror = ref;
}
const MIRROR_INFO = { glassW: 0.895, glassH: 0.91, glassCY: 0.492, glassDZ: 0.068 }; // reflector sits just in front of the prop's own (opaque) glass
