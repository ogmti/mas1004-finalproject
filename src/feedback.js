// 판정에 대한 반응: 맞힘 소리, 빈 창문의 손자국, 운전석 부모님의 잔소리(페널티 대신).
// 시각은 모두 곡의 시각(ms)이라 일시정지하면 함께 멈춘다.
const PRINT_LIFE = 3500; // 김 서린 손자국이 마르는 시간
const LABEL_LIFE = 700; // 판정 글자가 떠올랐다가 사라지는 시간
// 판정 글자: 맞히면 따뜻한 색, 놓치거나 일찍 누르면 차가운 회색
const LABELS = {
  good: { text: '좋음', color: '#ffd27a' },
  ok: { text: '괜찮음', color: '#f3ead8' },
  miss: { text: '놓침', color: '#b9c3cc' },
  early: { text: '일러요', color: '#b9c3cc' },
};
const SAY_LIFE = 2600; // 말풍선이 보이는 시간
const QUIET = 5000; // 한 번 말하면 이만큼은 쉰다
const EVERY = 3; // 한 번씩 놓칠 때는 이 횟수마다 한 번 말한다(연달아 놓치면 꼭 말한다)

// 놓쳤을 때만 말한다(잘할 때 칭찬은 하지 않는다. 사용자 결정 I).
const LINES = [
  '장난치지 말고 얌전히 앉아 있어라',
  '어디 보고 있어?',
  '졸리면 자도 돼~',
  '멍하니 있지 말고~',
  '창밖에 뭐 재밌는 거 있니?',
];

// 결과 화면의 한마디(놓침 비율에 따라)
export function closingLine(c) {
  const miss = c.total ? c.miss / c.total : 0;
  if (miss <= 0.05) return '벌써 다 왔네. 내리자.';
  if (miss <= 0.25) return '다 왔다. 짐 챙겨서 내리자.';
  return '다음엔 얌전히 앉아 있어라. 다 왔다.';
}

