import { describe, expect, it } from 'vitest';
import { act, effect, eventsOf, picker, respond, single, start } from '../fixtures/kit';
import type { FEvent, FState } from '../types';

/** 覆寫先手的手牌與牌庫（kit 會先替先手抽 2 張回合開始的牌） */
function rig(s0: FState, hand: string[], deckTop: string[]): FState {
  const s = structuredClone(s0);
  const p = s.players[0]!;
  p.hand = [...hand];
  for (const c of hand) s.known[c] = [0];
  s.deck = [...deckTop].reverse();
  s.discard = [];
  return s;
}

function play(s0: FState, card: string) {
  const events: FEvent[] = [];
  let s = act(s0, 0, { t: 'play', card });
  events.push(...eventsOf(s));
  s = respond(s, [], events);
  return { s, events };
}

describe('rebalance 重整（經典）', () => {
  it('棄光手牌再抽同樣張數；棄牌會送 discarded', () => {
    const pick = picker('classic');
    const rebalance = pick(effect('rebalance'));
    const [x, y] = [pick(single('tide')), pick(single('amber'))];
    const [d1, d2] = [pick(single('tide')), pick(single('forgery'))];
    const s0 = start({ ruleset: 'classic', n: 4, hands: [[], [], [], []] });
    const { s, events } = play(rig(s0, [rebalance, x, y], [d1, d2]), rebalance);
    // 結算時手牌只剩 x、y（重整本身已離開手牌），所以棄 2 抽 2
    expect(s.players[0]!.hand).toEqual([d1, d2]);
    expect(s.discard).toEqual(expect.arrayContaining([rebalance, x, y]));
    const discarded = events.filter((e) => e.t === 'discard' && e.reason === 'effect');
    expect(discarded.map((e) => (e.t === 'discard' ? e.card : null)).sort()).toEqual([x, y].sort());
  });

  it('結算時手牌為空：不抽牌', () => {
    const pick = picker('classic');
    const rebalance = pick(effect('rebalance'));
    const d1 = pick(single('tide'));
    const s0 = start({ ruleset: 'classic', n: 4, hands: [[], [], [], []] });
    const { s } = play(rig(s0, [rebalance], [d1]), rebalance);
    expect(s.players[0]!.hand).toEqual([]);
    expect(s.deck).toEqual([d1]);
  });
});
