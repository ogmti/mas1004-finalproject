// 하늘을 한 번 가로지르는 것(2026-12-10): 맑은 날에는 새 떼, 비 오는 날에는 같은 자리에 용.
// 사용자: "이후에 새 떼도 한번 정도만 날아가게 하고" / "산 너머에 거인 지나다니게하고 하늘에 용 날아다니게하는"
// 사용자: "맑은 날에 나오는 새도 추가해야 될 것 같은데 이건 몇번에서 같이 하면 좋을까?" → 용과 같은 단계에서, 같은 움직임으로.
// 둘 다 한 판에 한 번, 화면 오른쪽 밖에서 들어와 왼쪽 밖으로 날아가면 끝(풍경이 흐르는 쪽과 반대라 눈에 띈다).
// 먼 산 무리(backdrop, 화면과 나란한 면) 안에 두어 먼 곳이 한곳으로 모이지 않고 화면을 곧게 가로지른다.
// 노트(구름 줄 포함)보다 훨씬 멀어서 노트를 가리지 않는다.
import * as THREE from 'three';

const FLOW = 3; // 먼 산 무리가 흐르는 빠르기(scenery.js)

// 새 떼: 맑은 날, 출발하고 BIRD_AT초 뒤. 창에서 약 200m, 화면 위쪽.
const BIRDS = { z: -200, ndcY: 0.62, speed: 13, at: 38, count: 11 };
// 용: 비 오는 날 두 번. 사용자: "초반에 구름 속에 잠깐 비치고 마지막에 다시 등장하는게 좋은 것 같아"
// glimpse: 출발 at초 뒤, 하늘 높이 희미하게. 화면 오른쪽 위 구름 틈(gap, 화면 가로 비율)에서만 보이고 틈 밖은 구름에 가린 듯 사라진다.
// finale: 곡의 마지막. 신호에 선 풍경 시각에서 after초 뒤(신호가 없으면 출발 delay초 뒤), 몸 전체가 하늘을 가로지른다.
const DRAGON = {
  z: -360,
  glimpse: { at: 30, ndcY: 0.7, speed: 40, opacity: 0.6, dark: 0.85, gap: [0.6, 0.9] },
  finale: { after: 30, delay: 114, ndcY: 0.5, speed: 32, opacity: 1, dark: 0.72 }, // dark: 앞산 색에 곱한다(곡 끝으로 갈수록 하늘이 어두워져 앞산 색과 거의 같아진다)
};

const ROUND = new THREE.SphereGeometry(1, 12, 8);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CONE = new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0); // 밑동이 원점, 끝이 +y

// 새 한 마리(m, 날개 너비 약 1.8m, 머리는 -x). 몸통과 날개 두 장. 날개는 몸통 쪽을 축으로 위아래로 친다.
function bird(mat) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(ROUND, mat);
  body.scale.set(0.32, 0.1, 0.1);
  g.add(body);
  const head = new THREE.Mesh(ROUND, mat);
  head.position.set(-0.3, 0.03, 0);
  head.scale.setScalar(0.07);
  g.add(head);
  const wings = [];
  for (const side of [-1, 1]) {
    const w = new THREE.Group();
    w.position.z = side * 0.05;
    const blade = new THREE.Mesh(BOX, mat);
    blade.scale.set(0.24, 0.02, 0.85);
    blade.position.z = side * 0.42;
    w.add(blade);
    g.add(w);
    wings.push({ w, side });
  }
  // 바로 옆에서 보면 날개가 세로 막대처럼 보여서, 조금 비스듬히 날아오는 쪽으로 돌리고 아래에서 올려다보듯 기울인다(날개가 V자로 보인다)
  g.rotation.set(0.35, 0.85, 0, 'YXZ');
  return { group: g, wings };
}

