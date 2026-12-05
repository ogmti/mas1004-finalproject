// 클릭(화면 아무 데나), Z·X 키, 터치를 노트의 판정으로 바꾼다. 시각은 모두 곡의 시각(ms)이다.
// 모든 노트는 판정선을 지나는 순간에 치므로 어디를 눌렀는지는 보지 않는다(4-2단계).
// 누르기: 판정 구간 안의, 아직 판정하지 않은 가장 이른 노트 하나만 처리한다.
// 끄는 노트: 시작할 때 누른 뒤, 끝날 때까지 누르고 있던 시간의 비율로 판정한다.
import { GOOD } from './notes.js';

export const WINDOW = { good: GOOD, ok: 160 }; // 판정 시각 ± ms
export const EARLY = 450; // 다음 노트가 이만큼(ms) 안에 있는데 너무 일찍 누르면 "일러요"
export const RATIO = { good: 0.8, ok: 0.5 }; // 끄는 노트: 누르고 있던 시간의 비율

// notes: notes.js, on: { result(i, result, t), early(i, t), hit(i, t), stray(x, y, t) }
// hit: 노트를 누른 순간(끄는 노트도 시작할 때). 손가락 끝 자국을 그 노트 자리에 남긴다.
export function createJudge(notes, on) {
  let status = []; // 노트 번호 → 'pending' | 'holding' | 'done'
  let results = []; // 노트 번호 → 'good' | 'ok' | 'miss'
  const holds = new Map(); // 끄는 중인 노트 → { from, followed, last }
  let first = 0; // 이보다 앞의 노트는 모두 판정이 끝났다.
  const pointer = { x: -1, y: -1 };
  const down = new Set(); // 누르고 있는 것('mouse', 'KeyZ', 'KeyX')

  function reset() {
    status = notes.placed.map(() => 'pending');
    results = notes.placed.map(() => null);
    holds.clear();
    down.clear();
    first = 0;
    notes.clearMarks();
  }

  function finish(i, result, t) {
    status[i] = 'done';
    results[i] = result;
    holds.delete(i);
    notes.mark(i, { done: true, result, at: t });
    on.result?.(i, result, t);
  }

  // 끄는 노트가 끝나거나 손을 떼면 따라간 비율로 판정한다.
  function settle(i, t) {
    const p = notes.placed[i];
    const h = holds.get(i);
    const ratio = h.followed / p.hold.d;
    finish(i, ratio >= RATIO.good ? 'good' : ratio >= RATIO.ok ? 'ok' : 'miss', t);
  }

  // 시각 t까지 누르고 있던 시간을 더한다.
  function track(t) {
    for (const [i, h] of holds) {
      const p = notes.placed[i];
      const end = notes.endOf(p);
      const to = Math.min(t, end);
      const following = down.size > 0;
      if (to > h.last && h.wasFollowing) h.followed += to - Math.max(h.last, p.time);
      h.last = Math.max(h.last, to);
      h.wasFollowing = following;
      notes.mark(i, { holding: true, following });
      if (t >= end) settle(i, end);
    }
  }

  return {
    get results() { return results; },
    get pointer() { return pointer; },
    reset,
    counts() {
      const c = { good: 0, ok: 0, miss: 0, total: results.length };
      for (const r of results) if (r) c[r]++;
      return c;
    },

    move(x, y, t) {
      if (t !== undefined) track(t);
      pointer.x = x;
      pointer.y = y;
    },

    // 누름. x, y는 클릭·터치한 자리(키보드는 없음, 손자국에만 쓴다). 처리한 노트 번호를 돌려준다(없으면 -1).
    press(source, t, x, y) {
      track(t);
      if (x !== undefined) {
        pointer.x = x;
        pointer.y = y;
      }
      down.add(source);
      let found = -1;
      let soon = -1; // 곧 칠 노트(너무 일찍 누른 것)
      for (let i = first; i < status.length; i++) {
        const p = notes.placed[i];
        if (p.time - t > EARLY) break;
        if (status[i] !== 'pending') continue;
        if (Math.abs(t - p.time) <= WINDOW.ok) { found = i; break; }
        if (soon < 0 && p.time > t) soon = i;
      }
      // 다음 노트를 너무 일찍 눌렀다: 판정하지 않고 "일러요"만 알린다.
      if (found < 0 && soon >= 0) on.early?.(soon, t);
      if (found >= 0) {
        const p = notes.placed[found];
        on.hit?.(found, t);
        if (p.hold) {
          status[found] = 'holding';
          holds.set(found, { followed: 0, last: Math.max(t, p.time), wasFollowing: true });
          notes.mark(found, { holding: true, following: true });
        } else {
          finish(found, Math.abs(t - p.time) <= WINDOW.good ? 'good' : 'ok', t);
        }
      } else if (soon < 0 && x !== undefined && notes.visible(x, y)) {
        // 아무 노트도 없는 창문을 누르면 손자국이 남는다.
        on.stray?.(x, y, t);
      }
      return found;
    },

    // 멈춘 동안 뗀 것: 판정하지 않고 누름만 푼다.
    drop(source) { down.delete(source); },

    release(source, t) {
      track(t);
      down.delete(source);
      if (down.size > 0) return;
      // 손을 떼면 끄는 중인 노트는 그때까지의 비율로 판정한다.
      for (const i of [...holds.keys()]) settle(i, t);
    },

    // 매 프레임: 끄는 노트를 따라가는지 재고, 놓친 노트를 판정한다.
    update(t) {
      track(t);
      while (first < status.length && status[first] === 'done') first++;
      for (let i = first; i < status.length; i++) {
        const p = notes.placed[i];
        if (p.time - t > WINDOW.ok) break;
        if (status[i] === 'pending' && t > p.time + WINDOW.ok) finish(i, 'miss', p.time + WINDOW.ok);
      }
    },

    // 곡이 끝났을 때 남은 노트를 정리한다.
    end(t) {
      track(t);
      for (const i of [...holds.keys()]) settle(i, t);
      status.forEach((s, i) => { if (s === 'pending') finish(i, 'miss', t); });
    },
  };
}
