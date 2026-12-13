import * as THREE from 'three';
import { createScenery, LOOK_AHEAD, MAX_ASPECT } from './scenery.js';
import { DRIVE, LINE } from './road.js';
import { drawCar } from './car.js';
import { loadChart, summarizeChart } from './chart.js';
import { createNotes } from './notes.js';
import { loadSong } from './song.js';
import { createSignal } from './signal.js';
import { createMoose } from './moose.js';
import { createGiant } from './giant.js';
import { createFlyers } from './flyers.js';
import { createPerch } from './perch.js';
import { createTraffic } from './traffic.js';
import { createJudge } from './judge.js';
import { createFeedback } from './feedback.js';
import { createDaylight, createJourney, parseSource, setWeather } from './journey.js';
import { createLook } from './look.js';
import { LOW } from './quality.js';
import { createRest } from './rest.js';
import { createPhotos, MAX as MAX_PHOTOS } from './photos.js';
import { createSettings } from './settings.js';
import { createWeather, WEATHERS, WEATHER_NOTES } from './weather.js';

const CHART_URL = 'songs/small-towns/chart-easy.osu'; // difficulty 1.4로 다시 만든 쉬운 채보(개선 목록 17번)
const debug = new URLSearchParams(location.search).has('debug');

const canvas = document.getElementById('view');
const rings = document.getElementById('rings');
const car = document.getElementById('car');
const menu = document.getElementById('menu');
const message = document.getElementById('message');
const info = document.getElementById('debug');
const clock = document.getElementById('clock');
const prints = document.getElementById('prints');
const nag = document.getElementById('nag');
const resultBox = document.getElementById('result');
const elements = {
  sky: document.getElementById('sky'), car, card: document.getElementById('card'), count: document.getElementById('count'),
  line: document.getElementById('line'),
};
elements.line.style.left = `${LINE * 100}%`; // 판정선(창에 비친 세로선)
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
// 해상도: 화면 배율대로 그리되(최대 2), 배율 1인 화면도 1.5배로 그려 줄여서 가장자리를 매끈하게 한다(4-4단계).
// 휴대폰(LOW)은 화면 픽셀 1배로 그린다(예전 1.5배. 그릴 점이 약 2.25분의 1).
// 사용자: "로딩이 엄청 오래 걸리고 플레이하니까 휴대폰 발열이 좀 생기는데" → "휴대폰만 가볍게"(2026-12-10).
// 풍경이 원래 뿌옇고 부드러워 차이가 작고, 글자와 차 내부는 HTML·SVG라 그대로 선명하다. 빛 번짐 같은 효과는 그대로 둔다.
renderer.setPixelRatio(LOW ? 1 : Math.min(Math.max(devicePixelRatio, 1.5), 2));
// 해 그림자(부드러운 가장자리). 그림자 지도는 scenery.js에서 정한다.
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;

const FOV = 40;
const scene = new THREE.Scene();
let signal = null; // 9단계 신호등(카메라를 만든 뒤에 만든다)
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1500);
signal = createSignal(scene, camera, document.getElementById('signal-glow'));
const traffic = createTraffic(scene, camera); // 7단계 지나가는 차
// 창밖을 정면이 아니라 차의 앞쪽(왼쪽)으로 비스듬히 본다. 길이 왼쪽 먼 곳으로 모인다.
camera.position.set(0, 2.2, 0);
camera.rotation.set(-0.069, LOOK_AHEAD, 0, 'YXZ'); // 지평선이 창문 위에서 42% 높이에 온다.
const scenery = createScenery(scene);
const moose = createMoose(scene, camera, scenery); // 비 오는 날 먼 곳의 말코손바닥사슴
const giant = createGiant(scenery, camera); // 비 오는 날 산 너머의 거인
const flyers = createFlyers(scenery, camera); // 하늘을 가로지르는 새 떼(맑은 날)와 용(비 오는 날)
const perch = createPerch(scene, camera, scenery); // 맑은 날, 신호에 선 차 앞 전선에서 날아오르는 새들
// 사실적인 하늘과 빛, 다듬기(look.js). 곡을 불러오기 전에도 늦은 오후의 하늘로 그린다.
const look = createLook(renderer, scene, camera, { low: LOW });
// 날씨(6단계): 창밖 빗줄기, 창 유리의 빗방울, 빗소리
const weather = createWeather({ scene, canvas: document.getElementById('drops'), low: LOW });
createDaylight(scenery, look)(0);

