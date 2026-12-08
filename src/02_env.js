// ---------------------------------------------------------------------------
// Environment: HDRI sky + IBL, sun, fog, terrain with trampled-path mask,
// Carpathian mountain backdrop
// ---------------------------------------------------------------------------
const pmrem = new THREE.PMREMGenerator(renderer);
const ENV = { dusk: null, night: null, skyTex: null };
const HDR_RES = QUALITY === 'low' ? '1k' : '2k';
async function loadEnvironment() {
  const sky = await track(rgbeLoader.loadAsync(`assets/hdri/winter_lake_01_${HDR_RES}.hdr`));
  sky.mapping = THREE.EquirectangularReflectionMapping;
  ENV.skyTex = sky;
  // both environment PMREMs come from 1k sources so they share one size (swapping them never recompiles shaders)
  let envSrc = sky;
  if (HDR_RES !== '1k') { envSrc = await track(rgbeLoader.loadAsync('assets/hdri/winter_lake_01_1k.hdr')); envSrc.mapping = THREE.EquirectangularReflectionMapping; }
  ENV.dusk = pmrem.fromEquirectangular(envSrc).texture;
  const night = await track(rgbeLoader.loadAsync('assets/hdri/blaubeuren_church_square_1k.hdr'));
  night.mapping = THREE.EquirectangularReflectionMapping;
  ENV.night = pmrem.fromEquirectangular(night).texture;
  scene.background = sky;
  scene.environment = ENV.dusk;
  // rotate so the bright overcast sun-glow sits low behind the southern mountains (+Z)
  scene.backgroundRotation.set(0, -2.2, 0);
  scene.environmentRotation.set(0, -2.2, 0);
}

