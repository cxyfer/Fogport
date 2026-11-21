import { SPECTATOR, seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { act, and, assertNoLeak, choose, effect, eventsOf, exec, filler, hasLegal, hasSkill, isForgery, legalFor, offerAll, passAll, picker, respond, sealedCw, single, start } from '../fixtures/kit';
import { discardCards } from '../prim/hand';
import type { FCmd, FEvent, FState } from '../types';
import { push } from '../util';
import { view } from '../view';

// 批次 F 範例技能：c24.k2（經典 ○）／c24.b1（輕快，隱）沒有手牌時，可抽 2 張。證明手牌歸零事件的可選觸發。

/** 只留下指定的手牌（維持牌的守恆） */
function only(s: FState, seat: number, keep: string[]): FState {
  const t = structuredClone(s);
  const p = t.players[seat]!;
  for (const c of p.hand.filter((x) => !keep.includes(x))) {
    delete t.known[c];
    t.discard.push(c);
  }
  p.hand = p.hand.filter((x) => keep.includes(x));
  return t;
}

function setup(ruleset: 'classic' | 'brisk', faceUp = true) {
  const pick = picker(ruleset);
  const x = pick(and(sealedCw, single('tide')));
  const s0 = start({ ruleset, n: 4, chars: ['c24', null, null, null], faceUp: [faceUp], hands: [[x]], deckTop: Array.from({ length: 6 }, () => pick()) });
  return { s: only(s0, 0, [x]), x };
}

describe('c24.k2／c24.b1 沒有手牌時抽 2 張', () => {
  it('經典：最後一張手牌傳出後手牌歸零 → offer；發動後抽 2 張', () => {
    const { s: s0, x } = setup('classic');
    let s = act(act(s0, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'handEmpty', seat: 0 } });
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c24.k2' })).toBe(true);
    const evs: ReturnType<typeof eventsOf> = [];
    s = offerAll(s, [[0, { t: 'skill', skill: 'c24.k2' }]], evs);
    expect(s.players[0]!.hand).toHaveLength(2);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c24.k2')).toBe(true);
    // 傳遞照常進行
    expect(s.decision?.k).toBe('window');
    assertNoLeak(s, evs);
  });

  it('輕快：c24.b1（隱）翻開時可用，發動後蓋起', () => {
    const { s: s0, x } = setup('brisk');
    let s = act(act(s0, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    expect(s.decision?.k).toBe('offer');
    s = offerAll(s, [[0, { t: 'skill', skill: 'c24.b1' }]]);
    expect(s.players[0]!.hand).toHaveLength(2);
    expect(s.players[0]!.faceUp).toBe(false);
    expect(s.players[0]!.charPublic).toBe(true);
  });

  it('不發動就略過；人物蓋著（輕快）或手牌不是 0 時不開 offer', () => {
    const { s: s0, x } = setup('classic');
    let s = act(act(s0, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = offerAll(s, []);
    expect(s.players[0]!.hand).toHaveLength(0);
    const { s: b, x: bx } = setup('brisk', false);
    const t = passAll(act(act(b, 0, { t: 'end' }), 0, { t: 'transmit', card: bx, dir: 'cw' }));
    expect(t.decision?.k).not.toBe('offer');
    // 手牌還有牌：不開
    const pick = picker('classic');
    const y = pick(and(sealedCw, single('tide')));
    const z = pick(filler);
    const u = start({ ruleset: 'classic', n: 4, chars: ['c24', null, null, null], hands: [[y, z]], deckTop: [pick(filler), pick(filler)] });
    const v = passAll(act(act(u, 0, { t: 'end' }), 0, { t: 'transmit', card: y, dir: 'cw' }));
    expect(v.decision?.k).not.toBe('offer');
  });

  it('when：詢問窗口開著時手牌已補回，legal 不再列出（view 與 state 判斷一致）', () => {
    const { s: s0, x } = setup('classic');
    const s = act(act(s0, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    expect(s.decision?.k).toBe('offer');
    const t = structuredClone(s);
    t.players[0]!.hand.push(t.deck.pop()!);
    expect(hasLegal(t, 0, { t: 'skill', skill: 'c24.k2' })).toBe(false);
    expect(hasLegal(t, 0, { t: 'pass' })).toBe(true);
  });

  it('補牌後再歸零才會再次通知（每個座位歸零時只通知一次）', () => {
    const { s: s0, x } = setup('classic');
    let s = act(act(s0, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = offerAll(s, []);
    // 手牌仍是 0：不再重複開窗口
    s = passAll(s);
    expect(s.decision?.k).not.toBe('offer');
  });
});

// ───────────── 批次 F：輕快與經典的防守型反應 ─────────────

/** 覆寫手牌與牌庫（kit 會先替先手抽 2 張回合開始的牌） */
function rig(s0: FState, hands: string[][], deckTop: string[]): FState {
  const s = structuredClone(s0);
  hands.forEach((h, seat) => {
    const p = s.players[seat]!;
    p.hand = [...h];
    for (const c of h) s.known[c] = [seat];
  });
  s.deck = [...deckTop].reverse();
  return s;
}

/** 傳出指定那張牌的合法指令 */
function transmitOf(s: FState, seat: number, card: string): Extract<FCmd, { t: 'transmit' }> {
  const cmd = legalFor(s, seat).find((c): c is Extract<FCmd, { t: 'transmit' }> => c.t === 'transmit' && c.card === card);
  if (!cmd) throw new Error(`no transmit for ${card}`);
  return cmd;
}

describe('c08.b1 他人使用作廢或窺鏡時抽 1 張（輕快，隱）', () => {
  function setup(faceUp: boolean, respondWith: 'void' | 'burn' = 'void') {
    const pick = picker('brisk');
    const probe = pick(effect('probe'));
    const answer = pick(effect(respondWith));
    const burned = respondWith === 'burn' ? pick(isForgery) : null;
    const deck = [pick(filler), pick(filler)];
    const hands: string[][] = [[probe], [], [answer], []];
    const areas = [[], [], burned ? [{ card: burned }] : [], []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, 'c08', null, null], faceUp: [false, faceUp, false, false], hands, areas, deckTop: deck });
    return { s: rig(s0, hands, deck), probe, answer, burned };
  }

  it('他人打出作廢 → 開 offer；發動後抽 1 張並蓋起', () => {
    const { s: base, probe, answer } = setup(true);
    let s = act(base, 0, { t: 'play', card: probe, targets: [3] });
    const evs: FEvent[] = [];
    s = respond(s, [[2, { t: 'play', card: answer }]], evs);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [1] });
    expect(hasLegal(s, 1, { t: 'skill', skill: 'c08.b1' })).toBe(true);
    s = offerAll(s, [[1, { t: 'skill', skill: 'c08.b1' }]], evs);
    s = passAll(s, evs);
    expect(s.players[1]!.hand).toHaveLength(1);
    expect(s.players[1]!.faceUp).toBe(false);
    expect(s.players[1]!.charPublic).toBe(true);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c08.b1')).toBe(true);
    assertNoLeak(s, evs);
  });

  it('人物蓋著時不可用：被詢問也不列出技能', () => {
    const { s: base, probe, answer } = setup(false);
    let s = act(base, 0, { t: 'play', card: probe, targets: [3] });
    const evs: FEvent[] = [];
    s = respond(s, [[2, { t: 'play', card: answer }]], evs);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 1, 'c08.b1') : false).toBe(false);
    assertNoLeak(s, evs);
  });

  it('不是作廢或窺鏡的牌（焚毀）不觸發', () => {
    const { s: base, probe, answer, burned } = setup(true, 'burn');
    let s = act(base, 0, { t: 'play', card: probe, targets: [3] });
    const evs: FEvent[] = [];
    s = respond(s, [[2, { t: 'play', card: answer, targets: [2], ref: burned! }]], evs);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c08.b1')).toBe(false);
    assertNoLeak(s, evs);
  });
});

describe('c11.b1 被他人指定時抽 1 張（輕快，隱）', () => {
  it('被探口風指定 → 抽 1 張並蓋起', () => {
    const pick = picker('brisk');
    const probe = pick((c) => c.action === 'probe' && c.identityTable!.byFaction.amber === 'draw2');
    const deck = Array.from({ length: 4 }, () => pick(filler));
    const hands: string[][] = [[probe], [], [], []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, 'c11', null, null], faceUp: [false, true, false, false], hands, deckTop: deck });
    let s = act(rig(s0, hands, deck), 0, { t: 'play', card: probe, targets: [1] });
    const evs: FEvent[] = [];
    s = passAll(s, evs);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [1], trig: { id: 'targeted', action: 'probe' } });
    s = offerAll(s, [[1, { t: 'skill', skill: 'c11.b1' }]], evs);
    expect(s.players[1]!.hand).toHaveLength(3); // 探口風抽 2＋技能抽 1
    expect(s.players[1]!.faceUp).toBe(false);
    assertNoLeak(s, evs);
  });

  it('自己指定自己不算「被他人使用」：抄檢自己後不開 c11.b1 的窗口', () => {
    const pick = picker('brisk');
    const rum = pick(effect('rummage'));
    const keep = pick(filler);
    const deck = [pick(filler), pick(filler)];
    const hands: string[][] = [[], [rum, keep], [], []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: [null, 'c11', null, null], faceUp: [false, true, false, false], first: 1, hands, deckTop: deck });
    let s = act(rig(s0, hands, deck), 1, { t: 'play', card: rum, targets: [1] });
    s = passAll(s);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 1 });
    s = choose(s, 1, [keep]);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 1, 'c11.b1') : false).toBe(false);
  });
});

