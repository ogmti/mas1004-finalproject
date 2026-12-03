import * as THREE from 'three';
import { DRIVE, RAIL, ROAD, ROWS, WIRE } from './road.js';

// 창밖은 -z, 차의 앞쪽은 -x이므로 풍경은 +x로 움직인다. 카메라는 앞쪽으로 LOOK_AHEAD만큼 돌아 있다.
// 땅 위의 것은 같은 속도로 움직이고 원근 때문에 가까울수록 화면에서 빨라진다.
// 아주 먼 산과 구름만 더 느린 속도를 준다.
export const LOOK_AHEAD = THREE.MathUtils.degToRad(42);
export const MAX_ASPECT = 2; // 이 비율까지 풍경이 끊기지 않게 넓이를 잡는다.

// 매번 같은 풍경이 나오도록 고정된 난수를 쓴다.
let seed = 1004;
function rand(a = 0, b = 1) {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return a + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (b - a);
}
const pick = (list) => list[Math.floor(rand(0, list.length))];

const materials = new Map();
function mat(color, fog = true) {
  const key = `${color}/${fog}`;
  if (!materials.has(key)) materials.set(key, new THREE.MeshLambertMaterial({ color, flatShading: true, fog }));
  return materials.get(key);
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
const TRUNK = new THREE.CylinderGeometry(0.7, 1, 1, 6);
const LEAF = new THREE.IcosahedronGeometry(1, 0);
const CLOUD = new THREE.IcosahedronGeometry(1, 1);
const CLOUD_MAT = new THREE.MeshBasicMaterial({ color: 0xfbe3c8, fog: false });
const PINE = new THREE.ConeGeometry(1, 1, 6);
const ROOF = new THREE.CylinderGeometry(0, 0.71, 1, 4).rotateY(Math.PI / 4);
const BALE = new THREE.CylinderGeometry(1, 1, 1, 10);
const DASH = new THREE.PlaneGeometry(1.5, 0.16).rotateX(-Math.PI / 2); // 간격 3.5m의 차선 점선
// 도로에 그린 화살표. 차가 가는 방향(-x)을 가리키고, 실제처럼 가는 방향으로 길다.
const ARROW = new THREE.ShapeGeometry(new THREE.Shape(
  [[-2.5, 0], [-1.4, -0.45], [-1.4, -0.16], [2.5, -0.16], [2.5, 0.16], [-1.4, 0.16], [-1.4, 0.45]].map((p) => new THREE.Vector2(...p)),
)).rotateX(-Math.PI / 2);

function add(group, geometry, color, [x, y, z], [sx, sy, sz], fog = true) {
  const mesh = new THREE.Mesh(geometry, mat(color, fog));
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  group.add(mesh);
  return mesh;
}

function tree() {
  const g = new THREE.Group();
  if (rand() < 0.35) {
    const h = rand(5, 8);
    const c = pick([0x55683f, 0x4c6145]);
    add(g, TRUNK, 0x6a4a35, [0, 0.6, 0], [0.2, 1.2, 0.2]);
    add(g, PINE, c, [0, h * 0.42, 0], [1.7, h * 0.6, 1.7]);
    add(g, PINE, c, [0, h * 0.72, 0], [1.2, h * 0.5, 1.2]);
  } else {
    const h = rand(2, 3.4);
    const c = pick([0x8a8f45, 0xb08a3e, 0xc9793c, 0x6f7f42]);
    add(g, TRUNK, 0x6a4a35, [0, h / 2, 0], [0.24, h, 0.24]);
    add(g, LEAF, c, [0, h + 0.7, 0], [1.7, 1.4, 1.6]).rotation.y = rand(0, 6);
    add(g, LEAF, c, [0.9, h + 0.2, 0.2], [1.1, 0.9, 1.1]).rotation.y = rand(0, 6);
  }
  return g;
}

// 집 창문. 저녁이 되면 집마다 조금씩 다른 때에 불이 켜지도록 집마다 재질을 따로 둔다(journey.js).
const windows = []; // { material, on }: on은 불이 켜지는 곡 진행률
function glass(on) {
  const material = new THREE.MeshLambertMaterial({ color: 0xffd98a, flatShading: true, emissive: 0xffb54a, emissiveIntensity: 0 });
  windows.push({ material, on });
  return material;
}
function pane(g, material, [x, y, z], [sx, sy, sz]) {
  const mesh = new THREE.Mesh(BOX, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  g.add(mesh);
}

function house() {
  const g = new THREE.Group();
  const w = rand(6, 10), h = rand(3, 4.2), d = rand(5, 7);
  add(g, BOX, pick([0xf0dfc0, 0xe6cda8, 0xd9bd9c]), [0, h / 2, 0], [w, h, d]);
  add(g, ROOF, pick([0xa8553c, 0x8c4a3a, 0x5f6f78]), [0, h + 1, 0], [w * 1.15, 2, d * 1.15]);
  // 난수를 더 쓰면 풍경 배치가 바뀌므로, 켜지는 때는 집 순서로 정한다.
  const material = glass(0.7 + ((windows.length * 0.618) % 1) * 0.15);
  for (const x of [-w * 0.25, w * 0.25]) pane(g, material, [x, h * 0.55, d / 2], [1.1, 1.1, 0.15]);
  return g;
}

// 우리 집: 다른 집과 같은 모양새로 조금 크게. 길 쪽(+z)에 대문과 우편함이 있다.
export const HOME = { depth: 42, half: 9 }; // 창에서 집 앞면까지의 거리, 가리면 안 되는 반폭
function home() {
  const g = new THREE.Group();
  const w = 12, h = 4.8, d = 8;
  add(g, BOX, 0xf3dfb8, [0, h / 2, 0], [w, h, d]);
  add(g, ROOF, 0x9a4a36, [0, h + 1.3, 0], [w * 1.18, 2.6, d * 1.18]);
  add(g, BOX, 0x8a4a38, [w * 0.28, h + 2, -d * 0.1], [0.8, 2.2, 0.8]); // 굴뚝
  const lit = glass(0.7);
  for (const x of [-w * 0.3, w * 0.3]) pane(g, lit, [x, h * 0.55, d / 2], [1.6, 1.3, 0.15]);
  add(g, BOX, 0x7a5038, [0, 1.1, d / 2], [1.3, 2.2, 0.15]); // 현관문
  pane(g, lit, [0.9, 2.3, d / 2 + 0.1], [0.25, 0.25, 0.1]); // 현관 등
  // 낮은 울타리와 대문
  const front = d / 2 + 4;
  for (const [a, b] of [[-w / 2 - 1, -1.4], [1.4, w / 2 + 1]]) {
    add(g, BOX, 0xe9dcc6, [(a + b) / 2, 0.9, front], [b - a, 0.12, 0.1]);
    add(g, BOX, 0xe9dcc6, [(a + b) / 2, 0.45, front], [b - a, 0.12, 0.1]);
    for (let x = a; x <= b + 0.01; x += 1.2) add(g, BOX, 0xe9dcc6, [x, 0.6, front], [0.14, 1.2, 0.14]);
  }
  for (const x of [-1.4, 1.4]) add(g, BOX, 0xb9ab95, [x, 0.8, front], [0.35, 1.6, 0.35]); // 대문 기둥
  add(g, BOX, 0x6f7f5a, [0, 0.65, front], [2.4, 1.1, 0.08]); // 대문
  for (let z = d / 2 + 0.8; z < front; z += 1.1) add(g, BOX, 0xd9cbb4, [0, 0.02, z], [1, 0.04, 0.7]); // 디딤돌
  // 우편함
  add(g, BOX, 0x6b5a4c, [2.6, 0.55, front + 0.4], [0.1, 1.1, 0.1]);
  add(g, BOX, 0xc8553c, [2.6, 1.2, front + 0.4], [0.5, 0.35, 0.35]);
  return g;
}

function pole(spacing) {
  const g = new THREE.Group();
  add(g, TRUNK, 0x6b5a4c, [0, 4.5, 0], [0.16, 9, 0.16]);
  add(g, BOX, 0x6b5a4c, [0, 8.2, 0], [0.14, 0.14, 2]);
  add(g, BOX, 0x6b5a4c, [0, 7.4, 0], [0.14, 0.14, 1.4]);
  // 다음 전봇대까지 처진 전선
  const lineMat = new THREE.LineBasicMaterial({ color: 0x57483f });
  for (const [y, z] of [[WIRE.top, -0.8], [WIRE.top, 0.8], [WIRE.low.top, 0.5]]) {
    const points = [];
    for (let i = 0; i <= 10; i++) {
      const u = i / 10;
      points.push(new THREE.Vector3(u * spacing, y - WIRE.sag * u * (1 - u), z));
    }
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), lineMat));
  }
  return g;
}

