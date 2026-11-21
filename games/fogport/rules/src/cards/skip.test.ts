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

/** 依序關閉所有回應窗口，停在第一個非窗口決策 */
function passWindows(s: FState): FState {
  while (s.decision?.k === 'window') s = passWindow(s);
  return s;
}

describe('封鎖', () => {
  it('經典：被指定者在決定是否收下時必須拒收，情報直接跳過他', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const sk = pick(effect('skip'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [], [sk], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = respond(s, [[2, { t: 'play', card: sk, targets: [1] }]]);
    s = passWindows(s);
    expect(s.xmit?.skip).toContain(1);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 2, canReject: true });
  });

  it('經典：被急件指定者不受封鎖影響', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const sk = pick(effect('skip'));
    const lock = pick(effect('lock'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[lock, x], [], [sk], []], deckTop: [pick(), pick()] });
    s = passAll(act(s, 0, { t: 'play', card: lock, targets: [1] }));
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = respond(s, [[2, { t: 'play', card: sk, targets: [1] }]]);
    s = passWindows(s);
    expect(s.xmit?.must).toContain(1);
    expect(s.xmit?.skip).toContain(1);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1, canReject: false });
  });

  it('可以封鎖自己（跳過自己），也可以封鎖已出局以外的任何人', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const sk = pick(effect('skip'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [], [sk], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    expect(hasLegal(s, 2, { t: 'play', card: sk, targets: [2] })).toBe(true);
    // 不能指定傳出者（情報繞回傳出者時本來就強制收下）
    expect(hasLegal(s, 2, { t: 'play', card: sk, targets: [0] })).toBe(false);
    s = respond(s, [[2, { t: 'play', card: sk, targets: [2] }]]);
    s = passWindows(s);
    // 1 號先收到；拒收後 2 號被封鎖，情報跳到 3 號
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1 });
    s = passWindows(act(s, 1, { t: 'reject' }));
    expect(s.decision).toMatchObject({ k: 'receive', seat: 3, canReject: true });
  });

  it('沒有傳遞時沒有合法指令', () => {
    const pick = picker('classic');
    const sk = pick(effect('skip'));
    const s = start({ ruleset: 'classic', n: 4, hands: [[], [], [sk], []], deckTop: [pick(), pick()] });
    expect(hasLegal(s, 2, { t: 'play', card: sk, targets: [1] })).toBe(false);
  });

  it('綁定傳遞：結算前傳遞被重新開始時結算失敗', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const sk = pick(effect('skip'));
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [], [sk], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = respond(s, [[2, { t: 'play', card: sk, targets: [1] }]]);
    const { events } = exec(s, (t) => {
      t.flow = [{ s: 'main', after: false }, { s: 'resolve' }];
      t.xmit!.id = ++t.xmitSeq;
    });
    expect(events).toContainEqual(expect.objectContaining({ t: 'fizzle', reason: 'xmit-gone' }));
    expect(events.some((e) => e.t === 'flag')).toBe(false);
  });
});
