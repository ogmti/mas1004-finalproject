import * as THREE from 'three';
import { DRIVE, RAIL, ROAD, ROWS, WIRE } from './road.js';
import { LOW } from './quality.js';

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

// 물체는 매끈하게 비춘다(각지지 않게, plan.md 결정 11). 하늘의 환경광도 받는다(look.js).
const materials = new Map();
const surface = (o) => new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0, ...o });
function mat(color, fog = true) {
  const key = `${color}/${fog}`;
  if (!materials.has(key)) materials.set(key, surface({ color, fog }));
  return materials.get(key);
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
// 각지지 않게(plan.md 결정 11): 크기와 자리는 그대로 두고 면만 잘게 나눈다. 사실적인 모델로 바꾸지는 않는다.
// 휴대폰(LOW)은 조금 덜 나눈다.
const DETAIL = LOW ? 2 : 4;
const TRUNK = new THREE.CylinderGeometry(0.7, 1, 1, LOW ? 12 : 20);
// 둥근 덩어리(잎, 구름): 잘게 나눈 공을 낮은 주파수로 부드럽게 울퉁불퉁하게 한다. 빛은 공처럼 매끈하게 받는다.
function blob(detail, k, amp) {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const pos = geo.attributes.position, nor = geo.attributes.normal, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const f = 1 + amp * (Math.sin(v.x * 3.1 + k) * Math.sin(v.y * 2.7 + k * 1.7) + 0.6 * Math.sin(v.z * 4.3 + v.x * 2.1 + k * 0.6));
    nor.setXYZ(i, v.x, v.y, v.z);
    pos.setXYZ(i, v.x * f, v.y * f * (v.y < -0.4 ? 0.85 : 1), v.z * f); // 아래쪽은 조금 평평하게
  }
  return geo;
}
// 나뭇잎 덩어리 몇 가지
const LEAVES = [1.3, 2.6, 3.9, 5.2].map((k) => blob(DETAIL, k, 0.07));
const PINE7 = new THREE.ConeGeometry(1, 1, LOW ? 16 : 28, 3);
// 색을 밝게(k > 1) 또는 어둡게(k < 1)
const tone = (color, k) => new THREE.Color(color).multiplyScalar(k).getHex();
const CLOUD = blob(DETAIL, 6.5, 0.07);
const CLOUD_MAT = new THREE.MeshBasicMaterial({ color: 0xfbe3c8, fog: false });
const ROOF = new THREE.CylinderGeometry(0, 0.71, 1, 4).rotateY(Math.PI / 4);
// 지붕 단면을 x 방향으로 늘인 모양(용마루가 x를 따라 간다). 폭·높이·깊이 1, 밑면 가운데가 원점.
function prism(points) {
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y))), { depth: 1, bevelEnabled: false });
  return geo.translate(0, 0, -0.5).rotateY(Math.PI / 2);
}
const GABLE = prism([[-0.5, 0], [0.5, 0], [0, 1]]); // 맞배지붕
const GAMBREL = prism([[-0.5, 0], [0.5, 0], [0.37, 0.58], [0, 1], [-0.37, 0.58]]); // 헛간 지붕(아래가 가파르다)
const BALE = new THREE.CylinderGeometry(1, 1, 1, LOW ? 18 : 30);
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

// 해 그림자(4-4단계 화질 업그레이드). 땅에 닿는 물체는 그림자를 드리우고 받는다.
// 평평한 것(땅, 도로 선)은 받기만 한다. cast = false면 받기만(작은 풀처럼 그림자가 의미 없는 것).
function shade(object, cast = true) {
  object.traverse((o) => {
    if (!o.isMesh || !o.material.isMeshStandardMaterial) return;
    const flat = o.geometry.type === 'PlaneGeometry' || o.geometry.type === 'ShapeGeometry';
    o.castShadow = cast && !flat;
    o.receiveShadow = true;
  });
  return object;
}

// 둥근 나무의 잎: 가운데 큰 덩어리, 옆과 위의 작은 덩어리. 아래·뒤는 조금 어둡고 위는 조금 밝다.
function crown(g, r, color, [cx, cy], size) {
  const leaf = (dx, dy, dz, sx, sy, sz, k) => {
    const m = add(g, LEAVES[Math.floor(r(0, LEAVES.length))], tone(color, k), [cx + dx * size, cy + dy * size, dz * size], [sx * size, sy * size, sz * size]);
    m.rotation.set(r(-0.3, 0.3), r(0, 6.28), r(-0.3, 0.3));
  };
  leaf(0, 0, 0, 1, 0.88, 0.95, 1.06);
  leaf(r(-0.75, -0.5), r(-0.35, -0.15), r(-0.4, -0.1), 0.62, 0.55, 0.6, 0.86);
  leaf(r(0.5, 0.75), r(-0.3, -0.05), r(-0.2, 0.3), 0.66, 0.58, 0.62, 0.93);
  leaf(r(-0.25, 0.25), r(0.5, 0.7), r(-0.2, 0.2), 0.6, 0.5, 0.58, 1.1);
  if (r() < 0.6) leaf(r(-0.3, 0.3), r(-0.1, 0.2), r(0.45, 0.65), 0.5, 0.45, 0.5, 1.04);
}

function pineTree(r) {
  const g = new THREE.Group();
  const h = r(5, 8);
  const c = r() < 0.5 ? 0x55683f : 0x4c6145;
  add(g, TRUNK, 0x6a4a35, [0, 0.6, 0], [0.2, 1.2, 0.2]);
  add(g, PINE7, tone(c, 0.9), [0, h * 0.34, 0], [1.8, h * 0.5, 1.8]).rotation.y = r(0, 6);
  add(g, PINE7, c, [0, h * 0.58, 0], [1.4, h * 0.42, 1.4]).rotation.y = r(0, 6);
  add(g, PINE7, tone(c, 1.1), [0, h * 0.8, 0], [0.95, h * 0.34, 0.95]).rotation.y = r(0, 6);
  return g;
}

function tree() {
  const r = lookRand(Math.floor(rand(0, 1e6)));
  if (r() < 0.35) return pineTree(r);
  const g = new THREE.Group();
  const h = r(2, 3.4);
  const c = [0x8a8f45, 0xb08a3e, 0xc9793c, 0x6f7f42][Math.floor(r(0, 4))];
  add(g, TRUNK, 0x6a4a35, [0, h / 2, 0], [0.24, h, 0.24]);
  crown(g, r, c, [0, h + 0.6], 1.45);
  return g;
}

