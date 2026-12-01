import * as THREE from 'three';
import { createScenery, LOOK_AHEAD, MAX_ASPECT } from './scenery.js';
import { drawCar } from './car.js';
import { loadChart, summarizeChart } from './chart.js';

const canvas = document.getElementById('view');
const car = document.getElementById('car');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

const FOV = 40;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1500);
// 창밖을 정면이 아니라 차의 앞쪽(왼쪽)으로 비스듬히 본다. 길이 왼쪽 먼 곳으로 모인다.
camera.position.set(0, 2.2, 0);
camera.rotation.set(-0.069, LOOK_AHEAD, 0, 'YXZ'); // 지평선이 창문 위에서 42% 높이에 온다.
const scenery = createScenery(scene);

function resize() {
  const w = Math.max(innerWidth, 1), h = Math.max(innerHeight, 1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // 아주 넓은 창에서는 세로 시야를 줄여 풍경의 끝이 보이지 않게 한다.
  const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * Math.min(1, MAX_ASPECT / camera.aspect);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tan));
  camera.updateProjectionMatrix();
  drawCar(car, w, h, camera);
}
addEventListener('resize', resize);
resize();

let time = 0;
let last = performance.now();
renderer.setAnimationLoop((now) => {
  // 다른 탭에 다녀와도 풍경이 갑자기 건너뛰지 않게 한다.
  time += Math.min(Math.max(now - last, 0), 100) / 1000;
  last = now;
  scenery.update(time);
  renderer.render(scene, camera);
});

// 주소 끝에 ?debug를 붙이면 콘솔에서 확인할 수 있다.
if (new URLSearchParams(location.search).has('debug')) {
  // 예: longWay.summarizeChart(await longWay.loadChart('tests/basic.osu'))
  window.longWay = { THREE, scene, camera, renderer, scenery, drawCar, loadChart, summarizeChart };
}
