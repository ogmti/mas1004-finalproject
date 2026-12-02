import * as THREE from 'three';
import { DRIVE, HIT, HOLD_SPEED, MIN_VISIBLE, RAIL, RANKS, ROWS, RUN, SHARE, WIRE, wireHeight } from './road.js';
import { rowObject } from './scenery.js';
// 노트는 길가에 규칙적으로 늘어선 풍경(road.js의 ROWS) 중 하나가 빛나는 것이다.
// 풍경과 같은 속도로 흐르므로 물체 x(now) = 판정 x + 속도 * (now - 노트 시각).
// 슬라이더는 빛나는 전선이나 가드레일 구간이 되고, 그 위를 움직이는 점을 꾹 누른 채 따라 끈다.
export const APPROACH = 1000; // 판정 이만큼 전부터 고리가 줄어든다(ms)
export const GOOD = 100; // 좋음 구간: 판정 시각 ± 이만큼(ms). 이때만 "지금" 모양이 된다(4단계 판정과 같다).
const BURST = 320; // 맞혔을 때 고리가 퍼지며 사라지는 시간(ms)
const HOLD_FADE = 500; // 끄는 노트가 끝난 뒤 빛나는 선과 점이 서서히 사라지는 시간(ms)
const RING_IN = 200, RING_OUT = 150; // 고리가 나타나고 사라지는 시간(ms)
const NOT_NEXT = 0.45; // 다음에 칠 노트가 아닌 고리의 진하기
const TAPS = ['bird', 'bale', 'tree', 'post', 'dash', 'stud'];
const HOLDS = ['wire', 'wireLow', 'rail'];
const family = (kind) => ROWS[kind].family ?? kind; // 같은 종류로 세는 것(위 전선과 아래 전선)
const group = (kind) => (['bird', 'wire', 'wireLow'].includes(kind) ? 'wire' : kind); // 화면에서 가까이 있는 것끼리
const WIRES = { wire: WIRE.top, wireLow: WIRE.low.top, bird: WIRE.top };

const materials = new Map();
function mat(color) {
  if (!materials.has(color)) {
    materials.set(color, new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.6, flatShading: true }));
  }
  return materials.get(color);
}
const BALL = new THREE.IcosahedronGeometry(1, 1);
const ROUGH = new THREE.IcosahedronGeometry(1, 0);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const LIGHT = 0xffe6a8;
const GLOW_MAT = new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.35, depthWrite: false });
// 노트가 된 물체의 굵은 윤곽선. 두께는 거리에 비례해 화면에서 비슷한 굵기로 보인다.
const OUTLINE_COLOR = 0xfff1c9;
const OUTLINE = 0.011; // 거리 1당 두께
const HULL = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide });
const FLAT = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.DoubleSide });

function makeGlow() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,220,150,0.8)');
  grad.addColorStop(1, 'rgba(255,190,110,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false });
}

// 전선 위의 새. 중심이 원점이다(다른 물체는 땅이 원점이다).
function bird() {
  const g = new THREE.Group();
  const part = (geometry, color, pos, scale) => {
    const m = new THREE.Mesh(geometry, mat(color));
    m.position.set(...pos);
    m.scale.set(...scale);
    g.add(m);
  };
  part(ROUGH, 0x6b5446, [0, 0, 0], [0.26, 0.16, 0.16]);
  part(ROUGH, 0x6b5446, [-0.2, 0.08, 0], [0.1, 0.1, 0.1]);
  part(BOX, 0xe0a060, [-0.3, 0.07, 0], [0.08, 0.03, 0.03]);
  return g;
}