// 집 창문. 저녁이 되면 집마다 조금씩 다른 때에 불이 켜지도록 집마다 재질을 따로 둔다(journey.js).
const windows = []; // { material, on }: on은 불이 켜지는 곡 진행률
function glass(on) {
  const material = surface({ color: 0xffd98a, emissive: 0xffb54a, emissiveIntensity: 0 });
  windows.push({ material, on });
  return material;
}
function pane(g, material, [x, y, z], [sx, sy, sz]) {
  const mesh = new THREE.Mesh(BOX, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  g.add(mesh);
}

// 들판 너머의 집 세 종류(2026-12-04 사용자 의견: 집이 다 똑같이 생겨 어색하다).
// 0: 모임지붕 단층집, 1: 맞배지붕 2층집, 2: 헛간(창문 없이 큰 문)
const WALLS = [0xf0dfc0, 0xe6cda8, 0xd9bd9c];
const ROOFS = [0xa8553c, 0x8c4a3a, 0x5f6f78];
function house() {
  const g = new THREE.Group();
  const type = Math.floor(rand(0, 3));
  // 난수를 더 쓰면 풍경 배치가 바뀌므로, 켜지는 때는 집 순서로 정한다.
  const on = () => 0.7 + ((windows.length * 0.618) % 1) * 0.15;
  if (type === 0) {
    const w = rand(6, 10), h = rand(3, 4.2), d = rand(5, 7);
    add(g, BOX, pick(WALLS), [0, h / 2, 0], [w, h, d]);
    add(g, ROOF, pick(ROOFS), [0, h + 1, 0], [w * 1.15, 2, d * 1.15]);
    const material = glass(on());
    for (const x of [-w * 0.25, w * 0.25]) pane(g, material, [x, h * 0.55, d / 2], [1.1, 1.1, 0.15]);
  } else if (type === 1) {
    const w = rand(5.5, 7.5), h = rand(5.6, 6.6), d = rand(5, 6.5);
    add(g, BOX, pick(WALLS), [0, h / 2, 0], [w, h, d]);
    add(g, GABLE, pick(ROOFS), [0, h - 0.05, 0], [w * 1.08, 2.2, d * 1.2]);
    add(g, BOX, 0xcdb898, [0, h * 0.5, d / 2 + 0.05], [w * 1.02, 0.18, 0.1]); // 층 사이 띠
    const material = glass(on());
    for (const y of [h * 0.25, h * 0.72]) for (const x of [-w * 0.26, w * 0.26]) pane(g, material, [x, y, d / 2], [0.95, 1, 0.15]);
  } else {
    const w = rand(8, 11), h = rand(3.4, 4.2), d = rand(6, 8);
    add(g, BOX, pick([0x9a4a3a, 0x8a5a44, 0xa0745a]), [0, h / 2, 0], [w, h, d]);
    add(g, GAMBREL, pick([0x5a4a42, 0x6a6058, 0x7a4a3a]), [0, h - 0.05, 0], [w * 1.05, 3.2, d * 1.12]);
    add(g, BOX, 0x5e3a2e, [0, h * 0.38, d / 2 + 0.03], [w * 0.32, h * 0.76, 0.08]); // 큰 문
    add(g, BOX, 0xe9dcc6, [0, h * 0.38, d / 2 + 0.08], [w * 0.32, 0.1, 0.02]); // 문의 흰 가로대
  }
  return g;
}

// 불빛 둘레의 부드러운 빛 번짐(그림 한 장을 겹친다)
let glowTexture = null;
function glow(position, size) {
  if (!glowTexture) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const grad = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255, 236, 190, 1)');
    grad.addColorStop(0.25, 'rgba(255, 200, 120, 0.5)');
    grad.addColorStop(1, 'rgba(255, 180, 90, 0)');
    x.fillStyle = grad;
    x.fillRect(0, 0, 64, 64);
    glowTexture = new THREE.CanvasTexture(c);
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  sprite.position.copy(position);
  sprite.scale.setScalar(size);
  return sprite;
}

