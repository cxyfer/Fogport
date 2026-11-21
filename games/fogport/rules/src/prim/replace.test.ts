import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { fogport } from '../module';
import { act, and, assertNoLeak, effect, exec, filler, picker, respond, sealedCw, single, start } from '../fixtures/kit';
import { view } from '../view';
import { replaceXmit, swapArea, swapXmitWithDeckTop } from './replace';

// 原語 3：替換情報（傳遞中、情報區、牌庫頂）

/** 先手傳出暗傳，停在傳出宣告後的回應窗口（尚未開始移動） */
function sealedXmit() {
  const pick = picker('brisk');
  const x = pick(and(sealedCw, single('tide')));
  const y = pick(and(sealedCw, single('amber')));
  let s = start({ ruleset: 'brisk', n: 4, hands: [[x], [y]], deckTop: [pick(filler), pick(filler)] });
  s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
  return { s, x, y, pick };
}

describe('replaceXmit', () => {
  it('換單：origin 改成替換者；暗傳時只有替換者知道換上的牌；換下的牌進替換者手牌，只有替換者與原本知道的人知道', () => {
    const { s, x, y } = sealedXmit();
    const { state, events } = exec(s, (t, ev) => void replaceXmit(t, y, { by: 1, keepDir: true, restart: false, outTo: 'hand' }, ev));
    expect(state.xmit).toMatchObject({ card: y, origin: 1, sender: 0, faceUp: false });
    expect(state.players[1]!.hand).toContain(x);
    expect(state.known[x]).toEqual([0, 1]);
    expect(state.known[y]).toEqual([1]);
    // 事件與 view 不洩漏：旁人看不到換上與換下的牌
    const ev = events.find((e) => e.t === 'replace')!;
    expect(fogport.redact(ev, seatViewer(2))).toMatchObject({ in: null, out: null });
    expect(fogport.redact(ev, seatViewer(0))).toMatchObject({ in: null, out: x });
    expect(fogport.redact(ev, seatViewer(1))).toMatchObject({ in: y, out: x });
    expect(view(state, seatViewer(2)).xmit?.card).toBeNull();
    assertNoLeak(state, events);
  });

  it('改成明傳：換上的牌所有人都看得到', () => {
    const { s, y } = sealedXmit();
    const { state } = exec(s, (t, ev) => void replaceXmit(t, y, { by: 1, mode: 'open', keepDir: true, restart: false, outTo: 'discard' }, ev));
    expect(state.xmit).toMatchObject({ faceUp: true, mode: 'open', card: y });
    expect(view(state, seatViewer(3)).xmit?.card).toBe(y);
  });

  it('重新傳遞：Xmit.id 遞增、從傳出者重新開始；綁定舊傳遞的效果結算失敗', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const y = pick(and(sealedCw, single('amber')));
    const lock = pick(effect('lock'));
    let s = start({ ruleset: 'brisk', n: 4, hands: [[x, lock], [y]], deckTop: [pick(filler), pick(filler)] });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    // 傳出者鎖定座位 2，放上堆疊（綁定目前的傳遞），尚未結算
    s = respond(s, [[0, { t: 'play', card: lock, targets: [2] }]]);
    expect(s.stack).toHaveLength(1);
    const oldId = s.xmit!.id;
    const t = structuredClone(s);
    const ev: import('../types').FEvent[] = [];
    replaceXmit(t, y, { by: 1, mode: 'open', keepDir: true, restart: true, outTo: 'discard' }, ev);
    expect(t.xmit!.id).toBeGreaterThan(oldId);
    expect(t.xmit).toMatchObject({ pos: 0, candidate: null, must: [] });
    // 結算堆疊：舊的鎖定失敗，新傳遞不受影響
    t.decision = null;
    t.flow.push({ s: 'resolve' });
    const { state, events } = exec(t, () => {});
    expect(events.some((e) => e.t === 'fizzle' && e.reason === 'xmit-gone')).toBe(true);
    expect(state.xmit?.must ?? []).toEqual([]);
  });

  it('沒有傳遞、或牌不在手上：回傳 false 並送出 fizzle', () => {
    const pick = picker('brisk');
    const s = start({ ruleset: 'brisk', n: 4, hands: [[pick(filler)]], deckTop: [pick(filler), pick(filler)] });
    exec(s, (t, ev) => {
      expect(replaceXmit(t, 'c000', { by: 0, keepDir: true, restart: false, outTo: 'hand' }, ev)).toBe(false);
      expect(ev.at(-1)).toMatchObject({ t: 'fizzle', reason: 'xmit-gone' });
    });
  });
});

