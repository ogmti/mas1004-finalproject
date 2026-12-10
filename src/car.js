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

// 크기 bw×bh인 요소의 네 모서리(왼위, 오위, 오아래, 왼아래)를 사각형 q로 옮기는 CSS matrix3d
function homography(q, bw, bh) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3;
  const m = [a / bw, d / bw, 0, g / bw, b / bh, e / bh, 0, k / bh, 0, 0, 1, 0, x0, y0, 0, 1];
  return `matrix3d(${m.map((n) => +n.toFixed(6)).join(',')})`;
}

// 차 내부 질감(6-1단계 4번): 작은 무늬 조각을 한 번만 만들어 SVG 무늬(pattern)로 깐다.
// 필터(feTurbulence)는 파형이 바뀌는 매 프레임 다시 그려져 무거워서 쓰지 않는다.
const tiles = {};
function tile(kind) {
  if (tiles[kind]) return tiles[kind];
  const n = 96, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d'), img = g.createImageData(n, n);
  let seed = kind === 'cloth' ? 7 : 13;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let v;
      if (kind === 'cloth') {
        // 천: 가로세로로 엮인 결 + 잔 얼룩
        const weave = ((x % 3 === 0) !== (y % 3 === 0)) ? 1 : 0;
        v = 0.5 + (weave - 0.5) * 0.35 + (rand() - 0.5) * 0.5;
      } else {
        // 가죽: 잔 알갱이(오톨도톨한 결)
        v = 0.5 + (rand() - 0.5) * 0.7;
      }
      const i = (y * n + x) * 4, l = v > 0.5 ? 255 : 0;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = l;
      img.data[i + 3] = Math.abs(v - 0.5) * 2 * 255;
    }
  }
  g.putImageData(img, 0, 0);
  return (tiles[kind] = c.toDataURL());
}

