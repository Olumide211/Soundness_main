// Orchestrates loading (with progress), the world, the stateless timeline, cameras, UI, audio,
// adaptive quality and the QA hooks (window.__qa).
import * as THREE from 'three';
import { Pipeline, PARTICLE_LAYER } from './post/pipeline';
import { Sky } from './sky/sky';
import { makeStars } from './sky/stars';
import { Ocean } from './ocean/ocean';
import { OceanFFT } from './ocean/fft';
import { PlanarReflection, REFLECT_LAYER } from './ocean/reflection';
import { buildHalfBreadthTable } from './ocean/mask';
import { seaParamsFor } from './ocean/spectrum';
import { setSeaState, getWaves, waterHeight, gerstnerHeight } from './ocean/sampleWater';
import { activeRipples, rippleSpeed, RippleSource, RIPPLE_GLSL } from './ocean/ripples';
import { GERSTNER_GLSL } from './ocean/gerstnerShared';
import { WAKE_GLSL, setWakeProvider, wakeEmitters, WakeEmitter } from './ocean/wakes';
import { bakeShipTextures, ShipTextures } from './ship/textures';
import { Ship, poseMatrix } from './ship/ship';
import { initKeys, compartmentLevels, bowPose, EV, electrical, trimDeg } from './timeline/keys';
import { shipSecondsAt, parseClock, timelineAt, TIMELINE_LENGTH, clockAt } from './timeline/shipTime';
import { BREAK_X, STEM_X, STERN_X, FUNNEL_TOP_Y, FUNNEL_BLACK_TOP, deckY, FUNNEL_X } from './titanicSpec';
import { Collector } from './ship/collector';
import { buildSuperstructure, SuperResult } from './ship/superstructure';
import { buildMasts, addRigging, MastInfo } from './ship/masts';
import { buildRunningGear, sternNameMesh } from './ship/runningGear';
import { buildFracture } from './ship/fracture';
import { porthLayout, openingsFromWindows, streakSources, ShipLights } from './ship/portholes';
import { FunnelRig, FUNNEL_IMPACT_S, funnelCentre } from './ship/funnels';
import { WireSet } from './ship/wires';
import { makeShipMaterial } from './ship/materials';
import { Lifeboats } from './ship/lifeboats';
import { makeSharedParticleUniforms, ParticleSystem } from './fx/particles';
import { buildEventFx, rocketLight, RocketInfo } from './fx/events';
import { Debris } from './fx/debris';
import { Ice, DeckIce } from './ice/ice';
import { People } from './people/people';
import { CameraRig, CamMode } from './camera/cameraRig';
import { UI } from './ui/ui';
import { AudioSystem } from './audio/audio';
import { AdaptiveQuality, PRESETS, QualityName, QualitySettings } from './quality/quality';
import { dimensionAudit } from './qa/dimensions';

export interface Params { t: number | null; cam: string; quality: string; freeze: boolean; debug: string }
export function readParams(): Params {
  const q = new URLSearchParams(location.search);
  const t = q.get('t');
  return { t: t ? timelineAt(parseClock(t)) : null, cam: q.get('cam') ?? 'cinematic', quality: q.get('quality') ?? 'high', freeze: q.get('freeze') === '1', debug: q.get('debug') ?? '' };
}

const BASE_EXPOSURE = 2.6;

