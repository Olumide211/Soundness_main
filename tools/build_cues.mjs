// Builds audio/cues.json from the shared timeline (timeline.mjs), so picture and sound use the same clock.
// Every cue: { file, start, gainDb, pan, fadeIn, fadeOut, loop, trimStart, trimEnd } (+ optional end for loops,
// env: [[t, dB], ...] absolute-time gain envelope, lowpass: Hz). Nothing sounds after the 57.0 s hard cut.
import fs from 'node:fs';
import path from 'node:path';
import * as TL from '../timeline.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const A = (p) => `assets/audio/${p}.ogg`;
const CUT = TL.EVENTS.cut ?? 57.0;
const DEG = Math.PI / 180;
const r3 = (x) => Math.round(x * 1000) / 1000;
const cues = [];
const add = (c) => cues.push({ fadeIn: 0, fadeOut: 0, loop: false, trimStart: 0, pan: 0, gainDb: 0, ...c, start: r3(c.start) });

// position of a world source relative to the listener (camera) at time t -> distance and pan (-1 left .. 1 right)
function spatial(t, x, y, z) {
  const C = TL.cameraAt(t);
  const dx = x - C.x, dz = z - C.z, dy = (y ?? C.y) - C.y;
  const d = Math.hypot(dx, dy, dz);
  const src = Math.atan2(dx, dz);                 // yaw of the source (0 = +z, increasing to the left/+x)
  const rel = src - C.yaw * DEG;                  // > 0: source to the listener's left
  const pan = Math.max(-0.85, Math.min(0.85, -Math.sin(rel)));
  return { d, pan: r3(pan) };
}
const distDb = (d, ref = 2, floor = -40) => Math.max(floor, -20 * Math.log10(Math.max(d, ref * 0.5) / ref));

// ---- beds -------------------------------------------------------------------
// outdoor wind (cold), swelling with the dusk, muffled once inside
add({ file: A('ambience/wind_cold_loop'), start: 0, loop: true, end: 36.4, trimEnd: 30, gainDb: -7, fadeIn: 1.2, fadeOut: 1.4,
  env: [[0, -2], [8, -4], [18, -5], [26, -3], [33, 0], [35.2, 0]] });
add({ file: A('ambience/wind_strong_loop'), start: 25.0, loop: true, end: 36.4, trimEnd: 34, gainDb: -16, fadeIn: 4, fadeOut: 1.2,
  env: [[25, -8], [30, -2], [34, 0]] });
// wind heard through the inn walls / the room window
add({ file: A('ambience/wind_cold_loop'), start: 35.2, loop: true, end: CUT, trimStart: 7, trimEnd: 30, gainDb: -22, fadeIn: 1.5, lowpass: 520,
  env: [[35.2, 0], [44, 0], [46.5, 3], [50, 3], [54, 1]] });
// distant market murmur: swells as we enter the market, thins out as the village shuts its windows
add({ file: A('ambience/market_murmur_loop'), start: 0, loop: true, end: 35.5, trimEnd: 30, gainDb: -12, fadeIn: 2.0, fadeOut: 2.0,
  env: [[0, -18], [5, -12], [9, 0], [16, 0], [21, -4], [26, -9], [29, -16], [33, -24], [35.5, -30]] });
// fireplaces: hall fire, then the room's own fire upstairs
add({ file: A('fire/fireplace_crackle_loop'), start: 35.0, loop: true, end: 46.0, trimEnd: 23.5, gainDb: -13, fadeIn: 1.4, fadeOut: 1.6,
  env: [[35, -8], [37, 0], [41.5, 0], [44.5, -8], [46, -14]] });
add({ file: A('fire/fireplace_crackle_loop'), start: 44.8, loop: true, end: CUT, trimStart: 9, trimEnd: 23.5, gainDb: -15, fadeIn: 1.5,
  env: [[44.8, -6], [47, 0], [53.5, -2], [55, 2], [56.6, 3]] });

// ---- footsteps ----------------------------------------------------------------
// the player: soft (the clue is visual: no footprints, no breath) but present
const PSTEP = { snow: { db: -20, n: 6 }, wood: { db: -17, n: 6 }, stairs: { db: -15, n: 6 } };
for (const s of TL.playerFootsteps()) {
  if (s.t >= CUT - 0.05) continue;
  const P = PSTEP[s.surface]; const k = (s.n * 5 + 3) % P.n + 1;
  add({ file: A(`footsteps/footstep_${s.surface}_0${k}`), start: s.t - 0.03, gainDb: P.db + ((s.n * 7) % 5 - 2) * 0.6, pan: s.n % 2 ? 0.06 : -0.06 });
}
// villagers walking near the listener (snow), the innkeeper is idle so no indoor steps
for (const v of TL.VILLAGERS) {
  if (v.interior) continue;
  for (const f of TL.villagerFootContacts(v)) {
    if (f.t > 35 || f.t >= CUT) continue;
    const { d, pan } = spatial(f.t, f.x, 0, f.z);
    if (d > 13) continue;
    const k = (Math.round(f.t * 97) % 6) + 1;
    add({ file: A(`footsteps/footstep_snow_0${k}`), start: f.t - 0.02, gainDb: r3(-13 + distDb(d, 2.5)), pan });
  }
}

