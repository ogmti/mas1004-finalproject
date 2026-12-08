// 창밖 사진과 도착 엽서(4-3단계). 쉬는 구간에 창문을 내리고 찍은 창밖 사진(한 곡에 MAX장)을
// 집에 도착한 뒤 화풍 바꾸기 모델로 필름 사진이나 수채화처럼 바꿔 엽서로 보여 주고, 기기에 저장할 수 있게 한다.
// 모델: Magenta.js의 임의 화풍 바꾸기(Ghiasi 외 2017). 기준 그림 한 장의 화풍을 사진에 입힌다.
// 브라우저 안에서 돌고(API 키 없음), 게임 중에는 돌리지 않는다(화면 끊김 방지). 파일은 vendor/에 있다.
export const MAX = 3;
const STYLES = {
  film: { name: '필름 사진', src: 'assets/style/film.jpg' },
  watercolor: { name: '수채화', src: 'assets/style/watercolor.jpg' },
};
const STRENGTH = 0.8; // 화풍을 입히는 정도(1이면 기준 그림에 가깝다)
const PHOTO = { w: 480, h: 320 }; // 찍은 사진의 크기(px)
const CARD = { pad: 22, foot: 58 }; // 엽서의 여백과 아래 글자 칸

const loadImage = (src) => new Promise((ok, no) => {
  const image = new Image();
  image.onload = () => ok(image);
  image.onerror = () => no(new Error(`그림을 불러올 수 없습니다: ${src}`));
  image.src = src;
});
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// 모델이 바꾼 사진은 붓질과 결은 살지만 색이 회색빛으로 빠진다(원래의 노을빛이 사라짐).
// 그래서 밝기(결)는 모델 결과에서, 색은 찍은 사진에서 가져오고, 화풍마다 마무리를 다르게 한다.
// - 필름 사진: 따뜻한 색, 살짝 뜬 검정, 입자, 가장자리가 어두워짐
// - 수채화: 밝고 옅은 색, 가장자리로 갈수록 종이색이 비침
export function finish(styled, photo, style) {
  const o = photo.getContext('2d').getImageData(0, 0, styled.width, styled.height).data;
  const out = new ImageData(styled.width, styled.height);
  const s = styled.data, d = out.data, w = styled.width, h = styled.height;
  for (let i = 0; i < s.length; i += 4) {
    const x = (i / 4) % w, y = Math.floor(i / 4 / w);
    const ys = 0.299 * s[i] + 0.587 * s[i + 1] + 0.114 * s[i + 2];
    const yo = 0.299 * o[i] + 0.587 * o[i + 1] + 0.114 * o[i + 2];
    const cb = -0.1687 * o[i] - 0.3313 * o[i + 1] + 0.5 * o[i + 2];
    const cr = 0.5 * o[i] - 0.4187 * o[i + 1] - 0.0813 * o[i + 2];
    // 가운데에서의 거리(0 가운데 ~ 1 모서리)
    const ex = (x / w) * 2 - 1, ey = (y / h) * 2 - 1, edge = Math.min(1, Math.hypot(ex, ey) / Math.SQRT2);
    let Y = ys * 0.7 + yo * 0.3, sat = 1;
    if (style === 'film') {
      Y = 20 + Y * 0.9 + (Math.random() - 0.5) * 18; // 뜬 검정과 입자
      Y *= 1 - 0.35 * edge ** 2.2; // 가장자리 어둡게
      sat = 0.9;
    } else {
      Y = 40 + Y * 0.85;
      sat = 0.75;
    }
    let r = Y + 1.402 * cr * sat, g = Y - 0.3441 * cb * sat - 0.7141 * cr * sat, b = Y + 1.772 * cb * sat;
    if (style === 'film') {
      r = r * 1.06 + 6; b = b * 0.88; // 따뜻하게
    } else {
      const paper = edge ** 3 * 0.55; // 가장자리로 갈수록 종이색
      r += (251 - r) * paper; g += (243 - g) * paper; b += (228 - b) * paper;
    }
    d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
  }
  return out;
}

// 모델은 처음 쓸 때 한 번만 불러온다.
let model = null;
async function getModel() {
  if (model) return model;
  model = (async () => {
    if (!window.mi) {
      await new Promise((ok, no) => {
        const s = document.createElement('script');
        s.src = 'vendor/magentaimage.min.js';
        s.onload = ok;
        s.onerror = () => no(new Error('화풍 바꾸기 모델을 불러올 수 없습니다.'));
        document.head.append(s);
      });
    }
    const m = new window.mi.ArbitraryStyleTransferNetwork('vendor/style/predictor', 'vendor/style/transformer');
    await m.initialize();
    return m;
  })();
  return model;
}

