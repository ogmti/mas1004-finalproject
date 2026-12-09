// 음악을 재생하고 지금 들리는 곡의 시각을 알려 준다. 노트와 풍경은 모두 이 시각만 따른다.
// onProgress(0~1): 내려받은 만큼(로딩 화면의 파형 줄, 6-1단계 2번). 크기를 모르면 부르지 않는다.
export async function loadSong(url, onProgress = () => {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`음악 파일을 열 수 없습니다(${res.status}): ${decodeURI(url)}`);
  const total = Number(res.headers.get('Content-Length')) || 0;
  let data;
  if (total && res.body) {
    const reader = res.body.getReader(), parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      onProgress(Math.min(1, got / total));
    }
    data = await new Blob(parts).arrayBuffer();
  } else data = await res.arrayBuffer();
  const ctx = new AudioContext();
  const buffer = await ctx.decodeAudioData(data);
  // 모든 소리(음악, 효과음)가 지나는 음량 단추(5단계). 다른 모듈은 ctx.master에 연결한다.
  const master = new GainNode(ctx);
  // 도착할 때 모든 소리를 천천히 줄이는 단계(fadeOut). 음량 설정(master)과 따로 둔다.
  const fader = new GainNode(ctx);
  master.connect(fader).connect(ctx.destination);
  ctx.master = master;
  // 신호에 선 동안 곡만 물속처럼 먹먹하게(9단계). 맞힘 소리, 빗소리, 바람 소리는 이 필터를 지나지 않는다.
  const muffle = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: 0.7 });
  muffle.connect(master);
  let muffled = 0;

  let source = null;
  let startAt = 0; // 곡의 0초에 해당하는 ctx.currentTime
  let state = 'idle'; // idle → playing ⇄ paused → idle
  let shown = 0; // 마지막으로 알려 준 시각(초)
  let latency = 0; // 소리가 스피커로 나오기까지 걸리는 시간
  let delay = 0; // 박자 맞추기(5단계)로 잰 추가 지연(초). 브라우저가 모르는 블루투스 지연 등. 클수록 노트도 늦게 온다.

  function readLatency() {
    const l = ctx.outputLatency || ctx.baseLatency || 0;
    if (l > 0) latency = latency === 0 ? l : latency + (l - latency) * 0.05;
  }

  const song = {
    ctx,
    buffer,
    onEnd: null,
    get state() { return state; },
    // v: 0(그대로) ~ 1(물속, 약 400Hz까지만)
    muffle(v) {
      if (Math.abs(v - muffled) < 0.002) return;
      muffled = v;
      muffle.frequency.setTargetAtTime(20000 * (400 / 20000) ** v, ctx.currentTime, 0.03);
    },
    get source() { return source; },
    get startAt() { return startAt; },
    get latency() { return latency; },
    get delay() { return delay; },
    set delay(s) { delay = s; },
    // 음량 0~1. 귀에 고르게 들리도록 제곱해서 쓴다.
    set volume(v) { master.gain.value = v * v; },

    // lead초 뒤에 곡이 시작된다. 그동안 시각은 음수다. offset: 곡의 이 초부터 튼다(개발용).
    // 모든 소리를 seconds 동안 0으로 줄인다(도착). 다음 play에서 되돌린다.
    fadeOut(seconds) {
      const now = ctx.currentTime;
      fader.gain.cancelScheduledValues(now);
      fader.gain.setValueAtTime(fader.gain.value, now);
      fader.gain.linearRampToValueAtTime(0, now + seconds);
    },
    async play(lead, offset = 0) {
      fader.gain.cancelScheduledValues(ctx.currentTime);
      fader.gain.value = 1;
      if (state !== 'idle') return;
      state = 'starting';
      try {
        await ctx.resume();
      } catch (e) {
        state = 'idle';
        throw e;
      }
      readLatency();
      source = new AudioBufferSourceNode(ctx, { buffer });
      source.connect(muffle);
      source.onended = () => {
        source = null;
        state = 'idle';
        song.onEnd?.();
      };
      startAt = ctx.currentTime + lead - offset;
      shown = offset - lead - latency - delay;
      source.start(startAt + offset, offset);
      state = 'playing';
    },

    // 오디오 시계를 통째로 멈추므로 이어도 곡과 시각이 어긋나지 않는다.
    pause() {
      if (state !== 'playing') return;
      song.time();
      state = 'paused';
      ctx.suspend();
    },
    async resume() {
      if (state !== 'paused') return;
      await ctx.resume();
      if (state === 'paused') state = 'playing';
    },

    // 지금 들리는 곡의 시각(초). 멈춰 있는 동안은 그대로이고, 뒤로 가지 않는다.
    time() {
      if (state === 'playing') {
        readLatency();
        shown = Math.max(shown, ctx.currentTime - startAt - latency - delay);
      }
      return shown;
    },
  };
  return song;
}
