// ---------------------------------------------------------------------------
// Light pool (constant light count -> no shader recompiles), world state from T
// ---------------------------------------------------------------------------
const VSOURCES = []; // virtual light sources {pos|obj, color, intensity, distance, decay, seed, group, kind, shadow}
const POOL_N = 8;
const POOL = [];
let SHADOW_LIGHT = null, MOON = null;
function collectLights() {
  const all = [...EXT_LIGHTS.map(e => ({ ...e, group: 'ext' })), ...INT_LIGHTS];
  for (const e of all) {
    const l = e.light;
    if (l.isSpotLight) { MOON = l; MOON.userData.base = e.base; GROUPS.always.add(l); GROUPS.always.add(l.target); continue; }
    l.updateWorldMatrix(true, false);
    const pos = l.getWorldPosition(V3());
    VSOURCES.push({ pos, color: l.color.getHex(), intensity: e.base, distance: l.distance, decay: l.decay, seed: e.seed, group: e.group, kind: e.kind,
      shadow: e.kind === 'fire' || e.kind === 'lantern' || e.kind === 'tree' });
    l.parent && l.parent.remove(l);
  }
  for (let i = 0; i < POOL_N; i++) { const l = new THREE.PointLight(0xffa050, 0, 10, 2); l.castShadow = false; GROUPS.always.add(l); POOL.push(l); }
  SHADOW_LIGHT = new THREE.PointLight(0xff8a3a, 0, 11, 1.7); SHADOW_LIGHT.castShadow = true;
  SHADOW_LIGHT.shadow.mapSize.set(QUALITY === 'low' ? 256 : 512, QUALITY === 'low' ? 256 : 512);
  SHADOW_LIGHT.shadow.bias = -0.002; SHADOW_LIGHT.shadow.normalBias = 0.02; SHADOW_LIGHT.shadow.radius = 4; SHADOW_LIGHT.shadow.camera.near = 0.15;
  GROUPS.always.add(SHADOW_LIGHT);
  if (!MOON) { MOON = new THREE.SpotLight(0x8fb0ff, 0); GROUPS.always.add(MOON); MOON.userData.base = 0; }
}
function sourceIntensity(s, T) {
  let f = 1;
  if (s.kind === 'fire') f = (0.78 + 0.22 * flicker(T, s.seed, 1.6)) * FLAME_UNI.uGutter.value;
  else if (s.kind === 'candle') f = (0.85 + 0.15 * flicker(T, s.seed, 2.2)) * FLAME_UNI.uGutter.value;
  else if (s.kind === 'chandelier') f = (0.9 + 0.1 * flicker(T, s.seed, 1.4)) * FLAME_UNI.uGutter.value;
  else if (s.kind === 'lantern' || s.kind === 'lamp') f = 0.86 + 0.14 * flicker(T, s.seed, 1.2);
  else if (s.kind === 'tree') f = 0.92 + 0.08 * Math.sin(T * 2.1);
  return s.intensity * f;
}
const _sp = V3();
function updateLightPool(T, camPos, vis) {
  const cand = [];
  for (const s of VSOURCES) {
    if (!vis[s.group]) continue;
    if (s.obj) { if (!s.obj.parent || !visibleChain(s.obj)) continue; s.obj.getWorldPosition(_sp); if (s.offset) _sp.add(s.offset); s.cur = _sp.clone(); }
    else s.cur = s.pos;
    const d = s.cur.distanceTo(camPos);
    const I = sourceIntensity(s, T);
    s.curI = I;
    s.score = I / (1 + (d / 5) ** 2);
    cand.push(s);
  }
  // shadow light: best shadowable candidate, faded against the runner-up (continuous)
  const sh = cand.filter(s => s.shadow).sort((a, b) => b.score - a.score);
  let shadowSrc = null, shadowW = 0;
  if (sh.length) { shadowSrc = sh[0]; const s2 = sh[1] ? sh[1].score : 0; shadowW = clamp((sh[0].score - s2) / (0.35 * sh[0].score + 1e-6), 0, 1); }
  if (shadowSrc && shadowW > 0) {
    SHADOW_LIGHT.position.copy(shadowSrc.cur); SHADOW_LIGHT.color.setHex(shadowSrc.color);
    SHADOW_LIGHT.intensity = shadowSrc.curI * shadowW; SHADOW_LIGHT.distance = shadowSrc.distance; SHADOW_LIGHT.decay = shadowSrc.decay;
  } else SHADOW_LIGHT.intensity = 0;
  for (const s of cand) s.eff = s === shadowSrc ? 1 - shadowW : 1;
  cand.sort((a, b) => b.score * b.eff - a.score * a.eff);
  const sK = cand[POOL_N] ? cand[POOL_N].score * cand[POOL_N].eff : 0;
  for (let i = 0; i < POOL_N; i++) {
    const l = POOL[i], s = cand[i];
    if (!s) { l.intensity = 0; continue; }
    const sc = s.score * s.eff;
    const w = clamp((sc - sK) / (0.3 * sc + 1e-6), 0, 1);
    l.position.copy(s.cur); l.color.setHex(s.color); l.distance = s.distance; l.decay = s.decay;
    l.intensity = s.curI * s.eff * w;
  }
  // particle ambient follows the sky (bright overcast dusk -> deep blue night; warm dim inside)
  const nA = TL.nightAmount(T);
  if (vis.ext) PART_LIGHT.amb.setRGB(lerp(0.62, 0.05, nA), lerp(0.65, 0.065, nA), lerp(0.72, 0.1, nA));
  else PART_LIGHT.amb.setRGB(0.09, 0.06, 0.04);
  // particle lighting slots: the brightest pool lights + the player's lantern
  const slots = [PLAYER.light, SHADOW_LIGHT, ...POOL];
  for (let i = 0; i < LIGHT_SLOTS; i++) {
    const l = slots[i];
    PART_LIGHT.pos[i].copy(l.position);
    PART_LIGHT.col[i].copy(l.color).multiplyScalar(l.intensity * 0.12);
  }
}
function visibleChain(o) { while (o) { if (!o.visible) return false; o = o.parent; } return true; }

