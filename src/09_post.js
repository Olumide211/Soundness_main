// ---------------------------------------------------------------------------
// Post: N8AO -> Bloom + God rays -> DOF -> exposure / AgX / grade / vignette -> SMAA + grain + overlay text
// ---------------------------------------------------------------------------
const MODEL_LABEL = "Opus 5.5";
let composer, n8ao, bloom, godrays, dof, dofPass, gradeFx, finalFx, smaa, raySource, mainPass;
class ExposureEffect extends Effect {
  constructor() {
    super('Exposure', /* glsl */`uniform float exposure; void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){ outputColor = vec4(inputColor.rgb * exposure, inputColor.a); }`,
      { uniforms: new Map([['exposure', new THREE.Uniform(1)]]) });
  }
}
class GradeEffect extends Effect {
  constructor() {
    super('Grade', /* glsl */`
      uniform float amber; uniform float vig; uniform float lift;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
        vec3 c = inputColor.rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        // split toning: teal shadows / warm highlights outside; amber inside
        vec3 shT = mix(vec3(0.86, 1.0, 1.08), vec3(1.06, 0.98, 0.86), amber);
        vec3 hiT = mix(vec3(1.06, 1.0, 0.94), vec3(1.08, 0.97, 0.84), amber);
        c *= mix(shT, hiT, smoothstep(0.05, 0.6, l));
        // gentle S-curve + saturation
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.25);
        float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l2), c, mix(0.92, 1.05, amber));
        c += lift * vec3(0.012, 0.016, 0.024);
        // vignette
        vec2 q = uv - 0.5; q.x *= 1.15;
        float v = smoothstep(0.85, 0.2, length(q) * 1.25);
        c *= mix(1.0, v, vig);
        outputColor = vec4(clamp(c, 0.0, 1.0), inputColor.a);
      }`, { uniforms: new Map([['amber', new THREE.Uniform(0)], ['vig', new THREE.Uniform(0.55)], ['lift', new THREE.Uniform(1)]]) });
  }
}
class FinalEffect extends Effect {
  constructor(overlayTex) {
    super('Final', /* glsl */`
      uniform float seed; uniform float grain; uniform float black; uniform sampler2D overlay;
      float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031 + seed * 0.00731); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
        vec3 c = inputColor.rgb * (1.0 - black);
        // seeded film grain (luma-weighted, stronger in the mids)
        float g = (h21(floor(gl_FragCoord.xy) + seed * 17.0) + h21(floor(gl_FragCoord.xy) + vec2(71.0, 13.0) - seed * 3.1) - 1.0);
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        c += g * grain * (1.0 - black) * (0.35 + 0.65 * smoothstep(0.0, 0.35, l) * (1.0 - smoothstep(0.6, 1.0, l)));
        vec4 o = texture2D(overlay, uv);
        c = mix(c, o.rgb, o.a);
        outputColor = vec4(max(c, 0.0), 1.0);
      }`, { uniforms: new Map([['seed', new THREE.Uniform(0)], ['grain', new THREE.Uniform(0.035)], ['black', new THREE.Uniform(0)], ['overlay', new THREE.Uniform(overlayTex)]]) });
  }
}

