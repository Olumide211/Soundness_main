// ---------------------------------------------------------------------------
// Village: Saxon gable houses, windows (lit glass), shutters, doors, chimneys,
// roofs with snow caps, garlic braids, snowbanks
// ---------------------------------------------------------------------------
const MAT = {};
// lower the contrast of an albedo map (keeps the texture, tames big dark blotches up close)
function softenMap(mat, amount) {
  const src = mat.map;
  track(new Promise((resolve) => {
    const go = () => {
      const img = src.image; const w = Math.min(1024, img.width), h = Math.min(1024, img.height);
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0, w, h); const d = x.getImageData(0, 0, w, h); const p = d.data;
      let m = [0, 0, 0]; for (let i = 0; i < p.length; i += 4) { m[0] += p[i]; m[1] += p[i + 1]; m[2] += p[i + 2]; }
      const n = p.length / 4; m = m.map(v => v / n);
      for (let i = 0; i < p.length; i += 4) for (let k = 0; k < 3; k++) p[i + k] = p[i + k] + (m[k] * 1.04 - p[i + k]) * amount;
      x.putImageData(d, 0, 0);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.copy(src.repeat); t.offset.copy(src.offset); t.anisotropy = MAX_ANISO;
      mat.map = t; mat.needsUpdate = true; resolve();
    };
    const wait = () => { if (src.image && src.image.width) go(); else setTimeout(wait, 50); };
    wait();
  }));
}
function buildMaterials() {
  MAT.plaster = {
    yellow: pbr('yellow_plaster_02', { tile: 2.4, snow: 1, snowThresh: 0.62 }),
    red: pbr('red_plaster_weathered', { tile: 2.4, snow: 1, snowThresh: 0.62, color: 0xd8b0a6 }),
    blue: pbr('blue_plaster_weathered', { tile: 2.4, snow: 1, snowThresh: 0.62 }),
    white: pbr('white_rough_plaster', { tile: 3.2, snow: 1, snowThresh: 0.62, color: 0xf2efe8 }),
  };
  MAT.stone = pbr('stone_wall', { tile: 1.8, snow: 1, snowThresh: 0.6 });
  MAT.timber = pbr('medieval_wood', { tile: 1.4, snow: 1, snowThresh: 0.6, color: 0xc8b8a8 });
  MAT.timberDark = pbr('medieval_wood', { tile: 1.4, snow: 1, snowThresh: 0.6, color: 0x8a7a6c });
  MAT.planks = pbr('weathered_planks', { tile: 1.6, snow: 1, snowThresh: 0.58 });
  MAT.planksWarm = pbr('weathered_planks', { tile: 1.6, snow: 1, snowThresh: 0.58, color: 0xd9b48c });
  MAT.roof = pbr('clay_roof_tiles_02', { tile: 2.2, snow: 0.0, normalScale: 1.3 });
  MAT.roofUnder = pbr('medieval_wood', { tile: 1.2, color: 0x9a8574 });
  MAT.snow = pbr('snow_02', { tile: 2.0, color: 0xf4f7ff, normalScale: 0.9 });
  MAT.shutter = [0x9db58f, 0xd29a86, 0x93a9c4, 0xe0c8a0, 0xb5c7b0].map(c => pbr('wood_shutter', { tile: 1, color: c, snow: 1, snowThresh: 0.7 }));
  MAT.door = pbr('weathered_planks', { tile: 1.1, color: 0xb48e6c });
  MAT.slate = pbr('castle_wall_slates', { tile: 2.6, snow: 1, snowThresh: 0.6 });
  MAT.spire = pbr('roof_slates_02', { tile: 1.8, snow: 0.0, normalScale: 1.2 });
  MAT.fabricRed = pbr('fabric_pattern_07', { tile: 0.9, snow: 1, snowThresh: 0.55, side: THREE.DoubleSide });
  {
    const ts = texSet('fabric_pattern_07'); const g = loadTex('assets/textures/fabric_pattern_07/fabric_pattern_07_col_03_1k.jpg', true);
    MAT.fabricGreen = pbr('fabric_pattern_07', { tile: 0.9, snow: 1, snowThresh: 0.55, side: THREE.DoubleSide });
    MAT.fabricGreen.map = scaled(g, 1 / 0.9); void ts;
  }
  MAT.wool = pbr('wool_boucle', { tile: 0.5 });
  MAT.floor = pbr('old_wood_floor', { tile: 2.2 });
  MAT.stairs = pbr('stair_planks', { tile: 1.2 });
  MAT.plasterIn = pbr('white_rough_plaster', { tile: 3.5, color: 0xe2d8cc, normalScale: 0.35 });
  MAT.plasterIn.aoMapIntensity = 0.35;
  softenMap(MAT.plasterIn, 0.78);
  MAT.rock = pbr('rock_face', { tile: 3, snow: 1, snowThresh: 0.55 });
}