export function createFeedback({ canvas, bubble, ctx }) {
  const g = canvas.getContext('2d');
  const text = bubble.querySelector('p');
  let w = 1, h = 1, dpr = 1;
  let prints = []; // { x, y, at, angle }
  let labels = []; // { kind, x, y, at }
  let streak = 0, singles = 0, lastSaid = -Infinity, lastLine = -1, sayUntil = -Infinity;
  const spoken = []; // 개발용: 말한 시각과 대사

  function speak(line, t, life = SAY_LIFE) {
    lastSaid = t;
    sayUntil = t + life;
    text.textContent = line;
    bubble.hidden = false;
    bubble.classList.remove('out');
    spoken.push({ t, line });
  }
  function say(t) {
    let k = Math.floor(Math.random() * LINES.length);
    if (k === lastLine) k = (k + 1) % LINES.length;
    lastLine = k;
    speak(LINES[k], t);
  }

  // 작고 부드러운 소리. 좋음은 조금 높다.
  function chime(result) {
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = new OscillatorNode(ctx, { type: 'sine', frequency: result === 'good' ? 880 : 660 });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.07, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  // 김 서린 손자국(개선 목록 27번). 김 서린 유리에 손을 대면 닿은 곳만 김이 닦여 투명해진다.
  // 그래서 손 모양을 선으로 그리지 않고, 옅은 김을 깐 뒤 손가락 마디, 손가락 끝, 손바닥 두덩, 엄지 자리를
  // 끊긴 자국으로 지운다. 가장자리는 물기로 번지고, 아래로 물줄기가 조금 흐르고, 둘레에 물방울이 맺힌다.
  // 찍을 때 한 번 그려 두고(makePrint) 매 프레임에는 옅어지게만 그린다. k: 0(막 찍음)~1(다 마름)
  function hand(p, k) {
    const fade = k < 0.06 ? k / 0.06 : 1 - ((k - 0.06) / 0.94) ** 1.3;
    g.save();
    g.globalAlpha = fade;
    g.translate(p.x, p.y);
    g.rotate(p.angle);
    g.drawImage(p.image, -PRINT_SIZE / 2, -PRINT_SIZE / 2 - 10, PRINT_SIZE, PRINT_SIZE);
    g.restore();
  }

  const PRINT_SIZE = 190; // 손자국 그림의 크기(px)
  const jitter = (n) => (Math.random() * 2 - 1) * n;
  // 울퉁불퉁한 타원(물기 번진 가장자리)
  function blobPath(c, x, y, rx, ry, rot, rough = 0.16) {
    const n = 16, pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, r = 1 + jitter(rough);
      const px = Math.cos(a) * rx * r, py = Math.sin(a) * ry * r;
      pts.push([x + px * Math.cos(rot) - py * Math.sin(rot), y + px * Math.sin(rot) + py * Math.cos(rot)]);
    }
    c.beginPath();
    pts.forEach(([px, py], i) => {
      const [qx, qy] = pts[(i + 1) % n];
      if (i === 0) c.moveTo((px + qx) / 2, (py + qy) / 2);
      else c.quadraticCurveTo(px, py, (px + qx) / 2, (py + qy) / 2);
    });
    c.quadraticCurveTo(pts[0][0], pts[0][1], (pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2);
    c.closePath();
  }
  // 흐릿하게 지우기: 도형은 화면 밖에 그리고 흐린 그림자만 제자리에 떨어지게 해서 가장자리를 번지게 한다.
  // 그림자의 거리와 흐림은 캔버스 확대(scale)를 따르지 않아 직접 곱한다.
  let printScale = 1;
  function soft(c, blur, draw) {
    c.save();
    c.shadowColor = '#000';
    c.shadowBlur = blur * printScale;
    c.shadowOffsetX = 1000 * printScale;
    c.translate(-1000, 0);
    draw();
    c.restore();
  }

  // 오른손 손바닥(엄지가 왼쪽). 원점은 손바닥 가운데. 자국 하나: [x, y, 반지름 x, 반지름 y, 기울기]
  // 손바닥은 두덩 세 개, 손가락은 마디 세 개(엄지는 두 개)가 따로 찍히고, 접히는 곳은 김이 남는다.
  // 손가락: [밑동 x, 밑동 y, 기울기, 길이, 굵기(반지름)]
  const FINGERS = [[-14, -16, -0.22, 38, 4.6], [-4, -18, -0.06, 44, 4.8], [6.5, -17, 0.08, 41, 4.7], [16, -12, 0.26, 31, 4.1]];
  const THUMB = [-19, 8, -1.0, 30, 6];
  const along = ([x, y, tilt, len, w], at, size) =>
    [x + Math.sin(tilt) * len * at, y - Math.cos(tilt) * len * at, w * 0.85, len * size, tilt];
  const PADS = [
    [-8, 14, 12, 17, 0.25], [11, 15, 10, 16, -0.1], [-1, -4, 19, 8, 0.05],
    along(THUMB, 0.4, 0.24), along(THUMB, 0.8, 0.22),
    ...FINGERS.flatMap((f) => [along(f, 0.2, 0.15), along(f, 0.52, 0.15), along(f, 0.84, 0.17)]),
  ];
  function makePrint() {
    const scale = Math.min(devicePixelRatio || 1, 2);
    printScale = scale;
    const c = document.createElement('canvas');
    c.width = c.height = Math.round(PRINT_SIZE * scale);
    const x = c.getContext('2d');
    x.scale(scale, scale);
    x.translate(PRINT_SIZE / 2, PRINT_SIZE / 2 + 10);
    // 1) 옅은 김: 가운데가 조금 진하고 가장자리로 갈수록 사라진다.
    const fog = x.createRadialGradient(0, -8, 10, 0, -8, 88);
    fog.addColorStop(0, 'rgba(232, 236, 238, 0.42)');
    fog.addColorStop(0.6, 'rgba(232, 236, 238, 0.26)');
    fog.addColorStop(1, 'rgba(232, 236, 238, 0)');
    x.fillStyle = fog;
    x.fillRect(-PRINT_SIZE / 2, -PRINT_SIZE / 2 - 10, PRINT_SIZE, PRINT_SIZE);
    // 김의 거친 결: 아주 작은 점을 흩뿌린다.
    x.fillStyle = 'rgba(255, 255, 255, 0.18)';
    for (let i = 0; i < 260; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 80;
      x.fillRect(Math.cos(a) * d, Math.sin(a) * d - 8, 1.2, 1.2);
    }
    // 2) 손이 닿은 곳은 김이 닦여 투명해진다(조금 남겨 둔다).
    x.globalCompositeOperation = 'destination-out';
    const k = 0.92 + jitter(0.08); // 손 크기도 조금씩 다르게
    for (const [px, py, rx, ry, rot] of PADS) {
      soft(x, 3.5, () => {
        x.fillStyle = 'rgba(0, 0, 0, 0.85)';
        blobPath(x, (px + jitter(1)) * k, (py + jitter(1)) * k, rx * k, ry * k, rot + jitter(0.08));
        x.fill();
      });
    }
    // 아래로 흐르는 물줄기(닦인 자국)
    for (let i = 0; i < 2; i++) {
      const sx = jitter(12), sy = 24 + Math.random() * 6, len = 6 + Math.random() * 16;
      soft(x, 1.5, () => {
        x.strokeStyle = 'rgba(0, 0, 0, 0.5)';
        x.lineWidth = 1.6 + Math.random() * 1.2;
        x.lineCap = 'round';
        x.beginPath();
        x.moveTo(sx, sy);
        x.quadraticCurveTo(sx + jitter(2), sy + len / 2, sx + jitter(2), sy + len);
        x.stroke();
      });
    }
    // 3) 닦인 가장자리와 둘레에 맺힌 작은 물방울
    x.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 26; i++) {
      const [px, py, rx, ry] = PADS[i % PADS.length];
      const a = Math.random() * Math.PI * 2, d = 1.35 + Math.random() * 0.5;
      const dx = (px + Math.cos(a) * rx * d) * k, dy = (py + Math.sin(a) * ry * d) * k;
      x.fillStyle = `rgba(255, 255, 255, ${0.18 + Math.random() * 0.2})`;
      x.beginPath();
      x.arc(dx, dy, 0.5 + Math.random() * 1.1, 0, Math.PI * 2);
      x.fill();
    }
    return c;
  }

  return {
    spoken,
    get prints() { return prints; },
    get labels() { return labels; },
    speak, // 정해진 대사(도착 대사, journey.js)
    // 판정 글자를 (x, y) 위에 띄운다. kind: good, ok, miss, early
    label(kind, x, y, t) {
      labels = labels.filter((l) => Math.hypot(l.x - x, l.y - y) > 70); // 가까운 이전 글자는 지워 겹치지 않게
      labels.push({ kind, x, y, at: t });
    },
    reset() {
      prints = [];
      labels = [];
      streak = 0;
      singles = 0;
      lastSaid = -Infinity;
      sayUntil = -Infinity;
      spoken.length = 0;
      bubble.hidden = true;
    },
    resize(width, height, ratio) {
      w = width;
      h = height;
      dpr = ratio;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    },
    result(result, t) {
      if (result === 'miss') {
        streak++;
        if (streak === 1) singles++;
        if (t - lastSaid < QUIET) return;
        if (streak >= 2 || singles % EVERY === 0) say(t);
      } else {
        streak = 0;
        chime(result);
      }
    },
    stray(x, y, t) {
      prints.push({ x, y, at: t, angle: (Math.random() - 0.5) * 0.5, image: makePrint() });
    },
    draw(t) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      prints = prints.filter((p) => t - p.at < PRINT_LIFE && t >= p.at);
      for (const p of prints) hand(p, (t - p.at) / PRINT_LIFE);
      labels = labels.filter((l) => t - l.at < LABEL_LIFE && t >= l.at);
      g.font = '700 24px system-ui, sans-serif';
      g.textAlign = 'center';
      g.lineJoin = 'round';
      for (const l of labels) {
        const k = (t - l.at) / LABEL_LIFE;
        const x = Math.min(Math.max(l.x, 50), w - 50); // 화면 밖으로 나가지 않게
        const y = l.y - 18 * k; // 천천히 떠오른다
        g.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
        g.lineWidth = 5;
        g.strokeStyle = 'rgba(74, 58, 50, 0.85)';
        g.strokeText(LABELS[l.kind].text, x, y);
        g.fillStyle = LABELS[l.kind].color;
        g.fillText(LABELS[l.kind].text, x, y);
      }
      g.globalAlpha = 1;
      if (!bubble.hidden && t > sayUntil) bubble.classList.add('out');
      if (!bubble.hidden && t > sayUntil + 400) bubble.hidden = true;
    },
  };
}