// 길가에 같은 종류로 심은 가로수
// 노트가 될 수 있는 줄의 물체는 모두 같은 모양이다. 노트는 이 모양을 그대로 써서 윤곽선을 그린다.
function roadTree() {
  const g = new THREE.Group();
  add(g, TRUNK, 0x6a4a35, [0, 1.2, 0], [0.22, 2.4, 0.22]);
  add(g, LEAF, 0x8a8f45, [0, 3.3, 0], [1.4, 1.3, 1.4]).rotation.y = 0.6;
  return g;
}

function delineator() {
  const g = new THREE.Group();
  add(g, BOX, 0xe9dcc6, [0, 0.35, 0], [0.12, 0.7, 0.12]);
  add(g, BOX, 0xd8803f, [0, 0.6, 0.07], [0.1, 0.12, 0.02]);
  return g;
}

function dashMark() {
  const g = new THREE.Group();
  add(g, DASH, 0xd9cbb4, [0, 0, 0], [1, 1, 1]);
  return g;
}

// 도로 가장자리 선 위의 표지병
function stud() {
  const g = new THREE.Group();
  add(g, BOX, 0xe9dcc6, [0, 0.03, 0], [0.32, 0.06, 0.18]);
  add(g, BOX, 0xf2b04a, [0.165, 0.03, 0], [0.01, 0.04, 0.14]);
  return g;
}