// overlay canvas (HUD text, title, credit) composited inside WebGL so captured frames contain it
const OVL = { canvas: document.createElement('canvas'), tex: null, last: '' };
OVL.canvas.width = W; OVL.canvas.height = H;
OVL.tex = new THREE.CanvasTexture(OVL.canvas); OVL.tex.colorSpace = THREE.NoColorSpace; OVL.tex.flipY = true; OVL.tex.premultiplyAlpha = false; OVL.tex.generateMipmaps = false; OVL.tex.minFilter = THREE.LinearFilter;
function drawOverlay(T) {
  const E = TL.EVENTS;
  const hudA = FREE.on ? 0 : smoothstep(E.hudObjectiveIn, E.hudObjectiveIn + 0.9, T) * (1 - smoothstep(31.5, 33.5, T));
  const restA = FREE.on ? 0 : smoothstep(E.hudRest, E.hudRest + 0.6, T) * (1 - smoothstep(E.hudOutBy - 1.6, E.hudOutBy - 0.05, T));
  const titleA = smoothstep(E.titleIn[0], E.titleIn[0] + 0.9, T);
  const creditA = smoothstep(E.creditIn[0], E.creditIn[1], T) * 0.6;
  const key = [hudA, restA, titleA, creditA].map(v => v.toFixed(3)).join(',');
  if (key === OVL.last) return;
  OVL.last = key;
  const c = OVL.canvas.getContext('2d'); const s = H / 1080;
  c.clearRect(0, 0, W, H);
  if (!FREE.on && T >= E.cut) { c.fillStyle = '#000'; c.fillRect(0, 0, W, H); } // opaque black card: glow blends cleanly
  const pm = (a) => a; // straight alpha; premultiplied in the composite below
  // HUD objective (top-left)
  for (const [txt, a] of [['Reach the inn before nightfall', hudA], ['Rest', restA]]) {
    if (a <= 0.001) continue;
    c.save();
    c.globalAlpha = pm(a);
    c.font = `500 ${Math.round(30 * s)}px Cinzel`;
    c.letterSpacing = `${(2.2 * s).toFixed(1)}px`;
    c.textBaseline = 'top';
    c.shadowColor = 'rgba(0,0,0,0.75)'; c.shadowBlur = 10 * s; c.shadowOffsetY = 1 * s;
    // small diamond marker + rule
    c.fillStyle = 'rgba(230,214,180,0.95)';
    const x = 70 * s, y = 62 * s;
    c.beginPath(); c.moveTo(x, y + 14 * s); c.lineTo(x + 7 * s, y + 7 * s); c.lineTo(x + 14 * s, y + 14 * s); c.lineTo(x + 7 * s, y + 21 * s); c.closePath(); c.fill();
    c.fillStyle = 'rgba(240,232,214,0.96)';
    c.fillText(txt, x + 30 * s, y);
    c.globalAlpha = pm(a * 0.55);
    c.fillRect(x + 30 * s, y + 46 * s, Math.min(c.measureText(txt).width, 420 * s), 1.2 * s);
    c.restore();
  }
  if (titleA > 0.001) {
    c.save();
    c.globalAlpha = titleA;
    c.font = `${Math.round(150 * s)}px "UnifrakturMaguntia"`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.letterSpacing = `${(4 * s).toFixed(1)}px`;
    c.shadowColor = 'rgba(150,185,255,0.32)'; c.shadowBlur = 44 * s;
    c.fillStyle = 'rgba(234,231,224,1)';
    c.fillText('NO REFLECTION', W / 2, H * 0.47);
    c.restore();
  }
  if (creditA > 0.001) {
    c.save();
    c.globalAlpha = creditA;
    c.font = `400 ${Math.round(26 * s)}px Cinzel`;
    c.letterSpacing = `${(9 * s).toFixed(1)}px`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = 'rgba(236,232,222,1)';
    c.fillText(`Breeze × ${MODEL_LABEL}`, W / 2 + 4.5 * s, H * 0.62);
    c.restore();
  }
  OVL.tex.needsUpdate = true;
}