// 노트가 된 물체: 길가의 그 물체와 같은 모양을 조금 밝게 칠하고 굵은 윤곽선을 두른다.
// 원점이 고리의 중심(ROWS의 height)이 되도록 내려 둔다.
function outlined(kind) {
  const object = kind === 'bird' ? bird() : rowObject[kind]();
  if (kind !== 'bird') object.position.y = -ROWS[kind].height;
  const w = OUTLINE * ROWS[kind].depth;
  for (const m of [...object.children]) {
    m.material = mat(m.material.color.getHex());
    m.geometry.computeBoundingBox();
    const size = m.geometry.boundingBox.getSize(new THREE.Vector3());
    const flat = Math.min(size.x, size.y, size.z) < 1e-4; // 길에 그린 선
    const hull = new THREE.Mesh(m.geometry, flat ? FLAT : HULL);
    hull.position.copy(m.position);
    hull.rotation.copy(m.rotation);
    // 회전 전 좌표에서 두께 w만큼 넓힌다.
    hull.scale.set(...['x', 'y', 'z'].map((a) => (size[a] < 1e-4 ? 1 : m.scale[a] + (2 * w) / size[a])));
    if (flat) hull.position.y -= 0.004;
    hull.renderOrder = -1;
    object.add(hull);
  }
  return object;
}

