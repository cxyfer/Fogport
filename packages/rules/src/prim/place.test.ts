import { describe, expect, it } from 'vitest';
import { encrypted, exec, filler, isForgery, picker, single, start, pendingSteps } from '../fixtures/kit';
import { canTake, forgeryOptions, placeForgeries, placeIntel } from './place';

// 原語 1、2：直接收下／放置、放偽報給他人

const cause = { kind: 'skill', seat: 0, id: 'test' } as const;

describe('placeIntel（原語 1）', () => {
  it('輕快直接收下：牌從手牌移到情報區（朝上），先判定再觸發收下與獲得', () => {
    const pick = picker('brisk');
    const t = pick(single('tide'));
    const s = start({ ruleset: 'brisk', n: 4, hands: [[], [t]], deckTop: [pick(filler), pick(filler)] });
    const { state, events } = exec(s, (x, ev) => {
      expect(placeIntel(x, 2, [{ card: t, from: 'hand', owner: 1 }], { by: 1, via: 'direct', cause }, ev)).toBe(true);
      // 順序：判定 → 收下 → 獲得
      expect(pendingSteps(x, 3).map((st) => (st.s === 'emit' ? st.trig.id : st.s))).toEqual(['check', 'received', 'gained']);
    });
    expect(state.players[2]!.area).toMatchObject([{ card: t, via: 'direct', origin: 1, sender: 1, cause }]);
    expect(state.players[1]!.hand).toEqual([]);
    expect(events).toContainEqual({ t: 'place', seat: 2, cards: [t], by: 1, via: 'direct', cause });
  });

  it('經典放置：只觸發「獲得」，不觸發「收下」；牌庫頂與牌庫底都能當來源', () => {
    const pick = picker('classic');
    const top = pick(single('forgery'));
    const bottom = pick(single('tide'));
    const s = start({ ruleset: 'classic', n: 4, deckTop: [pick(filler), pick(filler), top], deckBottom: [bottom] });
    const { state } = exec(s, (x, ev) => {
      expect(placeIntel(x, 1, [{ from: 'deckTop' }, { from: 'deckBottom' }], { by: 0, via: 'place', cause }, ev)).toBe(true);
      expect(pendingSteps(x, 2).map((st) => (st.s === 'emit' ? st.trig.id : st.s))).toEqual(['check', 'gained']);
    });
    expect(state.players[1]!.area.map((e) => e.card)).toEqual([top, bottom]);
  });

  it('目標已出局：整批不做，回傳 false 並送出 fizzle', () => {
    const pick = picker('brisk');
    const t = pick(single('tide'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[t]], deckTop: [pick(filler), pick(filler)] });
    s = structuredClone(s);
    s.players[2]!.alive = false;
    const { state, events } = exec(s, (x, ev) => {
      expect(placeIntel(x, 2, [{ card: t, from: 'hand', owner: 0 }], { by: 0, via: 'direct', cause: null }, ev)).toBe(false);
    });
    expect(state.players[2]!.area).toEqual([]);
    expect(state.players[0]!.hand).toContain(t);
    expect(events).toContainEqual({ t: 'fizzle', item: null, skill: null, reason: 'target-out' });
  });

  it('加密的情報不能從情報區移動（輕快）；canTake 同步反映', () => {
    const pick = picker('brisk');
    const e = pick(encrypted);
    const s = start({ ruleset: 'brisk', n: 4, areas: [[{ card: e }]], deckTop: [pick(filler), pick(filler)] });
    expect(canTake(s, { card: e, from: 'area', owner: 0 })).toBe(false);
    const { state, events } = exec(s, (x, ev) => {
      expect(placeIntel(x, 1, [{ card: e, from: 'area', owner: 0 }], { by: 0, via: 'direct', cause: null }, ev)).toBe(false);
    });
    expect(state.players[0]!.area.map((a) => a.card)).toEqual([e]);
    expect(events.find((e) => e.t === 'fizzle')).toMatchObject({ t: 'fizzle', reason: 'encrypted' });
  });

  it('第 3 張偽報：出局，親手歸屬放置者（自己放給自己則沒有親手）', () => {
    const pick = picker('brisk');
    const f = pick(single('forgery'));
    const f1 = pick(single('forgery'));
    const f2 = pick(single('forgery'));
    const s = start({ ruleset: 'brisk', n: 4, hands: [[], [f], [f1]], areas: [[], [], [{ card: pick(single('forgery')) }, { card: f2 }]], deckTop: [pick(filler), pick(filler)] });
    const a = exec(s, (x, ev) => void placeIntel(x, 2, [{ card: f, from: 'hand', owner: 1 }], { by: 1, via: 'direct', cause }, ev));
    expect(a.state.elims).toMatchObject([{ seat: 2, by: 1 }]);
    const b = exec(s, (x, ev) => void placeIntel(x, 2, [{ card: f1, from: 'hand', owner: 2 }], { by: 2, via: 'direct', cause }, ev));
    expect(b.state.elims).toMatchObject([{ seat: 2, by: null }]);
  });
});

describe('placeForgeries（原語 2）', () => {
  it('多張同時放置只判定一次：同時放 2 張達第 3 張以上，只出局一次、親手是放置者', () => {
    const pick = picker('classic');
    const [f1, f2] = [pick(isForgery), pick(isForgery)];
    const s = start({ ruleset: 'classic', n: 4, hands: [[], [f1, f2]], areas: [[], [], [{ card: pick(isForgery) }]], deckTop: [pick(filler), pick(filler)] });
    expect(forgeryOptions(s, 'hand', 1).sort()).toEqual([f1, f2].sort());
    const { state, events } = exec(s, (x, ev) => void placeForgeries(x, 2, [f1, f2], 'hand', 1, { by: 1, via: 'place', cause }, ev));
    expect(events.filter((e) => e.t === 'eliminated')).toHaveLength(1);
    expect(state.elims).toMatchObject([{ seat: 2, by: 1 }]);
  });

  it('不是偽報的牌會被略過；全部不是就什麼都不做', () => {
    const pick = picker('brisk');
    const t = pick(single('tide'));
    const s = start({ ruleset: 'brisk', n: 4, hands: [[t]], deckTop: [pick(filler), pick(filler)] });
    exec(s, (x, ev) => expect(placeForgeries(x, 1, [t], 'hand', 0, { by: 0, via: 'place', cause: null }, ev)).toBe(false));
  });
});