describe('c17.b1 情報被焚毀時的反應（輕快，固定）', () => {
  it('自己的情報被焚毀 → 抽 1 張', () => {
    const pick = picker('brisk');
    const burn = pick(effect('burn'));
    const f = pick(isForgery);
    const deck = [pick(filler), pick(filler)];
    const hands: string[][] = [[burn], [], [], []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c17', null, null, null], hands, areas: [[{ card: f }], [], [], []], deckTop: deck });
    let s = act(rig(s0, hands, deck), 0, { t: 'play', card: burn, targets: [0], ref: f });
    const evs: FEvent[] = [];
    s = passAll(s, evs);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'burned', seat: 0 } });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c17.b1' }]], evs);
    expect(s.players[0]!.hand).toHaveLength(1);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c17.b1')).toBe(true);
    assertNoLeak(s, evs);
  });

  it('他人的情報被焚毀 → 可收入手牌；兩人同時發動時只有一人拿到', () => {
    const pick = picker('brisk');
    const burn = pick(effect('burn'));
    const f = pick(isForgery);
    const deck = [pick(filler), pick(filler)];
    const hands: string[][] = [[burn], [], [], []];
    // 被焚毀的情報屬於 2 號：對 0、1 兩位技能擁有者都是「他人的情報」
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c17', 'c17', null, null], hands, areas: [[], [], [{ card: f }], []], deckTop: deck });
    let s = act(rig(s0, hands, deck), 0, { t: 'play', card: burn, targets: [2], ref: f });
    const evs: FEvent[] = [];
    s = passAll(s, evs);
    expect(s.decision).toMatchObject({ k: 'offer' });
    // 座位順序：回合玩家的下一位起（0 回合 → 1 先、0 最後）
    expect(s.decision && 'seats' in s.decision ? s.decision.seats : []).toEqual([1, 0]);
    s = offerAll(
      s,
      [
        [0, { t: 'skill', skill: 'c17.b1' }],
        [1, { t: 'skill', skill: 'c17.b1' }],
      ],
      evs,
    );
    // 1 號先結算（回合玩家的下一位起）：拿到牌；0 號再結算時牌已不在棄牌堆
    expect(s.players[1]!.hand).toContain(f);
    expect(s.players[0]!.hand).not.toContain(f);
    expect(s.discard).not.toContain(f);
    expect(evs.filter((e) => e.t === 'fizzle' && e.skill === 'c17.b1')).toHaveLength(1);
    assertNoLeak(s, evs);
  });
});

