import { describe, expect, it } from 'vitest';
import { act, effect, eventsOf, legalFor, picker, respond, single, start } from '../fixtures/kit';
import type { FEvent, FState } from '../types';

/** 覆寫先手的手牌與牌庫（kit 會先替先手抽 2 張回合開始的牌） */
function rig(s0: FState, hand: string[], deckTop: string[], discard: string[] = []): FState {
  const s = structuredClone(s0);
  const p = s.players[0]!;
  p.hand = [...hand];
  for (const c of hand) s.known[c] = [0];
  s.deck = [...deckTop].reverse();
  s.discard = [...discard];
  return s;
}

function play(s0: FState, card: string, targets: number[]) {
  const events: FEvent[] = [];
  let s = act(s0, 0, { t: 'play', card, targets });
  events.push(...eventsOf(s));
  s = respond(s, [], events);
  return { s, events };
}

describe('wager 擲簽（經典）', () => {
  it('把牌庫頂一張牌公開放到指定玩家的情報區，之後判定', () => {
    const pick = picker('classic');
    const wager = pick(effect('wager'));
    const top = pick(single('tide'));
    const s0 = start({ ruleset: 'classic', n: 4, hands: [[], [], [], []] });
    const base = rig(s0, [wager], [top]);
    expect(legalFor(base, 0)).toContainEqual({ t: 'play', card: wager, targets: [1] });
    const { s, events } = play(base, wager, [1]);
    expect(s.players[1]!.area).toMatchObject([{ card: top, via: 'place', origin: 0, sender: 0 }]);
    expect(s.discard).toContain(wager);
    expect(events).toContainEqual({ t: 'place', seat: 1, cards: [top], by: 0, via: 'place', cause: { kind: 'card', seat: 0, id: 'wager' } });
  });

  it('放下的牌是第 3 張偽報時照常判定出局', () => {
    const pick = picker('classic');
    const wager = pick(effect('wager'));
    const f1 = pick(single('forgery'));
    const f2 = pick(single('forgery'));
    const f3 = pick(single('forgery'));
    const s0 = start({ ruleset: 'classic', n: 4, hands: [[], [], [], []], areas: [[], [{ card: f1 }, { card: f2 }], [], []] });
    const { s } = play(rig(s0, [wager], [f3]), wager, [1]);
    expect(s.players[1]!.alive).toBe(false);
    expect(s.elims).toMatchObject([{ seat: 1, by: 0 }]);
  });

  it('牌庫與棄牌堆都空：結算失敗，情報區不變', () => {
    const pick = picker('classic');
    const wager = pick(effect('wager'));
    const s0 = start({ ruleset: 'classic', n: 4, hands: [[], [], [], []] });
    const { s, events } = play(rig(s0, [wager], [], []), wager, [1]);
    expect(s.players[1]!.area).toEqual([]);
    expect(events.some((e) => e.t === 'fizzle')).toBe(true);
  });
});
