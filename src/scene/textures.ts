// Procedural, seeded canvas textures (deterministic: mulberry32 only).
import * as THREE from "three";
import { mulberry32, SEED } from "../sim/util";

const cache = new Map<string, THREE.Texture>();

function makeCanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

// Value noise (seeded lattice) for organic patterns.
function makeNoise(seed: number, size = 256) {
  const rnd = mulberry32(seed);
  const g = new Float32Array(size * size);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  const at = (x: number, y: number) => g[((y % size) + size) % size * size + (((x % size) + size) % size)];
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = at(xi, yi);
    const b = at(xi + 1, yi);
    const c = at(xi, yi + 1);
    const d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
/** Noise that tiles with periods (px, py) in lattice units. */
function makePeriodicNoise(seed: number, px: number, py: number) {
  const rnd = mulberry32(seed);
  const size = 512;
  const g = new Float32Array(size * size);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  const at = (x: number, y: number) => {
    const xx = ((x % px) + px) % px;
    const yy = ((y % py) + py) % py;
    return g[(yy % size) * size + (xx % size)];
  };
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = at(xi, yi);
    const b = at(xi + 1, yi);
    const c = at(xi, yi + 1);
    const d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
/** fbm with exact x2 octaves so a periodic lattice stays periodic. */
const pfbm = (mk: (o: number) => (x: number, y: number) => number, x: number, y: number, oct: number) => {
  let s = 0;
  let a = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * mk(i)(x * f, y * f);
    a *= 0.5;
    f *= 2;
  }
  return s;
};

const fbm = (n: (x: number, y: number) => number, x: number, y: number, oct = 4) => {
  let s = 0;
  let a = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * n(x * f, y * f);
    a *= 0.5;
    f *= 2.03;
  }
  return s;
};

function finish(canvas: HTMLCanvasElement, srgb: boolean, repeat?: [number, number]) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.needsUpdate = true;
  return t;
}