describe('c23.b1 他人棄牌時取 1 張（輕快，固定）', () => {
  it('他人棄 2 張 → 開 offer，選 1 張加入手牌', () => {
    const pick = picker('brisk');
    const [a, b] = [pick(filler), pick(filler)];
    const deck = [pick(filler), pick(filler)];
    const hands: string[][] = [[], [], [a, b], []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c23', null, null, null], hands, deckTop: deck });
    const base = rig(s0, hands, deck);
    const r = exec(base, (t, ev) => {
      push(t, { s: 'main', after: false });
      discardCards(t, 2, [a, b], 'effect', ev);
    });
    let s = r.state;
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'discarded', seat: 2 } });
    const evs = [...r.events];
    s = offerAll(s, [[0, { t: 'skill', skill: 'c23.b1' }]], evs);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 0 });
    s = choose(s, 0, [b]);
    expect(s.players[0]!.hand).toEqual([b]);
    expect(s.discard).not.toContain(b);
    expect(s.discard).toContain(a);
    assertNoLeak(s, evs);
  });

  it('自己棄牌不觸發；沒有可選的牌時也不開窗口', () => {
    const pick = picker('brisk');
    const a = pick(filler);
    const deck = [pick(filler), pick(filler)];
    const hands: string[][] = [[a], [], [], []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c23', null, null, null], hands, deckTop: deck });
    const r = exec(rig(s0, hands, deck), (t, ev) => {
      push(t, { s: 'main', after: false });
      discardCards(t, 0, [a], 'effect', ev);
    });
    expect(r.state.decision?.k).toBe('main');
    expect(r.events.some((e) => e.t === 'offer')).toBe(false);
  });

  it('抄檢他人手牌造成的棄牌也會觸發', () => {
    const pick = picker('brisk');
    const rum = pick(effect('rummage'));
    const [a, b] = [pick(filler), pick(filler)];
    const deck = [pick(filler), pick(filler)];
    const hands: string[][] = [[], [rum], [a, b], []];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c23', null, null, null], hands, first: 1, deckTop: deck });
    let s = act(rig(s0, hands, deck), 1, { t: 'play', card: rum, targets: [2] });
    s = passAll(s);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 1 });
    s = choose(s, 1, [a]);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'discarded', seat: 2 } });
    const evs: FEvent[] = [];
    s = offerAll(s, [[0, { t: 'skill', skill: 'c23.b1' }]], evs);
    s = choose(s, 0, [a]);
    expect(s.players[0]!.hand).toEqual([a]);
    assertNoLeak(s, evs);
  });
});

