// 긴 쉬는 구간(노트 사이가 REST초 넘게 비는 곳)에 할 수 있는 것: 사진 찍기, 과자 먹기(개선 목록 25번, 4-3단계).
// 쉬는 구간에는 차 안 아래쪽에 버튼 두 개가 나오고, 사용자가 원하는 것만 고른다(둘 다 해도 된다).
// - 사진 찍기: 창문이 내려가고(바람 소리, 유리에 비친 판정선도 함께 사라진다) 다 내려가면 찰칵 찍힌다.
//   창문은 쉬는 구간이 끝날 때까지 열려 있어 바로 더 찍을 수 있다. 한 곡에 photos.js의 MAX장까지.
// - 과자 먹기: 운전석 손이 과자 봉지를 내민다. 봉지가 나와 있는 동안 화면을 누르면 과자를 집어 먹는다.
// 다음 노트가 오기 전에 창문은 저절로 올라가고 봉지도 들어간다. 움직임은 모두 곡의 시각을 따른다.
const REST = 6; // 이만큼(초) 넘게 노트가 없으면 쉬는 구간
const AFTER = 0.5; // 앞 노트가 끝나고 이만큼 뒤에 버튼이 나온다
const BEFORE = 1.0; // 다음 노트 이만큼 전에는 창문과 봉지가 다 돌아와 있다
const WINDOW_TIME = 1.6; // 창문이 끝까지 내려가거나 올라가는 시간
const BAG_TIME = 0.6; // 봉지가 올라오고 내려가는 시간
const CLOSE = WINDOW_TIME + 0.2; // 쉬는 구간이 끝나기 이만큼 전부터 저절로 되돌린다
const OFFER = '과자 먹을래?'; // 쉬는 구간이 시작될 때 운전석에서 한 번

// 노트 사이가 REST초 넘게 비는 곳(초). 끄는 노트는 끝나는 시각부터 센다.
export function findRests(playable) {
  const notes = [...playable].sort((a, b) => a.time - b.time);
  const rests = [];
  let end = notes[0].endTime ?? notes[0].time;
  for (const n of notes.slice(1)) {
    if ((n.time - end) / 1000 > REST) rests.push({ from: end / 1000 + AFTER, to: n.time / 1000 - BEFORE });
    end = Math.max(end, n.endTime ?? n.time);
  }
  return rests;
}

// 잡음(바삭 소리, 바람 소리)
function noise(ctx, seconds, spiky) {
  const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    // 바삭 소리는 작게 부서지는 소리가 몇 번 겹치도록 가끔 세게 튄다.
    data[i] = (Math.random() * 2 - 1) * (spiky ? (Math.random() < 0.06 ? 1 : 0.35) : 1);
  }
  return buffer;
}