function buildPost() {
  composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
  mainPass = new RenderPass(scene, camera);
  composer.addPass(mainPass);
  n8ao = new N8AOPostPass(scene, camera, W, H);
  Object.assign(n8ao.configuration, { aoRadius: 1.4, distanceFalloff: 0.7, intensity: 2.4, halfRes: true, aoSamples: QUALITY === 'low' ? 8 : 12, denoiseSamples: 6, denoiseRadius: 8, gammaCorrection: false, color: new THREE.Color(0, 0, 0) });
  composer.addPass(n8ao);
  bloom = new BloomEffect({ mipmapBlur: true, intensity: 0.75, luminanceThreshold: 1.25, luminanceSmoothing: 0.4, radius: 0.62, levels: 6 });
  // god-ray source: a soft disk we move (low sun behind the mountains, later moonlight beyond the room window)
  const rsMat = new THREE.MeshBasicMaterial({ color: 0xffc89a, transparent: true, depthWrite: false, fog: false });
  raySource = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), rsMat);
  raySource.frustumCulled = false;
  godrays = new GodRaysEffect(camera, raySource, { resolutionScale: 0.5, density: 0.92, decay: 0.93, weight: 0.32, exposure: 0.42, samples: 48, clampMax: 1.0, blur: true });
  composer.addPass(new EffectPass(camera, bloom, godrays));
  dof = new DepthOfFieldEffect(camera, { worldFocusDistance: 3, worldFocusRange: 1.2, bokehScale: 3.5, resolutionScale: 0.75 });
  dofPass = new EffectPass(camera, dof); dofPass.enabled = false;
  composer.addPass(dofPass);
  const exposureFx = new ExposureEffect();
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
  gradeFx = new GradeEffect();
  composer.addPass(new EffectPass(camera, exposureFx, tone, gradeFx));
  smaa = new SMAAEffect({ preset: SMAAPreset.HIGH, edgeDetectionMode: EdgeDetectionMode.COLOR });
  finalFx = new FinalEffect(OVL.tex);
  composer.addPass(new EffectPass(camera, smaa, finalFx));
  POST.exposureFx = exposureFx;
}
const POST = {};
function updatePost(T, C, vis) {
  globalThis.__detTime = T;
  POST.exposureFx.uniforms.get('exposure').value = STATE.exposure;
  gradeFx.uniforms.get('amber').value = STATE.grade;
  gradeFx.uniforms.get('lift').value = 1 - STATE.grade * 0.7;
  finalFx.uniforms.get('seed').value = Math.round(T * 30) % 997;
  finalFx.uniforms.get('black').value = (!FREE.on && T >= TL.EVENTS.cut) ? 1 : 0;
  // DOF on the key and the mirror
  const dAmt = (FREE.on || window.__noDOF) ? 0 : C.dof;
  dofPass.enabled = dAmt > 0.01;
  if (dofPass.enabled) {
    let focus = C.focus, range = C.focus < 1.5 ? 0.35 : 1.0;
    if (T > 47) { // focus on the mirror's glass plane (its reflection must stay sharp)
      const fz = Math.cos(C.yaw * DEG) * Math.cos(C.pitch * DEG);
      focus = clamp((TL.INN.mirror.z - C.z) / Math.max(0.35, fz), 1.5, 6); range = 1.4;
    }
    dof.cocMaterial.worldFocusDistance = focus;
    dof.cocMaterial.worldFocusRange = lerp(6, range, dAmt);
    dof.bokehScale = 3.6 * dAmt;
  }
  // god rays: sun early, then moonlight through the room window
  const rs = raySource;
  if (false && vis.ext && T < 30) {
    const dir = sun.position.clone().sub(sun.target.position).normalize();
    rs.position.copy(camera.position).addScaledVector(dir, 600); rs.scale.setScalar(26);
    rs.material.color.setRGB(1.0, 0.78, 0.55).multiplyScalar(1.4 * (1 - smoothstep(18, 29, T)));
    godrays.godRaysMaterial.uniforms.weight.value = 0.3;
  } else if (vis.room) {
    const W0 = TL.INN.window; rs.position.set(W0.x - 2.5, TL.INN.room.floor + 6.5, W0.z + 7); rs.scale.setScalar(1.6);
    rs.material.color.setRGB(0.55, 0.68, 1.0).multiplyScalar(0.9);
    godrays.godRaysMaterial.uniforms.weight.value = 0.22;
  } else { rs.material.color.setRGB(0, 0, 0); }
}