let song = null;
let notes = null;
let judge = null;
let feedback = null;
let journey = null;
let rest = null; // 긴 쉬는 구간의 사진 찍기, 과자 먹기
let photos = null; // 창밖 사진과 도착 엽서
let settings = null; // 차 내부 설정(음량, 박자 보정, 화질)
let photoRect = { x: 0, y: 0, w: 1, h: 1 }; // 사진에 담을 창밖 영역(CSS px)
let coasting = false; // 음악이 끝났지만 차가 아직 멈추는 중이거나 도착 대사를 하는 중
let parked = false; // 집 앞에 멈춰 있다(다시 출발할 때까지 풍경이 움직이지 않는다)
let skip = 0; // 개발용: 곡을 이 초부터 시작한다(longWay.skip = 125)
let worst = 0; // 개발용: 판정 시각의 중심 차이 최댓값(px)

// 창 유리(창문 내리기). v: 0 닫힘 ~ 1 다 내림. 창 모양을 따라 비스듬히 내려간다.
const pane = document.getElementById('pane');
let glassAt = null, glassOpen = 0;
let glassDrawn = null; // 마지막으로 그린 창문 열림 정도. 같으면 다시 그리지 않는다(매 프레임 큰 SVG를 고치면 GPU를 많이 쓴다).
function setGlass(v) {
  glassOpen = v;
  if (!glassAt || v === glassDrawn) return;
  glassDrawn = v;
  const { fill, edge } = glassAt(v);
  pane.querySelector('.fill').setAttribute('d', fill);
  pane.querySelector('.edge').setAttribute('d', edge);
  pane.style.visibility = v >= 1 ? 'hidden' : '';
  weather.open = v; // 창문을 내리면 유리의 빗방울도 함께 내려간다
}

