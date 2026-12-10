// 비 오는 날, 산 너머를 천천히 걸어 지나가는 거인(2026-12-10).
// 사용자: "흐린 날 -> 판타지 융합 … 산 너머에 거인 지나다니게하고 … 처음에 만든 흐릿한 무스처럼 희미하게 보이게 하면 괜찮을 것 같아"
// 사용자: "레퍼런스 이미지는 영화 <그린 나이트> 의 거인이야 … 팔을 휘저으며 걸어가는게 더 잘 보이면 좋을 것 같고 사람 형상인 것이 분명하게
// 드러나면 좋겠다. 등장 시키는 무스보다 뒤에 왔으면 좋을듯 … (걷는 방향은 지금 그대로 괜찮아)"
// → 안개 속의 매끈하고 가늘고 키 큰 사람(작은 머리, 목, 좁은 허리, 긴 다리). 똑바로 서서 팔을 크게 앞뒤로 휘저으며 걷는다.
//   앞산(창에서 340m)과 뒷산(440m) 사이를 걷고, 앞산 능선 위로 허리 위가 보인다.
//   산처럼 빛을 받지 않는 한 가지 색(뒷산과 앞산 색 사이)이라 먼 산 사이의 희미한 실루엣으로 보인다.
// 한 판에 한 번, 무스가 지나간 뒤(신호에서 출발하고 조금 뒤): 화면 왼쪽 밖에서 들어와 오른쪽 밖으로 나가면 끝.
// 사용자: "거인 하나만 나오니까 좀 이상해서 두세명 정도로 … 다른 한 개체 정도는 지금 혼자 있는 거인과 자세 조금 다르게 해줘 …
// 약간 구부정하거나 키를 다르게 하거나" / "세 명으로 만들어 주세요"
// → 세 거인(GIANTS). 거리마다 짙기가 달라(먼 것일수록 뒷산 색에 가깝게) 안개 속 깊이감이 생긴다.
//   차례로 몇 초씩 사이를 두고 들어오고, 걷는 빠르기와 박자가 서로 달라 맞춰 걷는 행렬처럼 보이지 않는다.
import * as THREE from 'three';

const FLOW = 3; // 먼 산이 흐르는 빠르기(scenery.js의 mountains 층)
const AFTER_HALT = 7; // 신호에 선 풍경 시각에서 몇 초 뒤에 첫 거인이 들어오기 시작하는지(그때 무스는 화면 오른쪽 끝을 지난다)
const DELAY = 40; // 신호가 없는 곡이면 출발하고 몇 초 뒤
// 세 거인. z: 먼 산 무리 안의 깊이(앞산 -340, 뒷산 -440), size: 크기(1이면 키 약 100m), blend: 색(뒷산 색에서 앞산 색 쪽으로 얼마나,
// 클수록 짙다), walk: 오른쪽으로 걷는 빠르기(m/s), stride: 한 걸음 주기(초당), wait: 첫 거인보다 몇 초 늦게 들어오는지,
// stoop: 허리를 앞으로 숙인 정도(라디안), arm: 팔 길이 배율. 모두 곡이 끝나기 전(약 145초)에 오른쪽 밖으로 나간다.
const GIANTS = [
  // 지금까지의 거인: 꼿꼿하게, 키 약 80m(100m는 창 위 끝에 머리가 닿았다). 셋 중 가장 또렷하다.
  { z: -390, size: 0.8, blend: 0.55, walk: 9, stride: 0.22, wait: 0, stoop: 0.04, arm: 1, phase: 0, loud: 0.38 },
  // 뒷산 바로 앞의 먼 거인: 작고 가장 흐리게. 거의 안개와 하나.
  { z: -432, size: 0.55, blend: 0.3, walk: 11, stride: 0.26, wait: 4, stoop: 0.02, arm: 1, phase: 1.7, loud: 0 },
  // 구부정한 거인: 키는 더 크고(약 100m) 등을 말아 고개를 앞으로 내밀었다. 팔이 더 길고 걸음이 느릿하다. 첫 거인보다 조금 멀고 흐리다.
  { z: -408, size: 1.0, blend: 0.44, walk: 9, stride: 0.17, wait: 9, stoop: 0.42, arm: 1.18, phase: 3.1, loud: 0.45 },
];
const THIGH = 25, SHIN = 25; // 다리 길이(m)
const HIP = THIGH + SHIN - 1; // 발이 땅에 살짝 묻히게
const UPPER_ARM = 19, FOREARM = 18;
const LEG_SWING = 0.34, ARM_SWING = 0.55;
const STOOP_SWING = 0.32; // 구부정한 거인은 팔을 덜 휘젓고 늘어뜨린다

