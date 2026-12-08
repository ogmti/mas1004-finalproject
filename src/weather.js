import * as THREE from 'three';
import { DRIVE } from './road.js';

// 날씨(6단계, 2026-12-08 사용자 결정): 같은 곡과 길을 맑은 날이나 비 오는 날로 달린다.
// 비 오는 날: 흐린 하늘과 약한 햇빛, 가까워진 안개, 창밖 빗줄기, 창 유리의 빗방울, 젖은 도로, 빗소리.
export const WEATHERS = { clear: '맑은 날', rain: '비 오는 날' };

const grey = new THREE.Color();
// 색을 같은 밝기의 회색 쪽으로 당긴다(조금 푸르게).
function overcast(color, amount, dim = 1) {
  const l = color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
  grey.setRGB(l * 0.95, l * 0.98, l * 1.06);
  return color.lerp(grey, amount).multiplyScalar(dim);
}

// journey.js가 섞은 하늘과 빛(mixed)을 비 오는 날로 바꾼다.
export function rainyLook(o) {
  for (const key of ['zen', 'hor', 'ground', 'cLit', 'cShade']) overcast(o.sky[key], 0.78, 0.82);
  o.sky.glow.multiplyScalar(0.12);
  o.sky.sunCol.setRGB(0, 0, 0); // 해가 보이지 않는다
  o.cov = 0.02; // 하늘 전체가 구름(셰이더에서 cov가 낮을수록 구름이 많다)
  o.k *= 0.85;
  o.env *= 1.15;
  o.hemi *= 1.35;
  o.sun *= 0.22;
  o.fogNear *= 0.35;
  o.fogFar *= 0.3;
  o.exposure *= 0.97;
  o.bloom *= 0.8;
  o.rayK = 0;
  o.sat *= 0.78;
  o.vig += 0.05;
}
export const rainyColor = (color) => overcast(color, 0.7, 0.85);