const gearEl = document.getElementById('gear');
const winEl = document.getElementById('winsw');
// 주행거리계(점수): 좋음 +2, 괜찮음 +1, 놓쳐도 깎이지 않는다. 숫자 바퀴가 굴러 올라간다.
const odoEl = document.getElementById('odo');
const DIGITS = 5;
let DRUM = 22; // 숫자 한 칸 높이(px). 계기 높이에 맞춰 resize에서 정한다(index.html의 --drum)
const drums = Array.from({ length: DIGITS }, () => {
  const d = document.createElement('span');
  d.className = 'drum';
  d.innerHTML = `<i>${[...'01234567890'].join('<br>')}</i>`;
  odoEl.querySelector('.drums').append(d);
  return d.firstChild;
});
let odoShown = 0, odoTarget = -1;
const scoreOf = (c) => 2 * c.good + c.ok;
function drawOdo(v) {
  for (let i = 0; i < DIGITS; i++) {
    const unit = 10 ** i, below = v % unit;
    let pos = Math.floor(v / unit) % 10;
    if (i === 0) pos = v % 10;
    else if (below > unit - 1) pos += below - (unit - 1); // 아래 자리가 9에서 넘어갈 때 함께 굴러간다
    drums[DIGITS - 1 - i].style.transform = `translateY(${(-pos * DRUM).toFixed(2)}px)`;
  }
}
drawOdo(0);
let wave = null; // 곡의 소리 크기(진행 표시용, 0~1)
let carProgress = () => {};
// 로딩 화면(6-1단계 2번): 내려받는 동안 창틀의 가는 줄이 채워지고, 곡을 불러오면 파형이 왼쪽부터 그려진다.
let loadedPart = 0, carShown = () => {}, revealAt = null;
const REVEAL = 1400; // 파형이 다 그려지는 시간(ms)
function resize() {
  // 휴대폰 브라우저는 화면을 돌린 직후나 주소창이 나타날 때 크기가 늦게 바뀐다. 아래 resizeSoon이 조금 뒤에 다시 맞춘다
  // (2026-12-10, 실제 휴대폰에서 조작부가 화면 아래로 잘림).
  const w = Math.max(innerWidth, 1), h = Math.max(innerHeight, 1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // 아주 넓은 창에서는 세로 시야를 줄여 풍경의 끝이 보이지 않게 한다.
  const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * Math.min(1, MAX_ASPECT / camera.aspect);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tan));
  camera.updateProjectionMatrix();
  const { outline, glass, panel, progress, shown, clock: spot } = drawCar(car, w, h, camera, wave);
  Object.assign(clock.style, { width: `${spot.bw}px`, height: `${spot.bh}px`, fontSize: `${spot.bh * 0.62}px`, transform: spot.transform });
  carProgress = progress;
  carShown = shown;
  if (!wave) carProgress(loadedPart);
  else if (revealAt !== null) carShown((performance.now() - revealAt) / REVEAL);
  glassAt = glass;
  glassDrawn = null; // 창 크기가 바뀌면 다시 그린다
  // 설정 단추: 창틀과 같은 평면에 놓인 판처럼 원근 투영해 붙인다(가까운 오른쪽이 조금 크고, 가로선이 창틀과 같은 점으로 모인다).
  const p = panel();
  gearEl.style.width = `${p.bw.toFixed(1)}px`;
  gearEl.style.height = `${p.bh.toFixed(1)}px`;
  gearEl.style.transform = p.transform;
  winEl.style.width = `${p.win.bw.toFixed(1)}px`;
  winEl.style.height = `${p.win.bh.toFixed(1)}px`;
  winEl.style.transform = p.win.transform;
  Object.assign(odoEl.style, { width: `${p.odo.bw.toFixed(1)}px`, height: `${p.odo.bh.toFixed(1)}px`, transform: p.odo.transform });
  DRUM = Math.max(10, Math.round(p.odo.bh * 0.9));
  odoEl.style.setProperty('--drum', `${DRUM}px`);
  drawOdo(odoShown);
  // 사진 영역: 창 가운데쯤의 3:2 영역(차 내부는 따로 그리므로 찍히지 않는다)
  const ph = Math.min(h * 0.78, (w * 0.8) / 1.5);
  photoRect = { x: Math.max(0, w * 0.6 - ph * 0.75), y: Math.max(0, h * 0.44 - ph / 2), w: ph * 1.5, h: ph };
  pane.setAttribute('viewBox', `0 0 ${w} ${h}`);
  setGlass(glassOpen);
  // 창 유리는 창 윤곽 안에만 보인다(창문을 내리면 창 아래로 들어가 사라진다).
  document.getElementById('glass').style.clipPath = `polygon(${outline.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`;
  feedback?.resize(w, h, renderer.getPixelRatio());
  weather.resize(w, h, renderer.getPixelRatio());
  if (notes) {
    notes.resize(outline, w, h, renderer.getPixelRatio());
    if (debug) worst = Math.max(...notes.measure().map((r) => r.px));
    if (song && song.state !== 'idle') planTraffic(); // 노트 자리가 바뀌었으니 차 시각도 다시
  }
}
// 화면을 돌린 뒤 크기가 늦게 정해지는 브라우저가 있어, 돌린 뒤 조금 있다가 한 번 더 맞춘다.
let settleTimer = 0;
function resizeSoon() {
  resize();
  clearTimeout(settleTimer);
  settleTimer = setTimeout(resize, 400);
}
addEventListener('resize', resizeSoon);
addEventListener('orientationchange', resizeSoon);
window.visualViewport?.addEventListener('resize', resizeSoon);
resize();
// 휴대폰 세로 화면에서는 안내만 보이므로(index.html #rotate) 곡이 흐르고 있으면 멈춘다.
const portraitPhone = matchMedia('(orientation: portrait) and (max-width: 599px)');
portraitPhone.addEventListener('change', () => { if (portraitPhone.matches) pause(); });

