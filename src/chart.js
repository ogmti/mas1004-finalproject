// osu! 기본 모드(.osu) 채보를 읽는다. check.py의 parse_osu와 같은 규칙, 같은 오류 문구를 쓴다.
// 둘 중 하나를 고치면 다른 쪽도 고치고 `python3 tests/compare.py`로 결과가 같은지 확인한다.

export class ChartError extends Error {}

const NUMBER = /^-?\d+(\.\d+)?$/;
const INTEGER = /^-?\d+$/;
const fail = (message) => { throw new ChartError(message); };

// 슬라이더는 시작점 클릭 한 번으로 쓴다(plan.md C). 스피너는 읽어 두기만 한다.
function noteType(bits, lineNo) {
  if (bits & 128) fail(`${lineNo}번째 줄: 홀드 노트는 osu!mania 전용이라 쓸 수 없습니다.`);
  if (bits & 1) return 'circle';
  if (bits & 2) return 'slider';
  if (bits & 8) return 'spinner';
  return fail(`${lineNo}번째 줄: 알 수 없는 노트 종류(${bits})입니다.`);
}

export function parseOsu(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  if (!/^osu file format v\d+$/.test(lines[0].trim())) {
    fail('osu! 채보 파일이 아닙니다. 첫 줄이 "osu file format v.."여야 합니다.');
  }

  const values = {}; // "섹션.키" → 값
  const notes = [];
  const timing = []; // { time, beatLength }
  let section = '';
  let sawHitObjects = false;

  for (let i = 1; i < lines.length; i++) {
    const lineNo = i + 1;
    const line = lines[i].trim();
    if (line === '' || line.startsWith('//')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      section = line.slice(1, -1);
      if (section === 'HitObjects') sawHitObjects = true;
      continue;
    }
    if (section === 'HitObjects') {
      const parts = line.split(',').map((p) => p.trim());
      if (parts.length < 5) fail(`${lineNo}번째 줄: 노트 줄의 칸 수가 모자랍니다.`);
      const [x, y, time, type] = parts;
      if (!NUMBER.test(x) || !NUMBER.test(y)) fail(`${lineNo}번째 줄: 노트 위치가 숫자가 아닙니다.`);
      if (!NUMBER.test(time)) fail(`${lineNo}번째 줄: 노트 시각이 숫자가 아닙니다.`);
      if (!INTEGER.test(type)) fail(`${lineNo}번째 줄: 노트 종류가 정수가 아닙니다.`);
      const note = { time: Number(time), x: Number(x), y: Number(y), type: noteType(Number(type), lineNo), line: lineNo };
      if (note.type === 'slider') {
        if (parts.length < 8) fail(`${lineNo}번째 줄: 슬라이더 줄의 칸 수가 모자랍니다.`);
        if (!INTEGER.test(parts[6]) || Number(parts[6]) < 1) fail(`${lineNo}번째 줄: 슬라이더 반복 횟수가 1 이상의 정수가 아닙니다.`);
        if (!NUMBER.test(parts[7]) || Number(parts[7]) <= 0) fail(`${lineNo}번째 줄: 슬라이더 길이가 양수가 아닙니다.`);
        note.slides = Number(parts[6]);
        note.length = Number(parts[7]);
      }
      notes.push(note);
    } else if (section === 'TimingPoints') {
      const parts = line.split(',').map((p) => p.trim());
      if (parts.length < 2 || !NUMBER.test(parts[0]) || !NUMBER.test(parts[1])) fail(`${lineNo}번째 줄: 타이밍 포인트가 숫자가 아닙니다.`);
      timing.push({ time: Number(parts[0]), beatLength: Number(parts[1]) });
    } else if (['General', 'Metadata', 'Difficulty'].includes(section)) {
      const colon = line.indexOf(':');
      if (colon > 0) values[`${section}.${line.slice(0, colon).trim()}`] = line.slice(colon + 1).trim();
    }
  }

  const mode = values['General.Mode'] ?? '0';
  if (mode !== '0') fail(`osu! 기본 모드 채보가 아닙니다(Mode: ${mode}). Mapperatorinator에서 gamemode=0으로 만들어 주세요.`);
  const audioFilename = values['General.AudioFilename'] ?? '';
  if (audioFilename === '') fail('[General]에 AudioFilename이 없습니다.');

  // 오래된 채보는 AR이 없고 OD를 AR로 쓴다. 둘 다 없으면 osu! 기본값 5.
  const arText = values['Difficulty.ApproachRate'] ?? values['Difficulty.OverallDifficulty'] ?? '5';
  if (!NUMBER.test(arText)) fail(`ApproachRate가 숫자가 아닙니다(${arText}).`);
  const approachRate = Number(arText);
  if (approachRate < 0 || approachRate > 10) fail(`ApproachRate는 0~10이어야 합니다(${arText}).`);

  if (!sawHitObjects) fail('[HitObjects] 섹션이 없습니다.');
  if (notes.length === 0) fail('[HitObjects]에 노트가 하나도 없습니다.');

  // 채보는 보통 시간순이지만, 아니어도 시간순으로 놓는다(같은 시각이면 파일 순서).
  notes.sort((a, b) => a.time - b.time || a.line - b.line);

  // 슬라이더가 끝나는 시각 = 길이 / (SliderMultiplier * 100 * 속도 배율) * 한 박 * 반복 횟수
  const sliders = notes.filter((n) => n.type === 'slider');
  if (sliders.length > 0) {
    const multText = values['Difficulty.SliderMultiplier'] ?? '1.4';
    if (!NUMBER.test(multText) || Number(multText) <= 0) fail(`SliderMultiplier가 양수가 아닙니다(${multText}).`);
    const beats = timing.filter((t) => t.beatLength > 0);
    if (beats.length === 0) fail('[TimingPoints]에 박자가 없어 슬라이더 길이를 알 수 없습니다.');
    for (const n of sliders) {
      // 노트 시각 이전의 마지막 박자. 없으면 첫 박자. 음수 beatLength는 속도 배율(-100/값).
      let beatLength = beats[0].beatLength, speed = 1;
      for (const t of timing) {
        if (t.time > n.time) break;
        if (t.beatLength > 0) { beatLength = t.beatLength; speed = 1; } else speed = Math.min(10, Math.max(0.1, -100 / t.beatLength));
      }
      n.endTime = n.time + (n.length / (Number(multText) * 100 * speed)) * beatLength * n.slides;
    }
  }

  return {
    audioFilename,
    title: values['Metadata.Title'] ?? '',
    version: values['Metadata.Version'] ?? '',
    tags: values['Metadata.Tags'] ?? '',
    approachRate,
    // 첫 박자 길이(ms). 시작 카운트다운에 쓴다. 박자가 없으면 null.
    beatLength: timing.find((t) => t.beatLength > 0)?.beatLength ?? null,
    beats: timing.filter((t) => t.beatLength > 0), // 박자가 바뀌는 곳(시각, 한 박 ms). 판정선 격자에 쓴다.
    notes,
  };
}

