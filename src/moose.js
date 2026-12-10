// 비 오는 날, 신호에 서는 즈음 멀리서 천천히 걸어가는 커다란 말코손바닥사슴(무스) 두 마리(2026-12-10).
// 사용자: "비 오는 날 선택하면 화면에서 멀리 떨어진 곳에서 건물이랑 크기 비슷한 말코손바닥사슴 두마리가 천천히 걸어가는걸 보여주면 어떨까요?!"
// → 크기는 실제보다 훨씬 크게(꿈같은 느낌), 신호에 서는 즈음에 보이게(사용자: "두 가지 모두 추천대로").
// 사용자: "등장할때랑 사라질 때 모두 그냥 뚝 하고 바뀌니까 너무 어색해 … 오른쪽에서 왼쪽으로 걷는데, 왼쪽 끝에서 무스의 뒷모습부터 나와야한다는 뜻이야"
// → 나타나고 사라지게 하지 않는다. 무스는 풍경 속에 서서 차와 같은 쪽(화면 왼쪽)으로 걷고, 차가 더 빨라서
//   화면 왼쪽 끝에서 엉덩이부터 들어와 차가 앞질러 가며 오른쪽으로 지나간다. 차가 서 있는 동안에는 무스가 왼쪽으로 조금 걸어간다.
// 물체 x = 놓인 자리 + DRIVE × (풍경 시각 - 선 풍경 시각) - 걸어간 거리.
// 발이 땅에 닿을 때 발소리가 난다. 멀수록 작고, 화면 자리에 따라 왼쪽/오른쪽에서 들린다.
import * as THREE from 'three';
import { DRIVE } from './road.js';

// 모습(개발용으로 longWay.moose.config에서 바꿔 볼 수 있다)
const config = {
  depth: 150, // 창에서의 거리(m). 들판 너머 집(55~120m)보다 멀고 언덕 능선(165m)보다 앞
  scale: 7, // 실제(어깨 높이 약 2m)의 몇 배인지. 이 거리에서 들판 너머 집과 비슷한 크기로 보인다
  colored: false, // false: 안개 속 짙은 실루엣, true: 털빛이 보이는 무스
};
const START = 0.58; // 차가 섰을 때 앞 무스가 있는 화면 가로 자리(NDC, 1이 오른쪽 끝). 판정선 바로 오른쪽은 방금 친 노트 나무가 있어서 그 너머
const SPEED = 1.6; // 걷는 빠르기(m/s, 이 크기에서). 차(DRIVE)보다 느려서 차가 앞지른다
const STRIDE = 0.36; // 한 걸음 주기(초당). 사용자: "걷는 속도(다리 움직이는 속도) 조금만 줄여도"
const HIP = 1.55; // 다리가 붙는 높이(실제 크기 m)
const UPPER = 0.8, LOWER = 0.8; // 허벅지, 정강이 길이. 합이 HIP보다 조금 길어 발이 땅에 살짝 묻힌다(떠 보이지 않게)
const SWING = 0.3; // 다리를 앞뒤로 흔드는 각도

const ROUND = new THREE.SphereGeometry(1, 14, 10);
const LIMB = new THREE.CylinderGeometry(1, 0.75, 1, 7).translate(0, -0.5, 0); // 위를 축으로 돈다
const BOX = new THREE.BoxGeometry(1, 1, 1);

const COLORS = { body: 0x7a5538, leg: 0xa68d76, antler: 0xd8c7a4, nose: 0x4a3426 }; // 흐린 날 빛에서도 갈색이 보이게 밝게
const DARK = 0x2e2621;