// 메뉴(6단계): 처음 화면(제목, 플레이, 설정) → 날씨 고르기 → 출발. 멈춤, 도착, 설정 화면도 같은 자리에 나온다.
const titleEl = document.getElementById('title');
const heading = document.getElementById('heading');
const items = document.getElementById('items');
const quote = document.getElementById('quote');
const settingsBox = document.getElementById('settings');
let view = 'title', backTo = 'title';
function showMenu(next, text = '') {
  if (next === 'settings' && view !== 'settings') backTo = view;
  view = next;
  menu.hidden = false;
  menu.scrollTop = 0;
  titleEl.hidden = next !== 'title';
  settingsBox.hidden = next !== 'settings';
  album.hidden = next !== 'arrived' || !photos?.shots.length;
  resultBox.hidden = next !== 'arrived';
  heading.textContent = { weather: '어떤 날 달릴까요?', pause: '잠시 멈췄어요', error: '시작할 수 없어요' }[next] ?? '';
  heading.hidden = !heading.textContent;
  menu.classList.toggle('arrived', next === 'arrived');
  // 처음 화면(과 거기서 연 설정)에서는 설정 단추를 감추고, 플레이를 누르면 나온다(사용자 요청).
  gearEl.hidden = next === 'title' || (next === 'settings' && backTo === 'title');
  // 도착하면 창문 스위치는 쓸 일이 없고, 낮은 화면에서 사진 상자를 가려서 감춘다(2026-12-10).
  winEl.hidden = gearEl.hidden || next === 'arrived';
  odoEl.hidden = gearEl.hidden;
  document.body.classList.toggle('front', gearEl.hidden);
  if (next === 'title' && song) carProgress(0); // 처음 화면의 파형은 아직 아무 데도 지나지 않은 모습 // 진행 표시도 같이 감춘다
  quote.hidden = next !== 'arrived';
  message.textContent = text;
  message.hidden = !text;
  const ready = !!song;
  const list = {
    title: [[ready ? '플레이' : '불러오는 중…', () => showMenu('weather'), !ready], ['설정', () => showMenu('settings'), !ready]],
    weather: [
      ...Object.entries(WEATHERS).map(([k, label]) => [label, () => go(k).catch(fail), false, WEATHER_NOTES[k]]),
      ['뒤로', () => showMenu(parked ? 'arrived' : 'title')],
    ],
    pause: [['이어서 달리기', () => resume().catch(fail)], ['설정', () => showMenu('settings')]],
    arrived: [['다시 출발하기', () => showMenu('weather')], ['처음 화면으로', () => showMenu('title')]],
  }[next] ?? [];
  items.replaceChildren(...list.map(([label, act, off, note]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (note) b.append(Object.assign(document.createElement('small'), { textContent: note })); // 버튼 아래 작은 설명
    b.disabled = !!off;
    b.addEventListener('click', () => { b.blur(); act(); });
    return b;
  }));
}
settingsBox.querySelector('.back').addEventListener('click', () => showMenu(backTo));

function pause() {
  if (song?.state !== 'playing') return;
  song.pause();
  showMenu('pause');
}

async function resume() {
  if (song?.state !== 'paused') return;
  await song.resume();
  menu.hidden = true;
}

// 고른 날씨로 출발한다.
async function go(kind) {
  if (!song || song.state !== 'idle') return;
  setWeather(kind);
  weatherKind = kind;
  scenery.setWet(kind === 'rain');
  weather.set(kind, song.ctx);
  giant.setAudio(song.ctx); // 거인 발소리
  // 첫 물체가 화면 밖에서 들어올 시간을 남기고 시작한다. 그 시간에 따라 물체 자리가 바뀌므로 몇 번 맞춰 본다.
  let lead = 0.1;
  for (let k = 0; k < 4; k++) {
    notes.setPhase(DRIVE * (time + lead));
    const need = notes.leadTime() + 0.3;
    if (need <= lead) break;
    lead = need;
  }
  parked = false;
  journey.reset();
  await song.play(lead, skip);
  songTime = song.time();
  // 풍경은 곡보다 먼저 달리고 있었으므로, 그만큼 밀린 자리의 물체에 노트를 붙인다.
  notes.setPhase(DRIVE * (time - songTime));
  planTraffic();
  if (debug) worst = Math.max(...notes.measure().map((r) => r.px));
  judge.reset();
  odoShown = 0;
  odoTarget = -1;
  drawOdo(0);
  feedback.reset();
  photos.reset();
  rest.reset();
  winEl.classList.remove('on');
  journey.start(songTime, time);
  menu.hidden = true;
}

function fail(e) {
  console.error(e);
  showMenu('error', e.message);
}