describe('c01.k1／c02.k1 被探口風或急件鎖定時抽 2 張（經典 ●）', () => {
  it('c01 蓋著被急件指定 → 翻開抽 2 張', () => {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const deck = [pick(filler), pick(filler)];
    const hands: string[][] = [[], [lock], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c01', null, null, null], first: 1, hands, deckTop: deck });
    let s = act(rig(s0, hands, deck), 1, { t: 'play', card: lock, targets: [0] });
    const evs: FEvent[] = [];
    s = passAll(s, evs);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'targeted', action: 'lock' } });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c01.k1' }]], evs);
    expect(s.players[0]!.hand).toHaveLength(2);
    expect(s.players[0]!.faceUp).toBe(true);
    expect(s.players[0]!.charPublic).toBe(true);
    assertNoLeak(s, evs);
  });

  it('c02 蓋著被探口風指定 → 翻開抽 2 張', () => {
    const pick = picker('classic');
    const probe = pick((c) => c.action === 'probe' && c.identityTable!.byFaction.tide === 'draw2');
    const deck = Array.from({ length: 6 }, () => pick(filler));
    const hands: string[][] = [[], [probe], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c02', null, null, null], first: 1, hands, deckTop: deck });
    let s = act(rig(s0, hands, deck), 1, { t: 'play', card: probe, targets: [0] });
    const evs: FEvent[] = [];
    s = passAll(s, evs);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'targeted', action: 'probe' } });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c02.k1' }]], evs);
    expect(s.players[0]!.hand).toHaveLength(4); // 探口風抽 2＋技能抽 2
    expect(s.players[0]!.faceUp).toBe(true);
    assertNoLeak(s, evs);
  });

  it.each(['c01', 'c02'] as const)('%s 翻開時不可用：不列在詢問窗口中', (ch) => {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const deck = [pick(filler), pick(filler)];
    const hands: string[][] = [[], [lock], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [ch, null, null, null], first: 1, hands, deckTop: deck });
    const base = rig(s0, hands, deck);
    base.players[0]!.faceUp = true;
    base.players[0]!.charPublic = true;
    let s = act(base, 1, { t: 'play', card: lock, targets: [0] });
    s = passAll(s);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 0, `${ch}.k1`) : false).toBe(false);
  });
});

