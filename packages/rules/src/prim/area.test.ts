import { describe, expect, it } from 'vitest';
import { exec, filler, picker, single, start } from '../fixtures/kit';
import { placeIntel } from './place';
import { moveFromArea } from './area';

// 原語 18：情報區的牌移到手牌／牌庫／棄牌堆；placeIntel 指定收下後的傳遞方式。

describe('moveFromArea', () => {
  it('情報區 → 手牌：清掉 gainedThisTurn、所有人知道這張牌；可指定收給誰', () => {
    const pick = picker('brisk');
    const f = pick(single('forgery'));
    const s = start({ ruleset: 'brisk', n: 4, areas: [[{ card: f }]] });
    s.players[0]!.gainedThisTurn = [f];
    const { state, events } = exec(s, (t, ev) => void expect(moveFromArea(t, 0, f, 'hand', ev)).toBe(true));
    expect(state.players[0]!.area).toEqual([]);
    expect(state.players[0]!.hand).toContain(f);
    expect(state.players[0]!.gainedThisTurn).toEqual([]);
    expect(state.known[f]).toEqual([0, 1, 2, 3]);
    expect(events).toContainEqual({ t: 'take', seat: 0, from: 0, card: f });
    const { state: to2 } = exec(s, (t, ev) => void moveFromArea(t, 0, f, 'hand', ev, { to: 2 }));
    expect(to2.players[2]!.hand).toContain(f);
    expect(to2.players[0]!.hand).not.toContain(f);
  });

  it('情報區 → 牌庫頂／牌庫底：牌回到牌庫、不再是已知牌', () => {
    const pick = picker('brisk');
    const top = pick(filler);
    const bottom = pick(filler);
    const s = start({ ruleset: 'brisk', n: 4, areas: [[{ card: top }, { card: bottom }]] });
    const { state } = exec(s, (t, ev) => {
      expect(moveFromArea(t, 0, top, 'deckTop', ev)).toBe(true);
      expect(moveFromArea(t, 0, bottom, 'deckBottom', ev)).toBe(true);
    });
    expect(state.deck.at(-1)).toBe(top);
    expect(state.deck[0]).toBe(bottom);
    expect(state.known[top]).toBeUndefined();
    expect(state.known[bottom]).toBeUndefined();
    expect(state.players[0]!.area).toEqual([]);
  });

  it('情報區 → 棄牌堆：送 discard 展示事件（不觸發 discarded）', () => {
    const pick = picker('brisk');
    const c = pick(filler);
    const s = start({ ruleset: 'brisk', n: 4, areas: [[{ card: c }]] });
    const { state, events } = exec(s, (t, ev) => void moveFromArea(t, 0, c, 'discard', ev));
    expect(state.discard).toContain(c);
    expect(events).toContainEqual({ t: 'discard', seat: 0, card: c, reason: 'effect' });
    expect(events.some((e) => e.t === 'trigger')).toBe(false);
  });

  it('加密的牌不能移出；不在情報區的牌失敗', () => {
    const pick = picker('brisk');
    const enc = pick((c) => c.intel.markers.includes('encrypted'));
    const s = start({ ruleset: 'brisk', n: 4, areas: [[{ card: enc }]] });
    exec(s, (t, ev) => {
      expect(moveFromArea(t, 0, enc, 'hand', ev)).toBe(false);
      expect(ev.at(-1)).toMatchObject({ t: 'fizzle', reason: 'encrypted' });
      expect(moveFromArea(t, 0, 'c999', 'hand', ev)).toBe(false);
      expect(ev.at(-1)).toMatchObject({ t: 'fizzle', reason: 'ref-gone' });
    });
  });
});

describe('moveFromArea 的對象驗證', () => {
  it('收為手牌的對象必須存活：出局者不會收到牌（fizzle target-out，牌留在情報區）', () => {
    const pick = picker('brisk');
    const f = pick(single('forgery'));
    const s = start({ ruleset: 'brisk', n: 4, areas: [[{ card: f }]] });
    const { state, events } = exec(s, (t, ev) => {
      t.players[2]!.alive = false;
      expect(moveFromArea(t, 0, f, 'hand', ev, { to: 2 })).toBe(false);
    });
    expect(state.players[0]!.area).toHaveLength(1);
    expect(state.players[2]!.hand).toEqual([]);
    expect(events).toContainEqual(expect.objectContaining({ t: 'fizzle', reason: 'target-out' }));
  });
});

describe('placeIntel 的傳遞方式', () => {
  it('可以指定收下後的 mode（c05.b1「以暗傳直接收下」）', () => {
    const pick = picker('brisk');
    const open = pick((c) => c.intel.mode === 'open');
    const s = start({ ruleset: 'brisk', n: 4, discard: [open] });
    const { state } = exec(s, (t, ev) => {
      expect(placeIntel(t, 1, [{ card: open, from: 'discard' }], { by: 0, via: 'direct', cause: null, mode: 'sealed' }, ev)).toBe(true);
    });
    expect(state.players[1]!.area[0]).toMatchObject({ card: open, mode: 'sealed' });
    // 省略時沿用牌面
    const { state: plain } = exec(s, (t, ev) => {
      expect(placeIntel(t, 1, [{ card: open, from: 'discard' }], { by: 0, via: 'direct', cause: null }, ev)).toBe(true);
    });
    expect(plain.players[1]!.area[0]).toMatchObject({ card: open, mode: 'open' });
  });
});