// 차 내부 설정 단추(5단계): 달리는 중이면 멈추고 설정 창을 연다. 메뉴가 떠 있으면 설정 창을 열고 닫는다.
const gear = document.getElementById('gear');
gear.addEventListener('click', () => {
  gear.blur(); // 눌린 채로 두면 스페이스 키가 이 단추를 다시 누른다
  if (!settings) return;
  if (song?.state === 'playing') {
    pause();
    showMenu('settings');
  } else if (!menu.hidden) {
    showMenu(view === 'settings' ? backTo : 'settings');
  }
});

// 창문 스위치: 창문을 반쯤 내리거나 올린다(바람 소리, 빗소리가 커지고 유리의 빗방울이 사라진다).
winEl.addEventListener('click', () => {
  winEl.blur();
  if (!rest) return;
  const on = rest.toggleWindow();
  winEl.classList.toggle('on', on);
  winEl.setAttribute('aria-label', on ? '창문 올리기' : '창문 내리기');
  winEl.title = winEl.getAttribute('aria-label');
});

addEventListener('keydown', (e) => {
  if (e.repeat || e.target.closest?.('#menu button') || (e.code !== 'Space' && e.code !== 'Escape')) return;
  e.preventDefault();
  if (song?.state === 'playing') pause();
  else if (song?.state === 'paused') resume().catch(fail);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

// 클릭과 Z, X 키. 누른 순간의 곡 시각으로 판정한다(이벤트가 일어난 시각만큼 되돌린다).
const playing = () => song?.state === 'playing' && menu.hidden && judge;
const eventTime = (e) => song.time() * 1000 - Math.max(0, performance.now() - e.timeStamp);
const KEYS = ['KeyZ', 'KeyX'];
addEventListener('pointermove', (e) => {
  if (playing()) judge.move(e.clientX, e.clientY, eventTime(e));
  else judge?.move(e.clientX, e.clientY);
});
// 손가락마다 따로 센다(두 손가락으로 동시에 두 노트를 칠 수 있다).
const finger = (e) => `pointer:${e.pointerId}`;
addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !playing() || e.target.closest?.('#rest, #gear, #winsw')) return; // 사진 찍기 단추, 설정 단추, 창문 스위치는 판정하지 않는다
  judge.press(finger(e), eventTime(e), e.clientX, e.clientY);
});
function lift(e) {
  if (!judge) return;
  // 멈춘 동안 뗀 것은 판정하지 않고 누름만 푼다.
  if (playing()) judge.release(finger(e), eventTime(e));
  else judge.drop(finger(e));
}
addEventListener('pointerup', (e) => { if (e.button === 0) lift(e); });
// 휴대폰에서 브라우저가 터치를 가져가면 손을 뗀 것으로 본다.
addEventListener('pointercancel', lift);
addEventListener('keydown', (e) => {
  if (!KEYS.includes(e.code) || e.repeat || !playing()) return;
  judge.press(e.code, eventTime(e));
});
addEventListener('keyup', (e) => {
  if (!KEYS.includes(e.code) || !judge) return;
  if (playing()) judge.release(e.code, eventTime(e));
  else judge.drop(e.code);
});

