// =============================================================================
// NO REFLECTION — shared deterministic timeline + world layout.
// Imported by no-reflection.html (visuals), tools/build_cues.mjs (audio cue
// sheet) and render.mjs. Everything here is a pure function of time T (s).
// =============================================================================

export const FPS = 30;
export const DURATION = 60;
export const FRAMES = FPS * DURATION;
export const EYE = 1.65;

// ---------- small math helpers ----------------------------------------------
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const smootherstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
const DEG = Math.PI / 180;
// deterministic 1D value noise (for flicker etc.)
function hash1(i) { let x = Math.imul(i | 0, 0x27d4eb2d) ^ 0x9e3779b9; x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return (x >>> 0) / 4294967296; }
export function noise1(x, seed = 0) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return lerp(hash1(i + seed * 1013), hash1(i + 1 + seed * 1013), u);
}
export function flicker(T, seed = 0, speed = 9) {
  // 0..1-ish flame flicker made of 3 octaves of value noise
  return 0.55 * noise1(T * speed, seed) + 0.3 * noise1(T * speed * 2.3, seed + 7) + 0.15 * noise1(T * speed * 5.1, seed + 13);
}

// Time-knotted monotone cubic Hermite (Catmull-Rom tangents with a per-knot
// Fritsch–Carlson limiter so holds never overshoot). keys: [{t, v:[...]}].
function knotTangents(keys, dim) {
  const n = keys.length; const tans = [];
  for (let k = 0; k < n; k++) {
    const m = [];
    for (let d = 0; d < dim; d++) {
      const sPrev = k > 0 ? (keys[k].v[d] - keys[k - 1].v[d]) / (keys[k].t - keys[k - 1].t) : null;
      const sNext = k < n - 1 ? (keys[k + 1].v[d] - keys[k].v[d]) / (keys[k + 1].t - keys[k].t) : null;
      let mk;
      if (sPrev === null) mk = 0; else if (sNext === null) mk = 0;
      else {
        const h0 = keys[k].t - keys[k - 1].t, h1 = keys[k + 1].t - keys[k].t;
        mk = (sPrev * h1 + sNext * h0) / (h0 + h1);
        if (sPrev * sNext <= 0) mk = 0;
        else { const lim = 3 * Math.min(Math.abs(sPrev), Math.abs(sNext)); if (Math.abs(mk) > lim) mk = Math.sign(mk) * lim; }
      }
      m.push(mk);
    }
    tans.push(m);
  }
  return tans;
}
export function crTime(keys, t, dim) {
  const n = keys.length;
  if (!keys._tan) keys._tan = knotTangents(keys, dim);
  if (t <= keys[0].t) return keys[0].v.slice();
  if (t >= keys[n - 1].t) return keys[n - 1].v.slice();
  let i = 0; while (i < n - 2 && t > keys[i + 1].t) i++;
  const k1 = keys[i], k2 = keys[i + 1];
  const h = k2.t - k1.t, u = (t - k1.t) / h, u2 = u * u, u3 = u2 * u;
  const out = [];
  for (let d = 0; d < dim; d++) {
    const p1 = k1.v[d], p2 = k2.v[d], m1 = keys._tan[i][d], m2 = keys._tan[i + 1][d];
    out.push((2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * h * m1 + (-2 * u3 + 3 * u2) * p2 + (u3 - u2) * h * m2);
  }
  return out;
}

// ---------- terrain ------------------------------------------------------------
// Village plateau at y=0; mountain road climbs north (−z); church hill to the south.
function smoothRamp(u, w) { if (u <= 0) return 0; if (u >= 2 * w) return u - w; return u * u / (4 * w); }
export function groundY(x, z) {
  // north road slope
  let y = 0.26 * smoothRamp(-10 - z, 2.5);
  // church hill (south), outside the village core
  const dch = Math.hypot(x * 0.8, z - 60);
  y += 7.0 * Math.exp(-(dch * dch) / (2 * 22 * 22)) * smoothstep(30, 46, z);
  y += Math.max(0, z - 34) * 0.07 * smoothstep(34, 44, z);
  // valley sides rising (east/west), stronger further out
  const ax = Math.abs(x);
  y += smoothstep(21, 70, ax) * 22 + smoothstep(70, 160, ax) * 40;
  // gentle undulation outside core
  const core = 1 - smoothstep(20, 34, Math.max(ax, 0)) ;
  const und = (Math.sin(x * 0.11 + z * 0.07) * 1.2 + Math.sin(x * 0.043 - z * 0.12) * 1.8);
  y += und * (1 - core) * smoothstep(-60, 0, 100 - Math.abs(z));
  return y;
}

// ---------- world layout ---------------------------------------------------
// House: facade centre (fx,fz) on the street side, outward normal (nx,nz),
// width w (along facade), depth d, eave height h, plaster type, seed.
const PLASTERS = ['yellow', 'red', 'blue', 'white'];
function H(id, fx, fz, nx, nz, w, d, h, plaster, extra = {}) { return { id, fx, fz, nx, nz, w, d, h, plaster, ...extra }; }
export const HOUSES = [
  // north road (gables face the road)
  H('NW1', -5.6, -13.6, 1, 0, 6.4, 8.0, 5.4, 'white', { seed: 11 }),
  H('NW2', -6.0, -20.6, 1, 0, 6.2, 8.0, 5.2, 'yellow', { seed: 12 }),
  H('NE1', 5.6, -13.3, -1, 0, 6.2, 8.0, 5.6, 'blue', { seed: 13 }),
  H('NE2', 6.0, -20.4, -1, 0, 6.4, 8.0, 5.3, 'red', { seed: 14 }),
  // square west side
  H('W1', -12.0, -5.5, 1, 0, 6.0, 9.0, 5.8, 'red', { seed: 21 }),
  H('W2', -12.0, 1.2, 1, 0, 6.4, 9.0, 6.0, 'yellow', { seed: 22 }),
  H('W3', -12.0, 7.4, 1, 0, 5.4, 9.0, 5.5, 'blue', { seed: 23 }),
  // square east side (E2 = mother's house)
  H('E1', 12.0, -5.8, -1, 0, 6.0, 9.0, 5.6, 'yellow', { seed: 31 }),
  H('E2', 12.0, 0.8, -1, 0, 6.4, 9.0, 6.0, 'white', { seed: 32 }),
  H('E3', 12.0, 7.2, -1, 0, 5.6, 9.0, 5.4, 'red', { seed: 33 }),
  // square south side (their side walls line the lane)
  H('S1', -8.6, 9.4, 0, -1, 6.6, 7.6, 5.6, 'blue', { seed: 41 }),
  H('S2', 8.6, 9.4, 0, -1, 6.6, 7.6, 5.8, 'yellow', { seed: 42 }),
  // lane east side
  H('L1', 5.4, 20.0, -1, 0, 5.6, 8.0, 5.4, 'red', { seed: 51 }),
  H('L2', 5.4, 26.4, -1, 0, 6.0, 8.0, 5.7, 'white', { seed: 52 }),
  // lane west, beyond the inn
  H('L3', -5.4, 35.4, 1, 0, 5.4, 8.0, 5.2, 'yellow', { seed: 53 }),
  H('L4', 5.4, 32.6, -1, 0, 5.6, 8.0, 5.0, 'blue', { seed: 54 }),
];
export const INN = { x0: -17.0, x1: -5.25, z0: 17.3, z1: 32.0, floor: 0.12, upper: 3.24, eave: 6.6,
  door: { x: -5.25, z: 21.0, w: 1.6, h: 2.6, hingeZ: 20.2 }, // hinged on the south jamb, swings inward away from the counter
  hall: { x0: -16.5, x1: -5.75, z0: 17.8, z1: 31.5, ceil: 2.95 },
  counter: { x0: -8.0, x1: -6.0, z0: 22.55, z1: 23.25, top: 1.17 },          // runs along x
  stairs: { x0: -9.4, x1: -8.3, zBottom: 21.45, run: 0.30, rise: 0.24, n: 13 }, // rises towards +z
  room: { x0: -16.25, x1: -6.2, z0: 26.0, z1: 31.5, floor: 3.24, ceil: 6.0, doorX: -8.85 },
  mirror: { x: -11.6, z: 31.42, scale: 2.4 },
  window: { x: -13.75, z: 31.5, w: 0.95, h: 1.3, sill: 0.95 },              // north wall
  fireplace: { x: -16.25, z: 28.7 },                                          // room, west wall
  hallFireplace: { x: -16.5, z: 22.6 },
  innkeeper: { x: -7.0, z: 23.95 },
  key: { x0: -7.0, z0: 23.0, x1: -7.05, z1: 22.68 },
};
export const CHURCH = { x: 0.0, z: 60.0, base: 0, towerH: 21.0, bellY: 17.6, spireH: 15, wallR: 17 };
CHURCH.base = groundY(CHURCH.x, CHURCH.z);
export const CHRISTMAS_TREE = { x: -3.0, z: 0.6, h: 5.6 };
export const STALLS = [
  { id: 'S_A', x: -7.6, z: -5.2, rot: 90, goods: 'apples' },
  { id: 'S_B', x: -7.8, z: 1.2, rot: 90, goods: 'jugs' },
  { id: 'S_C', x: -6.8, z: 6.4, rot: 120, goods: 'baskets' },
  { id: 'S_D', x: 8.2, z: -4.6, rot: -90, goods: 'wine' },   // mulled wine (steam)
  { id: 'S_E', x: 8.4, z: 4.6, rot: -90, goods: 'goblets' },
  { id: 'S_F', x: -3.6, z: -7.2, rot: 0, goods: 'crates' },
];

// window list per house (facade + side walls) – generated deterministically
// so that the HTML (geometry) and the audio (shutter pans) agree.
export function houseFrame(hh) {
  // local frame: u along facade (right when looking at facade from street), n outward
  const nx = hh.nx, nz = hh.nz; const ux = -nz, uz = nx; // u = n rotated
  return { nx, nz, ux, uz };
}
export function houseWindows(hh) {
  const r = mulberry32(hh.seed * 7919);
  const { nx, nz, ux, uz } = houseFrame(hh);
  const wins = [];
  const facadeY0 = 0; // relative to house base
  const nGround = hh.w > 6.1 ? 2 : 2;
  // gable facade: ground floor 2 windows (+door), upper floor 2-3 windows, attic 1
  const uppers = hh.w > 6.2 ? 3 : 2;
  const gx = [-hh.w * 0.3, hh.w * 0.3];
  for (const u of gx) wins.push({ face: 'front', u, y: 1.05, w: 0.9, h: 1.25 });
  const span = hh.w * 0.62;
  for (let i = 0; i < uppers; i++) wins.push({ face: 'front', u: uppers === 1 ? 0 : -span / 2 + span * i / (uppers - 1), y: hh.h * 0.5 + 0.55, w: 0.85, h: 1.2 });
  wins.push({ face: 'front', u: 0, y: hh.h + 1.5, w: 0.65, h: 0.9, attic: true });
  // side walls (eave sides): 2 windows each floor on both sides
  for (const side of [-1, 1]) {
    for (const k of [0.33, 0.68]) {
      wins.push({ face: side < 0 ? 'left' : 'right', d: hh.d * k, y: 1.05, w: 0.85, h: 1.2 });
      wins.push({ face: side < 0 ? 'left' : 'right', d: hh.d * k, y: hh.h * 0.5 + 0.55, w: 0.85, h: 1.15 });
    }
  }
  // world positions
  for (const w of wins) {
    let px, pz, onx, onz;
    if (w.face === 'front') { px = hh.fx + ux * w.u; pz = hh.fz + uz * w.u; onx = nx; onz = nz; }
    else { const s = w.face === 'left' ? -1 : 1; px = hh.fx + ux * s * hh.w / 2 - nx * w.d; pz = hh.fz + uz * s * hh.w / 2 - nz * w.d; onx = ux * s; onz = uz * s; }
    w.wx = px; w.wz = pz; w.nx = onx; w.nz = onz; w.lit = r() < 0.72 || w.attic === false;
    w.seed = Math.floor(r() * 1e6);
  }
  void facadeY0; void nGround;
  return wins;
}
export function houseBase(hh) {
  // base = max ground under footprint (front & back), plinth goes down to min
  const { nx, nz } = houseFrame(hh);
  const ys = [];
  for (const a of [-0.5, 0, 0.5]) for (const b of [0, 0.5, 1]) {
    const { ux, uz } = houseFrame(hh);
    ys.push(groundY(hh.fx + ux * a * hh.w - nx * b * hh.d, hh.fz + uz * a * hh.w - nz * b * hh.d));
  }
  return { top: Math.max(...ys) + 0.35, bottom: Math.min(...ys) - 0.4 };
}

// ---------- shutter slam wave (27 s →) -------------------------------------
// Pick lane-facing windows of S1, S2, L1, L2, L3, L4 ordered by distance down the lane.
function laneShutters() {
  const out = [];
  for (const hh of HOUSES) {
    if (!['S1', 'S2', 'L1', 'L2', 'L3', 'L4'].includes(hh.id)) continue;
    const wins = houseWindows(hh);
    wins.forEach((w, idx) => {
      // facing the lane = normal pointing towards x≈0
      const towardLane = -Math.sign(w.wx) * w.nx > 0.5;
      if (!towardLane || w.attic) return;
      out.push({ house: hh.id, idx, x: w.wx, z: w.wz, y: houseBase(hh).top + w.y + w.h / 2 });
    });
  }
  out.sort((a, b) => a.z - b.z || a.x - b.x);
  return out;
}
export const SHUTTER_WAVE = (() => {
  const list = laneShutters();
  const r = mulberry32(2718);
  let t = 27.0;
  const res = [];
  for (const s of list) {
    if (s.z > 36) continue;
    res.push({ ...s, t: +t.toFixed(3), sound: r() });
    t += 0.36 + r() * 0.22;
  }
  return res;
})();

// ---------- camera -------------------------------------------------------------
// keys: t, x, z (y derived from floorY), yaw/pitch (deg; yaw 0 = +Z, 90 = +X) or look target.
const CAM_KEYS_RAW = [
  { t: 0.0, p: [-0.7, -22.6], look: [0.6, 3.0, 30] },
  { t: 2.0, p: [-0.55, -20.0], look: [0.6, 2.6, 30] },
  { t: 4.0, p: [-0.35, -17.1], look: [0.5, 2.2, 28] },
  { t: 6.0, p: [-0.1, -14.0], look: [0.8, 1.6, 20] },
  { t: 8.0, p: [0.35, -10.8], look: [2.2, 1.3, 6] },
  { t: 10.0, p: [1.45, -8.1], look: [4.6, 1.4, 2] },
  { t: 11.2, p: [2.05, -6.95], yaw: 16, pitch: -9 },
  { t: 12.0, p: [2.35, -6.45], yaw: 95, pitch: -30 },     // glance down & back over the left shoulder
  { t: 12.7, p: [2.55, -6.1], yaw: 172, pitch: -38 },
  { t: 13.2, p: [2.7, -5.85], yaw: 182, pitch: -37 },
  { t: 13.8, p: [2.9, -5.45], yaw: 122, pitch: -16 },
  { t: 14.4, p: [3.15, -4.95], yaw: 70, pitch: -5 },      // attention to the mother's door
  { t: 15.2, p: [3.45, -4.1], yaw: 57, pitch: -3 },
  { t: 16.4, p: [3.85, -2.6], yaw: 46, pitch: -4 },       // man crossing himself (right-front)
  { t: 17.6, p: [4.0, -1.1], yaw: 52, pitch: -4 },
  { t: 18.6, p: [4.0, 0.4], yaw: 26, pitch: -7 },
  { t: 19.6, p: [3.75, 1.8], yaw: -12, pitch: -15 },      // the dog
  { t: 21.0, p: [3.55, 2.5], yaw: -18, pitch: -15 },
  { t: 22.6, p: [3.35, 3.0], yaw: -26, pitch: -12 },
  { t: 24.0, p: [2.8, 4.9], yaw: -12, pitch: -4 },
  { t: 25.2, p: [2.15, 6.6], yaw: -6, pitch: 2 },
  { t: 26.4, p: [1.55, 8.3], yaw: -3, pitch: 12 },        // toward the church bell
  { t: 27.8, p: [1.0, 10.3], yaw: -2, pitch: 9 },
  { t: 29.5, p: [0.5, 12.8], yaw: 4, pitch: 3 },
  { t: 31.2, p: [0.0, 15.2], yaw: -8, pitch: 2 },
  { t: 32.8, p: [-0.8, 17.4], yaw: -25, pitch: 1 },
  { t: 34.0, p: [-1.8, 19.2], yaw: -55, pitch: 0 },
  { t: 35.0, p: [-3.0, 20.6], yaw: -84, pitch: -1 },      // at the inn door (it opens)
  { t: 35.6, p: [-3.6, 20.9], yaw: -88, pitch: -3 },
  { t: 36.4, p: [-4.85, 21.05], yaw: -86, pitch: -6 },
  { t: 37.3, p: [-6.3, 21.5], yaw: -40, pitch: -18 },
  { t: 38.0, p: [-7.05, 21.75], yaw: -4, pitch: -33 },    // at the counter, key slides
  { t: 39.0, p: [-7.1, 21.78], yaw: -3, pitch: -36 },
  { t: 40.1, p: [-7.15, 21.8], yaw: -2, pitch: -37 },     // key taken (in focus)
  { t: 40.75, p: [-7.75, 21.55], yaw: -40, pitch: -10 },
  { t: 41.25, p: [-8.5, 21.2], yaw: -20, pitch: 2 },
  { t: 41.8, p: [-8.85, 21.55], yaw: -2, pitch: 8 },      // stair bottom
  { t: 44.7, p: [-8.85, 25.3], yaw: 0, pitch: 10, y: 3.24 + EYE },
  { t: 45.4, p: [-8.85, 26.5], yaw: -10, pitch: 0, y: 3.24 + EYE },
  { t: 46.6, p: [-9.4, 27.9], yaw: -55, pitch: -2, y: 3.24 + EYE },
  { t: 47.8, p: [-10.4, 28.55], yaw: -75, pitch: -2, y: 3.24 + EYE },
  { t: 48.9, p: [-11.2, 28.75], yaw: -38, pitch: -2, y: 3.24 + EYE }, // walking past the mirror
  { t: 50.0, p: [-11.75, 28.8], yaw: -20, pitch: -2, y: 3.24 + EYE },  // stops
  { t: 51.5, p: [-11.62, 28.86], yaw: -9, pitch: -3, y: 3.24 + EYE },
  { t: 53.0, p: [-11.45, 28.92], yaw: 0, pitch: -4.5, y: 3.24 + EYE }, // faces the mirror
  { t: 55.0, p: [-11.45, 28.92], yaw: 0, pitch: -4.5, y: 3.24 + EYE },
  { t: 57.0, p: [-11.45, 28.93], yaw: 0, pitch: -4.2, y: 3.24 + EYE },
  { t: 60.0, p: [-11.45, 28.93], yaw: 0, pitch: -4.2, y: 3.24 + EYE },
];

// floor height under the player (outside: terrain; inside the inn: floors/stairs)
export function inInnHall(x, z) { const h = INN.hall; return x > h.x0 - 0.01 && x < h.x1 + 0.6 && z > h.z0 && z < h.z1; }
export function stairY(z) {
  const s = INN.stairs; const u = (z - s.zBottom) / s.run; // stairs climb towards +z
  return INN.floor + clamp(u + 0.5, 0, s.n) * s.rise;
}
export function onStairs(x, z) { const s = INN.stairs; return x > s.x0 - 0.05 && x < s.x1 + 0.05 && z > s.zBottom - 0.4 && z < s.zBottom + s.n * s.run + 0.2; }
export function floorY(x, z, upstairs = false) {
  if (upstairs) return INN.upper;
  if (inInnHall(x, z)) {
    if (onStairs(x, z)) return stairY(z);
    return INN.floor;
  }
  return groundY(x, z);
}

function yawPitchTo(px, py, pz, look) {
  const dx = look[0] - px, dy = look[1] - py, dz = look[2] - pz;
  return [Math.atan2(dx, dz) / DEG, Math.atan2(dy, Math.hypot(dx, dz)) / DEG];
}
const CAM_KEYS = (() => {
  const keys = [];
  let prevYaw = null;
  for (const k of CAM_KEYS_RAW) {
    const [x, z] = k.p;
    const y = k.y !== undefined ? k.y : floorY(x, z) + EYE;
    let yaw, pitch;
    if (k.look) [yaw, pitch] = yawPitchTo(x, y, z, k.look); else { yaw = k.yaw; pitch = k.pitch; }
    if (prevYaw !== null) { while (yaw - prevYaw > 180) yaw -= 360; while (yaw - prevYaw < -180) yaw += 360; }
    prevYaw = yaw;
    keys.push({ t: k.t, v: [x, y, z, yaw, pitch], upstairs: k.y !== undefined });
  }
  return keys;
})();
export const CAM_KEYS_RESOLVED = CAM_KEYS;

// Stair climb window
export const STAIRS_T0 = 41.75;
export const STAIRS_T1 = 44.7;
export function surfaceAt(T) {
  if (T < 35.55) return 'snow';
  if (T >= STAIRS_T0 && T < STAIRS_T1) return 'stairs';
  return 'wood';
}
const STRIDE = { snow: 0.74, wood: 0.68, stairs: 0.60 };

// Precompute step phase table (1/600 s) — horizontal distance / stride.
const DT = 1 / 600;
const NTAB = Math.ceil(DURATION / DT) + 2;
const PHASE = new Float64Array(NTAB);
const SPEED = new Float64Array(NTAB);
function basePos(T) {
  const v = crTime(CAM_KEYS, T, 5);
  return v;
}
(() => {
  let prev = basePos(0), ph = 0;
  PHASE[0] = 0;
  for (let i = 1; i < NTAB; i++) {
    const T = i * DT; const v = basePos(Math.min(T, DURATION));
    const ds = Math.hypot(v[0] - prev[0], v[2] - prev[2]);
    ph += ds / STRIDE[surfaceAt(T)];
    PHASE[i] = ph; SPEED[i] = ds / DT; prev = v;
  }
  SPEED[0] = SPEED[1];
})();
export function stepPhase(T) { const f = clamp(T, 0, DURATION) / DT; const i = Math.floor(f); return lerp(PHASE[i], PHASE[i + 1], f - i); }
export function camSpeed(T) {
  // smoothed speed (avg over 0.3 s)
  let s = 0, n = 0; for (let k = -9; k <= 9; k++) { const i = clamp(Math.round(T / DT) + k * 10, 0, NTAB - 1); s += SPEED[i]; n++; }
  return s / n;
}

// Full camera state: position (with head bob/breath), yaw, pitch (deg), fov, focus
export function cameraAt(T) {
  const v = basePos(T);
  let [x, y, z, yaw, pitch] = v;
  const ph = stepPhase(T);
  const sp = camSpeed(T);
  const amp = smoothstep(0.08, 0.9, sp) * (surfaceAt(T) === 'stairs' ? 0.75 : 1);
  // head bob: one dip per footfall (≤2 cm), lateral sway at half rate
  const bob = -0.018 * amp * Math.pow(Math.abs(Math.cos(Math.PI * ph)), 1.5) + 0.009 * amp;
  const sway = 0.012 * amp * Math.sin(Math.PI * ph);
  y += bob;
  const yr = yaw * DEG;
  x += Math.cos(yr) * sway; z -= Math.sin(yr) * sway;
  // breathing sway (tiny) + micro head motion
  pitch += 0.22 * Math.sin(T * 2 * Math.PI * 0.23) + 0.12 * (noise1(T * 0.7, 5) - 0.5);
  yaw += 0.18 * (noise1(T * 0.5, 9) - 0.5);
  let roll = 0.25 * amp * Math.sin(Math.PI * ph);
  // the bell: the head lifts toward the belfry and the eye "leans in" (FOV push) while it starts to swing
  const wb = smoothstep(25.5, 26.5, T) * (1 - smoothstep(28.9, 30.3, T));
  let fov = 60;
  if (wb > 0) {
    const bx = CHURCH.x - x, bz = CHURCH.z - z, by = CHURCH.base + CHURCH.bellY - 0.4 - y;
    const yb = Math.atan2(bx, bz) / DEG, pb = Math.atan2(by, Math.hypot(bx, bz)) / DEG;
    yaw = lerp(yaw, yb, wb); pitch = lerp(pitch, pb, wb); fov = lerp(fov, 27, wb);
  }
  fov = lerp(fov, 54, smoothstep(37.4, 38.6, T) * (1 - smoothstep(40.2, 41.0, T)));
  fov = lerp(fov, 45, smootherstep(50.4, 53.6, T));
  // focus distance (m) for DOF
  let focus = 6.0, dof = 0;
  if (T > 37.2 && T < 40.9) { dof = smoothstep(37.2, 38.0, T) * (1 - smoothstep(40.3, 40.9, T)); focus = lerp(0.95, 0.5, smoothstep(39.6, 40.1, T)); }
  if (T > 47.5) { dof = smoothstep(47.5, 49.0, T) * 0.75; focus = lerp(3.2, 2.95, smoothstep(50, 53, T)); }
  return { x, y, z, yaw, pitch, roll, fov, focus, dof, upstairs: T >= STAIRS_T1, speed: sp, phase: ph };
}

// Footstep events for the player (time, surface, index)
export function playerFootsteps() {
  const out = [];
  let last = Math.floor(stepPhase(0));
  for (let i = 1; i < NTAB; i++) {
    const T = i * DT; if (T > 57.0) break;
    const p = PHASE[i]; const f = Math.floor(p);
    if (f > last) { last = f; if (camSpeed(T) > 0.12) out.push({ t: +T.toFixed(4), surface: surfaceAt(T), n: f }); }
  }
  return out;
}

// ---------- villagers -------------------------------------------------------
// model: 0 male_peasant, 1 female_peasant, 2 male_hooded, 3 female_hooded
// keys: [t, x, z]; idle: idle clip; acts: [{t0,t1,clip}] one-shots / overrides
export const WALK_CYCLE = 1.284; // metres per Walk_Loop cycle at scale 1 (measured)
export const VILLAGERS = [
  { id: 'trail', model: 2, scale: 1.0, coat: 0x4a3a2c, hair: 0x2a1d14, hat: true, scarf: true,
    keys: [[0, -0.6, -16.6], [4.0, 0.9, -11.6], [8.0, 3.0, -7.3], [11.0, 4.6, -4.4], [14.0, 6.1, -1.8], [15.2, 6.6, -1.1], [40, 6.6, -1.1]],
    idle: 'Idle_Talking_Loop', faceIdle: 70, lookCam: [9, 25] },
  { id: 'mother', model: 1, scale: 0.98, coat: 0x5a2626, hair: 0x2b1a10, scarf: true, shawl: true,
    keys: [[0, 10.3, -0.5], [13.7, 10.3, -0.5], [14.2, 11.0, 0.35], [14.75, 12.75, 0.75], [60, 12.75, 0.75]],
    idle: 'Idle_FoldArms_Loop', faceIdle: -110, lookCam: [8, 13.4], acts: [{ t0: 12.9, t1: 13.75, clip: 'Interact' }], hideAfter: 14.8 },
  { id: 'child', model: 0, scale: 0.6, coat: 0x2d3b52, hair: 0x3a2414, hat: true,
    keys: [[0, 9.5, -1.3], [13.75, 9.5, -1.3], [14.25, 10.6, 0.0], [14.75, 12.65, 0.85], [60, 12.65, 0.85]],
    idle: 'Idle_Loop', faceIdle: -140, lookCam: [8, 13.6], hideAfter: 14.8 },
  { id: 'crosser', model: 2, scale: 1.02, coat: 0x3b3e40, hair: 0x1e1a18, hat: true,
    keys: [[0, 6.3, 0.2], [60, 6.3, 0.2]], idle: 'Idle_FoldArms_Loop', faceIdle: -120, lookCam: [14.5, 24],
    acts: [{ t0: 15.9, t1: 16.3, clip: 'Hit_Chest' }, { t0: 16.3, t1: 19.0, clip: 'Idle_Loop', cross: [16.5, 18.6] }, { t0: 19.0, t1: 60, clip: 'Idle_No_Loop' }] },
  // walkers that come towards the camera then step aside
  { id: 'aside1', model: 3, scale: 0.97, coat: 0x2c3a2e, hair: 0x241810,
    keys: [[0, 2.8, 4.0], [6.0, 2.2, -1.5], [9.0, 2.0, -4.6], [10.6, 0.3, -5.0], [12.0, -0.6, -4.4], [30, -0.6, -4.4]],
    idle: 'Idle_No_Loop', lookCam: [8.5, 30], carry: false },
  { id: 'aside2', model: 0, scale: 1.03, coat: 0x41332a, hair: 0x1b1410, hat: true, scarf: true,
    keys: [[0, 4.6, 9.0], [8.0, 4.2, 1.6], [12.5, 4.1, -1.0], [14.2, 5.6, -0.9], [16.0, 6.5, -2.6], [40, 6.5, -2.6]],
    idle: 'Idle_FoldArms_Loop', lookCam: [11, 30], walkClip: 'Walk_Carry_Loop' },
  { id: 'aside3', model: 1, scale: 0.95, coat: 0x30404a, hair: 0x3a2618, scarf: true, shawl: true,
    keys: [[0, -1.0, 9.5], [10.0, 1.4, 4.6], [16.5, 2.9, 0.6], [18.0, 1.3, 0.9], [19.5, 0.2, 2.0], [40, 0.2, 2.0]],
    idle: 'Idle_No_Loop', lookCam: [15, 30] },
  // stall keepers / drinkers
  { id: 'wineSeller', model: 3, scale: 1.0, coat: 0x5b3222, hair: 0x2a1b12, keys: [[0, 9.3, -4.6], [60, 9.3, -4.6]], idle: 'Idle_Talking_Loop', faceIdle: -90, lookCam: [10, 18] },
  { id: 'drinker1', model: 0, scale: 1.0, coat: 0x3a2e26, hair: 0x22180f, hat: true, scarf: true, keys: [[0, 6.7, -5.6], [60, 6.7, -5.6]], idle: 'Consume', faceIdle: 80, lookCam: [11.0, 17], goblet: true },
  { id: 'drinker2', model: 3, scale: 0.96, coat: 0x4a2a3a, hair: 0x30200f, keys: [[0, 6.6, -3.5], [60, 6.6, -3.5]], idle: 'Idle_Talking_Loop', faceIdle: 110, lookCam: [11.5, 18] },
  { id: 'appleSeller', model: 1, scale: 1.0, coat: 0x3d2b22, hair: 0x26170e, scarf: true, shawl: true, keys: [[0, -8.9, -5.2], [60, -8.9, -5.2]], idle: 'Idle_FoldArms_Loop', faceIdle: 90, lookCam: [9, 20] },
  { id: 'jugSeller', model: 0, scale: 1.01, coat: 0x2f3236, hair: 0x1a120c, hat: true, keys: [[0, -9.1, 1.2], [60, -9.1, 1.2]], idle: 'Idle_Talking_Loop', faceIdle: 90, lookCam: [12, 22] },
  { id: 'goblets', model: 2, scale: 0.98, coat: 0x2b2420, hair: 0x2a2018, keys: [[0, 9.6, 4.6], [60, 9.6, 4.6]], idle: 'Idle_Lantern_Loop', faceIdle: -90, lookCam: [15, 24], lantern: true },
  { id: 'treeWatcher', model: 3, scale: 0.95, coat: 0x3a3048, hair: 0x22160c, keys: [[0, -4.6, 3.6], [60, -4.6, 3.6]], idle: 'Idle_Loop', faceIdle: 150, lookCam: [16, 26] },
  // hurrying home in the lane at sunset
  { id: 'laneWalker', model: 2, scale: 1.0, coat: 0x3a3226, hair: 0x1e140c, hat: true, scarf: true,
    keys: [[0, -1.2, 26.0], [22.0, -1.0, 25.0], [26.0, 1.4, 21.8], [28.4, 3.9, 20.6], [29.2, 5.6, 20.3], [60, 5.6, 20.3]],
    idle: 'Idle_Loop', faceIdle: 90, lookCam: [24, 28], hideAfter: 29.3 },
  { id: 'laneLantern', model: 0, scale: 1.0, coat: 0x2e2a24, hair: 0x1c130b, scarf: true, hat: true,
    keys: [[0, 3.6, 13.0], [60, 3.6, 13.0]], idle: 'Idle_Lantern_Loop', faceIdle: -150, lookCam: [24, 33], lantern: true },
  // inn
  { id: 'innkeeper', model: 0, scale: 1.02, coat: 0x4a3828, hair: 0x2e2216, apron: true,
    keys: [[0, -7.0, 23.95], [60, -7.0, 23.95]], idle: 'Idle_Loop', faceIdle: 180, interior: true,
    acts: [{ t0: 37.4, t1: 38.5, clip: 'PickUp_Table' }, { t0: 38.5, t1: 60, clip: 'Idle_FoldArms_Loop' }], lookDown: true },
];
for (const v of VILLAGERS) v.keyObjs = v.keys.map(([t, x, z]) => ({ t, v: [x, z] }));
export function villagerPos(v, T) { const [x, z] = crTime(v.keyObjs, T, 2); return [x, z]; }
export function villagerDist(v, T) {
  // arc length travelled up to T (numerical, 1/60 s)
  let d = 0; let p = villagerPos(v, 0);
  const n = Math.ceil(T * 60);
  for (let i = 1; i <= n; i++) { const t = Math.min(T, i / 60); const q = villagerPos(v, t); d += Math.hypot(q[0] - p[0], q[1] - p[1]); p = q; }
  return d;
}
// precomputed distance tables per villager (for fast lookup)
for (const v of VILLAGERS) {
  const N = DURATION * 60 + 1; v.distTab = new Float64Array(N);
  let d = 0, p = villagerPos(v, 0);
  for (let i = 1; i < N; i++) { const q = villagerPos(v, i / 60); d += Math.hypot(q[0] - p[0], q[1] - p[1]); v.distTab[i] = d; p = q; }
}
export function villagerDistAt(v, T) { const f = clamp(T, 0, DURATION) * 60; const i = Math.min(Math.floor(f), v.distTab.length - 2); return lerp(v.distTab[i], v.distTab[i + 1], f - i); }
export function villagerSpeed(v, T) { return (villagerDistAt(v, T + 0.15) - villagerDistAt(v, T - 0.15)) / 0.3; }
// foot contacts: left at phase 0, right at 0.5 of the walk cycle
export function villagerFootContacts(v) {
  const out = [];
  const cyc = WALK_CYCLE * v.scale;
  let lastHalf = Math.floor(villagerDistAt(v, 0) / (cyc / 2));
  for (let i = 1; i <= DURATION * 60; i++) {
    const T = i / 60; const d = villagerDistAt(v, T);
    const half = Math.floor(d / (cyc / 2));
    if (half > lastHalf) {
      lastHalf = half;
      if (v.hideAfter && T > v.hideAfter) continue;
      const [x, z] = villagerPos(v, T);
      const [x2, z2] = villagerPos(v, T + 0.1), [x1, z1] = villagerPos(v, T - 0.1);
      const hd = Math.atan2(x2 - x1, z2 - z1);
      const side = half % 2 === 0 ? 1 : -1; // alternate feet
      const ox = Math.cos(hd) * 0.11 * side * v.scale, oz = -Math.sin(hd) * 0.11 * side * v.scale;
      out.push({ t: T, x: x + ox, z: z + oz, heading: hd, side });
    }
  }
  return out;
}

// ---------- the dog ------------------------------------------------------------
export const DOG = {
  keys: [[0, 1.2, 6.6], [17.0, 1.8, 5.8], [19.0, 2.35, 4.6], [21.0, 2.35, 4.6], [22.6, 1.55, 5.9], [23.6, 0.9, 6.9], [24.4, -0.6, 7.6], [26.5, -5.5, 8.4], [60, -9, 8.6]],
  barks: [19.25, 19.74, 20.20, 20.62, 20.95], // bark onsets measured from the recordings (anim + audio)
  barkCues: [{ file: 'dog_bark_02', start: 19.08 }, { file: 'dog_bark_01', start: 20.18 }],
  whimper: 21.35, whimperCue: { file: 'dog_whimper_01', start: 21.22 },
  backAway: [21.0, 23.6],
  turnRun: 23.6,
};
DOG.keyObjs = DOG.keys.map(([t, x, z]) => ({ t, v: [x, z] }));
export function dogPos(T) { return crTime(DOG.keyObjs, T, 2); }

// ---------- events ---------------------------------------------------------
export const EVENTS = {
  hudObjectiveIn: 2.0,
  hudRest: 45.0,
  hudOutBy: 48.0,
  motherDoorClose: 14.8,    // door starts swinging; latch at +0.45
  crossing: [16.5, 18.6],
  bellStart: 26.0,
  bellCue: 25.96, // church_bell_tolls.ogg onsets: 0.04 0.75 2.15 2.89 4.30 5.02 6.43 7.12
  bellStrikes: [26.0, 26.71, 28.11, 28.85, 30.26, 30.98, 32.39, 33.08],
  bellPeriod: 2.13,
  innDoorOpen: 34.8,
  keySlide: [37.6, 38.4], keyCue: 38.25, // key_placed_on_wood_01 onset 0.15 s
  motherDoorCue: { start: 14.05, trimStart: 2.8 }, // door_close.ogg final latch at 4.0 s
  keyPick: [39.45, 39.65], // hand closes on the key
  flameBend: 55.0,
  cut: 57.0,
  titleIn: [57.5, 59.0],
  creditIn: [59.0, 59.8],
};

// sky / light state
export function nightAmount(T) { return smoothstep(18, 34, T); }
export function sunsetGlow(T) { return 1 - smoothstep(14, 31, T); }
