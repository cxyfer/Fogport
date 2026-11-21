import { describe, expect, it } from 'vitest';
import { act, choose, effect, eventsOf, legalFor, picker, respond, single, start } from '../fixtures/kit';
import type { FEvent, FState } from '../types';

/** 覆寫手牌與牌庫（kit 會先替先手抽 2 張回合開始的牌） */
function rig(s0: FState, hands: string[][], deckTop: string[], discard: string[] = []): FState {
  const s = structuredClone(s0);
  hands.forEach((h, seat) => {
    const p = s.players[seat]!;
    p.hand = [...h];
    for (const c of h) s.known[c] = [seat];
  });
  s.deck = [...deckTop].reverse();
  s.discard = [...discard];
  return s;
}

function addEvents(events: FEvent[], s: FState): void {
  events.push(...eventsOf(s));
}

describe('fog 迷霧（經典）', () => {
  it('翻開存活人數的牌，從使用者起每人選 1 張放到自己面前', () => {
    const pick = picker('classic');
    const fog = pick(effect('fog'));
    const [a, b, c, d] = [pick(single('tide')), pick(single('amber')), pick(single('tide')), pick(single('amber'))];
    const s0 = start({ ruleset: 'classic', n: 4, hands: [[], [], [], []] });
    const base = rig(s0, [[fog], [], [], []], [a, b, c, d]);
    const events: FEvent[] = [];
    let s = act(base, 0, { t: 'play', card: fog });
    addEvents(events, s);
    s = respond(s, [], events);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 0 });
    s = choose(s, 0, [b]);
    addEvents(events, s);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 1 });
    s = choose(s, 1, [a]);
    addEvents(events, s);
    s = choose(s, 2, [c]);
    addEvents(events, s);
    s = choose(s, 3, [d]);
    addEvents(events, s);
    expect(s.decision?.k).toBe('main');
    expect(s.players.map((p) => p.area.map((e) => e.card))).toEqual([[b], [a], [c], [d]]);
    expect(s.players.every((p) => p.area[0]!.via === 'place' && p.area[0]!.origin === 0)).toBe(true);
    expect(s.looks.filter((l) => l.seat === -1)).toEqual([]);
    expect(events.filter((e) => e.t === 'reveal-top')).toHaveLength(1);
    expect(events.filter((e) => e.t === 'place')).toHaveLength(4);
  });

  it('牌庫空時先把棄牌堆洗入再翻開（D-RULE-20）', () => {
    const pick = picker('classic');
    const fog = pick(effect('fog'));
    const cards = [pick(single('tide')), pick(single('amber')), pick(single('tide')), pick(single('amber'))];
    const s0 = start({ ruleset: 'classic', n: 4, hands: [[], [], [], []] });
    const base = rig(s0, [[fog], [], [], []], [], cards);
    let s = act(base, 0, { t: 'play', card: fog });
    s = respond(s, []);
    for (let i = 0; i < 4; i++) {
      const q = s.decision;
      if (!q || q.k !== 'choose' || !('options' in q.q)) break;
      s = choose(s, q.seat, [q.q.options[0]!]);
    }
    expect(s.players.map((p) => p.area.map((e) => e.card)).flat().sort()).toEqual([...cards].sort());
    expect(s.looks.filter((l) => l.seat === -1)).toEqual([]);
  });

  it('A9：全部放完後才判定一次，第 3 張偽報不會在中途出局', () => {
    const pick = picker('classic');
    const fog = pick(effect('fog'));
    const f1 = pick(single('forgery'));
    const f2 = pick(single('forgery'));
    const [a, f3, c, d] = [pick(single('tide')), pick(single('forgery')), pick(single('tide')), pick(single('amber'))];
    const s0 = start({ ruleset: 'classic', n: 4, hands: [[], [], [], []], areas: [[], [{ card: f1 }, { card: f2 }], [], []] });
    const base = rig(s0, [[fog], [], [], []], [a, f3, c, d]);
    let s = act(base, 0, { t: 'play', card: fog });
    s = respond(s, []);
    s = choose(s, 0, [a]);
    s = choose(s, 1, [f3]);
    expect(s.players[1]!.alive).toBe(true);
    s = choose(s, 2, [c]);
    s = choose(s, 3, [d]);
    expect(s.players[1]!.alive).toBe(false);
    expect(s.elims).toMatchObject([{ seat: 1, by: 0 }]);
  });

  it('整張牌在回應點被作廢：不翻牌、不放置', () => {
    const pick = picker('classic');
    const fog = pick(effect('fog'));
    const voidCard = pick(effect('void'));
    const cards = [pick(single('tide')), pick(single('amber')), pick(single('tide')), pick(single('amber'))];
    const s0 = start({ ruleset: 'classic', n: 4, hands: [[], [], [], []] });
    const base = rig(s0, [[fog], [], [voidCard], []], cards);
    const events: FEvent[] = [];
    let s = act(base, 0, { t: 'play', card: fog });
    addEvents(events, s);
    expect(legalFor(s, 2).some((c) => c.t === 'play' && c.card === voidCard)).toBe(true);
    s = respond(s, [[2, { t: 'play', card: voidCard }]], events);
    s = respond(s, [], events);
    expect(s.players.map((p) => p.area)).toEqual([[], [], [], []]);
    expect(s.looks.filter((l) => l.seat === -1)).toEqual([]);
    expect(s.deck).toEqual([...cards].reverse());
    expect(s.discard).toContain(fog);
    expect(events.some((e) => e.t === 'resolve' && e.voided)).toBe(true);
  });
});
