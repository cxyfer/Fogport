import { describe, expect, it } from 'vitest';
import { encrypted, exec, picker, single, start } from '../fixtures/kit';
import { burnFromArea } from './burn';

// 焚毀情報區的一張牌（原語：burnFromArea；經典焚毀、c03.k2 等共用）

describe('burnFromArea', () => {
  it('成功：牌進棄牌堆，推 burned 事件與一次判定', () => {
    const pick = picker('classic');
    const f = pick(single('forgery'));
    const s = start({ ruleset: 'classic', n: 4, areas: [[], [{ card: f }]] });
    const { state, events } = exec(s, (t, ev) => {
      expect(burnFromArea(t, 1, f, 0, ev)).toBe(true);
      expect(t.flow.slice(-2).map((st) => (st.s === 'emit' ? st.trig.id : st.s))).toEqual(['check', 'burned']);
    });
    expect(state.players[1]!.area).toEqual([]);
    expect(state.discard).toContain(f);
    expect(events).toContainEqual({ t: 'burn', seat: 1, card: f, by: 0 });
  });

  it('forgeryOnly：真情報不能被焚毀', () => {
    const pick = picker('brisk');
    const t0 = pick(single('tide'));
    const s = start({ ruleset: 'brisk', n: 4, areas: [[], [{ card: t0 }]] });
    exec(s, (t, ev) => {
      expect(burnFromArea(t, 1, t0, 0, ev, true)).toBe(false);
      expect(burnFromArea(t, 1, t0, 0, ev)).toBe(true);
    });
  });

  it('輕快：加密的情報不能被焚毀；情報不在區內也失敗', () => {
    const pick = picker('brisk');
    const e = pick(encrypted);
    const s = start({ ruleset: 'brisk', n: 4, areas: [[], [{ card: e }]] });
    exec(s, (t, ev) => {
      expect(burnFromArea(t, 1, e, 0, ev)).toBe(false);
      expect(burnFromArea(t, 2, e, 0, ev)).toBe(false);
      expect(ev.map((x) => (x.t === 'fizzle' ? x.reason : x.t))).toEqual(['cond', 'ref-gone']);
    });
  });
});