// els: { box(버튼 묶음), photoButton, snackButton, glass(v: 유리를 v만큼 내리는 함수), bag, line(판정선) }
// camera: { count, max, take(s) } 사진(photos.js). take는 찍기를 부탁하고 성공하면 true
export function createRest({ els, ctx, feedback, playable, camera }) {
  const rests = findRests(playable);
  const crunch = noise(ctx, 0.16, true);
  let wind = null; // { gain } 창문이 열려 있는 동안 도는 바람 소리
  let want = { window: false, snack: false }; // 사용자가 고른 것
  // 창문 스위치(6-1단계, 사용자): 언제든 창문을 반쯤 내린다. 판정선(유리에 비친 선)은 사진 찍을 때처럼 끝까지 내릴 때만 옅어진다.
  let manual = false;
  const HALF = 0.5;
  let open = { window: 0, snack: 0 }; // 지금 얼마나 열렸는지(0~1)
  let last = null; // 앞 프레임의 곡 시각(초)
  let said = new Set();
  let eaten = 0;
  const ease = (v) => v * v * (3 - 2 * v);

  // 곡의 시각 s(초)의 쉬는 구간 번호(없으면 -1)
  const restAt = (s) => rests.findIndex(({ from, to }) => s >= from && s <= to);

  function windSound(level) {
    if (!wind && level > 0 && ctx.state === 'running') {
      const src = new AudioBufferSourceNode(ctx, { buffer: noise(ctx, 2, false), loop: true });
      const low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 700, Q: 0.4 });
      const gain = new GainNode(ctx, { gain: 0 });
      src.connect(low).connect(gain).connect(ctx.master ?? ctx.destination);
      src.start();
      wind = { src, gain };
    }
    if (!wind) return;
    wind.gain.gain.setTargetAtTime(0.16 * level, ctx.currentTime, 0.05);
    if (level <= 0) {
      wind.src.stop(ctx.currentTime + 0.3);
      wind = null;
    }
  }

  function crunchSound() {
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const src = new AudioBufferSourceNode(ctx, { buffer: crunch, playbackRate: 0.85 + Math.random() * 0.3 });
    const band = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 2600, Q: 0.7 });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.5, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    src.connect(band).connect(gain).connect(ctx.master ?? ctx.destination);
    src.start(now);
  }

  // 봉지에서 과자 조각이 튀어 올랐다가 사라진다(입으로 가는 것처럼 화면 아래 가운데 쪽으로).
  function crumbs() {
    const box = els.bag.getBoundingClientRect();
    const x0 = box.left + box.width * 0.71, y0 = box.top + box.height * 0.1; // 봉지 입구(그림의 오른쪽 부분)
    for (let k = 0; k < 3; k++) {
      const c = document.createElement('div');
      c.className = 'crumb';
      c.style.left = `${x0 + (Math.random() - 0.5) * 30}px`;
      c.style.top = `${y0}px`;
      document.body.append(c);
      const dx = innerWidth * 0.12 + Math.random() * 60, dy = -40 - Math.random() * 50;
      c.animate(
        [
          { transform: 'translate(0, 0) rotate(0deg) scale(1)', opacity: 1 },
          { transform: `translate(${dx * 0.5}px, ${dy}px) rotate(${120 + k * 60}deg) scale(1.1)`, opacity: 1, offset: 0.45 },
          { transform: `translate(${dx}px, ${dy * 0.2}px) rotate(${260 + k * 60}deg) scale(0.5)`, opacity: 0 },
        ],
        { duration: 520 + k * 60, easing: 'ease-out' },
      ).onfinish = () => c.remove();
    }
    els.bag.animate([{ translate: '0 0' }, { translate: '0 6px' }, { translate: '0 0' }], { duration: 160 });
  }

  let shoot = false; // 창문이 다 내려가면 찍는다
  function label() {
    const n = camera.count;
    els.photoButton.textContent = n >= camera.max ? `사진 다 찍었어요 ${n}/${camera.max}` : `사진 찍기 ${n}/${camera.max}`;
    els.photoButton.disabled = n >= camera.max || shoot;
    els.snackButton.textContent = want.snack ? '과자 그만 먹기' : '과자 먹기';
  }
  els.photoButton.addEventListener('click', () => {
    if (camera.count >= camera.max) return;
    want.window = true;
    shoot = true;
    label();
  });
  els.snackButton.addEventListener('click', () => { want.snack = !want.snack; label(); });

  return {
    rests,
    get eaten() { return eaten; },
    get open() { return { ...open }; },
    // 지금 누르면 과자를 먹는지(봉지가 거의 다 나와 있을 때)
    eating: () => open.snack > 0.5,
    eat() {
      eaten++;
      crunchSound();
      crumbs();
    },
    // s: 곡의 시각(초). 판정선의 진하기를 돌려준다(창문이 열린 만큼 유리에 비친 선이 옅어진다).
    update(s, playing) {
      const i = restAt(s);
      const closing = i < 0 || s > rests[i].to - CLOSE;
      if (closing && (want.window || want.snack || shoot)) { want = { window: false, snack: false }; shoot = false; label(); }
      // 앞 프레임과의 시각 차이만큼 목표 쪽으로 움직인다(멈추면 그대로, 건너뛰면 한 번에).
      const dt = last === null ? 0 : s - last;
      last = s;
      const step = (now, target, time) => {
        if (Math.abs(dt) > 1) return target ? 1 : 0;
        return Math.min(1, Math.max(0, now + (target ? 1 : -1) * (Math.max(dt, 0) / time)));
      };
      const target = want.window ? 1 : manual ? HALF : 0;
      const toward = (now, to, time) => {
        if (Math.abs(dt) > 1) return to;
        const d = Math.max(dt, 0) / time;
        return now < to ? Math.min(to, now + d) : Math.max(to, now - d);
      };
      open = { window: toward(open.window, target, WINDOW_TIME), snack: step(open.snack, want.snack, BAG_TIME) };

      if (shoot && open.window >= 1) {
        shoot = false;
        camera.take(s);
        label();
      }
      els.box.hidden = !(i >= 0 && !closing);
      els.glass(ease(open.window));
      els.bag.hidden = open.snack <= 0;
      els.bag.style.transform = `translateY(${(1 - ease(open.snack)) * 110}%) rotate(-7deg)`;
      windSound(playing ? ease(open.window) : 0);
      if (i >= 0 && s < rests[i].from + 1.5 && !said.has(i)) {
        said.add(i);
        feedback.speak(OFFER, s * 1000);
      }
      return open.window <= HALF ? 1 : 1 - ease((open.window - HALF) / (1 - HALF));
    },
    get manual() { return manual; },
    toggleWindow() { manual = !manual; return manual; },
    reset() {
      want = { window: false, snack: false };
      manual = false;
      shoot = false;
      open = { window: 0, snack: 0 };
      last = null;
      said = new Set();
      eaten = 0;
      label();
      els.box.hidden = true;
      els.bag.hidden = true;
      els.glass(0);
      windSound(0);
    },
  };
}
