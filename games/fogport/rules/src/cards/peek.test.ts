import { cardDef } from '@fogport/content';
import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { act, and, choose, effect, exec, hasLegal, picker, respond, sealedCw, single, start } from '../fixtures/kit';
import { view } from '../view';
import type { FEvent, FState } from '../types';

/** 只關閉「目前這個」回應窗口，停在之後的第一個決策（passAll 會一路穿過所有窗口） */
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

const peekOf = (pick: ReturnType<typeof picker>) => pick(effect('peek'));

describe('窺鏡', () => {
  it('輕快：傳出宣告時檢視未翻開的傳遞中情報，只有使用者知道；沒有猜色', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const pk = peekOf(pick);
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [pk], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    expect(s.decision).toMatchObject({ k: 'window', point: 'xmit' });
    s = respond(s, [[1, { t: 'play', card: pk }]]);
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1 });
    expect(s.known[x]).toContain(1);
    expect(view(s, seatViewer(1)).xmit?.card).toBe(x);
    expect(view(s, seatViewer(2)).xmit?.card).toBeNull();
  });

  it('輕快：已公開的情報不能窺鏡', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const pk = peekOf(pick);
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [pk], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    expect(s.decision).toMatchObject({ k: 'window', point: 'xmit' });
    // 這次傳遞改成明傳（傳出宣告的窗口仍在）
    s.xmit!.faceUp = true;
    s.xmit!.mode = 'open';
    expect(hasLegal(s, 1, { t: 'play', card: pk })).toBe(false);
  });

  it('經典：只在情報抵達自己面前時可用；猜錯只檢視，不公開也不抽牌', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const pk = peekOf(pick);
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [pk], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'window', point: 'arrive', actor: 1 });
    s = respond(s, [[1, { t: 'play', card: pk }]]);
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 1, q: { q: 'color' } });
    const hand = s.players[1]!.hand.length;
    s = choose(s, 1, ['amber']);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1 });
    expect(s.xmit?.faceUp).toBe(false);
    expect(s.players[1]!.hand.length).toBe(hand);
    expect(s.known[x]).toContain(1);
  });

  it('經典：猜中並公開，情報翻開、使用者抽 1 張；猜中但保留則不公開、不抽牌', () => {
    for (const option of ['reveal', 'keep'] as const) {
      const pick = picker('classic');
      const x = pick(and(sealedCw, single('tide')));
      const pk = peekOf(pick);
      let s = start({ ruleset: 'classic', n: 4, hands: [[x], [pk], [], []], deckTop: [pick(), pick()] });
      s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
      s = passWindow(s);
      s = respond(s, [[1, { t: 'play', card: pk }]]);
      s = passWindow(s);
      s = choose(s, 1, ['tide']);
      expect(s.decision).toMatchObject({ k: 'choose', q: { q: 'option', options: ['reveal', 'keep'] } });
      const hand = s.players[1]!.hand.length;
      s = choose(s, 1, [option]);
      expect(s.decision).toMatchObject({ k: 'receive', seat: 1 });
      expect(s.xmit?.faceUp).toBe(option === 'reveal');
      expect(s.players[1]!.hand.length).toBe(hand + (option === 'reveal' ? 1 : 0));
      expect(view(s, seatViewer(2)).xmit?.card).toBe(option === 'reveal' ? x : null);
    }
  });

  it('經典：不是候選者時沒有合法指令（窗口裡也只有候選者看得到）', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const pk1 = peekOf(pick);
    const pk2 = peekOf(pick);
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [pk1], [pk2], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    expect(s.decision).toMatchObject({ k: 'window', point: 'arrive', actor: 1 });
    expect(hasLegal(s, 1, { t: 'play', card: pk1 })).toBe(true);
    expect(hasLegal(s, 2, { t: 'play', card: pk2 })).toBe(false);
  });

  it('空牌庫猜中公開：抽 0 張也不失敗', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const pk = peekOf(pick);
    let s = start({ ruleset: 'classic', n: 4, hands: [[x], [pk], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = passWindow(s);
    s = respond(s, [[1, { t: 'play', card: pk }]]);
    s = passWindow(s);
    s = choose(s, 1, [cardDef(x).intel.classes[0]!]);
    s.deck = [];
    s.discard = [];
    const hand = s.players[1]!.hand.length;
    s = choose(s, 1, ['reveal']);
    expect(s.xmit?.faceUp).toBe(true);
    expect(s.players[1]!.hand.length).toBe(hand);
  });

  it('綁定傳遞：結算前傳遞被重新開始時結算失敗', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const pk = peekOf(pick);
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [pk], [], []], deckTop: [pick(), pick()] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = respond(s, [[1, { t: 'play', card: pk }]]);
    const { events } = exec(s, (t) => {
      t.flow = [{ s: 'main', after: false }, { s: 'resolve' }];
      t.xmit!.id = ++t.xmitSeq;
    });
    expect(events).toContainEqual(expect.objectContaining({ t: 'fizzle', reason: 'xmit-gone' }));
    expect(events.some((e) => e.t === 'peek')).toBe(false);
  });
});
