import { describe, expect, it } from 'vitest';
import { act, and, filler, hasLegal, legalFor, passAll, picker, sealedCw, single, start } from '../fixtures/kit';
import type { FState } from '../types';
import { grantExtraXmit } from './extra-xmit';

// 原語 11：額外傳出、方式任選

const only = (s: FState, seat: number, keep: string[]): FState => {
  const t = structuredClone(s);
  const p = t.players[seat]!;
  for (const c of p.hand.filter((x) => !keep.includes(x))) {
    delete t.known[c];
    t.discard.push(c);
  }
  p.hand = p.hand.filter((x) => keep.includes(x));
  return t;
};

describe('額外傳出', () => {
  it('傳遞結束後再傳一次；第二次起可任選傳遞方式（含專遞與指定對象）', () => {
    const pick = picker('brisk');
    const x1 = pick(and(sealedCw, single('tide')));
    const x2 = pick(and(sealedCw, single('amber')));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x1, x2]], deckTop: [pick(filler), pick(filler)] });
    const t = structuredClone(s);
    expect(grantExtraXmit(t, 0, { anyMode: true })).toBe(true);
    expect(t.xmitLeft).toBe(2);
    s = act(t, 0, { t: 'end' });
    // 第一次傳出：沒有方式任選
    expect(legalFor(s, 0).some((c) => c.t === 'transmit' && c.mode !== undefined)).toBe(false);
    s = passAll(act(s, 0, { t: 'transmit', card: x1, dir: 'cw' }));
    for (const seat of [1, 2, 3]) s = passAll(act(s, seat, { t: 'reject' }));
    s = passAll(s);
    // 第二次傳出
    expect(s.decision).toEqual({ k: 'transmit', seat: 0 });
    expect(hasLegal(s, 0, { t: 'transmit', card: x2, target: 2, mode: 'courier' })).toBe(true);
    expect(hasLegal(s, 0, { t: 'transmit', card: x2, mode: 'open', dir: 'cw' })).toBe(true);
  });

  it('經典：第二次傳出沒有手牌就跳過，不會被淘汰', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const s0 = only(start({ ruleset: 'classic', n: 4, hands: [[x]], deckTop: [pick(filler), pick(filler)] }), 0, [x]);
    const t = structuredClone(s0);
    grantExtraXmit(t, 0, { anyMode: false });
    let s = act(act(t, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passAll(s);
    s = passAll(act(s, 1, { t: 'accept' }));
    expect(s.players[0]!.alive).toBe(true);
    expect(s.decision).toEqual({ k: 'main', seat: 0, after: true });
  });

  it('不是自己的回合不能用', () => {
    const s = start({ ruleset: 'brisk', n: 4 });
    expect(grantExtraXmit(structuredClone(s), 2, { anyMode: true })).toBe(false);
  });
});