// ---------------------------------------------------------------------------
// which parts of the world are rendered
function groupVisibility(T, C) {
  if (FREE.on) {
    const I = TL.INN;
    const inside = C.x > I.x0 + 0.2 && C.x < I.x1 && C.z > I.z0 && C.z < I.z1;
    const nearDoor = Math.hypot(C.x - I.door.x, C.z - I.door.z) < 6;
    const up = C.y > I.upper + 0.5 || (inside && TL.onStairs(C.x, C.z));
    return { ext: !inside || nearDoor, hall: inside || nearDoor, room: up || (inside && TL.onStairs(C.x, C.z)) };
  }
  return { ext: T < 37.0, hall: T > 34.4 && T < 46.0, room: T > 42.6 };
}

// ---------------------------------------------------------------------------
const SKY = {
  sunWarm: new THREE.Color(0xffc896), sunLate: new THREE.Color(0xff8a5c), sunBlue: new THREE.Color(0x6b86c8),
  fogDusk: new THREE.Color(0x77808f), fogNight: new THREE.Color(0x0d1524), fogIn: new THREE.Color(0x140d08),
  hemiDay: new THREE.Color(0x8fa6cf), hemiNight: new THREE.Color(0x30477a),
};
const STATE = { exposure: 1, grade: 0, inside: 0 };
function updateSky(T, vis, C) {
  const n = TL.nightAmount(T);
  const inside = !vis.ext ? 1 : 0;
  const glow = TL.sunsetGlow(T);
  scene.backgroundIntensity = lerp(0.85, 0.028, smoothstep(0, 1, n));
  const useNight = n > 0.72 || inside;
  const env = useNight ? ENV.night : ENV.dusk;
  if (scene.environment !== env) scene.environment = env;
  scene.environmentIntensity = inside ? 0.12 : (useNight ? lerp(0.35, 0.18, smoothstep(0.72, 1, n)) : lerp(0.85, 0.3, n / 0.72));
  scene.environmentRotation.y = useNight ? 0.6 : -2.2;
  // sun: low, warm, sinking; gone by ~31 s
  const sunF = 1 - smoothstep(14, 30.5, T);
  sun.intensity = 2.3 * sunF * (inside ? 0 : 1);
  sun.color.copy(SKY.sunWarm).lerp(SKY.sunLate, smoothstep(8, 24, T));
  const el = lerp(13, 2, smoothstep(0, 31, T)) * DEG;
  sun.position.set(-38, 0, 60).normalize().multiplyScalar(Math.cos(el)).setY(Math.sin(el)).multiplyScalar(80).add(sun.target.position);
  // hemisphere fill (sky), deep blue at night
  skyFill.color.copy(SKY.hemiDay).lerp(SKY.hemiNight, n);
  skyFill.intensity = inside ? 0.04 : lerp(0.55, 0.34, n);
  // fog
  if (inside) { scene.fog.color.copy(SKY.fogIn); scene.fog.density = 0.004; }
  else { scene.fog.color.copy(SKY.fogDusk).lerp(SKY.fogNight, smoothstep(0, 1, n)); scene.fog.density = lerp(0.0105, 0.0145, n); }
  if (glowCard) glowCard.material.opacity = glow * 0.85;
  // exposure + grade (0 = teal exterior, 1 = amber interior)
  const roomMirror = smoothstep(47, 50, T);
  STATE.exposure = inside ? lerp(1.15, 1.05, roomMirror) : lerp(1.0, 1.75, smoothstep(0.2, 1, n));
  STATE.inside = inside;
  STATE.grade = inside;
  // moon through the room window
  if (MOON) MOON.intensity = vis.room ? MOON.userData.base : 0;
}

