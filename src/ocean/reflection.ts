// Half-resolution planar reflection: a virtual camera mirrored about the mean sea plane, with an
// oblique near clip plane (Lengyel) so nothing below the water reflects; the ocean samples it
// with projective texturing (uReflMatrix) distorted by the wave normals.
import * as THREE from 'three';

export const REFLECT_LAYER = 1;

export class PlanarReflection {
  readonly target: THREE.WebGLRenderTarget;
  readonly camera = new THREE.PerspectiveCamera();
  readonly textureMatrix = new THREE.Matrix4();
  scale = 0.5;
  private n = new THREE.Vector3(0, 1, 0);
  private rp = new THREE.Vector3();
  private cp = new THREE.Vector3();
  private rot = new THREE.Matrix4();
  private look = new THREE.Vector3(0, 0, -1);
  private view = new THREE.Vector3();
  private target3 = new THREE.Vector3();
  private clipPlane = new THREE.Vector4();
  private q = new THREE.Vector4();
  private plane = new THREE.Plane();
  valid = false;
  constructor(w: number, h: number) {
    this.target = new THREE.WebGLRenderTarget(Math.max(2, Math.floor(w * this.scale)), Math.max(2, Math.floor(h * this.scale)), {
      type: THREE.HalfFloatType,
      depthBuffer: true,
    });
    this.target.texture.generateMipmaps = false;
    this.target.texture.minFilter = THREE.LinearFilter;
  }
  setSize(w: number, h: number): void {
    this.target.setSize(Math.max(2, Math.floor(w * this.scale)), Math.max(2, Math.floor(h * this.scale)));
  }
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera, planeY = 0): void {
    const src = cam as THREE.PerspectiveCamera;
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    this.valid = false;
    if (!src.isPerspectiveCamera) { renderer.setRenderTarget(prevTarget); return; }
    const c = this.camera;
    this.rp.set(src.matrixWorld.elements[12], planeY, src.matrixWorld.elements[14]);
    this.cp.setFromMatrixPosition(src.matrixWorld);
    this.rot.extractRotation(src.matrixWorld);
    this.view.subVectors(this.rp, this.cp);
    if (this.view.dot(this.n) > 0) { renderer.setRenderTarget(prevTarget); return; } // camera under water
    this.view.reflect(this.n).negate().add(this.rp);
    this.look.set(0, 0, -1).applyMatrix4(this.rot).add(this.cp);
    this.target3.subVectors(this.rp, this.look).reflect(this.n).negate().add(this.rp);
    c.position.copy(this.view);
    c.up.set(0, 1, 0).applyMatrix4(this.rot).reflect(this.n);
    c.lookAt(this.target3);
    c.near = src.near; c.far = src.far; c.fov = src.fov; c.aspect = src.aspect;
    c.updateMatrixWorld();
    c.projectionMatrix.copy(src.projectionMatrix);
    this.textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.textureMatrix.multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // oblique clip
    this.plane.setFromNormalAndCoplanarPoint(this.n, this.rp).applyMatrix4(c.matrixWorldInverse);
    this.clipPlane.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant - 0.05);
    const pm = c.projectionMatrix.elements;
    this.q.set((Math.sign(this.clipPlane.x) + pm[8]) / pm[0], (Math.sign(this.clipPlane.y) + pm[9]) / pm[5], -1.0, (1.0 + pm[10]) / pm[14]);
    this.clipPlane.multiplyScalar(2.0 / this.clipPlane.dot(this.q));
    pm[2] = this.clipPlane.x;
    pm[6] = this.clipPlane.y;
    pm[10] = this.clipPlane.z + 1.0;
    pm[14] = this.clipPlane.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    c.layers.set(REFLECT_LAYER);
    renderer.render(scene, c);
    this.valid = true;
    renderer.setRenderTarget(prevTarget);
  }
}
