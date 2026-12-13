// 맑은 날, 신호에 선 차 앞 전선에 앉아 있던 새들이 차가 다시 출발할 때 날아오른다(2026-12-14).
// 사용자: "멈춘 차 앞에서 날아오르는 새도 추가하자" (plan.md 5번)
// 처음엔 전선에 앉히려 했지만, 차가 섰을 때 판정선 오른쪽의 전선은 창 위로 벗어나 보이지 않았다.
// 그래서 창 바로 앞 가드레일 위에 앉힌다. 노트가 되는 '전선 위의 새'(윤곽선)와 헷갈리지 않게 윤곽선 없이 조금 어둡게,
// 판정선 오른쪽(노트가 이미 지나간 쪽)에만 둔다.
// 차가 다가오는 동안 풍경과 함께 왼쪽에서 들어와(뚝 나타나지 않는다) 차가 서 있는 동안 앉아 있다가,
// 출발하는 순간부터 하나씩 흩어져 하늘로 날아간다.
// 물체 x = 차가 섰을 때의 자리 + DRIVE × (풍경 시각 - 선 풍경 시각) (풍경 시각은 서 있는 동안 멈춘다)
import * as THREE from 'three';
import { DRIVE, LINE, RAIL } from './road.js';

const Z = -RAIL.depth; // 가드레일
const TOP = RAIL.height + 0.11; // 가드레일 윗면
const SEATS = [0.3, 0.36, 0.45, 0.58, 0.64, 0.73, 0.8]; // 차가 섰을 때 화면 가로 자리(ndc, 판정선 오른쪽)
const BEFORE = 6; // 서기 몇 초 전부터 준비하나(그때 새들은 아직 화면 왼쪽 밖)
const AFTER = 6; // 출발하고 몇 초 뒤에 끝나나

const ROUND = new THREE.SphereGeometry(1, 14, 10);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const LEG = new THREE.CylinderGeometry(0.0045, 0.0045, 1, 5).translate(0, -0.5, 0); // 위가 원점
const BEAK = new THREE.ConeGeometry(0.014, 0.036, 7).rotateZ(Math.PI / 2); // 끝이 -x
// 펼친 날개: 몸 쪽(원점)에서 +z로 뻗고, 끝의 첫째 날개깃이 손가락처럼 갈라진다(위에서 본 모양, xz 평면)
const SPREAD = (() => {
  const s = new THREE.Shape();
  s.moveTo(-0.035, 0);
  s.bezierCurveTo(-0.06, 0.08, -0.07, 0.15, -0.045, 0.2);
  s.lineTo(-0.02, 0.215); s.lineTo(-0.012, 0.19);
  s.lineTo(0.005, 0.205); s.lineTo(0.01, 0.175);
  s.lineTo(0.028, 0.185); s.lineTo(0.03, 0.15);
  s.bezierCurveTo(0.05, 0.1, 0.055, 0.04, 0.045, 0);
  s.lineTo(-0.035, 0);
  return new THREE.ShapeGeometry(s, 6).rotateX(Math.PI / 2); // (x, y) → (x, 0, y)
})();

