// 차의 속도와 도로의 배치. 풍경과 노트가 같은 값을 쓴다. 거리는 창에서 바깥쪽(-z)으로 잰다.
export const DRIVE = 7;
export const ROAD = { near: -5, far: 12, lines: [5.4, 8.25, 11.5] }; // lines: 흰 선의 거리

// 노트가 서 있는 네 줄(먼 것부터). until: 이 값보다 작은 채보 y가 이 줄에 온다.
// height: 물체 중심의 높이, ring: 고리의 반지름
export const LANES = [
  { name: '들판', until: 96, depth: 20, height: 2.5, ring: 0.85, kinds: ['lamp'] },
  { name: '길가', until: 192, depth: 13, height: 1.5, ring: 0.65, kinds: ['sign'] },
  { name: '도로 먼 차선', until: 288, depth: 9.9, height: 0.02, ring: 0.6, kinds: ['arrow', 'diamond'] },
  { name: '도로 가까운 차선', until: Infinity, depth: 7, height: 0.02, ring: 0.5, kinds: ['crosswalk', 'bar'] },
];

export const HIT = { left: 0.45, right: 0.8 }; // 판정 순간의 화면 가로 위치
export const MIN_VISIBLE = 1.25; // 판정 전에 보이는 시간(초). 모자라면 판정 위치를 오른쪽으로 옮긴다.
