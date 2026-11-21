import { describe, expect, it } from 'vitest';
import { act, and, effect, exec, hasLegal, passAll, picker, respond, sealedCw, single, start } from '../fixtures/kit';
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

describe('過手', () => {
  it('輕快：接收決策時把情報交給另一人，對方不能拒收', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const cg = pick(effect('consign'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [cg], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1 });
    s = passWindow(act(s, 1, { t: 'play', card: cg, targets: [2] }));
    expect(s.decision).toMatchObject({ k: 'receive', seat: 2, canReject: false });
    expect(hasLegal(s, 2, { t: 'reject' })).toBe(false);
    s = passAll(act(s, 2, { t: 'accept' }));
    expect(s.players[2]!.area.map((e) => e.card)).toEqual([x]);
  });

  it('經典：抵達窗口把情報交給另一人，對方視為被急件指定', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const cg = pick(effect('consign'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [cg], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'window', point: 'arrive', actor: 1 });
    s = respond(s, [[1, { t: 'play', card: cg, targets: [2] }]]);
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'window', point: 'arrive', actor: 2 });
    expect(s.xmit?.forcedBy).toEqual([{ seat: 2, by: 1, why: 'consign' }]);
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 2, canReject: false });
  });

  it('經典：被急件指定的人不能用過手轉走', () => {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const x = pick(and(sealedCw, single('tide')));
    const cg = pick(effect('consign'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[lock, x], [cg], [], []], deckTop: [pick(), pick()] });
    s = passAll(act(s, 0, { t: 'play', card: lock, targets: [1] }));
    expect(s.turnLocks).toEqual([1]);
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'window', point: 'arrive', actor: 1 });
    expect(hasLegal(s, 1, { t: 'play', card: cg, targets: [2] })).toBe(false);
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1, canReject: false });
  });

  it('經典：被過手指定的人不能再轉走；不能指定自己；不能指定已出局者', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const cg1 = pick(effect('consign'));
    const cg2 = pick(effect('consign'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [cg1], [cg2], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    expect(hasLegal(s, 1, { t: 'play', card: cg1, targets: [1] })).toBe(false);
    s = structuredClone(s);
    s.players[3]!.alive = false;
    expect(hasLegal(s, 1, { t: 'play', card: cg1, targets: [3] })).toBe(false);
    s = respond(s, [[1, { t: 'play', card: cg1, targets: [2] }]]);
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'window', point: 'arrive', actor: 2 });
    expect(hasLegal(s, 2, { t: 'play', card: cg2, targets: [3] })).toBe(false);
  });

  it('綁定傳遞：結算前傳遞被重新開始時結算失敗', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const cg = pick(effect('consign'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [cg], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    s = respond(s, [[1, { t: 'play', card: cg, targets: [2] }]]);
    const { events } = exec(s, (t) => {
      t.flow = [{ s: 'main', after: false }, { s: 'resolve' }];
      t.xmit!.id = ++t.xmitSeq;
    });
    expect(events).toContainEqual(expect.objectContaining({ t: 'fizzle', reason: 'xmit-gone' }));
    expect(events.some((e) => e.t === 'arrive' && e.seat === 2)).toBe(false);
  });
});
