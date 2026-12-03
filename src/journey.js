import * as THREE from 'three';

// 한 곡 동안의 여행: 출발할 때 곡 정보와 카운트다운, 오후에서 밤까지 바뀌는 하늘, 집 앞에 멈추는 도착.
// 모두 곡의 시각(초)만 따르므로 일시정지하면 함께 멈춘다. 노트와 판정에는 손대지 않는다.
const STOP = 4; // 마지막 판정이 끝난 뒤 차가 멈추기까지 걸리는 시간(초)
const LAST_JUDGE = 0.16; // 마지막 노트 끝에서 판정이 끝나기까지(판정 창 ok, judge.js)
const CARD_UNTIL = 5; // 곡 정보 카드가 보이는 곡 시각(초). 그 뒤 CARD_FADE 동안 사라진다.
const CARD_FADE = 0.8;
const CARD_RISE = 0.8; // 곡 정보 카드가 떠오르는 시간(초)
const LINES = { arrive: '다 왔어~', awake: '안 자고 있었네? 다 왔으니까 내리자' };
const AWAKE_AFTER = 1.8; // 두 번째 대사는 첫 대사 뒤 이만큼 지나서
const LAST_LINE = 2.4; // 마지막 대사를 읽을 시간. 그 뒤 결과가 나온다.
const LINE_IN = [4.5, 6]; // 판정선이 나타나는 곡 시각(카운트다운 전에)

// 곡 진행률 p에 따른 장면(결정 M: 완전한 밤까지). 사이는 부드럽게 섞는다.
// mountains: 먼 산, 가까운 산, 들판 너머 언덕 / car: 차 안 밝기 / stars: 별 밝기
const SCENES = [
  { p: 0, name: '늦은 오후', sky: ['#7fa3b5', '#c9c3b0', '#f3cfa0', '#f2b583', '#f2b583'], fog: '#f0bd8c',
    hemiSky: '#ffe8cc', hemiGround: '#8a6a50', hemi: 2.1, sunColor: '#ffc98a', sunLight: 1.8, sunY: 72, disc: '#ffefc4',
    cloud: '#fbe3c8', mountains: ['#b58f86', '#a08468', '#9a8a4c'], car: 1, stars: 0 },
  { p: 0.45, name: '노을', sky: ['#6d86a8', '#c9a294', '#f2a679', '#ec9263', '#ec9263'], fog: '#eda274',
    hemiSky: '#ffd2a6', hemiGround: '#7d5a48', hemi: 1.85, sunColor: '#ff9e5e', sunLight: 1.55, sunY: 30, disc: '#ffc77a',
    cloud: '#f5c2a0', mountains: ['#a87a7c', '#93705e', '#8a7c48'], car: 0.95, stars: 0 },
  { p: 0.8, name: '해 질 녘', sky: ['#47507e', '#7e6a92', '#cf8484', '#c47a74', '#c47a74'], fog: '#a97a80',
    hemiSky: '#c49cb4', hemiGround: '#54404a', hemi: 1.2, sunColor: '#ff7d5c', sunLight: 0.45, sunY: -30, disc: '#ff9566',
    cloud: '#c597a4', mountains: ['#6c5470', '#5c4a5c', '#5d5646'], car: 0.8, stars: 0 },
  { p: 0.92, name: '저녁', sky: ['#222d4e', '#3d406a', '#655a80', '#544a64', '#544a64'], fog: '#544a64',
    hemiSky: '#8a8cb8', hemiGround: '#363040', hemi: 0.9, sunColor: '#8f86b8', sunLight: 0.2, sunY: -40, disc: '#ff9566',
    cloud: '#6c6888', mountains: ['#3c3654', '#332e44', '#3a3a36'], car: 0.65, stars: 0.55 },
  { p: 1, name: '밤', sky: ['#0c1228', '#151c3a', '#232a4a', '#202336', '#202336'], fog: '#202336',
    hemiSky: '#5c6c9c', hemiGround: '#1c1a24', hemi: 0.8, sunColor: '#8494c8', sunLight: 0.3, sunY: -40, disc: '#ff9566',
    cloud: '#323852', mountains: ['#1a1e32', '#161828', '#1f211e'], car: 0.55, stars: 1 },
].map((s) => ({ ...s, sky: s.sky.map((c) => new THREE.Color(c)), mountains: s.mountains.map((c) => new THREE.Color(c)),
  ...Object.fromEntries(['fog', 'hemiSky', 'hemiGround', 'sunColor', 'disc', 'cloud'].map((k) => [k, new THREE.Color(s[k])])) }));
