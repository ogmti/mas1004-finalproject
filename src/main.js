import * as THREE from 'three';
import { createScenery, LOOK_AHEAD, MAX_ASPECT } from './scenery.js';
import { DRIVE } from './road.js';
import { drawCar } from './car.js';
import { loadChart, summarizeChart } from './chart.js';
import { createNotes } from './notes.js';
import { loadSong } from './song.js';
import { createJudge } from './judge.js';
import { closingLine, createFeedback } from './feedback.js';

const CHART_URL = 'songs/small-towns/chart-easy.osu'; // difficulty 1.4로 다시 만든 쉬운 채보(개선 목록 17번)
const debug = new URLSearchParams(location.search).has('debug');

const canvas = document.getElementById('view');
const rings = document.getElementById('rings');
const car = document.getElementById('car');
const menu = document.getElementById('menu');
const button = document.getElementById('start');
const message = document.getElementById('message');
const info = document.getElementById('debug');
const prints = document.getElementById('prints');
const nag = document.getElementById('nag');
const resultBox = document.getElementById('result');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.autoClear = false;

const FOV = 40;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 1500);
// 창밖을 정면이 아니라 차의 앞쪽(왼쪽)으로 비스듬히 본다. 길이 왼쪽 먼 곳으로 모인다.
camera.position.set(0, 2.2, 0);
camera.rotation.set(-0.069, LOOK_AHEAD, 0, 'YXZ'); // 지평선이 창문 위에서 42% 높이에 온다.
const scenery = createScenery(scene);

let song = null;
let notes = null;
let judge = null;
let feedback = null;
let worst = 0; // 개발용: 판정 시각의 중심 차이 최댓값(px)

function resize() {
  const w = Math.max(innerWidth, 1), h = Math.max(innerHeight, 1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // 아주 넓은 창에서는 세로 시야를 줄여 풍경의 끝이 보이지 않게 한다.
  const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * Math.min(1, MAX_ASPECT / camera.aspect);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tan));
  camera.updateProjectionMatrix();
  const { outline } = drawCar(car, w, h, camera);
  feedback?.resize(w, h, renderer.getPixelRatio());
  if (notes) {
    notes.resize(outline, w, h, renderer.getPixelRatio());
    if (debug) worst = Math.max(...notes.measure().map((r) => r.px));
  }
}
addEventListener('resize', resize);
resize();

function showMenu(label, text) {
  button.textContent = label;
  message.textContent = text;
  menu.hidden = false;
}

function pause() {
  if (song?.state !== 'playing') return;
  song.pause();
  showMenu('이어서 달리기', '잠시 멈췄어요');
}

async function go() {
  if (!song || menu.hidden) return;
  if (song.state === 'idle') {
    // 첫 물체가 화면 밖에서 들어올 시간을 남기고 시작한다. 그 시간에 따라 물체 자리가 바뀌므로 몇 번 맞춰 본다.
    let lead = 0.1;
    for (let k = 0; k < 4; k++) {
      notes.setPhase(DRIVE * (time + lead));
      const need = notes.leadTime() + 0.3;
      if (need <= lead) break;
      lead = need;
    }
    await song.play(lead);
    songTime = song.time();
    // 풍경은 곡보다 먼저 달리고 있었으므로, 그만큼 밀린 자리의 물체에 노트를 붙인다.
    notes.setPhase(DRIVE * (time - songTime));
    if (debug) worst = Math.max(...notes.measure().map((r) => r.px));
    judge.reset();
    feedback.reset();
    resultBox.hidden = true;
  } else if (song.state === 'paused') {
    await song.resume();
  } else {
    return;
  }
  menu.hidden = true;
}

function fail(e) {
  console.error(e);
  showMenu('시작할 수 없어요', e.message);
  button.disabled = true;
}

button.addEventListener('click', () => {
  button.blur();
  go().catch(fail);
});
addEventListener('keydown', (e) => {
  if (e.repeat || e.target === button || (e.code !== 'Space' && e.code !== 'Escape')) return;
  e.preventDefault();
  if (song?.state === 'playing') pause();
  else if (song?.state === 'paused') go().catch(fail);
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
addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !playing()) return;
  judge.press('mouse', eventTime(e), e.clientX, e.clientY);
});
addEventListener('pointerup', (e) => {
  if (e.button !== 0 || !judge) return;
  // 멈춘 동안 뗀 것은 판정하지 않고 누름만 푼다.
  if (playing()) judge.release('mouse', eventTime(e));
  else judge.drop('mouse');
});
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
let songTime = 0;
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const state = song?.state ?? 'idle';
  if (state === 'playing') {
    // 달리는 동안은 풍경도 음악의 시각으로 움직인다.
    const t = song.time();
    time += Math.max(0, t - songTime);
    songTime = t;
  } else if (state !== 'paused') {
    // 다른 탭에 다녀와도 풍경이 갑자기 건너뛰지 않게 한다.
    time += Math.min(Math.max(now - last, 0), 100) / 1000;
  }
  last = now;
  scenery.update(time);
  if (state === 'playing') judge.update(songTime * 1000);
  if (state === 'playing' || state === 'paused') {
    notes.update(songTime * 1000);
    feedback.draw(songTime * 1000);
  }
  renderer.clear();
  renderer.render(scene, camera);
  if (notes) {
    renderer.clearDepth();
    renderer.render(notes.overlay, camera);
  }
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
    THREE, scene, camera, renderer, scenery, drawCar, loadChart, summarizeChart,
    get song() { return song; },
    get notes() { return notes; },
    get judge() { return judge; },
    get feedback() { return feedback; },
    get songTime() { return songTime; },
  };
}

async function load() {
  const chart = await loadChart(CHART_URL);
  const folder = CHART_URL.slice(0, CHART_URL.lastIndexOf('/') + 1);
  const loaded = await loadSong(folder + encodeURIComponent(chart.audioFilename));
  notes = createNotes(chart, scene, camera, rings);
  if (notes.playable.length === 0) throw new Error('플레이할 노트가 없습니다.');
  song = loaded;
  feedback = createFeedback({ canvas: prints, bubble: nag, ctx: song.ctx });
  judge = createJudge(notes, {
    // 판정 글자는 그 순간 노트(끄는 노트는 점)의 고리 바로 위에 뜬다.
    result: (i, result, t) => {
      feedback.result(result, t);
      const c = notes.ringAt(i, t);
      // 위쪽 공간이 모자라면(전선 노트) 고리 아래에 띄운다.
      feedback.label(result, c.x, c.y - c.r - 10 < 40 ? c.y + c.r + 30 : c.y - c.r - 10, t);
    },
    early: (x, y, t) => feedback.label('early', x, y - 24, t),
    stray: (x, y, t) => feedback.stray(x, y, t),
  });
  song.onEnd = () => {
    judge.end(songTime * 1000);
    const c = judge.counts();
    notes.clear();
    feedback.reset();
    feedback.draw(0);
    resultBox.textContent = `좋음 ${c.good} · 괜찮음 ${c.ok} · 놓침 ${c.miss}\n운전석: “${closingLine(c)}”`;
    resultBox.style.whiteSpace = 'pre-line';
    resultBox.hidden = false;
    showMenu('다시 출발하기', '도착했어요');
  };
  resize();
  button.disabled = false;
  showMenu('출발하기', '고리가 꽉 찰 때 클릭(또는 Z, X 키) · 스페이스 키로 잠시 멈춤');
}
load().catch(fail);
