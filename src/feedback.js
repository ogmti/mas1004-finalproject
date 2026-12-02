// 판정에 대한 반응: 맞힘 소리, 빈 창문의 손자국, 운전석 부모님의 잔소리(페널티 대신).
// 시각은 모두 곡의 시각(ms)이라 일시정지하면 함께 멈춘다.
const PRINT_LIFE = 3000; // 손자국이 사라지는 시간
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

  function hand(x, y, angle, alpha) {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.globalAlpha = alpha;
    g.fillStyle = 'rgba(255, 250, 238, 0.3)';
    g.shadowColor = 'rgba(255, 250, 238, 0.5)';
    g.shadowBlur = 6;
    const blob = (bx, by, rx, ry, rot = 0) => {
      g.beginPath();
      g.ellipse(bx, by, rx, ry, rot, 0, Math.PI * 2);
      g.fill();
    };
    blob(0, 6, 15, 17);
    [[-11, -17, 4.2, 10], [-3.5, -21, 4.4, 12], [4.5, -20, 4.3, 11], [11.5, -15, 3.8, 9]].forEach(([fx, fy, rx, ry], i) =>
      blob(fx, fy, rx, ry, (i - 1.5) * 0.12));
    blob(-16, 4, 4.2, 9, -0.9); // 엄지
    g.restore();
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
      prints.push({ x, y, at: t, angle: (Math.random() - 0.5) * 0.6 });
    },
    draw(t) {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      prints = prints.filter((p) => t - p.at < PRINT_LIFE && t >= p.at);
      for (const p of prints) hand(p.x, p.y, p.angle, 1 - (t - p.at) / PRINT_LIFE);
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
