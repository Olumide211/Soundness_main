// PBR ship materials (MeshPhysicalMaterial + shader patches): procedural paint scheme that
// follows the sheer, baked plating/rivet normal tiles, rust streak atlas, per-pixel wetness
// (darker, glossier and dripping for ~20 s after emerging), and the ship's own deck lamps.
import * as THREE from 'three';
import { NOISE_GLSL } from '../util/noise';
import type { ShipTextures } from './textures';
import { ATLAS_GIRTH, ATLAS_STRIPS } from './textures';
import { B_DECK_AFT_X, B_DECK_FWD_X, DECK, FORECASTLE_AFT_X, HALF_LOA, LOA, POOP_FWD_X, SHEER_BOW, SHEER_STERN, STERN_X } from '../titanicSpec';

export const MAX_LAMPS = 16;

export interface SectionUniforms {
  uPrevModel: { value: THREE.Matrix4[] };
  uPrevAge: { value: THREE.Vector3 };
  uLamps: { value: THREE.Vector4[] };
  uElectric: { value: THREE.Vector3 }; // intensity, warmth, emergency
  uTime: { value: number };
  uSeaLevel: { value: number };
  uBreakGlow: { value: number };
}
export function makeSectionUniforms(): SectionUniforms {
  return {
    uPrevModel: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] },
    uPrevAge: { value: new THREE.Vector3(5, 10, 20) },
    uLamps: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector4(0, -1000, 0, 0)) },
    uElectric: { value: new THREE.Vector3(1, 0, 0) },
    uTime: { value: 0 },
    uSeaLevel: { value: 0 },
    uBreakGlow: { value: 0 },
  };
}

export const SHIP_GLSL_COMMON = /* glsl */ `
float shipSheer(float x) { float u = x / ${HALF_LOA.toFixed(3)}; return x >= 0.0 ? ${SHEER_BOW.toFixed(3)} * u * u : ${SHEER_STERN.toFixed(3)} * u * u; }
float hullTop(float x) {
  float s = shipSheer(x);
  if (x >= ${FORECASTLE_AFT_X.toFixed(3)} || x <= ${POOP_FWD_X.toFixed(3)}) return ${DECK.B.toFixed(3)} + s + 1.2;
  if (x <= ${B_DECK_FWD_X.toFixed(3)} && x >= ${B_DECK_AFT_X.toFixed(3)}) return ${(DECK.A - 0.18).toFixed(3)} + s;
  return ${DECK.C.toFixed(3)} + s + 1.2;
}
vec3 lampColor(float warmth) { return mix(vec3(1.0, 0.62, 0.32), vec3(1.0, 0.28, 0.08), warmth); }
`;

type Kind = 'hull' | 'white' | 'deck' | 'funnel' | 'dark' | 'buff' | 'wood' | 'canvas' | 'black' | 'brass' | 'interior';

const VERT_PARS = /* glsl */ `
varying vec3 vLocalPos;
varying vec3 vLocalNormal;
varying vec3 vWorldPos2;
varying vec2 vShipUv;
`;
const VERT_MAIN = /* glsl */ `
vShipUv = uv;
vLocalPos = position;
vLocalNormal = objectNormal;
vWorldPos2 = (modelMatrix * vec4(position, 1.0)).xyz;
#ifdef USE_INSTANCING
  vLocalPos = (instanceMatrix * vec4(position, 1.0)).xyz;
  vLocalNormal = mat3(instanceMatrix) * objectNormal;
  vWorldPos2 = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
#endif
`;