const ROUND = new THREE.SphereGeometry(1, 18, 14);
const LIMB = new THREE.CylinderGeometry(1, 0.78, 1, 12).translate(0, -0.5, 0); // 위를 축으로 돈다

// 거인 하나(m, 키 약 100m, 얼굴은 +x). 옆에서 본 사람 모양이 분명하게: 작은 머리, 가는 목, 넓은 가슴, 좁은 허리, 엉덩이, 긴 팔다리.
function body(mat, { stoop, arm: armLen }) {
  const g = new THREE.Group();
  const part = (geo, [x, y, z], [sx, sy, sz], parent = g, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.rotation.z = rz;
    parent.add(m);
    return m;
  };
  const torso = new THREE.Group(); // 엉덩이에서 위. stoop만큼 앞으로 숙인다
  torso.position.y = HIP;
  g.add(torso);
  const chest = new THREE.Group(); // 등을 마는 거인은 가슴 위를 한 번 더 숙인다
  chest.position.y = 14;
  chest.rotation.z = -stoop * 0.6;
  torso.add(chest);
  part(ROUND, [0, 4, 0], [6.5, 8, 7.5], torso); // 엉덩이
  part(ROUND, [0.3, 13, 0], [5, 9, 6], torso); // 좁은 허리
  part(ROUND, [0.6, 11, 0], [6.8, 11, 8], chest); // 가슴
  if (stoop > 0.2) part(ROUND, [-3, 15, 0], [5.5, 6, 7], chest); // 굽은 등
  part(ROUND, [0, 18, 0], [5, 4, 10], chest); // 어깨
  part(LIMB, [1, 26, 0], [2.3, 6, 2.3], chest); // 목
  const head = new THREE.Group();
  head.position.set(1.6, 25, 0);
  head.rotation.z = stoop * 0.9; // 숙인 몸에서 고개는 앞을 본다(앞으로 내민 고개)
  chest.add(head);
  part(ROUND, [0.6, 5.5, 0], [4.6, 6, 4.2], head); // 머리(작게)
  part(ROUND, [3.8, 3, 0], [1.6, 2.6, 2.6], head); // 턱과 얼굴 앞
  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(0, 18, side * 8.5);
    chest.add(arm);
    part(LIMB, [0, 0, 0], [2.6, UPPER_ARM * armLen, 2.6], arm);
    const elbow = new THREE.Group();
    elbow.position.y = -UPPER_ARM * armLen;
    arm.add(elbow);
    part(LIMB, [0, 0, 0], [2.1, FOREARM * armLen, 2.1], elbow);
    part(ROUND, [0.4, -FOREARM * armLen - 2, 0], [2.2, 3.2, 1.5], elbow); // 손
    arms.push({ arm, elbow });
  }
  const legs = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(0, HIP, side * 4);
    g.add(leg);
    part(LIMB, [0, 0, 0], [4.2, THIGH, 4.2], leg);
    const knee = new THREE.Group();
    knee.position.y = -THIGH;
    leg.add(knee);
    part(LIMB, [0, 0, 0], [3, SHIN, 3], knee);
    part(ROUND, [2, -SHIN, 0], [4, 1.6, 2.4], knee); // 발
    legs.push({ leg, knee });
  }
  return { group: g, torso, chest, head, arms, legs };
}