export const rowObject = { tree: roadTree, bale: () => bale(), post: delineator, dash: dashMark, stud };

// 들판에 누워 있는 둥근 건초더미
function bale() {
  const g = new THREE.Group();
  add(g, BALE, 0xd9b45e, [0, 0.7, 0], [0.7, 0.9, 0.7]).rotation.x = Math.PI / 2;
  return g;
}

function railPiece() {
  const g = new THREE.Group();
  add(g, BOX, 0xbfb5a6, [0, RAIL.height, 0], [2.02, 0.22, 0.06]);
  add(g, BOX, 0x8f8579, [0, RAIL.height / 2, -0.06], [0.08, RAIL.height, 0.08]);
  return g;
}

// 차가 다가오는 쪽(+x)을 보는 길 안내 표지판
function sign() {
  const g = new THREE.Group();
  add(g, BOX, 0x8f8579, [0, 1, 0], [0.08, 2, 0.08]);
  add(g, BOX, 0x4f7a5e, [0.06, 1.9, 0], [0.05, 0.7, 1.3]);
  add(g, BOX, 0xe9dcc6, [0.09, 1.9, 0], [0.01, 0.08, 0.9]);
  return g;
}

function cloud() {
  const g = new THREE.Group();
  const n = Math.floor(rand(3, 6));
  for (let i = 0; i < n; i++) {
    const s = rand(9, 16);
    const puff = new THREE.Mesh(CLOUD, CLOUD_MAT);
    puff.position.set((i - n / 2) * 13, rand(0, 4), rand(-4, 4));
    puff.scale.set(s * 1.3, s * 0.5, s * 0.6);
    g.add(puff);
  }
  return g;
}