// ---- market: mother pulls the child in and the door closes ------------------------
{
  const m = TL.EVENTS.motherDoorCue; const mv = TL.VILLAGERS.find(v => v.id === 'mother');
  const [x, z] = mv.keys[mv.keys.length - 1].slice(1);
  const { d, pan } = spatial(m.start + 1.2, x, 1.2, z);
  add({ file: A('doors/door_close'), start: m.start, trimStart: m.trimStart, gainDb: r3(-4 + distDb(d, 4)), pan, fadeIn: 0.15 });
}

// ---- the dog ------------------------------------------------------------------
for (const b of TL.DOG.barkCues) {
  const [x, z] = TL.dogPos(b.start + 0.3); const { d, pan } = spatial(b.start + 0.3, x, 0.5, z);
  add({ file: A(`dog/${b.file}`), start: b.start, gainDb: r3(-3 + distDb(d, 2.5)), pan });
}
{
  const w = TL.DOG.whimperCue; const [x, z] = TL.dogPos(w.start + 1); const { d, pan } = spatial(w.start + 1, x, 0.4, z);
  add({ file: A(`dog/${w.file}`), start: w.start, gainDb: r3(-6 + distDb(d, 2.5)), pan, fadeOut: 0.6 });
}

// ---- the bell (8 strikes over the village) ---------------------------------------
{
  const B = TL.CHURCH; const t = TL.EVENTS.bellCue + 1;
  const { pan } = spatial(t, B.x, B.base + B.bellY, B.z);
  add({ file: A('bells/church_bell_tolls'), start: TL.EVENTS.bellCue, gainDb: -2.5, pan: r3(pan * 0.6), lowpass: 6500 });
}

// ---- shutters slamming one after another down the street -------------------------
{
  const files = ['shutter_wood_slam_01', 'shutter_wood_slam_02', 'shutter_wood_slam_03', 'shutter_wood_slam_04', 'shutter_wood_close_01', 'shutter_wood_close_02'];
  for (const s of TL.SHUTTER_WAVE) {
    const tHit = s.t + 0.24; // the shutter swings shut in 0.24 s (see updateDynamics)
    if (tHit >= CUT) continue;
    const { d, pan } = spatial(tHit, s.x, s.y, s.z);
    const f = files[Math.floor(s.sound * files.length) % files.length];
    const c = { file: A(`doors/${f}`), start: tHit - 0.01, gainDb: r3(-1 + distDb(d, 5, -30)), pan: r3(pan * 0.75) };
    if (d > 16) c.lowpass = 2600;
    if (tHit > 35.3) { c.lowpass = 700; c.gainDb = r3(c.gainDb - 5); } // heard through the inn walls
    add(c);
  }
}

// ---- the inn ---------------------------------------------------------------------
add({ file: A('doors/door_creak_open_short'), start: TL.EVENTS.innDoorOpen - 0.05, gainDb: -9, pan: 0.15, fadeOut: 0.5 });
add({ file: A('props/key_placed_on_wood_01'), start: TL.EVENTS.keyCue - 0.15, gainDb: -8, pan: 0.05 });
add({ file: A('props/key_placed_on_wood_03'), start: TL.EVENTS.keyPick[0] - 0.12, gainDb: -22, pan: -0.1, trimEnd: 0.5, fadeOut: 0.2 });

// ---- the mirror ----------------------------------------------------------------------
add({ file: A('impacts/sub_rumble_swell'), start: 47.2, gainDb: -6, fadeIn: 2.5,
  env: [[47.2, -14], [50, -9], [53, -3], [55, 0], [57, 1]] });
add({ file: A('impacts/whoosh_01'), start: 54.95, gainDb: -11, pan: -0.15 });
add({ file: A('impacts/whoosh_02'), start: 55.85, gainDb: -15, pan: 0.1 });

// clip every cue at the cut (the mixer also hard-mutes after 57.0)
for (const c of cues) {
  if (c.loop) c.end = Math.min(c.end, CUT);
  if (c.env) c.env = c.env.map(([t, v]) => [r3(t), r3(v)]);
}
cues.sort((a, b) => a.start - b.start);
const out = { fps: 30, duration: 60.0, cut: CUT, sampleRate: 48000, cues };
fs.mkdirSync(path.join(root, 'audio'), { recursive: true });
fs.writeFileSync(path.join(root, 'audio/cues.json'), JSON.stringify(out, null, 1));
for (const c of cues) if (!fs.existsSync(path.join(root, c.file))) throw new Error('missing ' + c.file);
console.log(`wrote audio/cues.json: ${cues.length} cues`);
