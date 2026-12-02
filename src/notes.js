import * as THREE from 'three';
import { DRIVE, HIT, LANES, MIN_VISIBLE } from './road.js';

// 채보 전체를 길가에 미리 세워 두고 풍경과 같은 속도로 흘려보낸다.
// 물체 x(now) = 판정 x + 속도 * (now - 노트 시각). 화면 안에서 생기거나 커지지 않는다.
const MIN_PREEMPT = 900; // ms
const RING_IN = 250, RING_OUT = 180; // 고리가 나타나고 사라지는 시간(ms)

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
const BOX = new THREE.BoxGeometry(1, 1, 1);
const STEM = new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, -0.5, 0); // 위쪽 끝이 원점
const STEM_MAT = new THREE.MeshLambertMaterial({ color: 0x6a5140, flatShading: true });
const flat = (points) => new THREE.ShapeGeometry(new THREE.Shape(points.map((p) => new THREE.Vector2(...p)))).rotateX(-Math.PI / 2);
const ARROW = flat([[-1, 0], [-0.1, -1], [-0.1, -0.4], [1, -0.4], [1, 0.4], [-0.1, 0.4], [-0.1, 1]]);
const DIAMOND = flat([[-1, 0], [0, -1], [1, 0], [0, 1]]);
const STRIPE = flat([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]);
const PAINT = 0xffe0a0;

// 중심이 원점이고 고리 반지름을 1로 본 물체. 도로 표식은 납작해 보이므로 앞뒤(z)로 늘인다.
const heads = {
  lamp(add) {
    add(BALL, 0xffe29a, [0, 0, 0], [0.5, 0.5, 0.5]);
    add(BOX, 0x8a5a3c, [0, 0.5, 0], [0.8, 0.14, 0.8]);
  },
  sign(add) {
    add(BOX, 0xffc04d, [0, 0, 0], [0.95, 0.95, 0.1]).rotation.z = Math.PI / 4;
    add(BOX, 0xd8643f, [0, 0, 0.06], [0.6, 0.14, 0.06]);
  },
  arrow(add) { add(ARROW, PAINT, [0, 0, 0], [0.8, 1, 1.3]); },
  diamond(add) { add(DIAMOND, PAINT, [0, 0, 0], [0.75, 1, 1.4]); },
  crosswalk(add) {
    for (const x of [-0.6, 0, 0.6]) add(STRIPE, PAINT, [x, 0, 0], [0.34, 1, 2.6]);
  },
  bar(add) { add(STRIPE, PAINT, [0, 0, 0], [0.6, 1, 2.6]); },
};

