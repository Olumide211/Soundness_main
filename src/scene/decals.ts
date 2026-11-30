// Procedural graphic decals (deterministic): hazard stripes, crack masks.
import * as THREE from "three";
import { mulberry32, SEED } from "../sim/util";

const cache = new Map<string, THREE.Texture>();

export function hazardTexture(): THREE.Texture {
  if (cache.has("hazard")) return cache.get("hazard")!;
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#e8b81c";
  g.fillRect(0, 0, 1024, 64);
  g.fillStyle = "#111";
  for (let x = -64; x < 1100; x += 64) {
    g.beginPath();
    g.moveTo(x, 64);
    g.lineTo(x + 32, 64);
    g.lineTo(x + 64 + 32, 0);
    g.lineTo(x + 64, 0);
    g.closePath();
    g.fill();
  }
  // wear: scratches and chips through the paint (deterministic)
  const rnd = mulberry32(SEED + 401);
  for (let i = 0; i < 260; i++) {
    const x = rnd() * 1024;
    const y = rnd() * 64;
    const l = 4 + rnd() * 40;
    g.strokeStyle = `rgba(150,150,150,${0.25 + rnd() * 0.5})`;
    g.lineWidth = 0.6 + rnd() * 1.2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + l, y + (rnd() - 0.5) * 6);
    g.stroke();
  }
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(120,120,118,${0.5 + rnd() * 0.5})`;
    g.beginPath();
    g.ellipse(rnd() * 1024, rnd() < 0.5 ? rnd() * 6 : 64 - rnd() * 6, 2 + rnd() * 6, 1 + rnd() * 3, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  cache.set("hazard", t);
  return t;
}

/**
 * Branching crack mask. R = crack darkness, G = reveal order (0 = first).
 * The shader reveals pixels whose order < progress.
 */
export function crackTexture(seed: number, size = 1024): THREE.Texture {
  const key = "crack" + seed;
  if (cache.has(key)) return cache.get(key)!;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgb(0,255,0)";
  g.fillRect(0, 0, size, size);
  const rnd = mulberry32(SEED + seed);
  const cx = size / 2;
  const cy = size / 2;
  const segs: { x0: number; y0: number; x1: number; y1: number; w: number; order: number }[] = [];
  const grow = (x: number, y: number, ang: number, len: number, w: number, order: number, depth: number) => {
    let px = x;
    let py = y;
    let a = ang;
    const steps = Math.floor(len / 9);
    for (let i = 0; i < steps; i++) {
      a += (rnd() - 0.5) * 0.55;
      const nx = px + Math.cos(a) * 9;
      const ny = py + Math.sin(a) * 9;
      const o = order + (i / steps) * (depth === 0 ? 0.55 : 0.3);
      segs.push({ x0: px, y0: py, x1: nx, y1: ny, w: w * (1 - (i / steps) * 0.6), order: o });
      if (depth < 2 && rnd() < 0.07) grow(nx, ny, a + (rnd() < 0.5 ? 1 : -1) * (0.5 + rnd() * 0.6), len * (0.3 + rnd() * 0.3), w * 0.6, o, depth + 1);
      px = nx;
      py = ny;
      if (px < 0 || py < 0 || px > size || py > size) break;
    }
  };
  const arms = 7;
  for (let i = 0; i < arms; i++) {
    const a = (i / arms) * Math.PI * 2 + rnd() * 0.6;
    grow(cx + Math.cos(a) * 6, cy + Math.sin(a) * 6, a, size * (0.32 + rnd() * 0.2), 3.2, rnd() * 0.08, 0);
  }
  // ring cracks around the impact
  for (let r = 0; r < 2; r++) {
    const rad = size * (0.07 + r * 0.06);
    let prev: [number, number] | null = null;
    for (let t = 0; t <= 64; t++) {
      const a = (t / 64) * Math.PI * 2;
      const rr = rad * (1 + (rnd() - 0.5) * 0.15);
      const p: [number, number] = [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr];
      if (prev && rnd() > 0.25) segs.push({ x0: prev[0], y0: prev[1], x1: p[0], y1: p[1], w: 1.6, order: 0.25 + r * 0.2 + rnd() * 0.1 });
      prev = p;
    }
  }
  segs.sort((a, b) => b.order - a.order);
  g.lineCap = "round";
  for (const s of segs) {
    const G = Math.round(Math.min(0.99, s.order) * 255);
    g.strokeStyle = `rgb(255,${G},0)`;
    g.lineWidth = s.w;
    g.beginPath();
    g.moveTo(s.x0, s.y0);
    g.lineTo(s.x1, s.y1);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  cache.set(key, t);
  return t;
}

/** Material that shows a revealing crack mask (dark fissures with a hot rim). */
export function crackMaterial(tex: THREE.Texture, glow: THREE.Color) {
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    uniforms: { tMask: { value: tex }, progress: { value: 0 }, glow: { value: glow }, heat: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);} `,
    fragmentShader: `
      uniform sampler2D tMask; uniform float progress; uniform vec3 glow; uniform float heat; varying vec2 vUv;
      void main(){
        vec4 m = texture2D(tMask, vUv);
        float on = m.r * step(m.g, progress * 1.02);
        if (on < 0.02) discard;
        vec3 col = mix(vec3(0.015), glow, heat * smoothstep(0.4, 1.0, m.r));
        gl_FragColor = vec4(col, on * 0.95);
      }`,
  });
  return m;
}

/** Soft contact-shadow blob texture. */
export function blobTexture(): THREE.Texture {
  if (cache.has("blob")) return cache.get("blob")!;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, "rgba(0,0,0,0.85)");
  gr.addColorStop(0.45, "rgba(0,0,0,0.45)");
  gr.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  cache.set("blob", t);
  return t;
}
