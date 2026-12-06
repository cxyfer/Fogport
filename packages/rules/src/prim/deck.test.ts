import { OMNISCIENT, seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { assertNoLeak, exec, picker, start } from '../fixtures/kit';
import { drawCards } from '../util';
import { view } from '../view';
import { looked, lookTop, putBottom, putTop, revealTop, takeBottom, takeFromLook } from './deck';

// 原語 4：牌庫操作

function base() {
  const pick = picker('brisk');
  const top = Array.from({ length: 8 }, () => pick());
  return start({ ruleset: 'brisk', n: 4, deckTop: top });
}

describe('牌庫操作', () => {
  it('檢視 5 張：牌離開牌庫、只有檢視者知道；放 2 張到底、3 張依序放回頂端', () => {
    const s = base();
    const before = [...s.deck];
    const { state, events } = exec(s, (t, ev) => {
      const seen = lookTop(t, 1, 5, ev);
      expect(seen).toEqual(before.slice(-5).reverse());
      expect(looked(t, 1)).toEqual(seen);
      expect(t.deck).toEqual(before.slice(0, -5));
      putBottom(t, 1, [seen[3]!, seen[4]!], ev);
      putTop(t, 1, [seen[2]!, seen[0]!, seen[1]!], ev);
    });
    const seen = before.slice(-5).reverse();
    expect(state.looks).toEqual([]);
    // 最上面是 seen[2]，接著 seen[0]、seen[1]
    expect(state.deck.slice(-3).reverse()).toEqual([seen[2], seen[0], seen[1]]);
    expect(state.deck.slice(0, 2)).toEqual([seen[3], seen[4]]);
    expect(events.filter((e) => e.t === 'deck-put')).toMatchObject([{ bottom: 2 }, { top: 3 }]);
  });

  it('檢視期間：view 只有檢視者看得到 looks；hiddenFacts 掃描通過', () => {
    const s = base();
    const { state, events } = exec(s, (t, ev) => void lookTop(t, 2, 3, ev));
    expect(view(state, seatViewer(2)).looks).toHaveLength(1);
    expect(view(state, seatViewer(0)).looks).toEqual([]);
    expect(view(state, OMNISCIENT).looks).toHaveLength(1);
    const ev = events.find((e) => e.t === 'look')!;
    expect(ev).toMatchObject({ seat: 2, zone: 'deck' });
    assertNoLeak(state, events);
  });

  it('牌庫只剩 3 張時，先把棄牌堆洗入再檢視 5 張', () => {
    const pick = picker('brisk');
    const s0 = start({ ruleset: 'brisk', n: 4, deckTop: [pick(), pick()] });
    const s = structuredClone(s0);
    s.discard.push(...s.deck.splice(0, s.deck.length - 3));
    const { state, events } = exec(s, (t, ev) => void lookTop(t, 5, 5, ev));
    expect(events.some((e) => e.t === 'reshuffle')).toBe(true);
    expect(state.looks[0]!.cards).toHaveLength(5);
    expect(state.discard).toEqual([]);
  });

  it('看過牌庫頂的人，在別人抽走之後仍然知道那張牌（known 是聯集）', () => {
    const s = base();
    let card = '';
    const { state } = exec(s, (t, ev) => {
      const seen = lookTop(t, 0, 1, ev);
      card = seen[0]!;
      putTop(t, 0, [card], ev);
      drawCards(t, 1, 1, ev);
    });
    expect(state.players[1]!.hand).toContain(card);
    // 沒有洗過牌：看過的人仍記得；沒看過的人看不到
    expect(view(state, seatViewer(0)).players[1]!.hand).toContain(card);
    expect(view(state, seatViewer(2)).players[1]!.hand).not.toContain(card);
    expect(() => assertNoLeak(state)).not.toThrow();
  });

  it('revealTop 公開展示；takeBottom 取最底；takeFromLook 移走', () => {
    const s = base();
    const bottom = s.deck[0]!;
    const { state, events } = exec(s, (t, ev) => {
      const r = revealTop(t, 2, ev);
      expect(r).toHaveLength(2);
      expect(takeFromLook(t, -1, r[0]!)).toBe(true);
      expect(takeFromLook(t, -1, 'c999')).toBe(false);
      expect(takeBottom(t, ev)).toBe(bottom);
    });
    expect(events.find((e) => e.t === 'reveal-top')).toBeDefined();
    expect(state.looks).toHaveLength(1);
    expect(view(state, seatViewer(3)).looks[0]!.seat).toBe(-1);
    // 公開展示不算隱藏事實：觀戰者的 view 有 token，也不會被 SDK 判成洩漏
    expect(view(state, { kind: 'spectator' }).looks[0]!.cards).toHaveLength(1);
    expect(() => assertNoLeak(state)).not.toThrow();
  });

  it('putTop 放回不在檢視區的牌：略過不拋錯（模擬世界的不一致回答，B10）', () => {
    const s = base();
    const before = [...s.deck];
    const { events } = exec(s, (t, ev) => {
      expect(() => putTop(t, 1, ['c000'], ev)).not.toThrow();
      expect(t.deck).toEqual(before);
    });
    expect(events.some((e) => e.t === 'deck-put')).toBe(false);
  });
});
