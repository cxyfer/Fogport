import { describe, expect, it } from 'vitest';
import { act, effect, eventsOf, picker, respond, single, start } from '../fixtures/kit';
import type { FState } from '../types';

/** 覆寫先手的手牌與牌庫（kit 會先替他抽 2 張回合開始的牌） */
function rig(s0: FState, o: { hand?: string[]; deckTop?: string[]; discard?: string[] }): FState {
  const s = structuredClone(s0);
  const p = s.players[0]!;
  if (o.hand) {
    p.hand = [...o.hand];
    for (const c of o.hand) s.known[c] = [0];
  }
  if (o.deckTop) s.deck = [...o.deckTop].reverse();
  if (o.discard) s.discard = [...o.discard];
  return s;
}

function play(s0: FState, seat: number, card: string) {
  const events: ReturnType<typeof eventsOf> = [];
  let s = act(s0, seat, { t: 'play', card });
  events.push(...eventsOf(s));
  s = respond(s, [], events);
  return { s, events };
}

describe('resupply 補給', () => {
  it('輕快：抽 1 張，自己情報區每有 1 張偽報再多抽 1 張（結算時計算）', () => {
    const pick = picker('brisk');
    const card = pick(effect('resupply'));
    const f1 = pick(single('forgery'));
    const f2 = pick(single('forgery'));
    const d1 = pick(single('tide'));
    const d2 = pick(single('amber'));
    const d3 = pick(single('tide'));
    const s0 = start({ ruleset: 'brisk', n: 4, hands: [[card]], areas: [[{ card: f1 }, { card: f2 }]] });
    const { s } = play(rig(s0, { hand: [card], deckTop: [d1, d2, d3] }), 0, card);
    expect(s.players[0]!.hand).toEqual([d1, d2, d3]);
    expect(s.players[0]!.area.map((e) => e.card)).toEqual([f1, f2]);
    expect(s.discard).toContain(card);
  });

  it('經典：結算方式相同，青＋偽、琥＋偽也算偽報', () => {
    const pick = picker('classic');
    const card = pick(effect('resupply'));
    const dual = pick((c) => c.intel.classes.includes('forgery') && c.intel.classes.length > 1);
    const d1 = pick((c) => !c.intel.classes.includes('forgery'));
    const d2 = pick((c) => !c.intel.classes.includes('forgery'));
    const s0 = start({ ruleset: 'classic', n: 4, hands: [[card]], areas: [[{ card: dual }]] });
    const { s } = play(rig(s0, { hand: [card], deckTop: [d1, d2] }), 0, card);
    expect(s.players[0]!.hand).toEqual([d1, d2]);
  });

  it('沒有偽報只抽 1 張；牌庫與棄牌堆都空時抽不到牌也不報錯', () => {
    const pick = picker('brisk');
    const card = pick(effect('resupply'));
    const s0 = start({ ruleset: 'brisk', n: 4, hands: [[card]] });
    const { s, events } = play(rig(s0, { hand: [card], deckTop: [], discard: [] }), 0, card);
    expect(s.players[0]!.hand).toEqual([]);
    expect(events.some((e) => e.t === 'fizzle')).toBe(false);
    expect(s.discard).toContain(card);
  });
});
