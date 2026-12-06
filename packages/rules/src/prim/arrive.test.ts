import { describe, expect, it } from 'vitest';
import { act, and, filler, passAll, picker, sealedCw, single, start, exec } from '../fixtures/kit';
import type { FState } from '../types';
import { arriveAt, divertXmit } from './arrive';

// 原語 6：候選者到達（arriveAt、divertXmit）

/** 傳出暗傳，座位 1 宣告收下，停在接收窗口（接收宣告之後） */
function atRecvWindow(ruleset: 'brisk' | 'classic'): FState {
  const pick = picker(ruleset);
  const x = pick(and(sealedCw, single('tide')));
  let s = start({ ruleset, n: 4, hands: [[x]], deckTop: [pick(filler), pick(filler)] });
  s = passAll(act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' }));
  return act(s, 1, { t: 'accept' });
}

describe('arriveAt／divertXmit', () => {
  it('輕快攔截：改交給攔截者，他可以收下', () => {
    const s = atRecvWindow('brisk');
    const t = structuredClone(s);
    const { state } = exec(t, (x, ev) => {
      x.flow = x.flow.filter((st) => st.s !== 'commit');
      expect(divertXmit(x, 3, ev)).toBe(true);
    });
    expect(state.decision).toMatchObject({ k: 'receive', seat: 3, canReject: true });
    expect(state.xmit).toMatchObject({ diverted: 3, pos: 3, candidate: 3, declared: null });
  });

  it('輕快：攔截者不收下，從攔截者的位置繼續往下傳；經典：回到原路徑的位置', () => {
    for (const ruleset of ['brisk', 'classic'] as const) {
      const s = atRecvWindow(ruleset);
      let t = exec(s, (x, ev) => {
        x.flow = x.flow.filter((st) => st.s !== 'commit');
        divertXmit(x, 3, ev);
      }).state;
      if (t.decision?.k === 'window') t = passAll(t);
      expect(t.decision).toMatchObject({ k: 'receive', seat: 3, canReject: true });
      t = passAll(act(t, 3, { t: 'reject' }));
      // 輕快從 3 繼續（下一位是傳出者 0，繞回）；經典回到原本的位置 1，之後的候選者是 2
      expect(t.decision).toEqual(ruleset === 'brisk' ? expect.objectContaining({ k: 'main' }) : expect.objectContaining({ k: 'receive', seat: 2, canReject: true }));
    }
  });

  it('傳出者不能被指定為攔截對象；已出局者也不行', () => {
    const s = atRecvWindow('brisk');
    exec(s, (x, ev) => {
      expect(divertXmit(x, 0, ev)).toBe(false);
      x.players[2]!.alive = false;
      expect(divertXmit(x, 2, ev)).toBe(false);
      expect(arriveAt(x, 2)).toBe(false);
    });
  });
});