// ---------- window glass (one merged mesh; per-window attributes) ----------
// aWin: x = lit (0/1), y = time it goes dark (shutter slam), z = seed
const glassGeos = [];
function glassMaterial() {
  const tex = canvasTex(256, 256, (c, w, h) => {
    // warm interior card: curtains + soft glow + pane muntins
    const g = c.createRadialGradient(w * 0.5, h * 0.55, 10, w * 0.5, h * 0.5, w * 0.7);
    g.addColorStop(0, '#ffd9a0'); g.addColorStop(0.6, '#e8a060'); g.addColorStop(1, '#6a3a20');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(120,40,30,0.55)'; c.fillRect(0, 0, w * 0.2, h); c.fillRect(w * 0.8, 0, w * 0.2, h);
    c.fillStyle = 'rgba(60,30,20,0.35)'; for (let i = 0; i < 6; i++) c.fillRect(w * 0.02 + i * 7, 0, 2, h);
  });
  const m = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffb070, emissiveIntensity: 1, roughness: 0.08, metalness: 0.0, color: 0x223040, envMapIntensity: 1.6 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aWin; varying vec3 vWin;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWin = aWin;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWin; uniform float uTime;\n' + NOISE_GLSL)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float on = vWin.x * (1.0 - smoothstep(vWin.y, vWin.y + 0.18, uTime));
        float fl = 0.82 + 0.18 * nrNoise(vec2(uTime * 7.0 + vWin.z, vWin.z));
        totalEmissiveRadiance *= on * fl * 2.4;`);
  };
  m.customProgramCacheKey = () => 'winglass';
  return m;
}
function addGlass(geo, lit, darkT, seed) {
  const n = geo.attributes.position.count; const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = lit; a[i * 3 + 1] = darkT; a[i * 3 + 2] = seed; }
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.setAttribute('aWin', new THREE.BufferAttribute(a.slice(0, g.attributes.position.count * 3), 3));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'aWin'].includes(k)) g.deleteAttribute(k);
  glassGeos.push(g);
}

// dynamic shutters (the slam wave) + mother's door
const DYN = { shutters: [], doors: [], smoke: [], garlic: [], doorLamps: [], windowLights: [] };

// garlic braid bulb transforms (filled per door, instanced later)
const garlicMatrices = [];
function addGarlicBraid(m4base, len = 0.75) {
  // m4base: world matrix of the braid's hanging point (y down along braid)
  const r = mulberry32(garlicMatrices.length + 77);
  const n = Math.round(len / 0.052);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const side = (i % 2 ? 1 : -1);
    const local = new THREE.Matrix4().compose(
      V3(side * 0.028 * (1 - t * 0.3) + (r() - 0.5) * 0.01, -i * 0.052 - 0.04, (r() - 0.5) * 0.02 + (i % 3 - 1) * 0.012),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI + (r() - 0.5) * 0.6, r() * 6.28, side * 0.5 + (r() - 0.5) * 0.4)),
      V3(1, 1, 1).multiplyScalar(0.72 + r() * 0.2 - t * 0.12));
    garlicMatrices.push(new THREE.Matrix4().multiplyMatrices(m4base, local));
  }
  // top cluster
  for (let k = 0; k < 4; k++) {
    const local = new THREE.Matrix4().compose(V3((r() - 0.5) * 0.08, 0.02 * k, (r() - 0.5) * 0.05), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, r() * 6, 0.3)), V3(0.8, 0.8, 0.8));
    garlicMatrices.push(new THREE.Matrix4().multiplyMatrices(m4base, local));
  }
}

function wallShape(w, h0, h1, rise, holes) {
  // openings that reach the wall's bottom edge (doors) are cut as notches in the outline:
  // a hole touching/crossing the contour is dropped by the triangulator and the wall stays solid
  const notches = holes.filter(([cx, cy, hw, hh]) => cy - hh <= h0 + 1e-3).sort((a, b) => a[0] - b[0]);
  const inner = holes.filter(hl => !notches.includes(hl));
  const s = new THREE.Shape();
  s.moveTo(-w / 2, h0);
  for (const [cx, cy, hw, hh, arch] of notches) {
    const top = cy + hh;
    s.lineTo(cx - hw, h0); s.lineTo(cx - hw, top - (arch ? hw : 0));
    if (arch) s.absarc(cx, top - hw, hw, Math.PI, 0, true); else s.lineTo(cx + hw, top);
    s.lineTo(cx + hw, h0);
  }
  s.lineTo(w / 2, h0); s.lineTo(w / 2, h1);
  if (rise > 0) s.lineTo(0, h1 + rise);
  s.lineTo(-w / 2, h1); s.lineTo(-w / 2, h0);
  for (const [cx, cy, hw, hh, arch] of inner) {
    const p = new THREE.Path();
    p.moveTo(cx - hw, cy - hh); p.lineTo(cx + hw, cy - hh); p.lineTo(cx + hw, cy + hh - (arch ? hw : 0));
    if (arch) p.absarc(cx, cy + hh - hw, hw, 0, Math.PI, false);
    p.lineTo(cx - hw, cy + hh); p.lineTo(cx - hw, cy - hh);
    s.holes.push(p);
  }
  return s;
}
function extrudeWall(shape, depth) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -depth);
  return boxProjectUV(g, 1);
}

// window details in a wall-local frame (x along wall, y up, +z outward, wall outer face at z=0)
function windowParts(batch, M, win, { lit, darkT, seed, shutterMat, wave = null, closedStatic = false, wallDepth = 0.32 }) {
  const { w, h } = win; const cx = win.lx, by = win.y; const cy = by + h / 2;
  const fr = 0.085;
  // frame
  const T = MAT.timber;
  const parts = [
    [bx(w + fr * 2, fr, 0.14), cx, by + h + fr / 2, -0.02], [bx(w + fr * 2, fr, 0.14), cx, by - fr / 2, -0.02],
    [bx(fr, h, 0.14), cx - w / 2 - fr / 2, cy, -0.02], [bx(fr, h, 0.14), cx + w / 2 + fr / 2, cy, -0.02],
  ];
  for (const [g, x, y, z] of parts) batch.add(T, applyM(place(g, x, y, z), M));
  // reveal (inner jamb, plaster) — wall thickness lining
  const rv = MAT.timberDark;
  batch.add(rv, applyM(place(bx(w, 0.03, wallDepth), cx, by + 0.015, -wallDepth / 2), M));
  batch.add(rv, applyM(place(bx(w, 0.03, wallDepth), cx, by + h - 0.015, -wallDepth / 2), M));
  // sill (stone, protruding — catches snow)
  batch.add(MAT.stone, applyM(place(bx(w + 0.3, 0.07, 0.24, { bevel: 0.015 }), cx, by - fr - 0.035, 0.06), M));
  // glass, recessed
  const gl = new THREE.PlaneGeometry(w, h); boxProjectUV(gl, 1);
  const uv = gl.attributes.uv; uv.setXY(0, 0, 1); uv.setXY(1, 1, 1); uv.setXY(2, 0, 0); uv.setXY(3, 1, 0);
  addGlass(applyM(place(gl, cx, cy, -0.16), M), lit ? 1 : 0, darkT, seed);
  // muntins
  batch.add(T, applyM(place(bx(0.045, h, 0.04), cx, cy, -0.14), M));
  batch.add(T, applyM(place(bx(w, 0.045, 0.04), cx, by + h * 0.62, -0.14), M));
  // shutters: two leaves hinged at outer frame edges
  const lw = w / 2 + fr * 0.6, lh = h + fr * 1.2;
  for (const side of [-1, 1]) {
    const leaf = bx(lw, lh, 0.045);
    // leaf UVs 0..1 (whole shutter texture across the leaf)
    { const p = leaf.attributes.position, u = leaf.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, (p.getX(i) / lw + 0.5) * 0.5, p.getY(i) / lh * 0.6); }
    leaf.translate(-side * lw / 2, 0, 0.0225); // hinge at local x=0
    const hingeX = cx + side * (w / 2 + fr);
    if (wave) {
      const pivot = new THREE.Group();
      const mesh = new THREE.Mesh(leaf, shutterMat); mesh.castShadow = true; mesh.receiveShadow = true;
      pivot.add(mesh);
      const hm = new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().makeTranslation(hingeX, cy, 0.035));
      pivot.matrixAutoUpdate = false;
      DYN.shutters.push({ pivot, base: hm, side, t: wave.t, sill: applyMPoint(M, cx, by - fr, 0.15), lit });
      GROUPS.ext.add(pivot);
    } else {
      const ang = closedStatic ? 0 : side * (Math.PI * 0.94);
      const g = leaf.clone().applyMatrix4(new THREE.Matrix4().makeRotationY(ang));
      batch.add(shutterMat, applyM(place(g, hingeX, cy, 0.035), M));
    }
  }
}
function applyMPoint(M, x, y, z) { return V3(x, y, z).applyMatrix4(M); }

// house world matrix: origin at facade centre at base height, +Z outward
function houseMatrix(hh, baseY) {
  const yaw = Math.atan2(hh.nx, hh.nz);
  return new THREE.Matrix4().compose(V3(hh.fx, baseY, hh.fz), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), yaw), V3(1, 1, 1));
}

const houseColliders = [];
function buildHouse(batch, hh) {
  const r = mulberry32(hh.seed * 31 + 5);
  const base = TL.houseBase(hh);
  const M = houseMatrix(hh, base.top);
  const { w, d, h } = hh;
  const pitch = (52 + r() * 6) * DEG;
  const rise = (w / 2) * Math.tan(pitch);
  const plaster = MAT.plaster[hh.plaster];
  const shutterMat = MAT.shutter[Math.floor(r() * MAT.shutter.length)];
  const wins = TL.houseWindows(hh);
  const waveMap = new Map(TL.SHUTTER_WAVE.filter(s => s.house === hh.id).map(s => [s.idx, s]));
  // collider (world AABB of footprint)
  { const pts = [[-w / 2, 0], [w / 2, 0], [-w / 2, -d], [w / 2, -d]].map(([x, z]) => applyMPoint(M, x, 0, z));
    houseColliders.push({ x0: Math.min(...pts.map(p => p.x)) - 0.25, x1: Math.max(...pts.map(p => p.x)) + 0.25, z0: Math.min(...pts.map(p => p.z)) - 0.25, z1: Math.max(...pts.map(p => p.z)) + 0.25 }); }
  // plinth
  const pb = base.bottom - base.top;
  batch.add(MAT.stone, applyM(place(bx(w + 0.16, 0.6 - pb, d + 0.16, { bevel: 0.03 }), 0, (0.6 + pb) / 2, -d / 2), M));
  // door on the front facade
  const doorU = 0;
  const doorW = 1.08, doorH = 2.15;
  const frontWins = wins.filter(x => x.face === 'front');
  // shift ground-floor windows away from the door
  const holes = [];
  for (const wi of frontWins) { wi.lx = -wi.u; holes.push([wi.lx, wi.y + wi.h / 2, wi.w / 2 + 0.01, wi.h / 2 + 0.01, false]); }
  holes.push([doorU, 0.6 + doorH / 2, doorW / 2, doorH / 2, true]);
  // front gable wall
  const front = extrudeWall(wallShape(w, 0.5, h, rise, holes), 0.32);
  batch.add(plaster, applyM(front, M));
  // back wall
  const back = extrudeWall(wallShape(w, 0.5, h, rise, []), 0.32);
  batch.add(plaster, applyM(place(back, 0, 0, -d + 0.32), M));
  // side walls with windows
  for (const side of [-1, 1]) {
    const sw = wins.filter(x => x.face === (side > 0 ? 'left' : 'right'));
    const sh = [];
    for (const wi of sw) { wi.lx = side > 0 ? (wi.d - d / 2) : (d / 2 - wi.d); sh.push([wi.lx, wi.y + wi.h / 2, wi.w / 2 + 0.01, wi.h / 2 + 0.01, false]); }
    const wall = extrudeWall(wallShape(d - 0.64, 0.5, h, 0, sh), 0.32);
    // wall local frame: x along wall, +z outward (towards ±X of the house)
    const SM = new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().compose(V3(side * w / 2, 0, -d / 2), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), side * Math.PI / 2), V3(1, 1, 1)));
    batch.add(plaster, applyM(wall, SM));
    for (const wi of sw) {
      const wave = waveMap.get(wins.indexOf(wi));
      windowParts(batch, SM, wi, { lit: wi.lit, darkT: wave ? wave.t + 0.05 : (wi.lit ? 999 : -1), seed: wi.seed % 997, shutterMat, wave, closedStatic: !wi.lit && r() < 0.6 });
    }
    // eave cornice
    batch.add(MAT.timber, applyM(place(bx(d + 0.1, 0.16, 0.22), 0, h - 0.08, 0.06), SM));
    // snowbank against the wall
    const bank = new THREE.CapsuleGeometry(0.32, d * 0.75, 4, 10); bank.rotateZ(Math.PI / 2); bank.scale(1, 0.55, 1.0);
    boxProjectUV(bank, 1);
    const gy = TL.groundY(...(() => { const p = applyMPoint(SM, 0, 0, 0.4); return [p.x, p.z]; })()) - base.top;
    batch.add(MAT.snow, applyM(place(bank, 0, gy + 0.05, 0.28), SM));
  }
  for (const wi of frontWins) {
    const wave = waveMap.get(wins.indexOf(wi));
    windowParts(batch, M, wi, { lit: wi.lit, darkT: wave ? wave.t + 0.05 : (wi.lit ? 999 : -1), seed: wi.seed % 997, shutterMat, wave, closedStatic: !wi.lit && r() < 0.5 });
  }
  // floor-line timber beam across facade + gable tie beam
  batch.add(MAT.timber, applyM(place(bx(w + 0.06, 0.2, 0.12), 0, h * 0.5 + 0.12, 0.04), M));
  batch.add(MAT.timber, applyM(place(bx(w + 0.06, 0.22, 0.14), 0, h + 0.02, 0.05), M));
  const plankGable = r() < 0.5;
  if (plankGable) {
    // vertical board cladding in the gable triangle (Transylvanian style)
    const tri = new THREE.Shape(); tri.moveTo(-w / 2 + 0.05, h + 0.12); tri.lineTo(w / 2 - 0.05, h + 0.12); tri.lineTo(0, h + rise - 0.05); tri.lineTo(-w / 2 + 0.05, h + 0.12);
    const hp = new THREE.Path(); const aw = 0.34, ay = h + 1.5 + 0.45; hp.moveTo(-aw, ay - 0.46); hp.lineTo(aw, ay - 0.46); hp.lineTo(aw, ay + 0.46); hp.lineTo(-aw, ay + 0.46); tri.holes.push(hp);
    const g = new THREE.ExtrudeGeometry(tri, { depth: 0.05, bevelEnabled: false }); boxProjectUV(g, 1);
    batch.add(MAT.planks, applyM(place(g, 0, 0, 0.0), M));
  } else {
    // half-timber studs in the gable
    for (const u of [-w * 0.25, w * 0.25]) {
      const hh2 = rise * (1 - Math.abs(u) / (w / 2)) - 0.2;
      batch.add(MAT.timber, applyM(place(bx(0.14, hh2, 0.1), u, h + hh2 / 2 + 0.1, 0.03), M));
    }
  }
  // roof: two slabs (tiles over boards) + snow caps + barge boards + ridge
  const ovE = 0.55, ovG = 0.45, thick = 0.16;
  const Ls = (w / 2 + 0.16) / Math.cos(pitch) + ovE;
  const Lz = d + ovG * 2;
  for (const side of [-1, 1]) {
    // slab local: x along slope (0 at ridge → Ls at eave), y normal, z along ridge
    const mk = (geo, yOff, xInset = 0, zInset = 0) => {
      const RM = new THREE.Matrix4().compose(V3(0, h + rise + 0.2, -d / 2), new THREE.Quaternion().setFromAxisAngle(V3(0, 0, 1), side > 0 ? -pitch : pitch), V3(1, 1, 1));
      const local = new THREE.Matrix4().makeTranslation(side * (Ls / 2 + xInset / 2 - 0.02), yOff, 0);
      void zInset;
      return applyM(geo, new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().multiplyMatrices(RM, local)));
    };
    const tiles = new THREE.BoxGeometry(Ls, thick * 0.55, Lz);
    { const p = tiles.attributes.position; const uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getZ(i); uv[i * 2 + 1] = p.getX(i) * side; } tiles.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
    batch.add(MAT.roof, mk(tiles, thick * 0.28));
    const boards = boxProjectUV(new THREE.BoxGeometry(Ls - 0.05, thick * 0.45, Lz - 0.02), 1);
    batch.add(MAT.roofUnder, mk(boards, -thick * 0.22));
    // snow cap: thick, rounded, slightly short of the eave so tiles show; varies per house
    const cover = 0.72 + r() * 0.22;
    const sc = new RoundedBoxGeometry(Ls * cover, 0.16 + r() * 0.08, Lz - 0.18, 2, 0.06); boxProjectUV(sc, 1);
    const RM = new THREE.Matrix4().compose(V3(0, h + rise + 0.2, -d / 2), new THREE.Quaternion().setFromAxisAngle(V3(0, 0, 1), side > 0 ? -pitch : pitch), V3(1, 1, 1));
    const local = new THREE.Matrix4().makeTranslation(side * (Ls * cover / 2 + 0.02), thick * 0.55 + 0.06, 0);
    batch.add(MAT.snow, applyM(sc, new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().multiplyMatrices(RM, local))));
    // barge boards (front & back gable edges)
    for (const zz of [ovG - 0.02, -d - ovG + 0.02]) {
      const bb = boxProjectUV(new THREE.BoxGeometry(Ls, 0.26, 0.06), 1);
      const lm = new THREE.Matrix4().makeTranslation(side * Ls / 2, -0.02, zz + d / 2);
      batch.add(MAT.timber, applyM(bb, new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().multiplyMatrices(RM, lm))));
    }
  }
  // ridge cap
  const ridge = new THREE.CylinderGeometry(0.13, 0.13, Lz, 10, 1, false, 0, Math.PI); ridge.rotateX(Math.PI / 2); ridge.rotateZ(-Math.PI / 2); boxProjectUV(ridge, 1);
  batch.add(MAT.roof, applyM(place(ridge, 0, h + rise + 0.2 + thick * 0.4, -d / 2), M));
  // chimney (stone or plaster), on one slope near the ridge
  const cs = r() < 0.5 ? -1 : 1; const cz = -d * (0.3 + r() * 0.3); const cxp = cs * (0.55 + r() * 0.4);
  const yRoofAt = h + rise + 0.2 - Math.abs(cxp) * Math.tan(pitch);
  const chH = (h + rise + 1.1) - (yRoofAt - 1.2);
  const chMat = r() < 0.5 ? MAT.stone : plaster;
  batch.add(chMat, applyM(place(bx(0.62, chH, 0.62, { bevel: 0.02 }), cxp, yRoofAt - 1.2 + chH / 2, cz), M));
  batch.add(MAT.stone, applyM(place(bx(0.8, 0.1, 0.8, { bevel: 0.02 }), cxp, h + rise + 1.15, cz), M));
  batch.add(MAT.snow, applyM(place(new RoundedBoxGeometry(0.72, 0.12, 0.72, 2, 0.05), cxp, h + rise + 1.24, cz), M));
  DYN.smoke.push({ pos: applyMPoint(M, cxp, h + rise + 1.3, cz), seed: hh.seed, rate: 0.7 + r() * 0.5 });
  // door: stone surround, recessed planked leaf, step, garlic braids
  const dx = doorU;
  batch.add(MAT.stone, applyM(place(bx(doorW + 0.36, 0.22, 0.42, { bevel: 0.02 }), dx, 0.6 + doorH + 0.02, -0.08), M));
  batch.add(MAT.stone, applyM(place(bx(0.18, doorH, 0.42, { bevel: 0.02 }), dx - doorW / 2 - 0.09, 0.6 + doorH / 2, -0.08), M));
  batch.add(MAT.stone, applyM(place(bx(0.18, doorH, 0.42, { bevel: 0.02 }), dx + doorW / 2 + 0.09, 0.6 + doorH / 2, -0.08), M));
  batch.add(MAT.stone, applyM(place(bx(doorW + 0.6, 0.18, 0.62, { bevel: 0.03 }), dx, 0.5, 0.22), M));
  const leafG = bx(doorW, doorH + 0.02, 0.07);
  { const p = leafG.attributes.position, u = leafG.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) + 0.5, p.getY(i)); }
  if (hh.id === 'E2') {
    // the mother's door — dynamic, opened inward until it slams shut
    const pivot = new THREE.Group(); pivot.matrixAutoUpdate = false;
    const g = leafG.clone(); g.translate(doorW / 2, doorH / 2 + 0.6, 0); // hinge at local x=0
    const mesh = new THREE.Mesh(g, MAT.door); mesh.castShadow = true; mesh.receiveShadow = true; pivot.add(mesh);
    DYN.doors.push({ pivot, base: new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().makeTranslation(dx - doorW / 2, 0, -0.2)), kind: 'mother' });
    GROUPS.ext.add(pivot);
    // dark interior volume behind the door
    batch.add(MAT.plasterIn, applyM(place(bx(doorW + 0.4, doorH + 0.2, 0.05), dx, 0.6 + doorH / 2, -1.6), M));
    batch.add(MAT.floor, applyM(place(bx(doorW + 0.4, 0.05, 1.5), dx, 0.6, -0.9), M));
    batch.add(MAT.plasterIn, applyM(place(bx(0.05, doorH + 0.2, 1.5), dx - doorW / 2 - 0.2, 0.6 + doorH / 2, -0.9), M));
    batch.add(MAT.plasterIn, applyM(place(bx(0.05, doorH + 0.2, 1.5), dx + doorW / 2 + 0.2, 0.6 + doorH / 2, -0.9), M));
  } else {
    batch.add(MAT.door, applyM(place(leafG, dx, 0.6 + doorH / 2, -0.2), M));
  }
  // garlic braids hanging either side of the door
  for (const s of [-1, 1]) addGarlicBraid(new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().makeTranslation(dx + s * (doorW / 2 + 0.32), 0.6 + doorH - 0.05, 0.12)), 0.7 + r() * 0.15);
  // nail/hook beam above door holding a lantern (some houses)
  if (['NE1', 'W2', 'E1', 'S1', 'L1', 'S2'].includes(hh.id)) {
    DYN.doorLamps.push({ pos: applyMPoint(M, dx + doorW / 2 + 0.55, 0.6 + doorH + 0.25, 0.32), yaw: Math.atan2(hh.nx, hh.nz), id: hh.id });
  }
  // doorstep snowbanks
  const bank = new THREE.CapsuleGeometry(0.3, w * 0.3, 4, 10); bank.rotateZ(Math.PI / 2); bank.scale(1, 0.5, 1); boxProjectUV(bank, 1);
  const gyF = TL.groundY(hh.fx + hh.nx * 0.5, hh.fz + hh.nz * 0.5) - base.top;
  for (const s of [-1, 1]) batch.add(MAT.snow, applyM(place(bank, s * w * 0.32, gyF + 0.04, 0.32), M));
}

function buildVillage() {
  const batch = new Batch(GROUPS.ext);
  for (const hh of TL.HOUSES) buildHouse(batch, hh);
  buildInnExterior(batch);
  buildChurch(batch);
  buildRoadside(batch);
  batch.flush();
  // window glass
  const glass = new THREE.Mesh(mergeGeometries(glassGeos, false), glassMaterial());
  glass.receiveShadow = false; glass.castShadow = false; glass.matrixAutoUpdate = false; glass.name = 'windowGlass';
  GROUPS.ext.add(glass);
}

// low stone walls, fences and gate walls between houses; mountain-road cuttings
function buildRoadside(batch) {
  // walls closing gaps between square houses
  const gaps = [[-12.3, -2.2, -12.3, -2.0], [-12.3, 4.6, -12.3, 4.9], [12.3, -2.6, 12.3, -2.2], [12.3, 4.1, 12.3, 4.6]];
  void gaps;
  // stone retaining walls along the mountain road beyond the houses
  for (const s of [-1, 1]) {
    for (let z = -60; z < -24; z += 2.0) {
      const x = s * (4.3 + Math.sin(z * 0.3) * 0.2) - 0.3;
      const y = TL.groundY(x, z);
      batch.add(MAT.stone, place(bx(0.6, 0.9, 2.05, { bevel: 0.04 }), x, y + 0.25, z + 1, 0, 0, 0));
    }
  }
  // a few boulders/rock cuttings along the road (rock_face)
  for (const [x, z, sx, sy] of [[-7.5, -34, 3, 2.2], [7.2, -40, 3.5, 2.6], [-8.2, -48, 4, 3], [8.5, -30, 2.4, 1.8]]) {
    const g = new THREE.IcosahedronGeometry(1, 2); const p = g.attributes.position; const rr = mulberry32(Math.round(x * 10 + z));
    for (let i = 0; i < p.count; i++) { const k = 0.8 + rr() * 0.35; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
    g.computeVertexNormals(); boxProjectUV(g, 1);
    batch.add(MAT.rock, place(g, x, TL.groundY(x, z) + sy * 0.2, z, 0, rr() * 3, 0, sx, sy, sx * 0.9));
  }
  // lane-end steps & wall towards the church
  for (let i = 0; i < 6; i++) batch.add(MAT.stone, place(bx(4.6, 0.2, 0.5, { bevel: 0.03 }), 0, TL.groundY(0, 38 + i * 0.5) + 0.05, 38 + i * 0.5));
}
