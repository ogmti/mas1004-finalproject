import * as THREE from 'three';
import { BEAT_STEP, DRIVE, LINE, RAIL, RANKS, RESIDUE, ROWS, RUN, SHARE, WIRE, wireHeight } from './road.js';
import { rowObject } from './scenery.js';
// 노트는 길가에 규칙적으로 늘어선 풍경(road.js의 ROWS) 중 하나가 빛나는 것이다.
// 풍경과 같은 속도로 흐르므로 물체 x(now) = 판정 x + 속도 * (now - 노트 시각).
// 모든 노트는 판정선(화면 가로 LINE의 세로선)을 지나는 순간이 판정 시각이다(4-2단계).
// 간격이 일정한 줄은 반 박마다 물체가 판정선을 지나도록 줄 전체를 조금 밀어 둔다(onShift → scenery).
// 슬라이더는 빛나는 전선이나 가드레일 구간이 되고, 판정선 위에 멈춘 점 밑으로 지나간다. 끝날 때까지 누르고 있으면 된다.
// 단, 0.5초 이하의 짧은 슬라이더는 누르는 노트로 친다(개선 목록 29번: 슬라이드가 너무 많았다).
export const APPROACH = 1000; // 판정 이만큼 전부터 고리가 줄어든다(ms)
export const GOOD = 100; // 좋음 구간: 판정 시각 ± 이만큼(ms). 이때만 "지금" 모양이 된다(4단계 판정과 같다).
const BURST = 320; // 맞혔을 때 고리가 퍼지며 사라지는 시간(ms)
const HOLD_FADE = 500; // 끄는 노트가 끝난 뒤 빛나는 선과 점이 서서히 사라지는 시간(ms)
const RING_IN = 200, RING_OUT = 150; // 고리가 나타나고 사라지는 시간(ms)
const NOT_NEXT = 0.45; // 다음에 칠 노트가 아닌 고리의 진하기
const SHORT_HOLD = 520; // 이 길이(ms) 이하의 슬라이더는 누르는 노트로(0.5초짜리까지, 채보의 반올림 오차 20ms 포함)
const TAPS = ['bird', 'cloud', 'house', 'bale', 'tree', 'post', 'dash', 'stud'];
const HOLDS = ['wire', 'wireLow', 'rail'];
const family = (kind) => ROWS[kind].family ?? kind; // 같은 종류로 세는 것(위 전선과 아래 전선)
const group = (kind) => (['bird', 'wire', 'wireLow'].includes(kind) ? 'wire' : kind); // 화면에서 가까이 있는 것끼리
const WIRES = { wire: WIRE.top, wireLow: WIRE.low.top, bird: WIRE.top };
const MAX_LEAD = 2; // 곡이 시작되기 전에 차가 먼저 달릴 수 있는 시간(초)
const VARIETY = 0.2; // 고를 때 이미 나온 노트 하나를 채보 높이 차이 이만큼(rank)으로 친다
const SNAP = 30; // 노트 시각이 반 박 격자에서 이만큼(ms) 안이면 줄의 물체에 놓을 수 있다
const MARGIN = 8; // 판정 순간 고리와 창틀(화면 끝) 사이에 남길 여백(px)

