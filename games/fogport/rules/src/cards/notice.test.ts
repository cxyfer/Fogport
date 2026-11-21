import { describe, expect, it } from 'vitest';
import { act, assertNoLeak, choose, effect, eventsOf, exec, legalFor, picker, respond, single, start } from '../fixtures/kit';
import { placeIntel } from '../prim/place';
import type { FEvent, FState } from '../types';

/** 覆寫手牌與牌庫（kit 會先替先手抽 2 張回合開始的牌） */
function rig(s0: FState, hands: string[][], deckTop: string[] = []): FState {
  const s = structuredClone(s0);
  hands.forEach((h, seat) => {
    const p = s.players[seat]!;
    p.hand = [...h];
    for (const c of h) s.known[c] = [seat];
  });
  s.deck = [...deckTop].reverse();
  return s;
}

describe('notice 布告（輕快）', () => {
  it('與另一人各隨機交出一張手牌', () => {
    const pick = picker('brisk');
    const notice = pick(effect('notice'));
    const a1 = pick(single('tide'));
    const a2 = pick(single('amber'));
    const b1 = pick(single('tide'));
    const b2 = pick(single('forgery'));
    const s0 = start({ ruleset: 'brisk', n: 4, hands: [[], [b1, b2], [], []] });
    const base = rig(s0, [[notice, a1, a2], [b1, b2], [], []]);
    expect(legalFor(base, 0)).toContainEqual({ t: 'play', card: notice, targets: [1] });

    const events: FEvent[] = [];
    let s = act(base, 0, { t: 'play', card: notice, targets: [1] });
    events.push(...eventsOf(s));
    s = respond(s, [], events);
    expect(s.decision?.k).toBe('main');
    expect(s.players[0]!.hand).toHaveLength(2);
    expect(s.players[1]!.hand).toHaveLength(2);
    // 雙方各保留一張自己的、各拿到一張對方的
    expect(s.players[0]!.hand.filter((c) => [a1, a2].includes(c))).toHaveLength(1);
    expect(s.players[0]!.hand.filter((c) => [b1, b2].includes(c))).toHaveLength(1);
    expect(s.players[1]!.hand.filter((c) => [a1, a2].includes(c))).toHaveLength(1);
    expect(s.players[1]!.hand.filter((c) => [b1, b2].includes(c))).toHaveLength(1);
    expect(events.filter((e) => e.t === 'give')).toHaveLength(2);
    assertNoLeak(s, events);
  });

  it('對方沒有手牌、或指定自己：不是合法參數', () => {
    const pick = picker('brisk');
    const notice = pick(effect('notice'));
    const own = pick(single('tide'));
    const s0 = start({ ruleset: 'brisk', n: 4, hands: [[], [], [], []] });
    const s = rig(s0, [[notice, own], [], [], []]);
    const plays = legalFor(s, 0).filter((c) => c.t === 'play' && c.card === notice);
    expect(plays.every((c) => c.t === 'play' && !c.targets?.includes(0) && !c.targets?.includes(1))).toBe(true);
  });

  it('被收下當情報時，收下者依身分抽 2 張（牌留在情報區）', () => {
    const pick = picker('brisk');
    const notice = pick((c) => c.action === 'notice' && c.identityTable!.byFaction.amber === 'draw2');
    const held = pick(single('tide'));
    const [d1, d2] = [pick(single('tide')), pick(single('amber'))];
    const s0 = start({ ruleset: 'brisk', n: 4, hands: [[], [held], [], []] });
    const base = rig(s0, [[notice], [held], [], []], [d1, d2]);
    const { state, events } = exec(base, (t, ev) =>
      void placeIntel(t, 1, [{ card: notice, from: 'hand', owner: 0 }], { by: 0, via: 'direct', cause: null }, ev),
    );
    expect(state.players[1]!.area.map((e) => e.card)).toEqual([notice]);
    expect(state.players[1]!.hand).toEqual([held, d1, d2]);
    expect(events.some((e) => e.t === 'place' && e.seat === 1)).toBe(true);
    assertNoLeak(state, events);
  });

  it('被收下當情報而且是棄 1 時，由收下者選一張棄置', () => {
    const pick = picker('brisk');
    const notice = pick((c) => c.action === 'notice' && c.identityTable!.byFaction.amber === 'discard1');
    const [h1, h2] = [pick(single('tide')), pick(single('amber'))];
    const spare = pick(single('tide'));
    const s0 = start({ ruleset: 'brisk', n: 4, hands: [[], [h1, h2], [], []] });
    const base = rig(s0, [[notice, spare], [h1, h2], [], []]);
    const { state, events } = exec(base, (t, ev) =>
      void placeIntel(t, 1, [{ card: notice, from: 'hand', owner: 0 }], { by: 0, via: 'direct', cause: null }, ev),
    );
    expect(state.decision).toMatchObject({ k: 'choose', seat: 1 });
    const out = choose(state, 1, [h1]);
    expect(out.players[1]!.hand).toEqual([h2]);
    expect(out.discard).toContain(h1);
    expect(eventsOf(out)).toContainEqual({ t: 'discard', seat: 1, card: h1, reason: 'effect' });
    expect(out.players[1]!.area.map((e) => e.card)).toEqual([notice]);
    assertNoLeak(out, [...events, ...eventsOf(out)]);
  });
});
