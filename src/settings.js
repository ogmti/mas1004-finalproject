// 차 내부 설정(5단계): 문 안쪽의 설정 단추로 여는 창. 음량, 박자 맞추기(오프셋), 화질.
// 값은 이 기기(브라우저)에 저장해서 새로고침해도 남는다. 곡 선택은 곡이 하나뿐이라 넣지 않았다(2026-12-08 제안).
const KEY = 'longWay.settings';
const DEFAULTS = { volume: 80, offset: 0, quality: 'auto' };
const OFFSET_LIMIT = [-300, 500]; // ms

export function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // 저장이 막힌 브라우저(사생활 보호 모드 등)에서는 이번 판에만 쓴다.
  }
}

const clampOffset = (ms) => Math.round(Math.min(OFFSET_LIMIT[1], Math.max(OFFSET_LIMIT[0], ms)));

// box: 설정 창(#settings), song: song.js의 곡(음량, 지연을 바꾼다)
export function createSettings(box, song) {
  const s = loadSettings();
  const $ = (sel) => box.querySelector(sel);
  const volume = $('#set-volume'), volumeOut = $('#set-volume-out');
  const offsetOut = $('#set-offset-out'), calib = $('#set-calib'), calibMsg = $('#set-calib-msg');
  const qualityMsg = $('#set-quality-msg'), reload = $('#set-reload');

  function apply() {
    song.volume = s.volume / 100;
    song.delay = s.offset / 1000;
    volume.value = s.volume;
    volumeOut.textContent = `${s.volume}`;
    offsetOut.textContent = s.offset === 0 ? '0ms' : `${s.offset > 0 ? '+' : ''}${s.offset}ms`;
    box.querySelectorAll('[data-q]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.q === s.quality)));
    saveSettings(s);
  }

  volume.addEventListener('input', () => {
    s.volume = Number(volume.value);
    apply();
  });
  box.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
    s.offset = clampOffset(s.offset + Number(b.dataset.step));
    calibMsg.textContent = '';
    apply();
  }));
  box.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
    if (s.quality === b.dataset.q) return;
    s.quality = b.dataset.q;
    apply();
    qualityMsg.hidden = false;
  }));
  reload.addEventListener('click', () => location.reload());

  // ---- 박자 맞추기 ----
  // 딸깍 소리를 일정한 간격으로 들려주고, 들리는 순간에 누르게 한다. 누른 때와 소리가 나간 때의 차이(가운데 값)가
  // 브라우저가 모르는 지연(블루투스 이어폰 등)과 손이 늦는 정도다. 게임의 시각을 그만큼 늦춘다.
  // 게임의 소리는 멈춰 둔 채로 하므로, 잠깐 쓰는 다른 AudioContext로 소리를 낸다.
  const CLICKS = 10, GAP = 0.6, SKIP = 2; // 처음 두 번은 박자를 익히는 데 쓰고 세지 않는다.
  let taps = null, ac = null, endedAt = 0;
  const tap = (e) => {
    if (!taps || !ac) return;
    taps.push(ac.currentTime - Math.max(0, performance.now() - e.timeStamp) / 1000);
    calib.classList.remove('hit');
    void calib.offsetWidth;
    calib.classList.add('hit');
  };
  // 박자를 맞추는 동안은 스페이스, Z, X 키가 게임으로 가지 않게 먼저 가로챈다.
  addEventListener('keydown', (e) => {
    if (!taps || !['Space', 'KeyZ', 'KeyX'].includes(e.code)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) tap(e);
  }, { capture: true });
  calib.addEventListener('pointerdown', (e) => {
    if (taps) tap(e);
  });

  async function calibrate() {
    if (taps) return;
    ac = new AudioContext();
    await ac.resume();
    const lat = ac.outputLatency || ac.baseLatency || 0;
    const out = new GainNode(ac, { gain: Math.max(0.15, (s.volume / 100) ** 2) });
    out.connect(ac.destination);
    const t0 = ac.currentTime + 0.9;
    for (let i = 0; i < CLICKS; i++) {
      const at = t0 + i * GAP;
      const osc = new OscillatorNode(ac, { type: 'triangle', frequency: i < SKIP ? 880 : 1320 });
      const g = new GainNode(ac, { gain: 0 });
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.9, at + 0.003);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.07);
      osc.connect(g).connect(out);
      osc.start(at);
      osc.stop(at + 0.08);
    }
    taps = [];
    calib.textContent = '딸깍 소리에 맞춰 여기를 누르세요 (스페이스 키도 돼요)';
    calib.classList.add('on');
    calibMsg.textContent = '';
    await new Promise((r) => setTimeout(r, (t0 - ac.currentTime + CLICKS * GAP + 0.3) * 1000));
    const errs = [];
    for (const t of taps) {
      const k = Math.round((t - t0) / GAP);
      const err = t - (t0 + k * GAP) - lat;
      if (k >= SKIP && k < CLICKS && Math.abs(err) < 0.25) errs.push(err);
    }
    taps = null;
    endedAt = performance.now();
    ac.close();
    ac = null;
    calib.classList.remove('on', 'hit');
    calib.textContent = '다시 맞추기';
    if (errs.length < 5) {
      calibMsg.textContent = `소리에 맞춰 누른 것이 ${errs.length}번뿐이라 바꾸지 않았어요. 다시 해 주세요.`;
      return;
    }
    errs.sort((a, b) => a - b);
    const mid = errs[Math.floor(errs.length / 2)];
    s.offset = clampOffset(mid * 1000);
    apply();
    calibMsg.textContent = s.offset > 15
      ? `소리가 ${s.offset}ms쯤 늦게 들려요. 노트도 그만큼 늦게 오게 맞췄어요.`
      : s.offset < -15
        ? `조금 일찍 누르는 편이에요(${-s.offset}ms). 노트를 그만큼 일찍 오게 맞췄어요.`
        : '거의 딱 맞아요. 그대로 두었어요.';
  }
  calib.addEventListener('click', () => {
    // 마지막으로 누른 것의 click이 끝난 뒤에 와서 다시 시작되지 않게 한다.
    if (!taps && performance.now() - endedAt > 600) calibrate().catch((e) => {
      taps = null;
      calibMsg.textContent = `소리를 낼 수 없어요: ${e.message}`;
    });
  });

  apply();
  return {
    get calibrating() { return !!taps; },
  };
}
