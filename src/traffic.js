// 7단계 지나가는 다른 차: 옆 차로(먼 차선)에서 우리 차보다 빠른 차가 뒤에서 와서 앞질러 간다.
// 창밖에서는 오른쪽(뒤)에서 나타나 왼쪽(앞)으로 사라진다. 지나갈 때 쉭 하는 소리.
// 노트는 풍경 위에 따로 그려져서(notes.js overlay) 차에 가려지지 않지만, 빛나는 노트가 차 위에 떠 보이면 어색하므로
// 차보다 먼 물체에 붙은 노트의 고리가 보이는 동안(판정 1.5초 전 ~ 끝난 뒤 0.3초) 차와 겹치면 그때는 차를 보내지 않는다.
// 위치는 곡 시각만 따른다: 차의 x = 판정선 자리 - 상대 거리. 우리 차가 신호에 서면(journey.dist) 그만큼 더 빨리 멀어진다.
import * as THREE from 'three';
import { DRIVE, LINE } from './road.js';

const DEPTH = 10.6; // 먼 차선(창에서 m). 차선 점선 8.25와 11.5 사이에서 먼 쪽
const SPEED = 24; // 그 차의 빠르기(m/s). 우리 차(DRIVE)보다 빠르다
const GAP = [9, 18]; // 다음 차까지(초)
const SPAN = 120; // 판정선 자리에서 이만큼(m) 떨어지면 감춘다
const COLORS = [0xc0584a, 0x6f8fa6, 0xe8dfcf, 0x8fa07a, 0xd9b26a, 0xb07a5a]; // 해를 등지면 어두워져서 밝은 색으로

function carModel(color) {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1, emissive: color, emissiveIntensity: 0.18 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x3a4650, roughness: 0.15, metalness: 0.3 });
  const tire = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
  const lamp = new THREE.MeshBasicMaterial({ color: 0xfff0c8 });
  const tail = new THREE.MeshBasicMaterial({ color: 0x9a1c14 });
  const box = (mat, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
  };
  // 앞은 -x(차가 가는 쪽)
  box(paint, 4.2, 0.62, 1.7, 0, 0.62, 0);
  box(glass, 2.1, 0.5, 1.5, 0.25, 1.17, 0);
  box(paint, 2.3, 0.07, 1.56, 0.25, 1.45, 0);
  box(lamp, 0.05, 0.14, 0.32, -2.11, 0.68, 0.55);
  box(lamp, 0.05, 0.14, 0.32, -2.11, 0.68, -0.55);
  box(tail, 0.05, 0.14, 0.32, 2.11, 0.7, 0.55);
  box(tail, 0.05, 0.14, 0.32, 2.11, 0.7, -0.55);
  const wheel = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14);
  for (const [x, z] of [[-1.35, 0.82], [1.35, 0.82], [-1.35, -0.82], [1.35, -0.82]]) {
    const m = new THREE.Mesh(wheel, tire);
    m.rotation.x = Math.PI / 2;
    m.position.set(x, 0.34, z);
    g.add(m);
  }
  return g;
}

// 지나갈 때 쉭(걸러 낸 잡음이 커졌다 작아진다)
function whoosh(ctx) {
  if (!ctx || ctx.state !== 'running') return;
  const len = 1.6, n = Math.round(ctx.sampleRate * len);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const src = new AudioBufferSourceNode(ctx, { buffer: buf });
  const band = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 500, Q: 0.8 });
  const g = new GainNode(ctx, { gain: 0 });
  const now = ctx.currentTime;
  band.frequency.setValueAtTime(900, now);
  band.frequency.exponentialRampToValueAtTime(380, now + len);
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(0.12, now + len * 0.45);
  g.gain.linearRampToValueAtTime(0, now + len);
  src.connect(band).connect(g).connect(ctx.master ?? ctx.destination);
  src.start(now);
}

