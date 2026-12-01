// Camera-facing anti-aliased wire ribbons with a minimum pixel width (stays, shrouds, ratlines,
// Marconi aerials, davit falls). Coverage below one pixel fades alpha instead of vanishing.
import * as THREE from 'three';

const vert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 iA;
attribute vec3 iB;
attribute float iR;
uniform float uPixelAngle;
uniform float uOrthoPix;
varying float vSide;
varying float vCover;
varying vec3 vW;
void main() {
  vec3 wa = (modelMatrix * vec4(iA, 1.0)).xyz;
  vec3 wb = (modelMatrix * vec4(iB, 1.0)).xyz;
  vec3 P = mix(wa, wb, position.x);
  vec3 dir = normalize(wb - wa + 1e-6);
  vec3 toCam = normalize(cameraPosition - P);
  vec3 side = normalize(cross(dir, toCam) + 1e-6);
  float dist = length(cameraPosition - P);
  float pix = uOrthoPix > 0.0 ? uOrthoPix : dist * uPixelAngle;
  float w = max(iR, pix * 0.8);
  vCover = clamp(iR / w, 0.0, 1.0) * clamp(iR * 3.0 / max(pix, 1e-4) + 0.25, 0.0, 1.0);
  vSide = position.y;
  P += side * position.y * w;
  vW = P;
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
  #include <logdepthbuf_vertex>
}`;
const frag = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform vec3 uLit;
uniform float uOpacity;
varying float vSide;
varying float vCover;
varying vec3 vW;
void main() {
  #include <logdepthbuf_fragment>
  float a = (1.0 - smoothstep(0.55, 1.0, abs(vSide))) * vCover * uOpacity;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor + uLit, a);
}`;

export class WireSet {
  readonly mesh: THREE.Mesh;
  private a: Float32Array;
  private b: Float32Array;
  private r: Float32Array;
  readonly geo: THREE.InstancedBufferGeometry;
  count = 0;
  constructor(readonly capacity: number, color = new THREE.Color(0.02, 0.02, 0.022)) {
    const quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    this.a = new Float32Array(capacity * 3);
    this.b = new Float32Array(capacity * 3);
    this.r = new Float32Array(capacity);
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(this.a, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iB', new THREE.InstancedBufferAttribute(this.b, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iR', new THREE.InstancedBufferAttribute(this.r, 1).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    this.geo = g;
    const m = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: { uPixelAngle: { value: 0.001 }, uOrthoPix: { value: 0 }, uColor: { value: color }, uLit: { value: new THREE.Color(0, 0, 0) }, uOpacity: { value: 1 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }
  get material(): THREE.ShaderMaterial { return this.mesh.material as THREE.ShaderMaterial; }
  clear(): void { this.count = 0; }
  add(p: THREE.Vector3, q: THREE.Vector3, radius = 0.015): void {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    this.a[i * 3] = p.x; this.a[i * 3 + 1] = p.y; this.a[i * 3 + 2] = p.z;
    this.b[i * 3] = q.x; this.b[i * 3 + 1] = q.y; this.b[i * 3 + 2] = q.z;
    this.r[i] = radius;
  }
  /** Sagging catenary-like polyline between two points. */
  addSag(p: THREE.Vector3, q: THREE.Vector3, sag: number, segs: number, radius = 0.015): void {
    let prev = p.clone();
    for (let k = 1; k <= segs; k++) {
      const t = k / segs;
      const c = p.clone().lerp(q, t);
      c.y -= sag * 4 * t * (1 - t);
      this.add(prev, c, radius);
      prev = c;
    }
  }
  commit(): void {
    this.geo.instanceCount = this.count;
    for (const n of ['iA', 'iB', 'iR']) {
      const at = this.geo.attributes[n] as THREE.InstancedBufferAttribute;
      at.needsUpdate = true;
      at.clearUpdateRanges();
      at.addUpdateRange(0, this.count * (n === 'iR' ? 1 : 3));
    }
  }
  setCamera(cam: THREE.Camera, heightPx: number): void {
    const u = this.material.uniforms;
    const pc = cam as THREE.PerspectiveCamera;
    if (pc.isPerspectiveCamera) {
      u.uPixelAngle.value = (2 * Math.tan((pc.fov * Math.PI) / 360)) / heightPx;
      u.uOrthoPix.value = 0;
    } else {
      const oc = cam as THREE.OrthographicCamera;
      u.uOrthoPix.value = (oc.top - oc.bottom) / oc.zoom / heightPx;
    }
  }
}