// 우리 집: 다른 집과 같은 모양새로 조금 크게. 길 쪽(+z)에 대문과 우편함이 있다.
export const HOME = { depth: 42, half: 12 }; // 창에서 집 앞면까지의 거리, 가리면 안 되는 반폭(집 왼쪽의 가로등까지)
function home() {
  const g = new THREE.Group();
  const w = 12, h = 4.8, d = 8;
  add(g, BOX, 0xf3dfb8, [0, h / 2, 0], [w, h, d]);
  add(g, ROOF, 0x9a4a36, [0, h + 1.3, 0], [w * 1.18, 2.6, d * 1.18]);
  add(g, BOX, 0x8a4a38, [w * 0.28, h + 2, -d * 0.1], [0.8, 2.2, 0.8]); // 굴뚝
  const lit = glass(0.7);
  for (const x of [-w * 0.3, w * 0.3]) pane(g, lit, [x, h * 0.55, d / 2], [1.6, 1.3, 0.15]);
  add(g, BOX, 0x7a5038, [0, 1.1, d / 2], [1.3, 2.2, 0.15]); // 현관문
  // 현관 등: 문 옆 벽에 붙은 작은 등(받침, 갓, 전구). 불빛만 크면 벽에 박힌 빛처럼 보여서 등 모양을 두었다.
  const lampX = 1.05, lampY = 2.45, lampZ = d / 2 + 0.22;
  add(g, BOX, 0x3f3833, [lampX, lampY, d / 2 + 0.1], [0.12, 0.3, 0.2]); // 벽 받침
  add(g, BOX, 0x3f3833, [lampX, lampY + 0.17, lampZ], [0.26, 0.05, 0.26]); // 갓
  pane(g, lit, [lampX, lampY, lampZ], [0.17, 0.22, 0.17]); // 전구 유리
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
  // 도착 불빛(4-4단계 e): 대문 옆 가로등과 현관 등이 저녁이 되면 켜져 집 앞을 환하게 비춘다.
  // 불빛의 세기는 창문 불빛과 함께 journey.js가 정한다(windows의 light, glow).
  const px = -w / 2 - 2.2, pz = front + 1.2;
  add(g, TRUNK, 0x5d5148, [px, 2.4, pz], [0.12, 4.8, 0.12]);
  add(g, BOX, 0x5d5148, [px + 0.6, 4.75, pz], [1.3, 0.1, 0.1]);
  add(g, BOX, 0x4a413a, [px + 1.2, 4.62, pz], [0.55, 0.16, 0.4]);
  const bulb = glass(0.6);
  bulb.color.set(0xfff0c8);
  pane(g, bulb, [px + 1.2, 4.5, pz], [0.4, 0.08, 0.28]);
  const street = new THREE.PointLight(0xffc27a, 0, 32, 2);
  street.position.set(px + 1.2, 4.3, pz);
  g.add(street);
  // 현관 불빛은 벽에서 조금 떨어뜨려 벽에 뜨거운 점이 생기지 않게 한다.
  const porch = new THREE.PointLight(0xffb866, 0, 14, 2);
  porch.position.set(lampX, lampY - 0.1, d / 2 + 1.5);
  g.add(porch);
  windows.at(-1).light = [[street, 110], [porch, 9]];
  windows.at(-1).glow = [[glow(street.position, 3.2), 0.85], [glow(new THREE.Vector3(lampX, lampY, lampZ + 0.15), 0.7), 0.55]];
  for (const [sprite] of windows.at(-1).glow) g.add(sprite);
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

// 길가의 가로수(노트가 될 수 있다). look마다 크기, 기울기, 잎 색이 조금씩 다르다.
// 노트는 이 모양을 그대로 써서 윤곽선을 그린다. 잎의 가운데는 고리 높이(ROWS.tree.height) 가까이에 온다.
const ROAD_LEAF = [0x8a8f45, 0x7f8a44, 0x9a9446, 0xa8903f];
function roadTree(look = 0) {
  const r = lookRand(look);
  const g = new THREE.Group();
  const h = r(2.1, 2.6);
  const trunk = add(g, TRUNK, 0x6a4a35, [0, h / 2, 0], [0.2, h, 0.2]);
  trunk.rotation.z = r(-0.05, 0.05);
  crown(g, r, ROAD_LEAF[Math.floor(r(0, ROAD_LEAF.length))], [0, h + 0.75], r(1.05, 1.3));
  return g;
}
// 길가 뒤쪽에 섞여 자라는 나무(노트가 아닌 것만): 가끔 뾰족한 소나무
function fieldTree(look = 0) {
  const r = lookRand(look + 7);
  return r() < 0.22 ? pineTree(r) : roadTree(look);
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

// look(정수)마다 늘 같은 난수. 노트로 빛나는 물체가 풍경의 그 물체와 같은 모양이 되게 한다.
function lookRand(look) {
  let s = (Math.imul(look + 1, 2654435761) >>> 0) || 1;
  return (a = 0, b = 1) => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return a + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (b - a);
  };
}

// 멀리 있는 작은 집(노트가 될 수 있다). look마다 크기와 색이 조금씩 다르다.
function farHouse(look = 0) {
  const r = lookRand(look);
  const p = (list) => list[Math.floor(r(0, list.length))];
  const g = new THREE.Group();
  const type = Math.floor(r(0, 3)); // house()와 같은 세 종류(작게)
  if (type === 0) {
    const w = r(3.2, 4.6), h = r(2.1, 2.8), d = r(2.6, 3.4);
    add(g, BOX, p([0xead3ae, 0xe6cda8, 0xd9bd9c, 0xf0dfc0]), [0, h / 2, 0], [w, h, d]);
    add(g, ROOF, p([0xa8553c, 0x8c4a3a, 0x5f6f78, 0x9a6a4a]), [0, h + 0.62, 0], [w * 1.14, 1.25, d * 1.14]);
    add(g, BOX, 0x6b4a3a, [w * 0.22, 0.7, d / 2 + 0.01], [0.7, 1.4, 0.02]);
    add(g, BOX, 0xf2d7a0, [-w * 0.22, h * 0.6, d / 2 + 0.01], [0.8, 0.7, 0.02]);
  } else if (type === 1) {
    const w = r(2.8, 3.5), h = r(3.2, 3.7), d = r(2.6, 3.2);
    add(g, BOX, p([0xf0dfc0, 0xe6cda8, 0xdcc6a6]), [0, h / 2, 0], [w, h, d]);
    add(g, GABLE, p([0xa8553c, 0x5f6f78, 0x7a5a48]), [0, h - 0.03, 0], [w * 1.1, 1.1, d * 1.2]);
    add(g, BOX, 0x6b4a3a, [w * 0.24, 0.6, d / 2 + 0.01], [0.6, 1.2, 0.02]);
    for (const y of [h * 0.3, h * 0.74]) add(g, BOX, 0xf2d7a0, [-w * 0.2, y, d / 2 + 0.01], [0.6, 0.55, 0.02]);
  } else {
    const w = r(4.2, 5.2), h = r(2.0, 2.4), d = r(3, 3.6);
    add(g, BOX, p([0x9a4a3a, 0x8a5a44, 0xa0745a]), [0, h / 2, 0], [w, h, d]);
    add(g, GAMBREL, p([0x5a4a42, 0x6a6058]), [0, h - 0.03, 0], [w * 1.05, 1.6, d * 1.12]);
    add(g, BOX, 0x5e3a2e, [0, h * 0.4, d / 2 + 0.01], [w * 0.34, h * 0.8, 0.03]);
  }
  return g;
}

// 낮게 뜬 작은 구름(노트가 될 수 있다). 하늘의 큰 구름과 같은 색을 쓰고, look마다 모양이 다르다.
// 다른 줄처럼 원점은 땅이고, 고리의 중심(ROWS.cloud.height)에 구름이 뜬다.
function lowCloud(look = 0) {
  const r = lookRand(look);
  const g = new THREE.Group();
  const n = Math.floor(r(2, 5));
  for (let i = 0; i < n; i++) {
    const s = r(1.3, 2.3) * (i === Math.floor(n / 2) ? 1.15 : 1);
    const puff = new THREE.Mesh(CLOUD, CLOUD_MAT);
    puff.position.set((i - (n - 1) / 2) * r(1.9, 2.5), ROWS.cloud.height + r(-0.4, 0.4), r(-0.8, 0.8));
    puff.scale.set(s * 1.25, s * 0.72, s * 0.8);
    g.add(puff);
  }
  return g;
}

// 길가 풀 한 포기: 가늘고 뾰족한 풀잎 12~21개를 살짝 기울여 모으고, 셋에 하나쯤 꽃 1~3송이.
// 풀잎이 많아 한 덩어리(색은 꼭짓점마다)로 합쳐 그린다.
const BLADE = new THREE.ConeGeometry(1, 1, 4, 1).translate(0, 0.5, 0).toNonIndexed(); // 밑동이 원점
const STEM = new THREE.CylinderGeometry(0.014, 0.018, 1, 5).translate(0, 0.5, 0).toNonIndexed();
const PETAL = new THREE.SphereGeometry(1, LOW ? 6 : 10, LOW ? 4 : 6).toNonIndexed();
const BLADE_COLORS = [0x7d8a3c, 0x8f9644, 0x6f7d38, 0xa19c4c, 0x889a46];
const FLOWERS = [[0xf4efe2, 0xf2c14e], [0xf2c65c, 0xe39a3a], [0xe8a0a8, 0xf6d86b], [0xb9a6d9, 0xf6d86b]]; // 꽃잎, 가운데
const GRASS_MAT = surface({ vertexColors: true, roughness: 0.85 });
function grassClump(r) {
  const pos = [], nor = [], col = [];
  const m = new THREE.Matrix4(), nm = new THREE.Matrix3(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const v = new THREE.Vector3(), c = new THREE.Color();
  const part = (geo, color, [x, y, z], [sx, sy, sz], [rx, ry, rz] = [0, 0, 0]) => {
    m.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    nm.getNormalMatrix(m);
    c.set(color);
    const p = geo.attributes.position, n = geo.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const a = new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m);
      const b = new THREE.Vector3().fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
      pos.push(a.x, a.y, a.z); nor.push(b.x, b.y, b.z); col.push(c.r, c.g, c.b);
    }
  };
  const blades = Math.floor(r(12, 22)), h0 = r(0.5, 0.95);
  const base = BLADE_COLORS[Math.floor(r(0, BLADE_COLORS.length))];
  for (let i = 0; i < blades; i++) {
    const h = h0 * r(0.55, 1.15), a = r(0, Math.PI * 2), tilt = r(0.08, 0.45);
    part(BLADE, tone(base, r(0.85, 1.15)), [Math.cos(a) * r(0, 0.22), 0, Math.sin(a) * r(0, 0.14)],
      [r(0.05, 0.085), h, r(0.018, 0.03)], [Math.sin(a) * tilt, a, Math.cos(a) * tilt]);
  }
  if (r() < 0.32) {
    const [petal, center] = FLOWERS[Math.floor(r(0, FLOWERS.length))];
    const heads = Math.floor(r(1, 4));
    for (let j = 0; j < heads; j++) {
      const fh = h0 * r(0.85, 1.3), fx = r(-0.2, 0.2), fz = r(-0.08, 0.08), rad = r(0.075, 0.1);
      part(STEM, 0x6f8a3a, [fx, 0, fz], [1, fh, 1]);
      for (let k = 0; k < 5; k++) {
        const ang = (k / 5) * Math.PI * 2 + j;
        part(PETAL, petal, [fx + Math.cos(ang) * rad * 0.7, fh, fz + Math.sin(ang) * rad * 0.7], [rad * 0.85, 0.02, rad * 0.85]);
      }
      part(PETAL, center, [fx, fh + 0.012, fz], [rad * 0.5, 0.03, rad * 0.5]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, GRASS_MAT));
  return g;
}

// 들판에 누워 있는 둥근 건초더미. look마다 놓인 방향이 다르다.
function bale(look = 0) {
  const r = lookRand(look);
  const g = new THREE.Group();
  add(g, BALE, 0xd9b45e, [0, 0.7, 0], [0.7, 0.9, 0.7]).rotation.x = Math.PI / 2;
  g.rotation.y = r(-0.7, 0.7);
  return g;
}

// 들판을 걷는 양 떼(2026-12-10, 교수님 피드백: 풍경이 모두 규칙적이고 정적이라 불규칙하게 나타나 움직이는 동물이 있으면 좋겠다.
// 사용자: "소 말고 양만 들판을 걷게 하고(이거부터)", "울타리에 갇혀 있고 사각형이라 동물인지 눈에 잘 들어오지가 않네" → 울타리 없이,
// 둥근 털 뭉치 몸으로 만든다. 노트가 아니라 들판에 가끔(불규칙하게) 나타나는 풍경이다.
const FLEECE = blob(LOW ? 1 : 2, 2.2, 0.16); // 울퉁불퉁한 털 뭉치
const ROUND = new THREE.SphereGeometry(1, LOW ? 10 : 16, LOW ? 8 : 12);
const LEG = new THREE.CylinderGeometry(1, 0.8, 1, 6).translate(0, -0.5, 0); // 위(엉덩이)를 축으로 흔든다
const HOOF = new THREE.CylinderGeometry(1, 1.15, 1, 6).translate(0, -0.5, 0);
// 양 한 마리(머리는 +x, 원점은 발). 사용자: "양도 이런 식으로 외형을 더 사실적이게 바꾸면 좋을 것 같아"(2026-12-14)
// 덩어리 셋이던 몸을 실제 양처럼: 길쭉한 몸통에 어깨, 엉덩이, 등, 배의 털 뭉치를 겹쳐 울퉁불퉁한 털옷을 만들고,
// 털은 위가 밝고 배 쪽이 조금 어둡다(햇빛과 흙). 털옷 아래로 가는 다리와 짙은 발굽, 짧은 털 꼬리.
// 얼굴은 털 없이 길쭉한 주둥이(까만 얼굴 서퍽종, 가끔 흰 얼굴), 옆으로 처진 귀, 이마의 털 모자, 목은 털로 몸과 잇는다.
function sheep(r) {
  const g = new THREE.Group();
  const dark = r() < 0.12; // 가끔 검은 양
  const whiteFace = !dark && r() < 0.35;
  const wool = dark ? 0x564840 : [0xf2ebdd, 0xeee4d2, 0xf4eee4][Math.floor(r(0, 3))];
  const under = new THREE.Color(wool).multiplyScalar(0.84).getHex(); // 배 쪽, 흙 묻은 털
  const face = dark ? 0x241d19 : whiteFace ? 0xdccdb8 : 0x2f2621;
  const legC = dark || !whiteFace ? 0x2c241f : 0xbfae98;
  // 몸통과 털 뭉치
  add(g, FLEECE, wool, [0, 0.84, 0], [0.62, 0.34, 0.36]);
  add(g, FLEECE, wool, [0.3, 0.88, 0], [0.34, 0.33, 0.33]); // 어깨
  add(g, FLEECE, wool, [-0.34, 0.86, 0], [0.36, 0.33, 0.35]); // 엉덩이
  add(g, FLEECE, wool, [0, 1.04, 0], [0.46, 0.17, 0.27]); // 등
  add(g, FLEECE, under, [0, 0.63, 0], [0.48, 0.16, 0.29]); // 배
  add(g, FLEECE, under, [-0.6, 0.8, 0], [0.09, 0.15, 0.08]).rotation.z = 0.4; // 꼬리
  const legs = [];
  for (const [x, z] of [[-0.36, -0.15], [-0.36, 0.15], [0.34, -0.15], [0.34, 0.15]]) {
    add(g, FLEECE, under, [x, 0.56, z], [0.1, 0.11, 0.09]); // 다리 위쪽의 털
    const leg = add(g, LEG, legC, [x, 0.56, z], [0.042, 0.5, 0.042]);
    legs.push(leg);
  }
  // 발굽은 다리 끝에(다리가 흔들리지 않으므로 따로 둔다)
  for (const [x, z] of [[-0.36, -0.15], [-0.36, 0.15], [0.34, -0.15], [0.34, 0.15]]) add(g, HOOF, 0x1c1714, [x, 0.07, z], [0.048, 0.07, 0.05]);
  const head = new THREE.Group();
  add(head, FLEECE, wool, [-0.14, -0.06, 0], [0.22, 0.2, 0.19]); // 목
  add(head, ROUND, face, [0.1, 0, 0], [0.15, 0.14, 0.12]); // 머리
  add(head, ROUND, face, [0.25, -0.06, 0], [0.13, 0.085, 0.085]).rotation.z = -0.35; // 길쭉한 주둥이
  add(head, ROUND, dark || !whiteFace ? 0x16110f : 0x8a7262, [0.35, -0.1, 0], [0.035, 0.03, 0.05]); // 코
  add(head, FLEECE, wool, [0.02, 0.1, 0], [0.12, 0.08, 0.12]); // 이마의 털 모자
  for (const z of [-1, 1]) {
    // 옆으로 처진 귀
    const ear = add(head, ROUND, face, [0.06, 0.05, z * 0.15], [0.1, 0.025, 0.045]);
    ear.rotation.set(z * 0.5, z * 0.9, -0.3);
    add(head, ROUND, 0x0b0908, [0.17, 0.04, z * 0.095], [0.018, 0.018, 0.012]); // 눈
  }
  head.position.set(0.62, 0.98, 0);
  g.add(head);
  return { group: g, legs, head };
}
// 양 떼 하나(2~5마리). 걸어가지 않고 제자리에서 풀을 뜯는다(사용자: "굳이 걸어갈 필요는 없을거같아 그냥 제자리에서 고개 움직이면서
// 풀 뜯는 정도만"). 양마다 고개를 숙여 풀을 뜯다가(작게 끄덕이며 씹고) 가끔 천천히 고개를 들어 두리번거린다.
// 움직임은 모두 부드러운 곡선으로 잇고, 양마다 길이와 시작이 달라 같이 움직이지 않는다. alive(초)를 따른다.
function flock(look = 0) {
  const r = lookRand(look + 11);
  const g = new THREE.Group();
  const n = 2 + Math.floor(r(0, 4));
  const members = [];
  const ease = (u) => u * u * (3 - 2 * u);
  for (let i = 0; i < n; i++) {
    const m = sheep(r);
    m.group.position.set(r(-4, 4), 0, r(-2, 2));
    m.group.rotation.y = (r() < 0.5 ? 0 : Math.PI) + r(-0.7, 0.7); // 대체로 옆모습
    m.group.scale.setScalar(r(0.9, 1.1) * 1.2);
    // 다리는 조금씩 다르게 벌려 둔다(서 있는 자세)
    m.legs.forEach((leg) => { leg.rotation.z = r(-0.08, 0.08); });
    g.add(m.group);
    members.push({ ...m, period: r(7, 13), up: r(0.18, 0.32), phase: r(0, 30), chew: r(2.2, 3.2), look: r(-0.5, 0.5) });
  }
  // 한 주기: 고개 숙이고 풀 뜯기 → (up 비율만큼) 고개 들고 두리번 → 다시 숙이기. 오르내림은 1초 동안 부드럽게.
  g.userData.animate = (t) => {
    for (const m of members) {
      const u = t + m.phase, f = u - Math.floor(u / m.period) * m.period;
      const upFrom = m.period * (1 - m.up), RAMP = 1;
      const raised = f < upFrom ? 0 : ease(Math.min(1, (f - upFrom) / RAMP, (m.period - f) / RAMP));
      const down = 1 - raised;
      // 숙였을 때: 풀을 뜯으며 작게 끄덕인다. 들었을 때: 천천히 옆을 본다.
      const nod = down * Math.sin(u * m.chew) * 0.07;
      m.head.rotation.z = -1.05 * down + nod;
      m.head.rotation.y = raised * m.look * Math.sin(u * 0.7);
      m.head.position.y = 0.98 - 0.5 * down; // 숙이면 주둥이가 풀에 닿는다
      // 숨 쉬듯 몸이 아주 조금 오르내린다
      m.group.position.y = Math.sin(u * 1.3) * 0.008;
    }
  };
  return g;
}

export const rowObject = {
  tree: roadTree, post: delineator, dash: dashMark, stud, bale, house: farHouse, cloud: lowCloud,
};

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
  const n = Math.floor(rand(2, 5));
  for (let i = 0; i < n; i++) {
    const s = rand(9, 15);
    const puff = new THREE.Mesh(CLOUD, CLOUD_MAT);
    puff.position.set((i - n / 2) * 13, rand(0, 4), rand(-4, 4));
    puff.scale.set(s * 1.3, s * 0.5, s * 0.6);
    g.add(puff);
  }
  return g;
}