// 창밖 빗줄기: 카메라 앞 상자 안을 떨어지는 짧은 선. 차가 달리면 뒤(+x)로 비스듬히 흐른다.
const FALL = 9; // m/s
const BOX = { x: [-48, 22], y: [-0.2, 14], z: [-2.5, -42] };
function createStreaks(scene, low) {
  const n = low ? 700 : 1600;
  const pos = new Float32Array(n * 6);
  const drops = [];
  const r = (a, b) => a + Math.random() * (b - a);
  for (let i = 0; i < n; i++) drops.push({ x: r(...BOX.x), y: r(...BOX.y), z: r(...BOX.z) });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
    color: 0xd4dce6, transparent: true, opacity: 0.32, depthWrite: false,
  }));
  lines.frustumCulled = false;
  lines.visible = false;
  scene.add(lines);
  return {
    set visible(v) { lines.visible = v; },
    // dt: 실제 초, move: 그동안 풍경이 움직인 거리(m)
    update(dt, move) {
      if (!lines.visible) return;
      const fall = FALL * dt;
      // 선의 길이는 한 프레임이 아니라 일정한 시간(0.06초) 동안 지나간 길이(멈춰 있어도 보이게)
      const vx = dt > 0 ? move / dt : 0;
      const lx = vx * 0.06, ly = FALL * 0.06;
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

// 창 유리의 빗방울(2D 캔버스, 창 윤곽 안). 작은 방울이 붙어 있다가, 커지면 바람에 밀려 뒤(오른쪽)로 비스듬히 흘러내린다.
// 노트 고리(#rings)보다 아래에 그려서 노트를 가리지 않는다.
function createDrops(canvas, low) {
  const g = canvas.getContext('2d');
  let w = 1, h = 1, dpr = 1;
  const drops = [];
  let open = 0; // 창문을 내린 정도(0~1)
  // 방울 그림(크기별로 미리 그려 둔다): 가장자리가 어둡고 위쪽에 작은 빛
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  {
    const s = sprite.getContext('2d');
    const body = s.createRadialGradient(30, 28, 4, 32, 32, 30);
    body.addColorStop(0, 'rgba(235,240,245,0.10)');
    body.addColorStop(0.7, 'rgba(200,210,220,0.18)');
    body.addColorStop(0.92, 'rgba(40,45,55,0.35)');
    body.addColorStop(1, 'rgba(40,45,55,0)');
    s.fillStyle = body;
    s.beginPath(); s.arc(32, 32, 30, 0, Math.PI * 2); s.fill();
    s.fillStyle = 'rgba(255,255,255,0.75)';
    s.beginPath(); s.ellipse(24, 21, 6, 4, -0.5, 0, Math.PI * 2); s.fill();
  }
  const MAX = low ? 140 : 260;
  return {
    resize(width, height, ratio) {
      w = width; h = height; dpr = Math.min(ratio, low ? 1 : 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    },
    set open(v) { open = v; },
    clear() { drops.length = 0; g.clearRect(0, 0, canvas.width, canvas.height); },
    // dt: 실제 초, speed: 차의 빠르기(0~1), raining: 새 방울이 생기는지
    update(dt, speed, raining) {
      if (raining && drops.length < MAX) {
        const born = dt * (low ? 18 : 32);
        const count = Math.min(6, Math.floor(born) + (Math.random() < born % 1 ? 1 : 0));
        for (let k = 0; k < count; k++) {
          drops.push({ x: Math.random() * w, y: Math.random() * h, r: 1.5 + Math.random() ** 3 * 5, vx: 0, vy: 0, trail: [] });
        }
      }
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        // 큰 방울만 흘러내린다. 차가 빠를수록 뒤(오른쪽)로 많이 밀린다.
        if (d.r > 4.2) {
          d.vy = Math.min(d.vy + dt * 60, 90);
          d.vx = 140 * speed;
          d.x += d.vx * dt; d.y += d.vy * dt;
          d.r -= dt * 0.6; // 흐르며 조금씩 남기고 작아진다
          d.trail.push([d.x, d.y]);
          if (d.trail.length > 14) d.trail.shift();
        } else if (raining && Math.random() < dt * 0.15) {
          d.r += 0.6; // 다른 방울과 합쳐지는 것처럼 가끔 커진다
        }
        if (d.y > h + 10 || d.x > w + 10 || d.r < 1) drops.splice(i, 1);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const alpha = 1 - open;
      if (alpha <= 0.01) return;
      g.globalAlpha = alpha;
      g.strokeStyle = 'rgba(215,225,235,0.22)';
      g.lineCap = 'round';
      for (const d of drops) {
        if (d.trail.length > 1) {
          g.lineWidth = d.r * 0.7;
          g.beginPath();
          g.moveTo(...d.trail[0]);
          for (const p of d.trail) g.lineTo(...p);
          g.stroke();
        }
        const s = d.r * 2.2;
        g.drawImage(sprite, d.x - s / 2, d.y - s / 2, s, s * (d.r > 4.2 ? 1.15 : 1));
      }
      g.globalAlpha = 1;
    },
  };
}

// 빗소리: 걸러 낸 잡음을 계속 튼다. 차 안에서 듣는 것처럼 높은 소리를 깎는다.
function createSound(ctx) {
  let src = null, gain = null;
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
      const low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1600 });
      const high = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 180 });
      gain = new GainNode(ctx, { gain: 0 });
      gain.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 1.5);
      src.connect(high).connect(low).connect(gain).connect(ctx.master ?? ctx.destination);
      src.start();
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
    set open(v) { drops.open = v; },
    // dt: 실제 초, move: 그동안 풍경이 움직인 거리(m)
    update(dt, move) {
      if (kind !== 'rain') return;
      streaks.update(dt, move);
      drops.update(dt, dt > 0 ? Math.min(1, move / dt / DRIVE) : 0, true);
    },
  };
}