export function createTraffic(scene, camera) {
  const cars = COLORS.map((c) => {
    const m = carModel(c);
    m.position.set(0, 0, -DEPTH);
    m.visible = false;
    scene.add(m);
    return m;
  });
  let passes = []; // { at: 판정선 자리를 지나는 곡 시각(초), car, sounded }
  let lineX = 0, cachedAspect = 0;
  let enabled = true;

  // 판정선(화면 가로 LINE)이 그 차선 높이에서 지나는 세계 x
  function lineAt() {
    if (camera.aspect === cachedAspect) return lineX;
    cachedAspect = camera.aspect;
    camera.updateMatrixWorld(true);
    let lo = -300, hi = 300;
    const p = new THREE.Vector3();
    for (let k = 0; k < 40; k++) {
      const m = (lo + hi) / 2;
      p.set(m, 0.8, -DEPTH).project(camera);
      if (p.x < LINE * 2 - 1) lo = m; else hi = m;
    }
    return (lineX = (lo + hi) / 2);
  }
  // 곡 시각 s에서, at에 판정선 자리를 지나는 차의 x. dist: 우리 차가 달린 거리(초, journey.dist)
  const xAt = (s, at, dist) => lineAt() - SPEED * (s - at) + DRIVE * (dist(s) - dist(at));

  // 차의 화면 사각형(px)
  const corners = [-2.2, 2.2].flatMap((x) => [0, 1.5].flatMap((y) => [-0.9, 0.9].map((z) => new THREE.Vector3(x, y, z))));
  function rectAt(x, w, h) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const p = new THREE.Vector3();
    for (const c of corners) {
      p.set(c.x + x, c.y, c.z - DEPTH).project(camera);
      if (p.z > 1) return null;
      const sx = ((p.x + 1) / 2) * w, sy = ((1 - p.y) / 2) * h;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    return { x0, x1, y0, y1 };
  }

  return {
    get passes() { return passes; },
    set enabled(v) { enabled = v; if (!v) cars.forEach((c) => (c.visible = false)); },
    // 곡을 시작할 때 차가 지나갈 시각을 고른다. notes: notes.js, from/to: 차를 보낼 곡 구간(초), skip: 신호에 서는 구간
    plan({ notes, dist, from, to, skip, w, h }) {
      passes = [];
      const deep = []; // 차보다 먼 노트 { i, time, end }, 시각 순
      for (let i = 0; i < notes.count; i++) { const n = notes.info(i); if (n.depth > DEPTH) deep.push({ i, time: n.time, end: n.end }); }
      deep.sort((a, b) => a.time - b.time);
      const firstAfter = (ms) => { let lo = 0, hi = deep.length; while (lo < hi) { const m = (lo + hi) >> 1; if (deep[m].time < ms) lo = m + 1; else hi = m; } return lo; };
      const longest = Math.max(0, ...deep.map((n) => n.end - n.time));
      let seed = 4242;
      const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      // 차가 화면에 있는 동안 차보다 먼 노트의 고리가 차 사각형과 겹치면 안 된다
      const clear = (at) => {
        for (let s = at - 4; s <= at + 4; s += 0.04) {
          const x = xAt(s, at, dist);
          if (Math.abs(x - lineAt()) > SPAN) continue;
          const r = rectAt(x, w, h);
          if (!r || r.x1 < 0 || r.x0 > w) continue;
          const ms = s * 1000;
          for (let j = firstAfter(ms - 300 - longest); j < deep.length && deep[j].time <= ms + 1500; j++) {
            const { i, end } = deep[j];
            if (ms > end + 300) continue;
            const c = notes.ringAt(i, ms);
            if (c.x + c.r > r.x0 && c.x - c.r < r.x1 && c.y + c.r > r.y0 && c.y - c.r < r.y1) return false;
          }
        }
        return true;
      };
      let at = from;
      let k = 0;
      while (at < to) {
        const inSkip = skip && at > skip.from - 7 && at < skip.to + 7;
        if (!inSkip && clear(at)) {
          passes.push({ at, car: cars[k++ % cars.length], sounded: false });
          at += GAP[0] + rand() * (GAP[1] - GAP[0]);
        } else at += 0.25;
      }
      // 사용자: "두번째로 지나가는 차 (파란색?)은 빼도 될 것 같고" → 두 번째 차는 보내지 않는다.
      if (passes.length > 1) passes.splice(1, 1);
    },
    update(s, dist, ctx) {
      cars.forEach((c) => (c.visible = false));
      if (!enabled) return;
      for (const p of passes) {
        const x = xAt(s, p.at, dist);
        if (Math.abs(x - lineAt()) > SPAN) continue;
        p.car.position.x = x;
        p.car.visible = true;
        // 창 가운데쯤 올 때 쉭(소리가 차보다 조금 먼저 커지도록)
        if (!p.sounded && s > p.at - 0.9 && s < p.at) { p.sounded = true; whoosh(ctx); }
      }
    },
    hide() { cars.forEach((c) => (c.visible = false)); },
  };
}
