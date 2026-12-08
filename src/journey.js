import * as THREE from 'three';
import { SKY_KEYS } from './look.js';
import { rainyColor, rainyLook, rainySun } from './weather.js';
import { findRests } from './rest.js';

// 한 곡 동안의 여행: 출발할 때 곡 정보와 카운트다운, 오후에서 밤까지 바뀌는 하늘, 집 앞에 멈추는 도착.
// 모두 곡의 시각(초)만 따르므로 일시정지하면 함께 멈춘다. 노트와 판정에는 손대지 않는다.
// 9단계 신호등: 첫 쉬는 구간에서 서서히 서고(SLOW), 잠깐 서 있다가(WAIT), 출발해 덜 간 거리를 다음 노트 전에 메운다.
// 물체 간격이 7m, 22m, 120m로 달라 멈춘 거리를 간격의 배수로 맞출 수 없어서, 사용자 결정: "출발 후 따라잡기".
const SLOW = 1.5; // 서는 데 걸리는 시간(초)
const WAIT = 1.4; // 서 있는 시간(초)
const MIN_GO = 4; // 따라잡을 시간이 이보다 짧으면 멈추지 않는다
const STOP = 4; // 마지막 판정이 끝난 뒤 차가 멈추기까지 걸리는 시간(초)
const LAST_JUDGE = 0.16; // 마지막 노트 끝에서 판정이 끝나기까지(판정 창 ok, judge.js)
const CARD_UNTIL = 5; // 곡 정보 카드가 보이는 곡 시각(초). 그 뒤 CARD_FADE 동안 사라진다.
const CARD_FADE = 0.8;
const CARD_RISE = 0.8; // 곡 정보 카드가 떠오르는 시간(초)
// 도착 소리(사용자: "마지막 집에 다 왔다 말풍선도 그냥 빼자 그대신 깜빡이 키는 소리나 도착한걸 알 수 있는 소리들을 채우자"):
// 차가 서기 시작하면 깜빡이 딸깍 소리, 서면 깜빡이를 끄고 기어를 넣는 소리, 시동이 꺼지며 잦아드는 엔진 소리, 마지막에 안전띠 푸는 소리.
const BLINK = 0.42; // 깜빡이 한 번(초)
const AFTER_STOP = 2.4; // 차가 서고 결과가 나오기까지(초)
const LINE_IN = [4.5, 6]; // 판정선이 나타나는 곡 시각(카운트다운 전에)

// 곡 진행률 p에 따른 장면(결정 M: 완전한 밤까지). 사이는 부드럽게 섞는다.
// sky: 사진 뒤에 까는 하늘 그라데이션(photos.js) / hemiSky·hemiGround: 하늘빛 색 / sunY: 해의 높이
// (해는 처음부터 조금 낮게, 더 빨리 산 뒤로 진다: 초반 빛이 너무 강하다는 사용자 의견, 2026-12-08)
// mountains: 먼 산, 가까운 산, 들판 너머 언덕 / car: 차 안 밝기 / stars: 별 밝기 / 하늘과 빛의 나머지는 아래 LOOKS
const SCENES = [
  { p: 0, name: '늦은 오후', sky: ['#7fa3b5', '#c9c3b0', '#f3cfa0', '#f2b583', '#f2b583'],
    hemiSky: '#ffe8cc', hemiGround: '#8a6a50', sunY: 64,
    cloud: '#fbe3c8', mountains: ['#b58f86', '#a08468', '#9a8a4c'], car: 1, stars: 0 },
  { p: 0.45, name: '노을', sky: ['#6d86a8', '#c9a294', '#f2a679', '#ec9263', '#ec9263'],
    hemiSky: '#ffd2a6', hemiGround: '#7d5a48', sunY: 16,
    cloud: '#f5c2a0', mountains: ['#a87a7c', '#93705e', '#8a7c48'], car: 0.95, stars: 0 },
  { p: 0.8, name: '해 질 녘', sky: ['#47507e', '#7e6a92', '#cf8484', '#c47a74', '#c47a74'],
    hemiSky: '#c49cb4', hemiGround: '#54404a', sunY: -30,
    cloud: '#c597a4', mountains: ['#6c5470', '#5c4a5c', '#5d5646'], car: 0.8, stars: 0 },
  { p: 0.92, name: '저녁', sky: ['#222d4e', '#3d406a', '#655a80', '#544a64', '#544a64'],
    hemiSky: '#8a8cb8', hemiGround: '#363040', sunY: -40,
    cloud: '#6c6888', mountains: ['#3c3654', '#332e44', '#3a3a36'], car: 0.65, stars: 0.55 },
  { p: 1, name: '밤', sky: ['#0c1228', '#151c3a', '#232a4a', '#202336', '#202336'],
    hemiSky: '#5c6c9c', hemiGround: '#1c1a24', sunY: -40,
    cloud: '#323852', mountains: ['#1a1e32', '#161828', '#1f211e'], car: 0.55, stars: 1 },
].map((s) => ({ ...s, sky: s.sky.map((c) => new THREE.Color(c)), mountains: s.mountains.map((c) => new THREE.Color(c)),
  ...Object.fromEntries(['hemiSky', 'hemiGround', 'cloud'].map((k) => [k, new THREE.Color(s[k])])) }));
