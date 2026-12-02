// 차의 속도와 길가의 배치. 풍경과 노트가 같은 값을 쓴다. 거리(depth)는 창에서 바깥쪽(-z)으로 잰다.
export const DRIVE = 7;
export const ROAD = { near: -5, far: 12, lines: [5.4, 8.25, 11.5] }; // lines: 흰 선의 거리

// 전봇대와 전선. 전선은 전봇대 사이에서 처진다(scenery.js의 pole과 같은 모양).
// 전선은 세 가닥이고, 창에 가까운 두 가닥(위, 아래)을 노트에 쓴다.
export const WIRE = { spacing: 22, depth: 14.2, top: 8.25, sag: 3.6, low: { depth: 14.5, top: 7.45 } };
export const wireHeight = (u, top = WIRE.top) => top - WIRE.sag * u * (1 - u); // u: 전봇대 사이 0~1

// 가드레일은 period마다 length만큼만 있다.
export const RAIL = { period: 120, length: 90, depth: 12.9, height: 0.55 };

// 노트가 될 수 있는 것. 모두 실제 길처럼 일정한 간격(spacing)으로 늘어서 있고, 그중 하나가 빛나면 노트다.
// spacing이 없으면 아무 데나 올 수 있다(전선 위의 새, 전선, 가드레일).
// rank: 화면 위쪽(먼 곳, 높은 곳)일수록 작다. 채보의 y로 고를 때 쓴다.
// hold: 꾹 누르고 선을 따라 끄는 노트(슬라이더)
export const ROWS = {
  bird: { name: '전선 위의 새', depth: WIRE.depth, rank: 0, ring: 0.6, share: 0.1 },
  wire: { name: '전선', depth: WIRE.depth, rank: 0, ring: 0.55, hold: true },
  wireLow: { name: '전선', family: 'wire', depth: WIRE.low.depth, rank: 0.5, ring: 0.55, hold: true },
  bale: { name: '건초더미', depth: 25, height: 0.7, spacing: 10, rank: 1, ring: 1.0 },
  tree: { name: '가로수', depth: 17, height: 2.9, spacing: 8, rank: 2, ring: 1.0 },
  post: { name: '반사봉', depth: 12.4, height: 0.4, spacing: 5, rank: 3, ring: 0.5 },
  rail: { name: '가드레일', depth: RAIL.depth, height: RAIL.height, rank: 3, ring: 0.55, hold: true },
  dash: { name: '차선 점선', depth: ROAD.lines[1], height: 0.01, spacing: 4, rank: 4, ring: 0.6 },
  stud: { name: '도로 표지병', depth: ROAD.lines[0], height: 0.03, spacing: 2.5, rank: 5, ring: 0.42 },
};
export const RANKS = 6; // 채보 y(0~384)를 rank 0~RANKS로 옮긴다. 맨 아래(창 바로 앞 도로의 표지병)는 다른 줄보다 1.5배 몫을 받는다.
export const SHARE = 0.35; // 한 종류가 전체 노트에서 차지할 수 있는 몫(새는 따로)
export const RUN = 3; // 같은 종류가 이어질 수 있는 수

export const HIT = { left: 0.45, right: 0.8 }; // 판정 순간의 화면 가로 위치
export const MIN_VISIBLE = 1.25; // 판정 전에 보이는 시간(초). 모자라면 판정 위치를 오른쪽으로 옮긴다.
// 끄는 점이 빛나는 구간을 따라 움직이는 빠르기(차 속도의 배수). 1이면 점이 화면에서 멈춰 있고,
// 1보다 클수록 왼쪽으로 빨라진다. 2는 너무 빠르다는 플레이 의견으로 1.4로 낮췄다(화면 속도 40%, 개선 목록 22번).
export const HOLD_SPEED = 1.4;
