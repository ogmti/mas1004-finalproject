import * as THREE from 'three';
import { DRIVE } from './road.js';

// 날씨(6단계, 2026-12-08 사용자 결정): 같은 곡과 길을 맑은 날이나 비 오는 날로 달린다.
// 비 오는 날: 흐린 하늘과 약한 햇빛, 가까워진 안개, 창밖 빗줄기, 창 유리의 빗방울, 젖은 도로, 빗소리.
export const WEATHERS = { clear: '맑은 날', rain: '비 오는 날' };
// 날씨를 고를 때 버튼 아래에 보이는 설명(2026-12-10). 맑은 날은 실제 풍경, 비 오는 날은 어릴 적 창밖을 보며 상상하던 것들이 섞인 풍경.
// 사용자: "흐린 날에는 어린 시절 바깥을 보며 상상한 것들이 눈 앞에 자리하게 됩니다 ~~ 이런 느낌으로" (이름은 "비 오는 날 그대로")
export const WEATHER_NOTES = {
  clear: '창밖 풍경이 음악에 맞춰 흘러가요',
  rain: '어릴 적 창밖을 보며 상상하던 것들이 안개 너머를 지나가요',
};

const grey = new THREE.Color();
// 색을 같은 밝기의 회색 쪽으로 당긴다(조금 푸르게).
function overcast(color, amount, dim = 1) {
  const l = color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
  grey.setRGB(l * 0.95, l * 0.98, l * 1.06);
  return color.lerp(grey, amount).multiplyScalar(dim);
}

// journey.js가 섞은 하늘과 빛(mixed)을 비 오는 날로 바꾼다.
export function rainyLook(o) {
  // 6-1단계 8번(사용자: 풍경이 너무 흐려서 안 예쁨): 회색을 덜 섞고, 안개를 덜 당기고, 풀과 나무 색을 살린다.
  for (const key of ['zen', 'hor', 'ground', 'cLit', 'cShade']) overcast(o.sky[key], 0.62, 0.9);
  o.sky.glow.multiplyScalar(0.12);
  o.sky.sunCol.setRGB(0, 0, 0); // 해가 보이지 않는다
  o.cov = 0.1; // 거의 다 구름이지만 밝고 어두운 결이 보이게(셰이더에서 cov가 낮을수록 구름이 많다)
  o.k *= 0.85;
  o.env *= 1.15;
  o.hemi *= 1.35;
  o.sun *= 0.22;
  o.fogNear *= 0.6;
  o.fogFar *= 0.55;
  o.exposure *= 1.04;
  o.bloom *= 0.8;
  o.rayK = 0;
  o.sat *= 0.94;
  o.vig += 0.05;
}
export const rainyColor = (color) => overcast(color, 0.7, 0.85);
// 비 오는 날의 햇빛: 노을빛(주황, 붉은색)이 젖은 도로에 붉은 띠로 비치지 않게 흐린 하늘빛으로
export const rainySun = (color) => overcast(color, 0.9, 1);

// 창밖 빗줄기: 카메라 앞 상자 안을 떨어지는 짧은 선. 차가 달리면 뒤(+x)로 비스듬히 흐른다.
const FALL = 9; // m/s
const BOX = { x: [-48, 22], y: [-0.2, 14], z: [-2.5, -42] };
function createStreaks(scene, low) {
  const n = low ? 450 : 1000; // 6-1단계: 조금 줄였다(처음 1600, 낮은 화질 700)
  const pos = new Float32Array(n * 6);
  const drops = [];
  let wind = 0;
  const r = (a, b) => a + Math.random() * (b - a);
  for (let i = 0; i < n; i++) drops.push({ x: r(...BOX.x), y: r(...BOX.y), z: r(...BOX.z) });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
    color: 0xd4dce6, transparent: true, opacity: 0.26, depthWrite: false,
  }));
  lines.frustumCulled = false;
  lines.visible = false;
  scene.add(lines);
  return {
    set visible(v) { lines.visible = v; },
    // 창문을 내린 정도(0~1): 바람이 들어와 빗줄기가 더 비스듬히 날린다
    set wind(v) { wind = v; },
    // dt: 실제 초, move: 그동안 풍경이 움직인 거리(m)
    update(dt, move) {
      if (!lines.visible) return;
      const fall = FALL * dt;
      // 선의 길이는 한 프레임이 아니라 일정한 시간(0.06초) 동안 지나간 길이(멈춰 있어도 보이게)
      const vx = dt > 0 ? move / dt : 0;
      const lx = vx * 0.06 * (1 + 1.5 * wind), ly = FALL * 0.06;
      drops.forEach((d, i) => {
        d.x += move;
        d.y -= fall;
        if (d.y < BOX.y[0] || d.x > BOX.x[1]) {
          d.y = BOX.y[1] - Math.random() * 2;
          d.x = r(...BOX.x);
          d.z = r(...BOX.z);
        }
        const k = i * 6;
        pos[k] = d.x; pos[k + 1] = d.y; pos[k + 2] = d.z;
        pos[k + 3] = d.x - lx; pos[k + 4] = d.y + ly; pos[k + 5] = d.z;
      });
      geo.attributes.position.needsUpdate = true;
    },
  };
}