// Sun (low, warm→blue), shadow casting over the village; fades out at sunset
const sun = new THREE.DirectionalLight(0xffc896, 2.0);
sun.position.set(-38, 22, 60);
sun.target.position.set(0, 0, 2);
sun.castShadow = true;
sun.shadow.mapSize.set(QUALITY === 'low' ? 1024 : 2048, QUALITY === 'low' ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 5, far: 160 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
GROUPS.ext.add(sun); GROUPS.ext.add(sun.target);
// cold sky fill (very soft) – complements IBL, keeps night readable
const skyFill = new THREE.HemisphereLight(0x8fa6cf, 0x1a1d26, 0.25);
GROUPS.always.add(skyFill);

scene.fog = new THREE.FogExp2(0x5c6a80, 0.012);

// ---------- ground mask (fresh snow = 1, trampled cobbles = 0) -------------
const MASK_EXT = 72; // covers x,z in [-72, 72]
const maskCanvas = document.createElement('canvas'); maskCanvas.width = maskCanvas.height = 1024;
(() => {
  const ctx = maskCanvas.getContext('2d');
  const S = 1024 / (2 * MASK_EXT);
  const P = (x, z) => [(x + MASK_EXT) * S, (z + MASK_EXT) * S];
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1024, 1024);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const stroke = (pts, width, alpha = 1, blur = 6) => {
    ctx.save(); ctx.filter = `blur(${blur}px)`; ctx.strokeStyle = `rgba(0,0,0,${alpha})`; ctx.lineWidth = width * S;
    ctx.beginPath(); pts.forEach(([x, z], i) => { const [a, b] = P(x, z); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); }); ctx.stroke(); ctx.restore();
  };
  const blob = (x, z, r, alpha = 1, blur = 8) => { ctx.save(); ctx.filter = `blur(${blur}px)`; ctx.fillStyle = `rgba(0,0,0,${alpha})`; const [a, b] = P(x, z); ctx.beginPath(); ctx.arc(a, b, r * S, 0, Math.PI * 2); ctx.fill(); ctx.restore(); };
  // north road: trampled wheel tracks + centre, camera walks on the right edge in fresh snow near the square
  stroke([[-1.2, -70], [-1.0, -40], [-1.4, -24], [-1.8, -14], [-3.0, -9], [-4.5, -5]], 2.2, 0.95);
  stroke([[1.1, -70], [0.8, -40], [0.4, -26]], 1.2, 0.6);
  // square: ring of trampled snow around the stalls + tree (leaving the NE corner fresh)
  stroke([[-4.5, -5], [-5.2, 0], [-4.8, 5.5], [-1.5, 8.5], [1.0, 11], [0.5, 20], [-0.6, 30], [-0.4, 40]], 3.4, 0.95);
  stroke([[-5.2, 0], [-1.0, 3.6], [3.5, 5.2], [6.6, 4.8]], 2.6, 0.9);
  stroke([[-4.5, -5], [-6.5, -7.8], [-9, -9.2]], 2.0, 0.8);
  stroke([[6.6, 4.8], [7.0, 0.5], [6.4, -2.6], [7.2, -6.6]], 1.6, 0.75);
  stroke([[1.0, 11], [-3.5, 21], [-4.6, 21]], 1.8, 0.9);          // to the inn door
  for (const [x, z, r] of [[-3, 0.6, 3.4], [-6.0, -5.2, 2.0], [-6.2, 1.2, 2.0], [-5.6, 6.4, 1.8], [6.8, 4.6, 1.8], [-3.6, -5.6, 1.6]]) blob(x, z, r, 0.85);
  // doorsteps
  for (const hh of TL.HOUSES) blob(hh.fx + hh.nx * 0.9, hh.fz + hh.nz * 0.9, 0.9, 0.6, 5);
  // keep a fresh-snow corridor where the camera walks 8–15 s (pristine behind the player)
  ctx.save(); ctx.filter = 'blur(10px)'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3.2 * S; ctx.beginPath();
  [[-0.2, -12.2], [0.35, -10.8], [1.45, -8.1], [2.35, -6.45], [3.15, -4.95], [3.6, -3.2]].forEach(([x, z], i) => { const [a, b] = P(x, z); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); });
  ctx.stroke();
  // and along the hooded villager's trail, so their prints read crisply beside our own (absent) ones
  ctx.lineWidth = 2.4 * S; ctx.beginPath();
  [[0.9, -11.6], [2.0, -9.4], [3.0, -7.3], [3.8, -5.8], [4.6, -4.4], [5.4, -3.0]].forEach(([x, z], i) => { const [a, b] = P(x, z); i ? ctx.lineTo(a, b) : ctx.moveTo(a, b); });
  ctx.stroke(); ctx.restore();
  // noise breakup
  const img = ctx.getImageData(0, 0, 1024, 1024); const d = img.data; const r = mulberry32(99);
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 24; d[i] = d[i + 1] = d[i + 2] = clamp(d[i] + n, 0, 255); }
  ctx.putImageData(img, 0, 0);
})();
const maskTex = new THREE.CanvasTexture(maskCanvas); maskTex.colorSpace = THREE.NoColorSpace; maskTex.wrapS = maskTex.wrapT = THREE.ClampToEdgeWrapping;
// CPU sampler of the mask (for footprint visibility)
const maskData = maskCanvas.getContext('2d').getImageData(0, 0, 1024, 1024).data;
function freshSnowAt(x, z) {
  const u = Math.floor((x + MASK_EXT) / (2 * MASK_EXT) * 1023), v = Math.floor((z + MASK_EXT) / (2 * MASK_EXT) * 1023);
  if (u < 0 || v < 0 || u > 1023 || v > 1023) return 1;
  return maskData[(v * 1024 + u) * 4] / 255;
}

