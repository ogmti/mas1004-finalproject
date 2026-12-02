// 클릭(또는 Z, X 키)을 노트의 판정으로 바꾼다. 시각은 모두 곡의 시각(ms)이다.
// 누르기: 누른 순간 고리 안에 있는, 아직 판정하지 않은 가장 이른 노트 하나만 처리한다.
// 끄는 노트: 시작 고리를 누른 뒤, 누른 채로 움직이는 점의 고리 안에 있던 시간의 비율로 판정한다.
import { APPROACH, GOOD } from './notes.js';

export const WINDOW = { good: GOOD, ok: 160 }; // 판정 시각 ± ms
export const REACH = 1.2; // 누를 때 고리 반지름의 몇 배까지 인정하는지
export const FOLLOW = 1.5; // 끌 때 점의 고리 반지름의 몇 배까지 따라간 것으로 보는지
export const RATIO = { good: 0.8, ok: 0.5 }; // 끄는 노트: 따라간 시간의 비율

// notes: notes.js, on: { result(i, result, t), stray(x, y, t) }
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

  function inside(i, t, x, y, scale) {
    const c = notes.ringAt(i, t);
    return Math.hypot(x - c.x, y - c.y) <= c.r * scale;
  }

  // 끄는 노트가 끝나거나 손을 떼면 따라간 비율로 판정한다.
  function settle(i, t) {
    const p = notes.placed[i];
    const h = holds.get(i);
    const ratio = h.followed / p.hold.d;
    finish(i, ratio >= RATIO.good ? 'good' : ratio >= RATIO.ok ? 'ok' : 'miss', t);
  }

  // 시각 t까지 따라간 시간을 더한다. 누르고 있고 커서가 점의 고리 안이면 따라간 것이다.
  function track(t) {
    for (const [i, h] of holds) {
      const p = notes.placed[i];
      const end = notes.endOf(p);
      const to = Math.min(t, end);
      const following = down.size > 0 && inside(i, to, pointer.x, pointer.y, FOLLOW);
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

    // 누름. 처리한 노트 번호를 돌려준다(없으면 -1).
    press(source, t, x = pointer.x, y = pointer.y) {
      track(t);
      pointer.x = x;
      pointer.y = y;
      down.add(source);
      let found = -1;
      let onRing = false;
      for (let i = first; i < status.length; i++) {
        const p = notes.placed[i];
        if (p.time - t > 2000) break;
        if (status[i] !== 'pending') continue;
        if (!inside(i, t, x, y, REACH)) continue;
        if (p.time - t <= APPROACH) onRing = true; // 고리가 보이는 노트를 누른 것은 손자국으로 치지 않는다.
        if (Math.abs(t - p.time) <= WINDOW.ok) { found = i; break; }
      }
      // 고리가 보이는 노트를 너무 일찍 눌렀다: 판정하지 않고 "일러요"만 알린다.
      if (found < 0 && onRing) on.early?.(x, y, t);
      if (found >= 0) {
        const p = notes.placed[found];
        if (p.hold) {
          status[found] = 'holding';
          holds.set(found, { followed: 0, last: Math.max(t, p.time), wasFollowing: true });
          notes.mark(found, { holding: true, following: true });
        } else {
          finish(found, Math.abs(t - p.time) <= WINDOW.good ? 'good' : 'ok', t);
        }
      } else if (!onRing && notes.visible(x, y)) {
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