// 창 유리의 빗방울(2D 캔버스, 창 윤곽 안). 노트 고리(#rings)보다 아래에 그려서 노트를 가리지 않는다.
// 6-1단계(사용자: "점과 선을 함께 연결해놓은 상태라서 … 징그럽게 느껴지기 때문에 빗방울 더 자연스럽게 바꾸고 수를 줄이고"):
// 꼬리(선)를 없앴다. 둥근 방울이 천천히 맺혔다가 사라지고, 가끔 하나가 뒤(오른쪽) 아래로 미끄러진다.
// 성능: 방울은 흐릿한 모양이라 배율 1로 그린다(레티나 2배로 매 프레임 다시 그리면 큰 화면에서 프레임이 떨어졌다).
function createDrops(canvas, low) {
  const g = canvas.getContext('2d');
  let w = 1, h = 1;
  const drops = [];
  let open = 0; // 창문을 내린 정도(0~1)
  let drawn = -1; // 마지막으로 그린 투명도(멈춰 있을 때 다시 그리지 않으려고)
  // 방울 그림: 가운데는 거의 투명하고 아래 가장자리가 살짝 어둡고 위쪽에 작은 빛
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 48;
  {
    const s = sprite.getContext('2d');
    const body = s.createRadialGradient(24, 21, 2, 24, 24, 22);
    body.addColorStop(0, 'rgba(235,240,245,0.05)');
    body.addColorStop(0.75, 'rgba(210,218,226,0.12)');
    body.addColorStop(0.93, 'rgba(50,55,65,0.18)');
    body.addColorStop(1, 'rgba(50,55,65,0)');
    s.fillStyle = body;
    s.beginPath(); s.arc(24, 24, 22, 0, Math.PI * 2); s.fill();
    s.fillStyle = 'rgba(255,255,255,0.45)';
    s.beginPath(); s.ellipse(18, 16, 4, 2.6, -0.5, 0, Math.PI * 2); s.fill();
  }
  const MAX = low ? 40 : 70;
  const BORN = low ? 4 : 7; // 1초에 새로 맺히는 방울 수
  return {
    resize(width, height) {
      w = width; h = height;
      canvas.width = Math.round(w);
      canvas.height = Math.round(h);
      drawn = -1;
    },
    set open(v) { open = v; },
    clear() { drops.length = 0; g.clearRect(0, 0, canvas.width, canvas.height); drawn = -1; },
    // dt: 실제 초, speed: 차의 빠르기(0~1)
    update(dt, speed) {
      const alpha = 1 - open;
      if (dt === 0 && alpha === drawn) return; // 멈춰 있으면 그대로 둔다
      if (drops.length < MAX && Math.random() < dt * BORN) {
        drops.push({ x: Math.random() * w, y: Math.random() * h, r: 1.6 + Math.random() ** 2 * 3.2,
          age: 0, life: 6 + Math.random() * 10, slide: Math.random() < 0.12, vy: 0, wob: Math.random() * 6 });
      }
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.age += dt;
        if (d.slide && d.age > 1.5) {
          // 미끄러지는 방울: 천천히 빨라지고, 차가 빠를수록 뒤로 비스듬히. 좌우로 조금 흔들린다.
          d.vy = Math.min(d.vy + dt * 25, 55);
          d.x += (40 * speed + Math.sin(d.age * 3 + d.wob) * 6) * dt;
          d.y += d.vy * dt;
        }
        if (d.age > d.life || d.y > h + 10 || d.x > w + 10) drops.splice(i, 1);
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      drawn = alpha;
      if (alpha <= 0.01) return;
      for (const d of drops) {
        // 맺힐 때 0.6초 동안 커지고, 끝나기 2초 전부터 옅어진다(마른다)
        const grow = Math.min(1, d.age / 0.6);
        g.globalAlpha = alpha * Math.min(1, (d.life - d.age) / 2) * grow;
        const s = d.r * 2.4 * (0.6 + 0.4 * grow);
        const tall = d.slide && d.vy > 0 ? 1.18 : 1; // 미끄러질 때 살짝 길쭉하게
        g.drawImage(sprite, d.x - s / 2, d.y - s * tall / 2, s, s * tall);
      }
      g.globalAlpha = 1;
    },
  };
}

