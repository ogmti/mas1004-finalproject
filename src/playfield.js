// osu! 좌표(512×384)를 창문 안의 화면 좌표로 옮긴다.
export const OSU_W = 512, OSU_H = 384;
export const RING = 34; // 목표 고리의 반지름(osu! 좌표 단위)

// 볼록 다각형에서 n·p >= d인 쪽만 남긴다.
function clip(poly, [nx, ny], d) {
  const out = [];
  const side = ([x, y]) => nx * x + ny * y - d;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const a = side(p), b = side(q);
    if (a >= 0) out.push(p);
    if (a >= 0 !== b >= 0) {
      const u = a / (a - b);
      out.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]);
    }
  });
  return out;
}

// 창 윤곽(볼록 다각형)과 화면 안에, 고리까지 모두 보이는 가장 큰 4:3 영역을 찾는다.
export function fitPlayfield(outline, w, h) {
  const screen = [[0, 0], [w, 0], [w, h], [0, h]];
  const area = outline.reduce((s, [x, y], i) => {
    const [x2, y2] = outline[(i + 1) % outline.length];
    return s + x * y2 - x2 * y;
  }, 0);
  const turn = Math.sign(area);

  // 크기가 scale일 때 영역 중심이 있을 수 있는 곳
  const centers = (scale) => {
    const hw = (OSU_W / 2 + RING) * scale, hh = (OSU_H / 2 + RING) * scale;
    let poly = screen;
    for (const points of [screen, outline]) {
      const t = points === screen ? 1 : turn;
      points.forEach(([x, y], i) => {
        const [x2, y2] = points[(i + 1) % points.length];
        const nx = -(y2 - y) * t, ny = (x2 - x) * t; // 안쪽 방향
        poly = clip(poly, [nx, ny], nx * x + ny * y + Math.abs(nx) * hw + Math.abs(ny) * hh);
      });
    }
    return poly;
  };

  let lo = 0, hi = Math.min(w / OSU_W, h / OSU_H);
  for (let k = 0; k < 40; k++) {
    const s = (lo + hi) / 2;
    if (centers(s).length > 0) lo = s; else hi = s;
  }
  const spots = centers(lo);
  const cx = spots.reduce((s, p) => s + p[0], 0) / spots.length;
  const cy = spots.reduce((s, p) => s + p[1], 0) / spots.length;
  return {
    scale: lo,
    left: cx - (OSU_W / 2) * lo,
    top: cy - (OSU_H / 2) * lo,
    width: OSU_W * lo,
    height: OSU_H * lo,
    ring: RING * lo,
    at(x, y) { return [this.left + x * lo, this.top + y * lo]; },
  };
}