// 한 마리(실제 크기, 머리는 +x).
function moose(mats, calf) {
  const g = new THREE.Group();
  const part = (geo, mat, [x, y, z], [sx, sy, sz], parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  part(ROUND, mats.body, [0, 1.75, 0], [1.25, 0.62, 0.5]); // 몸
  part(ROUND, mats.body, [0.65, 2.0, 0], [0.62, 0.62, 0.48]); // 솟은 어깨
  part(ROUND, mats.body, [-0.85, 1.72, 0], [0.55, 0.55, 0.46]); // 엉덩이
  // 다리: 허벅지와 정강이 두 마디. 무릎에서 굽는다(사용자: "다리가 너무 직선이라서 어색해").
  const legs = [];
  for (const [x, z, front] of [[0.75, -0.22, true], [0.75, 0.22, true], [-0.85, -0.22, false], [-0.85, 0.22, false]]) {
    const hip = new THREE.Group();
    hip.position.set(x, HIP, z);
    g.add(hip);
    part(LIMB, mats.body, [0, 0.1, 0], [front ? 0.13 : 0.16, UPPER + 0.1, front ? 0.12 : 0.14], hip); // 몸에 묻힌 허벅지
    const knee = new THREE.Group();
    knee.position.y = -UPPER;
    hip.add(knee);
    part(LIMB, mats.leg, [0, 0, 0], [0.075, LOWER, 0.075], knee);
    part(ROUND, mats.leg, [0, 0, 0], [0.08, 0.08, 0.08], knee); // 무릎 마디
    part(BOX, mats.nose, [0.03, -LOWER + 0.04, 0], [0.14, 0.08, 0.1], knee); // 발굽
    legs.push({ hip, knee, front });
  }
  const head = new THREE.Group();
  head.position.set(1.2, 2.05, 0);
  g.add(head);
  part(BOX, mats.body, [0.25, 0, 0], [0.5, 0.36, 0.3], head).rotation.z = -0.5; // 목
  part(ROUND, mats.body, [0.62, -0.28, 0], [0.38, 0.22, 0.2], head).rotation.z = -0.35; // 머리
  part(ROUND, mats.nose, [0.9, -0.42, 0], [0.2, 0.17, 0.16], head); // 늘어진 코
  part(BOX, mats.body, [0.5, -0.58, 0], [0.08, 0.3, 0.06], head); // 턱밑 수염(방울)
  if (!calf) {
    // 손바닥 같은 넓은 뿔: 머리 위에서 양옆으로 넓게 벌어진 판과 끝의 작은 가지
    for (const side of [-1, 1]) {
      const antler = new THREE.Group();
      antler.position.set(0.5, -0.05, side * 0.16);
      antler.rotation.x = side * 0.9;
      antler.rotation.z = 0.25;
      head.add(antler);
      part(BOX, mats.antler, [0, 0.42, 0], [0.55, 0.62, 0.05], antler);
      for (let i = 0; i < 4; i++) part(BOX, mats.antler, [-0.22 + i * 0.15, 0.82, 0], [0.05, 0.22, 0.05], antler);
    }
  }
  return { group: g, legs, head };
}

// 발소리 하나: 젖은 땅을 딛는 낮고 둔한 소리(짧은 저음 + 걸러 낸 잡음). gain 크기, pan -1 왼쪽 ~ 1 오른쪽.
function thud(ctx, out, gain, pan) {
  const t = ctx.currentTime;
  const g = new GainNode(ctx, { gain: 0 });
  g.gain.linearRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
  const p = new StereoPannerNode(ctx, { pan: Math.max(-1, Math.min(1, pan)) });
  g.connect(p).connect(out);
  const tone = new OscillatorNode(ctx, { type: 'sine', frequency: 75 });
  tone.frequency.exponentialRampToValueAtTime(42, t + 0.3);
  tone.connect(g);
  tone.start(t);
  tone.stop(t + 0.4);
  const len = Math.floor(ctx.sampleRate * 0.2);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const noise = new AudioBufferSourceNode(ctx, { buffer: buf });
  const nGain = new GainNode(ctx, { gain: 0.6 });
  noise.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 420 })).connect(nGain).connect(g);
  noise.start(t);
}