const SKY_STOPS = [0, 24, 42, 54, 100];

const smooth = (u) => u * u * (3 - 2 * u);
const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

// source.txt의 "곡:", "만든 사람:" 줄
export function parseSource(text) {
  const get = (key) => text.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))?.[1].trim() ?? '';
  return { title: get('곡'), artist: get('만든 사람') };
}

export function createJourney({ scenery, song, notes, chart, source, feedback, elements }) {
  const { sky, car, card, count, line } = elements;
  const { fog, hemi, sunLight, sun, stars, clouds, mountains, windows } = scenery.sky;
  const duration = song.buffer.duration;
  // 마지막 판정이 끝나는 곡 시각(초). 이때부터 차가 속도를 줄인다.
  const arrive = Math.max(...notes.playable.map((p) => notes.endOf(p))) / 1000 + LAST_JUDGE;
  const stopAt = arrive + STOP;

  // 카운트다운: 첫 노트 바로 앞의 세 박자(박자가 없거나 곡 시작 전이면 뺀다)
  const first = Math.min(...notes.playable.map((p) => p.time)) / 1000;
  const beat = chart.beatLength ? chart.beatLength / 1000 : null;
  const counts = beat ? [3, 2, 1].map((n) => ({ n, at: first - n * beat })).filter((c) => c.at >= 0) : [];

  // 곡 정보 카드(읽지 못한 줄은 뺀다)
  const difficulty = chart.tags.match(/difficulty=([\d.]+)/)?.[1];
  const title = source.title || chart.title;
  let lastScene = SCENES[0].name;
  card.querySelector('b').textContent = title;
  const [line1, line2] = card.querySelectorAll('span');
  line1.textContent = [source.artist, mmss(duration)].filter(Boolean).join(' · ');
  line2.textContent = [difficulty && `난이도 ${difficulty}`, `노트 ${notes.playable.length}개`].filter(Boolean).join(' · ');

  let ticks = [];
  let said = 0; // 도착 대사를 몇 번 했는지
  let awake = false; // 두 번째 대사를 할지
  let shownSky = '';
  let forced = null; // 개발용: 곡 시각 대신 이 진행률의 하늘을 그린다
  const log = { counts: [] }; // 개발용: 카운트다운 숫자가 바뀐 곡 시각

  // 차가 달린 거리(초 단위, 속도 1로 달린 시간). 멈추기 시작하면 속도가 1에서 0으로 부드럽게 준다.
  function dist(s) {
    if (s <= arrive) return s;
    const u = Math.min((s - arrive) / STOP, 1);
    return arrive + STOP * (u - u ** 3 + u ** 4 / 2); // 속도 1 - (3u² - 2u³)의 적분
  }
  const speed = (s) => (s <= arrive ? 1 : 1 - smooth(Math.min((s - arrive) / STOP, 1)));

  function tick(at) {
    const ctx = song.ctx;
    const when = song.startAt + at;
    const osc = new OscillatorNode(ctx, { type: 'triangle', frequency: 1320 });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(0.05, when + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.07);
    osc.connect(gain).connect(ctx.destination);
    osc.start(when);
    osc.stop(when + 0.08);
    return osc;
  }

  // p(0~1)에 맞춰 하늘과 빛을 바꾼다.
  const mix = new THREE.Color();
  function daylight(p) {
    let k = 0;
    while (k < SCENES.length - 2 && p > SCENES[k + 1].p) k++;
    const a = SCENES[k], b = SCENES[k + 1];
    const u = smooth(clamp01((p - a.p) / (b.p - a.p)));
    const num = (key) => a[key] + (b[key] - a[key]) * u;
    const col = (key, target) => target.lerpColors(a[key], b[key], u);

    const css = `linear-gradient(${a.sky.map((c, i) => `#${mix.lerpColors(c, b.sky[i], u).getHexString()} ${SKY_STOPS[i]}%`).join(', ')})`;
    if (css !== shownSky) sky.style.background = shownSky = css;
    col('fog', fog.color);
    col('hemiSky', hemi.color);
    col('hemiGround', hemi.groundColor);
    hemi.intensity = num('hemi');
    col('sunColor', sunLight.color);
    sunLight.intensity = num('sunLight');
    sun.position.y = num('sunY');
    col('disc', sun.material.color);
    sun.visible = sun.position.y > -30;
    col('cloud', clouds.color);
    mountains.forEach((m, i) => m.color.lerpColors(a.mountains[i], b.mountains[i], u));
    stars.material.opacity = num('stars');
    stars.visible = stars.material.opacity > 0.01;
    for (const w of windows) w.material.emissiveIntensity = smooth(clamp01((p - w.on) / 0.05));
    car.style.filter = `brightness(${num('car').toFixed(3)})`;
    return a.p === 0 && u === 0 ? a.name : u < 0.5 ? a.name : b.name;
  }

  function hide() {
    card.hidden = true;
    count.hidden = true;
    line.style.opacity = 0;
  }

  return {
    arrive, stopAt, counts, log, dist, speed, duration,
    get said() { return said; },

    // 곡이 출발할 때. 지금 풍경 시각(time)과 곡 시각(s)으로 차가 멈출 풍경 시각을 정해 집을 세워 둔다.
    start(s, time) {
      ticks.forEach((o) => o.stop());
      ticks = counts.filter((c) => c.at > s).map((c) => tick(c.at));
      said = 0;
      awake = false;
      log.counts.length = 0;
      scenery.setHome(time + dist(stopAt) - dist(s));
    },
    // 다시 출발하기 전, 곡을 고르기 전: 오후로 돌아가고 집을 치운다.
    reset() {
      ticks.forEach((o) => o.stop());
      ticks = [];
      scenery.setHome(null);
      hide();
      daylight(0);
    },
    // 결과를 보여 줘도 되는 곡 시각(초): 차가 멈추고 도착 대사를 다 한 뒤
    get doneAt() { return stopAt + (awake ? AWAKE_AFTER : 0) + LAST_LINE; },

    // s: 곡 시각(초), good: 놓친 노트가 적었는지(두 번째 대사)
    // 지금 하늘의 이름(늦은 오후, 노을 …)과 곡 제목. 엽서에 쓴다.
    get scene() { return lastScene; },
    title,
    update(s, good) {
      const scene = daylight(forced ?? clamp01(s / duration));
      lastScene = scene;
      // 곡 정보 카드
      card.hidden = s >= CARD_UNTIL + CARD_FADE;
      // 출발하면 0.8초 동안 떠오르고, CARD_UNTIL부터 CARD_FADE 동안 사라진다.
      const rise = clamp01(s / CARD_RISE);
      card.style.opacity = Math.min(rise, clamp01(1 - (s - CARD_UNTIL) / CARD_FADE)).toFixed(3);
      card.style.transform = `translateY(${((1 - rise) ** 2 * 14).toFixed(1)}px)`;
      // 카운트다운
      const c = counts.findLast((c) => s >= c.at && s < c.at + beat);
      count.hidden = !c;
      if (c) {
        if (count.textContent !== String(c.n)) {
          count.textContent = c.n;
          log.counts.push({ n: c.n, at: s, expected: c.at });
        }
        const u = (s - c.at) / beat;
        count.style.opacity = (0.95 * (1 - 0.6 * u * u)).toFixed(3);
        count.style.transform = `scale(${(1.15 - 0.15 * u).toFixed(3)})`;
      } else {
        count.textContent = '';
      }
      // 판정선: 카운트다운 전에 나타나고, 마지막 판정 뒤 사라진다. 어두워질수록 조금 밝게.
      const show = clamp01((s - LINE_IN[0]) / (LINE_IN[1] - LINE_IN[0])) * (1 - clamp01((s - arrive) / 1.5));
      line.style.opacity = (show * (0.55 + 0.35 * clamp01(s / duration))).toFixed(3);
      // 도착 대사
      if (said === 0 && s >= stopAt) {
        said = 1;
        awake = good();
        feedback.speak(LINES.arrive, s * 1000, (awake ? AWAKE_AFTER : LAST_LINE) * 1000);
      }
      if (said === 1 && awake && s >= stopAt + AWAKE_AFTER) {
        said = 2;
        feedback.speak(LINES.awake, s * 1000, LAST_LINE * 1000);
      }
      return scene;
    },
    hide,
    // 개발용: p(0~1)의 하늘로 고정한다. null이면 곡 시각을 따른다.
    force(p) { forced = p; return daylight(p ?? 0); },
  };
}