// ---------- terrain ---------------------------------------------------------
function buildTerrain() {
  // radial-ish resolution: fine grid in the village, coarser outside
  const size = 420, seg = 210;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    // compress the grid towards the centre (finer near village)
    let x = pos.getX(i), z = pos.getZ(i);
    const k = (v) => Math.sign(v) * Math.pow(Math.abs(v) / (size / 2), 1.6) * (size / 2);
    x = k(x); z = k(z) + 10;
    pos.setXYZ(i, x, TL.groundY(x, z), z);
  }
  geo.computeVertexNormals();
  boxProjectUV(geo, 1);
  // world-space UVs for top faces (x, -z)
  const uv = geo.attributes.uv; for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i), -pos.getZ(i));
  const cob = texSet('cobblestone_floor_08');
  const s = 1 / 2.6;
  const mat = new THREE.MeshStandardMaterial({ map: scaled(cob.map, s), normalMap: scaled(cob.nor, s), aoMap: scaled(cob.arm, s), roughnessMap: scaled(cob.arm, s), metalnessMap: scaled(cob.arm, s), metalness: 1, roughness: 1, normalScale: new THREE.Vector2(1.2, 1.2) });
  const st = snowTex(); const fieldT = texSet('snow_field_aerial');
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.snowMap = { value: st.map }; sh.uniforms.snowNor = { value: st.nor }; sh.uniforms.snowArm = { value: st.arm };
    sh.uniforms.fieldMap = { value: fieldT.map }; sh.uniforms.fieldNor = { value: fieldT.nor };
    sh.uniforms.maskTex = { value: maskTex }; sh.uniforms.uSnowAmt = U.uSnowAmt;
    sh.vertexShader = WP_VERT_PARS + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + WP_VERT);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + WP_VERT_PARS + NOISE_GLSL +
      `uniform sampler2D snowMap, snowNor, snowArm, fieldMap, fieldNor, maskTex; uniform float uSnowAmt; float gM; vec2 gUV; float gFar;\n`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        gUV = vec2(vSnowWP.x, -vSnowWP.z) * 0.45;
        vec2 muv = (vSnowWP.xz + ${MASK_EXT.toFixed(1)}) / ${(2 * MASK_EXT).toFixed(1)};
        float inMask = step(0.0, muv.x) * step(muv.x, 1.0) * step(0.0, muv.y) * step(muv.y, 1.0);
        float fresh = mix(1.0, texture2D(maskTex, muv).r, inMask);
        float cobAO = texture2D(aoMap, vAoMapUv).r;
        float n = nrFbm(vSnowWP.xz * 0.9);
        // trampled: snow survives in the cracks between cobbles + patchy slush
        float slush = smoothstep(0.55, 0.85, (1.0 - cobAO) * 1.6 + n * 0.5) * 0.85 + smoothstep(0.62, 0.8, n) * 0.5;
        gM = clamp(max(smoothstep(0.25, 0.75, fresh + (n - 0.5) * 0.35), slush), 0.0, 1.0);
        gFar = smoothstep(25.0, 70.0, length(vSnowWP.xz - vec2(0.0, 10.0)));
        vec3 sc = texture2D(snowMap, gUV).rgb * vec3(0.94, 0.965, 1.0);
        vec3 fc = texture2D(fieldMap, vSnowWP.xz * 0.012).rgb;
        sc = mix(sc, mix(sc, fc * 1.05, 0.65), gFar);
        diffuseColor.rgb = mix(diffuseColor.rgb * 0.62, sc, gM);   // wet dark cobbles where trampled`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor * 0.55, clamp(texture2D(snowArm, gUV).g * 0.85 + 0.12, 0.0, 1.0), gM);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = 0.0;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 sn = texture2D(snowNor, gUV).xyz * 2.0 - 1.0;
          vec3 fn = texture2D(fieldNor, vSnowWP.xz * 0.012).xyz * 2.0 - 1.0; sn = normalize(mix(sn, fn, gFar * 0.6));
          vec3 snW = normalize(vec3(sn.x, sn.z, -sn.y));
          vec3 snV = normalize((viewMatrix * vec4(snW, 0.0)).xyz);
          vec3 geoV = normalize((viewMatrix * vec4(vSnowWN, 0.0)).xyz);
          normal = normalize(mix(normal, normalize(mix(geoV, snV, 0.9)), gM)); }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>`);
  };
  mat.customProgramCacheKey = () => 'ground';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true; mesh.name = 'terrain';
  GROUPS.ext.add(mesh);
  return mesh;
}

// ---------- Carpathian backdrop -------------------------------------------
function ridge(x) { return 1 - Math.abs(Math.sin(x)); }
const _mh = (() => { const r = mulberry32(4242); const N = 256; const g = new Float32Array(N * N); for (let i = 0; i < N * N; i++) g[i] = r(); return { N, g }; })();
function vnoise2(x, y) {
  const { N, g } = _mh; const i = Math.floor(x), j = Math.floor(y); const fx = x - i, fy = y - j;
  const at = (a, b) => g[((b % N + N) % N) * N + ((a % N + N) % N)];
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return lerp(lerp(at(i, j), at(i + 1, j), u), lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
}
function mountainH(theta, r) {
  // broad Carpathian massifs: ridged 2D fbm in world space, higher to the south (behind the church)
  const x = Math.cos(theta) * r, z = Math.sin(theta) * r;
  // (octaves limited to what the backdrop mesh can resolve: finer detail only aliased into needle peaks)
  let h = 0, a = 1, f = 1 / 430, w = 1;
  for (let o = 0; o < 4; o++) {
    const n = 1 - Math.abs(vnoise2(x * f + o * 17.3, z * f - o * 9.1) * 2 - 1);
    h += a * n * n * w; w = clamp(n * 1.3, 0.45, 1); a *= 0.48; f *= 2.0;
  }
  h = Math.pow(h / 1.2, 1.3) * 0.85 + 0.15 * vnoise2(x / 900, z / 900);
  const rr = smoothstep(250, 460, r) * (1 - smoothstep(800, 990, r) * 0.3);
  const south = 0.7 + 0.5 * Math.max(0, Math.cos(theta - Math.PI / 2));
  return h * 230 * rr * south + smoothstep(240, 330, r) * 35;
}
function buildMountains() {
  const nT = QUALITY === 'low' ? 300 : 560, nR = 72;
  const pos = [], idx = [];
  for (let j = 0; j <= nR; j++) {
    const r = 240 + Math.pow(j / nR, 1.3) * 760;
    for (let i = 0; i <= nT; i++) {
      const th = i / nT * Math.PI * 2;
      const x = Math.cos(th) * r, z = Math.sin(th) * r + 10;
      pos.push(x, mountainH(th, r) + TL.groundY(Math.cos(th) * 200, Math.sin(th) * 200 + 10) * smoothstep(400, 240, r) - 6, z);
    }
  }
  for (let j = 0; j < nR; j++) for (let i = 0; i < nT; i++) {
    const a = j * (nT + 1) + i, b = a + 1, c = a + nT + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  const uvs = new Float32Array(pos.length / 3 * 2);
  for (let i = 0; i < pos.length / 3; i++) { uvs[i * 2] = pos[i * 3] * 0.02; uvs[i * 2 + 1] = pos[i * 3 + 2] * 0.02 + pos[i * 3 + 1] * 0.02; }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  const rock = texSet('rock_face'), fld = texSet('snow_field_aerial');
  const mat = new THREE.MeshStandardMaterial({ map: rock.map, normalMap: rock.nor, roughnessMap: rock.arm, aoMap: rock.arm, metalness: 0, roughness: 1, normalScale: new THREE.Vector2(1.6, 1.6) });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.fieldMap = { value: fld.map }; sh.uniforms.fieldNor = { value: fld.nor };
    sh.vertexShader = WP_VERT_PARS + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + WP_VERT);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + WP_VERT_PARS + NOISE_GLSL + 'uniform sampler2D fieldMap, fieldNor; float gM;\n')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float n = nrFbm(vSnowWP.xz * 0.01);
        gM = smoothstep(0.42, 0.7, vSnowWN.y + (n - 0.5) * 0.45 + smoothstep(120.0, 260.0, vSnowWP.y) * 0.25);
        vec3 fc = texture2D(fieldMap, vSnowWP.xz * 0.004).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.55, 0.57, 0.62), fc * vec3(0.95, 0.97, 1.03), gM);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, normalize((viewMatrix * vec4(vSnowWN, 0.0)).xyz), gM * 0.6));`);
  };
  mat.customProgramCacheKey = () => 'mountain';
  const mesh = new THREE.Mesh(geo, mat); mesh.name = 'mountains';
  mesh.receiveShadow = false; mesh.castShadow = false;
  GROUPS.ext.add(mesh);
  return mesh;
}

// last warm glow behind the mountains (soft additive gradient card far away)
let glowCard;
function buildGlow() {
  const t = canvasTex(256, 128, (c, w, h) => {
    const g = c.createRadialGradient(w / 2, h, 4, w / 2, h, w * 0.55);
    g.addColorStop(0, 'rgba(255,170,110,1)'); g.addColorStop(0.35, 'rgba(255,120,80,0.55)'); g.addColorStop(1, 'rgba(60,40,80,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
  const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, color: 0xffffff });
  glowCard = new THREE.Mesh(new THREE.PlaneGeometry(900, 300), m);
  glowCard.position.set(-180, 60, 820); glowCard.lookAt(0, 60, 0);
  glowCard.renderOrder = -1;
  GROUPS.ext.add(glowCard);
}
