import * as THREE from 'three';

export function createGraphics() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x204e2c);

  const camera = new THREE.PerspectiveCamera(
    47,
    window.innerWidth / window.innerHeight,
    2, 250
  );

  camera.position.set(0, 13, 18);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
  });

  renderer.setSize(window.innerWidth, window.innerHeight);

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));

  document.querySelector('#app').appendChild(renderer.domElement);

  const ambientLight = new THREE.AmbientLight(0xffffff, 1.4);

  scene.add(ambientLight);

  const sunlight = new THREE.DirectionalLight(0xffffff, 2);

  sunlight.position.set(30, 60, 20);
  scene.add(sunlight);

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;

    camera.updateProjectionMatrix();

    renderer.setSize(window.innerWidth, window.innerHeight);
  });
  return { scene, camera, renderer };
}
