// ---------------------------------------------------------------------------
// Main: init, per-frame update, render mode API, live cinematic, free roam, audio
// ---------------------------------------------------------------------------
const FREE = { on: false, x: 0, z: -12, y: 0, yaw: 0, pitch: 0, keys: {}, upstairs: false, phase: 0, lastStep: 0, speed: 0 };

function setCamera(C) {
  camera.position.set(C.x, C.y, C.z);
  camera.rotation.set(C.pitch * DEG, C.yaw * DEG + Math.PI, C.roll * DEG);
  if (Math.abs(camera.fov - C.fov) > 1e-4) { camera.fov = C.fov; camera.updateProjectionMatrix(); }
  camera.updateMatrixWorld(true);
}

// shutter snow puffs + footprint-less player: extra puffs pushed after breath
function shutterPuffs(T) {
  for (const s of DYN.shutters) {
    const u = T - s.t - 0.22; if (u < 0 || u > 1.6) continue;
    if (!s.nrm) s.nrm = V3(0, 0, 1).transformDirection(s.base);
    const r = mulberry32(Math.floor(s.t * 977) + (s.side > 0 ? 1 : 2));
    for (let i = 0; i < 7; i++) {
      const sp = 0.6 + r() * 0.7, lat = (r() - 0.5) * 0.9;
      const x = s.sill.x + s.nrm.x * sp * (1 - Math.exp(-u * 3)) * 0.6 + s.nrm.z * lat * 0.4 + U.uWind.value.x * u * 0.3;
      const z = s.sill.z + s.nrm.z * sp * (1 - Math.exp(-u * 3)) * 0.6 - s.nrm.x * lat * 0.4 + U.uWind.value.y * u * 0.3;
      const y = s.sill.y + 0.05 + u * 0.25 - u * u * 0.5;
      PUFFS.push(x, y, z, 0.08 + u * 0.35, (1 - smoothstep(0.2, 1.6, u)) * smoothstep(0, 0.05, u) * 0.45, 1, r() * 6);
    }
  }
}

function updateAll(T, C) {
  CAM_STATE = C;
  CAMPOS.set(C.x, C.y, C.z);
  setCamera(C);
  const vis = groupVisibility(T, C);
  GROUPS.ext.visible = vis.ext; GROUPS.hall.visible = vis.hall; GROUPS.room.visible = vis.room;
  U.uTime.value = T;
  U.uWind.value.set(0.75 + 0.35 * noise1(T * 0.15, 4), 0.28 + 0.12 * noise1(T * 0.2, 8));
  updateSky(T, vis, C);
  updateDynamics(T, vis);
  updateFlames(T, vis);
  for (const v of VILL) { const g = v.def.interior ? vis.hall : vis.ext; if (g) updateVillager(v, T); }
  if (vis.ext) updateDog(T);
  updatePlayer(T, C);
  updateLightPool(T, CAMPOS, vis);
  updateSmoke(T, CAMPOS, vis.ext);
  updateBreath(T); if (vis.ext) shutterPuffs(T); PUFFS.end();
  updateEmbers(T, vis);
  if (vis.ext) updateFootprints(T);
  snowPts.material.uniforms.uCam.value.copy(CAMPOS); bokehPts.material.uniforms.uCam.value.copy(CAMPOS);
  snowPts.visible = true; bokehPts.visible = vis.ext;
  if (mirror) mirror.visible = vis.room;
  updatePost(T, C, vis);
  drawOverlay(T);
}

function renderAt(T, C) {
  if (!FREE.on && T >= TL.EVENTS.cut) {
    // hard cut: black + title/credit only (scene not drawn)
    CAM_STATE = C; updatePost(T, C, { ext: false, hall: false, room: false }); drawOverlay(T);
    GROUPS.ext.visible = GROUPS.hall.visible = GROUPS.room.visible = false; GROUPS.always.visible = false;
    PLAYER.rig.visible = PLAYER.lantern.visible = false;
    composer.render(0);
    GROUPS.always.visible = true; PLAYER.rig.visible = PLAYER.lantern.visible = true;
    return;
  }
  updateAll(T, C);
  composer.render(0);
}