// 동양 용(m, 몸길이 약 LEN, 머리는 -x). 사용자: "내가 상상한건 서양 용 말고 동양 용이엇는데"
// 날개 없이 이어진 긴 몸이 머리에서 꼬리로 S자 물결을 치며 헤엄치듯 난다.
// 멀리서 벌레처럼 보이지 않게: 다리는 짧고 몸에 붙이고, 머리(뿔, 갈기, 수염)를 크게 해 머리가 먼저 읽히게 한다.
const LEN = 230, RINGS = 90, SIDES = 10;
const WAVE = { amp: 13, len: 150, speed: 1.3 }; // 물결 높이(m), 한 물결 길이(m), 물결 속도(rad/s)
function radiusAt(u) {
  const neck = 0.45 + 0.55 * Math.min(1, u / 0.1); // 머리 뒤 목은 조금 가늘게
  return 6.2 * neck * Math.pow(1 - u, 0.85) + 0.35;
}
function dragon(mat) {
  const g = new THREE.Group();
  // 몸: 하나로 이어진 관. 꼭짓점은 매 프레임 등뼈를 따라 다시 놓는다.
  const pos = new Float32Array((RINGS + 1) * SIDES * 3);
  const index = [];
  for (let r = 0; r < RINGS; r++) for (let k = 0; k < SIDES; k++) {
    const a = r * SIDES + k, b = r * SIDES + (k + 1) % SIDES, c = a + SIDES, d = b + SIDES;
    index.push(a, c, b, b, c, d);
  }
  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  bodyGeo.setIndex(index);
  const body = new THREE.Mesh(bodyGeo, mat);
  body.frustumCulled = false;
  g.add(body);

  // 머리: 앞이 -x. 두개골, 긴 주둥이, 살짝 벌린 아래턱, 가지 친 뿔 두 개, 뒤로 날리는 갈기
  const head = new THREE.Group();
  head.scale.setScalar(1.2); // 머리가 먼저 읽히게 조금 크게
  g.add(head);
  const part = (geo, [x, y, z], [sx, sy, sz], rz = 0, parent = head) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.z = rz;
    parent.add(m);
    return m;
  };
  part(ROUND, [0, 0.6, 0], [7, 4.2, 4.4]);
  part(ROUND, [-9, -0.2, 0], [7.5, 2.6, 3]);        // 주둥이
  part(ROUND, [-15.5, 0.3, 0], [2, 1.8, 2.2]);       // 코끝
  part(ROUND, [-8, -3, 0], [6.5, 1.1, 2.3], -0.18); // 아래턱
  for (const side of [-1, 1]) {
    // 뿔: 뒤로 길게 뻗고 중간에 위로 가지 하나
    const horn = new THREE.Group();
    horn.position.set(2, 3.6, side * 1.8);
    horn.rotation.set(side * 0.15, 0, -0.5);
    head.add(horn);
    part(BOX, [7, 0, 0], [14, 1.1, 1.1], 0, horn);
    part(BOX, [6, 2.4, 0], [5.5, 0.8, 0.8], 1.0, horn);
    part(BOX, [12, 1.8, 0], [4.5, 0.7, 0.7], 0.8, horn);
  }
  // 갈기: 머리 뒤에서 뒤로 날리는 납작한 깃털 몇 장
  const mane = [];
  for (let k = 0; k < 7; k++) {
    const m = part(CONE, [6 + k * 1.6, 2 - k * 0.5, (k % 2 ? 1 : -1) * 1.2], [1.4, 9 - k * 0.6, 0.5], -1.2 - k * 0.06);
    mane.push({ m, k });
  }
  // 수염: 주둥이 옆에서 뒤로 길게 늘어진 두 가닥(작은 마디를 이어 붙인다)
  const whiskers = [];
  for (const side of [-1, 1]) for (let k = 0; k < 9; k++) {
    whiskers.push({ m: part(BOX, [0, 0, 0], [3, 0.45, 0.45]), k, side });
  }

  // 등 갈기 가시: 몸을 따라 뒤로 눕은 짧은 가시
  const spikes = [];
  for (let k = 0; k < 26; k++) {
    const u = 0.06 + k * 0.034;
    const m = new THREE.Mesh(CONE, mat);
    const h = 3.4 * (1 - u) + 0.8;
    m.scale.set(1.1, h, 0.4);
    g.add(m);
    spikes.push({ m, u, h });
  }
  // 다리: 앞뒤 두 쌍. 짧고 굵게, 몸 아래로 접어 뒤로 젖힌다(길면 벌레처럼 보인다). 끝에 발톱 셋.
  const legs = [];
  for (const u of [0.17, 0.5]) for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    g.add(leg);
    part(BOX, [0, -3, 0], [1.8, 6, 1.8], 0, leg);
    const shin = new THREE.Group();
    shin.position.y = -5.6;
    leg.add(shin);
    part(BOX, [0, -2.4, 0], [1.4, 5, 1.4], 0, shin);
    for (let c = -1; c <= 1; c++) part(CONE, [-1.2, -5.2, c * 0.8], [0.5, 2.2, 0.5], 1.9, shin);
    legs.push({ leg, shin, u, side });
  }
  // 꼬리 끝 술: 부채처럼 퍼진 잎 세 장
  const tail = new THREE.Group();
  g.add(tail);
  for (let c = -1; c <= 1; c++) part(CONE, [4, c * 1.4, 0], [1.6, 9, 0.4], -Math.PI / 2 + c * 0.35, tail);

  return { group: g, body, pos, head, mane, whiskers, spikes, legs, tail };
}