let time = 0; // 풍경의 시각(초)
let life = 0; // 동물이 움직이는 시계(초)
let weatherKind = 'clear'; // 고른 날씨(비 오는 날에만 말코손바닥사슴, moose.js)
let songTime = 0;
let last = performance.now();
// 120Hz 화면에서도 1초에 60번만 그린다(GPU를 절반만 쓰게). 판정은 곡의 시각을 따르므로 그대로다.
const FRAME = 1000 / 60;
let drawnAt = 0;
renderer.setAnimationLoop((now) => {
  if (now - drawnAt < FRAME - 2) return;
  drawnAt = now;
  if (revealAt !== null) {
    const k = (performance.now() - revealAt) / REVEAL;
    carShown(1 - (1 - Math.min(1, k)) ** 2);
    if (k >= 1) revealAt = null;
  }
  const state = song?.state ?? 'idle';
  // 다른 탭에 다녀와도 풍경이 갑자기 건너뛰지 않게 한다.
  const step = Math.min(Math.max(now - last, 0), 100) / 1000;
  const before = time;
  if (state === 'playing' || coasting) {
    // 달리는 동안은 풍경도 음악의 시각으로 움직인다. 마지막 판정 뒤에는 속도를 줄여 멈춘다(달린 거리).
    // 음악이 먼저 끝나도 차가 멈추고 도착 대사를 마칠 때까지 같은 빠르기로 시계를 이어 간다.
    const t = state === 'playing' ? song.time() : songTime + step;
    time += Math.max(0, journey.dist(t) - journey.dist(songTime));
    songTime = t;
  } else if (state !== 'paused' && !parked) {
    time += step;
  }
  last = now;
  // 동물(양 떼)은 차가 서 있어도 움직이고, 멈춤 메뉴에서만 멈춘다.
  if (state !== 'paused') life += step;
  scenery.update(time, life);
  // 신호등: 달리는 동안만. 초록불은 출발하기 조금 전에 켜진다.
  if (journey && (state === 'playing' || state === 'paused' || coasting)) {
    signal.update(time, journey.haltAt, journey.halt && songTime >= journey.halt.go - 0.3 ? 'green' : 'red', journey.halted(songTime));
    moose.update(time, journey.haltAt, life, weatherKind === 'rain');
    giant.update(time, journey.haltAt, life, weatherKind === 'rain');
    flyers.update(time, journey.haltAt, life, weatherKind === 'rain');
    perch.update(time, journey.haltAt, songTime, journey.halt, weatherKind !== 'rain');
  } else {
    signal?.hide();
    moose.hide();
    giant.hide();
    flyers.hide();
    perch.hide();
    traffic.hide();
  }
  weather.update(state === 'paused' ? 0 : step, DRIVE * (time - before));
  if (state === 'playing') judge.update(songTime * 1000);
  if (state === 'playing' || state === 'paused' || coasting) {
    notes.update(songTime * 1000);
    journey.update(songTime, goodRun);
    const score = scoreOf(judge.counts());
    if (score !== odoTarget) { odoTarget = score; odoEl.setAttribute('aria-label', `달린 거리 ${score}`); }
    if (odoShown !== score) {
      odoShown = Math.min(score, odoShown + Math.max(0.5, (score - odoShown) * 6) * step); // 천천히 굴러 따라간다
      drawOdo(odoShown);
    }
    song.muffle(state === 'paused' ? 0 : journey.halted(songTime));
    traffic.update(songTime, journey.dist, song.ctx);
    carProgress(songTime / song.buffer.duration);
    // 창문을 내리면 유리에 비친 판정선도 그만큼 옅어진다.
    elements.line.style.opacity *= rest.update(songTime, state === 'playing');
    feedback.draw(songTime * 1000);
    const c = Math.max(0, songTime);
    const shown = `${Math.floor(c / 60)}:${String(Math.floor(c % 60)).padStart(2, '0')}`;
    if (clock.textContent !== shown) clock.textContent = shown; // 초가 바뀔 때만
    if (clock.hidden) clock.hidden = false;
  }
  if (coasting && songTime >= journey.doneAt) {
    coasting = false;
    parked = true;
    showResult();
  }
  scenery.lockShadow(); // 그림자 칸을 물체와 함께 민다(전봇대 그림자 흔들림)
  look.render(notes?.overlay);
  // 사진은 풍경을 그린 바로 뒤에 찍어야 캔버스가 비어 있지 않다.
  photos?.grab(photoRect, renderer.getPixelRatio());
  if (debug && notes) {
    info.textContent = `${state}  ${songTime.toFixed(3)}s  노트 ${notes.playable.length}개 (화면 ${notes.liveCount})`
      + `\n판정 시각의 중심 차이 최대 ${worst.toFixed(4)}px  출력 지연 ${(song.latency * 1000).toFixed(1)}ms`;
  }
});

// 주소 끝에 ?debug를 붙이면 콘솔에서 확인할 수 있다.
if (debug) {
  info.hidden = false;
  // 예: longWay.summarizeChart(await longWay.loadChart('tests/basic.osu'))
  window.longWay = {
    THREE, scene, camera, renderer, scenery, look, drawCar, loadChart, summarizeChart, traffic, moose, giant, flyers, perch,
    get song() { return song; },
    get notes() { return notes; },
    get judge() { return judge; },
    get feedback() { return feedback; },
    get journey() { return journey; },
    get rest() { return rest; },
    get photos() { return photos; },
    get songTime() { return songTime; },
    get time() { return time; },
    get skip() { return skip; },
    set skip(s) { skip = s; },
    // 곡 진행률 p(0~1)의 하늘과 빛으로 바꾼다(멈춰 있을 때 화면을 찍어 보는 용도).
    daylight: (p) => journey.force(p),
  };
}

