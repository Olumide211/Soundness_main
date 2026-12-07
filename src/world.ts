import * as THREE from 'three';
import {skyFragment, skyVertex} from './shaders/blackhole';
import {BB_TMAX, BB_TMIN, makeBlackbodyLUT} from './physics';
import {Post, PostParams} from './post';
import {View} from './shots';
import {Astronaut} from './astronaut';

export type World = {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sky: THREE.Mesh;
  skyMat: THREE.ShaderMaterial;
  posts: Map<string, Post>;
  cubeRT: THREE.WebGLCubeRenderTarget;
  cubeCam: THREE.CubeCamera;
  pmrem: THREE.PMREMGenerator;
  envRT: THREE.WebGLRenderTarget | null;
  astro: Astronaut;
};

export function createWorld(gl: THREE.WebGLRenderer): World {
  gl.autoClear = false;
  gl.outputColorSpace = THREE.LinearSRGBColorSpace;
  gl.toneMapping = THREE.NoToneMapping;
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1080 / 1920, 0.02, 20000);
  camera.layers.enable(1);

  const skyMat = new THREE.ShaderMaterial({
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    glslVersion: THREE.GLSL3,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uCamPos: {value: new THREE.Vector3(0, 0, 30)},
      uCamVel: {value: new THREE.Vector3()},
      uDiskTime: {value: 0},
      uSpp: {value: 4},
      uBB: {value: makeBlackbodyLUT()},
      uBBlogMin: {value: Math.log(BB_TMIN)},
      uBBlogRange: {value: Math.log(BB_TMAX / BB_TMIN)},
      uTpeak: {value: 9000},
      uDiskGain: {value: 1},
      uStarGain: {value: 1},
      uMWGain: {value: 0.02},
      uGalGain: {value: 1},
      uMWNormal: {value: new THREE.Vector3(0.3, 0.85, 0.42).normalize()},
      uGalDir: {value: new THREE.Vector3(-1, 0, 0)},
      uRFar: {value: 120},
      uRCap: {value: 1.45},
      uMaxSteps: {value: 360},
      uStreamA: {value: new THREE.Vector4()},
      uStreamB: {value: new THREE.Vector4()},
      uStreamT: {value: 6000},
      uFrame: {value: 0},
    },
  });
  const sky = new THREE.Mesh(new THREE.BoxGeometry(4000, 4000, 4000), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  sky.layers.set(1);
  scene.add(sky);

  const cubeRT = new THREE.WebGLCubeRenderTarget(96, {type: THREE.HalfFloatType, generateMipmaps: false});
  const cubeCam = new THREE.CubeCamera(0.05, 20000, cubeRT);
  cubeCam.layers.set(1);
  const pmrem = new THREE.PMREMGenerator(gl);

  const astro = new Astronaut();
  scene.add(astro.root);

  return {gl, scene, camera, sky, skyMat, posts: new Map(), cubeRT, cubeCam, pmrem, envRT: null, astro};
}

function getPost(w: World, width: number, height: number) {
  const k = `${width}x${height}`;
  let p = w.posts.get(k);
  if (!p) {
    p = new Post(w.gl, width, height);
    w.posts.set(k, p);
  }
  return p;
}

export function renderView(w: World, v: View, frame: number) {
  const u = w.skyMat.uniforms;
  u.uCamPos.value.copy(v.camPos);
  u.uCamVel.value.copy(v.camVel);
  u.uDiskTime.value = v.diskTime;
  u.uFrame.value = frame;
  u.uRCap.value = v.rCap;
  u.uRFar.value = Math.max(80, v.camPos.length() * 1.6);
  u.uStarGain.value = v.starGain;
  u.uMWGain.value = v.mwGain;
  u.uGalGain.value = v.galGain;
  u.uGalDir.value.copy(v.galDir);
  u.uDiskGain.value = v.diskGain;
  if (v.stream) {
    u.uStreamA.value.set(v.stream.a.x, v.stream.a.y, v.stream.a.z, v.stream.width);
    u.uStreamB.value.set(v.stream.b.x, v.stream.b.y, v.stream.b.z, v.stream.intensity);
    u.uStreamT.value = v.stream.T;
  } else {
    u.uStreamB.value.w = 0;
  }

  const post = getPost(w, v.rect.w, v.rect.h);

  // --- astronaut state, environment light from the lensed sky as seen at the astronaut
  const showAstro = !!v.astro;
  w.astro.root.visible = showAstro;
  if (v.astro) {
    // render the sky into a small cube map (1 spp) and prefilter it for image-based lighting
    u.uSpp.value = 1;
    w.cubeCam.position.set(0, 0, 0);
    w.gl.setRenderTarget(null);
    w.cubeCam.update(w.gl, w.scene);
    if (w.envRT) w.envRT.dispose();
    w.envRT = w.pmrem.fromCubemap(w.cubeRT.texture);
    w.astro.update(v.astro, w.envRT.texture, w.cubeRT.texture, v);
  }

  u.uSpp.value = v.spp;
  w.camera.fov = v.fov;
  w.camera.aspect = v.rect.w / v.rect.h;
  w.camera.near = 0.02;
  w.camera.far = 20000;
  w.camera.updateProjectionMatrix();
  w.camera.position.set(0, 0, 0);
  w.camera.quaternion.copy(v.quat);
  w.camera.updateMatrixWorld(true);

  w.gl.setRenderTarget(post.scene);
  w.gl.setClearColor(0x000000, 1);
  w.gl.clear(true, true, true);
  w.gl.render(w.scene, w.camera);

  const pp: PostParams = {
    exposure: v.exposure,
    bloom: v.bloom,
    fade: v.fade,
    frame,
    grain: v.grain,
    vignette: v.vignette,
    crack: v.crack ? 1 : 0,
    crackGrow: v.crack ? v.crack.grow : 0,
    frost: v.crack ? v.crack.frost : 0,
    redTint: v.redTint,
  };
  post.finish(pp, v.rect.x, v.rect.y);
}