describe('c05.k1 自己的牌被作廢時抽 6 張回 2 張（經典 ●）', () => {
  it('被他人作廢 → 翻開、抽 6 張，選 2 張依序放回牌庫頂', () => {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const vd = pick(effect('void'));
    const deck = Array.from({ length: 8 }, () => pick(filler));
    const hands: string[][] = [[lock], [vd], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c05', null, null, null], hands, deckTop: deck });
    let s = act(rig(s0, hands, deck), 0, { t: 'play', card: lock, targets: [1] });
    const evs: FEvent[] = [];
    s = respond(s, [[1, { t: 'play', card: vd }]], evs);
    s = passAll(s, evs);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'cardVoided', seat: 0 } });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c05.k1' }]], evs);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 0 });
    expect(s.players[0]!.hand).toHaveLength(6);
    expect(s.players[0]!.faceUp).toBe(true);
    const [a, b] = s.players[0]!.hand as [string, string];
    s = choose(s, 0, [a]);
    s = choose(s, 0, [b]);
    expect(s.players[0]!.hand).toHaveLength(4);
    // 先選的在最上面
    expect(s.deck.at(-1)).toBe(a);
    expect(s.deck.at(-2)).toBe(b);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c05.k1')).toBe(true);
    assertNoLeak(s, evs);
  });

  it('翻開時不可用', () => {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const vd = pick(effect('void'));
    const deck = [pick(filler), pick(filler)];
    const hands: string[][] = [[lock], [vd], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c05', null, null, null], hands, deckTop: deck });
    const base = rig(s0, hands, deck);
    base.players[0]!.faceUp = true;
    base.players[0]!.charPublic = true;
    let s = act(base, 0, { t: 'play', card: lock, targets: [1] });
    s = respond(s, [[1, { t: 'play', card: vd }]]);
    s = passAll(s);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 0, 'c05.k1') : false).toBe(false);
  });
});

describe('c18.b1 自己使用退件／挑撥／換單時抽 1 張手牌（輕快，固定）', () => {
  function setup(othersHaveCards: boolean) {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const ret = pick(effect('cancelRecv'));
    const other = pick(filler);
    const hands: string[][] = [[x, ret], [], [], othersHaveCards ? [other] : []];
    const deck = [pick(filler), pick(filler)];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c18', null, null, null], hands, deckTop: deck });
    return { s: rig(s0, hands, deck), x, ret, other };
  }

  /** 傳出 x → 1 號宣告收下 → 回合玩家（0）用退件取消，回到窗口收下的時間點 */
  function cancelOwnSend(s: FState, x: string, ret: string): FState {
    let t = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    t = passAll(t);
    t = act(t, 1, { t: 'accept' });
    return respond(t, [[0, { t: 'play', card: ret }]]);
  }

  it('發動後抽指定玩家 1 張手牌；只能選還有手牌的人', () => {
    const { s: base, x, ret } = setup(true);
    const evs: FEvent[] = [];
    let s = cancelOwnSend(base, x, ret);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'cardUsed', action: 'cancelRecv' } });
    expect(hasSkill(s, 0, 'c18.b1')).toBe(true);
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c18.b1', targets: [3] })).toBe(true);
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c18.b1', targets: [1] })).toBe(false); // 1 號沒有手牌
    s = offerAll(s, [[0, { t: 'skill', skill: 'c18.b1', targets: [3] }]], evs);
    expect(s.players[0]!.hand).toHaveLength(1);
    expect(s.players[3]!.hand).toHaveLength(0);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c18.b1')).toBe(true);
    assertNoLeak(s, evs);
  });

  it('其他人都沒有手牌時不開窗口', () => {
    const { s: base, x, ret } = setup(false);
    const evs: FEvent[] = [];
    let s = cancelOwnSend(base, x, ret);
    expect(s.decision?.k).not.toBe('offer');
    s = passAll(s, evs);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c18.b1')).toBe(false);
  });
});

describe('c08.k2 有人使用窺鏡或作廢時可蓋起（經典 ○）', () => {
  function setup(reveal: boolean, answer?: string) {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const vd = answer ?? pick(effect('void'));
    const hands: string[][] = [[vd], [lock], [], []];
    const deck = [pick(filler), pick(filler)];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c08', null, null], first: 1, hands, deckTop: deck });
    let s = rig(s0, hands, deck);
    if (reveal) s = act(s, 1, { t: 'reveal' });
    return { s, lock, vd };
  }

  it('翻開時可發動：他人作廢後蓋起（人物已公開）', () => {
    const { s: base, lock, vd } = setup(true);
    let s = act(base, 1, { t: 'play', card: lock, targets: [2] });
    const evs: FEvent[] = [];
    s = respond(s, [[0, { t: 'play', card: vd }]], evs);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [1], trig: { id: 'cardUsed', action: 'void' } });
    s = offerAll(s, [[1, { t: 'skill', skill: 'c08.k2' }]], evs);
    expect(s.players[1]!.faceUp).toBe(false);
    expect(s.players[1]!.charPublic).toBe(true);
    assertNoLeak(s, evs);
  });

  it('蓋著時（requires 翻開）不列入合法指令', () => {
    const { s: base, lock, vd } = setup(false);
    let s = act(base, 1, { t: 'play', card: lock, targets: [2] });
    const evs: FEvent[] = [];
    s = respond(s, [[0, { t: 'play', card: vd }]], evs);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 1, 'c08.k2') : false).toBe(false);
  });

  it('沒有人使用窺鏡或作廢時不開窗口', () => {
    const { s: base, lock } = setup(true);
    let s = act(base, 1, { t: 'play', card: lock, targets: [2] });
    const evs: FEvent[] = [];
    s = passAll(s, evs);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 1, 'c08.k2') : false).toBe(false);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c08.k2')).toBe(false);
  });
});