function fragPars(kind: Kind): string {
  return /* glsl */ `
varying vec3 vLocalPos;
varying vec3 vLocalNormal;
varying vec3 vWorldPos2;
varying vec2 vShipUv;
uniform mat4 uPrevModel[3];
uniform vec3 uPrevAge;
uniform vec4 uLamps[${MAX_LAMPS}];
uniform vec3 uElectric;
uniform float uTime;
uniform float uSeaLevel;
uniform float uBreakGlow;
uniform vec2 uLodBand;
uniform sampler2D uDetailTex;
uniform sampler2D uAtlasTex;
uniform sampler2D uTileNormal;
${NOISE_GLSL}
${SHIP_GLSL_COMMON}
#define KIND_${kind.toUpperCase()} 1
float shipWetness(out float drip) {
  drip = 0.0;
  float wet = 0.0;
  float now = vWorldPos2.y - uSeaLevel;
  if (now < 0.0) return 1.0;
  for (int i = 0; i < 3; i++) {
    vec4 pp = uPrevModel[i] * vec4(vLocalPos, 1.0);
    if (pp.y < uSeaLevel) {
      float age = uPrevAge[i];
      float w = 1.0 - smoothstep(0.0, 22.0, age);
      wet = max(wet, w);
    }
  }
  // splash band right above the waterline
  wet = max(wet, (1.0 - smoothstep(0.0, 0.9, now)) * 0.85);
  // dripping rivulets running down while wet
  vec2 dp = vec2(vLocalPos.x * 3.1 + vLocalPos.z * 1.7, vLocalPos.y * 0.6 + uTime * 0.9);
  float streak = smoothstep(0.62, 0.95, vnoise(vec2(dp.x * 2.0, floor(dp.x * 2.0) * 0.37 + dp.y)));
  drip = streak * wet;
  return wet;
}
`;
}

