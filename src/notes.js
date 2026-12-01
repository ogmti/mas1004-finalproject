import * as THREE from 'three';
import { DRIVE } from './scenery.js';

// 채보의 노트를 창밖 물체와 고리로 보여 준다. 판정 시각에 물체 중심이 목표 중심을 지난다.
const MIN_PREEMPT = 900; // ms
const GROW = 250, SHRINK = 450; // 나타날 때와 사라질 때(ms)
const RING_FADE = 180;
const HEAD = 0.62; // 물체 반지름 / 고리 반지름
const ROAD_EDGE = 6.2; // 이보다 가까운 땅은 도로

// 노트 높이에 따른 층. depth: 창에서 떨어진 거리, low: 물체 중심이 내려갈 수 있는 높이
const LAYERS = [
  { until: 110, depth: 110, low: 1, speed: 8, kinds: ['balloon', 'bird'] },
  { until: 220, depth: 55, low: 1.2, speed: DRIVE, kinds: ['windmill', 'tree'] },
  { until: 310, depth: 17, low: 1, speed: DRIVE, kinds: ['lamp', 'tree'] },
  { until: Infinity, depth: 8.5, low: 0.4, speed: DRIVE, kinds: ['sign', 'flower'] },
];

export function approachTime(ar) {
  const ms = ar < 5 ? 1200 + 120 * (5 - ar) : 1200 - 150 * (ar - 5);
  return Math.max(MIN_PREEMPT, ms);
}

const materials = new Map();
function mat(color) {
  if (!materials.has(color)) {
    materials.set(color, new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.35, flatShading: true }));
  }
  return materials.get(color);
}
const BALL = new THREE.IcosahedronGeometry(1, 1);
const ROUGH = new THREE.IcosahedronGeometry(1, 0);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const DIAMOND = new THREE.CircleGeometry(1, 4);
const PETAL = new THREE.IcosahedronGeometry(0.42, 0);
const STEM = new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, -0.5, 0); // 위쪽 끝이 원점
const STEM_MAT = new THREE.MeshLambertMaterial({ color: 0x6a5140, flatShading: true });

// 중심이 원점이고 반지름이 1쯤인 물체
const heads = {
  balloon(add) {
    add(BALL, 0xe8735a, [0, 0.15, 0], [0.82, 0.85, 0.82]);
    add(BALL, 0xffe0a0, [0, 0.15, 0], [0.85, 0.3, 0.85]);
    add(BOX, 0x8a5a3c, [0, -0.85, 0], [0.3, 0.25, 0.3]);
  },
  bird(add) {
    add(ROUGH, 0xfff0d4, [0, 0, 0], [0.5, 0.28, 0.3]);
    for (const s of [-1, 1]) add(BOX, 0xf2c48a, [s * 0.55, 0.22, 0], [0.9, 0.12, 0.4]).rotation.z = s * 0.45;
  },
  windmill(add) {
    const blades = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const blade = add(BOX, 0xfff0d4, [0, 0, 0], [0.24, 0.85, 0.08]);
      blade.rotation.z = (i * Math.PI) / 2;
      blade.position.set(-Math.sin(blade.rotation.z) * 0.55, Math.cos(blade.rotation.z) * 0.55, 0);
      blades.add(blade);
    }
    add.group.add(blades);
    add.group.userData.spin = blades;
    add(BALL, 0xd8643f, [0, 0, 0.1], [0.24, 0.24, 0.24]);
  },
  tree(add) {
    add(ROUGH, 0xffb24d, [0, 0, 0], [0.9, 0.9, 0.9]);
    add(ROUGH, 0xf2903f, [0.4, -0.3, 0.2], [0.55, 0.5, 0.55]);
  },
  lamp(add) {
    add(BALL, 0xffe29a, [0, 0, 0], [0.6, 0.6, 0.6]);
    add(BOX, 0x8a5a3c, [0, 0.6, 0], [0.9, 0.16, 0.9]);
  },
  sign(add) {
    add(BOX, 0xffc04d, [0, 0, 0], [1.15, 1.15, 0.1]).rotation.z = Math.PI / 4;
    add(BOX, 0xd8643f, [0, 0, 0.06], [0.7, 0.16, 0.06]);
  },
  flower(add) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      add(PETAL, 0xffb0a0, [Math.sin(a) * 0.55, Math.cos(a) * 0.55, 0], [1, 1, 0.6]);
    }
    add(BALL, 0xffd45c, [0, 0, 0.1], [0.36, 0.36, 0.3]);
  },
  // 도로 위에 그려진 마름모
  road(add) {
    const m = add(DIAMOND, 0xffe0a0, [0, 0, 0], [1, 1, 1]);
    m.rotation.x = -Math.PI / 2;
  },
};