// ---------------------------------------------------------------------------
async function init() {
  buildMaterials();
  await loadEnvironment();
  buildTerrain(); buildMountains(); buildGlow();
  buildVillage();
  await Promise.all([buildInnExteriorProps(), buildBell(), buildMarket(), buildDoorLamps(), buildGarlic(), buildForest()]);
  await Promise.all([buildHall(), buildRoom()]);
  await loadCharacters();
  await buildVillagers();
  buildDog();
  await buildPlayer();
  buildSnow(); buildParticles(); buildFootprints();
  collectLights();
  buildPost();
  await Promise.all(pendingPromises);
  await document.fonts.load('30px Cinzel'); await document.fonts.load('150px "UnifrakturMaguntia"'); await document.fonts.load('96px "IM Fell English"');
  await document.fonts.ready;
  // compile everything once with every group visible (constant light counts -> no later recompiles)
  for (const g of Object.values(GROUPS)) g.visible = true;
  const C0 = TL.cameraAt(0);
  updateAll(0.0, C0);
  for (const g of Object.values(GROUPS)) g.visible = true;
  renderer.compile(scene, camera);
  if (mirror) { mirror.visible = true; }
  // warm-up renders at a few key times (uploads textures, builds shadow programs)
  for (const t of [0, 20, 38, 50]) renderAt(t, TL.cameraAt(t));
  document.getElementById('loading').style.display = 'none';
}

// ---------------------------------------------------------------------------
// Render mode: window.renderFrame(n) renders frame n and returns once it's drawn
window.__ready = false;
window.renderFrame = async (n) => {
  const T = n / TL.FPS;
  renderAt(T, TL.cameraAt(T));
  const gl = renderer.getContext(); const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // sync
  return true;
};
window.captureFrame = async (n, type = 'image/png') => { await window.renderFrame(n); return renderer.domElement.toDataURL(type); };
window.__debug = { THREE, TL, scene, camera, renderer, GROUPS, VILL, DOGX, PLAYER, VSOURCES, POOL, renderAt, updateAll, get composer() { return composer; }, get bloom() { return bloom; }, get godrays() { return godrays; }, get raySource() { return raySource; }, STATE, SMOKE: () => SMOKE, PUFFS: () => PUFFS, MIRROR_INFO: typeof MIRROR_INFO !== 'undefined' ? MIRROR_INFO : null, get mirror() { return mirror; } };

