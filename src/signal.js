// 9단계 신호등: 차가 신호에 서 있는 동안 창 왼쪽 가장자리(차 앞쪽)에 보이는 신호등.
// 길 건너편(가드레일 바로 뒤)에 기둥이 서 있고, 길 위로 뻗은 팔 끝에 가로로 놓인 불 세 개(빨강, 노랑, 초록)가 있다.
// 물체 x = 선 자리 + DRIVE × (풍경 시각 - 선 풍경 시각). 다른 풍경처럼 왼쪽에서 와서 오른쪽으로 지나간다.
// 빨간불(또는 초록불)의 빛이 창 안쪽 가장자리에 살짝 번진다(#signal-glow).
import * as THREE from 'three';
import { DRIVE } from './road.js';

const DEPTH = 13.6; // 창에서 기둥까지(가드레일 12.9 바로 뒤)
const ARM = 2.6; // 길 쪽으로 뻗은 팔 길이(길면 불이 창틀 뒤로 숨는다)
const HEAD_Y = 5.6; // 불 높이
const AT = -0.5; // 선 동안 기둥이 보이는 화면 가로 자리(NDC, -1 왼쪽 끝): 창 왼쪽 가장자리 가까이
const COLORS = { red: 0xff3b2a, yellow: 0xffb22a, green: 0x3dff9a };
const GLOW = { red: '255, 70, 50', green: '70, 255, 160' };

export function createSignal(scene, camera, glowEl) {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x4a4d50, roughness: 0.6, metalness: 0.3 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d1f21, roughness: 0.7 });
  const box = (mat, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    group.add(m);
    return m;
  };
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, HEAD_Y + 0.6, 10), metal);
  post.position.set(0, (HEAD_Y + 0.6) / 2, 0);
  post.castShadow = true;
  group.add(post);
  box(metal, 0.12, 0.12, ARM, 0, HEAD_Y + 0.45, ARM / 2); // 길 쪽(+z)으로 뻗은 팔
  // 불 상자: 가로로 긴 상자. 불은 차가 오는 쪽(+x)을 본다.
  const headZ = ARM - 0.4;
  box(dark, 0.4, 0.7, 2.1, 0, HEAD_Y, headZ);
  box(dark, 0.6, 0.07, 2.2, 0.15, HEAD_Y + 0.38, headZ); // 차양
  const lamps = {};
  ['red', 'yellow', 'green'].forEach((name, i) => {
    const mat = new THREE.MeshBasicMaterial({ color: 0x2a2a2a });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10), mat);
    lamp.position.set(0.2, HEAD_Y, headZ + 0.68 - i * 0.68);
    group.add(lamp);
    lamps[name] = mat;
  });
  // 켜진 불 둘레의 빛 번짐(멀리서도 보이게)
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: haloTexture(), color: COLORS.red, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  halo.scale.set(2.6, 2.6, 1);
  group.add(halo);
  group.position.z = -DEPTH;
  group.visible = false;
  scene.add(group);

  // 서 있는 동안 기둥이 화면의 AT 자리에 오는 세계 x(카메라는 움직이지 않지만 창 비율이 바뀌면 다시 구한다)
  let cachedAspect = 0, stopX = 0;
  function standX() {
    if (camera.aspect === cachedAspect) return stopX;
    cachedAspect = camera.aspect;
    camera.updateMatrixWorld(true);
    let lo = -200, hi = 200;
    const p = new THREE.Vector3();
    for (let k = 0; k < 40; k++) {
      const m = (lo + hi) / 2;
      p.set(m, HEAD_Y, -DEPTH).project(camera);
      if (p.x < AT) lo = m; else hi = m;
    }
    return (stopX = (lo + hi) / 2);
  }

  // 창 가장자리 불빛 층: 화면 전체를 섞어 그리는 층이라 꺼져 있을 때는 아예 감춰 GPU가 매 프레임 섞지 않게 한다.
  // 값이 바뀔 때만 스타일을 고친다.
  let glowShown = null, glowColor = '';
  function glow(color, v) {
    const on = v > 0.002;
    if (on !== glowShown) { glowShown = on; glowEl.hidden = !on; }
    if (!on) return;
    if (color !== glowColor) { glowColor = color; glowEl.style.setProperty('--signal', color); }
    glowEl.style.opacity = v.toFixed(2);
  }

  return {
    group,
    // time: 풍경 시각, haltAt: 차가 서 있는 풍경 시각(null이면 신호 없음), light: 'red' | 'green', halted: 0~1
    update(time, haltAt, light, halted) {
      if (haltAt === null) {
        group.visible = false;
        glow('', 0);
        return;
      }
      group.position.x = standX() + DRIVE * (time - haltAt);
      group.visible = group.position.x > -400 && group.position.x < 400;
      for (const [name, mat] of Object.entries(lamps)) mat.color.setHex(name === light ? COLORS[name] : 0x2a2a2a);
      const lamp = { red: 0, yellow: 1, green: 2 }[light];
      halo.position.set(0.35, HEAD_Y, headZ + 0.68 - lamp * 0.68);
      halo.material.color.setHex(COLORS[light]);
      // 창 안쪽 가장자리의 불빛: 서 있을 때만, 은은하게
      glow(GLOW[light], halted * 0.8);
    },
    hide() {
      group.visible = false;
      glow('', 0);
    },
  };
}

function haloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,0.9)');
  r.addColorStop(0.25, 'rgba(255,255,255,0.35)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