// 빗소리: 걸러 낸 잡음을 계속 튼다. 차 안에서 듣는 것처럼 높은 소리를 깎는다.
function createSound(ctx) {
  let src = null, gain = null, lowpass = null, level = 0;
  // 사용자: "비오는 날 빗소리도 더 줄여도 될거같아 차 실내에 있는거니까 빗소리가 더 먹먹하게 들려야 맞을듯"
  // 창이 닫혀 있으면 작고 낮게(지붕과 유리 너머로 들리는 소리), 창을 내리면 커지고 밝아진다.
  const GAIN = 0.085, OPEN_GAIN = 2.6; // 닫힘 음량, 다 내렸을 때 배수
  const cut = (v) => 520 * 9 ** v; // 저음만 남기는 필터: 닫힘 520Hz ~ 다 내림 약 4700Hz
  return {
    start() {
      if (src) return;
      const len = ctx.sampleRate * 3;
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = buf.getChannelData(c);
        let last = 0;
        for (let i = 0; i < len; i++) {
          // 가끔 굵은 빗방울이 지붕에 떨어지는 소리
          const tap = Math.random() < 0.0009 ? (Math.random() * 2 - 1) * 3 : 0;
          last = last * 0.6 + (Math.random() * 2 - 1) * 0.4;
          d[i] = last + tap;
        }
      }
      src = new AudioBufferSourceNode(ctx, { buffer: buf, loop: true });
      const low = lowpass = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: cut(level) });
      const high = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 70 });
      gain = new GainNode(ctx, { gain: 0 });
      gain.gain.linearRampToValueAtTime(GAIN * (1 + OPEN_GAIN * level), ctx.currentTime + 1.5);
      src.connect(high).connect(low).connect(gain).connect(ctx.master ?? ctx.destination);
      src.start();
    },
    // 창문을 내린 정도(0~1): 빗소리가 커지고 밝아진다(차 안에서 듣던 먹먹함이 줄어든다)
    set open(v) {
      level = v;
      if (!gain) return;
      gain.gain.setTargetAtTime(GAIN * (1 + OPEN_GAIN * v), ctx.currentTime, 0.1);
      lowpass.frequency.setTargetAtTime(cut(v), ctx.currentTime, 0.1);
    },
    stop() {
      if (!src) return;
      const s = src, g = gain;
      src = gain = null;
      g.gain.cancelScheduledValues(ctx.currentTime);
      g.gain.setValueAtTime(g.gain.value, ctx.currentTime);
      g.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.8);
      s.stop(ctx.currentTime + 0.85);
    },
  };
}

// scene: 3D 장면, canvas: 창 유리의 빗방울 캔버스, low: 낮은 화질
export function createWeather({ scene, canvas, low }) {
  const streaks = createStreaks(scene, low);
  const drops = createDrops(canvas, low);
  let kind = 'clear', sound = null;
  return {
    get kind() { return kind; },
    set(k, ctx) {
      kind = k;
      streaks.visible = k === 'rain';
      if (k !== 'rain') drops.clear();
      if (ctx && !sound) sound = createSound(ctx);
      if (k === 'rain') sound?.start(); else sound?.stop();
    },
    resize: drops.resize,
    set open(v) { drops.open = v; streaks.wind = v; if (sound) sound.open = v; },
    // dt: 실제 초, move: 그동안 풍경이 움직인 거리(m)
    update(dt, move) {
      if (kind !== 'rain') return;
      streaks.update(dt, move);
      drops.update(dt, dt > 0 ? Math.min(1, move / dt / DRIVE) : 0);
    },
  };
}