// ---------------------------------------------------------------------------
// Live mode (cinematic + free roam) with WebAudio playback of audio/cues.json
const AUDIO = { ctx: null, buffers: new Map(), cues: null, nodes: [], t0: 0, master: null, amb: {} };
async function audioInit() {
  const ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000 });
  AUDIO.ctx = ctx; AUDIO.master = ctx.createGain(); AUDIO.master.connect(ctx.destination);
  AUDIO.cues = await (await fetch('audio/cues.json')).json();
  const files = new Set(AUDIO.cues.cues.map(c => c.file));
  for (const f of ['assets/audio/ambience/wind_cold_loop.ogg', 'assets/audio/ambience/market_murmur_loop.ogg', 'assets/audio/fire/fireplace_crackle_loop.ogg',
    ...[1, 2, 3, 4, 5, 6].flatMap(i => ['snow', 'wood', 'stairs'].map(s => `assets/audio/footsteps/footstep_${s}_0${i}.ogg`))]) files.add(f);
  await Promise.all([...files].map(async f => { try { const ab = await (await fetch(f)).arrayBuffer(); AUDIO.buffers.set(f, await ctx.decodeAudioData(ab)); } catch (e) { console.warn('audio missing', f); } }));
}
const dbToGain = (db) => Math.pow(10, db / 20);
function stopAllAudio() { for (const n of AUDIO.nodes) { try { n.stop(); } catch (e) { } } AUDIO.nodes = []; for (const k in AUDIO.amb) { try { AUDIO.amb[k].src.stop(); } catch (e) { } } AUDIO.amb = {}; }
function scheduleCues(fromT) {
  const ctx = AUDIO.ctx; const now = ctx.currentTime + 0.05;
  AUDIO.t0 = now - fromT;
  for (const c of AUDIO.cues.cues) {
    const buf = AUDIO.buffers.get(c.file); if (!buf) continue;
    const trimStart = c.trimStart || 0, trimEnd = c.trimEnd || buf.duration;
    const end = c.loop ? c.end : c.start + (trimEnd - trimStart);
    if (end <= fromT) continue;
    const src = ctx.createBufferSource(); src.buffer = buf;
    if (c.loop) { src.loop = true; src.loopStart = trimStart; src.loopEnd = trimEnd; }
    const g = ctx.createGain(); const p = ctx.createStereoPanner(); p.pan.value = c.pan || 0;
    let node = src;
    if (c.lowpass) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = c.lowpass; node.connect(f); node = f; }
    node.connect(g); g.connect(p); p.connect(AUDIO.master);
    // gain envelope (dB points) * fades
    const base = c.gainDb || 0;
    const pts = c.env && c.env.length ? c.env : [[c.start, 0], [end, 0]];
    const gainAt = (t) => {
      let e = pts[0][1]; for (let i = 0; i < pts.length - 1; i++) { const [ta, va] = pts[i], [tb, vb] = pts[i + 1]; if (t >= ta && t <= tb) { e = va + (vb - va) * (t - ta) / Math.max(1e-6, tb - ta); break; } if (t > tb) e = vb; }
      let f = 1; if (c.fadeIn) f *= clamp((t - c.start) / c.fadeIn, 0, 1); if (c.fadeOut) f *= clamp((end - t) / c.fadeOut, 0, 1);
      return dbToGain(base + e) * f;
    };
    const t0 = Math.max(c.start, fromT);
    g.gain.setValueAtTime(gainAt(t0), AUDIO.t0 + t0);
    for (let t = t0 + 0.1; t < end; t += 0.1) g.gain.linearRampToValueAtTime(gainAt(t), AUDIO.t0 + t);
    g.gain.linearRampToValueAtTime(0, AUDIO.t0 + end);
    const off = trimStart + (fromT > c.start ? fromT - c.start : 0);
    src.start(AUDIO.t0 + t0, c.loop ? trimStart + ((off - trimStart) % (trimEnd - trimStart)) : off);
    src.stop(AUDIO.t0 + end + 0.02);
    AUDIO.nodes.push(src);
  }
}
// free-roam ambience
function ambLoop(name, file) {
  const ctx = AUDIO.ctx; const buf = AUDIO.buffers.get(file); if (!buf) return null;
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; const g = ctx.createGain(); g.gain.value = 0;
  src.connect(g); g.connect(AUDIO.master); src.start(); AUDIO.amb[name] = { src, g }; return AUDIO.amb[name];
}
function playOnce(file, db = -12, pan = 0) {
  const ctx = AUDIO.ctx; const buf = AUDIO.buffers.get(file); if (!buf) return;
  const src = ctx.createBufferSource(); src.buffer = buf; const g = ctx.createGain(); g.gain.value = dbToGain(db); const p = ctx.createStereoPanner(); p.pan.value = pan;
  src.connect(g); g.connect(p); p.connect(AUDIO.master); src.start();
}

