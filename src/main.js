import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createTextAtlas } from './textAtlas.js';
import { buildFlowerParticles } from './flowerGeometry.js';
import { createFlowerMaterial } from './flowerShader.js';

const container = document.getElementById('canvas-container');
const replayBtn = document.getElementById('replay-btn');
const toggleOrbitBtn = document.getElementById('orbit-btn');
const bloomToggleBtn = document.getElementById('bloom-btn');

// Renderer
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000, 1);
container.appendChild(renderer.domElement);

// Scene & Camera
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(
  40,
  window.innerWidth / window.innerHeight,
  0.05,
  60
);
function getResponsiveCamPos() {
  const aspect = window.innerWidth / window.innerHeight;
  const distScale = aspect < 1.1 ? 1.1 / Math.max(aspect, 0.55) : 1.0;
  return new THREE.Vector3(0, 1.45 * distScale, 7.15 * distScale);
}

const defaultCamPos = getResponsiveCamPos();
const defaultTarget = new THREE.Vector3(0, 0.05, 0);
camera.position.copy(defaultCamPos);

// OrbitControls
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(defaultTarget);
controls.enableDamping = true;
controls.dampingFactor = 0.055;
controls.minDistance = 0.55;
controls.maxDistance = 12.0;
controls.enablePan = true;
controls.autoRotate = false;
controls.autoRotateSpeed = 0.65;
controls.update();

// Build texture atlas & 22,000-particle flower mesh
const maxTexSize = renderer.capabilities.maxTextureSize || 4096;
const { texture: atlasTexture, entries: atlasEntries } = createTextAtlas(maxTexSize);
const geometry = buildFlowerParticles(atlasEntries);
const material = createFlowerMaterial(atlasTexture);

const flowerMesh = new THREE.Mesh(geometry, material);
flowerMesh.frustumCulled = false;
scene.add(flowerMesh);

// Animation state
let animStartTime = performance.now();
let autoSpin = true;
let userInteracting = false;
let manualBudMode = false;

controls.addEventListener('start', () => {
  userInteracting = true;
});
controls.addEventListener('end', () => {
  userInteracting = false;
});

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutQuart(t) {
  return 1 - Math.pow(1 - t, 4);
}

function resetAnimation() {
  animStartTime = performance.now();
  manualBudMode = false;
  bloomToggleBtn.textContent = 'Bud / Bloom';
  flowerMesh.rotation.y = 0;
  camera.position.copy(getResponsiveCamPos());
  controls.target.copy(defaultTarget);
  controls.update();
}

replayBtn.addEventListener('click', resetAnimation);

toggleOrbitBtn.addEventListener('click', () => {
  autoSpin = !autoSpin;
  toggleOrbitBtn.textContent = autoSpin ? 'Auto-Spin: On' : 'Auto-Spin: Off';
});

bloomToggleBtn.addEventListener('click', () => {
  manualBudMode = !manualBudMode;
  bloomToggleBtn.textContent = manualBudMode ? 'State: Bud' : 'State: Bloom';
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (e.key === 'r' || e.key === 'R') {
    resetAnimation();
  }
});

// Resize handler
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Main render loop
function animate(now) {
  requestAnimationFrame(animate);

  const elapsed = (now - animStartTime) / 1000;

  // Timeline:
  // 0.0s -> 2.7s: Scatter to closed bud (gather 0 -> 1)
  // 2.5s -> 5.4s: Closed bud unfurls into full ruffled bloom (bloom 0 -> 1)
  const gatherT = clamp(elapsed / 2.7, 0, 1);
  const bloomT = clamp((elapsed - 2.5) / 2.9, 0, 1);

  const targetGather = easeOutQuart(gatherT);
  const targetBloom = manualBudMode ? 0.0 : easeInOutCubic(bloomT);

  material.uniforms.uGather.value = targetGather;
  material.uniforms.uBloom.value = THREE.MathUtils.lerp(
    material.uniforms.uBloom.value,
    targetBloom,
    manualBudMode || elapsed > 5.5 ? 0.07 : 1.0
  );
  material.uniforms.uTime.value = elapsed;

  // Gentle slow turntable rotation once bloom begins
  if (autoSpin && !userInteracting && elapsed > 2.2) {
    flowerMesh.rotation.y += 0.0022;
  }

  controls.update();
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
