// 창문 스위치와 사진 찍기(아래 createRest), 그리고 긴 쉬는 구간 찾기(findRests: 9단계 신호에 서는 자리, journey.js).
// 예전의 쉬는 구간 단추(사진 찍기, 과자 먹기)는 없앴다. 사진은 창문을 다 내리면 언제든 찍는다.
const REST = 6; // 이만큼(초) 넘게 노트가 없으면 쉬는 구간
const AFTER = 0.5; // 앞 노트가 끝나고 이만큼 뒤부터 쉬는 구간
const BEFORE = 1.0; // 다음 노트 이만큼 전까지 쉬는 구간
const WINDOW_TIME = 1.6; // 창문이 끝까지 내려가거나 올라가는 시간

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

// 창문과 사진(6-1단계 뒤, 사용자: "과자 먹기 기능 그냥 빼고, 창문 내리기 버튼 누를 때 끝까지 다 내려갔으면 좋겠고
// 창문 다 내리고 나면 사진 찍기 버튼 생겨서 어디서나 사진 찍게 만들면 좋을 것 같아. 멈추는 지점에 급박하게 사진 찍는게 이상한 것 같아서")
// - 창문 스위치를 누르면 창문이 끝까지 내려가고(바람 소리), 다시 누르면 올라간다.
// - 창문이 다 내려가 있는 동안에는 언제든 "사진 찍기" 단추가 나온다. 한 곡에 camera.max장까지.
// - 판정선은 유리에 비친 선이지만, 창문을 오래 내려 두어도 놀이가 되도록 조금만 옅어진다.
// els: { box(버튼 묶음), photoButton, glass(v: 유리를 v만큼 내리는 함수), line(판정선) }
// camera: { count, max, take(s) } 사진(photos.js). take는 찍기를 부탁하고 성공하면 true
export function createRest({ els, ctx, camera }) {
  let wind = null; // { src, gain } 창문이 열려 있는 동안 도는 바람 소리
  let down = false; // 창문 스위치로 내렸는지
  let open = 0; // 창문이 내려간 정도(0~1)
  let last = null; // 앞 프레임의 곡 시각(초)
  const ease = (v) => v * v * (3 - 2 * v);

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

  let pending = null; // 찍기를 누른 곡 시각(다음 update에서 찍는다)
  function label() {
    const n = camera.count;
    els.photoButton.textContent = n >= camera.max ? `사진 다 찍었어요 ${n}/${camera.max}` : `사진 찍기 ${n}/${camera.max}`;
    els.photoButton.disabled = n >= camera.max || pending !== null;
  }
  els.photoButton.addEventListener('click', () => {
    els.photoButton.blur();
    if (camera.count >= camera.max || open < 1) return;
    pending = true;
    label();
  });

  return {
    get open() { return { window: open }; },
    // s: 곡의 시각(초). 판정선의 진하기를 돌려준다.
    update(s, playing) {
      // 앞 프레임과의 시각 차이만큼 움직인다(멈추면 그대로, 건너뛰면 한 번에).
      const dt = last === null ? 0 : s - last;
      last = s;
      const to = down ? 1 : 0;
      if (Math.abs(dt) > 1) open = to;
      else {
        const d = Math.max(dt, 0) / WINDOW_TIME;
        open = open < to ? Math.min(to, open + d) : Math.max(to, open - d);
      }
      if (pending !== null && open >= 1) {
        pending = null;
        camera.take(s);
        label();
      }
      const boxOff = !(playing && open >= 1);
      if (els.box.hidden !== boxOff) { els.box.hidden = boxOff; if (!boxOff) label(); }
      els.glass(ease(open));
      windSound(playing ? ease(open) : 0);
      return 1 - 0.3 * ease(open);
    },
    get manual() { return down; },
    toggleWindow() { down = !down; return down; },
    reset() {
      down = false;
      pending = null;
      open = 0;
      last = null;
      label();
      els.box.hidden = true;
      els.glass(0);
      windSound(0);
    },
  };
}
