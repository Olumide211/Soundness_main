import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode,
  VignetteEffect, DepthOfFieldEffect, GodRaysEffect, Effect, BlendFunction, KernelSize, EdgeDetectionMode } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import * as TL from './timeline.mjs';

// ---------------------------------------------------------------------------
// Modes / params
// ---------------------------------------------------------------------------
const PARAMS = new URLSearchParams(location.search);
const RENDER = PARAMS.has('render');
const FIXED_T = PARAMS.has('t') ? parseFloat(PARAMS.get('t')) : null;
const LOWRES = PARAMS.has('lowres');
const QUALITY = PARAMS.get('q') || 'high';
if (RENDER) document.body.classList.add('render');
const W = RENDER ? (LOWRES ? 960 : 1920) : window.innerWidth;
const H = RENDER ? (LOWRES ? 540 : 1080) : window.innerHeight;
const DEG = Math.PI / 180;
const { clamp, lerp, smoothstep, smootherstep, mulberry32, noise1, flicker } = TL;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------------------
// Renderer, scene, camera
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, depth: true, preserveDrawingBuffer: RENDER });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.domElement.id = 'view';
document.body.appendChild(renderer.domElement);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping; // ACES/AgX is applied by the post chain (ToneMappingEffect)
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.info.autoReset = true;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, W / H, 0.05, 2500);
camera.layers.enable(1); // layer 1 = player's body (never seen by the mirror camera)
camera.rotation.order = 'YXZ';
scene.add(camera);

const LAYER_PLAYER = 1;
const GROUPS = {
  ext: new THREE.Group(), hall: new THREE.Group(), room: new THREE.Group(), always: new THREE.Group(),
};
GROUPS.ext.name = 'EXT'; GROUPS.hall.name = 'HALL'; GROUPS.room.name = 'ROOM';
for (const g of Object.values(GROUPS)) scene.add(g);

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------
const manager = new THREE.LoadingManager();
let pending = 0; const pendingPromises = [];
function track(p) { pending++; pendingPromises.push(p); p.finally(() => pending--); return p; }
const texLoader = new THREE.TextureLoader(manager);
const gltfLoader = new GLTFLoader(manager);
const rgbeLoader = new RGBELoader(manager);
const MAX_ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());
const texCache = new Map();
function loadTex(path, srgb = false) {
  const key = path + (srgb ? '|s' : '');
  if (texCache.has(key)) return texCache.get(key);
  const t = texLoader.load(path);
  track(new Promise((res, rej) => { const img = new Image(); img.onload = res; img.onerror = rej; img.src = path; }));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = MAX_ANISO;
  texCache.set(key, t);
  return t;
}
const gltfCache = new Map();
function loadGLB(path) {
  if (!gltfCache.has(path)) gltfCache.set(path, track(gltfLoader.loadAsync(path)));
  return gltfCache.get(path);
}

// ---------------------------------------------------------------------------
// PBR material library (albedo sRGB + normal + ARM, world-unit UVs)
// ---------------------------------------------------------------------------
const TEXRES = {
  blue_plaster_weathered: '1k', castle_wall_slates: '1k', clay_roof_tiles_02: '2k', cobblestone_floor_08: '2k',
  fabric_pattern_07: '1k', medieval_wood: '1k', old_wood_floor: '2k', red_plaster_weathered: '1k', rock_face: '1k',
  roof_slates_02: '1k', snow_02: '2k', snow_field_aerial: '1k', stair_planks: '1k', stone_wall: '1k',
  weathered_planks: '1k', white_rough_plaster: '2k', wood_shutter: '1k', wool_boucle: '1k', yellow_plaster_02: '1k',
};
function texSet(name) {
  const r = TEXRES[name]; const b = `assets/textures/${name}/${name}_`;
  return { map: loadTex(b + `diff_${r}.jpg`, true), nor: loadTex(b + `nor_gl_${r}.jpg`), arm: loadTex(b + `arm_${r}.jpg`) };
}
function scaled(t, sx, sy = sx) {
  const c = t.clone(); c.repeat.set(sx, sy); c.needsUpdate = true; return c;
}
// tile: metres per texture tile (geometry UVs are in metres)
function pbr(name, { tile = 2, color = 0xffffff, normalScale = 1, roughMul = 1, snow = 0, snowThresh = 0.55, emissive, envInt = 1, side, ao = 1 } = {}) {
  const ts = texSet(name); const s = 1 / tile;
  const arm = scaled(ts.arm, s);
  const m = new THREE.MeshStandardMaterial({
    map: scaled(ts.map, s), normalMap: scaled(ts.nor, s), aoMap: arm, roughnessMap: arm, metalnessMap: arm,
    roughness: roughMul, metalness: 1, color, normalScale: new THREE.Vector2(normalScale, normalScale), aoMapIntensity: ao,
    envMapIntensity: envInt,
  });
  if (side !== undefined) m.side = side;
  if (emissive) m.emissive = new THREE.Color(emissive);
  m.name = name;
  if (snow > 0) addSnow(m, snow, snowThresh);
  return m;
}