const SKY_STOPS = [0, 24, 42, 54, 100];

// 사실적인 하늘과 빛(look.js, plan.md 결정 9~12). SCENES와 같은 p에 하나씩, 사이는 부드럽게 섞는다.
// sky: 하늘 셰이더의 색(천정, 지평선, 해 둘레 빛, 해, 땅, 구름 밝은 쪽·그늘), cov: 구름 양, k: 하늘 밝기
// env: 하늘이 물체를 비추는 정도, hemi·sun: 빛 세기, sunColor: 햇빛 색, dir: 햇빛이 오는 방향
// fogK: 안개 색(지평선 색에 곱함), fogNear·fogFar: 안개 거리
// 다듬기: exposure 밝기, th 빛 번짐이 시작되는 밝기, bloom 빛 번짐, rayK 빛줄기, sat 채도, aoK 맞닿은 곳 그늘, vig 가장자리 어둡게
// 밤에는 효과를 줄이고(빛줄기 없음, 그늘·가장자리 약하게) 전체를 조금 밝게 한다(결정 10).
const LOOKS = [
  { sky: { zen: '#3d6db0', hor: '#f3c08e', glow: '#ffbf7a', sunCol: '#fff1d0', ground: '#b99a74', cLit: '#fff0dc', cShade: '#a08c96' }, cov: 0.42, k: 0.9,
    env: 0.55, hemi: 0.3, sun: 3.4, sunColor: '#ffd3a0', dir: [-60, 26, -30], fogK: 0.9, fogNear: 70, fogFar: 1000,
    exposure: 0.95, th: 1.2, bloom: 0.2, rayK: 0.45, sat: 1.15, aoK: 0.8, vig: 0.25 },
  { sky: { zen: '#334f8a', hor: '#f59a5e', glow: '#ff8c4a', sunCol: '#ffd9a8', ground: '#a8735a', cLit: '#ffc49a', cShade: '#7d5f78' }, cov: 0.4, k: 0.95,
    env: 0.5, hemi: 0.25, sun: 3.0, sunColor: '#ff9e5e', dir: [-65, 22, -32], fogK: 0.85, fogNear: 60, fogFar: 800,
    exposure: 0.95, th: 1.1, bloom: 0.25, rayK: 0.6, sat: 1.15, aoK: 0.8, vig: 0.25 },
  { sky: { zen: '#2a3566', hor: '#c97a72', glow: '#d8705a', sunCol: '#ff9a70', ground: '#6a4e52', cLit: '#c48a90', cShade: '#4c3c58' }, cov: 0.45, k: 1,
    env: 0.65, hemi: 0.35, sun: 1.0, sunColor: '#ff7d5c', dir: [-70, 18, -35], fogK: 0.9, fogNear: 50, fogFar: 750,
    exposure: 1.2, th: 1.2, bloom: 0.3, rayK: 0.3, sat: 1.1, aoK: 0.7, vig: 0.22 },
  { sky: { zen: '#121c40', hor: '#4a4470', glow: '#5a4a78', sunCol: '#000000', ground: '#2a2638', cLit: '#5a5878', cShade: '#22243c' }, cov: 0.5, k: 1,
    env: 0.85, hemi: 0.42, sun: 0.55, sunColor: '#9fa8e0', dir: [30, 40, -20], fogK: 1, fogNear: 45, fogFar: 720,
    exposure: 1.45, th: 1.3, bloom: 0.3, rayK: 0, sat: 1.0, aoK: 0.65, vig: 0.2 },
  { sky: { zen: '#0d1838', hor: '#3a3a62', glow: '#4a4670', sunCol: '#000000', ground: '#24243a', cLit: '#4c4d70', cShade: '#1c1f36' }, cov: 0.5, k: 1,
    env: 0.9, hemi: 0.45, sun: 0.7, sunColor: '#9fb2ea', dir: [30, 40, -20], fogK: 1, fogNear: 40, fogFar: 700,
    exposure: 1.6, th: 1.4, bloom: 0.3, rayK: 0, sat: 1.0, aoK: 0.6, vig: 0.18 },
].map((l) => ({ ...l, sky: Object.fromEntries(SKY_KEYS.map((k) => [k, new THREE.Color(l.sky[k])])), sunColor: new THREE.Color(l.sunColor) }));
SCENES.forEach((s, i) => { s.look = LOOKS[i]; });
// 지금 날씨(weather.js). 하늘과 빛을 섞은 뒤 비 오는 날이면 흐리게 바꾼다.
let weather = 'clear';
export function setWeather(w) { weather = w; }

