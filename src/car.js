import * as THREE from 'three';

// 조수석 창틀. 도로와 나란한 평면(z = -D) 위의 창을 풍경과 같은 카메라로 투영한다.
// 그래서 창틀의 위아래 선도 도로처럼 왼쪽 먼 곳으로 모인다. 창의 오른쪽 끝은 화면 밖이다.
// 1단계에서는 자리만 잡고, 설정 버튼은 5단계에서 왼쪽 아래 문 안쪽에 넣는다.
const D = 0.6;
const AREA = { top: 0.035, bottom: 0.085 }; // 화면에서 위쪽과 아래쪽 창틀이 차지하는 넓이
const PILLAR = { bottom: -0.94, top: -0.9 }; // 앞 기둥의 화면 x(-1이 왼쪽 끝)

// 창틀 넓이가 area가 되도록, 소실점을 지나는 선의 왼쪽 끝 높이를 찾는다.
// side: 위쪽 창틀이면 1, 아래쪽이면 -1
function edgeAtLeft(vp, side, area) {
  let lo = vp.y, hi = side;
  for (let k = 0; k < 40; k++) {
    const y = (lo + hi) / 2;
    const slope = (y - vp.y) / (-1 - vp.x);
    let covered = 0;
    for (let i = 0; i < 200; i++) {
      const x = -1 + (i + 0.5) / 100;
      covered += Math.max(0, 1 - side * (vp.y + slope * (x - vp.x))) / 2 / 200;
    }
    if (covered > area) lo = y; else hi = y;
  }
  return (lo + hi) / 2;
}

// 화면 점에서 나간 시선이 도로와 나란한 평면과 만나는 곳
function onPlane(camera, x, y, d) {
  const dir = new THREE.Vector3(x, y, 0.5).unproject(camera).sub(camera.position);
  return dir.multiplyScalar(-d / dir.z).add(camera.position).setZ(camera.position.z - d);
}

export function drawCar(svg, w, h, camera) {
  camera.updateMatrixWorld(true);
  const vp = new THREE.Vector3(-1e6, camera.position.y, 0).project(camera);
  const lineY = (leftY, x) => vp.y + ((leftY - vp.y) * (x - vp.x)) / (-1 - vp.x);
  const topY = edgeAtLeft(vp, 1, AREA.top);
  const bottomY = edgeAtLeft(vp, -1, AREA.bottom);

  const a = onPlane(camera, PILLAR.bottom, lineY(bottomY, PILLAR.bottom), D);
  const b = onPlane(camera, PILLAR.top, lineY(topY, PILLAR.top), D);
  const right = camera.position.x + D * 0.5; // 화면 밖

  const screen = (p) => {
    const q = p.clone().project(camera);
    return [((q.x + 1) / 2) * w, ((1 - q.y) / 2) * h];
  };
  const path = (points) => `M${points.map((p) => screen(p).map((n) => n.toFixed(1)).join(',')).join('L')}Z`;

  // 왼쪽 두 모서리만 둥근 창. grow만큼 넓히고 depth만큼 바깥쪽으로 민다.
  const outline = (grow, depth) => {
    const z = camera.position.z - D - depth;
    const A = new THREE.Vector3(a.x - grow, a.y - grow, z);
    const B = new THREE.Vector3(b.x - grow, b.y + grow, z);
    const R1 = new THREE.Vector3(right, B.y, z);
    const R2 = new THREE.Vector3(right, A.y, z);
    const r = (B.y - A.y) * 0.16;
    const corner = (c, from, to) => {
      const p0 = c.clone().add(from.clone().sub(c).setLength(r));
      const p2 = c.clone().add(to.clone().sub(c).setLength(r));
      return new THREE.QuadraticBezierCurve3(p0, c, p2).getPoints(14);
    };
    return [...corner(A, R2, B), ...corner(B, A, R1), R1, R2];
  };
  // 도로와 나란한 띠: 창 아래에서 drop1~drop2만큼 내려간 곳
  const left = a.x - D * 4;
  const band = (drop1, drop2, x1 = left, x2 = right) => {
    const z = camera.position.z - D;
    return path([[x1, drop1], [x2, drop1], [x2, drop2], [x1, drop2]].map(([x, y]) => new THREE.Vector3(x, a.y - y, z)));
  };

  const height = b.y - a.y;
  const full = `M-9,-9H${w + 9}V${h + 9}H-9Z`;
  const inner = outline(0, 0);
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.innerHTML = `
    <defs><clipPath id="inside"><path clip-rule="evenodd" d="${full}${path(inner)}"/></clipPath></defs>
    <path fill="#241b18" fill-rule="evenodd" d="${full}${path(outline(-height * 0.012, 0))}"/>
    <path fill="#4a3a32" fill-rule="evenodd" d="${full}${path(inner)}"/>
    <g clip-path="url(#inside)">
      <path fill="#6b5143" d="${band(height * 0.1, height * 4)}"/>
      <path fill="#8a6a55" d="${band(height * 0.1, height * 0.115)}"/>
      <path fill="#4a3a32" d="${band(height * 0.17, height * 0.21, a.x + D * 0.08, a.x + D * 0.42)}"/>
    </g>`;
  // 창 유리: 창문을 v(0 닫힘 ~ 1 다 내림)만큼 내렸을 때의 유리 면과 윗변(화면 좌표 경로).
  // 유리도 창과 같은 평면 위에 있어서, 윗변이 창틀처럼 왼쪽 먼 곳으로 모이며 비스듬히 내려간다.
  const glass = (v) => {
    const z = camera.position.z - D;
    const top = b.y - (b.y - a.y) * v;
    const at = (x, y) => new THREE.Vector3(x, y, z);
    return {
      fill: path([at(left, top), at(right, top), at(right, a.y - height), at(left, a.y - height)]),
      edge: `M${screen(at(left, top)).map((n) => n.toFixed(1)).join(',')}L${screen(at(right, top)).map((n) => n.toFixed(1)).join(',')}`,
    };
  };
  return { outline: inner.map(screen), glass };
}