// free roam movement
function freeCamera(dt) {
  const F = FREE; const I = TL.INN;
  const run = F.keys.ShiftLeft || F.keys.ShiftRight;
  const sp = (run ? 3.2 : 1.45);
  let mx = 0, mz = 0;
  if (F.keys.KeyW) mz += 1; if (F.keys.KeyS) mz -= 1; if (F.keys.KeyA) mx += 1; if (F.keys.KeyD) mx -= 1;
  const yaw = F.yaw * DEG;
  const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = -Math.cos(yaw), rz = Math.sin(yaw);
  let vx = (fx * mz - rx * mx), vz = (fz * mz - rz * mx);
  const len = Math.hypot(vx, vz); if (len > 0) { vx *= sp / len; vz *= sp / len; }
  let nx = F.x + vx * dt, nz = F.z + vz * dt;
  const inside = (x, z) => x > I.x0 + 0.3 && x < I.x1 - 0.05 && z > I.z0 + 0.3 && z < I.z1 - 0.3;
  const wasIn = inside(F.x, F.z);
  const R = 0.32;
  if (!wasIn) {
    for (const c of houseColliders) {
      if (c.inn && Math.abs(nz - I.door.z) < 0.75 && nx < I.x1 + 0.6 && nx > I.x1 - 0.6) continue; // the inn door
      if (nx > c.x0 - R && nx < c.x1 + R && nz > c.z0 - R && nz < c.z1 + R) {
        const dx = Math.min(nx - (c.x0 - R), (c.x1 + R) - nx), dz = Math.min(nz - (c.z0 - R), (c.z1 + R) - nz);
        if (dx < dz) nx = (nx - (c.x0 - R) < (c.x1 + R) - nx) ? c.x0 - R : c.x1 + R; else nz = (nz - (c.z0 - R) < (c.z1 + R) - nz) ? c.z0 - R : c.z1 + R;
      }
    }
    nx = clamp(nx, -60, 60); nz = clamp(nz, -60, 70);
  } else {
    const h = F.upstairs ? I.room : I.hall;
    const doorGap = !F.upstairs && Math.abs(nz - I.door.z) < 0.7;
    nx = clamp(nx, h.x0 + R, doorGap ? nx : h.x1 - R); nz = clamp(nz, h.z0 + R, h.z1 - R);
    if (!F.upstairs && TL.onStairs(nx, nz) && nz > I.stairs.zBottom + I.stairs.n * I.stairs.run - 0.15) F.upstairs = true;
    if (F.upstairs && nz < I.room.z0 + 0.35 && Math.abs(nx - I.room.doorX) < 0.6) { F.upstairs = false; nz = I.stairs.zBottom + I.stairs.n * I.stairs.run - 0.3; }
  }
  const moved = Math.hypot(nx - F.x, nz - F.z);
  F.x = nx; F.z = nz;
  F.speed = lerp(F.speed, moved / Math.max(dt, 1e-3), 0.2);
  const surf = F.upstairs ? 'wood' : (inside(F.x, F.z) ? (TL.onStairs(F.x, F.z) ? 'stairs' : 'wood') : 'snow');
  F.phase += moved / (surf === 'stairs' ? 0.6 : 0.72);
  const floor = TL.floorY(F.x, F.z, F.upstairs);
  F.y = lerp(F.y || floor, floor, 0.3);
  if (Math.floor(F.phase) > F.lastStep) { F.lastStep = Math.floor(F.phase); if (AUDIO.ctx && moved > 0) playOnce(`assets/audio/footsteps/footstep_${surf}_0${1 + (F.lastStep % 6)}.ogg`, run ? -16 : -21, 0); }
  const amp = smoothstep(0.1, 1.0, F.speed);
  const ph = F.phase;
  return { x: F.x, y: F.y + TL.EYE - 0.018 * amp * Math.pow(Math.abs(Math.cos(Math.PI * ph)), 1.5) + 0.009 * amp, z: F.z, yaw: F.yaw, pitch: F.pitch, roll: 0, fov: 62, focus: 5, dof: 0, speed: F.speed, phase: ph, upstairs: F.upstairs, surface: surf };
}
function updateFreeAmbience(C) {
  if (!AUDIO.ctx) return;
  if (!AUDIO.amb.wind) { ambLoop('wind', 'assets/audio/ambience/wind_cold_loop.ogg'); ambLoop('market', 'assets/audio/ambience/market_murmur_loop.ogg'); ambLoop('fire', 'assets/audio/fire/fireplace_crackle_loop.ogg'); }
  const I = TL.INN; const inside = C.x > I.x0 && C.x < I.x1 && C.z > I.z0 && C.z < I.z1;
  const t = AUDIO.ctx.currentTime;
  const set = (k, v) => AUDIO.amb[k] && AUDIO.amb[k].g.gain.setTargetAtTime(v, t, 0.4);
  set('wind', inside ? dbToGain(-30) : dbToGain(-14));
  set('market', inside ? 0 : dbToGain(-14 - 20 * Math.log10(Math.max(1, Math.hypot(C.x, C.z + 1) / 6))));
  const fd = Math.min(Math.hypot(C.x - I.hallFireplace.x, C.z - I.hallFireplace.z) + (C.upstairs ? 8 : 0), Math.hypot(C.x - I.fireplace.x, C.z - I.fireplace.z) + (C.upstairs ? 0 : 8));
  set('fire', inside ? dbToGain(-12 - 20 * Math.log10(Math.max(1, fd / 2))) : 0);
}

