// 차의 속도와 길가의 배치. 풍경과 노트가 같은 값을 쓴다. 거리(depth)는 창에서 바깥쪽(-z)으로 잰다.
export const DRIVE = 7;
export const ROAD = { near: -5, far: 12, lines: [5.4, 8.25, 11.5] }; // lines: 흰 선의 거리

// 전봇대와 전선. 전선은 전봇대 사이에서 처진다(scenery.js의 pole과 같은 모양).
// 전선은 세 가닥(창에 가까운 위, 먼 위, 아래)이다. 화면에서 맨 윗줄로 보이는 창에 가까운 위 가닥은
// 판정선 자리에서 화면 위로 벗어나므로 노트에 쓰지 않고, 아래 두 가닥(먼 위 far, 아래 low)만 쓴다(개선 목록 28번).
export const WIRE = { spacing: 22, depth: 14.2, top: 8.25, sag: 3.6, far: { depth: 15.8 }, low: { depth: 14.5, top: 7.45 } };
export const wireHeight = (u, top = WIRE.top) => top - WIRE.sag * u * (1 - u); // u: 전봇대 사이 0~1

// 가드레일(도로와 들판을 나누는 낮은 가림막). period마다 length만큼 있다.
// 끊긴 곳의 끄는 노트가 높은 전선으로 가서 잘 안 보였기 때문에 끊김 없이 잇는다(length = period, 개선 목록 28번).
export const RAIL = { period: 120, length: 120, depth: 12.9, height: 0.55 };

// 노트가 될 수 있는 것. 길의 것은 실제 길처럼 일정한 간격(spacing)으로 늘어서 있고, 그중 하나가 빛나면 노트다.
// spacing이 없으면 아무 데나 올 수 있다(전선 위의 새, 전선, 가드레일, 들판과 하늘의 것).
// rank: 화면 위쪽(먼 곳, 높은 곳)일수록 작다. 채보의 y로 고를 때 쓴다.
// hold: 꾹 누르고 선을 따라 끄는 노트(슬라이더)
export const ROWS = {
  bird: { name: '전선 위의 새', depth: WIRE.far.depth, rank: 0, ring: 0.6, share: 0.1 },
  wire: { name: '전선', depth: WIRE.far.depth, rank: 0, ring: 0.55, hold: true },
  wireLow: { name: '전선', family: 'wire', depth: WIRE.low.depth, rank: 0.5, ring: 0.55, hold: true },
  // 들판과 하늘의 것(free): 같은 간격으로 늘어서지 않는다. 노트인 물체는 그 노트 자리에만 있고,
  // 나머지는 scenery.js가 불규칙하게 채운다(개선 목록 29번). half: 같은 줄의 다른 노트와 떨어져야 하는 반폭(m).
  cloud: { name: '낮은 구름', depth: 60, height: 15, rank: 0, ring: 2.6, free: true, half: 5, share: 0.06 }, // 구름이 너무 많지 않게 몫을 줄였다
  house: { name: '멀리 있는 집', depth: 45, height: 1.9, rank: 1, ring: 2.0, free: true, half: 3.5, share: 0.06 }, // 집이 게임 내내 보이지 않게 몫을 줄였다(2026-12-04)
  bale: { name: '건초더미', depth: 25, height: 0.7, rank: 1.5, ring: 1.0, free: true, half: 1.4, share: 0.14 },
  // 가로수도 같은 간격으로 늘어서면 음악에 맞춘 것처럼 보여서 들판의 것처럼 불규칙하게 둔다(4-4단계).
  tree: { name: '가로수', depth: 17, height: 2.9, rank: 2, ring: 1.0, free: true, half: 1.6 },
  post: { name: '반사봉', depth: 12.4, height: 0.4, spacing: 7, rank: 3, ring: 0.5 },
  rail: { name: '가드레일', depth: RAIL.depth, height: RAIL.height, rank: 3, ring: 0.55, hold: true },
  dash: { name: '차선 점선', depth: ROAD.lines[1], height: 0.01, spacing: 3.5, rank: 4, ring: 0.6 },
  stud: { name: '도로 표지병', depth: ROAD.lines[0], height: 0.03, spacing: 1.75, rank: 5, ring: 0.42 },
};
export const RANKS = 6; // 채보 y(0~384)를 rank 0~RANKS로 옮긴다. 맨 아래(창 바로 앞 도로의 표지병)는 다른 줄보다 1.5배 몫을 받는다.
export const SHARE = 0.35; // 한 종류가 전체 노트에서 차지할 수 있는 몫(새는 따로)
export const RUN = 3; // 같은 종류가 이어질 수 있는 수

// 판정선: 모든 노트는 화면 가로 위치 LINE(0~1)의 세로선을 지나는 순간에 친다(개선 목록 24번, 4-2단계).
export const LINE = 0.58;
// 줄의 간격(spacing)은 차가 반 박 동안 가는 거리(BEAT_STEP)의 배수다. 줄마다 자리를 조금 밀어 두면
// 반 박의 몇 번째마다 그 줄의 물체 하나가 정확히 판정선을 지난다(줄마다 다른 박에 지나도록 RESIDUE로 어긋나게 둔다).
// 지금 곡은 120 BPM이라 반 박 0.25초 × 차 속도 7 = 1.75m. 빠르기가 다른 곡은 6단계에서 차 속도를 곡에 맞춘다.
export const BEAT_STEP = 1.75;
export const RESIDUE = { stud: 0, dash: 0, post: 2 }; // 몇 번째 반 박에 판정선을 지나는지(간격/1.75로 나눈 나머지). 채보의 누르는 노트는 거의 정박(짝수 반 박)이라 짝수로 둔다.
// 끄는 노트의 점은 판정선 위에 멈춰 있고, 빛나는 전선·가드레일 구간이 그 밑을 지나간다(점의 빠르기 = 차 속도).