export function drawCar(svg, w, h, camera, wave = null) {
  camera.updateMatrixWorld(true);
  const vp = new THREE.Vector3(-1e6, camera.position.y, 0).project(camera);
  const lineY = (leftY, x) => vp.y + ((leftY - vp.y) * (x - vp.x)) / (-1 - vp.x);
  const topY = edgeAtLeft(vp, 1, AREA.top);
  // 낮은 화면(휴대폰 가로, 넓고 낮은 창)은 같은 넓이 비율이면 창 아래 문이 너무 얇아 조작부가 들어갈 자리가 없다.
  // 문의 평균 높이가 60px 이상 되도록 아래 창틀 비율을 늘린다(높이 700px 넘는 보통 화면은 그대로).
  const bottomY = edgeAtLeft(vp, -1, Math.max(AREA.bottom, 60 / h));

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
  // 선(닫지 않은 경로): 문 띠의 바느질 자국
  const line = (drop, x1 = left, x2 = right) => {
    const z = camera.position.z - D;
    return `M${[x1, x2].map((x) => screen(new THREE.Vector3(x, a.y - drop, z)).map((n) => n.toFixed(1)).join(',')).join('L')}`;
  };
  // 창틀 안쪽 그림자: 창 가장자리에서 바깥으로 갈수록 옅어지는 고리 몇 겹(창 쪽이 가장 어둡다)
  const shade = [0.015, 0.035, 0.06].map((g, i) => `<path fill="#000" opacity="${[0.14, 0.09, 0.05][i]}" fill-rule="evenodd" d="${path(outline(g * height, 0))}${path(inner)}"/>`).join('');
  const sill = height * 0.1;
  svg.innerHTML = `
    <defs><clipPath id="inside"><path clip-rule="evenodd" d="${full}${path(inner)}"/></clipPath>
      <pattern id="cloth" patternUnits="userSpaceOnUse" width="96" height="96"><image href="${tile('cloth')}" width="96" height="96"/></pattern>
      <pattern id="leather" patternUnits="userSpaceOnUse" width="96" height="96"><image href="${tile('leather')}" width="96" height="96"/></pattern>
      <linearGradient id="door-light" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffd9a8" stop-opacity="0.16"/><stop offset="0.35" stop-color="#ffd9a8" stop-opacity="0"/>
        <stop offset="1" stop-color="#000" stop-opacity="0.22"/></linearGradient></defs>
    <path fill="#241b18" fill-rule="evenodd" d="${full}${path(outline(-height * 0.012, 0))}"/>
    <path fill="#4a3a32" fill-rule="evenodd" d="${full}${path(inner)}"/>
    <path fill="url(#cloth)" opacity="0.09" fill-rule="evenodd" d="${full}${path(inner)}"/>
    <g clip-path="url(#inside)">
      <path fill="#6b5143" d="${band(sill, height * 4)}"/>
      <path fill="url(#leather)" opacity="0.1" d="${band(sill, height * 4)}"/>
      <path fill="url(#door-light)" d="${band(sill, height * 4)}"/>
      <path fill="#8a6a55" d="${band(sill, sill + height * 0.015)}"/>
      <path fill="#ffe2b8" opacity="0.18" d="${band(sill, sill + height * 0.004)}"/>
      <path fill="none" stroke="#3a2b24" stroke-opacity="0.55" stroke-width="1.2" stroke-dasharray="5 4" d="${line(sill + height * 0.032)}"/>
      ${shade}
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
  // 문 안쪽 손잡이 홈(설정 단추, 6-1단계 5번): 예전 어두운 띠 자리에, 창틀과 같은 평면 위의 직사각형으로 둔다.
  // 같은 카메라로 투영한 네 모서리와, 요소(가운데 크기 bw×bh)를 그 사다리꼴로 옮기는 CSS matrix3d를 돌려준다.
  const panel = () => {
    const z = camera.position.z - D;
    // 창틀 아래 밝은 띠(height * 0.115)부터 화면 아래 끝까지 남은 높이 안에 들어가게 놓는다. 넓은 화면은 그 높이가 얇고,
    // 창 앞쪽(왼쪽)은 멀어서 작게 보이므로, 누르기 좋은 크기가 될 때까지 문을 따라 가까운 쪽(오른쪽)으로 옮긴다.
    const yAt = (x, y) => screen(new THREE.Vector3(x, y, z))[1];
    const MIN = 40, MAX = 50;
    let q, bw, bh, rect, best = null;
    for (let x1 = a.x - D * 0.06; x1 < a.x + D * 4; x1 += D * 0.02) {
      const x2 = x1 + D * 0.5;
      const frame = a.y - height * 0.115;
      const room = h - 6 - Math.max(yAt(x1, frame), yAt(x2, frame)); // 띠 아래 남은 화면 높이(px)
      const want = Math.min(MAX, room * 0.78);
      // 화면 px를 평면 높이로: 가운데 근처에서 1m 내려갈 때의 px
      const per = yAt(x1, frame - 1) - yAt(x1, frame);
      const y1 = frame - (room - want) * 0.35 / per, y2 = y1 - want / per;
      q = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]].map(([x, y]) => screen(new THREE.Vector3(x, y, z)));
      bw = (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / 2;
      bh = (Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]) + Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1])) / 2;
      rect = { x1, x2, y1, y2 };
      const inside = q.every(([x, y]) => x >= 2 && y <= h - 2);
      // 사용자: 버튼은 왼쪽 끝에. 크기를 맞추려고 오른쪽으로 옮기지 않고, 화면 밖으로 나갈 때만 옮긴다.
      if (inside) { best = null; break; }
      // 문이 아주 얇은 화면(휴대폰 가로 등): 화면 안에 다 들어가는 자리 중 가장 큰 곳
      if (inside && (!best || bh > best.bh)) best = { q, bw, bh, rect };
    }
    if (best) ({ q, bw, bh, rect } = best);
    // 사용자: "아까 전이랑 크기 간격은 유지하고 위치만 옮겨". 왼쪽 끝은 멀어서 작고 납작하게 보이므로,
    // 판의 길이를 늘려 가로:세로를 예전 단추(약 124×46)와 같게 하고, 기울기는 그대로 둔 채 화면에서 같은 비율로 키운다.
    const W = 124, H = 46;
    const at = (x1, x2) => [[x1, rect.y1], [x2, rect.y1], [x2, rect.y2], [x1, rect.y2]].map(([x, y]) => screen(new THREE.Vector3(x, y, z)));
    const size = (qq) => [(Math.hypot(qq[1][0] - qq[0][0], qq[1][1] - qq[0][1]) + Math.hypot(qq[2][0] - qq[3][0], qq[2][1] - qq[3][1])) / 2,
      (Math.hypot(qq[3][0] - qq[0][0], qq[3][1] - qq[0][1]) + Math.hypot(qq[2][0] - qq[1][0], qq[2][1] - qq[1][1])) / 2];
    for (let k = 0; k < 4; k++) {
      const [sw, sh] = size(q);
      rect.x2 = rect.x1 + (rect.x2 - rect.x1) * (W / H) / (sw / sh);
      q = at(rect.x1, rect.x2);
    }
    [bw, bh] = size(q);
    const scale = H / bh;
    const cx = q.reduce((n, p) => n + p[0], 0) / 4, cy = q.reduce((n, p) => n + p[1], 0) / 4;
    let S = ([x, y]) => [cx + (x - cx) * scale, cy + (y - cy) * scale];
    let qs = q.map(S);
    // 화면 밖으로 나가지 않게 민다
    const dx = Math.max(0, 8 - Math.min(...qs.map((p) => p[0]))), dy = Math.min(0, h - 8 - Math.max(...qs.map((p) => p[1])));
    const S0 = S;
    S = (pt) => { const [x, y] = S0(pt); return [x + dx, y + dy]; };
    qs = q.map(S);
    [bw, bh] = size(qs);
    return { bw, bh, rect, S, q: qs, transform: homography(qs, bw, bh) };
  };
  const gear = panel();
  let wavePlayed = () => {};
  const z = camera.position.z - D;
  // 창문 스위치(6-1단계, 사용자: "창문 스위치를 실제로 쓰고"): 설정 단추 바로 옆(가까운 쪽)에 같은 평면, 같은 비율로 키운 자리.
  // 누를 수 있는 요소(#winsw)라 설정 단추처럼 CSS matrix3d로 붙인다.
  {
    const { x2, y1, y2 } = gear.rect;
    const p1 = x2 + D * 0.04, p2 = p1 + (x2 - gear.rect.x1) * 0.42;
    const q = [[p1, y1], [p2, y1], [p2, y2], [p1, y2]].map(([x, y]) => gear.S(screen(new THREE.Vector3(x, y, z))));
    const bw = (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / 2;
    const bh = (Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]) + Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1])) / 2;
    gear.win = { bw, bh, transform: homography(q, bw, bh) };
    // 주행거리계(점수): 사용자가 표시한 자리 = 창 바로 아래의 어두운 창턱 띠 안(창 아래 끝 ~ 가죽 띠 사이).
    // 사용자: "주행거리계가 왜 아래에 가잇어 표시한 부분에 해줘". 왼쪽 끝은 창문 스위치 오른쪽.
    // 사용자: "숫자를 눕혀서 저 부분에 직접 텍스트로 숫자를 쓰는 것처럼" → 판(상자) 없이 창턱 띠 면에 글자를 새긴다.
    // 띠의 위아래 선(화면에서 곧은 선)을 그대로 네 모서리로 써서, 글자가 띠와 같은 기울기로 눕는다.
    const band = (drop) => {
      const u1 = screen(new THREE.Vector3(a.x, a.y - drop, z)), u2 = screen(new THREE.Vector3(a.x + D, a.y - drop, z));
      return (x) => u1[1] + ((u2[1] - u1[1]) * (x - u1[0])) / (u2[0] - u1[0]);
    };
    const topY = band(height * 0.018), botY = band(height * 0.082);
    const left = q[1][0] + 16;
    const tall = botY(left) - topY(left);
    const right = left + tall * 4.4; // 다섯 자리와 km가 들어가는 길이
    const rq = [[left, topY(left)], [right, topY(right)], [right, botY(right)], [left, botY(left)]];
    const ow = (Math.hypot(rq[1][0] - rq[0][0], rq[1][1] - rq[0][1]) + Math.hypot(rq[2][0] - rq[3][0], rq[2][1] - rq[3][1])) / 2;
    const oh = (Math.hypot(rq[3][0] - rq[0][0], rq[3][1] - rq[0][1]) + Math.hypot(rq[2][0] - rq[1][0], rq[2][1] - rq[1][1])) / 2;
    gear.odo = { bw: ow, bh: oh, transform: homography(rq, ow, oh) };

    // 조작부가 화면 밖으로 나가지 않게 한다(2026-12-10, 사용자: "나머지는 다 비율에 따라 조작부가 화면에 들어오게 조정해야 할 것 같아").
    // 설정 단추와 창문 스위치: 창 쪽(위)으로 밀면 유리를 가리므로, 왼쪽 위 모서리를 둔 채 문 안에 들어오게 줄인다(최소 0.6배).
    // 그래도 넘치면 그때만 민다. 주행거리계는 창턱 띠에 붙어 있어 따로, 넘칠 때만 민다.
    const M = 6;
    const box = (qs) => { const xs = qs.flat().map((p) => p[0]), ys = qs.flat().map((p) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
    const fit = (qs, shrink) => {
      const [gx0, gy0, gx1, gy1] = box(qs);
      const k = shrink ? Math.max(0.6, Math.min(1, (h - M - gy0) / (gy1 - gy0), (w - M - gx0) / (gx1 - gx0))) : 1;
      const ex1 = gx0 + (gx1 - gx0) * k, ey1 = gy0 + (gy1 - gy0) * k;
      const tx = Math.max(0, M - gx0) + Math.min(0, w - M - ex1), ty = Math.max(0, M - gy0) + Math.min(0, h - M - ey1);
      if (k === 1 && !tx && !ty) return null;
      return ([x, y]) => [gx0 + (x - gx0) * k + tx, gy0 + (y - gy0) * k + ty];
    };
    const put = (qq, move) => {
      const m = qq.map(move);
      const bw = (Math.hypot(m[1][0] - m[0][0], m[1][1] - m[0][1]) + Math.hypot(m[2][0] - m[3][0], m[2][1] - m[3][1])) / 2;
      const bh = (Math.hypot(m[3][0] - m[0][0], m[3][1] - m[0][1]) + Math.hypot(m[2][0] - m[1][0], m[2][1] - m[1][1])) / 2;
      return { bw, bh, transform: homography(m, bw, bh) };
    };
    const moveButtons = fit([gear.q, q], true);
    if (moveButtons) { Object.assign(gear, put(gear.q, moveButtons)); gear.win = put(q, moveButtons); }
    const moveOdo = fit([rq], false);
    if (moveOdo) gear.odo = put(rq, moveOdo);
  }

  // 시계(6-1단계 4번): 창밖 왼쪽 위에 떠 있던 곡 시간을 위쪽 창틀, 파형 앞에 새긴다. 같은 평면에 matrix3d로 붙인다.
  const mid = b.y + height * 0.042, amp = height * 0.013;
  const cs = b.x + height * 0.2, ch = amp * 1.5, cw = ch * 2 * 2.6; // 시계 칸: 둥근 모서리 다음부터, 가로:세로 2.6
  const clock = (() => {
    const q = [[cs, mid + ch], [cs + cw, mid + ch], [cs + cw, mid - ch], [cs, mid - ch]].map(([x, y]) => screen(new THREE.Vector3(x, y, z)));
    const bw = (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / 2;
    const bh = (Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]) + Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1])) / 2;
    // 넓고 낮은 화면, 휴대폰 가로에서는 창틀이 얇아 시계가 10px 남짓으로 읽기 어려웠다. 높이 18px까지는 키운다(왼쪽 끝 기준).
    const g = Math.max(1, 18 / bh);
    if (g === 1) return { bw, bh, transform: homography(q, bw, bh) };
    const ox = q[0][0], oy = (q[0][1] + q[3][1]) / 2;
    let big = q.map(([x, y]) => [ox + (x - ox) * g, oy + (y - oy) * g]);
    const down = Math.max(0, 3 - Math.min(...big.map((p) => p[1]))); // 화면 위로 나가면 내린다
    big = big.map(([x, y]) => [x, y + down]);
    return { bw: bw * g, bh: bh * g, transform: homography(big, bw * g, bh * g) };
  })();

  // 곡 진행 표시(6-1단계 2번): 곡의 소리 크기(wave, 0~1)를 막대로 새긴다. 지나온 부분만 따뜻한 색으로 채운다.
  // 사용자: "음악 파형을 창틀 위로 올리자" → 창 위쪽 창틀(창 윗변 바로 위)에 창과 같은 평면, 원근으로.
  let waveShown = () => {};
  {
    const plain = (xa, xb, ya, yb) => path([[xa, ya], [xb, ya], [xb, yb], [xa, yb]].map(([x, y]) => new THREE.Vector3(x, y, z)));
    const xs = cs + cw + height * 0.03; // 시계 다음부터
    // 오른쪽 끝: 막대 위가 화면 위(여백 4px)나 오른쪽(12px)에 닿는 곳
    let lo = xs, hi = xs + D * 30;
    for (let k = 0; k < 40; k++) {
      const m = (lo + hi) / 2;
      const top = new THREE.Vector3(m, mid + amp, z);
      const ahead = top.clone().project(camera).z < 1; // 카메라 앞에 있는 점만(뒤로 넘어가면 좌표가 뒤집힌다)
      const [sx, sy] = screen(top);
      if (ahead && sx > 0 && sx < w - 12 && sy > 4) lo = m; else hi = m;
    }
    const xe = lo;
    if (xe - xs > D * 0.1) {
      // 곡을 불러오기 전(wave 없음)에는 가는 줄 하나: 로딩 화면에서 내려받은 만큼 채운다.
      // 곡을 불러오면 막대가 왼쪽부터 그려진다(waveShown, 0~1).
      let bars = '';
      if (wave?.length) {
        const n = wave.length, step = (xe - xs) / n;
        for (let i = 0; i < n; i++) {
          const v = Math.max(0.08, wave[i]) * amp;
          bars += plain(xs + i * step + step * 0.2, xs + (i + 1) * step - step * 0.2, mid + v, mid - v);
        }
      } else bars = plain(xs, xe, mid + amp * 0.12, mid - amp * 0.12);
      svg.insertAdjacentHTML('beforeend', `<g id="wave" clip-path="url(#inside)">
        <defs><clipPath id="played"><path id="played-area" d=""/></clipPath>
        <clipPath id="shown"><path id="shown-area" d=""/></clipPath></defs>
        <g clip-path="url(#shown)"><path fill="#2a201c" d="${bars}"/>
        <path fill="#e7b56a" clip-path="url(#played)" d="${bars}"/></g></g>`);
      const area = svg.querySelector('#played-area'), shown = svg.querySelector('#shown-area');
      waveShown = (p) => shown.setAttribute('d', plain(xs, xs + (xe - xs) * Math.min(1, Math.max(0, p)), mid + amp * 1.1, mid - amp * 1.1));
      waveShown(1);
      // 채운 부분이 바뀔 때만 고친다. SVG(차 내부 전체)가 매 프레임 다시 그려지면 큰 화면에서 GPU를 많이 쓴다.
      let lastStep = -1;
      wavePlayed = (p) => {
        const step = Math.round(Math.min(1, Math.max(0, p)) * 1000);
        if (step === lastStep) return;
        lastStep = step;
        area.setAttribute('d', plain(xs, xs + (xe - xs) * step / 1000, mid + amp * 1.1, mid - amp * 1.1));
      };
      wavePlayed(0);
    }
  }
  return { outline: inner.map(screen), glass, panel: () => gear, progress: (p) => wavePlayed(p), shown: (p) => waveShown(p), clock };
}