describe('c12.k3 因你的探口風抽牌或棄牌時放偽報（經典 ◎）', () => {
  function setup(used = false) {
    const pick = picker('classic');
    const probe = pick((c) => c.action === 'probe' && c.identityTable!.byFaction.amber === 'draw2');
    const [f1, f2] = [pick(isForgery), pick(isForgery)];
    const deck = Array.from({ length: 6 }, () => pick(filler));
    const hands: string[][] = [[probe, f1, f2], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c12', null, null, null], hands, deckTop: deck });
    const s = rig(s0, hands, deck);
    if (used) s.players[0]!.gameUses.push('c12.k3');
    return { s, probe, f1, f2 };
  }

  it('成立：放到探口風對象面前，限定技記入 gameUses', () => {
    const { s: base, probe, f1, f2 } = setup();
    let s = act(base, 0, { t: 'play', card: probe, targets: [1] });
    const evs: FEvent[] = [];
    s = passAll(s, evs);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'probeAction', extra: { do: 'draw2' } } });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c12.k3' }]], evs);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 0 });
    s = choose(s, 0, [f1, f2]);
    expect(s.players[1]!.area.map((e) => e.card).sort()).toEqual([f1, f2].sort());
    expect(s.players[1]!.area.every((e) => e.via === 'place' && e.cause?.id === 'c12.k3')).toBe(true);
    expect(s.players[0]!.hand).toHaveLength(0);
    expect(s.players[0]!.gameUses).toContain('c12.k3');
    assertNoLeak(s, evs);
  });

  it('不成立：限定技已用過時不開窗口', () => {
    const { s: base, probe } = setup(true);
    let s = act(base, 0, { t: 'play', card: probe, targets: [1] });
    const evs: FEvent[] = [];
    s = passAll(s, evs);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 0, 'c12.k3') : false).toBe(false);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c12.k3')).toBe(false);
  });
});

describe('c17.k1 探口風成功時抽對方 1 張手牌（經典 ○）', () => {
  function setup(withVoid = false) {
    const pick = picker('classic');
    const probe = pick((c) => c.action === 'probe' && c.identityTable!.byFaction.amber === 'draw2');
    const vd = withVoid ? pick(effect('void')) : null;
    const keep = pick(filler);
    const deck = Array.from({ length: 5 }, () => pick(filler));
    const hands: string[][] = [[probe], [keep], [], []];
    const handsOut: string[][] = withVoid ? [[probe], [keep], [vd!], []] : hands;
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c17', null, null, null], hands: handsOut, deckTop: deck });
    return { s: rig(s0, handsOut, deck), probe, vd, keep };
  }

  it('成立：探口風結算後抽對方 1 張手牌', () => {
    const { s: base, probe } = setup();
    let s = act(base, 0, { t: 'play', card: probe, targets: [1] });
    const evs: FEvent[] = [];
    s = passAll(s, evs);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'targeted', action: 'probe' } });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c17.k1' }]], evs);
    expect(s.players[0]!.hand).toHaveLength(1);
    expect(s.players[1]!.hand).toHaveLength(2); // 1＋探口風抽 2－被抽 1
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c17.k1')).toBe(true);
    assertNoLeak(s, evs);
  });

  it('不成立：探口風被作廢（未成功使用）時不觸發', () => {
    const { s: base, probe, vd } = setup(true);
    let s = act(base, 0, { t: 'play', card: probe, targets: [1] });
    const evs: FEvent[] = [];
    s = respond(s, [[2, { t: 'play', card: vd! }]], evs);
    s = passAll(s, evs);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c17.k1')).toBe(false);
    expect(s.exile.map((e) => e.card)).toContain(probe);
  });
});