const FRAG_COLOR: Record<string, string> = {
  hull: /* glsl */ `
  {
    float y = vLocalPos.y;
    float x = vLocalPos.x;
    float top = hullTop(x);
    vec2 tileUv = vec2(vShipUv.x, vShipUv.y) / 9.0;
    vec4 det = texture2D(uDetailTex, tileUv);
    // atlas: 8 strips along the length
    float xs = (x - ${STERN_X.toFixed(3)}) / ${(LOA / ATLAS_STRIPS).toFixed(4)};
    float strip = clamp(floor(xs), 0.0, ${ATLAS_STRIPS - 1}.0);
    vec2 auv = vec2(xs - strip, (strip + clamp(vShipUv.y / ${ATLAS_GIRTH.toFixed(1)}, 0.0, 0.999)) / ${ATLAS_STRIPS}.0);
    vec4 atl = texture2D(uAtlasTex, auv);
    float grime = fbm(vec2(x * 0.08, y * 0.5)) ;
    vec3 black = vec3(0.012, 0.012, 0.013) * (0.85 + 0.3 * det.y);
    vec3 red = vec3(0.30, 0.055, 0.035) * (0.85 + 0.25 * grime);
    vec3 gold = vec3(0.78, 0.55, 0.2);
    vec3 white = vec3(0.82, 0.8, 0.74);
    float bootTop = 0.42 + 0.03 * sin(x * 0.05);
    vec3 c = y < bootTop ? red : black;
    float r = y < bootTop ? 0.72 : 0.32;
    // gold line along the top of the black hull, following the sheer
    float gl = top - 0.38;
    float gm = 1.0 - smoothstep(0.0, 0.015, abs(y - gl) - 0.125);
    c = mix(c, gold, gm);
    r = mix(r, 0.35, gm);
    paintMetal = gm * 0.6;
    // rust streaks from portholes and scuppers, grime streaks
    float rust = atl.r * (0.7 + 0.6 * grime);
    float grimeS = atl.g;
    c = mix(c, vec3(0.16, 0.06, 0.025), clamp(rust * 0.75, 0.0, 0.85));
    c = mix(c, c * 0.45 + vec3(0.02, 0.018, 0.015), clamp(grimeS * 0.6, 0.0, 0.7));
    r = mix(r, 0.75, clamp(rust, 0.0, 1.0));
    // cavity darkening in seams and around rivets
    c *= mix(0.55, 1.0, det.x);
    // wet-paint roughness variation
    r *= 0.85 + 0.3 * vnoise(vec2(x * 0.7, y * 2.1));
    diffuseColor.rgb = c;
    paintRough = r;
    // interior (seen through the fracture): raw rusted steel
    if (!gl_FrontFacing) { diffuseColor.rgb = vec3(0.05, 0.035, 0.03) * (0.6 + 0.6 * grime); paintRough = 0.9; breakGlowMask = 0.6; }
  }`,
  white: /* glsl */ `
  {
    vec4 det = texture2D(uDetailTex, vec2(vLocalPos.x + vLocalPos.z * 0.7, vLocalPos.y) / 9.0);
    float g = fbm(vec2(vLocalPos.x * 0.15 + vLocalPos.z * 0.2, vLocalPos.y * 0.8));
    vec3 c = vec3(0.8, 0.78, 0.72) * (0.86 + 0.18 * g);
    c *= mix(0.7, 1.0, det.x);
    // soot near funnel tops / weathering streaks down walls
    float s = smoothstep(0.55, 0.9, vnoise(vec2(vLocalPos.x * 1.3 + vLocalPos.z, vLocalPos.y * 0.15)));
    c *= 1.0 - s * 0.18;
    diffuseColor.rgb = c;
    paintRough = 0.42 + 0.2 * g;
    if (!gl_FrontFacing) { diffuseColor.rgb = vec3(0.35, 0.33, 0.3); }
  }`,
  buff: /* glsl */ `
  {
    float g = fbm(vec2(vLocalPos.x * 0.3 + vLocalPos.z, vLocalPos.y * 0.6));
    diffuseColor.rgb = vec3(0.6, 0.36, 0.13) * (0.85 + 0.25 * g);
    paintRough = 0.45 + 0.15 * g;
  }`,
  deck: /* glsl */ `
  {
    vec4 tc = texture2D(uDetailTex, vLocalPos.xz / 8.0);
    diffuseColor.rgb = tc.rgb * vec3(0.95, 0.92, 0.88);
    paintRough = tc.a;
  }`,
  funnel: /* glsl */ `
  {
    vec4 det = texture2D(uDetailTex, vShipUv * vec2(1.0, 1.0 / 10.0));
    float h = vShipUv.y; // metres from the funnel base along the axis
    float topBlack = step(funnelBlackFrom, h);
    vec3 buffc = vec3(0.6, 0.33, 0.11) * (0.88 + 0.2 * det.y);
    vec3 blk = vec3(0.014, 0.013, 0.012);
    vec3 c = mix(buffc, blk, topBlack);
    // soot fall-off below the black top
    c *= 1.0 - 0.35 * smoothstep(funnelBlackFrom - 3.0, funnelBlackFrom, h) * (1.0 - topBlack) * det.y;
    c *= mix(0.6, 1.0, det.x);
    diffuseColor.rgb = c;
    paintRough = mix(0.42, 0.55, topBlack);
  }`,
  dark: /* glsl */ `diffuseColor.rgb = vec3(0.03, 0.028, 0.026); paintRough = 0.7;`,
  black: /* glsl */ `diffuseColor.rgb = vec3(0.012); paintRough = 0.35;`,
  wood: /* glsl */ `
  {
    vec4 bc = texture2D(uDetailTex, vShipUv / 4.0);
    diffuseColor.rgb = mix(vec3(0.33, 0.2, 0.1), vec3(0.5, 0.33, 0.17), bc.r);
    paintRough = 0.55;
  }`,
  canvas: /* glsl */ `
  {
    vec4 bc = texture2D(uDetailTex, vShipUv / 4.0);
    diffuseColor.rgb = vec3(0.62, 0.58, 0.5) * (0.82 + 0.18 * bc.g) * (0.85 + 0.2 * bc.b);
    paintRough = 0.9;
  }`,
  brass: /* glsl */ `diffuseColor.rgb = vec3(0.75, 0.55, 0.25); paintRough = 0.3; paintMetal = 1.0;`,
  interior: /* glsl */ `diffuseColor.rgb = vec3(0.06, 0.045, 0.035); paintRough = 0.85; breakGlowMask = 1.0;`,
};

export interface ShipMatOpts { kind: Kind; tex: ShipTextures; section: SectionUniforms; side?: THREE.Side; funnelBlackFrom?: number; clearcoat?: number; lodBand?: { value: THREE.Vector2 } }