export function createMoose(scene, camera, scenery) {
  const mats = {};
  for (const k of Object.keys(COLORS)) mats[k] = new THREE.MeshStandardMaterial({ roughness: 1 });
  function paint() {
    for (const [k, c] of Object.entries(COLORS)) mats[k].color.setHex(config.colored ? c : DARK);
  }
  paint();
  const herd = new THREE.Group();
  const big = moose(mats, false);
  const calf = moose(mats, true); // 뒤따르는 작은 무스
  calf.phase = 2.1;
  big.phase = 0;
  herd.add(big.group, calf.group);
  // 걷는 쪽(-x, 화면 왼쪽)을 본다
  herd.rotation.y = Math.PI;
  herd.visible = false;
  scene.add(herd);
  function shape() {
    big.group.scale.setScalar(config.scale);
    calf.group.scale.setScalar(config.scale * 0.7);
    // 무리를 반 바퀴 돌려 두므로, 이 자리가 화면에서는 뒤(오른쪽)·조금 먼 곳
    calf.group.position.set(-2.7 * config.scale, 0, 1.4 * config.scale);
  }
  shape();

  // 화면 가로 자리 ndc(차가 섰을 때)에 해당하는 깊이 depth의 x
  const ray = new THREE.Vector3();
  function xAtScreen(ndc, depth = config.depth) {
    ray.set(ndc, 0, 0.5).unproject(camera).sub(camera.position);
    return camera.position.x + ray.x * ((-depth - camera.position.z) / ray.z);
  }
  // 차가 서 있는 동안 무스가 걷는 화면 자리(가로 0.3~1) 앞에는 나무와 집을 두지 않는다(가려서 안 보였다).
  // 풍경 물체 x = base + DRIVE × 풍경 시각이므로, 선 풍경 시각에 그 화면 자리에 올 base를 비운다.
  let keptFor = undefined;
  function keepClear(haltAt) {
    if (haltAt === keptFor) return;
    keptFor = haltAt;
    scenery.setKeepOut(haltAt === null ? null : (base, depth) => {
      // 나무와 집은 정해진 깊이에서 앞뒤로 흩어져 있어서(약 ±15m) 그 범위를 모두 비운다.
      const x = base + DRIVE * haltAt;
      const near = Math.max(1, depth - 15), far = depth + 15;
      return x > Math.min(xAtScreen(0.3, near), xAtScreen(0.3, far)) && x < Math.max(xAtScreen(1, near), xAtScreen(1, far));
    });
  }

  // 발소리(setAudio로 받은 소리 장치). 바깥 소리라 조금 먹먹하게 걸러 낸다.
  let ctx = null, out = null;
  const seen = new THREE.Vector3();

  // 걸은 거리: 실제 시간으로 늘 같은 빠르기로 걷는다. 풍경 시각(time)은 달릴 때 1초에 1씩, 서 있을 때는 멈추므로
  // 풍경 시각이 실제 시간보다 덜 간 만큼(still)을 더해 걷는 거리 = SPEED × ((time - haltAt) + still).
  // 그러면 차가 서는 순간 앞 무스는 화면 START 자리에 있다.
  let still = 0;
  let last = null; // [life, time]
  let clock = 0; // 걸음 시계(실제 초)
  // 걸음: 대각선 다리 두 쌍이 번갈아 앞으로 나간다. 앞으로 나가는 다리는 무릎을 굽혀 들고,
  // 디딘 다리는 곧게 펴서 땅을 짚는다. 디딘 다리가 기울어진 만큼 몸을 낮춰 발이 땅에서 뜨지 않게 한다.
  function step(m, t) {
    const u = t * STRIDE * Math.PI * 2 + m.phase;
    m.legs.forEach((leg, i) => {
      const v = u + (i === 0 || i === 3 ? 0 : Math.PI);
      leg.hip.rotation.z = Math.sin(v) * SWING;
      const lift = Math.max(0, Math.cos(v)); // 앞으로 나가는 동안
      leg.knee.rotation.z = -lift * (leg.front ? 0.9 : 0.6);
    });
    m.head.rotation.z = Math.sin(u * 2) * 0.025;
    const dip = (UPPER + LOWER) * (1 - Math.cos(SWING * Math.sin(u)));
    m.group.position.y = -dip * m.group.scale.y;
    // 발이 땅에 닿는 순간(앞으로 나간 다리가 가장 앞에 온 때): 한 주기에 두 번
    const n = Math.floor((u - Math.PI / 2) / Math.PI);
    if (m.steps !== undefined && n !== m.steps && ctx) {
      m.group.getWorldPosition(seen);
      const dist = seen.distanceTo(camera.position);
      seen.project(camera);
      if (Math.abs(seen.x) < 1.3) thud(ctx, out, Math.min(0.9, 0.55 * (90 / dist) ** 1.3) * (m === calf ? 0.7 : 1), seen.x * 0.8);
    }
    m.steps = n;
  }

  return {
    config,
    // 개발용: config를 바꾼 뒤 부른다
    restyle() {
      paint();
      shape();
    },
    setAudio(audio) {
      if (ctx === audio || !audio) return;
      ctx = audio;
      out = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 900 });
      out.connect(ctx.master ?? ctx.destination);
    },
    // time: 풍경 시각, haltAt: 차가 선 풍경 시각(없으면 null), life: 동물 시계(초), rain: 비 오는 날인지
    update(time, haltAt, life, rain) {
      keepClear(rain ? haltAt : null);
      // 비 오는 날, 차가 서는 자리 앞뒤 120초(풍경 시각) 안에서만 센다. 보이는지는 화면 자리로 정한다.
      if (!rain || haltAt === null || Math.abs(time - haltAt) > 120) {
        herd.visible = false;
        still = 0;
        last = null;
        big.steps = calf.steps = undefined;
        return;
      }
      if (last) {
        const dl = life - last[0];
        still += dl - (time - last[1]);
        clock += dl;
      }
      last = [life, time];
      herd.position.set(xAtScreen(START) + DRIVE * (time - haltAt) - SPEED * (time - haltAt + still), 0, -config.depth);
      // 화면 밖(양옆으로 넉넉히)이면 그리지 않는다. 경계가 화면 밖이라 뚝 나타나거나 사라지지 않는다.
      seen.copy(herd.position).project(camera);
      herd.visible = seen.x > -2.2 && seen.x < 2.2;
      if (!herd.visible) {
        big.steps = calf.steps = undefined;
        return;
      }
      for (const m of [big, calf]) step(m, clock);
    },
    hide() {
      keepClear(null);
      herd.visible = false;
      still = 0;
      last = null;
      big.steps = calf.steps = undefined;
    },
  };
}