// 거인 발소리(2026-12-10). 사용자: "무스 발자국 소리는 지금대로 좋고 거인 지나갈때는 소리 조금 더 크게 나도 좋을 것 같아"
// 다시(12-11): "소리가 너무 별로다 둘 다 / 좀 더 웅장한 소리를 원했는데 한번만 수정해보고 어려우면 그냥 빼자"
// 웅장하게: 땅을 딛는 둔한 충격 + 아래로 떨어지는 큰 북 같은 몸통 소리(살짝 일그러뜨려 작은 스피커에서도 울림이 들린다)
// + 아주 낮은 울림 + 흙이 부서지며 오래 우르릉. 모두 산골짜기에 퍼지는 긴 울림(잔향)을 지나 먼 곳에서 나는 소리가 된다.
// 소리 크기(loud)는 GIANTS에: 앞쪽 큰 둘만 소리를 내고 가장 먼 거인은 조용하다(셋이 다 울리면 너무 많다).
function noiseBuffer(ctx, sec, curve) {
  const len = Math.floor(ctx.sampleRate * sec);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** curve;
  return buf;
}
// 골짜기 울림: 4초에 걸쳐 잦아드는 잡음을 울림 모양으로 쓴다(높은 소리는 먼저 사라지게 두 겹)
function valley(ctx) {
  const len = Math.floor(ctx.sampleRate * 4);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const k = i / len;
      lp += ((Math.random() * 2 - 1) - lp) * (0.08 + 0.3 * (1 - k)); // 뒤로 갈수록 더 먹먹하게
      d[i] = lp * Math.exp(-k * 5) * (i < ctx.sampleRate * 0.05 ? i / (ctx.sampleRate * 0.05) : 1);
    }
  }
  return new ConvolverNode(ctx, { buffer: ir });
}
const SATURATE = new Float32Array(1024).map((_, i) => Math.tanh(((i / 1023) * 2 - 1) * 2.5));
function rumble(ctx, out, gain, pan) {
  const t = ctx.currentTime;
  const p = new StereoPannerNode(ctx, { pan: Math.max(-1, Math.min(1, pan)) * 0.7 });
  const g = new GainNode(ctx, { gain });
  g.connect(p).connect(out);
  const env = (node, peak, attack, decay) => {
    const e = new GainNode(ctx, { gain: 0.0001 });
    e.gain.exponentialRampToValueAtTime(peak, t + attack);
    e.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    node.connect(e).connect(g);
    return e;
  };
  // 몸통: 큰 북처럼 아래로 떨어지는 음을 살짝 일그러뜨린다
  const body = new OscillatorNode(ctx, { type: 'sine', frequency: 68 });
  body.frequency.exponentialRampToValueAtTime(30, t + 0.9);
  const shaper = new WaveShaperNode(ctx, { curve: SATURATE });
  body.connect(shaper);
  env(shaper, 0.9, 0.025, 1.4);
  body.start(t); body.stop(t + 1.6);
  // 아주 낮은 울림(바닥이 꺼지는 느낌)
  const sub = new OscillatorNode(ctx, { type: 'sine', frequency: 34 });
  sub.frequency.exponentialRampToValueAtTime(24, t + 1.8);
  env(sub, 0.8, 0.06, 2);
  sub.start(t); sub.stop(t + 2.2);
  // 딛는 충격: 짧은 잡음을 걸러 둔하게
  const hit = new AudioBufferSourceNode(ctx, { buffer: noiseBuffer(ctx, 0.25, 3) });
  const hf = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 700 });
  hf.frequency.exponentialRampToValueAtTime(150, t + 0.2);
  hit.connect(hf);
  env(hf, 0.7, 0.01, 0.3);
  hit.start(t);
  // 흙이 부서지며 오래 우르릉
  const crumble = new AudioBufferSourceNode(ctx, { buffer: noiseBuffer(ctx, 2.5, 1.2) });
  env(crumble.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 260, Q: 0.7 })), 0.45, 0.15, 2.3);
  crumble.start(t);
}

