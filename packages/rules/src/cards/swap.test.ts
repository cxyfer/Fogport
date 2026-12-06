import { describe, expect, it } from 'vitest';
import { act, and, choose, effect, exec, hasLegal, picker, respond, sealedCw, single, start } from '../fixtures/kit';
import type { FState } from '../types';

/** 只關閉目前這個回應窗口 */
function passWindow(s: FState): FState {
  const id = s.decision?.k === 'window' ? s.decision.id : null;
  if (id === null) return s;
  for (;;) {
    const d = s.decision;
    if (!d || d.k !== 'window' || d.id !== id) return s;
    const seat = d.seats.find((x) => !d.subs[x]);
    if (seat === undefined) return s;
    s = act(s, seat, { t: 'pass' });
  }
}

/** 傳出情報並讓其他人都拒收，停在傳回傳出者的窗口（輕快） */
function atBackWindow(s: FState, dir: 'cw' | 'ccw' = 'cw'): FState {
  s = act(s, s.active, { t: 'end' });
  s = act(s, s.active, { t: 'transmit', card: s.players[s.active]!.hand[0]!, dir });
  s = passWindow(s);
  while (s.decision?.k === 'receive') s = act(s, s.decision.seat, { t: 'reject' });
  return s;
}

describe('換單', () => {
  it('輕快：傳回傳出者時用手牌替換；換上的牌改為明傳、重新傳遞，換下的牌棄置', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const y = pick(and(sealedCw, single('amber')));
    const sw = pick(effect('swap'));
    let s = start({ ruleset: 'brisk', n: 3, hands: [[x, y, sw], [], []], deckTop: [pick(), pick()] });
    s = atBackWindow(s);
    expect(s.decision).toMatchObject({ k: 'window', point: 'back' });
    const oldId = s.xmit!.id;
    s = respond(s, [[0, { t: 'play', card: sw }]]);
    s = passWindow(s);
    // D-RULE-11：換上哪張手牌是結算時才選
    expect(s.decision).toMatchObject({ k: 'choose', seat: 0, q: { q: 'cards', label: 'swapCard' } });
    s = choose(s, 0, [y]);
    expect(s.xmit).toMatchObject({ card: y, mode: 'open', faceUp: true, sender: 0, origin: 0 });
    expect(s.xmit!.id).toBeGreaterThan(oldId);
    expect(s.discard).toContain(x);
    expect(s.discard).toContain(sw);
    expect(s.players[0]!.hand).not.toContain(y);
    // 重新傳遞從傳出者開始：第一位候選者是 1
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1 });
  });

  it('輕快：不能換掉明傳的情報', () => {
    const pick = picker('brisk');
    const x = pick((c) => c.intel.mode === 'open' && c.intel.dir === 'cw' && c.intel.classes.length === 1);
    const y = pick(and(sealedCw, single('amber')));
    const sw = pick(effect('swap'));
    let s = start({ ruleset: 'brisk', n: 3, hands: [[x, y, sw], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    while (s.decision?.k === 'receive') s = act(s, s.decision.seat, { t: 'reject' });
    expect(s.decision).toMatchObject({ k: 'window', point: 'back' });
    expect(s.xmit?.faceUp).toBe(true);
    expect(hasLegal(s, 0, { t: 'play', card: sw })).toBe(false);
  });

  it('輕快：手上只剩換單本身時不能使用（沒有牌可以換上）', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const sw = pick(effect('swap'));
    let s = start({ ruleset: 'brisk', n: 3, hands: [[x, sw], [], []], deckTop: [pick(), pick()] });
    // 抽牌階段已經抽了 2 張；這裡只留傳遞用的情報與換單本身
    s.players[0]!.hand = [x, sw];
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    while (s.decision?.k === 'receive') s = act(s, s.decision.seat, { t: 'reject' });
    expect(s.decision).toMatchObject({ k: 'window', point: 'back' });
    expect(hasLegal(s, 0, { t: 'play', card: sw })).toBe(false);
  });

  it('經典：這張換單本身成為情報，明傳、方向不變、不重新傳遞，換下的牌棄置', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const sw = pick(effect('swap'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [sw], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    const oldId = s.xmit!.id;
    const dir = s.xmit!.dir;
    s = respond(s, [[1, { t: 'play', card: sw }]]);
    s = passWindow(s);
    expect(s.xmit).toMatchObject({ card: sw, mode: 'open', faceUp: true, sender: 0, origin: 1, id: oldId, dir });
    expect(s.discard).toContain(x);
    expect(s.discard).not.toContain(sw);
    expect(s.decision).toMatchObject({ k: 'window', point: 'arrive', actor: 1 });
  });

  it('經典：已公開的情報也可以換單', () => {
    const pick = picker('classic');
    const x = pick((c) => c.intel.mode === 'open' && c.intel.dir === 'cw' && c.intel.classes.length === 1);
    const sw = pick(effect('swap'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [sw], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    expect(hasLegal(s, 1, { t: 'play', card: sw })).toBe(true);
  });

  it('綁定傳遞：結算前傳遞被重新開始時結算失敗', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const sw = pick(effect('swap'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [sw], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = respond(s, [[1, { t: 'play', card: sw }]]);
    const { events } = exec(s, (t) => {
      t.flow = [{ s: 'main', after: false }, { s: 'resolve' }];
      t.xmit!.id = ++t.xmitSeq;
    });
    expect(events).toContainEqual(expect.objectContaining({ t: 'fizzle', reason: 'xmit-gone' }));
    expect(events.some((e) => e.t === 'replace')).toBe(false);
  });
});