// 몸길이 위치 s(m)의 등뼈 점과 진행 방향 각도. 물결은 머리에서 꼬리로 흐른다.
const K = (Math.PI * 2) / WAVE.len;
function spine(s, t, out) {
  const env = 0.55 + 0.45 * Math.min(1, s / 40); // 머리 쪽은 물결을 조금 덜 타서 머리가 흔들리지 않게
  out.x = s;
  out.y = Math.sin(K * s - t * WAVE.speed) * WAVE.amp * env;
  out.z = Math.cos(K * s * 0.7 - t * WAVE.speed * 0.8) * 5; // 앞뒤로도 조금 휘어 입체감
  return out;
}

export function createFlyers(scenery, camera) {
  const { backdrop } = scenery;
  const { mountains } = scenery.sky;

  const birdMat = new THREE.MeshBasicMaterial({ color: 0x3a302c, fog: false, side: THREE.DoubleSide });
  const flock = new THREE.Group();
  const birds = [];
  // 느슨한 V자: 앞의 한 마리 뒤로 양쪽에 비스듬히, 자리를 조금씩 흐트러뜨린다
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < BIRDS.count; i++) {
    const b = bird(birdMat);
    const rank = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
    b.group.position.set(rank * 3.2 + rnd() * 1.5, side * rank * 1.4 + rnd() * 1.2, rnd() * 6 - 3);
    b.group.scale.setScalar(1.6 + rnd() * 0.4);
    b.baseY = b.group.position.y;
    b.phase = rnd() * 6;
    b.rate = 2.6 + rnd() * 0.8; // 초당 날갯짓
    flock.add(b.group);
    birds.push(b);
  }
  flock.visible = false;
  flock.position.z = BIRDS.z;
  backdrop.add(flock);

  // 용 재질: 희미하게 비칠 때 몸이 겹친 곳이 더 진해지지 않도록, 먼저 깊이만 그리고(앞면만 남김) 그 위에 색을 한 번만 덮는다.
  // 구름 틈: 화면 가로 위치(gap)를 벗어난 부분은 부드럽게 투명해진다.
  const gapU = { gapA: { value: -2 }, gapB: { value: 2 } };
  const dragonMat = new THREE.MeshBasicMaterial({ color: 0x888888, fog: false, transparent: true, depthWrite: false });
  dragonMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, gapU);
    sh.vertexShader = 'varying float vNdcX;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvNdcX = gl_Position.x / gl_Position.w;');
    sh.fragmentShader = 'uniform float gapA, gapB; varying float vNdcX;\n' + sh.fragmentShader.replace('#include <opaque_fragment>',
      '#include <opaque_fragment>\ngl_FragColor.a *= smoothstep(gapA, gapA + 0.12, vNdcX) * (1.0 - smoothstep(gapB - 0.12, gapB, vNdcX));');
  };
  const depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, fog: false });
  const drake = dragon(dragonMat);
  const meshes = [];
  drake.group.traverse((o) => { if (o.isMesh) meshes.push(o); }); // 돌면서 붙이면 끝없이 돈다
  meshes.forEach((o) => {
    o.renderOrder = 6;
    const d = new THREE.Mesh(o.geometry, depthMat);
    d.renderOrder = 5;
    d.frustumCulled = o.frustumCulled;
    o.add(d);
  });
  drake.group.visible = false;
  drake.group.position.z = DRAGON.z;
  drake.group.rotation.x = 0.12;
  backdrop.add(drake.group);

  // 용의 자세(t: 날기 시작하고 지난 초)
  const sp = new THREE.Vector3(), sq = new THREE.Vector3();
  const angleAt = (s0, t) => {
    spine(s0 - 0.5, t, sp); spine(s0 + 0.5, t, sq);
    return Math.atan2(sq.y - sp.y, sq.x - sp.x);
  };
  function pose(t) {
    const { pos } = drake;
    for (let r = 0; r <= RINGS; r++) {
      const s0 = (r / RINGS) * LEN;
      spine(s0, t, sp);
      const ang = angleAt(s0, t), nx = -Math.sin(ang), ny = Math.cos(ang);
      const rad = radiusAt(r / RINGS);
      for (let k = 0; k < SIDES; k++) {
        const th = (k / SIDES) * Math.PI * 2, c = Math.cos(th) * rad, z = Math.sin(th) * rad;
        const o = (r * SIDES + k) * 3;
        pos[o] = sp.x + nx * c; pos[o + 1] = sp.y + ny * c * 0.9; pos[o + 2] = sp.z + z;
      }
    }
    drake.body.geometry.attributes.position.needsUpdate = true;
    // 머리: 목 끝에 붙어 진행 방향을 바라본다(물결보다 덜 끄덕인다)
    spine(0, t, sp);
    drake.head.position.set(sp.x - 3, sp.y, sp.z);
    drake.head.rotation.z = angleAt(0, t) * 0.6;
    for (const { m, k } of drake.mane) m.rotation.x = Math.sin(t * 2 - k * 0.6) * 0.15;
    for (const { m, k, side } of drake.whiskers) {
      // 주둥이 옆(-14)에서 뒤로 늘어지며 끝으로 갈수록 크게 나부낀다
      const x = -13 + k * 2.6;
      m.position.set(x, -1.6 - k * 0.55 + Math.sin(t * 2.4 - k * 0.7) * k * 0.35, side * 2.4);
      m.rotation.z = -0.2 + Math.cos(t * 2.4 - k * 0.7) * 0.25;
    }
    for (const { m, u } of drake.spikes) {
      const s0 = u * LEN, ang = angleAt(s0, t);
      spine(s0, t, sp);
      const rad = radiusAt(u) * 0.9;
      m.position.set(sp.x - Math.sin(ang) * rad, sp.y + Math.cos(ang) * rad * 0.9, sp.z);
      m.rotation.z = ang - 0.9; // 등에서 꼬리 쪽으로 눕는다
    }
    for (const { leg, shin, u, side } of drake.legs) {
      const s0 = u * LEN, ang = angleAt(s0, t);
      spine(s0, t, sp);
      const rad = radiusAt(u) * 0.6;
      leg.position.set(sp.x + Math.sin(ang) * rad, sp.y - Math.cos(ang) * rad, sp.z + side * 2.5);
      // 헤엄치듯 천천히 젓되, 몸 뒤쪽으로 접혀 있다
      const sw = Math.sin(t * 1.6 + u * 6 + (side > 0 ? 0 : 1.2));
      leg.rotation.z = ang - 0.7 + sw * 0.35;
      shin.rotation.z = 0.9 + sw * 0.25;
    }
    spine(LEN, t, sp);
    drake.tail.position.copy(sp);
    drake.tail.rotation.z = angleAt(LEN - 1, t) + Math.sin(t * 2) * 0.2;
  }

  // 화면 자리 (ndcX, ndcY)에 해당하는 먼 산 무리 안 깊이 z의 점
  const a = new THREE.Vector3(), b = new THREE.Vector3(), out = new THREE.Vector3();
  function atScreen(ndcX, ndcY, z) {
    a.copy(camera.position);
    b.set(ndcX, ndcY, 0.5).unproject(camera);
    backdrop.worldToLocal(a);
    backdrop.worldToLocal(b);
    return out.copy(a).lerp(b, (z - a.z) / (b.z - a.z));
  }

  const seen = new THREE.Vector3();
  let first = null;
  const trips = { birds: null, glimpse: null, dragon: null }; // { time, life, x, y } 또는 'done'
  function reset() {
    first = null;
    trips.birds = trips.glimpse = trips.dragon = null;
    flock.visible = drake.group.visible = false;
  }

  // 오른쪽 밖에서 왼쪽 밖으로. 다 지나가면 'done'.
  function fly(key, obj, z, ndcY, speed, time, life, width, lead = width) { // lead: 들어올 때 화면 밖에서 시작하는 거리(m)
    if (trips[key] === 'done') return false;
    if (!trips[key]) {
      const p = atScreen(1.15, ndcY, z);
      trips[key] = { time, life, x: p.x + lead, y: p.y };
    }
    const tr = trips[key];
    obj.position.x = tr.x + FLOW * (time - tr.time) - speed * (life - tr.life);
    obj.position.y = tr.y;
    obj.visible = true;
    // 오른쪽 끝(꼬리)까지 왼쪽 밖으로 나가면 끝
    seen.set(obj.position.x + width, obj.position.y, z);
    backdrop.localToWorld(seen).project(camera);
    if (seen.x < -1.2) {
      obj.visible = false;
      trips[key] = 'done';
      return false;
    }
    return true;
  }

  return {
    // time: 풍경 시각, haltAt: 신호에 선 풍경 시각(없으면 null), life: 동물 시계(초), rain: 비 오는 날인지
    update(time, haltAt, life, rain) {
      first ??= life;
      if (!rain) {
        drake.group.visible = false;
        if (life - first < BIRDS.at || !fly('birds', flock, BIRDS.z, BIRDS.ndcY, BIRDS.speed, time, life, 40)) return;
        const t = life - trips.birds.life;
        for (const bd of birds) {
          // 날갯짓하다가 가끔 날개를 편 채 미끄러진다
          const u = t * bd.rate * Math.PI * 2 + bd.phase;
          const glide = Math.sin(t * 0.5 + bd.phase) > 0.55;
          const flap = glide ? -0.25 : -0.2 + Math.sin(u) * 0.6; // 펼친 날개가 살짝 위로(V자)
          for (const { w, side } of bd.wings) w.rotation.x = side * flap;
          bd.group.position.y = bd.baseY + Math.sin(u) * 0.15; // 날갯짓에 맞춰 조금 오르내린다
        }
        return;
      }
      flock.visible = false;
      const F = DRAGON.finale;
      const finaleDue = haltAt !== null ? time >= haltAt + F.after : life - first >= F.delay;
      // 초반: 구름 틈으로 잠깐 비친다(한 번). 마지막 등장 때가 되면 건너뛴다.
      if (finaleDue && trips.glimpse !== 'done') trips.glimpse = 'done';
      if (trips.glimpse !== 'done') {
        const G = DRAGON.glimpse;
        if (life - first < G.at) return;
        if (!fly('glimpse', drake.group, DRAGON.z, G.ndcY, G.speed, time, life, LEN, 25)) return;
        const t = life - trips.glimpse.life;
        gapU.gapA.value = G.gap[0] * 2 - 1; // 화면 가로 비율 → ndc
        gapU.gapB.value = G.gap[1] * 2 - 1;
        dragonMat.opacity = G.opacity;
        dragonMat.color.copy(mountains[1].color).multiplyScalar(G.dark);
        pose(t);
        // 꼬리까지 틈을 지나 왼쪽으로 가면 끝(틈 밖은 어차피 안 보인다)
        seen.set(drake.group.position.x + LEN, drake.group.position.y, DRAGON.z);
        backdrop.localToWorld(seen).project(camera);
        if (seen.x < gapU.gapA.value - 0.1) { trips.glimpse = 'done'; drake.group.visible = false; }
        return;
      }
      // 곡의 마지막: 몸 전체가 하늘을 가로지른다(한 번)
      if (!finaleDue) return;
      if (!fly('dragon', drake.group, DRAGON.z, F.ndcY, F.speed, time, life, LEN, 25)) return;
      gapU.gapA.value = -3; gapU.gapB.value = 3;
      dragonMat.opacity = F.opacity;
      dragonMat.color.copy(mountains[1].color).multiplyScalar(F.dark);
      pose(life - trips.dragon.life);
    },
    hide: reset,
  };
}
