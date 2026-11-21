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

describe('退件', () => {
  it('取消接收宣告，情報繼續往下傳（不算自願拒收）', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const cr = pick(effect('cancelRecv'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [], [cr], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    s = act(s, 1, { t: 'accept' });
    expect(s.decision).toMatchObject({ k: 'window', point: 'recv' });
    s = respond(s, [[2, { t: 'play', card: cr }]]);
    s = passWindow(s);
    // 原本要收下的 1 號視為拒收，情報傳到下一位 2 號
    expect(s.decision).toMatchObject({ k: 'receive', seat: 2, canReject: true });
    s = passWindow(act(s, 2, { t: 'accept' }));
    expect(s.players[2]!.area.map((e) => e.card)).toEqual([x]);
    expect(s.players[2]!.rejectsThisTurn).toBe(0);
  });

  it('不能用在必須收下的情況（被急件指定）', () => {
    const pick = picker('brisk');
    const lock = pick(effect('lock'));
    const x = pick(and(sealedCw, single('tide')));
    const cr = pick(effect('cancelRecv'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[lock, x], [], [cr], []], deckTop: [pick(), pick()] });
    s = passAll(act(s, 0, { t: 'play', card: lock, targets: [1] }));
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1, canReject: false });
    s = act(s, 1, { t: 'accept' });
    expect(s.decision).toMatchObject({ k: 'window', point: 'recv' });
    expect(hasLegal(s, 2, { t: 'play', card: cr })).toBe(false);
  });

  it('不能用在繞回傳出者（強制收下）', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const cr = pick(effect('cancelRecv'));
    let s = start({ ruleset: 'brisk', n: 3, hands: [[x], [], [cr]], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    s = act(s, 1, { t: 'reject' });
    s = act(s, 2, { t: 'reject' });
    // 傳回傳出者：先開 back 窗口，之後強制收下
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'window', point: 'recv', actor: 0 });
    expect(s.xmit?.declared).toEqual({ seat: 0, forced: true });
    expect(hasLegal(s, 2, { t: 'play', card: cr })).toBe(false);
  });

  it('宣告收下的人不能自己退件', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const cr = pick(effect('cancelRecv'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [cr], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    s = act(s, 1, { t: 'accept' });
    expect(s.decision).toMatchObject({ k: 'window', point: 'recv' });
    expect(hasLegal(s, 1, { t: 'play', card: cr })).toBe(false);
  });

  it('綁定傳遞：結算前傳遞被重新開始時結算失敗', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const cr = pick(effect('cancelRecv'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [], [cr], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    s = act(s, 1, { t: 'accept' });
    s = respond(s, [[2, { t: 'play', card: cr }]]);
    const { events } = exec(s, (t) => {
      t.flow = [{ s: 'main', after: false }, { s: 'resolve' }];
      t.xmit!.id = ++t.xmitSeq;
    });
    expect(events).toContainEqual(expect.objectContaining({ t: 'fizzle', reason: 'xmit-gone' }));
    expect(events.some((e) => e.t === 'cancel')).toBe(false);
  });
});
