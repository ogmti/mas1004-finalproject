// 음악을 재생하고 지금 들리는 곡의 시각을 알려 준다. 노트와 풍경은 모두 이 시각만 따른다.
export async function loadSong(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`음악 파일을 열 수 없습니다(${res.status}): ${decodeURI(url)}`);
  const ctx = new AudioContext();
  const buffer = await ctx.decodeAudioData(await res.arrayBuffer());

  let source = null;
  let startAt = 0; // 곡의 0초에 해당하는 ctx.currentTime
  let state = 'idle'; // idle → playing ⇄ paused → idle
  let shown = 0; // 마지막으로 알려 준 시각(초)
  let latency = 0; // 소리가 스피커로 나오기까지 걸리는 시간

  function readLatency() {
    const l = ctx.outputLatency || ctx.baseLatency || 0;
    if (l > 0) latency = latency === 0 ? l : latency + (l - latency) * 0.05;
  }

  const song = {
    ctx,
    buffer,
    onEnd: null,
    get state() { return state; },
    get source() { return source; },
    get startAt() { return startAt; },
    get latency() { return latency; },

    // lead초 뒤에 곡이 시작된다. 그동안 시각은 음수다. offset: 곡의 이 초부터 튼다(개발용).
    async play(lead, offset = 0) {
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
      source.connect(ctx.destination);
      source.onended = () => {
        source = null;
        state = 'idle';
        song.onEnd?.();
      };
      startAt = ctx.currentTime + lead - offset;
      shown = offset - lead - latency;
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
        shown = Math.max(shown, ctx.currentTime - startAt - latency);
      }
      return shown;
    },
  };
  return song;
}