// ---------------------------------------------------------------------------
// Global shader uniforms (time, snow, height fog)
// ---------------------------------------------------------------------------
const U = {
  uTime: { value: 0 },
  uSnowAmt: { value: 1 },
  uWind: { value: new THREE.Vector2(0.9, 0.25) },
};
let SNOW_TEX = null;
function snowTex() {
  if (!SNOW_TEX) { const t = texSet('snow_02'); SNOW_TEX = { map: t.map, nor: t.nor, arm: t.arm }; }
  return SNOW_TEX;
}
const NOISE_GLSL = /* glsl */`
float nrHash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float nrNoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(nrHash(i), nrHash(i+vec2(1,0)), u.x), mix(nrHash(i+vec2(0,1)), nrHash(i+vec2(1,1)), u.x), u.y); }
float nrFbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<4;i++){ v+=a*nrNoise(p); p*=2.03; a*=0.5; } return v; }
`;
// world-position + world-normal varyings (instancing aware)
const WP_VERT_PARS = 'varying vec3 vSnowWP; varying vec3 vSnowWN;\n';
const WP_VERT = /* glsl */`
  { vec4 swp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    swp = instanceMatrix * swp;
  #endif
  swp = modelMatrix * swp; vSnowWP = swp.xyz;
  vec3 swn = objectNormal;
  #ifdef USE_INSTANCING
    swn = mat3(instanceMatrix) * swn;
  #endif
  vSnowWN = normalize(mat3(modelMatrix) * swn); }
`;
function addSnow(mat, amount = 1, thresh = 0.55, extra = {}) {
  const st = snowTex();
  mat.userData.snow = { amount, thresh };
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.snowMap = { value: st.map }; sh.uniforms.snowNor = { value: st.nor }; sh.uniforms.snowArm = { value: st.arm };
    sh.uniforms.snowLocal = { value: amount }; sh.uniforms.snowThresh = { value: thresh };
    sh.uniforms.uSnowAmt = U.uSnowAmt;
    if (!sh.vertexShader.includes('vSnowWP')) {
      sh.vertexShader = WP_VERT_PARS + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + WP_VERT);
    }
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + (sh.fragmentShader.includes('vSnowWP') ? '' : WP_VERT_PARS) + NOISE_GLSL +
      'uniform sampler2D snowMap, snowNor, snowArm; uniform float snowLocal, snowThresh, uSnowAmt; float gSnowMask = 0.0; vec2 gSnowUV;\n')
      .replace('#include <map_fragment>', `#include <map_fragment>
        gSnowUV = vec2(vSnowWP.x, -vSnowWP.z) * 0.42;
        { float n = nrFbm(vSnowWP.xz * 1.3 + vSnowWP.y * 0.7);
          float up = vSnowWN.y + (n - 0.5) * 0.32;
          gSnowMask = smoothstep(snowThresh, snowThresh + 0.14, up) * snowLocal * uSnowAmt;
          // never inside the inn (hall + room share materials with the village)
          if (vSnowWP.x > -16.95 && vSnowWP.x < -5.38 && vSnowWP.z > 17.42 && vSnowWP.z < 31.62 && vSnowWP.y < 6.5) gSnowMask = 0.0;
          ${extra.maskCode || ''}
          vec3 sc = texture2D(snowMap, gSnowUV).rgb * vec3(0.93, 0.96, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, sc, gSnowMask); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, clamp(texture2D(snowArm, gSnowUV).g * 0.85 + 0.12, 0.0, 1.0), gSnowMask);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.0, gSnowMask);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 sn = texture2D(snowNor, gSnowUV).xyz * 2.0 - 1.0; sn.xy *= 0.8;
          vec3 snW = normalize(vec3(sn.x, sn.z, -sn.y));
          vec3 snV = normalize((viewMatrix * vec4(snW, 0.0)).xyz);
          normal = normalize(mix(normal, snV, gSnowMask)); }`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>`);
  };
  mat.customProgramCacheKey = () => 'snow' + (extra.key || '');
  return mat;
}

// ---------------------------------------------------------------------------
// Height fog: override three's fog chunks globally (exp2 * height falloff)
// ---------------------------------------------------------------------------
THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
varying float vFogDepth; varying vec3 vFogWorldPos;
#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
vFogDepth = - mvPosition.z;
{ vec4 fwp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  fwp = instanceMatrix * fwp;
#endif
#ifdef USE_BATCHING
  fwp = batchingMatrix * fwp;
#endif
  vFogWorldPos = (modelMatrix * fwp).xyz; }
#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogWorldPos;
#ifdef FOG_EXP2
uniform float fogDensity;
#else
uniform float fogNear; uniform float fogFar;
#endif
#endif`;
// fog density thickens towards the valley floor (base y=0, falloff 0.09/m)
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
#ifdef FOG_EXP2
  float fh = exp(-max(vFogWorldPos.y + 1.0, 0.0) * 0.06);
  float fd = fogDensity * mix(0.45, 1.25, fh);
  float fogFactor = 1.0 - exp(- fd * fd * vFogDepth * vFogDepth);
#else
  float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
#endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
#endif`;

// ---------------------------------------------------------------------------
// Geometry helpers — world-unit UVs (box projection) so textures tile correctly
// ---------------------------------------------------------------------------
function boxProjectUV(geo, scale = 1, offset = [0, 0, 0]) {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + offset[0], y = pos.getY(i) + offset[1], z = pos.getZ(i) + offset[2];
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i));
    let u, v;
    if (ny >= nx && ny >= nz) { u = x; v = z * (nor.getY(i) > 0 ? -1 : 1); }
    else if (nx >= nz) { u = z * (nor.getX(i) > 0 ? -1 : 1); v = y; }
    else { u = x * (nor.getZ(i) > 0 ? 1 : -1); v = y; }
    uv[i * 2] = u * scale; uv[i * 2 + 1] = v * scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}