// view: 풍경 캔버스(WebGL), sky: 하늘 그라데이션(CSS), flash: 셔터 번쩍임, ctx: 소리
export function createPhotos({ view, sky, flash, ctx }) {
  let shots = []; // { image(캔버스), at(곡 시각, 초), scene(그때 하늘 이름) }
  let pending = null; // 다음 프레임에 찍을 { at, scene }
  let cards = {}; // 화풍 → 엽서 캔버스 목록

  // CSS 하늘 그라데이션("#rrggbb 0%, ...")을 캔버스에 같은 모양으로 그린다.
  function paintSky(g, height) {
    const grad = g.createLinearGradient(0, 0, 0, height);
    for (const [, color, at] of sky.style.background.matchAll(/(#[0-9a-f]{6}|rgb\([^)]*\))\s+([\d.]+)%/gi)) {
      grad.addColorStop(Math.min(1, Number(at) / 100), color);
    }
    return grad;
  }

  function shutter() {
    flash.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 380, easing: 'ease-out' });
    if (ctx.state !== 'running') return;
    // 찰칵: 짧은 잡음 두 번
    const now = ctx.currentTime;
    for (const [at, f] of [[0, 3200], [0.07, 2200]]) {
      const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.04), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
      const src = new AudioBufferSourceNode(ctx, { buffer });
      const band = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: f, Q: 1.2 });
      const gain = new GainNode(ctx, { gain: 0.35 });
      src.connect(band).connect(gain).connect(ctx.master ?? ctx.destination);
      src.start(now + at);
    }
  }

  // 엽서: 크림색 종이 위에 사진, 아래에 그때의 하늘 이름과 곡 시각, 곡 제목
  function postcard(image, shot, title) {
    const c = document.createElement('canvas');
    c.width = PHOTO.w + CARD.pad * 2;
    c.height = PHOTO.h + CARD.pad + CARD.foot;
    const g = c.getContext('2d');
    g.fillStyle = '#fbf3e4';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(image, CARD.pad, CARD.pad, PHOTO.w, PHOTO.h);
    g.fillStyle = '#4a3a32';
    g.font = '20px ui-serif, Georgia, serif';
    g.textBaseline = 'middle';
    const y = PHOTO.h + CARD.pad + CARD.foot / 2;
    g.fillText(`${shot.scene} · ${mmss(shot.at)}`, CARD.pad, y);
    g.textAlign = 'right';
    g.globalAlpha = 0.7;
    g.font = '16px ui-serif, Georgia, serif';
    g.fillText(title, c.width - CARD.pad, y);
    return c;
  }

  return {
    get count() { return shots.length + (pending ? 1 : 0); },
    get shots() { return shots; },
    // 찍기를 부탁한다. 실제로는 풍경을 그린 직후(grab)에 찍힌다.
    take(at, scene) {
      if (shots.length + (pending ? 1 : 0) >= MAX) return false;
      pending = { at, scene };
      return true;
    },
    // 풍경을 그린 바로 뒤에 부른다. rect: 찍을 화면 영역(CSS px), dpr: 캔버스 배율
    grab(rect, dpr) {
      if (!pending) return;
      const c = document.createElement('canvas');
      c.width = PHOTO.w;
      c.height = PHOTO.h;
      const g = c.getContext('2d');
      // 하늘(화면 전체 높이 기준) 위에 풍경을 같은 영역만큼 잘라 그린다.
      g.save();
      g.scale(PHOTO.w / rect.w, PHOTO.h / rect.h);
      g.translate(-rect.x, -rect.y);
      g.fillStyle = paintSky(g, innerHeight);
      g.fillRect(rect.x, rect.y, rect.w, rect.h);
      g.restore();
      g.drawImage(view, rect.x * dpr, rect.y * dpr, rect.w * dpr, rect.h * dpr, 0, 0, PHOTO.w, PHOTO.h);
      shots.push({ image: c, ...pending });
      pending = null;
      cards = {};
      shutter();
    },
    // 찍은 사진을 화풍 style로 바꾼 엽서들.
    // on.ready(): 모델을 다 불러왔을 때, on.each(i, card): 한 장 끝날 때마다(로딩 표시를 바꾸는 데 쓴다)
    async develop(style, title, on = {}) {
      if (cards[style]) {
        cards[style].forEach((card, i) => on.each?.(i, card));
        return cards[style];
      }
      const m = await getModel();
      const styleImage = await loadImage(STYLES[style].src);
      on.ready?.();
      const out = [];
      for (const [i, shot] of shots.entries()) {
        // 모델이 도는 동안 화면이 멈춰 보이지 않게, 한 장 바꾸기 전에 화면을 한 번 그리게 둔다.
        await new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0)));
        const data = finish(await m.stylize(shot.image, styleImage, STRENGTH), shot.image, style);
        const c = document.createElement('canvas');
        c.width = data.width;
        c.height = data.height;
        c.getContext('2d').putImageData(data, 0, 0);
        out.push(postcard(c, shot, title));
        on.each?.(i, out[i]);
      }
      cards[style] = out;
      return out;
    },
    styles: STYLES,
    reset() {
      shots = [];
      pending = null;
      cards = {};
    },
  };
}
