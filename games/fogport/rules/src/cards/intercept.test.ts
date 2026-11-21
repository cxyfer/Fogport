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

describe('攔截', () => {
  it('輕快：接收宣告時改傳到攔截者面前，他可以收下', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const ic = pick(effect('intercept'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [], [], [ic]], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1 });
    s = act(s, 1, { t: 'accept' });
    expect(s.decision).toMatchObject({ k: 'window', point: 'recv' });
    s = respond(s, [[3, { t: 'play', card: ic }]]);
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 3, canReject: true });
    s = passAll(act(s, 3, { t: 'accept' }));
    expect(s.players[3]!.area.map((e) => e.card)).toEqual([x]);
  });

  it('輕快：攔截者不收下時，從攔截者的位置繼續往下傳', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const ic = pick(effect('intercept'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [], [], [ic]], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    s = act(s, 1, { t: 'accept' });
    s = respond(s, [[3, { t: 'play', card: ic }]]);
    s = passWindow(s);
    s = passWindow(act(s, 3, { t: 'reject' }));
    // 3 的下一位是傳出者 0：座位 2 不會收到，情報繞回傳出者強制收下
    expect(s.decision).toMatchObject({ k: 'window', point: 'recv', actor: 0 });
    expect(s.xmit).toMatchObject({ candidate: 0, declared: { seat: 0, forced: true } });
    s = passAll(s);
    expect(s.players[0]!.area.map((e) => e.card)).toEqual([x]);
  });

  it('經典：傳出宣告時攔截；不收下就回到原本的路徑', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const ic = pick(effect('intercept'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [], [], [ic]], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    expect(s.decision).toMatchObject({ k: 'window', point: 'xmit' });
    s = respond(s, [[3, { t: 'play', card: ic }]]);
    s = passWindow(s);
    // 攔截者先進入抵達窗口；不收下後回到原本的第一位候選者
    expect(s.decision).toMatchObject({ k: 'window', point: 'arrive', actor: 3 });
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 3 });
    s = act(s, 3, { t: 'reject' });
    expect(s.decision).toMatchObject({ k: 'window', point: 'arrive', actor: 1 });
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1 });
  });

  it('不能攔截自己傳出的情報；沒有傳遞時沒有合法指令', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const ic0 = pick(effect('intercept'));
    const ic2 = pick(effect('intercept'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x, ic0], [], [ic2], []], deckTop: [pick(), pick()] });
    expect(hasLegal(s, 0, { t: 'play', card: ic0 })).toBe(false);
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    expect(hasLegal(s, 0, { t: 'play', card: ic0 })).toBe(false);
    expect(hasLegal(s, 2, { t: 'play', card: ic2 })).toBe(true);
  });

  it('綁定傳遞：結算前傳遞被重新開始時結算失敗', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const ic = pick(effect('intercept'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [], [], [ic]], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = respond(s, [[3, { t: 'play', card: ic }]]);
    const { events } = exec(s, (t) => {
      t.flow = [{ s: 'main', after: false }, { s: 'resolve' }];
      t.xmit!.id = ++t.xmitSeq;
    });
    expect(events).toContainEqual(expect.objectContaining({ t: 'fizzle', reason: 'xmit-gone' }));
    expect(events.some((e) => e.t === 'arrive' && e.seat === 3)).toBe(false);
  });
});