function bx(w, h, d, { bevel = 0, uvOff } = {}) {
  let g;
  if (bevel > 0) { g = new RoundedBoxGeometry(w, h, d, 2, bevel); } else g = new THREE.BoxGeometry(w, h, d);
  return boxProjectUV(g, 1, uvOff || [0, 0, 0]);
}
// place geometry: returns transformed clone
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3();
function place(geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); _s.set(sx, sy, sz);
  _m4.compose(V3(x, y, z), _q, _s);
  return geo.clone().applyMatrix4(_m4);
}
function applyM(geo, m) { return geo.clone().applyMatrix4(m); }

// Batches of static geometry per material, flushed into single meshes
class Batch {
  constructor(group) { this.group = group; this.items = new Map(); }
  add(mat, geo) {
    if (!this.items.has(mat)) this.items.set(mat, []);
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    this.items.get(mat).push(g);
  }
  flush({ cast = true, receive = true } = {}) {
    const out = [];
    for (const [mat, list] of this.items) {
      const merged = mergeGeometries(list, false);
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = cast; mesh.receiveShadow = receive;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      this.group.add(mesh); out.push(mesh);
    }
    this.items.clear();
    return out;
  }
}

// Canvas texture helper
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = MAX_ANISO;
  return t;
}

// GLB prop helpers
function prepGLB(root, { cast = true, receive = true } = {}) {
  root.traverse(o => {
    if (o.isMesh) {
      o.castShadow = cast; o.receiveShadow = receive;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) { if (m.map) m.map.anisotropy = MAX_ANISO; }
    }
  });
  return root;
}
async function prop(name, { scale = 1, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, parent, cast = true, receive = true, node } = {}) {
  const g = await loadGLB(`assets/models/props/${name}.glb`);
  let src = g.scene;
  if (node) { src = g.scene.getObjectByName(node); }
  const o = src.clone(true);
  if (node) { o.position.set(0, 0, 0); }
  prepGLB(o, { cast, receive });
  const wrap = new THREE.Group(); wrap.add(o);
  wrap.position.set(x, y, z); wrap.rotation.set(rx, ry, rz, 'YXZ'); wrap.scale.setScalar(scale);
  if (parent) parent.add(wrap);
  return wrap;
}

// deterministic RNG for world building
const WRNG = mulberry32(1337);
const rnd = (a = 0, b = 1) => a + (b - a) * WRNG();