// ---------------------------------------------------------------------------
function updateDynamics(T, vis) {
  // window shutters slamming down the street: fall shut with a bounce
  for (const s of DYN.shutters) {
    const open = s.side * Math.PI * 0.94;
    let a;
    const u = T - s.t;
    if (u <= 0) a = open + s.side * 0.015 * Math.sin(T * 1.3 + s.t); // creak in the wind
    else if (u < 0.24) { const k = u / 0.24; a = open * (1 - k * k); }
    else { const tau = u - 0.24; a = -s.side * 0.0 + open * 0.07 * Math.exp(-tau * 7) * Math.abs(Math.sin(tau * 15)); }
    s.pivot.matrix.copy(s.base).multiply(_m4.makeRotationY(a));
    s.pivot.matrixWorldNeedsUpdate = true;
  }
  // the mother's door: open, then pulled shut once she and the child are in
  for (const d of DYN.doors) {
    const t0 = TL.EVENTS.motherDoorClose;
    const u = T - t0; let a;
    if (u <= 0) a = 1.25 + 0.03 * Math.sin(T * 0.9);
    else if (u < 0.45) { const k = u / 0.45; a = 1.25 * (1 - k * k); }
    else { const tau = u - 0.45; a = 0.06 * Math.exp(-tau * 9) * Math.abs(Math.sin(tau * 18)); }
    d.pivot.matrix.copy(d.base).multiply(_m4.makeRotationY(a));
    d.pivot.matrixAutoUpdate = false; d.pivot.matrixWorldNeedsUpdate = true;
  }
  // inn door opens inward at 34.8 (creak), then stays open
  if (INN_DYN.door) {
    const k = smootherstep(TL.EVENTS.innDoorOpen, TL.EVENTS.innDoorOpen + 1.6, T);
    INN_DYN.door.rotation.y = -(1.42 * k + 0.02 * Math.sin(k * Math.PI));
  }
  // hanging sign sways in the wind
  if (INN_DYN.sign) { INN_DYN.sign.parent.rotation.z = 0; INN_DYN.sign.rotation.x = 0.05 * Math.sin(T * 1.1) + 0.03 * Math.sin(T * 2.7); INN_DYN.sign.position.y = 0.05 * (1 - Math.cos(INN_DYN.sign.rotation.x)); }
  // church bell: swings so the primary strikes land on the swing extremes
  if (BELL.pivot) {
    const E = TL.EVENTS; const P = E.bellPeriod; const s0 = E.bellStrikes[0];
    const A = 0.62 * smoothstep(23.6, 25.9, T) * (1 - smoothstep(33.4, 37.5, T));
    const ph = 2 * Math.PI * (T - s0) / P;
    const ang = A * Math.cos(ph);
    BELL.pivot.rotation.set(ang, 0, 0);
    // clapper lags the bell (relative swing)
    BELL.clapper.rotation.set(-A * 0.55 * Math.sin(ph - 0.35) * 0.6 - ang * 0.15, 0, 0);
  }
  // the key: slid across the counter by the innkeeper, then taken by the hand
  if (KEY.obj) {
    const I = TL.INN.key, E = TL.EVENTS;
    const k = smootherstep(E.keySlide[0], E.keySlide[1], T);
    const y = TL.INN.counter.top + 0.007;
    KEY.obj.position.set(lerp(I.x0, I.x1, k), y, lerp(I.z0, I.z1, k));
    KEY.obj.rotation.set(0, Math.PI * 0.5 + 0.2 * k + 0.25, 0);
  }
  // flame bending / gutter at the end (55 -> 57)
  const fb = smoothstep(TL.EVENTS.flameBend, TL.EVENTS.flameBend + 1.2, T);
  FLAME_UNI.uBend.value = fb * 1.0;
  FLAME_UNI.uStretch.value = fb * 1.1 + 0.35 * smoothstep(56, 56.8, T);
  FLAME_UNI.uGutter.value = 1 - 0.72 * smoothstep(55.6, 56.9, T) + 0.18 * smoothstep(55.6, 56.2, T) * Math.sin(T * 37) * (1 - smoothstep(56.2, 56.9, T));
  // flames bend toward the camera
  const C = CAM_STATE;
  if (C) FLAME_UNI.uBendDir.value.set(C.x, 0, C.z).sub(V3(TL.INN.room.x0, 0, (TL.INN.room.z0 + TL.INN.room.z1) / 2)).setY(0).normalize();
}

// static flame cards in each interior: flicker scale per frame
function updateFlames(T, vis) {
  for (const f of FLAMES) {
    if (!vis[f.group]) continue;
    const fl = 0.85 + 0.15 * flicker(T, f.seed, f.kind === 'fire' ? 2.5 : 3.2);
    f.mesh.scale.set(f.scale * (0.95 + 0.05 * fl), f.scale * fl, f.scale);
  }
}
let CAM_STATE = null;