// scene: 풍경. 빛나는 부분은 풍경 위에 따로(overlay) 그려 나무 뒤에서도 보이게 한다.
export function createNotes(chart, scene, camera, ringCanvas) {
  const playable = chart.notes.filter((n) => n.type !== 'spinner');
  const overlay = new THREE.Scene();
  overlay.add(new THREE.HemisphereLight(0xfff0dc, 0xa08060, 1.8));
  const sun = new THREE.DirectionalLight(0xffe0b0, 1.6);
  sun.position.set(2, 3, 4);
  overlay.add(sun);
  const glow = makeGlow();
  const g2 = ringCanvas.getContext('2d');

  let viewW = 1, viewH = 1, dpr = 1, outline = [];
  let phase = 0; // 풍경이 노트보다 앞서 달린 거리. 줄의 물체 위치가 이만큼 밀린다.
  let rowInfo = {};
  let placed = []; // 노트 번호 → { kind, xi(시작점의 ξ), hitX, goal, relaxed, tight, hold: { L, d1, d, slides } }
  const live = new Map(); // 노트 번호 → { head, bead }
  const v3 = new THREE.Vector3();

  // 길이(ms)를 거리로
  const dist = (ms) => (DRIVE * ms) / 1000;

  // 3D 점의 화면 위치와, 거기서 길이 1의 픽셀 크기
  function project(x, y, z) {
    v3.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    const ahead = -v3.z;
    v3.applyMatrix4(camera.projectionMatrix);
    const unit = viewH / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / ahead;
    return { x: ((v3.x + 1) / 2) * viewW, y: ((1 - v3.y) / 2) * viewH, unit };
  }

  // 높이 y, 거리 depth인 선 위에서 화면 가로 위치가 frac(0~1)인 점의 x
  function solveX(y, depth, frac) {
    const k = (frac * 2 - 1) * camera.aspect * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const a = new THREE.Vector3(0, y, -depth).applyMatrix4(camera.matrixWorldInverse);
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

  // 노트 좌표 ξ(곡의 0초에 있던 x)에서의 높이
  function heightAt(kind, xi) {
    if (kind in WIRES) {
      const u = ((((xi - phase) / WIRE.spacing) % 1) + 1) % 1;
      return wireHeight(u, WIRES[kind]) + (kind === 'bird' ? 0.14 : 0);
    }
    return ROWS[kind].height;
  }
  const pointAt = (kind, xi, now) => project(xi + dist(now), heightAt(kind, xi), -ROWS[kind].depth);

  function measureRow(kind) {
    const row = ROWS[kind];
    const y = kind in WIRES ? WIRES[kind] - WIRE.sag / 6 : row.height;
    const from = solveX(y, row.depth, 0) - 3 * row.ring - 2; // 왼쪽 화면 밖
    const to = solveX(y, row.depth, 1) + 3 * row.ring + 1; // 오른쪽 화면 밖
    let enter = from; // 창에 처음 보이는 곳
    for (let x = from; x < to; x += 0.02) {
      const p = project(x, y, -row.depth);
      if (visible(p.x, p.y)) { enter = x; break; }
    }
    return { y, from, to, enter, left: Math.max(solveX(y, row.depth, HIT.left), enter + DRIVE * MIN_VISIBLE), right: solveX(y, row.depth, HIT.right) };
  }

  // 끄는 점의 ξ. 시작점에서 왼쪽(차가 가는 쪽)으로 한 방향으로만 움직인다.
  // 채보의 반복 슬라이더도 되돌아오지 않고, 전체 시간 동안 구간을 한 번 지나간다(사용자 결정, 개선 목록 20번).
  function beadXi(p, now) {
    const { L, d } = p.hold;
    const f = Math.min(Math.max(now - p.time, 0), d) / d;
    return p.xi - f * L;
  }

  // 노트마다 종류와 물체를 시간순으로 정한다. 같은 창 크기와 같은 phase에서는 늘 같은 결과가 나온다.
  function layout() {
    rowInfo = Object.fromEntries(Object.keys(ROWS).map((k) => [k, measureRow(k)]));
    placed = [];
    const counts = Object.fromEntries(Object.keys(ROWS).map((k) => [family(k), 0]));
    const used = new Set();
    const cap = (kind) => Math.floor((ROWS[kind].share ?? SHARE) * playable.length);
    const full = (kind) => counts[family(kind)] >= cap(kind);

    // 같은 선 위의 다른 노트와 겹치는지
    const clash = (p) => {
      const span = (q) => (q.hold ? [q.xi - q.hold.L - 0.5, q.xi + 0.5] : [q.xi - 0.6, q.xi + 0.6]);
      const [a0, a1] = span(p);
      for (let j = placed.length - 1; j >= 0 && p.time - placed[j].time < 6000; j--) {
        const q = placed[j];
        if (group(q.kind) !== group(p.kind)) continue;
        const [b0, b1] = span(q);
        // 같은 줄에서 빛나는 구간이 겹치거나, 새가 빛나는 전선 위에 앉는 경우
        const sameLine = q.kind === p.kind || (q.kind === 'bird' && p.kind === 'wire') || (p.kind === 'bird' && q.kind === 'wire');
        if (sameLine && a0 < b1 && b0 < a1) return true;
        // 두 노트 중 하나의 판정 순간에 고리가 겹치는지
        for (const t of [p.time, q.time]) {
          const a = pointAt(p.kind, p.hold ? beadXi(p, t) : p.xi, t);
          const b = pointAt(q.kind, q.hold ? beadXi(q, t) : q.xi, t);
          if (Math.hypot(a.x - b.x, a.y - b.y) < a.unit * ROWS[p.kind].ring + b.unit * ROWS[q.kind].ring) return true;
        }
      }
      return false;
    };
    // 판정 순간(끌기는 끝날 때까지)에 창 안에 보이는지
    const seen = (p) => {
      const end = p.hold ? p.time + p.hold.d : p.time;
      for (let t = p.time; t <= end; t += 50) {
        const q = pointAt(p.kind, p.hold ? beadXi(p, t) : p.xi, t);
        if (!visible(q.x, q.y)) return false;
      }
      const q = pointAt(p.kind, p.hold ? beadXi(p, end) : p.xi, end);
      return visible(q.x, q.y);
    };
    const onRail = (xi, L) => {
      const s = (((xi - phase) % RAIL.period) + RAIL.period) % RAIL.period;
      return s <= RAIL.length - 1.5 && s - L >= 0.5;
    };

    // 이 종류에서 놓을 수 있는 자리를, 채보의 x에 가까운 것부터
    function spots(kind, note, base, L) {
      const row = ROWS[kind], info = rowInfo[kind];
      const t = dist(note.time);
      const want = THREE.MathUtils.clamp(solveX(info.y, row.depth, base), info.left, info.right);
      const xs = [];
      if (row.spacing) {
        const first = Math.ceil((info.left - t - phase) / row.spacing);
        const last = Math.floor((info.right - t - phase) / row.spacing);
        for (let k = first; k <= last; k++) xs.push({ xi: k * row.spacing + phase, key: `${kind}:${k}` });
      } else {
        for (let x = info.left; x <= info.right; x += 0.5) xs.push({ xi: x - t, key: null });
      }
      return xs
        .filter(({ xi }) => kind !== 'rail' || onRail(xi, L))
        .sort((a, b) => Math.abs(a.xi + t - want) - Math.abs(b.xi + t - want));
    }

    // relaxed: 종류 규칙(F)을 무시한다. crowded: 다른 노트와 겹쳐도 놓는다.
    function tryPlace(note, kinds, relaxed, crowded = false) {
      const base = HIT.left + (HIT.right - HIT.left) * THREE.MathUtils.clamp(note.x / 512, 0, 1);
      const rank = (THREE.MathUtils.clamp(note.y, 0, 384) / 384) * RANKS;
      const recent = placed.slice(-RUN).map((p) => family(p.kind));
      const order = kinds
        .filter((k) => relaxed || (!full(k) && !(recent.length === RUN && recent.every((r) => r === family(k)))))
        .sort((a, b) => Math.abs(ROWS[a].rank - rank) - Math.abs(ROWS[b].rank - rank) || counts[family(a)] - counts[family(b)]);
      for (const kind of order) {
        let hold = null;
        if (note.type === 'slider') {
          const d = note.endTime - note.time, d1 = d / note.slides;
          hold = { d, d1, slides: note.slides, L: HOLD_SPEED * dist(d1) };
        }
        for (const { xi, key } of spots(kind, note, base, hold?.L ?? 0)) {
          if (key && used.has(key)) continue;
          const p = { kind, xi, time: note.time, hold, hitX: xi + dist(note.time), relaxed, tight: crowded };
          if (!seen(p) || (!crowded && clash(p))) continue;
          p.goal = pointAt(kind, xi, note.time).x / viewW;
          if (key) used.add(key);
          return p;
        }
      }
      return null;
    }

    playable.forEach((note) => {
      const kinds = note.type === 'slider' ? HOLDS : TAPS;
      let p = tryPlace(note, kinds, false) ?? tryPlace(note, kinds, true) ?? tryPlace(note, kinds, true, true);
      if (!p) {
        // 놓을 곳이 없으면 겹치더라도 길가 반사봉에 둔다(개수를 출력해 알린다).
        const kind = kinds === HOLDS ? 'wire' : 'post';
        const info = rowInfo[kind];
        const xi = info.right - dist(note.time);
        p = { kind, xi, time: note.time, hitX: info.right, goal: HIT.right, tight: true, hold: null };
        if (note.type === 'slider') {
          const d = note.endTime - note.time;
          p.hold = { d, d1: d / note.slides, slides: note.slides, L: HOLD_SPEED * dist(d / note.slides) };
        }
      }
      counts[family(p.kind)]++;
      placed.push(p);
    });
  }

  function spawn(i) {
    const p = placed[i];
    const row = ROWS[p.kind];
    const head = new THREE.Group();
    let bead = null;
    if (p.hold) {
      // 빛나는 구간: ξ 좌표로 만들고 통째로 흘려보낸다.
      const points = [];
      const n = Math.max(8, Math.ceil(p.hold.L * 3));
      for (let k = 0; k <= n; k++) {
        const xi = p.xi - (k / n) * p.hold.L;
        points.push(new THREE.Vector3(xi, heightAt(p.kind, xi), -row.depth));
      }
      const curve = new THREE.CatmullRomCurve3(points);
      // 끝날 때 서서히 사라지도록 노트마다 재질을 따로 둔다.
      const own = (m) => { const c = m.clone(); c.transparent = true; fades.push({ m: c, base: m.opacity }); return c; };
      const fades = [];
      head.add(new THREE.Mesh(new THREE.TubeGeometry(curve, n * 2, 0.05, 6), own(mat(LIGHT))));
      head.add(new THREE.Mesh(new THREE.TubeGeometry(curve, n * 2, 0.16, 8), own(GLOW_MAT)));
      bead = new THREE.Group();
      const ball = new THREE.Mesh(BALL, own(mat(0xfff4dc)));
      ball.scale.setScalar(0.2);
      bead.add(ball);
      const light = new THREE.Sprite(own(glow));
      light.scale.setScalar(1.1);
      bead.add(light);
      overlay.add(bead);
      overlay.add(head);
      live.set(i, { head, bead, fades });
      return;
    }
    head.add(outlined(p.kind));
    overlay.add(head);
    live.set(i, { head, bead });
  }

  function remove(i) {
    const n = live.get(i);
    if (n.fades) {
      n.fades.forEach(({ m }) => m.dispose());
      n.head.children.forEach((c) => c.geometry.dispose());
    }
    overlay.remove(n.head);
    if (n.bead) overlay.remove(n.bead);
    live.delete(i);
  }

  function clear() {
    for (const i of [...live.keys()]) remove(i);
    g2.clearRect(0, 0, ringCanvas.width, ringCanvas.height);
  }

  const endOf = (p) => (p.hold ? p.time + p.hold.d : p.time);
  function stateAt(p, now) {
    const dt = now - p.time;
    if (dt < -APPROACH) return 'far';
    if (dt < -GOOD) return 'approach';
    if (now <= endOf(p) + GOOD) return 'now';
    return 'past';
  }
  // 판정 결과(judge.js가 알려 준다). 노트 번호 → { done, result, at } 또는 { holding, following }
  const marks = new Map();

  // 아직 끝나지 않은 노트 중 가장 먼저 칠 것의 시각(같은 시각의 노트는 함께 진하다)
  function nextTime(now) {
    let best = Infinity;
    for (const i of live.keys()) {
      const p = placed[i];
      if (marks.get(i)?.done) continue;
      if (now <= endOf(p) + GOOD && p.time < best) best = p.time;
    }
    return best;
  }

  // now: 곡의 시각(ms)
  function update(now) {
    placed.forEach((p, i) => {
      const { from, to } = rowInfo[p.kind];
      const right = p.xi + dist(now), left = right - (p.hold?.L ?? 0);
      if (right < from || left > to) {
        if (live.has(i)) remove(i);
        return;
      }
      if (!live.has(i)) spawn(i);
      const { head, bead, fades } = live.get(i);
      // 판정 구간이 지나거나 판정이 끝나면 불이 꺼진다(맞히면 고리가 퍼지는 동안만 남는다).
      // 끄는 노트의 빛나는 선과 점은 HOLD_FADE 동안 서서히 사라진다. 풍경의 물체는 그대로 지나간다.
      const m = marks.get(i);
      if (p.hold) {
        const off = m?.done ? m.at : stateAt(p, now) === 'past' ? endOf(p) + GOOD : Infinity;
        const a = 1 - Math.max(0, now - off) / HOLD_FADE;
        for (const f of fades) f.m.opacity = f.base * Math.max(a, 0);
        head.visible = bead.visible = a > 0;
      } else {
        head.visible = m?.done ? m.result !== 'miss' && now <= m.at + BURST : stateAt(p, now) !== 'past';
      }
      if (p.hold) {
        head.position.x = dist(now);
        const xi = beadXi(p, now);
        bead.position.set(xi + dist(now), heightAt(p.kind, xi), -ROWS[p.kind].depth);
      } else {
        head.position.set(p.xi + dist(now), heightAt(p.kind, p.xi), -ROWS[p.kind].depth);
      }
    });
    drawRings(now);
  }

  // 고리는 물체(끌기는 움직이는 점)에 붙어 함께 움직인다.
  // far: 물체만 / approach: 얇은 고리와 줄어드는 고리 / now: 좋음 구간, 꽉 찬 고리 / past: 바로 어두워짐
  function drawRings(now) {
    g2.setTransform(dpr, 0, 0, dpr, 0, 0);
    g2.clearRect(0, 0, viewW, viewH);
    const next = nextTime(now);
    // 먼저 칠 노트가 위에 오도록 늦은 것부터 그린다.
    for (const i of [...live.keys()].sort((a, b) => b - a)) {
      const p = placed[i];
      const m = marks.get(i);
      const state = stateAt(p, now);
      const end = endOf(p);
      if (state === 'far' || (!m && now > end + GOOD + RING_OUT)) continue;
      // 판정 시각보다 앞의 시점을 그릴 때(개발용 측정 등)는 퍼지는 고리를 그리지 않는다.
      if (m?.done && (m.result === 'miss' || now > m.at + BURST || now < m.at)) continue;
      const dt = now - p.time;
      const { x, y, unit } = pointAt(p.kind, p.hold ? beadXi(p, now) : p.xi, now);
      const r = unit * ROWS[p.kind].ring;
      const circle = (radius) => {
        g2.beginPath();
        g2.arc(x, y, radius, 0, Math.PI * 2);
      };
      const ring = (radius, color, width) => {
        circle(radius);
        g2.strokeStyle = color;
        g2.lineWidth = width;
        g2.stroke();
      };
      // 다음에 칠 노트만 진하게
      const weight = state === 'now' || p.time === next ? 1 : NOT_NEXT;
      if (m?.done) {
        // 맞힘: 고리가 한 번 퍼지며 사라진다. 좋음은 따뜻한 금색, 괜찮음은 옅은 크림색.
        const k = (now - m.at) / BURST;
        g2.globalAlpha = 1 - k;
        ring(r * (1 + 0.9 * k), 'rgba(90, 52, 36, 0.35)', 6);
        ring(r * (1 + 0.9 * k), m.result === 'good' ? 'rgba(255, 205, 110, 1)' : 'rgba(240, 232, 215, 1)', 3.5);
      } else if (m?.holding && !m.following) {
        // 끄는 중에 점에서 벗어나면 고리가 옅어진다.
        g2.globalAlpha = 0.35;
        ring(r, 'rgba(90, 52, 36, 0.35)', 4);
        ring(r, 'rgba(255, 244, 220, 0.85)', 1.5);
      } else if (state === 'approach') {
        g2.globalAlpha = weight * Math.min(1, (dt + APPROACH) / RING_IN);
        ring(r, 'rgba(90, 52, 36, 0.35)', 4);
        ring(r, 'rgba(255, 244, 220, 0.85)', 1.5);
        // 좋음 구간이 시작될 때 물체의 고리와 딱 겹친다.
        ring(r * (1 + 1.8 * ((-dt - GOOD) / (APPROACH - GOOD))), 'rgba(255, 238, 205, 0.8)', 2);
      } else if (state === 'now') {
        g2.globalAlpha = 1;
        circle(r);
        g2.fillStyle = 'rgba(255, 196, 110, 0.4)';
        g2.fill();
        ring(r, 'rgba(90, 52, 36, 0.45)', 8);
        ring(r, 'rgba(255, 236, 190, 1)', 4.5);
      } else {
        g2.globalAlpha = weight * 0.5 * (1 - (now - end - GOOD) / RING_OUT);
        ring(r, 'rgba(90, 52, 36, 0.35)', 3);
      }
    }
    g2.globalAlpha = 1;
  }

  return {
    playable,
    stateAt,
    overlay,
    update,
    clear,
    project,
    visible,
    beadXi,
    pointAt,
    get live() { return live; },
    get placed() { return placed; },
    get rowInfo() { return rowInfo; },
    get liveCount() { return live.size; },
    endOf,
    // 판정 결과를 화면에 반영한다(judge.js).
    mark(i, info) { marks.set(i, info); },
    clearMarks() { marks.clear(); },
    // 노트 i의 지금 고리: 화면 위치와 반지름(px). 끄는 노트는 움직이는 점의 고리.
    ringAt(i, now) {
      const p = placed[i];
      const q = pointAt(p.kind, p.hold ? beadXi(p, now) : p.xi, now);
      return { x: q.x, y: q.y, r: q.unit * ROWS[p.kind].ring };
    },

    // 지금 배치에서, 모든 물체가 창밖에서 들어오려면 곡보다 몇 초 먼저 달려야 하는지
    leadTime() {
      return Math.max(...placed.map((p) => (p.hitX - rowInfo[p.kind].from) / DRIVE - p.time / 1000));
    },

    // 곡을 시작할 때 풍경이 노트보다 앞서 달린 거리. 줄의 물체 위치가 정해진다.
    setPhase(value) {
      phase = value;
      clear();
      layout();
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

    // 개발용: 모든 노트를 판정 시각에 놓고, 정한 위치와 화면 중심의 거리(px)를 잰다.
    measure() {
      const results = placed.map((p, i) => {
        update(p.time);
        const n = live.get(i);
        const w = (p.hold ? n.bead : n.head).getWorldPosition(new THREE.Vector3()).project(camera);
        const px = Math.abs((w.x + 1) / 2 - p.goal) * viewW;
        return { i, kind: p.kind, px, relaxed: !!p.relaxed, tight: !!p.tight, shown: (p.hitX - rowInfo[p.kind].enter) / DRIVE };
      });
      clear();
      return results;
    },
  };
}
