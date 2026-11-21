import { cardDef } from '@fogport/content';
import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { act, effect, eventsOf, legalFor, picker, respond, single, start } from '../fixtures/kit';
import type { FEvent, FState } from '../types';
import { view } from '../view';

/** 覆寫手牌（kit 會先替先手抽 2 張回合開始的牌） */
function rig(s0: FState, hands: string[][]): FState {
  const s = structuredClone(s0);
  hands.forEach((h, seat) => {
    const p = s.players[seat]!;
    p.hand = [...h];
    for (const c of h) s.known[c] = [seat];
  });
  s.deck = [];
  return s;
}

/** 進入傳遞階段、選牌之前的回應點 */
function toPreXmit(s0: FState): FState {
  return act(s0, 0, { t: 'end' });
}

describe('commission 委託（輕快）', () => {
  it('他人選牌之前宣告顏色：回合玩家只能傳出該顏色，牌移出遊戲', () => {
    const pick = picker('brisk');
    const comm = pick(effect('commission'));
    const tide = pick(single('tide'));
    const forgery = pick(single('forgery'));
    const s0 = start({ ruleset: 'brisk', n: 4, hands: [[], [comm], [], []] });
    const base = rig(s0, [[tide, forgery], [comm], [], []]);
    // 自己的回合不能用（只能回應他人）
    expect(legalFor(base, 0).some((c) => c.t === 'play' && c.card === comm)).toBe(false);

    let s = toPreXmit(base);
    expect(s.decision).toMatchObject({ k: 'window', point: 'preXmit' });
    expect(legalFor(s, 1)).toContainEqual({ t: 'play', card: comm, opt: 'tide' });
    expect(legalFor(s, 1)).toContainEqual({ t: 'play', card: comm, opt: 'forgery' });

    const events: FEvent[] = [];
    s = act(s, 1, { t: 'play', card: comm, opt: 'tide' });
    events.push(...eventsOf(s));
    s = respond(s, [], events); // 回應窗口關閉 → 回到 preXmit
    s = respond(s, [], events); // 結算委託
    expect(s.decision).toMatchObject({ k: 'transmit', seat: 0 });
    expect(s.xmitConstraint).toEqual({ by: 1, color: 'tide', forced: null });
    const tx = legalFor(s, 0).filter((c) => c.t === 'transmit');
    expect(tx.length).toBeGreaterThan(0);
    expect(tx.every((c) => c.t === 'transmit' && cardDef(c.card).intel.classes.includes('tide'))).toBe(true);
    expect(s.exile).toEqual([{ card: comm, knownBy: [0, 1, 2, 3] }]);

    const transmitted = tx[0]!;
    const out = act(s, 0, transmitted);
    expect(out.xmitConstraint).toBeNull();
    expect(out.xmit?.card).toBe(transmitted.t === 'transmit' ? transmitted.card : null);
  });

  it('手上沒有指定顏色：讓使用者檢視對方手牌，之後自由傳出', () => {
    const pick = picker('brisk');
    const comm = pick(effect('commission'));
    const forgery = pick(single('forgery'));
    const s0 = start({ ruleset: 'brisk', n: 4, hands: [[], [comm], [], []] });
    const base = rig(s0, [[forgery], [comm], [], []]);
    const events: FEvent[] = [];
    let s = act(toPreXmit(base), 1, { t: 'play', card: comm, opt: 'tide' });
    events.push(...eventsOf(s));
    s = respond(s, [], events);
    s = respond(s, [], events);
    expect(s.decision).toMatchObject({ k: 'transmit', seat: 0 });
    expect(events).toContainEqual({ t: 'hand-seen', seat: 1, of: 0, cards: [forgery] });
    expect(view(s, seatViewer(1)).players[0]!.hand).toEqual([forgery]);
    expect(view(s, seatViewer(2)).players[0]!.hand).toEqual([]);
    const tx = legalFor(s, 0).filter((c) => c.t === 'transmit');
    expect(tx.some((c) => c.t === 'transmit' && c.card === forgery)).toBe(true);
    expect(s.xmitConstraint).toEqual({ by: 1, color: 'tide', forced: null });
  });

  it('回合玩家自己使用委託不是合法參數', () => {
    const pick = picker('brisk');
    const comm = pick(effect('commission'));
    const s0 = start({ ruleset: 'brisk', n: 4, hands: [[comm], [], [], []] });
    const s = rig(s0, [[comm], [], [], []]);
    const atPoint = toPreXmit(s);
    expect(atPoint.decision?.k).toBe('window');
    expect(legalFor(atPoint, 0).some((c) => c.t === 'play' && c.card === comm)).toBe(false);
  });
});