// 양 끝 높이가 이어지는 산등성이
function ridge(width, steps, base, amp, color, fog) {
  const p = [rand(0, 6), rand(0, 6), rand(0, 6)];
  const height = (i) => {
    const a = ((i % steps) / steps) * Math.PI * 2;
    return base + amp * (0.5 * Math.sin(a * 5 + p[0]) + 0.3 * Math.sin(a * 11 + p[1]) + 0.2 * Math.sin(a * 23 + p[2]));
  };
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, -3);
  for (let i = 0; i <= steps; i++) shape.lineTo(-width / 2 + (i / steps) * width, height(i));
  shape.lineTo(width / 2, -3);
  return new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color, fog }));
}

export function createScenery(scene) {
  scene.fog = new THREE.Fog(0xf0bd8c, 60, 750);
  const hemi = new THREE.HemisphereLight(0xffe8cc, 0x8a6a50, 2.1);
  scene.add(hemi);
  const sunLight = new THREE.DirectionalLight(0xffc98a, 1.8);
  sunLight.position.set(-30, 25, 20);
  scene.add(sunLight);

  const sun = new THREE.Mesh(
    new THREE.CircleGeometry(26, 40),
    new THREE.MeshBasicMaterial({ color: 0xffefc4, fog: false }),
  );
  sun.position.set(-110, 72, -700);
  // 아주 먼 배경(해, 산, 구름)은 카메라와 같은 각도로 돌려 화면과 나란히 둔다.
  const backdrop = new THREE.Group();
  backdrop.rotation.y = LOOK_AHEAD;
  backdrop.add(sun);
  scene.add(backdrop);

  // 밤하늘의 별. 산과 구름보다 멀리 둔다. 밝기는 journey.js가 정한다.
  const starPoints = [];
  for (let i = 0; i < 260; i++) starPoints.push(rand(-1100, 1100), rand(30, 330), -720);
  const stars = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(starPoints, 3)),
    new THREE.PointsMaterial({ color: 0xfff3d6, size: 2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0 }),
  );
  stars.visible = false;
  backdrop.add(stars);

  const plane = (color, zNear, zFar, y) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(4000, zFar - zNear).rotateX(-Math.PI / 2), mat(color));
    mesh.position.set(0, y, -(zNear + zFar) / 2);
    scene.add(mesh);
  };
  plane(0x9c9a52, 5, 900, -0.15);
  plane(0x75695f, ROAD.near, ROAD.far, -0.05);
  // 도로 양쪽의 이어진 흰 선
  for (const z of [ROAD.lines[0], ROAD.lines[2]]) plane(0xd9cbb4, z - 0.08, z + 0.08, 0);

  const layers = {};
  // right: 물체가 이 x를 지나면 왼쪽 먼 곳으로 돌아간다(화면 오른쪽 밖).
  const layer = (name, speed, right, parent = scene) => (layers[name] = { speed, right, parent, items: [] });
  // kind: 노트가 될 수 있는 줄(ROWS)이면 그 이름. 판정선에 맞춰 줄 전체를 조금 밀 수 있다(setRowShift).
  const rowShift = {};
  let ease = null; // { from, to, at }: 줄을 미는 중
  const SHIFT_EASE = 1.2;
  const put = (l, object, x, y, z, width, kind = null) => {
    object.position.set(x, y, z);
    l.parent.add(object);
    l.items.push({ object, x, width, kind });
  };
  const baseX = (it) => it.x + (it.kind ? rowShift[it.kind] ?? 0 : 0);
  // 일정한 간격으로 반복되는 물체
  const row = (l, spacing, width, make) => {
    const n = Math.round(width / spacing);
    for (let i = 0; i < n; i++) make(i * spacing, n * spacing);
  };

  const clouds = layer('clouds', 1.2, 1200, backdrop);
  row(clouds, 150, 2400, (x, w) => put(clouds, cloud(), x + rand(-45, 45), rand(60, 125), rand(-540, -500), w));

  const far = layer('mountains', 3, 1800, backdrop);
  const mountainMats = [];
  for (const [z, base, amp, color] of [[-440, 44, 26, 0xb58f86], [-340, 24, 14, 0xa08468]]) {
    const w = 1800;
    const first = ridge(w, 120, base, amp, color, false);
    mountainMats.push(first.material);
    put(far, first, 0, 0, z, w * 2);
    put(far, first.clone(), w, 0, z, w * 2);
  }

  const mid = layer('hills', DRIVE, 45);
  {
    const ridges = layer('ridge', DRIVE, 600);
    const w = 1000;
    const first = ridge(w, 120, 7, 5, 0x9a8a4c, true);
    mountainMats.push(first.material);
    put(ridges, first, 0, 0, -165, w * 2);
    put(ridges, first.clone(), w, 0, -165, w * 2);
  }
  const fieldColors = [0xb7a552, 0xc9ab58, 0x9d9c50, 0xd0b266, 0xa8a050];
  row(mid, 40, 880, (x, w) => {
    for (const [a, b] of [[20, 50], [50, 95], [95, 166]]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(40, b - a).rotateX(-Math.PI / 2), mat(pick(fieldColors)));
      put(mid, strip, x, -0.1, -(a + b) / 2, w);
    }
  });
  row(mid, 32, 880, (x, w) => put(mid, house(), x + rand(-10, 10), 0, rand(-120, -55), w));
  row(mid, 16, 880, (x, w) => put(mid, tree(), x + rand(-7, 7), 0, rand(-125, -50), w));

  const near = layer('trees', DRIVE, 30);
  row(near, WIRE.spacing, 264, (x, w) => put(near, pole(WIRE.spacing), x, 0, -WIRE.depth - 0.8, w));
  row(near, 13, 234, (x, w) => put(near, tree(), x + rand(-5, 5), 0, rand(-34, -21), w));

  // 노트가 될 수 있는 줄(road.js의 ROWS)은 흔들지 않고 정확히 같은 간격으로 놓는다.
  const field = layer('field', DRIVE, 10);
  row(field, ROWS.bale.spacing, 140, (x, w) => put(field, bale(), x, 0, -ROWS.bale.depth, w, 'bale'));

  const signs = layer('signs', DRIVE, 10);
  row(signs, 150, 300, (x, w) => put(signs, sign(), x + 75, 0, -ROAD.far - 0.7, w));

  const side = layer('roadside', DRIVE, 10);
  row(side, ROWS.tree.spacing, 120, (x, w) => put(side, roadTree(), x, 0, -ROWS.tree.depth, w, 'tree'));
  // 도로의 차선과, 가까운 차선에 드물게 그려진 화살표(모두 차가 가는 방향)
  row(side, ROWS.dash.spacing, 120, (x, w) => put(side, dashMark(), x, 0, -ROWS.dash.depth, w, 'dash'));
  row(side, ROWS.stud.spacing, 120, (x, w) => put(side, stud(), x, 0, -ROWS.stud.depth, w, 'stud'));
  row(side, 60, 120, (x, w) => {
    const arrow = new THREE.Mesh(ARROW, mat(0xd9cbb4));
    put(side, arrow, x + 30, 0, -(ROAD.lines[0] + ROAD.lines[1]) / 2, w);
  });
  // 가드레일: RAIL.period마다 RAIL.length만큼(지금은 끊김 없이). 화면 밖에서만 돌아가도록 짧은 토막으로 나눈다.
  row(side, 2, RAIL.period, (x, w) => {
    if (x >= RAIL.length) return;
    put(side, railPiece(), x, 0, -RAIL.depth, w);
  });
  row(side, ROWS.post.spacing, 120, (x, w) => put(side, delineator(), x, 0, -ROWS.post.depth, w, 'post'));
  row(side, 0.5, 120, (x, w) => {
    const g = new THREE.Group();
    const h = rand(0.2, 0.5);
    add(g, PINE, pick([0x7f8a44, 0x95924a, 0xa99a4e]), [0, h / 2, 0], [0.22, h, 0.22]);
    if (rand() < 0.3) add(g, LEAF, pick([0xf4d6c0, 0xe58f6b, 0xf2c65c]), [0, h, 0], [0.09, 0.09, 0.09]);
    put(side, g, x + rand(-0.2, 0.2), 0, rand(-ROAD.far - 6.5, -ROAD.far - 0.9), w);
  });

  // 우리 집. 차가 멈추는 풍경 시각(stopAt)에 창 가운데(시선 방향)에 오도록 땅 위의 물체와 같은 속도로 움직인다.
  const homeObject = home();
  const homeX = -HOME.depth * Math.tan(LOOK_AHEAD);
  homeObject.position.set(0, 0, -HOME.depth - 4);
  homeObject.visible = false;
  scene.add(homeObject);
  let stopAt = null;
  // 집을 가리는 물체(집보다 앞이거나 바로 뒤의 나무, 집, 건초더미, 표지판)는 멈출 때 그 자리에 오는 바퀴에서만 숨긴다.
  // 그 바퀴는 화면 밖 왼쪽에서 시작하므로 화면 안에서 갑자기 사라지는 일이 없다.
  const BLOCKERS = ['trees', 'field', 'signs', 'roadside', 'hills'];
  const lap = (it, speed, right, time) => Math.floor((baseX(it) + speed * time - right) / it.width);
  function setHome(at) {
    stopAt = at;
    for (const name of BLOCKERS) {
      const { speed, right, items } = layers[name];
      for (const it of items) {
        it.hideLap = null;
        if (at === null || !it.object.isGroup) continue;
        const moved = baseX(it) + speed * at - right;
        const x = (((moved % it.width) + it.width) % it.width) + right - it.width;
        // 카메라(x=0)에서 집으로 가는 시선이 이 물체의 깊이에서 지나는 x 범위
        const k = -it.object.position.z / HOME.depth;
        if (k > 2.2) continue;
        if (Math.abs(x - homeX * k) < HOME.half * k + 3) it.hideLap = lap(it, speed, right, at);
      }
    }
  }

  function update(time) {
    if (ease) {
      ease.at ??= time;
      const u = Math.min((time - ease.at) / SHIFT_EASE, 1);
      const k = u * u * (3 - 2 * u);
      for (const [kind, v] of Object.entries(ease.to)) rowShift[kind] = (ease.from[kind] ?? 0) + (v - (ease.from[kind] ?? 0)) * k;
      if (u >= 1) ease = null;
    }
    for (const { speed, right, items } of Object.values(layers)) {
      for (const it of items) {
        // 오른쪽 화면 밖으로 나간 물체는 왼쪽 화면 밖에서 다시 나온다.
        const moved = baseX(it) + speed * time - right;
        it.object.position.x = (((moved % it.width) + it.width) % it.width) + right - it.width;
        if (it.hideLap !== undefined) it.object.visible = it.hideLap === null || lap(it, speed, right, time) !== it.hideLap;
      }
    }
    if (stopAt !== null) homeObject.position.x = homeX + DRIVE * (time - stopAt);
    homeObject.visible = stopAt !== null && homeObject.position.x > -700 && homeObject.position.x < 400;
  }
  update(0);
  return {
    layers, update, setHome,
    // 노트가 될 수 있는 줄을 줄마다 shift(m)만큼 민다(notes.js가 판정선에 맞춰 정한다).
    // 갑자기 튀지 않게 SHIFT_EASE초 동안 가장 가까운 쪽으로 미끄러진다.
    setRowShift(shift) {
      const to = {};
      for (const [kind, v] of Object.entries(shift)) {
        const s = ROWS[kind].spacing, now = rowShift[kind] ?? 0;
        const d = ((((v - now) % s) + s * 1.5) % s) - s / 2; // -s/2 ~ s/2
        to[kind] = now + d;
      }
      ease = { from: { ...rowShift }, to, at: null };
    },
    get rowShift() { return rowShift; },
    home: homeObject,
    // 하루의 시간에 따라 바꾸는 것(journey.js)
    sky: { fog: scene.fog, hemi, sunLight, sun, stars, clouds: CLOUD_MAT, mountains: mountainMats, windows },
  };
}