const LOOK_NUMS = ['cov', 'k', 'env', 'hemi', 'sun', 'fogK', 'fogNear', 'fogFar', 'exposure', 'th', 'bloom', 'rayK', 'sat', 'aoK', 'vig'];
const MOUNTAIN_HAZE = [0.45, 0.3, 0.12]; // 먼 산일수록 지평선 색에 더 묻힌다

const smooth = (u) => u * u * (3 - 2 * u);
const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

// source.txt의 "곡:", "만든 사람:" 줄
export function parseSource(text) {
  const get = (key) => text.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))?.[1].trim() ?? '';
  return { title: get('곡'), artist: get('만든 사람') };
}

// 풍경의 하늘과 빛을 진행률 p(0~1)에 맞춘다(곡을 불러오기 전에도 쓴다). 섞은 두 장면과 비율을 돌려준다.
export function createDaylight(scenery, look) {
  const { fog, hemi, sunLight, sun, stars, clouds, mountains, windows } = scenery.sky;
  const mixed = { sky: Object.fromEntries(SKY_KEYS.map((k) => [k, new THREE.Color()])) };
  const sunAt = new THREE.Vector3(), dir = new THREE.Vector3(), haze = new THREE.Color();
  return (p) => {
    let k = 0;
    while (k < SCENES.length - 2 && p > SCENES[k + 1].p) k++;
    const a = SCENES[k], b = SCENES[k + 1];
    const u = smooth(clamp01((p - a.p) / (b.p - a.p)));
    const num = (key) => a[key] + (b[key] - a[key]) * u;
    const col = (key, target) => target.lerpColors(a[key], b[key], u);
    const A = a.look, B = b.look;
    for (const key of SKY_KEYS) mixed.sky[key].lerpColors(A.sky[key], B.sky[key], u);
    for (const key of LOOK_NUMS) mixed[key] = A[key] + (B[key] - A[key]) * u;
    if (weather === 'rain') rainyLook(mixed);
    col('hemiSky', hemi.color);
    col('hemiGround', hemi.groundColor);
    hemi.intensity = mixed.hemi;
    sunLight.color.lerpColors(A.sunColor, B.sunColor, u);
    if (weather === 'rain') rainySun(sunLight.color);
    sunLight.intensity = mixed.sun;
    dir.set(...A.dir.map((x, i) => x + (B.dir[i] - x) * u)).normalize();
    sunLight.position.copy(sunLight.target.position).addScaledVector(dir, 250);
    fog.color.copy(mixed.sky.hor).multiplyScalar(mixed.fogK);
    fog.near = mixed.fogNear;
    fog.far = mixed.fogFar;
    sun.position.y = num('sunY');
    sun.updateWorldMatrix(true, false);
    look.aimSun(sun.getWorldPosition(sunAt));
    look.set(mixed, p);
    col('cloud', clouds.color);
    // 비 오는 날의 구름은 안개를 받지 않으므로 흐린 하늘(지평선 색)에 가깝게 맞춘다.
    if (weather === 'rain') clouds.color.lerp(haze.copy(mixed.sky.hor).multiplyScalar(1.08), 0.8);
    haze.copy(mixed.sky.hor).multiplyScalar(0.85);
    mountains.forEach((m, i) => {
      m.color.lerpColors(a.mountains[i], b.mountains[i], u);
      if (weather === 'rain') rainyColor(m.color);
      m.color.lerp(haze, MOUNTAIN_HAZE[i] ?? 0.2);
    });
    stars.material.opacity = weather === 'rain' ? 0 : num('stars'); // 비 오는 밤엔 별이 구름에 가린다
    stars.visible = stars.material.opacity > 0.01;
    for (const w of windows) {
      // 비 오는 날엔 처음부터 집 창문에 불이 켜져 있다(6-1단계 8번, 사용자 결정)
      const on = weather === 'rain' ? 1 : smooth(clamp01((p - w.on) / 0.05));
      w.material.emissiveIntensity = on;
      for (const [light, max] of w.light ?? []) light.intensity = on * max;
      for (const [sprite, max] of w.glow ?? []) sprite.material.opacity = on * max;
    }
    return { a, b, u };
  };
}