describe('swapArea', () => {
  it('情報區換位：連同來源與責任歸屬一起換；不算收下，但重新判定（可能出局）', () => {
    const pick = picker('brisk');
    const [f1, f2, f3] = [pick(single('forgery')), pick(single('forgery')), pick(single('tide'))];
    const s = start({
      ruleset: 'brisk',
      n: 4,
      areas: [[{ card: f3, sender: 2 }], [{ card: f1 }, { card: f2 }]],
      deckTop: [pick(filler), pick(filler)],
    });
    const forg = s.players[1]!.area[0]!.card;
    const { state, events } = exec(s, (t, ev) => void swapArea(t, { seat: 0, card: f3 }, { seat: 1, card: forg }, 2, ev));
    expect(state.players[1]!.area.map((e) => e.card)).toContain(f3);
    expect(state.players[0]!.area.map((e) => e.card)).toEqual([forg]);
    expect(events.filter((e) => e.t === 'area-move')).toHaveLength(2);
    expect(state.players[0]!.area[0]!.origin).toBe(2);
  });

  it('其中一張是加密牌：換位失敗', () => {
    const pick = picker('brisk');
    const e = pick((c) => c.intel.markers.includes('encrypted'));
    const f = pick(single('forgery'));
    const s = start({ ruleset: 'brisk', n: 4, areas: [[{ card: e }], [{ card: f }]], deckTop: [pick(filler), pick(filler)] });
    exec(s, (t, ev) => {
      expect(swapArea(t, { seat: 0, card: e }, { seat: 1, card: f }, 2, ev)).toBe(false);
      expect(ev.at(-1)).toMatchObject({ reason: 'encrypted' });
    });
  });
});

describe('swapXmitWithDeckTop', () => {
  it('傳遞中的情報與牌庫頂互換，保持朝向，責任歸屬改成替換者', () => {
    const { s, x } = sealedXmit();
    const top = s.deck[s.deck.length - 1]!;
    const { state } = exec(s, (t, ev) => void swapXmitWithDeckTop(t, 2, ev));
    expect(state.xmit).toMatchObject({ card: top, origin: 2, faceUp: false });
    expect(state.deck[state.deck.length - 1]).toBe(x);
    expect(state.known[top]).toEqual([2]);
  });

  it('暗的換到牌庫頂：只有原本知道的人（傳出者）看得到換下的牌；替換者只知道換上的牌（事件不洩漏）', () => {
    const { s, x } = sealedXmit();
    const top = s.deck[s.deck.length - 1]!;
    const { state, events } = exec(s, (t, ev) => void swapXmitWithDeckTop(t, 2, ev));
    expect(state.known[x]).toEqual([0]);
    const ev = events.find((e) => e.t === 'replace')!;
    expect(fogport.redact(ev, seatViewer(0))).toMatchObject({ out: x, in: null });
    expect(fogport.redact(ev, seatViewer(2))).toMatchObject({ out: null, in: top });
    expect(fogport.redact(ev, seatViewer(3))).toMatchObject({ out: null, in: null });
    expect(fogport.hiddenFacts(state)).toContainEqual({ id: `deck:${x}`, token: x, visibleTo: [0] });
    assertNoLeak(state, events);
  });

  it('換上後改成明的：換下的暗牌仍不公開（舊版 redact 只看換上後的朝向，會洩漏換下的牌）', () => {
    const { s, x, y } = sealedXmit();
    const { state, events } = exec(s, (t, ev) => void replaceXmit(t, y, { by: 1, mode: 'open', keepDir: true, restart: false, outTo: 'deckBottom' }, ev));
    const ev = events.find((e) => e.t === 'replace')!;
    expect(fogport.redact(ev, seatViewer(3))).toMatchObject({ in: y, out: null });
    expect(fogport.redact(ev, seatViewer(0))).toMatchObject({ in: y, out: x });
    expect(state.deck[0]).toBe(x);
    assertNoLeak(state, events);
  });
});