/** Dark walnut plank floor: returns {map, roughnessMap, bumpMap} */
export function walnutTextures() {
  const key = "walnut";
  if (cache.has(key + "map")) {
    return { map: cache.get(key + "map")!, rough: cache.get(key + "rough")! };
  }
  const W = 1024;
  const H = 1024;
  const col = makeCanvas(W, H);
  const rgh = makeCanvas(W, H);
  const c = col.getContext("2d")!;
  const r = rgh.getContext("2d")!;
  const img = c.createImageData(W, H);
  const rimg = r.createImageData(W, H);
  const rnd = mulberry32(SEED + 13);
  const planks = 6; // planks across the texture (along x)
  const pw = W / planks;
  // y-periods chosen so every lattice tiles exactly over H (seamless repeat)
  const SY_WARP = 4; // H / 256
  const SY_RING = 4;
  const SY_FINE = 12; // H / 85.33
  const PX = 64; // x lattice period (larger than any plank span)
  const nw: ((x: number, y: number) => number)[] = [];
  const nr: ((x: number, y: number) => number)[] = [];
  const nf: ((x: number, y: number) => number)[] = [];
  for (let o = 0; o < 4; o++) {
    nw.push(makePeriodicNoise(SEED + 11 + o, PX << o, SY_WARP << o));
    nr.push(makePeriodicNoise(SEED + 21 + o, PX << o, SY_RING << o));
    nf.push(makePeriodicNoise(SEED + 31 + o, PX << o, SY_FINE << o));
  }
  const plankShift: number[] = [];
  const plankTone: number[] = [];
  const plankJoint: number[] = [];
  for (let i = 0; i < planks; i++) {
    plankShift.push(Math.floor(rnd() * H));
    plankTone.push(0.82 + rnd() * 0.3);
    plankJoint.push(Math.floor(rnd() * H));
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const pi = Math.floor(x / pw);
      const px = x - pi * pw;
      const yy = (y + plankShift[pi]) % H;
      const ox = pi * 7.3; // decorrelate planks
      const warp = pfbm((o) => nw[o], ox + px / 60, yy / 256, 3) * 6;
      const ring = Math.sin((px / pw) * 22 + warp * 2.2 + pfbm((o) => nr[o], ox + px / 30, yy / 256, 3) * 8);
      const fine = pfbm((o) => nf[o], ox + px / 3.5, yy / (H / SY_FINE), 3);
      let v = 0.55 + 0.18 * ring + 0.35 * (fine - 0.5);
      v *= plankTone[pi];
      const seam = px < 2 || px > pw - 2 ? 0.35 : 1;
      const jd = Math.abs(y - plankJoint[pi]) < 2 ? 0.4 : 1;
      v *= seam * jd;
      const R = 70 * v + 10;
      const G = 40 * v + 6;
      const B = 24 * v + 4;
      const k = (y * W + x) * 4;
      img.data[k] = Math.min(255, R);
      img.data[k + 1] = Math.min(255, G);
      img.data[k + 2] = Math.min(255, B);
      img.data[k + 3] = 255;
      const rv = 0.2 + 0.12 * (fine - 0.5) + (seam < 1 || jd < 1 ? 0.3 : 0);
      const rb = Math.max(0, Math.min(255, rv * 255));
      rimg.data[k] = rb;
      rimg.data[k + 1] = rb;
      rimg.data[k + 2] = rb;
      rimg.data[k + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  r.putImageData(rimg, 0, 0);
  const map = finish(col, true);
  const rough = finish(rgh, false);
  cache.set(key + "map", map);
  cache.set(key + "rough", rough);
  return { map, rough };
}

/** Light hardwood (beech / maple) for the lever, stand, trap base, boards. */
export function lightWoodTexture(tint: [number, number, number] = [196, 150, 98], seed = 21) {
  const key = "lwood" + tint.join(",") + seed;
  if (cache.has(key)) return cache.get(key)!;
  const W = 512;
  const H = 512;
  const cv = makeCanvas(W, H);
  const c = cv.getContext("2d")!;
  const img = c.createImageData(W, H);
  const n = makeNoise(SEED + seed);
  const n2 = makeNoise(SEED + seed + 1);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const warp = fbm(n2, x / 80, y / 200, 3) * 5;
      const ring = Math.sin(x / 9 + warp * 2.5);
      const fine = fbm(n, x / 2.5, y / 60, 3);
      const v = 0.86 + 0.07 * ring + 0.16 * (fine - 0.5);
      const k = (y * W + x) * 4;
      img.data[k] = Math.min(255, tint[0] * v);
      img.data[k + 1] = Math.min(255, tint[1] * v);
      img.data[k + 2] = Math.min(255, tint[2] * v);
      img.data[k + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  const t = finish(cv, true);
  cache.set(key, t);
  return t;
}

/** Stone (granite / travertine) texture + bump for the spiral track. */
export function stoneTextures() {
  if (cache.has("stone")) return { map: cache.get("stone")!, bump: cache.get("stoneBump")! };
  const W = 512;
  const H = 512;
  const cv = makeCanvas(W, H);
  const bv = makeCanvas(W, H);
  const c = cv.getContext("2d")!;
  const b = bv.getContext("2d")!;
  const img = c.createImageData(W, H);
  const bimg = b.createImageData(W, H);
  const n = makeNoise(SEED + 31);
  const n2 = makeNoise(SEED + 32);
  const rnd = mulberry32(SEED + 33);
  const speck = new Float32Array(W * H);
  for (let i = 0; i < speck.length; i++) speck[i] = rnd();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const base = fbm(n, x / 70, y / 70, 5);
      const vein = Math.abs(Math.sin((x + fbm(n2, x / 50, y / 50, 4) * 160) / 34));
      const sp = speck[y * W + x];
      let v = 0.62 + 0.35 * (base - 0.5) + 0.08 * (vein - 0.5);
      if (sp > 0.985) v -= 0.25;
      else if (sp < 0.01) v += 0.18;
      const k = (y * W + x) * 4;
      img.data[k] = Math.max(0, Math.min(255, 168 * v + 12));
      img.data[k + 1] = Math.max(0, Math.min(255, 158 * v + 10));
      img.data[k + 2] = Math.max(0, Math.min(255, 146 * v + 8));
      img.data[k + 3] = 255;
      const bb = Math.max(0, Math.min(255, (0.5 + 0.6 * (fbm(n2, x / 12, y / 12, 3) - 0.5) + (sp > 0.985 ? -0.3 : 0)) * 255));
      bimg.data[k] = bb;
      bimg.data[k + 1] = bb;
      bimg.data[k + 2] = bb;
      bimg.data[k + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  b.putImageData(bimg, 0, 0);
  const map = finish(cv, true);
  const bump = finish(bv, false);
  cache.set("stone", map);
  cache.set("stoneBump", bump);
  return { map, bump };
}

/** Page-edge texture for book blocks (fine stacked lines). */
export function pageEdgeTexture() {
  if (cache.has("pages")) return cache.get("pages")!;
  const W = 256;
  const H = 256;
  const cv = makeCanvas(W, H);
  const c = cv.getContext("2d")!;
  const rnd = mulberry32(SEED + 41);
  c.fillStyle = "#e9e1cf";
  c.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 2) {
    const v = 200 + rnd() * 40;
    c.fillStyle = `rgba(${v * 0.85},${v * 0.8},${v * 0.68},0.55)`;
    c.fillRect(x, 0, 1, H);
  }
  const t = finish(cv, true);
  cache.set("pages", t);
  return t;
}

/** Book cloth weave (shared, tinted by material colour). */
export function clothTexture() {
  if (cache.has("cloth")) return cache.get("cloth")!;
  const W = 256;
  const H = 256;
  const cv = makeCanvas(W, H);
  const c = cv.getContext("2d")!;
  const img = c.createImageData(W, H);
  const rnd = mulberry32(SEED + 51);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const weave = ((x >> 1) + (y >> 1)) % 2 === 0 ? 1 : 0.9;
      const v = (0.84 + rnd() * 0.12) * weave;
      const k = (y * W + x) * 4;
      img.data[k] = 255 * v;
      img.data[k + 1] = 255 * v;
      img.data[k + 2] = 255 * v;
      img.data[k + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  const t = finish(cv, true);
  cache.set("cloth", t);
  return t;
}
