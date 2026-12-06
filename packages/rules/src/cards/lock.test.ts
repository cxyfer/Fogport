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

describe('急件', () => {
  it('兩套規則組：出牌階段指定一人，本回合傳到他的情報他必須收下', () => {
    for (const ruleset of ['brisk', 'classic'] as const) {
      const pick = picker(ruleset);
      const lock = pick(effect('lock'));
      const x = pick(and(sealedCw, single('tide')));
      let s = start({ ruleset, n: 4, hands: [[lock, x], [], [], []], deckTop: [pick(), pick()] });
      s = passAll(act(s, 0, { t: 'play', card: lock, targets: [1] }));
      expect(s.turnLocks).toEqual([1]);
      s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
      expect(s.xmit?.must).toEqual([1]);
      s = passWindows(s);
      expect(s.decision).toMatchObject({ k: 'receive', seat: 1, canReject: false });
    }
  });

  it('傳出宣告時使用：直接套用到目前的傳遞；可以指定自己', () => {
    for (const ruleset of ['brisk', 'classic'] as const) {
      const pick = picker(ruleset);
      const lock = pick(effect('lock'));
      const x = pick(and(sealedCw, single('tide')));
      let s = start({ ruleset, n: 4, hands: [[lock, x], [], [], []], deckTop: [pick(), pick()] });
      s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
      expect(s.decision).toMatchObject({ k: 'window', point: 'xmit' });
      s = respond(s, [[0, { t: 'play', card: lock, targets: [0] }]]);
      s = passWindows(s);
      expect(s.xmit?.must).toContain(0);
      for (const seat of [1, 2]) {
        expect(s.decision).toMatchObject({ k: 'receive', seat, canReject: true });
        s = passWindows(act(s, seat, { t: 'reject' }));
      }
      expect(s.decision).toMatchObject({ k: 'receive', seat: 3, canReject: true });
      s = act(s, 3, { t: 'reject' });
      // 輕快先開 back 窗口；經典直接進入接收宣告
      if (s.decision?.k === 'window' && s.decision.point === 'back') s = passWindow(s);
      expect(s.decision).toMatchObject({ k: 'window', point: 'recv', actor: 0 });
      expect(s.xmit?.declared).toEqual({ seat: 0, forced: true });
      s = passAll(s);
      expect(s.players[0]!.area.map((e) => e.card)).toEqual([x]);
    }
  });

  it('經典：已出局的目標不列出', () => {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const s = start({ ruleset: 'classic', n: 4, hands: [[lock], [], [], []], deckTop: [pick(), pick()] });
    const t = structuredClone(s);
    t.players[2]!.alive = false;
    expect(hasLegal(t, 0, { t: 'play', card: lock, targets: [2] })).toBe(false);
    expect(hasLegal(s, 0, { t: 'play', card: lock, targets: [2] })).toBe(true);
  });

  it('經典的壓制：急件壓過封鎖，不論結算順序', () => {
    for (const skipFirst of [true, false]) {
      const pick = picker('classic');
      const lock = pick(effect('lock'));
      const skip = pick(effect('skip'));
      const x = pick(and(sealedCw, single('tide')));
      let s = start({ ruleset: 'classic', n: 4, hands: [[lock, x], [], [skip], []], deckTop: [pick(), pick()] });
      s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
      expect(s.decision).toMatchObject({ k: 'window', point: 'xmit' });
      if (skipFirst) {
        s = respond(s, [[2, { t: 'play', card: skip, targets: [1] }]]);
        s = respond(s, [[0, { t: 'play', card: lock, targets: [1] }]]);
      } else {
        s = respond(s, [[0, { t: 'play', card: lock, targets: [1] }]]);
        s = respond(s, [[2, { t: 'play', card: skip, targets: [1] }]]);
      }
      s = passWindows(s);
      expect(s.xmit?.must ?? []).toContain(1);
      expect(s.xmit?.skip ?? []).toContain(1);
      // 急件壓過封鎖：1 號還是要決定收下（強制）
      expect(s.decision).toMatchObject({ k: 'receive', seat: 1, canReject: false });
    }
  });

  it('綁定傳遞：結算前傳遞被重新開始時結算失敗', () => {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const x = pick(and(sealedCw, single('tide')));
    let s = start({ ruleset: 'classic', n: 4, hands: [[lock, x], [], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = respond(s, [[0, { t: 'play', card: lock, targets: [2] }]]);
    const { events } = exec(s, (t) => {
      t.flow = [{ s: 'main', after: false }, { s: 'resolve' }];
      t.xmit!.id = ++t.xmitSeq;
    });
    expect(events).toContainEqual(expect.objectContaining({ t: 'fizzle', reason: 'xmit-gone' }));
    expect(events.some((e) => e.t === 'flag')).toBe(false);
  });
});