async function live() {
  await init();
  const start = document.getElementById('start'); const modeEl = document.getElementById('mode');
  let running = false, T = FIXED_T ?? 0;
  const C0 = TL.cameraAt(T); renderAt(T, C0);
  if (FIXED_T !== null) { // frozen frame for inspection (?t=)
    modeEl.textContent = `T = ${FIXED_T.toFixed(2)} s`;
    window.__ready = true;
    const loop = () => { renderAt(FIXED_T, TL.cameraAt(FIXED_T)); requestAnimationFrame(loop); }; // static: same frame each time
    void loop; return;
  }
  start.style.display = 'flex';
  const setMode = () => { modeEl.textContent = FREE.on ? 'FREE ROAM  ·  C' : 'CINEMATIC  ·  C'; };
  setMode();
  start.addEventListener('click', async () => {
    start.style.display = 'none';
    try { await audioInit(); } catch (e) { console.warn(e); }
    if (AUDIO.ctx) { await AUDIO.ctx.resume(); scheduleCues(0); }
    running = true; window.__ready = true;
  }, { once: true });
  addEventListener('keydown', (e) => {
    FREE.keys[e.code] = true;
    if (e.code === 'KeyC' && running) {
      FREE.on = !FREE.on; setMode();
      if (FREE.on) {
        const C = TL.cameraAt(Math.min(T, 56.9)); Object.assign(FREE, { x: C.x, z: C.z, y: C.y - TL.EYE, yaw: C.yaw, pitch: 0, upstairs: C.upstairs });
        stopAllAudio(); renderer.domElement.requestPointerLock?.();
      } else {
        document.exitPointerLock?.(); stopAllAudio(); T = 0; if (AUDIO.ctx) scheduleCues(0);
      }
    }
  });
  addEventListener('keyup', (e) => { FREE.keys[e.code] = false; });
  renderer.domElement.addEventListener('click', () => { if (FREE.on) renderer.domElement.requestPointerLock?.(); });
  addEventListener('mousemove', (e) => {
    if (!FREE.on || document.pointerLockElement !== renderer.domElement) return;
    FREE.yaw -= e.movementX * 0.12; FREE.pitch = clamp(FREE.pitch - e.movementY * 0.12, -80, 80);
  });
  addEventListener('resize', () => { const w = innerWidth, h = innerHeight; renderer.setSize(w, h); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); });
  let last = performance.now();
  const loop = (now) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!running) return;
    if (FREE.on) {
      const C = freeCamera(dt);
      FREE.t = (FREE.t || 0) + dt; // world time keeps running in free roam
      const Tw = 40 + (FREE.t % 14); // night village life (after the shutter wave) loops in free roam
      updateFreeAmbience(C);
      renderAt(Tw, C);
    } else {
      T = AUDIO.ctx ? clamp(AUDIO.ctx.currentTime - AUDIO.t0, 0, 60) : Math.min(60, T + dt);
      renderAt(T, TL.cameraAt(T));
    }
  };
  requestAnimationFrame(loop);
}

if (RENDER) {
  document.body.classList.add('render');
  init().then(() => { window.__ready = true; }).catch(e => { console.error(e); window.__error = String(e && e.stack || e); });
} else {
  live().catch(e => { console.error(e); window.__error = String(e && e.stack || e); document.getElementById('loading').textContent = 'ERROR: ' + e.message; });
}