// 양 끝 높이가 이어지는 산등성이
// 산 능선의 점 개수. 120개(15m 간격)로 이으면 능선이 꺾인 직선으로 보이고 톱니처럼 자글자글했다.
// 사용자: "단색으로 하는데 산 윤곽선이 자글자글하고 화질이 깨진것처럼 보이는 것만 좀 해결해봐" → 같은 모양을 촘촘한 점(2m 간격)으로 잇는다.
const RIDGE_STEPS = 900;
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

// 땅의 결: 얼룩덜룩한 평평한 무늬만 입힌다(튀어나온 물체는 없다, plan.md 결정 9). 24m마다 반복.
let groundTexture = null;
function groundMat(color) {
  const key = `ground/${color}`;
  if (materials.has(key)) return materials.get(key);
  if (!groundTexture) {
    const r = lookRand(5);
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 500; i++) {
      const x = r() * 512, y = r() * 512, rad = 10 + r() * 70, v = Math.floor(190 + r() * 65);
      for (const dx of [-512, 0, 512]) for (const dy of [-512, 0, 512]) {
        const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad);
        gr.addColorStop(0, `rgba(${v},${v},${v - 15},0.35)`);
        gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = gr;
        g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2);
      }
    }
    for (let i = 0; i < 30000; i++) {
      const v = Math.floor(200 + r() * 55);
      g.fillStyle = `rgba(${v},${v},${v - 20},0.45)`;
      g.fillRect(r() * 512, r() * 512, 1, 1 + r() * 2);
    }
    groundTexture = new THREE.CanvasTexture(c);
    groundTexture.wrapS = groundTexture.wrapT = THREE.RepeatWrapping;
    groundTexture.colorSpace = THREE.SRGBColorSpace;
    groundTexture.anisotropy = 8;
  }
  materials.set(key, surface({ color, map: groundTexture, roughness: color === 0x75695f ? 0.82 : 0.88 }));
  return materials.get(key);
}
// 평면의 무늬 좌표를 미터 단위(24m에 한 번)로 늘린다. 좁은 선(1m 미만)은 무늬 없이 둔다.
function grain(geo) {
  const { width, height } = geo.parameters;
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * width / 24, uv.getY(i) * height / 24);
  return geo;
}