export class App {
  renderer!: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 40000);
  rig!: CameraRig;
  pipeline!: Pipeline;
  sky = new Sky();
  stars = makeStars();
  ocean!: Ocean;
  fft!: OceanFFT;
  reflection!: PlanarReflection;
  tex!: ShipTextures;
  ship!: Ship;
  starCube!: THREE.WebGLCubeRenderTarget;
  superInfo!: SuperResult;
  masts!: MastInfo[];
  lights!: ShipLights;
  funnels!: FunnelRig;
  wireSets: WireSet[] = [];
  boats!: Lifeboats;
  fxShared = makeSharedParticleUniforms();
  fx: ParticleSystem[] = [];
  rockets: RocketInfo[] = [];
  plungePoint = new THREE.Vector3();
  debris!: Debris;
  ice!: Ice;
  deckIce = new DeckIce();
  people!: People;
  ui!: UI;
  audio!: AudioSystem;
  rocketSpot = new THREE.SpotLight(0xfff4e8, 0, 0, 0.6, 0.6, 2);
  hemi = new THREE.HemisphereLight(0x2a3850, 0x050608, 0.06);
  adaptive = new AdaptiveQuality();
  qualityName: QualityName = 'high';
  quality: QualitySettings = PRESETS.high;
  params = readParams();
  t = 0;
  playing = true;
  speed = 1;
  exposureUser = 1;
  private scrubbed = true;
  private impactBowM = new THREE.Matrix4();
  private wakeTmp: WakeEmitter[] = [];
  private rippleTmp: RippleSource[] = [];
  private floodNow = new Float32Array(16);
  private floodPrev = new Float32Array(16);
  private rocketV = new THREE.Vector4();
  private lastNow = 0;
  private loaderEl!: HTMLElement;
  private fadeEl!: HTMLElement;
  private envDirty = true;
  private pmrem!: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private skyScene = new THREE.Scene();
  private cyanPts!: THREE.Points;
  frameLog: number[] = [];

  constructor(private host: HTMLElement, readonly modelLabel: string) {}

  private async progress(f: number, label: string): Promise<void> {
    const bar = this.loaderEl.querySelector('.pb div') as HTMLElement;
    (this.loaderEl.querySelector('.l') as HTMLElement).textContent = label;
    bar.style.width = `${Math.round(f * 100)}%`;
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  }

  async start(): Promise<void> {
    this.loaderEl = document.createElement('div');
    this.loaderEl.className = 'loader';
    this.loaderEl.innerHTML = `<div class="t">✦ NIGHT OF APRIL 15</div><div class="pb"><div></div></div><div class="l"></div>`;
    document.body.appendChild(this.loaderEl);
    const r = new THREE.WebGLRenderer({ antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance', alpha: false, preserveDrawingBuffer: this.params.freeze });
    r.setPixelRatio(this.params.freeze ? 1 : Math.min(window.devicePixelRatio, 2));
    r.setSize(window.innerWidth, window.innerHeight);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = true;
    this.renderer = r;
    this.host.appendChild(r.domElement);
    await this.progress(0.02, 'Solving hydrostatics');
    initKeys();
    this.pipeline = new Pipeline(r);
    this.rig = new CameraRig(this.camera);
    // ---------- ship geometry ----------
    await this.progress(0.04, 'Laying out portholes & superstructure');
    const superCol = new Collector();
    this.superInfo = buildSuperstructure(superCol);
    this.masts = buildMasts(superCol);
    buildRunningGear(superCol);
    buildFracture(superCol);
    const openings = porthLayout().concat(openingsFromWindows(this.superInfo.windows));
    this.tex = await bakeShipTextures(r, streakSources(openings), (f, l) => this.progress(f, l));
    await this.progress(0.4, 'Lofting hull (400 × 96)');
    this.ship = new Ship(this.tex);
    this.ship.build({ extra: [(c) => c.merge(superCol)] }, { stations: 400, girth: 96 });
    this.ship.setLamps(this.superInfo.lamps);
    this.scene.add(this.ship.root);
    this.lights = new ShipLights(openings);
    for (const m of this.lights.meshes) (m.section === 0 ? this.ship.bow : this.ship.stern).add(m.mesh);
    const fmats = new Map<number, THREE.Material>();
    this.funnels = new FunnelRig((i, kind) => {
      const sec = i < 3 ? 'bow' : 'stern';
      if (kind === 'shell') {
        if (!fmats.has(i)) fmats.set(i, makeShipMaterial({ kind: 'funnel', tex: this.tex, section: this.ship.uniforms[sec], funnelBlackFrom: FUNNEL_TOP_Y[i] - deckY('boat', FUNNEL_X[i]) - FUNNEL_BLACK_TOP }));
        return fmats.get(i)!;
      }
      return this.ship.material(sec, kind === 'dark' ? 'black' : 'brass');
    });
    for (const g of this.funnels.groups) this.ship.root.add(g);
    this.ship.bow.add(this.funnels.stayWires[0].mesh);
    this.ship.stern.add(this.funnels.stayWires[1].mesh);
    const rigBow = new WireSet(2048), rigStern = new WireSet(1024);
    addRigging(rigBow, this.masts, 'bow');
    addRigging(rigStern, this.masts, 'stern');
    rigBow.commit(); rigStern.commit();
    this.ship.bow.add(rigBow.mesh);
    this.ship.stern.add(rigStern.mesh);
    // railings as wires (3 rail lines + stanchions)
    const rails = new Map<string, WireSet>([['bow', new WireSet(6000, new THREE.Color(0.55, 0.53, 0.49))], ['stern', new WireSet(6000, new THREE.Color(0.55, 0.53, 0.49))]]);
    for (const path of this.superInfo.railPaths) {
      const sec = path[0].x >= BREAK_X ? 'bow' : 'stern';
      const w = rails.get(sec)!;
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i], b = path[i + 1];
        for (const h of [0.35, 0.7, 1.07]) w.add(a.clone().setY(a.y + h), b.clone().setY(b.y + h), h > 1 ? 0.03 : 0.014);
        const n = Math.max(1, Math.round(a.distanceTo(b) / 1.5));
        for (let k = 0; k < n; k++) { const p = a.clone().lerp(b, k / n); w.add(p, p.clone().setY(p.y + 1.07), 0.022); }
      }
    }
    for (const [sec, w] of rails) { w.commit(); (sec === 'bow' ? this.ship.bow : this.ship.stern).add(w.mesh); }
    this.wireSets.push(rigBow, rigStern, this.funnels.stayWires[0], this.funnels.stayWires[1], rails.get('bow')!, rails.get('stern')!);
    const nameMesh = sternNameMesh();
    nameMesh.layers.enable(REFLECT_LAYER);
    this.ship.stern.add(nameMesh);
    await this.progress(0.5, 'Lifeboats & davits');
    this.boats = new Lifeboats(this.tex);
    this.scene.add(this.boats.group);
    this.wireSets.push(this.boats.falls);
    setWakeProvider(this.boats.wakeProvider);
    // ---------- ocean ----------
    await this.progress(0.58, 'Ocean spectrum & FFT cascades');
    this.fft = new OceanFFT(r, seaParamsFor(0));
    this.ocean = new Ocean(this.quality.oceanGrid);
    this.ocean.setWaves(setSeaState(0));
    const u = this.ocean.material.uniforms;
    u.uHalfBreadth.value = buildHalfBreadthTable();
    u.uFoamTex.value = this.tex.foam;
    u.uDisp1.value = this.fft.cascades[1].textures[0];
    u.uDisp2.value = this.fft.cascades[2].textures[0];
    u.uSlope0.value = this.fft.cascades[0].textures[1];
    u.uSlope1.value = this.fft.cascades[1].textures[1];
    u.uSlope2.value = this.fft.cascades[2].textures[1];
    const su = this.sky.material.uniforms;
    for (const k of ['uNGP', 'uGC', 'uGY']) u[k].value.copy(su[k].value);
    // share sky uniforms with the ocean (same objects)
    for (const k of ['uStarBright', 'uHaze', 'uAurora', 'uSkyTime', 'uRocket']) u[k] = su[k];
    this.scene.add(this.ocean.mesh);
    this.reflection = new PlanarReflection(window.innerWidth, window.innerHeight);
    this.sky.mesh.layers.enable(REFLECT_LAYER);
    this.stars.layers.enable(REFLECT_LAYER);
    this.scene.add(this.sky.mesh, this.stars);
    // star cube for glitter
    this.starCube = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
    u.uStarCube.value = this.starCube.texture;
    this.renderStarCube();
    this.pmrem = new THREE.PMREMGenerator(r);
    const skyClone = new THREE.Mesh(this.sky.mesh.geometry, this.sky.material);
    skyClone.frustumCulled = false;
    skyClone.onBeforeRender = this.sky.mesh.onBeforeRender;
    this.skyScene.add(skyClone);
    // ---------- ice, fx, debris, people ----------
    await this.progress(0.68, 'Iceberg & growlers');
    this.ice = new Ice();
    this.scene.add(this.ice.group);
    this.ship.bow.add(this.deckIce.mesh);
    await this.progress(0.75, 'Particles, rockets, splashes');
    this.fxShared.uWaveA = u.uWaveA;
    this.fxShared.uWaveB = u.uWaveB;
    this.fxShared.uWaterTime = u.uWaterTime;
    const fx = buildEventFx(this.fxShared, this.boats, this.funnels);
    this.fx = fx.systems;
    this.rockets = fx.rockets;
    this.plungePoint.copy(fx.plunge);
    for (const s of this.fx) this.scene.add(s.mesh);
    await this.progress(0.85, 'Debris field');
    this.debris = new Debris({ uWaveA: u.uWaveA, uWaveB: u.uWaveB, uWaterTime: u.uWaterTime }, fx.plunge);
    this.scene.add(this.debris.group);
    await this.progress(0.9, 'People');
    this.people = new People();
    this.people.mesh.layers.enable(REFLECT_LAYER);
    this.scene.add(this.people.mesh);
    // ---------- lights ----------
    this.rocketSpot.castShadow = true;
    this.rocketSpot.shadow.mapSize.set(this.quality.shadowSize, this.quality.shadowSize);
    this.rocketSpot.shadow.bias = -0.0004;
    this.rocketSpot.shadow.normalBias = 0.05;
    this.rocketSpot.shadow.radius = 3;
    this.scene.add(this.rocketSpot, this.rocketSpot.target, this.hemi);
    this.scene.fog = new THREE.FogExp2(0x05070a, 0.00006);
    // debug: cyan markers for buoyant sample points off the surface
    this.cyanPts = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0x00ffff, size: 8, sizeAttenuation: false, toneMapped: false, fog: false, depthTest: false, depthWrite: false }));
    this.cyanPts.frustumCulled = false;
    this.cyanPts.layers.set(PARTICLE_LAYER);
    this.cyanPts.renderOrder = 999;
    this.scene.add(this.cyanPts);
    // ---------- UI, audio ----------
    this.audio = new AudioSystem(this.camera, this.scene);
    this.scene.add(this.camera);
    this.ui = new UI({
      setTime: (T) => this.setTime(T),
      togglePlay: () => { this.playing = !this.playing; this.scrubbed = true; },
      setSpeed: (s) => { this.speed = s; },
      setCam: (m) => this.setCam(m),
      setSea: (v) => this.setSea(v),
      setFog: (v) => this.setFog(v),
      setStars: (v) => { this.sky.material.uniforms.uStarBright.value = v; (this.stars.material as THREE.ShaderMaterial).uniforms.uStarBright.value = v; this.renderStarCube(); this.envDirty = true; },
      setAurora: (on) => { this.sky.material.uniforms.uAurora.value = on ? 1 : 0; this.envDirty = true; },
      setExposure: (v) => { this.exposureUser = v; },
      setQuality: (q) => this.applyQuality(q as QualityName),
      setMute: (m) => this.audio.setMuted(m),
      restart: () => { this.setTime(0); this.playing = true; },
      userGesture: () => { if (!this.params.freeze) void this.audio.init(); },
    }, `Breeze × ${this.modelLabel}`);
    this.rig.attach(r.domElement);
    this.setFog(0.35);
    this.applyQuality((['low', 'medium', 'high', 'ultra'].includes(this.params.quality) ? this.params.quality : 'high') as QualityName);
    if (this.params.debug === 'clip') { u.uDebugClip.value = 1; }
    const hide = new URLSearchParams(location.search).get('hide')?.split(',') ?? [];
    const hideMap: Record<string, THREE.Object3D[]> = { ocean: [this.ocean.mesh], fx: this.fx.map((f) => f.mesh), debris: [this.debris.group], people: [this.people.mesh], boats: [this.boats.group], ice: [this.ice.group], ship: [this.ship.root], sky: [this.sky.mesh, this.stars] };
    for (const h of hide) for (const o of hideMap[h] ?? []) o.visible = false;
    if (hide.includes('fx')) for (const f of this.fx) f.setTime = () => {};
    this.setCam(this.params.cam as CamMode);
    await this.progress(1, 'Ready');
    this.loaderEl.style.opacity = '0';
    setTimeout(() => this.loaderEl.remove(), 1300);
    // intro: fade in from black; UI after 3 s
    this.fadeEl = document.createElement('div');
    this.fadeEl.className = 'fade';
    document.body.appendChild(this.fadeEl);
    if (this.params.freeze) { this.fadeEl.style.display = 'none'; this.ui.show(); }
    else { requestAnimationFrame(() => { this.fadeEl.style.opacity = '0'; }); setTimeout(() => this.ui.show(), 3000); }
    window.addEventListener('resize', () => this.resize());
    this.resize();
    if (this.params.t !== null) this.t = this.params.t;
    this.installQA();
    if (this.params.freeze) {
      this.playing = false;
      this.renderFrame(0);
      this.renderFrame(0);
    } else {
      const loop = (now: number) => {
        const raw = this.lastNow ? (now - this.lastNow) / 1000 : 0;
        const dt = raw ? Math.min(0.1, raw) : 1 / 60;
        if (raw) this.adaptive.logFrame(raw);
        this.lastNow = now;
        this.renderFrame(dt);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
    (window as unknown as { __app: App }).__app = this;
    (window as unknown as { __wh: typeof waterHeight }).__wh = waterHeight;
    (window as unknown as { __gh: typeof waterHeight }).__gh = gerstnerHeight;
    (window as unknown as { __ready: boolean }).__ready = true;
  }

  // ---------------- controls ----------------
  setTime(T: number, allowPreStrike = false): void { this.t = THREE.MathUtils.clamp(T, allowPreStrike ? -6 : 0, TIMELINE_LENGTH); this.scrubbed = true; this.rig.snap(); }
  setCam(m: CamMode): void {
    if (!['cinematic', 'orbit', 'free', 'lifeboat', 'profile', 'top'].includes(m)) m = 'cinematic';
    this.rig.setMode(m);
    if (m === 'profile' || m === 'top') { this.playing = false; }
  }
  setSea(v: number): void {
    const w = setSeaState(v);
    this.ocean.setWaves(w);
    this.fft.setParams(seaParamsFor(v));
    const u = this.ocean.material.uniforms;
    u.uWhitecap.value = THREE.MathUtils.smoothstep(v, 0.35, 0.9);
    u.uSeaRough.value = v;
  }
  setFog(v: number): void {
    this.ocean.material.uniforms.uFogDensity.value = THREE.MathUtils.lerp(0.00003, 0.00045, v * v);
    this.sky.material.uniforms.uHaze.value = v;
    (this.stars.material as THREE.ShaderMaterial).uniforms.uHaze.value = v;
    (this.scene.fog as THREE.FogExp2).density = THREE.MathUtils.lerp(0.00002, 0.0003, v * v);
    this.envDirty = true;
  }
  applyQuality(name: QualityName): void {
    this.qualityName = name;
    this.ui?.setQuality(name);
    this.adaptive.level = 0;
    this.applyQualitySettings(PRESETS[name]);
  }
  private applyQualitySettings(base: QualitySettings): void {
    const q = this.adaptive.apply(base);
    const gridChanged = q.oceanGrid[0] !== this.quality.oceanGrid[0];
    this.quality = q;
    this.pipeline.samples = q.msaa;
    this.pipeline.renderScale = q.renderScale;
    this.pipeline.settings.ao = q.ao;
    this.reflection.scale = q.reflectionScale;
    this.ocean.material.uniforms.uSSR.value = q.ssr ? 1 : 0;
    this.fxShared.uCountScale.value = q.particles;
    this.debris.uniforms.uCountScale.value = Math.min(1, q.particles * 1.2);
    this.people.uniforms.uCountScale.value = Math.min(1, 0.4 + q.particles);
    if (this.rocketSpot.shadow.mapSize.x !== q.shadowSize) {
      this.rocketSpot.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      this.rocketSpot.shadow.map?.dispose();
      this.rocketSpot.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    if (gridChanged) {
      const old = this.ocean.mesh.geometry;
      const g = new THREE.PlaneGeometry(1, 1, q.oceanGrid[0], q.oceanGrid[1]);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + 0.5, p.getY(i) + 0.5, 0);
      this.ocean.mesh.geometry = g;
      old.dispose();
    }
    this.resize();
  }
  private renderStarCube(): void {
    const starScene = new THREE.Scene();
    const s2 = makeStars();
    (s2.material as THREE.ShaderMaterial).uniforms.uStarBright.value = this.sky.material.uniforms.uStarBright.value * 1.4;
    (s2.material as THREE.ShaderMaterial).uniforms.uPixel.value = 1.5;
    starScene.add(s2);
    new THREE.CubeCamera(0.1, 100, this.starCube).update(this.renderer, starScene);
    s2.geometry.dispose();
    (s2.material as THREE.Material).dispose();
  }
  private updateEnvironment(): void {
    if (!this.envDirty) return;
    this.envDirty = false;
    const cubeRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
    const cc = new THREE.CubeCamera(0.1, 100, cubeRT);
    const sb = this.sky.material.uniforms.uRocket.value.w;
    this.sky.material.uniforms.uRocket.value.w = 0;
    cc.update(this.renderer, this.skyScene);
    this.sky.material.uniforms.uRocket.value.w = sb;
    this.envRT?.dispose();
    this.envRT = this.pmrem.fromCubemap(cubeRT.texture);
    cubeRT.dispose();
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 10.0;
  }

  resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    const pr = this.renderer.getPixelRatio();
    this.pipeline.setSize(w * pr, h * pr);
    this.reflection.setSize(this.pipeline.width, this.pipeline.height);
    this.rig.aspect = w / h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    (this.stars.material as THREE.ShaderMaterial).uniforms.uPixel.value = pr * this.pipeline.renderScale;
    this.ocean.material.uniforms.uResolution.value.set(this.pipeline.width, this.pipeline.height);
    this.fxShared.uResolution.value.set(this.pipeline.width, this.pipeline.height);
  }

  /** Ship centre for cameras / audio: the intact ship, then the stern section, then the plunge. */
  shipCentre(S: number): THREE.Vector3 {
    if (S < EV.breakup) return new THREE.Vector3().setFromMatrixPosition(this.ship.bowMatrix);
    if (S < EV.sternGone) return new THREE.Vector3(-80, 0, 0).applyMatrix4(this.ship.sternMatrix);
    return this.plungePoint.clone();
  }

  // ---------------- per-frame ----------------
  renderFrame(dt: number): void {
    if (this.playing && !this.params.freeze) {
      this.t += dt * this.speed;
      if (this.t >= TIMELINE_LENGTH) { this.t = TIMELINE_LENGTH; this.playing = false; }
    }
    if (!this.params.freeze && this.adaptive.tick(dt)) this.applyQualitySettings(PRESETS[this.qualityName]);
    const T = this.t;
    const S = shipSecondsAt(T);
    this.updateWorld(T, S);
    // camera
    const refs = {
      shipPos: () => this.shipCentre(S),
      bowMatrix: this.ship.bowMatrix,
      sternMatrix: this.ship.sternMatrix,
      boatMatrix: (id: string) => this.boats.boats.find((b) => b.spec.id === id)!.matrix,
      boatPos: (id: string) => this.boats.boats.find((b) => b.spec.id === id)!.worldPos,
      plunge: () => this.plungePoint,
    };
    this.rig.update(T, this.params.freeze ? 0 : dt, refs, this.params.freeze || this.scrubbed);
    const cam = this.rig.active as THREE.PerspectiveCamera;
    this.updateRenderUniforms(T, S, cam);
    // audio
    const underwater = cam.position.y < waterHeight(cam.position.x, cam.position.z, T) - 0.05;
    const fun = new THREE.Vector3(funnelCentre(FUNNEL_X[1], deckY('boat', FUNNEL_X[1]), FUNNEL_TOP_Y[1]), FUNNEL_TOP_Y[1], 0).applyMatrix4(this.ship.bowMatrix);
    const pov = this.boats.boats.filter((b) => b.inWater && b.rowing > 0.05).sort((a, b) => a.worldPos.distanceTo(cam.position) - b.worldPos.distanceTo(cam.position))[0];
    this.audio.update(T, this.scrubbed, this.playing, {
      listenerPos: cam.position.clone(), shipPos: this.shipCentre(S), bowPos: new THREE.Vector3(80, 0, 0).applyMatrix4(this.ship.bowMatrix),
      sternPos: new THREE.Vector3(-110, 5, 0).applyMatrix4(this.ship.sternMatrix), funnelPos: fun,
      rocketPos: new THREE.Vector3(this.rocketV.x, this.rocketV.y, this.rocketV.z), plungePos: this.plungePoint,
      nearestBoat: pov ? pov.worldPos : null, rowing: pov ? pov.rowing : 0, underwater,
      steam: THREE.MathUtils.smoothstep(S, EV.steam, EV.steam + 60) * (1 - THREE.MathUtils.smoothstep(S, parseClock('00:40'), parseClock('00:45'))),
      crowd: THREE.MathUtils.smoothstep(S, parseClock('00:30'), parseClock('01:30')) * (S < EV.sternGone ? 1 : 0),
      flooding: THREE.MathUtils.smoothstep(S, parseClock('02:05'), parseClock('02:15')) * (S < EV.sternGone ? 1 : 0),
      shipAlive: S < EV.sternGone ? 1 : 0,
    });
    this.scrubbed = false;
    // render
    this.pipeline.settings.dof = this.rig.mode === 'cinematic';
    this.pipeline.settings.focus = this.rig.focus;
    this.pipeline.settings.aperture = this.rig.aperture;
    // eye adaptation: after the blackout the night slowly becomes readable again
    const adapt = 1 + 1.8 * THREE.MathUtils.smoothstep(T, timelineAt(EV.blackout), timelineAt(EV.blackout) + 7);
    this.pipeline.settings.exposure = BASE_EXPOSURE * this.exposureUser * adapt;
    const c = this.pipeline.compMat.uniforms;
    c.uGrainT.value = T;
    c.uUnder.value = underwater ? 1 : 0;
    c.uGodI.value = underwater ? this.rocketV.w * 40 : 0;
    if (underwater && this.rocketV.w > 0) {
      const sp = new THREE.Vector3(this.rocketV.x, this.rocketV.y, this.rocketV.z).project(cam);
      c.uGodLight.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5, 0);
    }
    const debugClip = this.params.debug === 'clip';
    c.uDebugRaw.value = debugClip ? 1 : 0;
    this.pipeline.settings.grain = debugClip ? 0 : 0.022;
    this.pipeline.settings.bloom = debugClip || new URLSearchParams(location.search).has('nobloom') ? 0 : 0.22;
    this.pipeline.settings.vignette = debugClip ? 0 : 0.35;
    this.pipeline.settings.ca = debugClip ? 0 : 0.004;
    for (const w of this.wireSets) w.setCamera(cam, this.pipeline.height);
    this.updateEnvironment();
    const ou = this.ocean.material.uniforms;
    this.pipeline.render(this.scene, cam, {
      reflection: () => {
        this.reflection.render(this.renderer, this.scene, cam);
        ou.uReflMatrix.value.copy(this.reflection.textureMatrix);
        ou.uReflection.value = this.reflection.target.texture;
      },
      beforeWater: (col, depth) => { ou.uSceneColor.value = col; ou.uSceneDepth.value = depth; this.fxShared.uDepth.value = depth; },
    });
    this.ui.update(T, this.playing, this.rig.mode);
    this.frameLog.push(dt * 1000);
    if (this.frameLog.length > 120) this.frameLog.shift();
    if (this.frameLog.length % 15 === 0) {
      const avg = this.frameLog.reduce((a, b) => a + b, 0) / this.frameLog.length;
      this.ui.fps(`${(1000 / Math.max(avg, 1e-3)).toFixed(0)} fps · ${avg.toFixed(1)} ms · ${this.pipeline.info.calls} draws · ${(this.pipeline.info.triangles / 1e6).toFixed(2)} M tris · q:${this.qualityName}${this.adaptive.level ? '-' + this.adaptive.level : ''}`);
    }
  }

  private updateWorld(T: number, S: number): void {
    this.ship.update(S, T, shipSecondsAt);
    poseMatrix(bowPose(FUNNEL_IMPACT_S), this.impactBowM);
    this.funnels.update(S, T, this.ship.bowMatrix, this.ship.sternMatrix, this.impactBowM, this.ship.root);
    this.boats.update(S, T, this.ship.bowMatrix, this.ship.sternMatrix, this.camera.position);
    compartmentLevels(S, this.floodNow);
    compartmentLevels(shipSecondsAt(T - 0.5), this.floodPrev);
    const [ei] = electrical(S);
    for (const lu of this.lights.uniforms) {
      for (let c = 0; c < 16; c++) { lu.uFlood.value[c] = this.floodNow[c]; lu.uFloodRate.value[c] = Math.max(0.02, (this.floodNow[c] - this.floodPrev[c]) / 0.5); }
      lu.uElectric.value.copy(this.ship.uniforms.bow.uElectric.value);
      lu.uTime.value = T;
    }
    this.ice.update(T, this.camera.position);
    this.deckIce.update(T);
    const vortex = THREE.MathUtils.smoothstep(T, timelineAt(EV.sternGone) - 1, timelineAt(EV.sternGone) + 2) * Math.exp(-Math.max(0, T - timelineAt(EV.sternGone)) / 14);
    this.debris.update(T, this.ship.bowMatrix, this.ship.sternMatrix, vortex * 1.2);
    this.people.update(T, this.ship.bowMatrix, this.ship.sternMatrix, this.boats.boats.map((b) => b.matrix));
    for (const s of this.fx) s.setTime(T);
    this.scene.updateMatrixWorld();
    // global electrical decay also dims the ship-glow terms
    this.fxShared.uElectric.value = ei;
    this.people.uniforms.uElectric.value = ei;
    this.ocean.material.uniforms.uVortex.value.set(this.plungePoint.x, this.plungePoint.z, vortex, 32);
  }

  private updateRenderUniforms(T: number, S: number, cam: THREE.Camera): void {
    const u = this.ocean.material.uniforms;
    this.fft.update(T);
    u.uWaterTime.value = T;
    this.sky.material.uniforms.uSkyTime.value = T;
    (this.stars.material as THREE.ShaderMaterial).uniforms.uTime.value = T;
    u.uSecInv.value[0].copy(this.ship.bowMatrix).invert();
    u.uSecInv.value[1].copy(this.ship.sternMatrix).invert();
    u.uSecRange.value[0].set(BREAK_X - 2.5, STEM_X + 1);
    u.uSecRange.value[1].set(STERN_X - 1, BREAK_X + 2.5);
    for (let c = 0; c < 16; c++) u.uFloodLevels.value[c] = this.floodNow[c];
    // ripples & wakes
    activeRipples(T, this.rippleTmp);
    u.uRippleCount.value = this.rippleTmp.length;
    this.rippleTmp.forEach((r, i) => { u.uRippleA.value[i].set(r.x, r.z, r.t0, r.amp); u.uRippleB.value[i].set(r.k, r.sigma, r.life, rippleSpeed(r.k) * 0.5); });
    wakeEmitters(T, this.wakeTmp);
    u.uWakeCount.value = this.wakeTmp.length;
    this.wakeTmp.forEach((w, i) => { u.uWakeA.value[i].set(w.x, w.z, w.dx, w.dz); u.uWakeB.value[i].set(w.speed, w.amp, w.s ?? 0, 0); });
    u.uBoatCount.value = this.boats.boats.length;
    this.boats.boats.forEach((b, i) => {
      u.uBoatInv.value[i].copy(b.matrix).invert();
      const dd = b.spec.kind === 'lifeboat' ? [4.57, 1.38, 1.22] : b.spec.kind === 'cutter' ? [3.8, 1.06, 1.0] : [4.1, 1.2, 0.95];
      u.uBoatDim.value[i].set(dd[0], dd[1], dd[2], b.afloat > 0 || b.worldPos.y < 4 ? 1 : 0);
    });
    // rocket light (pooled, shadow-casting) + sky glow + water glints
    rocketLight(this.rockets, T, this.rocketV);
    const I = this.rocketV.w;
    const centre = this.shipCentre(S);
    if (I > 0) {
      this.rocketSpot.position.set(this.rocketV.x, this.rocketV.y, this.rocketV.z);
      this.rocketSpot.target.position.copy(centre);
      const d = this.rocketSpot.position.distanceTo(centre);
      this.rocketSpot.angle = Math.min(1.2, Math.atan(175 / d) + 0.05);
      this.rocketSpot.intensity = 1.6e5 * I;
      this.rocketSpot.shadow.camera.near = Math.max(10, d - 200);
      this.rocketSpot.shadow.camera.far = d + 250;
      this.rocketSpot.visible = true;
    } else { this.rocketSpot.intensity = 0; this.rocketSpot.visible = false; }
    this.sky.material.uniforms.uRocket.value.copy(this.rocketV);
    this.fxShared.uRocket.value.copy(this.rocketV);
    this.debris.uniforms.uRocket.value.copy(this.rocketV);
    this.people.uniforms.uRocket.value.copy(this.rocketV);
    (this.stars.material as THREE.ShaderMaterial).uniforms.uFadeLight.value = Math.min(1, I * 2);
    const [ei] = electrical(S);
    const glow = new THREE.Vector3(0, 12, 0).applyMatrix4(S < EV.breakup ? this.ship.bowMatrix : this.ship.sternMatrix);
    this.fxShared.uShipGlow.value.set(glow.x, glow.y, glow.z, ei);
    this.people.uniforms.uShipGlow.value.set(glow.x, glow.y, glow.z, ei);
    u.uShipGlow.value.set(glow.x, glow.z, 140, ei * Math.max(0, Math.min(1, (glow.y + 15) / 15)));
    const lan = this.boats.lights;
    for (let i = 0; i < 8; i++) {
      if (i < 6) {
        u.uLights.value[i].set(lan[i].position.x, lan[i].position.y, lan[i].position.z, lan[i].intensity * 0.6);
        u.uLightCols.value[i].setRGB(1.0, 0.62, 0.32);
        this.debris.uniforms.uLights.value[i].copy(u.uLights.value[i]);
        this.people.uniforms.uLights.value[i].copy(u.uLights.value[i]);
      } else if (i === 6) {
        u.uLights.value[i].set(this.rocketV.x, this.rocketV.y, this.rocketV.z, I * 9e4);
        u.uLightCols.value[i].setRGB(1.0, 0.97, 0.92);
      } else u.uLights.value[i].set(0, 0, 0, 0);
    }
    this.fxShared.uTime.value = T;
    // debug clip: cyan markers where a buoyant object's sample point is > 5 cm off the surface
    if (this.params.debug === 'clip') {
      const bad = this.buoyancyCheck(T, cam).bad;
      // a fresh geometry each frame (the number of failing points changes)
      this.cyanPts.geometry.dispose();
      this.cyanPts.geometry = new THREE.BufferGeometry().setFromPoints(bad);
      this.cyanPts.visible = bad.length > 0;
    } else this.cyanPts.visible = false;
    void trimDeg;
  }

  buoyancyCheck(T: number, cam: THREE.Camera): { bad: THREE.Vector3[]; checked: number; maxDev: number } {
    const pts: THREE.Vector3[] = [];
    for (const b of this.boats.boats) if (b.afloat >= 1 && b.spec.lowered) pts.push(...this.boats.samplePoints(b));
    pts.push(...this.ice.samplePoints(cam.position));
    const bad: THREE.Vector3[] = [];
    let maxDev = 0;
    for (const p of pts) {
      const d = Math.abs(p.y - waterHeight(p.x, p.z, T));
      maxDev = Math.max(maxDev, d);
      if (d > 0.05) bad.push(p);
    }
    return { bad, checked: pts.length, maxDev };
  }

  // ---------------- QA hooks ----------------
  private installQA(): void {
    const qa = {
      setTime: (clock: string) => { this.setTime(timelineAt(parseClock(clock)), true); },
      setT: (T: number) => { this.setTime(T); },
      rocketBurst: (i: number) => { this.setTime(this.rockets[i].T + 2.3 + 0.35); return clockAt(shipSecondsAt(this.t)); },
      setCam: (m: CamMode) => this.setCam(m),
      setFree: (x: number, y: number, z: number, yaw: number, pitch: number) => { this.rig.setMode('free'); const c = this.shipCentre(shipSecondsAt(this.t)); this.rig.free.pos.set(c.x + x, y, c.z + z); this.rig.free.yaw = yaw; this.rig.free.pitch = pitch; this.rig.free.keys.clear(); if (y < 0) this.rig.free.keys.add('KeyQ'); },
      render: () => { this.renderFrame(0); return clockAt(shipSecondsAt(this.t)); },
      advance: (dt: number, frames: number) => { this.playing = true; for (let i = 0; i < frames; i++) { this.t += dt; this.renderFrame(dt); } this.playing = false; },
      dims: () => dimensionAudit(this.funnels, this.boats),
      buoyancy: () => { const r = this.buoyancyCheck(this.t, this.rig.active); return { bad: r.bad.length, checked: r.checked, maxDev: r.maxDev }; },
      waterReadback: (n = 64) => this.waterReadback(n),
      info: () => ({ calls: this.pipeline.info.calls, triangles: this.pipeline.info.triangles, portholes: this.lights.count, people: this.people.count, occupants: this.people.occupants, debris: this.debris.count, particles: this.fx.reduce((a, s) => a + (s.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount, 0), quality: this.qualityName }),
      strings: () => {
        // every visible text node exactly once
        const out: string[] = [];
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) { const t = (n.textContent ?? '').trim(); if (t) out.push(t); }
        for (const el of Array.from(document.querySelectorAll('[title],[aria-label],option'))) { const t = el.getAttribute('title') ?? el.getAttribute('aria-label'); if (t) out.push(t); }
        return out;
      },
      quality: (q: QualityName) => this.applyQuality(q),
      timeline: () => ({ T: this.t, clock: clockAt(shipSecondsAt(this.t)) }),
      cues: () => this.audio.cues.map((c) => ({ event: c.event, sfx: c.sfx, T: c.T })),
      setSea: (v: number) => this.setSea(v),
      frameTimes: () => this.adaptive.frameTimes.slice(),
    };
    (window as unknown as { __qa: typeof qa }).__qa = qa;
  }

  /** GPU height readback at n deterministic points vs the CPU sampleWater height. */
  private waterReadback(n: number): { maxErr: number; meanErr: number; points: number } {
    const pts: THREE.Vector2[] = [];
    const c = this.shipCentre(shipSecondsAt(this.t));
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996, r = 20 + (i * 37) % 600;
      pts.push(new THREE.Vector2(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r));
    }
    const ou = this.ocean.material.uniforms;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uWaveA: ou.uWaveA, uWaveB: ou.uWaveB, uWaterTime: ou.uWaterTime,
        uRippleA: ou.uRippleA, uRippleB: ou.uRippleB, uRippleCount: ou.uRippleCount,
        uWakeA: ou.uWakeA, uWakeB: ou.uWakeB, uWakeCount: ou.uWakeCount,
        uDisp1: ou.uDisp1, uDisp2: ou.uDisp2,
        uPts: { value: pts },
      },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `${GERSTNER_GLSL}\n${RIPPLE_GLSL}\n${WAKE_GLSL}\nuniform sampler2D uDisp1; uniform sampler2D uDisp2; uniform vec2 uPts[${n}];
        void main() {
          int i = int(gl_FragCoord.x);
          vec2 p = vec2(0.0);
          for (int k = 0; k < ${n}; k++) if (k == i) p = uPts[k];
          float h = gerstnerHeightAt(p, uWaterTime) + rippleHeight(p, uWaterTime) + wakeHeight(p);
          h += texture2D(uDisp1, p / 37.0).y + texture2D(uDisp2, p / 5.0).y;
          gl_FragColor = vec4(h, 0.0, 0.0, 1.0);
        }`,
    });
    const rt = new THREE.WebGLRenderTarget(n, 1, { type: THREE.FloatType });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    const sc = new THREE.Scene();
    sc.add(quad);
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(rt);
    this.renderer.render(sc, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
    const buf = new Float32Array(n * 4);
    this.renderer.readRenderTargetPixels(rt, 0, 0, n, 1, buf);
    this.renderer.setRenderTarget(prev);
    let maxErr = 0, sum = 0;
    for (let i = 0; i < n; i++) {
      const cpu = waterHeight(pts[i].x, pts[i].y, this.t);
      const e = Math.abs(cpu - buf[i * 4]);
      maxErr = Math.max(maxErr, e); sum += e;
    }
    rt.dispose(); mat.dispose();
    void getWaves;
    return { maxErr, meanErr: sum / n, points: n };
  }
}