// 참새 같은 작은 새 한 마리(길이 약 0.3m, 머리는 -x, 원점은 발). 사용자: "외형 더 사실적으로 바꾸자"
// 등과 날개는 줄무늬 진 갈색, 배는 밝은 베이지, 머리 위는 회갈색, 짧고 굵은 부리, 까만 눈, 가는 다리.
// 앉아 있을 때는 날개를 몸 옆에 접고 꽁지를 조금 내린 채 가슴을 세운다. 날 때는 날개를 펴고 다리를 접는다.
function bird(m) {
  const g = new THREE.Group();
  const part = (geo, mat, pos, scale, parent, rot = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...pos);
    mesh.scale.set(...scale);
    mesh.rotation.z = rot;
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const legs = new THREE.Group();
  legs.position.y = 0.06;
  g.add(legs);
  for (const z of [-0.018, 0.018]) part(LEG, m.leg, [0.005, 0, z], [1, 0.06, 1], legs, 0.1);
  // 몸통: 발 위에서 가슴을 세운 채(머리 쪽이 위로) 기운다
  const body = new THREE.Group();
  body.position.y = 0.11; // 다리가 보이게 몸을 띄운다(낮으면 가드레일에 엎드린 것처럼 보였다)
  g.add(body);
  part(ROUND, m.back, [0, 0, 0], [0.12, 0.072, 0.07], body);
  part(ROUND, m.belly, [-0.02, -0.022, 0], [0.095, 0.058, 0.064], body); // 밝은 배와 가슴
  const folded = [];
  for (const side of [-1, 1]) {
    // 접은 날개: 등 옆을 덮고 끝이 꽁지 쪽으로 뻗는다. 줄무늬는 짙은 띠 두 개로.
    const w = new THREE.Group();
    w.position.set(0.02, 0.012, side * 0.052);
    body.add(w);
    part(ROUND, m.wing, [0.02, 0, 0], [0.1, 0.045, 0.022], w, 0.12);
    part(ROUND, m.dark, [0.075, -0.01, side * 0.004], [0.045, 0.02, 0.018], w, 0.15); // 날개 끝(첫째 날개깃)
    part(BOX, m.bar, [-0.01, -0.012, side * 0.012], [0.06, 0.006, 0.01], w, 0.12); // 흰 날개 띠
    folded.push({ w, side });
  }
  const tail = new THREE.Group();
  tail.position.set(0.1, -0.005, 0);
  body.add(tail);
  part(BOX, m.dark, [0.06, 0, 0], [0.12, 0.008, 0.04], tail);
  // 머리: 짧은 목 없이 몸에 붙어 고개를 빠르게 돌린다
  const head = new THREE.Group();
  head.position.set(-0.1, 0.045, 0);
  body.add(head);
  part(ROUND, m.belly, [0, -0.004, 0], [0.05, 0.047, 0.047], head); // 뺨
  part(ROUND, m.cap, [0.006, 0.012, 0], [0.047, 0.038, 0.043], head); // 머리 위
  part(ROUND, m.dark, [-0.01, -0.024, 0], [0.025, 0.016, 0.03], head); // 턱 밑 까만 무늬
  part(BEAK, m.beak, [-0.053, -0.004, 0], [1, 1, 1], head);
  for (const z of [-0.036, 0.036]) part(ROUND, m.eye, [-0.022, 0.006, z], [0.008, 0.008, 0.006], head);
  const spread = [];
  for (const side of [-1, 1]) {
    const w = new THREE.Group();
    w.position.set(-0.01, 0.025, side * 0.04);
    w.scale.z = side;
    body.add(w);
    const blade = part(SPREAD, m.wing, [0, 0, 0], [1, 1, 1], w);
    blade.material = m.wingSide;
    w.visible = false;
    spread.push({ w, side });
  }
  return { group: g, body, head, tail, legs, folded, spread };
}

// 앉아 있는 동안 하는 일. 새마다 0.55~0.9초 칸마다 하나를 고른다(겹치지 않고 이어진다).
const ACTS = ['look', 'look', 'look', 'peck', 'peck', 'hop', 'preen', 'shake', 'still'];
const hash = (a, b) => {
  const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return h - Math.floor(h);
};
const ease = (u) => u * u * (3 - 2 * u);