// 놓친 노트가 25% 이하이면 도착할 때 대사를 하나 더 한다(결정 O).
// 곡을 n 구간으로 나눠 구간마다 소리 크기(RMS)를 0~1로(가장 큰 구간이 1). 작은 소리도 보이게 제곱근으로 펴 준다.
function loudness(buffer, n) {
  const data = buffer.getChannelData(0), size = Math.floor(data.length / n), out = [];
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = i * size; j < (i + 1) * size; j += 16) sum += data[j] * data[j];
    out.push(Math.sqrt(sum / (size / 16)));
  }
  const max = Math.max(...out) || 1;
  return out.map((v) => Math.sqrt(v / max));
}

// 지나가는 차의 시각을 고른다(창 크기에 따라 노트 자리가 달라 출발할 때와 창 크기가 바뀔 때)
function planTraffic() {
  if (!journey || !notes) return;
  traffic.plan({ notes, dist: journey.dist, from: 6, to: journey.arrive - 4, skip: journey.halt, w: innerWidth, h: innerHeight });
}

function goodRun() {
  const c = judge.counts();
  return c.total ? c.miss / c.total <= 0.25 : true;
}

function showResult() {
  const c = judge.counts();
  feedback.reset();
  feedback.draw(0);
  journey.hide();
  rest.reset();
  winEl.classList.remove('on');
  clock.hidden = true;
  resultBox.textContent = `달린 거리 ${scoreOf(c)}km · 좋음 ${c.good} · 괜찮음 ${c.ok} · 놓침 ${c.miss}`;
  showMenu('arrived');
  if (photos.shots.length) develop('film');
}

