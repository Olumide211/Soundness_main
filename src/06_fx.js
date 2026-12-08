// ---------------------------------------------------------------------------
// FX: flame cards, falling snow (GPU, closed-form), chimney smoke, steam,
// breath puffs, embers, footprints. Everything is a pure function of time.
// ---------------------------------------------------------------------------
const FLAME_GEO = (() => { const g = new THREE.PlaneGeometry(1, 1, 1, 6); g.translate(0, 0.5, 0); return g; })();
const FLAME_UNI = { uBendDir: { value: V3(0, 0, 1) }, uBend: { value: 0 }, uStretch: { value: 0 }, uGutter: { value: 1 } };
function flameMaterial(seed, kind) {
  const fire = kind === 'fire';
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uSeed: { value: seed % 97 }, uFire: { value: fire ? 1 : 0 }, uIntensity: { value: fire ? 5.5 : 9.0 },
      uBendDir: FLAME_UNI.uBendDir, uBend: FLAME_UNI.uBend, uStretch: FLAME_UNI.uStretch, uGutter: FLAME_UNI.uGutter, uLocal: { value: 1 } },
    vertexShader: /* glsl */`
      uniform float uTime, uSeed, uBend, uStretch, uFire, uGutter; uniform vec3 uBendDir; varying vec2 vUv;
      void main(){
        vec3 c = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float sx = length(modelMatrix[0].xyz), sy = length(modelMatrix[1].xyz);
        vec2 size = uFire > 0.5 ? vec2(0.3 * sx, 0.55 * sy) : vec2(0.045 * sx, 0.11 * sy);
        vec3 camR = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
        float y = position.y; float h = size.y * (1.0 + uStretch) * mix(1.0, 0.55, 1.0 - uGutter);
        vec3 wp = c + camR * position.x * size.x * (1.0 - 0.35 * y) + vec3(0.0, 1.0, 0.0) * y * h;
        wp += camR * sin(uTime * (uFire > 0.5 ? 5.0 : 9.0) + uSeed * 3.1 + y * 2.0) * 0.07 * size.x * y * y;
        wp += normalize(uBendDir) * uBend * size.y * 1.6 * y * y;
        vUv = vec2(position.x + 0.5, y);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uSeed, uFire, uIntensity, uGutter; varying vec2 vUv;
      ${NOISE_GLSL}
      void main(){
        vec2 p = vUv;
        float n = nrFbm(vec2(p.x * 3.0 + uSeed, p.y * 2.2 - uTime * (uFire > 0.5 ? 3.2 : 1.6) + uSeed * 1.7));
        float dx = abs(p.x - 0.5) * 2.0;
        float w = pow(max(1.0 - p.y, 0.0), uFire > 0.5 ? 0.8 : 0.55) * (uFire > 0.5 ? (0.75 + 0.5 * n) : (0.92 + 0.1 * n));
        w *= smoothstep(0.0, uFire > 0.5 ? 0.12 : 0.22, p.y) * 0.6 + 0.4;
        float a = smoothstep(w, w * 0.35, dx);
        a *= smoothstep(0.0, 0.05, p.y);
        a *= 1.0 - smoothstep(uFire > 0.5 ? 0.45 : 0.75, 1.0, p.y + (n - 0.5) * (uFire > 0.5 ? 0.5 : 0.12));
        float core = smoothstep(0.6, 0.0, dx / max(w, 1e-3)) * smoothstep(0.85, 0.15, p.y);
        vec3 col = mix(vec3(1.0, 0.28, 0.05), vec3(1.0, 0.62, 0.22), a);
        col = mix(col, vec3(1.0, 0.9, 0.7), core * 0.8);
        if (uFire < 0.5) col = mix(col, vec3(0.35, 0.45, 1.0), smoothstep(0.18, 0.0, p.y) * 0.5);
        gl_FragColor = vec4(col * a * uIntensity * uGutter, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
}

// ---------- falling snow ------------------------------------------------------
const SNOW_N = QUALITY === 'low' ? 9000 : 18000;
const LIGHT_SLOTS = 8;
const PART_LIGHT = { pos: Array.from({ length: LIGHT_SLOTS }, () => V3()), col: Array.from({ length: LIGHT_SLOTS }, () => new THREE.Color(0, 0, 0)), amb: new THREE.Color(0.3, 0.33, 0.4) };
let snowPts, bokehPts;
function snowMaterial(bokeh) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uCam: { value: V3() }, uBox: { value: bokeh ? V3(3.2, 2.4, 3.2) : V3(44, 26, 44) }, uWind: U.uWind,
      uLPos: { value: PART_LIGHT.pos }, uLCol: { value: PART_LIGHT.col }, uAmb: { value: PART_LIGHT.amb }, uScale: { value: H / (2 * Math.tan(30 * DEG)) },
      uBokeh: { value: bokeh ? 1 : 0 }, uDensity: { value: 1 } },
    vertexShader: /* glsl */`
      attribute vec4 aSeed; uniform float uTime, uScale, uBokeh, uDensity; uniform vec3 uCam, uBox; uniform vec2 uWind;
      uniform vec3 uLPos[${LIGHT_SLOTS}]; uniform vec3 uLCol[${LIGHT_SLOTS}]; uniform vec3 uAmb;
      varying float vA; varying vec3 vCol; varying float vB;
      void main(){
        float sp = mix(0.75, 1.35, aSeed.w);
        vec3 p = aSeed.xyz * uBox;
        p.y -= uTime * sp;
        p.x += uTime * uWind.x * (0.7 + 0.6 * aSeed.y) + sin(uTime * 0.83 + aSeed.w * 40.0) * 0.45 + sin(uTime * 2.1 + aSeed.x * 60.0) * 0.08;
        p.z += uTime * uWind.y + cos(uTime * 0.71 + aSeed.z * 37.0) * 0.45;
        p = mod(p - uCam + uBox * 0.5, uBox) + uCam - uBox * 0.5;
        // no snow inside the inn
        bool inside = p.x > -17.2 && p.x < -5.1 && p.z > 17.1 && p.z < 32.2 && p.y < 14.0;
        if (aSeed.w > uDensity) inside = true;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        float size = uBokeh > 0.5 ? mix(0.010, 0.018, aSeed.w) : mix(0.012, 0.024, aSeed.w);
        gl_PointSize = clamp(size * uScale / max(d, 0.05), 1.0, uBokeh > 0.5 ? 90.0 : 18.0);
        vA = (uBokeh > 0.5 ? 0.22 : 0.85) * smoothstep(0.25, 0.7, d) * (1.0 - smoothstep(uBox.x * 0.33, uBox.x * 0.5, length(p.xz - uCam.xz)));
        vB = uBokeh;
        if (inside) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; }
        vec3 c = uAmb;
        for (int i = 0; i < ${LIGHT_SLOTS}; i++) { vec3 L = uLPos[i] - p; float dd = dot(L, L); c += uLCol[i] / (1.0 + dd * 1.2); }
        vCol = c;
      }`,
    fragmentShader: /* glsl */`
      varying float vA; varying vec3 vCol; varying float vB;
      void main(){
        vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q);
        float a = vB > 0.5 ? (smoothstep(1.0, 0.55, r) * 0.7 + smoothstep(1.0, 0.85, r) * 0.3) : smoothstep(1.0, 0.15, r);
        if (a * vA < 0.003) discard;
        gl_FragColor = vec4(vCol, a * vA);
      }`,
    transparent: true, depthWrite: false,
  });
}
function buildSnow() {
  const r = mulberry32(31337);
  const mk = (n, bokeh) => {
    const g = new THREE.BufferGeometry();
    const seeds = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) seeds[i] = r();
    g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const p = new THREE.Points(g, snowMaterial(bokeh)); p.frustumCulled = false; p.renderOrder = 10;
    GROUPS.always.add(p); return p;
  };
  snowPts = mk(SNOW_N, false);
  bokehPts = mk(90, true);
}

// ---------- billboard particle system (smoke, steam, breath, embers) ----------
// CPU computes per-instance (pos.xyz, size) + (alpha, kind) each frame from closed-form functions.
class Billboards {
  constructor(max, { additive = false, tex, group = GROUPS.always, kind = 0 } = {}) {
    this.max = max;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a0 = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); this.a0.setUsage(THREE.DynamicDrawUsage);
    this.a1 = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); this.a1.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPS', this.a0); g.setAttribute('aAK', this.a1);
    g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tex: { value: tex }, uLPos: { value: PART_LIGHT.pos }, uLCol: { value: PART_LIGHT.col }, uAmb: { value: PART_LIGHT.amb }, uTime: U.uTime },
      vertexShader: /* glsl */`
        attribute vec4 aPS; attribute vec4 aAK; varying vec2 vUv; varying float vA; varying vec3 vCol; varying float vK; varying float vRot;
        uniform vec3 uLPos[${LIGHT_SLOTS}]; uniform vec3 uLCol[${LIGHT_SLOTS}]; uniform vec3 uAmb;
        void main(){
          vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          float c = cos(aAK.z), s = sin(aAK.z);
          vec2 q = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
          vec3 wp = aPS.xyz + (camR * q.x + camU * q.y) * aPS.w;
          vUv = position.xy + 0.5; vA = aAK.x; vK = aAK.y;
          vec3 col = uAmb;
          for (int i = 0; i < ${LIGHT_SLOTS}; i++) { vec3 L = uLPos[i] - aPS.xyz; col += uLCol[i] / (1.0 + dot(L, L) * 0.9); }
          vCol = col;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tex; varying vec2 vUv; varying float vA; varying vec3 vCol; varying float vK;
        void main(){
          float t = texture2D(tex, vUv).r;
          if (vK > 2.5) { // ember: hot additive point
            float r = length(vUv - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, r);
            gl_FragColor = vec4(vec3(1.0, 0.45, 0.12) * a * vA * 6.0, a * vA); return; }
          vec3 tint = vK > 1.5 ? vec3(1.0) : (vK > 0.5 ? vec3(0.96, 0.97, 1.0) : vec3(0.78, 0.79, 0.84));
          float a = t * vA;
          if (a < 0.002) discard;
          gl_FragColor = vec4(vCol * tint, a);
        }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 8;
    group.add(this.mesh);
    this.n = 0;
  }
  begin() { this.n = 0; }
  push(x, y, z, size, alpha, kind = 0, rot = 0) {
    if (this.n >= this.max || alpha <= 0.001) return;
    const i = this.n++; this.a0.array.set([x, y, z, size], i * 4); this.a1.array.set([alpha, kind, rot, 0], i * 4);
  }
  end() { this.mesh.geometry.instanceCount = this.n; this.a0.needsUpdate = true; this.a1.needsUpdate = true; this.a0.addUpdateRange(0, this.n * 4); this.a1.addUpdateRange(0, this.n * 4); }
}
let SMOKE, PUFFS, EMBERS;
function puffTexture() {
  return canvasTex(128, 128, (c, w, h) => {
    const img = c.createImageData(w, h); const r = mulberry32(8);
    const N = 16, grid = []; for (let i = 0; i < (N + 1) * (N + 1); i++) grid.push(r());
    const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j; const g = (a, b) => grid[(b % N) * (N + 1) + (a % N)]; const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy); return lerp(lerp(g(i, j), g(i + 1, j), u), lerp(g(i, j + 1), g(i + 1, j + 1), u), v); };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = x / w - 0.5, dy = y / h - 0.5; const d = Math.sqrt(dx * dx + dy * dy) * 2;
      let n = 0, a = 0.5, f = 4; for (let o = 0; o < 4; o++) { n += a * vn(x / w * f, y / h * f); a *= 0.5; f *= 2; }
      const v = Math.max(0, 1 - d) ** 1.6 * (0.45 + 0.75 * n);
      const k = (y * w + x) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = clamp(v * 255, 0, 255); img.data[k + 3] = 255;
    }
    c.putImageData(img, 0, 0);
  }, false);
}
function buildParticles() {
  const tex = puffTexture();
  SMOKE = new Billboards(900, { tex });
  PUFFS = new Billboards(500, { tex });
  EMBERS = new Billboards(160, { tex, additive: true });
}
function updateSmoke(T, camPos, ext) {
  SMOKE.begin();
  if (ext) {
    const wind = U.uWind.value;
    for (const s of DYN.smoke) {
      if (s.pos.distanceTo(camPos) > 140) continue;
      const N = 26, life = 6.0; const r = mulberry32(Math.floor(s.seed * 13));
      const offs = []; for (let i = 0; i < N; i++) offs.push(r());
      for (let i = 0; i < N; i++) {
        const age = ((T * s.rate + i * life / N + offs[i] * 0.3) % life);
        const k = age / life;
        const x = s.pos.x + wind.x * Math.pow(age, 1.25) * 0.42 + Math.sin(age * 0.9 + i) * 0.35 * k + (offs[i] - 0.5) * 0.3 * k;
        const z = s.pos.z + wind.y * Math.pow(age, 1.25) * 0.42 + Math.cos(age * 0.7 + i * 2) * 0.3 * k;
        const y = s.pos.y + age * 0.55 - age * age * 0.01;
        const size = 0.55 + age * 0.62;
        const alpha = smoothstep(0, 0.1, k) * (1 - smoothstep(0.35, 1.0, k)) * 0.3;
        SMOKE.push(x, y, z, size, alpha, 0, offs[i] * 6 + age * 0.15);
      }
    }
    // mulled wine steam
    for (const p of MARKET.steam) {
      for (let i = 0; i < 14; i++) {
        const life = 2.2; const age = (T + i * life / 14) % life; const k = age / life;
        SMOKE.push(p.x + Math.sin(age * 3 + i) * 0.05 + wind.x * age * 0.15, p.y + age * 0.42, p.z + Math.cos(age * 2.6 + i) * 0.05, 0.12 + age * 0.22, smoothstep(0, 0.15, k) * (1 - smoothstep(0.4, 1, k)) * 0.35, 1, i + age);
      }
    }
  }
  SMOKE.end();
}
function updateEmbers(T, groupsVisible) {
  EMBERS.begin();
  for (const f of FIRES) {
    if (!groupsVisible[f.group]) continue;
    for (let i = 0; i < 26; i++) {
      const r = mulberry32(i * 31 + (f.group === 'room' ? 7 : 3));
      const life = 1.4 + r() * 1.6; const age = (T + r() * life) % life; const k = age / life;
      const x = f.pos.x + (r() - 0.5) * 0.5 + Math.sin(age * 4 + i) * 0.05 * age;
      const z = f.pos.z + (r() - 0.5) * 0.25 + Math.cos(age * 3 + i) * 0.05 * age;
      const y = f.pos.y + 0.1 + age * (0.45 + r() * 0.4);
      EMBERS.push(x, y, z, 0.012 + r() * 0.01, (1 - k) * smoothstep(0, 0.1, k) * FLAME_UNI.uGutter.value, 3);
    }
  }
  EMBERS.end();
}