export function createPerch(scene, camera, scenery) {
  const std = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.95 });
  const m = {
    back: std(0x7a5536), belly: std(0xd2bfa0), wing: std(0x6a4528), dark: std(0x3a2a20), bar: std(0xe8dcc4),
    cap: std(0x7d6a5c), beak: std(0x3b3029), eye: std(0x0d0b0a), leg: std(0x9a7a62),
    wingSide: new THREE.MeshStandardMaterial({ color: 0x6a4528, roughness: 0.95, side: THREE.DoubleSide }),
  };
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const birds = SEATS.map((_, i) => {
    const b = bird(m);
    b.face = rnd() < 0.7 ? 1 : -1; // 대부분 같은 쪽을 본다
    b.dir = rnd() < 0.6 ? -1 : 1; // 날아갈 쪽(-1: 화면 왼쪽)
    b.wait = i === 3 ? 0 : 0.08 + rnd() * 0.7; // 가운데 한 마리가 먼저 날고 나머지가 뒤따른다
    b.rise = 2.4 + rnd() * 1.2;
    b.away = 2 + rnd() * 2;
    b.phase = rnd() * 6;
    b.group.scale.setScalar(1.05 + rnd() * 0.2); // 실제 참새보다 조금 크게(이 거리에서 생김새가 보이게)
    b.id = i + 1;
    b.group.visible = false;
    scene.add(b.group);
    return b;
  });

  let plan = null; // { xs: 차가 섰을 때 새마다의 x } 또는 'none'
  const v = new THREE.Vector3();

  // 차가 섰을 때 화면 가로 ndc에 오는 가드레일 위의 x
  function railX(ndc) {
    let lo = camera.position.x - 200, hi = camera.position.x + 200;
    for (let k = 0; k < 40; k++) {
      const m = (lo + hi) / 2;
      v.set(m, TOP, Z).project(camera);
      if (v.x < ndc) lo = m; else hi = m;
    }
    return (lo + hi) / 2;
  }
  // 차가 섰을 때의 자리(서 있는 동안 카메라는 그대로이므로 지금 카메라로 잰다)
  function choose() {
    if (LINE * 2 - 1 > SEATS[0] - 0.1) return 'none';
    return { xs: SEATS.map((n, i) => railX(n + (i % 2 ? 0.015 : -0.01))) };
  }

  // 앉아 있는 모습. 숨을 쉬고, 고개를 홱홱 돌려 둘러보고, 가드레일을 쪼고, 깡충 옆으로 옮기거나 돌아앉고,
  // 부리로 깃을 고르고, 몸을 부르르 턴다. 사용자: "새들이 날아오르기 전에 가만히 앉아잇는게 어색해서 그전에도 움직임이 잇으면 좋겠어"
  function sit(b, x0, song, start) {
    // 처음부터 지금까지 칸을 이어 가며 옮겨 간 거리와 바라보는 쪽, 고개 방향을 센다
    let at = start, k = 0, dx = 0, face = b.face, yaw = 0, prevYaw = 0, act = 'still', u = 0, turn = false;
    for (;;) {
      const len = 0.55 + 0.35 * hash(b.id, k);
      act = ACTS[Math.floor(hash(b.id + 9, k) * ACTS.length)];
      if (k === 0) act = 'still';
      const goal = act === 'look' ? (hash(b.id + 3, k) - 0.5) * 1.8 : act === 'preen' ? 0 : yaw;
      turn = act === 'hop' && (hash(b.id + 5, k) < 0.3 || Math.abs(dx) > 0.16);
      if (song < at + len) {
        u = (song - at) / len;
        prevYaw = yaw;
        yaw = goal;
        break;
      }
      if (act === 'hop') {
        if (turn) face = -face;
        else dx -= face * 0.08;
      }
      yaw = goal;
      at += len;
      k++;
    }
    b.sitAt = { dx, face };
    let y = 0, bodyTilt = -0.55, headYaw = yaw, headTilt = 0, tail = 0.05, shake = 0, heading = face > 0 ? 0 : Math.PI;
    if (act === 'look') headYaw = prevYaw + (yaw - prevYaw) * ease(Math.min(1, u / 0.12)); // 고개는 빠르게 홱
    if (act === 'peck') {
      const d = u < 0.75 ? Math.abs(Math.sin(u / 0.75 * Math.PI * 2)) : 0; // 두 번 쪼기
      bodyTilt = -0.55 + d * 1.1;
      headTilt = d * 0.5;
      tail = 0.05 + d * 0.3;
    }
    if (act === 'hop') {
      const h = Math.min(1, u / 0.35); // 칸의 앞 1/3 동안 깡충
      y = Math.sin(Math.PI * h) * 0.05;
      if (turn) heading += Math.PI * ease(h); // 깡충 뛰며 돌아앉는다
      else dx -= face * 0.08 * ease(h);
      tail = 0.05 + Math.sin(Math.PI * h) * 0.3;
    }
    if (act === 'preen') {
      // 고개를 뒤로 돌려 날개 깃을 고른다
      const e = Math.sin(Math.PI * Math.min(1, u * 1.15));
      headYaw = yaw + e * 2.4;
      headTilt = e * 0.5 + Math.sin(u * 40) * 0.06 * e;
    }
    if (act === 'shake') shake = Math.sin(u * Math.PI * 14) * Math.max(0, 1 - u * 1.6);
    const breathe = 1 + Math.sin(song * 5 + b.phase) * 0.025;
    b.group.position.set(x0 + dx, TOP + y, Z);
    b.group.rotation.set(0, heading, 0);
    b.body.rotation.set(shake * 0.12, 0, bodyTilt);
    b.body.scale.set(1, breathe, breathe);
    b.head.rotation.set(0, headYaw, headTilt);
    b.tail.rotation.z = tail + Math.max(0, Math.sin(song * 1.7 + b.phase * 3)) ** 8 * 0.35; // 가끔 꽁지를 까딱
    b.tail.scale.z = 1;
    b.legs.visible = true;
    for (const { w, side } of b.folded) {
      w.visible = true;
      w.rotation.x = side * Math.abs(shake) * 0.5; // 털 때 날개를 들썩
    }
    for (const { w } of b.spread) w.visible = false;
  }

  function hide() {
    plan = null;
    for (const b of birds) {
      b.group.visible = false;
      b.sitAt = null;
    }
  }

  return {
    // time: 풍경 시각, haltAt: 차가 선 풍경 시각(없으면 null), song: 곡 시각, halt: { from, go, to }(journey), clear: 맑은 날인지
    update(time, haltAt, song, halt, clear) {
      if (!clear || !halt || haltAt === null || song < halt.from - BEFORE || song > halt.go + AFTER) {
        if (plan) hide();
        return;
      }
      plan ??= choose();
      if (plan === 'none') return;
      const start = halt.from - BEFORE;
      birds.forEach((b, i) => {
        const x0 = plan.xs[i] + DRIVE * (time - haltAt);
        const t = song - (halt.go + b.wait); // 날아오른 뒤 지난 초
        b.group.visible = true;
        if (t < 0) {
          sit(b, x0, song, start);
          return;
        }
        // 날아오른다: 다리를 접고 날개를 펴서, 처음엔 위로 튀어 오르고 점점 빨라지며 옆과 들판 쪽(멀리)으로 흩어진다
        const p = b.sitAt ?? { dx: 0, face: b.face };
        b.group.position.set(
          x0 + p.dx + b.dir * (1.2 * t + 1.6 * t * t),
          TOP + b.rise * t + 0.9 * t * t,
          Z - b.away * t,
        );
        b.group.rotation.set(0, b.dir < 0 ? 0 : Math.PI, 0);
        b.body.rotation.set(0, 0, -0.25 - Math.min(1, t * 4) * 0.2);
        b.head.rotation.set(0, 0, 0.2);
        b.tail.rotation.z = 0.1;
        b.tail.scale.z = 1.8; // 꽁지를 부채처럼 편다
        b.legs.visible = false;
        for (const { w } of b.folded) w.visible = false;
        const flap = Math.sin((t * 11 + b.phase) * Math.PI * 2);
        for (const { w, side } of b.spread) {
          w.visible = true;
          w.rotation.x = -side * (0.15 + flap * 1.0);
        }
      });
    },
    hide,
  };
}