describe('c17.k3 因你的探口風抽牌或棄牌時棄光手牌（經典 ◎）', () => {
  function setup(used = false) {
    const pick = picker('classic');
    const probe = pick((c) => c.action === 'probe' && c.identityTable!.byFaction.amber === 'draw2');
    const keep = pick(filler);
    const deck = Array.from({ length: 5 }, () => pick(filler));
    const hands: string[][] = [[probe], [keep], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c17', null, null, null], hands, deckTop: deck });
    const s = rig(s0, hands, deck);
    if (used) s.players[0]!.gameUses.push('c17.k3');
    return { s, probe };
  }

  it('成立：探口風結算後棄掉對象所有手牌', () => {
    const { s: base, probe } = setup();
    let s = act(base, 0, { t: 'play', card: probe, targets: [1] });
    const evs: FEvent[] = [];
    s = passAll(s, evs);
    // 先過 c17.k1（同一個人物、不同技能）的窗口
    expect(s.decision).toMatchObject({ k: 'offer' });
    s = offerAll(s, [], evs);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'probeAction' } });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c17.k3' }]], evs);
    expect(s.players[1]!.hand).toHaveLength(0);
    expect(s.players[1]!.area).toHaveLength(0);
    expect(s.players[0]!.gameUses).toContain('c17.k3');
    // 1＋探口風抽 2 共 3 張都進了棄牌堆
    expect(evs.filter((e) => e.t === 'discard' && e.seat === 1)).toHaveLength(3);
    assertNoLeak(s, evs);
  });

  it('不成立：限定技已用過時不列出技能', () => {
    const { s: base, probe } = setup(true);
    let s = act(base, 0, { t: 'play', card: probe, targets: [1] });
    const evs: FEvent[] = [];
    s = passAll(s, evs);
    s = offerAll(s, [], evs);
    expect(s.decision?.k === 'offer' ? hasSkill(s, 0, 'c17.k3') : false).toBe(false);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c17.k3')).toBe(false);
  });
});

describe('c21.k1／c22.k1 使用指定牌時抽 2 回 1（經典 ○）', () => {
  it('c21.k1：急件結算成功後抽 2 張，選 1 張放回牌庫頂', () => {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const deck = [pick(filler), pick(filler), pick(filler)];
    const hands: string[][] = [[lock], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c21', null, null, null], hands, deckTop: deck });
    let s = act(rig(s0, hands, deck), 0, { t: 'play', card: lock, targets: [1] });
    const evs: FEvent[] = [];
    s = passAll(s, evs);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'cardResolved', action: 'lock' } });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c21.k1' }]], evs);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 0 });
    const back = s.players[0]!.hand[0]!;
    s = choose(s, 0, [back]);
    expect(s.players[0]!.hand).toHaveLength(1);
    expect(s.deck.at(-1)).toBe(back);
    assertNoLeak(s, evs);
  });

  it('c21.k1 不成立：牌被作廢則不觸發', () => {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const vd = pick(effect('void'));
    const deck = [pick(filler), pick(filler), pick(filler)];
    const hands: string[][] = [[lock], [vd], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c21', null, null, null], hands, deckTop: deck });
    let s = act(rig(s0, hands, deck), 0, { t: 'play', card: lock, targets: [1] });
    const evs: FEvent[] = [];
    s = respond(s, [[1, { t: 'play', card: vd }]], evs);
    s = passAll(s, evs);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c21.k1')).toBe(false);
  });

  it('c22.k1：探口風結算成功後抽 2 張，選 1 張放回牌庫頂', () => {
    const pick = picker('classic');
    const probe = pick((c) => c.action === 'probe' && c.identityTable!.byFaction.amber === 'draw2');
    const deck = Array.from({ length: 5 }, () => pick(filler));
    const hands: string[][] = [[probe], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c22', null, null, null], hands, deckTop: deck });
    let s = act(rig(s0, hands, deck), 0, { t: 'play', card: probe, targets: [1] });
    const evs: FEvent[] = [];
    s = passAll(s, evs);
    expect(s.decision).toMatchObject({ k: 'offer', seats: [0], trig: { id: 'cardResolved', action: 'probe' } });
    s = offerAll(s, [[0, { t: 'skill', skill: 'c22.k1' }]], evs);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 0 });
    const back = s.players[0]!.hand[0]!;
    s = choose(s, 0, [back]);
    expect(s.players[0]!.hand).toHaveLength(1);
    expect(s.deck.at(-1)).toBe(back);
    assertNoLeak(s, evs);
  });

  it('c22.k1 不成立：探口風被作廢則不觸發', () => {
    const pick = picker('classic');
    const probe = pick((c) => c.action === 'probe' && c.identityTable!.byFaction.amber === 'draw2');
    const vd = pick(effect('void'));
    const deck = Array.from({ length: 5 }, () => pick(filler));
    const hands: string[][] = [[probe], [], [vd], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: ['c22', null, null, null], hands, deckTop: deck });
    let s = act(rig(s0, hands, deck), 0, { t: 'play', card: probe, targets: [1] });
    const evs: FEvent[] = [];
    s = respond(s, [[2, { t: 'play', card: vd }]], evs);
    s = passAll(s, evs);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c22.k1')).toBe(false);
  });
});