export function createGiant(scenery, camera) {
  const { backdrop } = scenery;
  const { mountains } = scenery.sky; // [뒷산, 앞산, 언덕] 재질(시간에 따라 색이 바뀐다)
  const giants = GIANTS.map((o) => {
    const mat = new THREE.MeshBasicMaterial({ color: 0x888888, fog: false });
    const it = { ...o, mat, ...body(mat, o), start: null, done: false };
    it.group.visible = false;
    it.group.position.z = o.z;
    it.group.scale.setScalar(o.size);
    backdrop.add(it.group);
    return it;
  });

  // 화면 가로 자리 ndc에 해당하는 먼 산 무리 안 깊이 z의 x
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  function xAtScreen(ndc, z) {
    a.copy(camera.position);
    b.set(ndc, 0, 0.5).unproject(camera);
    backdrop.worldToLocal(a);
    backdrop.worldToLocal(b);
    return a.x + (b.x - a.x) * ((z - a.z) / (b.z - a.z));
  }

  let first = null; // 이번 판에서 처음 본 동물 시계
  const seen = new THREE.Vector3();
  let ctx = null, out = null; // 발소리(setAudio로 받은 소리 장치). 먼 바깥 소리라 무스보다 더 먹먹하게 걸러 낸다.

  function reset() {
    first = null;
    for (const g of giants) {
      g.group.visible = false;
      g.start = g.ready = null;
      g.done = false;
      g.steps = undefined;
    }
  }

  // 걸음: 다리를 앞뒤로(앞으로 나가는 다리는 무릎을 굽혀 들고), 팔은 반대로 크게 휘젓는다(앞으로 올 때 팔꿈치를 굽힌다).
  // 구부정한 거인은 팔을 덜 휘젓고 앞쪽으로 늘어뜨린다. 디딘 다리가 기울어진 만큼 몸을 낮춰 발이 땅에서 뜨지 않게 한다.
  function stride(g, t) {
    const u = t * g.stride * Math.PI * 2 + g.phase;
    g.legs.forEach(({ leg, knee }, i) => {
      const v = u + i * Math.PI;
      leg.rotation.z = Math.sin(v) * LEG_SWING;
      knee.rotation.z = -Math.max(0, Math.cos(v)) * 0.7;
    });
    const swing = g.stoop > 0.2 ? STOOP_SWING : ARM_SWING;
    g.arms.forEach(({ arm, elbow }, i) => {
      const v = u + (1 - i) * Math.PI; // 같은 쪽 다리와 반대로
      arm.rotation.z = g.stoop * 1.15 + Math.sin(v) * swing; // 숙인 만큼 되돌려 팔이 아래로(조금 앞으로) 늘어지게
      elbow.rotation.z = 0.15 + Math.max(0, Math.sin(v)) * 0.55;
    });
    g.group.position.y = -g.size * (THIGH + SHIN) * (1 - Math.cos(LEG_SWING * Math.sin(u)));
    g.torso.rotation.z = -g.stoop * 0.4 + Math.sin(u * 2) * 0.012;
    g.head.rotation.z = g.stoop * 0.9 + Math.sin(u * 2 + 0.8) * 0.03;
    // 발이 땅에 닿는 순간(앞으로 나간 다리가 가장 앞에 온 때): 한 주기에 두 번
    const n = Math.floor((u - Math.PI / 2) / Math.PI);
    if (g.steps !== undefined && n !== g.steps && ctx && g.loud > 0) {
      g.group.getWorldPosition(seen);
      seen.project(camera);
      if (Math.abs(seen.x) < 1.25) rumble(ctx, out, g.loud, seen.x * 0.8);
    }
    g.steps = n;
  }

  return {
    setAudio(audio) {
      if (ctx === audio || !audio) return;
      ctx = audio;
      // 마른 소리 조금 + 골짜기 울림 많이: 먼 곳에서 크게 울려 퍼지는 소리
      const dest = ctx.master ?? ctx.destination;
      out = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1200 });
      out.connect(new GainNode(ctx, { gain: 0.45 })).connect(dest);
      out.connect(valley(ctx)).connect(new GainNode(ctx, { gain: 1.1 })).connect(dest);
    },
    // time: 풍경 시각, haltAt: 신호에 선 풍경 시각(없으면 null), life: 동물 시계(초), rain: 비 오는 날인지
    update(time, haltAt, life, rain) {
      if (!rain) {
        for (const g of giants) g.group.visible = false;
        return;
      }
      first ??= life;
      // 무스가 먼저: 친숙한 동물이 크기만 커서 생기는 작은 위화감 뒤에 거인이 온다.
      if (haltAt !== null ? time < haltAt + AFTER_HALT : life - first < DELAY) return;
      for (const g of giants) {
        if (g.done) continue;
        // 첫 거인이 들어오기 시작한 때부터 wait초 뒤, 화면 왼쪽 밖(몸 너비만큼 더)에서 걷기 시작한다
        g.ready ??= life + g.wait;
        if (life < g.ready) continue;
        g.start ??= { time, life, x: xAtScreen(-1.15, g.z) - 40 * g.size };
        const t = life - g.start.life;
        g.group.position.x = g.start.x + FLOW * (time - g.start.time) + g.walk * t;
        g.group.visible = true;
        // 오른쪽 화면 밖으로 다 나가면 이 거인은 끝
        g.group.getWorldPosition(seen);
        seen.project(camera);
        if (seen.x > 1.4) {
          g.group.visible = false;
          g.done = true;
          continue;
        }
        // 색: 뒷산과 앞산 사이(하루의 시간에 따라 산 색이 바뀌면 같이 바뀐다)
        g.mat.color.lerpColors(mountains[0].color, mountains[1].color, g.blend);
        stride(g, t);
      }
    },
    hide: reset,
  };
}