const materials = new Map();
function mat(color) {
  if (!materials.has(color)) {
    materials.set(color, new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.6 }));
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
const OUTLINE = 0.0085; // 거리 1당 두께(0.011에서 조금 줄임, 2026-12-08 사용자 의견)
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
function outlined(kind, look) {
  const object = kind === 'bird' ? bird() : rowObject[kind](look);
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
// onShift(shift): 줄마다 밀어야 할 거리(m). scenery.setRowShift에 넘긴다.
// onPlace(list, phase): 들판과 하늘의 것(ROWS의 free)의 노트 자리 { kind: [{ base, look }] }와 phase. scenery.setFree에 넘긴다.
export function createNotes(chart, scene, camera, ringCanvas, { onShift, onPlace } = {}) {
  // 짧은 슬라이더(SHORT_HOLD 이하)는 누르는 노트로 친다(개선 목록 29번). 채보 파일은 그대로이고 노트 수도 같다.
  const playable = chart.notes
    .filter((n) => n.type !== 'spinner')
    .map((n) => (n.type === 'slider' && n.endTime - n.time <= SHORT_HOLD
      ? { ...n, type: 'circle', endTime: undefined, slides: undefined, wasSlider: true }
      : n));
  // 반 박 격자: 첫 노트에 걸린 박자의 시작 시각과 반 박 길이. 차가 반 박에 BEAT_STEP만큼 가야 쓸 수 있다.
  const firstTime = Math.min(...playable.map((n) => n.time));
  const beat = (chart.beats ?? []).filter((b) => b.time <= firstTime).at(-1) ?? chart.beats?.[0];
  const half = beat ? beat.beatLength / 2 : null;
  const grid = half && Math.abs((DRIVE * half) / 1000 - BEAT_STEP) < 1e-6 ? { t0: beat.time, half } : null;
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

  // 판정 시각 t(ms)에 ring 중심이 판정선 위에 오는 ξ. 전선은 처짐 때문에 높이가 x에 따라 달라 몇 번 맞춰 본다.
  function lineXi(kind, t) {
    const row = ROWS[kind];
    let xi = rowInfo[kind].line - dist(t);
    if (kind in WIRES) for (let k = 0; k < 4; k++) xi = solveX(heightAt(kind, xi), row.depth, LINE) - dist(t);
    return xi;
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
    return { y, from, to, enter, line: solveX(kind in WIRES ? y : row.height, row.depth, LINE) };
  }

  // 끄는 점의 ξ. 점은 판정선 위에 멈춰 있고 빛나는 구간이 그 밑을 지나간다(점의 빠르기 = 차 속도).
  // 반복 슬라이더도 되돌아오지 않는다(개선 목록 20번).
  function beadXi(p, now) {
    const t = Math.min(Math.max(now, p.time), p.time + p.hold.d);
    return Math.min(Math.max(lineXi(p.kind, t), p.xi - p.hold.L), p.xi);
  }

  // 간격이 일정한 줄을 판정선에 맞춰 미는 거리. 줄 kind는 RESIDUE번째 반 박마다 물체 하나가 판정선을 지난다.
  function shifts() {
    if (!grid) return {};
    const out = {};
    for (const [kind, r] of Object.entries(RESIDUE)) {
      const s = ROWS[kind].spacing;
      out[kind] = ((((rowInfo[kind].line - dist(grid.t0) - r * BEAT_STEP - phase) % s) + s) % s);
    }
    return out;
  }
  // 노트 시각이 반 박 격자 위면 몇 번째 반 박인지(아니면 null)
  function gridIndex(t) {
    if (!grid) return null;
    const n = Math.round((t - grid.t0) / grid.half);
    return Math.abs(t - grid.t0 - n * grid.half) <= SNAP ? n : null;
  }

  // 노트마다 종류와 물체를 시간순으로 정한다. 같은 창 크기와 같은 phase에서는 늘 같은 결과가 나온다.
  function layout() {
    rowInfo = Object.fromEntries(Object.keys(ROWS).map((k) => [k, measureRow(k)]));
    onShift?.(shifts());
    placed = [];
    const counts = Object.fromEntries(Object.keys(ROWS).map((k) => [family(k), 0]));
    const used = new Set();
    const cap = (kind) => Math.floor((ROWS[kind].share ?? SHARE) * playable.length);
    const full = (kind) => counts[family(kind)] >= cap(kind);

    // 같은 선 위의 다른 노트와 겹치는지
    const clash = (p) => {
      const span = (q) => {
        if (q.hold) return [q.xi - q.hold.L - 0.5, q.xi + 0.5];
        const h = ROWS[q.kind].half ?? 0.6;
        return [q.xi - h, q.xi + h];
      };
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
    // 판정 순간(끌기는 끝날 때까지) 고리가 창 안에서 얼마나 여유 있게 보이는지(px, 음수면 잘림).
    // 고리 중심에서 위아래 좌우로 반지름만큼 떨어진 점이 창 안이어야 한다. 전선은 위쪽이 잘리기 쉽다(개선 목록 28번).
    const room = (p, t) => {
      const q = pointAt(p.kind, p.hold ? beadXi(p, t) : p.xi, t);
      const r = q.unit * ROWS[p.kind].ring;
      if (!visible(q.x, q.y)) return -r;
      let lo = -r, hi = 60; // 네 점이 모두 창 안인 가장 큰 여유를 찾는다
      for (let k = 0; k < 12; k++) {
        const m = (lo + hi) / 2, d = r + m;
        if (visible(q.x, q.y - d) && visible(q.x, q.y + d) && visible(q.x - d, q.y) && visible(q.x + d, q.y)) lo = m;
        else hi = m;
      }
      return lo;
    };
    const roomOf = (p) => {
      const end = p.hold ? p.time + p.hold.d : p.time;
      let worst = room(p, end);
      for (let t = p.time; t < end; t += 50) worst = Math.min(worst, room(p, t));
      return worst;
    };
    const seen = (p) => roomOf(p) >= MARGIN;
    const onRail = (xi, L) => {
      if (RAIL.length >= RAIL.period) return true; // 끊김 없는 가드레일
      const s = (((xi - phase) % RAIL.period) + RAIL.period) % RAIL.period;
      return s <= RAIL.length - 1.5 && s - L >= 0.5;
    };

    // 이 종류에서 판정 순간 판정선 위에 오는 자리(없으면 빈 목록). 간격이 일정한 줄은 그 반 박에 물체가 판정선을 지날 때만.
    function spots(kind, note, L) {
      const row = ROWS[kind];
      const xi = lineXi(kind, note.time);
      if (row.spacing) {
        const n = gridIndex(note.time);
        const m = Math.round(row.spacing / BEAT_STEP);
        if (n === null || (((n - RESIDUE[kind]) % m) + m) % m !== 0) return [];
        return [{ xi, key: `${kind}:${n}` }];
      }
      if (kind === 'rail' && !onRail(xi, L)) return [];
      return [{ xi, key: null }];
    }

    // relaxed: 종류 규칙(F)을 무시한다. crowded: 다른 노트와 겹쳐도 놓는다.
    function tryPlace(note, kinds, relaxed, crowded = false) {
      const rank = (THREE.MathUtils.clamp(note.y, 0, 384) / 384) * RANKS;
      const recent = placed.slice(-RUN).map((p) => family(p.kind));
      const score = (k) => Math.abs(ROWS[k].rank - rank) + counts[family(k)] * VARIETY;
      const order = kinds
        .filter((k) => relaxed || (!full(k) && !(recent.length === RUN && recent.every((r) => r === family(k)))))
        // 채보의 높이(y)에 가까운 줄을 고르되, 지금까지 적게 나온 종류를 더 앞에 둔다(개선 목록 29번: 종류가 한정적이었다).
        .sort((a, b) => score(a) - score(b) || counts[family(a)] - counts[family(b)]);
      for (const kind of order) {
        let hold = null;
        if (note.type === 'slider') {
          const d = note.endTime - note.time, d1 = d / note.slides;
          hold = { d, d1, slides: note.slides, L: dist(d) };
        }
        for (const { xi, key } of spots(kind, note, hold?.L ?? 0)) {
          if (key && used.has(key)) continue;
          const p = { kind, xi, time: note.time, hold, hitX: xi + dist(note.time), relaxed, tight: crowded };
          // 먼 줄(구름은 창 왼쪽 끝에서 판정선까지 약 26초)은 곡 앞부분에서 창밖에서 들어올 시간이 없으면 쓰지 않는다.
          // 안 그러면 그 노트 때문에 곡이 시작되기 전에 오래 달려야 한다.
          if ((p.hitX - rowInfo[kind].from) / DRIVE - note.time / 1000 > MAX_LEAD) continue;
          if (!seen(p) || (!crowded && clash(p))) continue;
          p.goal = LINE;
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
        // 놓을 곳이 없으면 겹치거나 조금 잘리더라도, 이 노트를 놓을 수 있는 자리 중 가장 잘 보이는 곳에 둔다.
        let best = null;
        for (const kind of kinds) {
          let hold = null;
          if (note.type === 'slider') {
            const d = note.endTime - note.time;
            hold = { d, d1: d / note.slides, slides: note.slides, L: dist(d) };
          }
          for (const { xi, key } of spots(kind, note, hold?.L ?? 0)) {
            if (key && used.has(key)) continue;
            const q = { kind, xi, time: note.time, hold, hitX: xi + dist(note.time), goal: LINE, tight: true };
            q.room = roomOf(q);
            if (!best || q.room > best.room) best = q;
          }
        }
        p = best; // 새와 전선은 어디에나 올 수 있어 늘 자리가 하나는 있다.
      }
      counts[family(p.kind)]++;
      if (ROWS[p.kind].free) p.look = (placed.length * 7919 + 13) % 100000; // 물체 모양(scenery.js의 lookRand)
      placed.push(p);
    });
    const free = {};
    for (const p of placed) if (ROWS[p.kind].free) (free[p.kind] ??= []).push({ base: p.xi - phase, look: p.look });
    onPlace?.(free, phase);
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
    head.add(outlined(p.kind, p.look));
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
    get grid() { return grid; },
    lineXi,
    get liveCount() { return live.size; },
    endOf,
    // 판정 결과를 화면에 반영한다(judge.js).
    mark(i, info) { marks.set(i, info); },
    clearMarks() { marks.clear(); },
    // 노트 i가 붙은 물체의 거리(창에서 m)와 판정 시각(ms), 끝나는 시각. 지나가는 차가 노트를 가리는지 볼 때 쓴다(traffic.js).
    info(i) { const p = placed[i]; return { depth: ROWS[p.kind].depth, time: p.time, end: endOf(p) }; },
    get count() { return placed.length; },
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