describe('c23.k2 有人使用探口風時先檢視該牌（經典 ○）', () => {
  it('成立：加入 knownBy，第三方仍看不到；同一時間點只能用一次', () => {
    const pick = picker('classic');
    const probe = pick(effect('probe'));
    const deck = Array.from({ length: 5 }, () => pick(filler));
    const hands: string[][] = [[probe], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c23', null, null], hands, deckTop: deck });
    let s = act(rig(s0, hands, deck), 0, { t: 'play', card: probe, targets: [2] });
    expect(s.decision).toMatchObject({ k: 'window', point: 'card' });
    expect(hasSkill(s, 1, 'c23.k2')).toBe(true);
    expect(hasSkill(s, 3, 'c23.k2')).toBe(false);
    const evs: FEvent[] = [...eventsOf(s)];
    // 回應窗口要所有座位都提交後才結算；respond 會把指定座位以外的都略過
    s = respond(s, [[1, { t: 'skill', skill: 'c23.k2' }]], evs);
    // 檢視者看得到牌，第三方看不到；同一時間點（重開的窗口）不能再發動
    expect(view(s, seatViewer(1)).stack.at(-1)!.card).toBe(probe);
    expect(view(s, seatViewer(3)).stack.at(-1)!.card).toBeNull();
    expect(hasSkill(s, 1, 'c23.k2')).toBe(false);
    assertNoLeak(s, evs);
    s = passAll(s, evs);
    expect(s.exile.find((e) => e.card === probe)?.knownBy).toEqual([0, 1, 2]);
    assertNoLeak(s, evs);
  });

  it('不成立：人物蓋著（requires 翻開）或堆疊上不是探口風時不列出', () => {
    const pick = picker('classic');
    const probe = pick(effect('probe'));
    const lock = pick(effect('lock'));
    const deck = Array.from({ length: 5 }, () => pick(filler));
    const hands: string[][] = [[probe, lock], [], [], []];
    const s0 = start({ ruleset: 'classic', n: 4, chars: [null, 'c23', null, null], hands, deckTop: deck });
    const base = rig(s0, hands, deck);
    const down = structuredClone(base);
    down.players[1]!.faceUp = false;
    down.players[1]!.charPublic = false;
    let s = act(down, 0, { t: 'play', card: probe, targets: [2] });
    expect(hasSkill(s, 1, 'c23.k2')).toBe(false);
    // 堆疊上不是探口風：即使是翻開的人物也不列出
    let t = act(base, 0, { t: 'play', card: lock, targets: [2] });
    expect(hasSkill(t, 1, 'c23.k2')).toBe(false);
  });
});

describe('詢問窗口不可區分性（蓋著的人物）', () => {
  it('蓋著的 c01 與 c04 在他人急件指定時，觀戰者看到的局面與窗口完全相同', () => {
    const pick = picker('classic');
    const lock = pick(effect('lock'));
    const deck = [pick(filler), pick(filler)];
    const hands: string[][] = [[], [lock], [], []];
    const mk = (ch: string) => {
      const s0 = start({ ruleset: 'classic', n: 4, chars: [ch, null, null, null], first: 1, hands, deckTop: deck });
      return passAll(act(rig(s0, hands, deck), 1, { t: 'play', card: lock, targets: [0] }));
    };
    const a = mk('c01');
    const b = mk('c04');
    expect(a.decision).toMatchObject({ k: 'offer', seats: [0] });
    expect(b.decision).toMatchObject({ k: 'offer', seats: [0] });
    expect(JSON.stringify(view(a, SPECTATOR))).toBe(JSON.stringify(view(b, SPECTATOR)));
    assertNoLeak(a);
    assertNoLeak(b);
  });
});