export function createJourney({ scenery, song, notes, chart, source, feedback, elements, look }) {
  const { sky, car, card, count, line } = elements;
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
  let sounds = []; // 도착 소리 { at, play, done }
  let shownSky = '';
  let haltAt = null; // 차가 신호에 서 있는 풍경 시각(signal.js)
  let forced = null; // 개발용: 곡 시각 대신 이 진행률의 하늘을 그린다
  const log = { counts: [] }; // 개발용: 카운트다운 숫자가 바뀐 곡 시각

  // 신호에 서는 구간. 첫 쉬는 구간(rest.js) 하나만, 따라잡을 시간이 넉넉할 때.
  const rest = findRests(notes.playable)[0];
  const halt = rest && rest.to - rest.from - SLOW - WAIT >= MIN_GO
    ? { from: rest.from, go: rest.from + SLOW + WAIT, to: rest.to } : null;
  const GO = halt ? halt.to - halt.go : 1;
  const LOSS = SLOW / 2 + WAIT; // 서고 서 있는 동안 덜 간 거리(초)
  const BOOST = 1 + (2 * LOSS) / GO; // 출발 뒤 속도 = 부드러운 출발 + BOOST·sin²(πu): 다 달리면 덜 간 거리를 메운다
  const sm = (u) => u * u * (3 - 2 * u);
  // 신호 때문에 덜 간 거리(초). 구간 밖에서는 0이다.
  function lag(s) {
    if (!halt || s <= halt.from || s >= halt.to) return 0;
    if (s < halt.from + SLOW) { const u = (s - halt.from) / SLOW; return SLOW * (u ** 3 - u ** 4 / 2); }
    if (s < halt.go) return SLOW / 2 + (s - halt.from - SLOW);
    const u = (s - halt.go) / GO;
    return LOSS + GO * (u - (u ** 3 - u ** 4 / 2) - BOOST * (u / 2 - Math.sin(2 * Math.PI * u) / (4 * Math.PI)));
  }
  // 신호에 선 정도(0 달림 ~ 1 섬): 물속 소리, 신호등 불빛에 쓴다.
  function halted(s) {
    if (!halt || s <= halt.from || s >= halt.to) return 0;
    if (s < halt.from + SLOW) return sm((s - halt.from) / SLOW);
    if (s < halt.go) return 1;
    return 1 - sm(Math.min(1, (s - halt.go) / 1.2));
  }

  // 차가 달린 거리(초 단위, 속도 1로 달린 시간). 멈추기 시작하면 속도가 1에서 0으로 부드럽게 준다.
  // 신호에 선 동안 덜 간 거리(lag)를 뺀다.
  const dist = (s) => travel(s) - lag(s);
  function travel(s) {
    if (s <= arrive) return s;
    const u = Math.min((s - arrive) / STOP, 1);
    return arrive + STOP * (u - u ** 3 + u ** 4 / 2); // 속도 1 - (3u² - 2u³)의 적분
  }
  const speed = (s) => (s <= arrive ? 1 : 1 - smooth(Math.min((s - arrive) / STOP, 1)));

  // 도착 소리들. 모두 짧게 합성한다(파일을 쓰지 않는다).
  function out() { return song.ctx.master ?? song.ctx.destination; }
  function burst(freq, q, gain, len, at = 0) {
    const ctx = song.ctx, when = ctx.currentTime + at;
    const n = Math.round(ctx.sampleRate * len), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
    const src = new AudioBufferSourceNode(ctx, { buffer: buf });
    const band = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: freq, Q: q });
    const g = new GainNode(ctx, { gain });
    src.connect(band).connect(g).connect(out());
    src.start(when);
  }
  function tone(freq, gain, len, at = 0, type = 'sine', to = freq) {
    const ctx = song.ctx, when = ctx.currentTime + at;
    const osc = new OscillatorNode(ctx, { type, frequency: freq });
    osc.frequency.exponentialRampToValueAtTime(to, when + len);
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(gain, when + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, when + len);
    osc.connect(g).connect(out());
    osc.start(when);
    osc.stop(when + len + 0.05);
  }
  function arrival() {
    const list = [];
    // 깜빡이: 서기 시작할 때부터 설 때까지 딸깍-딸깍(높고 낮은 소리를 번갈아)
    for (let t = arrive + 0.3, i = 0; t < stopAt + 0.4; t += BLINK, i++) {
      list.push({ at: t, play: () => burst(i % 2 ? 1900 : 2600, 9, 0.5, 0.035) });
    }
    // 깜빡이 끄는 소리(조금 큰 딸깍), 기어를 P에 넣는 소리(묵직한 철컥)
    list.push({ at: stopAt + 0.45, play: () => burst(1500, 4, 0.7, 0.05) });
    list.push({ at: stopAt + 0.75, play: () => { burst(500, 2, 0.6, 0.09); burst(1100, 3, 0.3, 0.06, 0.05); } });
    // 시동 끄기: 낮게 잦아드는 엔진 소리
    list.push({ at: stopAt + 1.1, play: () => tone(70, 0.09, 1.1, 0, 'sawtooth', 30) });
    // 안전띠 푸는 소리(딸깍 + 스르륵)
    list.push({ at: stopAt + 1.9, play: () => { burst(3200, 6, 0.6, 0.03); burst(5000, 1, 0.12, 0.35, 0.06); } });
    return list.map((e) => ({ ...e, done: false }));
  }

  function tick(at) {
    const ctx = song.ctx;
    const when = song.startAt + at;
    const osc = new OscillatorNode(ctx, { type: 'triangle', frequency: 1320 });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(0.05, when + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.07);
    osc.connect(gain).connect(ctx.master ?? ctx.destination);
    osc.start(when);
    osc.stop(when + 0.08);
    return osc;
  }

  // p(0~1)에 맞춰 하늘과 빛, 차 안 밝기를 바꾼다.
  const paint = createDaylight(scenery, look);
  const mix = new THREE.Color();
  function daylight(p) {
    const { a, b, u } = paint(p);
    const css = `linear-gradient(${a.sky.map((c, i) => { mix.lerpColors(c, b.sky[i], u); if (weather === 'rain') rainyColor(mix); return `#${mix.getHexString()} ${SKY_STOPS[i]}%`; }).join(', ')})`;
    if (css !== shownSky) sky.style.background = shownSky = css;
    car.style.filter = `brightness(${(a.car + (b.car - a.car) * u).toFixed(3)})`;
    return a.p === 0 && u === 0 ? a.name : u < 0.5 ? a.name : b.name;
  }

  function hide() {
    card.hidden = true;
    count.hidden = true;
    line.style.opacity = 0;
  }

  return {
    arrive, stopAt, counts, log, dist, speed, duration, halt, halted,
    get haltAt() { return haltAt; },

    // 곡이 출발할 때. 지금 풍경 시각(time)과 곡 시각(s)으로 차가 멈출 풍경 시각을 정해 집을 세워 둔다.
    start(s, time) {
      ticks.forEach((o) => o.stop());
      ticks = counts.filter((c) => c.at > s).map((c) => tick(c.at));
      sounds = arrival();
      log.counts.length = 0;
      scenery.setHome(time + dist(stopAt) - dist(s));
      haltAt = halt ? time + dist(halt.from + SLOW) - dist(s) : null;
    },
    // 다시 출발하기 전, 곡을 고르기 전: 오후로 돌아가고 집을 치운다.
    reset() {
      ticks.forEach((o) => o.stop());
      ticks = [];
      scenery.setHome(null);
      haltAt = null;
      hide();
      daylight(0);
    },
    // 결과를 보여 줘도 되는 곡 시각(초): 차가 멈추고 도착 대사를 다 한 뒤
    get doneAt() { return stopAt + AFTER_STOP; },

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
      // 도착 소리: 그 시각을 지날 때 한 번(건너뛰어 많이 지났으면 내지 않는다). 일시정지하면 함께 멈춘다.
      for (const e of sounds) {
        if (!e.done && s >= e.at) {
          e.done = true;
          if (s - e.at < 0.25) e.play();
        }
      }
      return scene;
    },
    hide,
    // 개발용: p(0~1)의 하늘로 고정한다. null이면 곡 시각을 따른다.
    force(p) { forced = p; return daylight(p ?? 0); },
  };
}