function makeGlow() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,214,140,0.75)');
  grad.addColorStop(1, 'rgba(255,190,110,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false });
}

// scene: 풍경. 줄기는 풍경에 넣어 나무 뒤로 가려지게 하고, 물체는 풍경 위에 따로 그려 늘 보이게 한다.
export function createNotes(chart, scene, camera, ringCanvas) {
  const playable = chart.notes.filter((n) => n.type !== 'spinner');
  const preempt = approachTime(chart.approachRate);
  const overlay = new THREE.Scene();
  overlay.add(new THREE.HemisphereLight(0xfff0dc, 0xa08060, 1.8));
  const sun = new THREE.DirectionalLight(0xffe0b0, 1.6);
  sun.position.set(2, 3, 4);
  overlay.add(sun);
  const glow = makeGlow();
  const g2 = ringCanvas.getContext('2d');

  let field = null, viewW = 1, viewH = 1, dpr = 1;
  const live = new Map(); // 노트 번호 → { target, speed, head, stem }

  // 화면의 목표에서 나간 시선이 그 층의 깊이와 만나는 3D 점
  function place(index) {
    const note = playable[index];
    const [sx, sy] = field.at(note.x, note.y);
    const eye = camera.position;
    const dir = new THREE.Vector3((sx / viewW) * 2 - 1, 1 - (sy / viewH) * 2, 0.5).unproject(camera).sub(eye);
    dir.multiplyScalar(-1 / dir.z); // 깊이 1만큼 나아가는 벡터
    const layer = LAYERS.find((l) => note.y < l.until);
    const toHeight = (y) => (y - eye.y) / dir.y; // 시선이 높이 y에 닿는 깊이

    let kind = layer.kinds[index % layer.kinds.length];
    let depth = layer.depth;
    if (dir.y < 0) {
      if (layer === LAYERS[3] && toHeight(0.02) < ROAD_EDGE) {
        kind = 'road';
        depth = toHeight(0.02);
      } else {
        depth = Math.min(depth, toHeight(layer.low)); // 땅에 묻히지 않게
      }
    }
    const target = dir.multiplyScalar(depth).add(eye);
    // 목표 위에 있을 때의 크기가 고리에 맞게 한다.
    const ahead = -target.clone().applyMatrix4(camera.matrixWorldInverse).z;
    const size = (field.ring * HEAD * ahead * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / viewH;
    return { target, kind, size, speed: layer.speed, floating: layer === LAYERS[0] || kind === 'road' };
  }

  function spawn(index) {
    const p = place(index);
    const head = new THREE.Group();
    const add = (geometry, color, pos, scale) => {
      const m = new THREE.Mesh(geometry, mat(color));
      m.position.set(...pos);
      m.scale.set(...scale);
      head.add(m);
      return m;
    };
    add.group = head;
    heads[p.kind](add);
    if (p.kind !== 'road') {
      head.rotation.y = camera.rotation.y * 0.6;
      const light = new THREE.Sprite(glow);
      light.scale.setScalar(4);
      light.renderOrder = -1;
      head.add(light);
    }
    overlay.add(head);
    let stem = null;
    if (!p.floating) {
      stem = new THREE.Mesh(STEM, STEM_MAT);
      scene.add(stem);
    }
    live.set(index, { ...p, head, stem });
  }

  function remove(index) {
    const n = live.get(index);
    overlay.remove(n.head);
    if (n.stem) scene.remove(n.stem);
    live.delete(index);
  }

  function clear() {
    for (const i of [...live.keys()]) remove(i);
    g2.clearRect(0, 0, ringCanvas.width, ringCanvas.height);
  }

  // now: 곡의 시각(ms)
  function update(now) {
    for (const i of [...live.keys()]) {
      const dt = now - playable[i].time;
      if (dt < -preempt || dt > SHRINK) remove(i);
    }
    playable.forEach((note, i) => {
      const dt = now - note.time;
      if (dt < -preempt || dt > SHRINK) return;
      if (!live.has(i)) spawn(i);
      const n = live.get(i);
      const s = Math.max(1e-4, dt < 0 ? Math.min(1, (dt + preempt) / GROW) : 1 - dt / SHRINK);
      n.head.position.copy(n.target);
      n.head.position.x += (n.speed * dt) / 1000;
      n.head.scale.setScalar(n.size * s);
      if (n.head.userData.spin) n.head.userData.spin.rotation.z = dt / 600;
      if (n.stem) {
        n.stem.position.copy(n.head.position);
        n.stem.scale.set(n.size * 0.1 * s, Math.max(0.01, n.target.y), n.size * 0.1 * s);
      }
    });
    drawRings(now);
  }

  function drawRings(now) {
    g2.setTransform(dpr, 0, 0, dpr, 0, 0);
    g2.clearRect(0, 0, viewW, viewH);
    // 먼저 칠 노트가 위에 오도록 늦은 것부터 그린다.
    for (let i = playable.length - 1; i >= 0; i--) {
      const note = playable[i];
      const dt = now - note.time;
      if (dt < -preempt || dt > RING_FADE) continue;
      const [x, y] = field.at(note.x, note.y);
      const alpha = dt < 0 ? Math.min(1, (dt + preempt) / GROW) : 1 - dt / RING_FADE;
      const ring = (r, color, width) => {
        g2.beginPath();
        g2.arc(x, y, r, 0, Math.PI * 2);
        g2.strokeStyle = color;
        g2.lineWidth = width;
        g2.stroke();
      };
      g2.globalAlpha = alpha;
      g2.beginPath();
      g2.arc(x, y, field.ring, 0, Math.PI * 2);
      g2.fillStyle = 'rgba(255, 226, 170, 0.14)';
      g2.fill();
      ring(field.ring, 'rgba(90, 52, 36, 0.35)', 5);
      ring(field.ring, 'rgba(255, 244, 220, 0.9)', 2.5);
      if (dt < 0) ring(field.ring * (1 + 1.8 * (-dt / preempt)), 'rgba(255, 238, 205, 0.8)', 2);
    }
    g2.globalAlpha = 1;
  }

  return {
    playable,
    preempt,
    overlay,
    update,
    clear,
    get liveCount() { return live.size; },
    get field() { return field; },

    resize(newField, w, h, ratio) {
      field = newField;
      viewW = w;
      viewH = h;
      dpr = ratio;
      ringCanvas.width = Math.round(w * ratio);
      ringCanvas.height = Math.round(h * ratio);
      clear(); // 다음 update에서 새 위치로 다시 만든다.
    },

    // 개발용: 모든 노트를 판정 시각에 놓고 물체 중심과 목표 중심의 화면 거리(px)를 잰다.
    measure() {
      const results = playable.map((note, i) => {
        update(note.time);
        const p = live.get(i).head.getWorldPosition(new THREE.Vector3()).project(camera);
        const [x, y] = field.at(note.x, note.y);
        return { i, time: note.time, kind: live.get(i).kind, px: Math.hypot(((p.x + 1) / 2) * viewW - x, ((1 - p.y) / 2) * viewH - y) };
      });
      clear();
      return results;
    },
  };
}