// scene: 풍경. 줄기는 풍경에 넣어 나무 뒤로 가려지게 하고, 물체는 풍경 위에 따로 그려 늘 보이게 한다.
export function createNotes(chart, scene, camera, ringCanvas) {
  const playable = chart.notes.filter((n) => n.type !== 'spinner');
  const preempt = approachTime(chart.approachRate);
  const overlay = new THREE.Scene();
  overlay.add(new THREE.HemisphereLight(0xfff0dc, 0xa08060, 1.8));
  const sun = new THREE.DirectionalLight(0xffe0b0, 1.6);
  sun.position.set(2, 3, 4);
  overlay.add(sun);
  const g2 = ringCanvas.getContext('2d');

  let viewW = 1, viewH = 1, dpr = 1, outline = [];
  let laneInfo = [];
  let placed = []; // 노트 번호 → { lane, hitX, goal, moved, shifted, tight }
  const live = new Map(); // 노트 번호 → { head, stem }
  const v3 = new THREE.Vector3();

  // 3D 점의 화면 위치와, 거기서 길이 1의 픽셀 크기
  function project(x, y, z) {
    v3.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    const ahead = -v3.z;
    v3.applyMatrix4(camera.projectionMatrix);
    const unit = viewH / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / ahead;
    return { x: ((v3.x + 1) / 2) * viewW, y: ((1 - v3.y) / 2) * viewH, unit };
  }

  // 줄 위에서 화면 가로 위치가 frac(0~1)인 점의 x
  function solveX(lane, frac) {
    const c = frac * 2 - 1;
    const k = c * camera.aspect * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const a = new THREE.Vector3(0, lane.height, -lane.depth).applyMatrix4(camera.matrixWorldInverse);
    const d = new THREE.Vector3(1, 0, 0).transformDirection(camera.matrixWorldInverse);
    return -(a.x + k * a.z) / (d.x + k * d.z);
  }

  // 창틀 안이고 화면 안인지
  function visible(x, y) {
    if (x < 0 || y < 0 || x > viewW || y > viewH) return false;
    let inside = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [xi, yi] = outline[i], [xj, yj] = outline[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function measureLane(lane) {
    const from = solveX(lane, 0) - 2 * lane.ring - 2; // 왼쪽 화면 밖
    const to = solveX(lane, 1) + 3 * lane.ring + 1; // 오른쪽 화면 밖
    // 창에 처음 보이는 곳
    let enter = from;
    for (let x = from; x < to; x += 0.02) {
      const p = project(x, lane.height, -lane.depth);
      if (visible(p.x, p.y)) { enter = x; break; }
    }
    return { from, to, enter };
  }

  // 모든 노트의 줄과 위치를 시간순으로 정한다. 같은 창 크기에서는 늘 같은 결과가 나온다.
  function layout() {
    laneInfo = LANES.map(measureLane);
    placed = [];
    const at = (p, i, now) => {
      const lane = LANES[p.lane];
      return project(p.hitX + (DRIVE * (now - playable[i].time)) / 1000, lane.height, -lane.depth);
    };
    // 두 노트 중 하나의 판정 순간에 고리가 겹치는지
    const clash = (p, i, q, j) => [playable[i].time, playable[j].time].some((t) => {
      const a = at(p, i, t), b = at(q, j, t);
      return Math.hypot(a.x - b.x, a.y - b.y) < (a.unit + b.unit) * LANES[p.lane].ring;
    });
    const free = (p, i) => {
      const spot = at(p, i, playable[i].time);
      if (!visible(spot.x, spot.y)) return false; // 판정 순간에 창틀에 가려지는 자리
      for (let j = i - 1; j >= 0 && playable[i].time - playable[j].time < 4000; j--) {
        if (placed[j].lane === p.lane && clash(p, i, placed[j], j)) return false;
      }
      return true;
    };
    playable.forEach((note, i) => {
      const home = LANES.findIndex((l) => note.y < l.until);
      const order = LANES.map((_, k) => k).sort((a, b) => Math.abs(a - home) - Math.abs(b - home) || b - a);
      const base = HIT.left + (HIT.right - HIT.left) * THREE.MathUtils.clamp(note.x / 512, 0, 1);
      const make = (lane, shift) => {
        const { enter } = laneInfo[lane];
        const frac = THREE.MathUtils.clamp(base + shift, HIT.left, HIT.right);
        const want = solveX(LANES[lane], frac);
        const right = solveX(LANES[lane], HIT.right);
        const hitX = Math.min(right, Math.max(want, enter + DRIVE * MIN_VISIBLE));
        // goal: 정한 화면 가로 위치. 보이는 시간 때문에 옮겼으면 옮긴 위치
        const goal = hitX === want ? frac : project(hitX, LANES[lane].height, -LANES[lane].depth).x / viewW;
        return { lane, hitX, goal, moved: lane !== home, shifted: shift !== 0, tight: false };
      };
      const steps = [0];
      for (let s = 0.02; s <= HIT.right - HIT.left; s += 0.02) steps.push(s, -s);
      for (const shift of steps) {
        for (const lane of order) {
          const p = make(lane, shift);
          if (free(p, i)) { placed.push(p); return; }
        }
      }
      placed.push({ ...make(home, 0), tight: true });
    });
  }

  function positionX(i, now) {
    return placed[i].hitX + (DRIVE * (now - playable[i].time)) / 1000;
  }

  function spawn(i) {
    const lane = LANES[placed[i].lane];
    const head = new THREE.Group();
    const add = (geometry, color, pos, scale) => {
      const m = new THREE.Mesh(geometry, mat(color));
      m.position.set(...pos);
      m.scale.set(...scale);
      head.add(m);
      return m;
    };
    heads[lane.kinds[i % lane.kinds.length]](add);
    head.scale.setScalar(lane.ring);
    overlay.add(head);
    let stem = null;
    if (lane.height > 0.1) {
      head.rotation.y = camera.rotation.y * 0.6;
      stem = new THREE.Mesh(STEM, STEM_MAT);
      stem.scale.set(0.07, lane.height, 0.07);
      scene.add(stem);
    }
    live.set(i, { head, stem });
  }

  function remove(i) {
    const n = live.get(i);
    overlay.remove(n.head);
    if (n.stem) scene.remove(n.stem);
    live.delete(i);
  }

  function clear() {
    for (const i of [...live.keys()]) remove(i);
    g2.clearRect(0, 0, ringCanvas.width, ringCanvas.height);
  }

  // now: 곡의 시각(ms)
  function update(now) {
    playable.forEach((_, i) => {
      const { from, to } = laneInfo[placed[i].lane];
      const x = positionX(i, now);
      if (x < from || x > to) {
        if (live.has(i)) remove(i);
        return;
      }
      if (!live.has(i)) spawn(i);
      const lane = LANES[placed[i].lane];
      const { head, stem } = live.get(i);
      head.position.set(x, lane.height, -lane.depth);
      if (stem) stem.position.copy(head.position);
    });
    drawRings(now);
  }

  // 고리는 물체에 붙어 함께 움직인다.
  function drawRings(now) {
    g2.setTransform(dpr, 0, 0, dpr, 0, 0);
    g2.clearRect(0, 0, viewW, viewH);
    // 먼저 칠 노트가 위에 오도록 늦은 것부터 그린다.
    for (const i of [...live.keys()].sort((a, b) => b - a)) {
      const dt = now - playable[i].time;
      if (dt < -preempt || dt > RING_OUT) continue;
      const lane = LANES[placed[i].lane];
      const { x, y, unit } = project(positionX(i, now), lane.height, -lane.depth);
      const r = unit * lane.ring;
      const ring = (radius, color, width) => {
        g2.beginPath();
        g2.arc(x, y, radius, 0, Math.PI * 2);
        g2.strokeStyle = color;
        g2.lineWidth = width;
        g2.stroke();
      };
      g2.globalAlpha = dt < 0 ? Math.min(1, (dt + preempt) / RING_IN) : 1 - dt / RING_OUT;
      ring(r, 'rgba(90, 52, 36, 0.35)', 5);
      ring(r, 'rgba(255, 244, 220, 0.9)', 2.5);
      if (dt < 0) ring(r * (1 + 1.8 * (-dt / preempt)), 'rgba(255, 238, 205, 0.8)', 2);
    }
    g2.globalAlpha = 1;
  }

  return {
    playable,
    preempt,
    overlay,
    update,
    clear,
    get live() { return live; },
    get placed() { return placed; },
    get liveCount() { return live.size; },
    project,
    visible,

    // 첫 물체가 창밖에서 들어오려면 곡보다 몇 초 먼저 달려야 하는지
    leadTime() {
      return Math.max(0, ...playable.map((n, i) => (placed[i].hitX - laneInfo[placed[i].lane].from) / DRIVE - n.time / 1000));
    },

    resize(newOutline, w, h, ratio) {
      outline = newOutline;
      viewW = w;
      viewH = h;
      dpr = ratio;
      ringCanvas.width = Math.round(w * ratio);
      ringCanvas.height = Math.round(h * ratio);
      clear(); // 다음 update에서 새 위치로 다시 만든다.
      layout();
    },

    // 개발용: 모든 노트를 판정 시각에 놓고, 정한 위치와 물체 중심의 화면 거리(px)와 보이는 시간을 잰다.
    measure() {
      const results = playable.map((note, i) => {
        update(note.time);
        const p = live.get(i).head.getWorldPosition(new THREE.Vector3()).project(camera);
        const px = Math.abs((p.x + 1) / 2 - placed[i].goal) * viewW;
        return { i, ...placed[i], px, frac: (p.x + 1) / 2, shown: (placed[i].hitX - laneInfo[placed[i].lane].enter) / DRIVE };
      });
      clear();
      return results;
    },
  };
}