// 도착 엽서: 찍은 사진을 고른 화풍으로 바꿔 보여 주고 저장할 수 있게 한다(모델은 여기서만 돈다).
const album = document.getElementById('album');
let developing = 0;
async function develop(style) {
  const id = ++developing;
  album.hidden = false;
  album.querySelectorAll('[data-style]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.style === style)));
  const cardsBox = album.querySelector('.cards'), status = album.querySelector('.status');
  const total = photos.shots.length, name = photos.styles[style].name;
  let done = 0;
  const say = (text, busy) => {
    status.textContent = text;
    status.classList.toggle('busy', busy);
  };
  // 로딩 표시(개선 목록 30번): 찍은 사진을 흐릿하게 깔고 빛이 지나가는 "현상 중" 자리를 먼저 놓고,
  // 한 장씩 끝나는 대로 엽서로 바꾼다. 움직임은 CSS(transform)라 모델이 도는 동안에도 멈추지 않는다.
  const figures = photos.shots.map((shot, i) => {
    const figure = document.createElement('figure');
    const frame = document.createElement('div');
    frame.className = 'developing';
    frame.style.setProperty('--tilt', `${[-2, 1.5, -1][i % 3]}deg`);
    const raw = document.createElement('img');
    raw.src = shot.image.toDataURL('image/jpeg', 0.7);
    raw.alt = '';
    const label = document.createElement('span');
    label.textContent = '현상 중';
    frame.append(raw, label);
    figure.append(frame);
    return figure;
  });
  cardsBox.replaceChildren(...figures);
  say(`${name} 화풍 모델을 불러오는 중… (처음 한 번은 조금 걸려요)`, true);
  try {
    await photos.develop(style, journey.title, {
      ready() {
        if (id === developing) say(`${name} 화풍으로 현상하는 중… (0/${total})`, true);
      },
      each(i, card) {
        if (id !== developing) return;
        const url = card.toDataURL('image/png');
        const img = document.createElement('img');
        img.src = url;
        img.alt = `창밖 사진 ${i + 1}`;
        img.className = 'fresh';
        img.style.setProperty('--tilt', `${[-2, 1.5, -1][i % 3]}deg`);
        const save = document.createElement('a');
        save.href = url;
        save.download = `the-long-way-home-${style}-${i + 1}.png`;
        save.className = 'save';
        save.textContent = '저장';
        figures[i].replaceChildren(img, save);
        done = i + 1;
        if (done < total) say(`${name} 화풍으로 현상하는 중… (${done}/${total})`, true);
      },
    });
    if (id !== developing) return;
    say('화풍 바꾸기 모델(Magenta)로 현상했어요. 저장을 누르면 기기에 저장돼요.', false);
  } catch (e) {
    console.error(e);
    if (id === developing) say(`현상하지 못했어요: ${e.message}`, false);
  }
}
album.querySelectorAll('[data-style]').forEach((b) => b.addEventListener('click', () => develop(b.dataset.style)));

async function load() {
  const chart = await loadChart(CHART_URL);
  const folder = CHART_URL.slice(0, CHART_URL.lastIndexOf('/') + 1);
  const loaded = await loadSong(folder + encodeURIComponent(chart.audioFilename), (p) => carProgress((loadedPart = p)));
  notes = createNotes(chart, scene, camera, rings, {
    onShift: (shift) => scenery.setRowShift(shift),
    onPlace: (list, phase) => scenery.setFree(list, phase),
  });
  if (notes.playable.length === 0) throw new Error('플레이할 노트가 없습니다.');
  song = loaded;
  wave = loudness(song.buffer, 72);
  settings = createSettings(settingsBox, song);
  feedback = createFeedback({ canvas: prints, bubble: nag, ctx: song.ctx });
  judge = createJudge(notes, {
    // 판정 글자는 그 순간 노트(끄는 노트는 점)의 고리 바로 위에 뜬다.
    result: (i, result, t) => {
      feedback.result(result, t);
      const c = notes.ringAt(i, t);
      // 위쪽 공간이 모자라면(전선 노트) 고리 아래에 띄운다.
      feedback.label(result, c.x, c.y - c.r - 10 < 40 ? c.y + c.r + 30 : c.y - c.r - 10, t);
    },
    early: (i, t) => {
      const c = notes.ringAt(i, t);
      feedback.label('early', c.x, c.y - c.r - 10 < 40 ? c.y + c.r + 30 : c.y - c.r - 10, t);
    },
    // 누른 순간 그 노트의 고리 가운데에 손가락 끝 자국(키보드로 쳐도 노트 자리에 남는다)
    hit: (i, t) => {
      const c = notes.ringAt(i, t);
      feedback.tap(c.x, c.y, t);
    },
    stray: (x, y, t) => feedback.stray(x, y, t),
  });
  const sourceRes = await fetch(folder + 'source.txt').catch(() => null);
  const source = parseSource(sourceRes?.ok ? await sourceRes.text() : '');
  journey = createJourney({ scenery, song, notes, chart, source, feedback, elements, look });
  journey.force(null); // 늦은 오후의 하늘
  photos = createPhotos({ view: canvas, sky: elements.sky, flash: document.getElementById('flash'), ctx: song.ctx });
  rest = createRest({
    els: {
      box: document.getElementById('rest'), photoButton: document.getElementById('rest-photo'),
      glass: setGlass, line: elements.line,
    },
    ctx: song.ctx,
    camera: { get count() { return photos.count; }, max: MAX_PHOTOS, take: (s) => photos.take(s, journey.scene) },
  });
  // 음악이 끝나면 판정을 마무리하고, 차가 멈추고 도착 대사를 마치면(루프에서) 결과를 보여 준다.
  song.onEnd = () => {
    judge.end(songTime * 1000);
    notes.clear();
    coasting = true;
  };
  resize();
  revealAt = performance.now(); // 파형이 왼쪽부터 그려진다
  carShown(0);
  // 사용자(휴대폰에서 해 보고): 끄는 노트도 노트 자리를 정확히 눌러야 하는 줄 알았다 → "슬라이더는 안내 문구만 쓰자"
  showMenu('title', '빛나는 물체가 창의 세로선을 지날 때 화면 아무 데나 클릭(또는 Z, X 키, 터치) · 스페이스 키로 잠시 멈춤\n길게 빛나는 줄은 끝날 때까지 누르고 있기만 하면 돼요. 손가락으로 따라가지 않아도 괜찮아요.');
}
showMenu('title', '잠시만 기다려 주세요');
load().catch(fail);