// check.py가 출력하는 값과 같은 요약. tests/compare.py가 두 결과를 비교한다.
export function summarizeChart(chart) {
  const { notes } = chart;
  const byType = { circle: 0, slider: 0, spinner: 0 };
  for (const n of notes) byType[n.type]++;
  const xs = notes.map((n) => n.x), ys = notes.map((n) => n.y);

  let minGap = null;
  for (let i = 1; i < notes.length; i++) {
    const gap = notes[i].time - notes[i - 1].time;
    if (minGap === null || gap < minGap.ms) minGap = { ms: gap, at: notes[i - 1].time };
  }

  const outside = notes.filter((n) => n.x < 0 || n.x > 512 || n.y < 0 || n.y > 384).length;
  const holds = notes.filter((n) => n.type === 'slider').map((n) => n.endTime - n.time);
  return {
    audioFilename: chart.audioFilename,
    title: chart.title,
    version: chart.version,
    approachRate: chart.approachRate,
    count: notes.length,
    byType,
    firstTime: notes[0].time,
    lastTime: notes[notes.length - 1].time,
    x: [Math.min(...xs), Math.max(...xs)],
    y: [Math.min(...ys), Math.max(...ys)],
    minGap,
    outside,
    sliderMs: holds.length ? [Math.min(...holds), Math.max(...holds)] : null,
    repeats: notes.filter((n) => n.slides > 1).length,
  };
}

// 게임에서 쓴다. 예: await loadChart('songs/곡/파일.osu')
export async function loadChart(url) {
  const res = await fetch(url);
  if (!res.ok) throw new ChartError(`채보 파일을 열 수 없습니다(${res.status}): ${url}`);
  return parseOsu(await res.text());
}
