import * as THREE from 'three';

export const SEG = {head: 0, torso: 1, pelvis: 2, uArmL: 3, fArmL: 4, uArmR: 5, fArmR: 6, thighL: 7, shinL: 8, thighR: 9, shinR: 10, visor: 11};
export const NSEG = 12;

// rest pose joint positions (metres)
export const J = {
  neck: new THREE.Vector3(0, 0.5, -0.01),
  head: new THREE.Vector3(0, 0.71, 0.02),
  shoulderL: new THREE.Vector3(0.255, 0.41, -0.01),
  shoulderR: new THREE.Vector3(-0.255, 0.41, -0.01),
  elbowL: new THREE.Vector3(0.36, 0.14, 0.05),
  elbowR: new THREE.Vector3(-0.355, 0.15, 0.07),
  wristL: new THREE.Vector3(0.39, -0.1, 0.17),
  wristR: new THREE.Vector3(-0.37, -0.08, 0.2),
  waist: new THREE.Vector3(0, 0.04, 0),
  hipL: new THREE.Vector3(0.11, -0.12, 0),
  hipR: new THREE.Vector3(-0.11, -0.12, 0),
  kneeL: new THREE.Vector3(0.14, -0.53, 0.09),
  kneeR: new THREE.Vector3(-0.13, -0.52, 0.04),
  ankleL: new THREE.Vector3(0.15, -0.92, -0.02),
  ankleR: new THREE.Vector3(-0.14, -0.91, -0.05),
};

// segment pivots (proximal joint) used for limb swing
export const PIVOT: THREE.Vector3[] = [J.neck, J.waist, J.waist, J.shoulderL, J.elbowL, J.shoulderR, J.elbowR, J.hipL, J.kneeL, J.hipR, J.kneeR, J.neck];
export const PARENT = [1, -1, 1, 1, 3, 1, 5, 2, 7, 2, 9, 0];