// ---------- footprints --------------------------------------------------------
let PRINTS = null;
function footprintTextures() {
  const W = 128, Hh = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = Hh; const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, Hh);
  ctx.filter = 'blur(5px)'; ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(W * 0.5, Hh * 0.32, W * 0.3, Hh * 0.22, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(W * 0.5, Hh * 0.76, W * 0.24, Hh * 0.15, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(W * 0.33, Hh * 0.4, W * 0.32, Hh * 0.3);
  const hd = ctx.getImageData(0, 0, W, Hh).data;
  const alpha = canvasTex(W, Hh, (cc) => { cc.drawImage(c, 0, 0); }, false);
  const nor = canvasTex(W, Hh, (cc) => {
    const img = cc.createImageData(W, Hh); const h = (x, y) => hd[((clamp(y, 0, Hh - 1)) * W + clamp(x, 0, W - 1)) * 4] / 255;
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * 3.0, dy = (h(x, y + 1) - h(x, y - 1)) * 3.0;
      const n = V3(dx, -dy, 1).normalize(); const k = (y * W + x) * 4;
      img.data[k] = (n.x * 0.5 + 0.5) * 255; img.data[k + 1] = (n.y * 0.5 + 0.5) * 255; img.data[k + 2] = (n.z * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
    }
    cc.putImageData(img, 0, 0);
  }, false);
  return { alpha, nor };
}
function buildFootprints() {
  const list = [];
  for (const v of TL.VILLAGERS) {
    if (v.interior) continue;
    for (const fc of TL.villagerFootContacts(v)) {
      const fresh = freshSnowAt(fc.x, fc.z);
      if (fresh < 0.35) continue;
      list.push({ ...fc, fresh });
    }
  }
  // dog paw prints
  const st = snowTex(); const ft = footprintTextures();
  const m = new THREE.MeshStandardMaterial({ map: scaled(st.map, 0.25), color: 0x6a7590, alphaMap: ft.alpha, transparent: true, normalMap: ft.nor, normalScale: new THREE.Vector2(3.2, 3.2), roughness: 0.75, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const g = new THREE.PlaneGeometry(0.14, 0.31); g.rotateX(-Math.PI / 2);
  const im = new THREE.InstancedMesh(g, m, Math.max(1, list.length)); im.receiveShadow = true; im.frustumCulled = false; im.renderOrder = 2;
  GROUPS.ext.add(im);
  PRINTS = { mesh: im, list };
}
const _pm = new THREE.Matrix4(), _pq = new THREE.Quaternion(), _ps = V3(), _pp = V3();
function updateFootprints(T) {
  if (!PRINTS) return;
  const { mesh, list } = PRINTS;
  list.forEach((p, i) => {
    const vis = T >= p.t ? smoothstep(p.t, p.t + 0.12, T) : 0;
    _pp.set(p.x, TL.groundY(p.x, p.z) + 0.012, p.z);
    _pq.setFromAxisAngle(V3(0, 1, 0), p.heading + Math.PI);
    _ps.set(p.side * vis, 1, vis * (0.92 + 0.16 * p.fresh));
    _pm.compose(_pp, _pq, _ps); mesh.setMatrixAt(i, _pm);
  });
  mesh.instanceMatrix.needsUpdate = true;
}