const SHADOW = { left: -90, right: 90, top: 90, bottom: -90 }; // 그림자 지도가 덮는 범위(빛에서 본 m)
const lockCam = new THREE.OrthographicCamera(); // three.js가 그림자 카메라를 돌리는 방식과 같게(카메라의 lookAt)

export function createScenery(scene) {
  scene.fog = new THREE.Fog(0xf0bd8c, 60, 750);
  const hemi = new THREE.HemisphereLight(0xffe8cc, 0x8a6a50, 1.85);
  scene.add(hemi);
  const sunLight = new THREE.DirectionalLight(0xffc98a, 2.3);
  scene.add(sunLight);
  // 해는 들판 너머 왼쪽 낮은 곳에서 비춘다. 나무와 전봇대의 그림자가 도로 쪽(창 쪽)으로 길게 눕는다.
  // 그림자는 창에서 보이는 가까운 들판(거리 0~60m)만 덮는다.
  {
    const target = new THREE.Vector3(-50, 0, -30);
    sunLight.target.position.copy(target);
    sunLight.position.copy(target).add(new THREE.Vector3(-35, 25, -55).normalize().multiplyScalar(200));
    scene.add(sunLight.target);
    sunLight.castShadow = true;
    // 그림자 지도를 넓은 범위에 펴서 가장자리가 조금 덜 선명하게(plan.md 결정 10).
    // 낮은 화질도 같은 크기로 둔다. 1024로 줄이면 한 칸이 18cm라 창 바로 앞 도로의 나무 그림자가
    // 얼룩처럼 뭉개지고 프레임마다 모양이 바뀌었다(2026-12-08 사용자 화면 녹화). 칸은 lockShadow가 물체와 함께 민다.
    // 해의 방향은 시간마다 journey.js가 바꾼다(SCENES의 dir).
    sunLight.shadow.mapSize.set(2048, 2048);
    Object.assign(sunLight.shadow.camera, { ...SHADOW, near: 1, far: 500 });
    sunLight.shadow.camera.updateProjectionMatrix();
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.04;
    sunLight.shadow.radius = 3;
  }

  const sun = new THREE.Mesh(
    new THREE.CircleGeometry(26, 40),
    new THREE.MeshBasicMaterial({ color: 0xffefc4, fog: false }),
  );
  sun.position.set(-110, 72, -700);
  sun.visible = false; // 해는 하늘 셰이더가 그린다(look.js). 이 원은 해의 자리만 알려 준다.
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
    const wide = zFar - zNear >= 1; // 도로의 흰 선은 결 없이
    const geo = new THREE.PlaneGeometry(4000, zFar - zNear);
    const mesh = new THREE.Mesh((wide ? grain(geo) : geo).rotateX(-Math.PI / 2), wide ? groundMat(color) : mat(color));
    mesh.position.set(0, y, -(zNear + zFar) / 2);
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };
  plane(0x9c9a52, 5, 900, -0.15);
  const road = plane(0x75695f, ROAD.near, ROAD.far, -0.05);
  const dryRoad = { color: road.material.color.clone(), roughness: road.material.roughness };
  // 도로 양쪽의 이어진 흰 선
  for (const z of [ROAD.lines[0], ROAD.lines[2]]) plane(0xd9cbb4, z - 0.08, z + 0.08, 0);

  const layers = {};
  // right: 물체가 이 x를 지나면 왼쪽 먼 곳으로 돌아간다(화면 오른쪽 밖).
  const layer = (name, speed, right, parent = scene) => (layers[name] = { speed, right, parent, items: [] });
  // kind: 노트가 될 수 있는 줄(ROWS)이면 그 이름. 판정선에 맞춰 줄 전체를 조금 밀 수 있다(setRowShift).
  const rowShift = {};
  let ease = null; // { from, to, at }: 줄을 미는 중
  const SHIFT_EASE = 1.2;
  const put = (l, object, x, y, z, width, kind = null, cast = true) => {
    shade(object, cast);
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
  row(clouds, 240, 2400, (x, w) => put(clouds, cloud(), x + rand(-70, 70), rand(70, 125), rand(-540, -500), w));
  for (const it of clouds.items) it.object.visible = false; // 높은 구름은 하늘 셰이더의 구름층으로 바꿨다(배치는 그대로 둔다)

  const far = layer('mountains', 3, 1800, backdrop);
  const mountainMats = [];
  for (const [z, base, amp, color] of [[-440, 44, 26, 0xb58f86], [-340, 24, 14, 0xa08468]]) {
    const w = 1800;
    const first = ridge(w, RIDGE_STEPS, base, amp, color, false);
    mountainMats.push(first.material);
    put(far, first, 0, 0, z, w * 2);
    put(far, first.clone(), w, 0, z, w * 2);
  }

  const mid = layer('hills', DRIVE, 45);
  {
    const ridges = layer('ridge', DRIVE, 600);
    const w = 1000;
    const first = ridge(w, RIDGE_STEPS, 7, 5, 0x9a8a4c, true);
    mountainMats.push(first.material);
    put(ridges, first, 0, 0, -165, w * 2);
    put(ridges, first.clone(), w, 0, -165, w * 2);
  }
  const fieldColors = [0xb7a552, 0xc9ab58, 0x9d9c50, 0xd0b266, 0xa8a050];
  row(mid, 40, 880, (x, w) => {
    for (const [a, b] of [[20, 50], [50, 95], [95, 166]]) {
      const strip = new THREE.Mesh(grain(new THREE.PlaneGeometry(40, b - a)).rotateX(-Math.PI / 2), groundMat(pick(fieldColors)));
      put(mid, strip, x, -0.1, -(a + b) / 2, w);
    }
  });
  // 들판 너머의 집은 마을 구간에서만, 그것도 절반만 보인다(SECTIONS, update의 village). 멀리 있어 1분 가까이 보이기 때문이다.
  // 화면 밖 왼쪽에서 다시 나올 때마다 정하므로 보이는 중에 갑자기 사라지지 않는다.
  row(mid, 32, 880, (x, w) => {
    put(mid, house(), x + rand(-10, 10), 0, rand(-120, -55), w);
    mid.items.at(-1).village = mid.items.length;
  });
  row(mid, 16, 880, (x, w) => put(mid, tree(), x + rand(-7, 7), 0, rand(-125, -50), w));

  const near = layer('trees', DRIVE, 30);
  row(near, WIRE.spacing, 264, (x, w) => put(near, pole(WIRE.spacing), x, 0, -WIRE.depth - 0.8, w));

  // 길의 것(표지병, 차선, 반사봉)은 실제 도로처럼 정확히 같은 간격으로 놓는다(아래 roadside).
  // 가로수와 들판·하늘의 것(구름, 집, 건초더미)은 아래 free에서 불규칙하게 놓는다.

  const signs = layer('signs', DRIVE, 10);
  row(signs, 150, 300, (x, w) => put(signs, sign(), x + 75, 0, -ROAD.far - 0.7, w));

  const side = layer('roadside', DRIVE, 10);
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
  // 길가 풀숲(plan.md 결정 12): 삐죽삐죽한 풀잎 포기와 가끔 꽃. 꽉 채우지 않고 자리의 반 넘게 비워 둔다.
  row(side, 0.8, 120, (x, w) => {
    if (rand() < 0.58) return;
    const clump = grassClump(lookRand(Math.floor(rand(0, 1e6))));
    put(side, clump, x + rand(-0.3, 0.3), 0, rand(-ROAD.far - 6.5, -ROAD.far - 0.9), w, null, false);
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
  const BLOCKERS = ['trees', 'signs', 'roadside', 'hills'];
  const lap = (it, speed, right, time) => Math.floor((baseX(it) + speed * time - right) / it.width);
  function setHome(at) {
    stopAt = at;
    for (const fr of Object.values(free)) {
      for (const it of fr.items) {
        if (it.hidden) { it.object.visible = true; it.hidden = false; }
        hideForHome(it);
      }
    }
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

  // 들판과 하늘의 것(구름, 집, 건초더미, 개선 목록 29번 다시): 같은 간격으로 늘어서면 풍경이 음악에 맞춰
  // 설계된 것처럼 보이므로, 노트인 물체는 그 노트가 판정선을 지나는 자리에만 두고(setFree)
  // 나머지는 몇 채씩 모인 마을, 띄엄띄엄 놓인 건초더미, 제각각인 구름처럼 불규칙하게 채운다.
  // 되풀이하지 않고 왼쪽(아직 안 보인 곳)으로 계속 만들어 가며, 오른쪽으로 지나간 것은 지운다.
  // 좌표: 물체 x = base + DRIVE * 풍경 시각. 노트의 ξ와는 base = ξ - phase 관계다(notes.js).
  const FREE_LEFT = -330; // 이보다 왼쪽은 깊이 60까지 어느 창 비율에서도 아직 안 보이는 곳
  const FREE_RIGHT = 30; // 이보다 오른쪽은 지나간 곳
  const FREE = {
    // size: 한 무리의 수, inner: 무리 안의 간격, outer: 무리 사이의 간격, y·z: 노트가 아닌 것의 높이·거리 흔들림
    // 낮은 구름은 노트 말고는 드물게(구름이 너무 많아 어색하다는 사용자 의견, 4-4단계)
    cloud: { make: lowCloud, size: [1, 1], inner: [9, 14], outer: [110, 260], y: [-2, 6], z: [-14, 12], clear: 10 },
    house: { make: farHouse, size: [1, 3], inner: [5.5, 10], outer: [28, 120], y: [0, 0], z: [-7, 9], clear: 6.5 },
    bale: { make: bale, size: [1, 4], inner: [2.4, 5], outer: [8, 45], y: [0, 0], z: [-4, 5], clear: 2.6 },
    // 가로수: 몇 그루씩 모여 있다가 한동안 없다. 노트가 아닌 것은 뒤쪽(최대 14m 더 먼 곳)에도 자란다(z는 +가 창 쪽).
    tree: { make: roadTree, filler: fieldTree, size: [1, 6], inner: [2.2, 5.5], outer: [5, 40], y: [0, 0], z: [-14, 1.5], clear: 2.6 },
    // 양 떼(노트가 아님): 건초더미 뒤(창에서 약 32m, 사용자: "너무 도로랑 가까이 있어서 조금만 멀리"). 들판 구간에서 주로,
    // 띄엄띄엄, 그리고 집·나무·건초더미가 없는 빈 들판에만 나타난다(아래 fill의 empty).
    sheep: { make: flock, depth: 32, size: [1, 1], inner: [0, 0], outer: [90, 200], y: [0, 0], z: [-2, 2], clear: 0 },
  };
  const depthOf = (kind) => FREE[kind].depth ?? ROWS[kind].depth;
  // 구간마다 조금 다른 풍경(4-4단계 c): 같은 시골길에서 물체의 많고 적음만 바꾼다(풍경이 너무 많이 바뀌지 않게).
  // from: 곡 시각(초). 수는 그 종류가 얼마나 자주 나오는지(1 = 보통). 쉬는 구간(82~91초)은 트인 들판.
  const SECTIONS = [
    // 집은 마을에서 주로 보이고 다른 구간에서는 드물게(2026-12-04 사용자 의견: 게임 내내 집을 보여 줄 필요는 없다).
    { from: -Infinity, name: '들판', tree: 0.8, house: 0.3, bale: 1.6, sheep: 1 },
    { from: 30, name: '숲길', tree: 1.5, house: 0.2, bale: 0.6, sheep: 0.25 },
    { from: 56, name: '마을', tree: 0.9, house: 2.2, bale: 0.5, sheep: 0.4 },
    { from: 82, name: '들판', tree: 0.6, house: 0.3, bale: 1.6, sheep: 1.3 },
    { from: 104, name: '숲길', tree: 1.5, house: 0.2, bale: 0.6, sheep: 0.25 },
    { from: 124, name: '마을', tree: 0.9, house: 2.2, bale: 0.5, sheep: 0.4 },
  ];
  let zero = null; // 곡 시각 0에 풍경이 앞서 달린 거리(notes.js의 phase). 곡이 정해지기 전에는 첫 구간.
  // base 자리의 물체(깊이 depth)가 창 가운데를 지나는 곡 시각의 구간
  function sectionAt(base, depth) {
    const s = zero === null ? -1 : (-depth * Math.tan(LOOK_AHEAD) - base - zero) / DRIVE;
    return SECTIONS.findLast((c) => s >= c.from);
  }
  const free = {};
  let now = 0; // 마지막 update의 풍경 시각
  for (const [kind, f] of Object.entries(FREE)) {
    free[kind] = { ...f, kind, items: [], notes: [], frontier: FREE_RIGHT + 40, left: 0, r: lookRand(kind.length * 101) };
  }
  // 다음 물체까지의 간격(무리 안이면 짧게, 무리가 끝나면 길게)
  function gap(fr) {
    if (fr.retry > 0) return 8; // 양 떼: 빈 곳이 아니었으면 조금 옆을 다시 본다
    if (fr.left > 0) {
      fr.left--;
      return fr.r(...fr.inner);
    }
    fr.left = Math.floor(fr.r(fr.size[0], fr.size[1] + 1)) - 1;
    return fr.r(...fr.outer) / (sectionAt(fr.frontier, depthOf(fr.kind))[fr.kind] ?? 1);
  }
  function addFree(fr, base, look, note) {
    const object = (note ? fr.make : fr.filler ?? fr.make)(look);
    const y = note ? 0 : fr.r(...fr.y), z = -depthOf(fr.kind) + (note ? 0 : fr.r(...fr.z));
    object.position.set(base + DRIVE * now, y, z);
    shade(object);
    scene.add(object);
    const it = { object, base, note, kind: fr.kind };
    fr.items.push(it);
    hideForHome(it);
    return it;
  }
  let keepOut = null; // (base, depth) => 비워 둘 자리인지
  // 양 떼 자리가 비어 있는지: 양 떼가 창 가운데를 지날 때 화면에서 옆에 집, 나무, 건초더미(노트 포함)가 보이지 않으면 빈 곳이다.
  // 깊이가 달라 같은 x라도 화면 자리가 다르므로, 그때의 시선 각도(x / 깊이)를 비교한다.
  // 사용자: "되도록이면 화면에 건물이나 시각 요소들이 많이 없고 좀 비어있는 부분에 배치하면 좋을 것 같아"
  const AHEAD = Math.tan(LOOK_AHEAD);
  function empty(base, depth) {
    const xs = -depth * AHEAD; // 양 떼가 창 가운데를 지날 때의 x
    // wide: 양 떼 가운데에서 이만큼(시선 각도의 tan) 안에 있으면 센다. most: 그 종류가 이만큼까지는 있어도 된다(가로수는 흔해서 1그루까지).
    for (const [kind, wide, most] of [['house', 0.35, 0], ['tree', 0.14, 1], ['bale', 0.16, 0]]) {
      const fr = free[kind];
      if (fr.frontier > base - 30) fill(fr, base - 30); // 그 자리까지 먼저 채워 둔다
      const bases = [...fr.items.map((it) => [it.base, -it.object.position.z]), ...fr.notes.map((b) => [b, ROWS[kind].depth])];
      let near = 0;
      for (const [b, d] of bases) if (Math.abs((b - base + xs) / d - xs / depth) < wide && ++near > most) return false;
    }
    return true;
  }
  // frontier에서 왼쪽으로 to까지 채운다. 노트 자리 가까이에는 두지 않는다.
  function fill(fr, to) {
    while (fr.frontier > to) {
      fr.frontier -= gap(fr);
      if (fr.notes.some((b) => Math.abs(b - fr.frontier) < fr.clear)) continue;
      // 말코손바닥사슴이 보이는 자리 앞은 나무와 집을 비워 둔다(moose.js의 setKeepOut)
      if (keepOut && (fr.kind === 'tree' || fr.kind === 'house') && keepOut(fr.frontier, depthOf(fr.kind))) continue;
      if (fr.kind === 'sheep') {
        // 빈 들판이 아니면 8m씩 옮겨 가며 6번까지 다시 찾고, 그래도 없으면 다음 차례(긴 간격 뒤)로 넘긴다.
        if (!empty(fr.frontier, depthOf('sheep'))) { fr.retry = (fr.retry || 7) - 1; continue; }
        fr.retry = 0;
      }
      addFree(fr, fr.frontier, Math.floor(fr.r(0, 100000)), false);
    }
  }
  for (const fr of Object.values(free)) fill(fr, FREE_LEFT - 200);

  // notes.js가 노트 자리를 정할 때마다 부른다. list: { kind: [{ base, look }] }
  // 이미 보이는 곳(FREE_LEFT보다 오른쪽)의 물체는 그대로 두고, 아직 안 보인 왼쪽만 새로 만든다.
  function setFree(list, phase = null) {
    zero = phase;
    // 곡이 정해지면 아직 화면 밖 왼쪽에 있는 들판 너머의 집은 구간을 다시 본다(보이는 집은 그대로).
    // 창 왼쪽 끝은 시선에서 약 78°(42° + 시야 반폭 36°)이므로 x < -5 × 깊이면 안 보인다.
    for (const it of layers.hills.items) {
      if (it.village !== undefined && it.object.position.x < 5 * it.object.position.z - 20) it.round = undefined;
    }
    const cut = FREE_LEFT - DRIVE * now;
    for (const [kind, fr] of Object.entries(free)) {
      const notes = (list[kind] ?? []).slice().sort((a, b) => b.base - a.base);
      fr.notes = notes.map((n) => n.base);
      fr.items = fr.items.filter((it) => {
        const drop = it.base < cut || (!it.note && fr.notes.some((b) => Math.abs(b - it.base) < fr.clear));
        if (drop) scene.remove(it.object);
        return !drop;
      });
      for (const n of notes) {
        if (!fr.items.some((it) => it.note && Math.abs(it.base - n.base) < 0.01)) addFree(fr, n.base, n.look, true);
      }
      fr.frontier = cut;
      fr.left = 0;
      fill(fr, Math.min(cut, ...fr.notes) - 300);
    }
  }
  let rainy = false; // 비 오는 날에는 양 떼를 감춘다(그날은 먼 곳의 말코손바닥사슴, moose.js)
  let alive = 0; // 동물이 움직이는 시계(초). 차가 서 있어도 흐르고, 멈춤 메뉴에서만 멈춘다(main.js)
  function updateFree(time) {
    for (const fr of Object.values(free)) {
      if (fr.frontier + DRIVE * time > FREE_LEFT - 150) fill(fr, fr.frontier - 400);
      fr.items = fr.items.filter((it) => {
        const x = it.base + DRIVE * time;
        if (x > FREE_RIGHT) scene.remove(it.object);
        else {
          it.object.position.x = x;
          if (it.kind === 'sheep') it.object.visible = !rainy && !it.hidden; // 집 앞에서 뺀 양은 계속 감춘다
          if (x > FREE_LEFT + 60 && it.object.visible) it.object.userData.animate?.(alive); // 보일 수 있는 곳에서만 움직인다
        }
        return x <= FREE_RIGHT;
      });
    }
  }
  // 집에 멈출 때 집을 가리는 것(구름은 높이 떠서 빼고)은, 아직 안 보이는 동안에만 숨긴다.
  function hideForHome(it) {
    if (stopAt === null) return;
    const k = -it.object.position.z / HOME.depth;
    if (k > 2.2 || it.kind === 'cloud') return;
    const x = it.base + DRIVE * stopAt;
    // 양 떼는 집 앞에 멈췄을 때 창에 보일 자리라면 모두 뺀다(사용자: "마지막에 집 도착할 때 나무 뒤에 양은 빼도 될듯", 2026-12-14)
    // 창 왼쪽 끝은 x < -5 × 깊이면 안 보이므로, 양은 그보다 왼쪽에 있으면 아직 안 보인 것으로 본다(FREE_LEFT보다 가까운 곳까지).
    const z = -it.object.position.z, unseen = it.base + DRIVE * now < (it.kind === 'sheep' ? -5 * z - 20 : FREE_LEFT);
    const sheepAtHome = it.kind === 'sheep' && x / z > -2.6 && x / z < 1;
    if ((sheepAtHome || Math.abs(x - homeX * k) < HOME.half * k + 3) && unseen) {
      it.object.visible = false;
      it.hidden = true;
    }
  }

  function update(time, life = time) {
    now = time;
    alive = life;
    updateFree(time);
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
        if (it.village !== undefined) {
          // 들판 너머의 집: 한 바퀴 돌아 다시 나올 때마다 그 집이 창 가운데를 지날 때의 구간으로 보일지 정한다.
          const round = Math.floor(moved / it.width);
          if (round !== it.round) {
            it.round = round;
            const sec = sectionAt(it.object.position.x - DRIVE * time, -it.object.position.z);
            const h = Math.sin(round * 12.9898 + it.village * 78.233) * 43758.5453;
            it.shown = sec.house >= 2 && h - Math.floor(h) < 0.5; // 멀어서 오래 보이므로 마을에서도 절반만
          }
        }
        if (it.hideLap !== undefined || it.village !== undefined) {
          it.object.visible = (it.village === undefined || it.shown)
            && (it.hideLap === undefined || it.hideLap === null || lap(it, speed, right, time) !== it.hideLap);
        }
      }
    }
    if (stopAt !== null) homeObject.position.x = homeX + DRIVE * (time - stopAt);
    homeObject.visible = stopAt !== null && homeObject.position.x > -700 && homeObject.position.x < 400;
  }
  update(0);
  return {
    layers, update, setHome, setFree,
    get free() { return free; },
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
    // 그림자 칸을 물체와 함께 민다. 모든 물체는 같은 빠르기(DRIVE)로 움직이므로, 그림자 지도의 범위를 물체가 움직인 거리만큼
    // (칸보다 작은 나머지만) 옮기면 물체가 늘 칸의 같은 자리에 걸린다. 예전에는 한 프레임에 11.7cm씩 움직여 칸(8.8cm)에
    // 걸치는 자리가 매번 달라졌고, 굵기 16cm인 전봇대의 그림자 폭이 1칸과 2칸 사이를 오가 미세하게 흔들렸다(2026-12-08 사용자).
    // 해의 방향을 정한 뒤, 그리기 바로 전에 부른다(main.js).
    lockShadow() {
      const sc = sunLight.shadow.camera;
      lockCam.position.copy(sunLight.position);
      lockCam.lookAt(sunLight.target.position);
      lockCam.updateMatrixWorld(true);
      const e = lockCam.matrixWorld.elements; // 0~2: 그림자 지도의 가로 방향, 4~6: 세로 방향(세계 좌표)
      const move = DRIVE * now; // 물체가 +x로 움직인 거리
      const size = sunLight.shadow.mapSize.x;
      const tx = (SHADOW.right - SHADOW.left) / size, ty = (SHADOW.top - SHADOW.bottom) / size;
      const dx = move * e[0], dy = move * e[4];
      const fx = dx - tx * Math.floor(dx / tx), fy = dy - ty * Math.floor(dy / ty);
      Object.assign(sc, { left: SHADOW.left + fx, right: SHADOW.right + fx, bottom: SHADOW.bottom + fy, top: SHADOW.top + fy });
      sc.updateProjectionMatrix();
    },
    // 비 오는 날의 젖은 도로: 조금 어둡고 매끈해서 하늘빛이 비친다(weather.js).
    setKeepOut(fn) {
      keepOut = fn;
    },
    setWet(wet) {
      // 사용자: "맑은 날에는 양만 보여주고 비 오는 날 선택하면 … 말코손바닥사슴 두마리" → 비 오는 날은 양이 없다.
      rainy = wet;
      road.material.color.copy(dryRoad.color).multiplyScalar(wet ? 0.72 : 1);
      road.material.roughness = wet ? 0.5 : dryRoad.roughness; // 0.32는 햇빛이 날카로운 띠로 비쳤다
    },
    // 하루의 시간에 따라 바꾸는 것(journey.js)
    sky: { fog: scene.fog, hemi, sunLight, sun, stars, clouds: CLOUD_MAT, mountains: mountainMats, windows },
    backdrop, // 먼 산이 놓인 무리(거인, giant.js)
  };
}