export function makeShipMaterial(o: ShipMatOpts): THREE.MeshPhysicalMaterial {
  const physical = ['hull', 'white', 'funnel', 'buff', 'black'].includes(o.kind);
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.5,
    metalness: 0,
    side: o.side ?? THREE.FrontSide,
    clearcoat: physical ? (o.clearcoat ?? 0.6) : 0,
    clearcoatRoughness: 0.18,
  });
  let normalTex: THREE.Texture | null = null;
  let detail: THREE.Texture | null = null;
  let normalScale = 1.0;
  switch (o.kind) {
    case 'hull': normalTex = o.tex.hullNormal; detail = o.tex.hullDetail; normalScale = 1.0; break;
    case 'white': normalTex = o.tex.hullNormal; detail = o.tex.hullDetail; normalScale = 0.6; break;
    case 'deck': normalTex = o.tex.deckNormal; detail = o.tex.deckColor; normalScale = 1.0; break;
    case 'funnel': normalTex = o.tex.funnelNormal; detail = o.tex.funnelDetail; normalScale = 1.0; break;
    case 'wood': case 'canvas': normalTex = o.tex.boatNormal; detail = o.tex.boatColor; normalScale = 0.8; break;
    default: break;
  }
  if (normalTex) {
    m.normalMap = normalTex;
    m.normalScale.set(normalScale, normalScale);
  }
  const s = o.section;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, s, {
      uLodBand: o.lodBand ?? { value: new THREE.Vector2(0, 2) },
      uDetailTex: { value: detail ?? o.tex.hullDetail },
      uAtlasTex: { value: o.tex.hullAtlas },
      uTileNormal: { value: normalTex ?? o.tex.hullNormal },
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + VERT_MAIN);
    // normal map uv: hull/white tile by metres, deck by plan position, funnel/boat by uv
    let nUv = 'vShipUv';
    if (o.kind === 'hull') nUv = 'vShipUv / 9.0';
    if (o.kind === 'white') nUv = '(vec2(vLocalPos.x + vLocalPos.z * 0.7, vLocalPos.y) / 9.0)';
    if (o.kind === 'deck') nUv = '(vLocalPos.xz / 8.0)';
    if (o.kind === 'funnel') nUv = '(vShipUv * vec2(1.0, 0.1))';
    if (o.kind === 'wood' || o.kind === 'canvas') nUv = '(vShipUv / 4.0)';
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + fragPars(o.kind) + `\nconst float funnelBlackFrom = ${(o.funnelBlackFrom ?? 1000).toFixed(3)};\n`)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP
          vec3 mapN = texture2D( normalMap, ${nUv} ).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale;
          normal = normalize( tbn * mapN );
        #endif
      `)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        {
          // dithered LOD cross-fade: complementary 4x4 Bayer bands, so nothing pops
          ivec2 q = ivec2(gl_FragCoord.xy) & 3;
          int bi = q.x + q.y * 4;
          float bayer[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
          float th = (bayer[bi] + 0.5) / 16.0;
          if (th < uLodBand.x || th >= uLodBand.y) discard;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float paintRough = 0.5; float paintMetal = 0.0; float breakGlowMask = 0.0;
        ${FRAG_COLOR[o.kind] ?? ''}
        float drip; float wet = shipWetness(drip);
        diffuseColor.rgb *= mix(1.0, 0.55, wet);
      `)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(paintRough, paintRough * 0.3, wet);
        roughnessFactor = mix(roughnessFactor, 0.06, drip);`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = paintMetal;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec3 ln = normalize(vLocalNormal);
          if (!gl_FrontFacing) ln = -ln;
          vec3 lsum = vec3(0.0);
          for (int i = 0; i < ${MAX_LAMPS}; i++) {
            vec4 L = uLamps[i];
            if (L.w <= 0.0) continue;
            vec3 d = L.xyz - vLocalPos;
            float d2 = dot(d, d);
            float ndl = max(dot(ln, d * inversesqrt(d2)), 0.0) * 0.85 + 0.15;
            lsum += L.w * ndl / (1.0 + d2 * 0.045);
          }
          reflectedLight.directDiffuse += lsum * lampColor(uElectric.y) * uElectric.x * diffuseColor.rgb * 0.06;
          // the torn interior glows faintly (sparks, fires, failing circuits) then goes dark
          float nearBreak = 1.0 - smoothstep(0.0, 5.0, abs(vLocalPos.x - (${(-26.95).toFixed(2)})));
          totalEmissiveRadiance += vec3(1.0, 0.38, 0.08) * uBreakGlow * breakGlowMask * nearBreak * (0.3 + 0.7 * vnoise(vLocalPos.yz * 1.7 + uTime * 3.0)) * 0.14;
        }`);
    if (physical) {
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.clearcoat = mix(material.clearcoat, 1.0, wet);
        material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.04, wet);`);
    }
  };
  m.customProgramCacheKey = () => `ship-${o.kind}-${o.funnelBlackFrom ?? 0}-${physical}-${o.lodBand ? 'lod' : ''}`;
  return m;
}
