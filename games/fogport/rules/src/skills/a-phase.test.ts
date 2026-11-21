import { describe, expect, it } from 'vitest';
import type { CardDef } from '@fogport/content';
import { mkTrig } from '../events';
import { act, and, assertNoLeak, choose, effect, encrypted, eventsOf, exec, filler, hasLegal, hasSkill, isForgery, legalFor, offerAll, passAll, picker, single, start } from '../fixtures/kit';
import { drawCountFor } from '../mods';
import type { FCmd, FEvent, FState } from '../types';
import { push } from '../util';

// 批次 A：回合階段鉤子、抽牌修飾、回合結束強制效果、牌庫底、手牌交換。
// 測試名只用技能 id 與中性描述；每個技能至少一個成立與一個不成立的情境。

/** 直接把 turnEnd 事件排進流程（不跑完整回合），最後停在 main 以免流程耗盡 */
function turnEndEvent(s: FState, active: number, prep?: (t: FState, ev: FEvent[]) => void): { state: FState; events: FEvent[] } {
  return exec(s, (t, ev) => {
    t.active = active;
    t.turnEndStarted = true;
    prep?.(t, ev);
    push(t, { s: 'emit', trig: mkTrig('turnEnd', { seat: active }) }, { s: 'main', after: false });
  });
}

function cardsOf(s: FState, seat: number): string[] {
  return [...s.players[seat]!.hand];
}

describe('c25.k1 抽牌階段抽 3 張（經典，翻開時）', () => {
  it('自己的抽牌階段抽 3 張；他人照常抽 2 張', () => {
    const pick = picker('classic');
    const s = start({ ruleset: 'classic', n: 4, chars: ['c25', null, null, null], hands: [[], [], [], []], deckTop: Array.from({ length: 12 }, () => pick()) });
    expect(s.players[0]!.faceUp).toBe(true);
    expect(s.players[0]!.hand).toHaveLength(3);
    expect(drawCountFor(s, 0, 2)).toBe(3);
    expect(drawCountFor(s, 1, 2)).toBe(2);
    assertNoLeak(s);
  });

  it('人物蓋著、技能狀態不符，或擁有者已出局時不生效', () => {
    const pick = picker('classic');
    const s = start({ ruleset: 'classic', n: 4, chars: ['c25', null, null, null], hands: [[], [], [], []], deckTop: Array.from({ length: 12 }, () => pick()) });
    const covered = exec(s, (t, ev) => {
      t.players[0]!.faceUp = false;
      t.players[0]!.hand = [];
      drawCardsForTest(t, 0, ev);
    }).state;
    expect(covered.players[0]!.hand).toHaveLength(2);
    const dead = structuredClone(s);
    dead.players[0]!.alive = false;
    expect(drawCountFor(dead, 0, 2)).toBe(2);
  });
});

/** 只抽牌、不經過回合流程的輔助（避免測試依賴 execDraw 的階段細節） */
function drawCardsForTest(s: FState, seat: number, ev: FEvent[]): void {
  const p = s.players[seat]!;
  for (let i = 0; i < drawCountFor(s, seat, 2); i++) {
    const c = s.deck.pop();
    if (!c) break;
    p.hand.push(c);
    s.known[c] = [seat];
  }
  void ev;
}

describe('c02.b1 出牌前抽手牌再奉還（輕快）', () => {
  function setup() {
    const p = picker('brisk');
    const me = [p(filler), p(single('amber'))];
    const one = [p(single('tide')), p(single('tide'))];
    const two = [p(single('amber'))];
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c02', null, null, null],
      first: 0,
      hands: [me, one, two, []],
      deckTop: [p(filler), p(filler)],
    });
    return { s, me, one, two };
  }

  it('抽所有其他玩家各 1 張，再各奉還 1 張', () => {
    const { s: s0 } = setup();
    const before = cardsOf(s0, 0).length;
    let s = act(s0, 0, { t: 'skill', skill: 'c02.b1', opt: 'all' });
    expect(s.decision).toMatchObject({ k: 'choose', q: { label: 'raidReturn' } });
    s = choose(s, 0, [cardsOf(s, 0)[0]!]);
    s = choose(s, 0, [cardsOf(s, 0)[0]!]);
    expect(cardsOf(s, 0)).toHaveLength(before);
    expect(cardsOf(s, 1)).toHaveLength(2);
    expect(cardsOf(s, 2)).toHaveLength(1);
    expect(s.players[0]!.turnUses['c02.b1']).toBe(1);
    assertNoLeak(s);
  });

  it('抽一人 2 張，再奉還 2 張', () => {
    const { s: s0 } = setup();
    let s = act(s0, 0, { t: 'skill', skill: 'c02.b1', opt: 'one', targets: [1] });
    s = choose(s, 0, [cardsOf(s, 0)[0]!]);
    s = choose(s, 0, [cardsOf(s, 0)[0]!]);
    expect(cardsOf(s, 1)).toHaveLength(2);
    expect(s.players[0]!.turnUses['c02.b1']).toBe(1);
  });

  it('不是自己的出牌階段第一動時不再列出', () => {
    const { s: s0, me } = setup();
    let s = act(s0, 0, { t: 'play', card: me[0]! });
    s = passAll(s);
    expect(hasSkill(s, 0, 'c02.b1')).toBe(false);
  });
});

describe('c05.b2 回合結束棄 2 張、牌庫底直接收下（輕快，蓋著可用）', () => {
  function setup(faceUp = false, handSize = 3) {
    const p = picker('brisk');
    const hand = [p(single('tide')), p(single('amber')), p(filler)].slice(0, handSize);
    const bottom = p(single('tide'));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c05', null, null, null],
      faceUp: [faceUp],
      first: 1,
      hands: [hand, [], [], []],
      deckBottom: [bottom],
      deckTop: [p(filler), p(filler)],
    });
    return { s, hand, bottom };
  }

  it('棄 2 張手牌，牌庫底當情報指定他人直接收下；發動後翻開', () => {
    const { s: s0, hand, bottom } = setup();
    const r = turnEndEvent(s0, 0);
    expect(r.state.decision).toMatchObject({ k: 'offer', seats: [0] });
    let s = offerAll(r.state, [[0, { t: 'skill', skill: 'c05.b2', targets: [2] }]], r.events);
    s = choose(s, 0, [hand[0]!, hand[1]!].sort());
    expect(s.players[0]!.hand).toEqual([hand[2]!]);
    expect(s.players[0]!.faceUp).toBe(true);
    expect(s.players[2]!.area.map((e) => e.card)).toEqual([bottom]);
    expect(r.events.some((e) => e.t === 'trigger' && e.skill === 'c05.b2')).toBe(true);
    assertNoLeak(s, r.events);
  });

  it('人物已翻開時不可用（需要蓋著）', () => {
    const { s: s0 } = setup(true);
    const r = turnEndEvent(s0, 0);
    expect(r.state.decision?.k).toBe('main');
    expect(r.state.players[0]!.faceUp).toBe(true);
  });

  it('手牌少於 2 張時詢問窗口仍開，但合法指令不列出技能', () => {
    const { s: s0 } = setup(false, 1);
    const r = turnEndEvent(s0, 0);
    expect(r.state.decision).toMatchObject({ k: 'offer', seats: [0] });
    expect(hasSkill(r.state, 0, 'c05.b2')).toBe(false);
    expect(hasLegal(r.state, 0, { t: 'pass' })).toBe(true);
  });
});

describe('c06.b1 回合結束抽手牌多的人（輕快，翻開時）', () => {
  function setup(faceUp = true, sizes = [5, 4, 3]) {
    const p = picker('brisk');
    const hands: string[][] = [sizeArray(p, 0), sizeArray(p, sizes[0]!), sizeArray(p, sizes[1]!), sizeArray(p, sizes[2]!)];
    const s = start({ ruleset: 'brisk', n: 4, chars: ['c06', null, null, null], faceUp: [faceUp], first: 1, hands, deckTop: [p(filler), p(filler)] });
    return { s };
  }

  it('手牌超過 4 張抽 2 張、4 張抽 1 張；只能選一位', () => {
    const { s: s0 } = setup();
    const r = turnEndEvent(s0, 0);
    expect(r.state.decision).toMatchObject({ k: 'offer', seats: [0] });
    // 3 號只有 3 張：不是合法目標
    expect(hasLegal(r.state, 0, { t: 'skill', skill: 'c06.b1', targets: [3] })).toBe(false);
    const before1 = cardsOf(r.state, 1).length;
    let s = offerAll(r.state, [[0, { t: 'skill', skill: 'c06.b1', targets: [1] }]], r.events);
    expect(cardsOf(s, 1)).toHaveLength(before1 - 2);
    expect(s.players[0]!.faceUp).toBe(false);
    expect(s.players[0]!.charPublic).toBe(true);
    assertNoLeak(s, r.events);
  });

  it('人物蓋著時不可用（需要翻開）', () => {
    const { s: s0 } = setup(false);
    const r = turnEndEvent(s0, 0);
    expect(hasSkill(r.state, 0, 'c06.b1')).toBe(false);
  });

  it('沒有人手牌超過 3 張時不開窗', () => {
    // first=1 會先替 1 號抽 2 張，所以給 1 張
    const { s: s0 } = setup(true, [1, 2, 1]);
    const r = turnEndEvent(s0, 0);
    expect(r.state.decision?.k).toBe('main');
  });
});

function sizeArray(p: (pred?: (c: CardDef) => boolean) => string, n: number): string[] {
  return Array.from({ length: n }, () => p());
}

describe('c09.b2 回合結束不付代價就出局（輕快，強制）', () => {
  function setup(opts: { area?: boolean; handSize?: number } = {}) {
    const p = picker('brisk');
    const real = opts.area ? p(single('tide')) : null;
    const hand = Array.from({ length: opts.handSize ?? 0 }, () => p());
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c09', null, null, null],
      faceUp: [true],
      first: 1,
      hands: [hand, [], [], []],
      areas: [real ? [{ card: real }] : [], [], [], []],
      deckTop: [p(filler), p(filler)],
    });
    return { s, hand, real };
  }

  it('燒毀自己 1 張真情報', () => {
    const { s: s0, real } = setup({ area: true });
    const r = turnEndEvent(s0, 0);
    expect(r.state.decision).toMatchObject({ k: 'choose' });
    const s = choose(r.state, 0, [real!]);
    expect(s.players[0]!.area).toEqual([]);
    expect(s.discard).toContain(real);
    expect(s.players[0]!.alive).toBe(true);
  });

  it('棄 2 張手牌', () => {
    const { s: s0, hand } = setup({ handSize: 2 });
    const r = turnEndEvent(s0, 0);
    const s = choose(r.state, 0, [...hand].sort());
    expect(s.players[0]!.hand).toEqual([]);
    expect(s.discard).toEqual(expect.arrayContaining(hand));
    expect(s.players[0]!.alive).toBe(true);
  });

  it('兩種都可行時先問選項；選燒毀再選牌', () => {
    const { s: s0, real } = setup({ area: true, handSize: 2 });
    let r = turnEndEvent(s0, 0);
    expect(r.state.decision).toMatchObject({ k: 'choose', q: { q: 'option' } });
    r = { state: choose(r.state, 0, ['burn']), events: r.events };
    const s = choose(r.state, 0, [real!]);
    expect(s.players[0]!.alive).toBe(true);
    expect(s.discard).toContain(real);
  });

  it('兩者皆不可行時出局，出局紀錄的 by 為 null', () => {
    const { s: s0 } = setup({ handSize: 1 });
    const r = turnEndEvent(s0, 0);
    expect(r.state.players[0]!.alive).toBe(false);
    expect(r.state.elims[0]).toMatchObject({ seat: 0, by: null, cause: { kind: 'rule' } });
  });

  it('他人回合結束時不觸發', () => {
    const { s: s0, real } = setup({ area: true });
    const r = turnEndEvent(s0, 1);
    expect(r.state.players[0]!.alive).toBe(true);
    expect(r.state.players[0]!.area.map((e) => e.card)).toEqual([real]);
  });
});

describe('c10.b1 抽 4 或回合結束抽 1（輕快）', () => {
  function setup() {
    const p = picker('brisk');
    return start({ ruleset: 'brisk', n: 4, chars: ['c10', null, null, null], first: 0, hands: [[], [], [], []], deckTop: Array.from({ length: 8 }, () => p()) });
  }

  it('抽牌階段二選一：選抽 4，回合結束棄光手牌', () => {
    const s0 = setup();
    expect(s0.decision).toMatchObject({ k: 'choose', q: { label: 'drawMode' } });
    expect((s0.decision as Extract<FState['decision'], { k: 'choose' }>).q).toMatchObject({ options: ['std', 'draw4'] });
    let s = choose(s0, 0, ['draw4']);
    expect(s.decision).toMatchObject({ k: 'main' });
    expect(s.players[0]!.hand).toHaveLength(4);
    expect(drawCountFor(s, 0, 2)).toBe(4);
    const r = turnEndEvent(s, 0);
    expect(r.state.players[0]!.hand).toEqual([]);
    expect(r.state.players[0]!.alive).toBe(true);
  });

  it('選維持原抽牌數，回合結束抽 1 張', () => {
    const s0 = setup();
    let s = choose(s0, 0, ['std']);
    expect(s.players[0]!.hand).toHaveLength(2);
    const before = s.players[0]!.hand.length;
    const r = turnEndEvent(s, 0);
    expect(r.state.players[0]!.hand).toHaveLength(before + 1);
  });

  it('他人回合結束不抽；他人的抽牌數不受影響', () => {
    const s0 = setup();
    const s = choose(s0, 0, ['std']);
    const r = turnEndEvent(s, 1);
    expect(r.state.players[1]!.hand).toHaveLength(0);
    expect(drawCountFor(s, 1, 2)).toBe(2);
  });
});

describe('c15.b1 手牌少於 3 張時額外抽偽報數（輕快，可選）', () => {
  function setup(hand: string[] = []) {
    const p = picker('brisk');
    const cards = hand.length ? hand : [p(isForgery), p(isForgery)];
    const s = start({ ruleset: 'brisk', n: 4, chars: ['c15', null, null, null], first: 0, hands: [cards, [], [], []], deckTop: Array.from({ length: 8 }, () => p()) });
    return { s, cards };
  }

  it('手牌 2 張、其中 2 張偽報：發動後抽 2＋2 張', () => {
    const { s: s0 } = setup();
    expect(s0.decision).toMatchObject({ k: 'offer', seats: [0] });
    expect(hasSkill(s0, 0, 'c15.b1')).toBe(true);
    const evs: FEvent[] = [];
    const s = offerAll(s0, [[0, { t: 'skill', skill: 'c15.b1' }]], evs);
    expect(s.players[0]!.hand).toHaveLength(6);
    expect(evs.some((e) => e.t === 'trigger' && e.skill === 'c15.b1')).toBe(true);
    assertNoLeak(s, evs);
  });

  it('不發動時只抽 2 張', () => {
    const { s: s0 } = setup();
    const s = offerAll(s0, []);
    expect(s.players[0]!.hand).toHaveLength(4);
  });

  it('手中沒有偽報時窗口仍開（公開條件成立），但技能不列出', () => {
    const p = picker('brisk');
    const cards = [p(single('tide')), p(single('amber'))];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c15', null, null, null], first: 0, hands: [cards, [], [], []], deckTop: Array.from({ length: 8 }, () => p()) });
    expect(s0.decision).toMatchObject({ k: 'offer', seats: [0] });
    expect(hasSkill(s0, 0, 'c15.b1')).toBe(false);
  });

  it('手牌已有 3 張時不開窗', () => {
    const p = picker('brisk');
    const cards = [p(single('tide')), p(single('amber')), p(filler)];
    const s0 = start({ ruleset: 'brisk', n: 4, chars: ['c15', null, null, null], first: 0, hands: [cards, [], [], []], deckTop: Array.from({ length: 8 }, () => p()) });
    expect(s0.decision).toMatchObject({ k: 'main' });
  });

  it('與 c25.b1 疊加：修飾器依序串接（2＋偽報數＋1）', () => {
    const { s: s0 } = setup();
    const s = offerAll(s0, []);
    const t = structuredClone(s);
    t.players[0]!.borrowed = { skill: 'c25.b1', from: 1 };
    t.players[0]!.turnFlags.push('extraDraw:2');
    expect(drawCountFor(t, 0, 2)).toBe(5);
  });
});

describe('c19.b2 給 4 張手牌換對方 1 張情報（輕快）', () => {
  function setup(handSize = 4, area: 'real' | 'encrypted' | 'none' = 'real') {
    const p = picker('brisk');
    const hand = Array.from({ length: handSize }, () => p());
    const intel = area === 'real' ? p(single('tide')) : area === 'encrypted' ? p(encrypted) : null;
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c19', null, null, null],
      first: 1,
      hands: [hand, [], [], []],
      areas: [[], intel ? [{ card: intel }] : [], [], []],
      deckTop: [p(), p()],
    });
    return { s, hand, intel };
  }

  it('給對方 4 張手牌，選對方 1 張情報直接收下', () => {
    const { s: s0, hand, intel } = setup();
    const r = turnEndEvent(s0, 1);
    expect(r.state.decision).toMatchObject({ k: 'offer', seats: [0] });
    let s = offerAll(r.state, [[0, { t: 'skill', skill: 'c19.b2' }]], r.events);
    for (const c of [...hand].sort()) s = choose(s, 0, [c]);
    s = choose(s, 0, [intel!]);
    expect(s.players[0]!.hand).toEqual([]);
    expect(s.players[1]!.hand).toEqual(expect.arrayContaining(hand));
    expect(s.players[0]!.area.map((e) => e.card)).toEqual([intel]);
    expect(s.players[1]!.area).toEqual([]);
    assertNoLeak(s, r.events);
  });

  it('手牌不足 4 張時不開窗', () => {
    const { s: s0 } = setup(3);
    const r = turnEndEvent(s0, 1);
    expect(r.state.decision?.k).toBe('main');
  });

  it('對方只有加密情報時不開窗', () => {
    const { s: s0 } = setup(4, 'encrypted');
    const r = turnEndEvent(s0, 1);
    expect(r.state.decision?.k).toBe('main');
  });

  it('自己的回合結束時不觸發', () => {
    const { s: s0 } = setup();
    const r = turnEndEvent(s0, 0);
    expect(r.state.decision?.k).toBe('main');
  });
});

describe('c21.b1 他人回合結束棄牌、棄牌堆的抄檢直接給對方（輕快）', () => {
  function setup(handSize = 1, withRummage = true) {
    const p = picker('brisk');
    const cost = p(filler);
    const rummage = p(effect('rummage'));
    const hand = [cost, ...Array.from({ length: handSize - 1 }, () => p(filler))];
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c21', null, null, null],
      first: 1,
      hands: [hand, [], [], []],
      discard: withRummage ? [rummage] : [],
      deckTop: [p(filler), p(filler)],
    });
    return { s, hand, cost, rummage };
  }

  it('棄 1 張手牌，把棄牌堆的抄檢直接給對方（視為偽報）', () => {
    const { s: s0, cost, rummage } = setup();
    const r = turnEndEvent(s0, 1);
    expect(r.state.decision).toMatchObject({ k: 'offer', seats: [0] });
    let s = offerAll(r.state, [[0, { t: 'skill', skill: 'c21.b1', cards: [cost] }]], r.events);
    expect(s.decision).toMatchObject({ k: 'choose', q: { label: 'deadlyRummage' } });
    s = choose(s, 0, [rummage]);
    expect(s.players[1]!.area.map((e) => e.card)).toEqual([rummage]);
    expect(s.discard).toContain(cost);
    expect(s.discard).not.toContain(rummage);
    expect(s.players[0]!.hand).toEqual([]);
    assertNoLeak(s, r.events);
  });

  it('棄牌堆沒有抄檢時窗口仍開（公開條件成立），但技能不列出', () => {
    const { s: s0 } = setup(1, false);
    const r = turnEndEvent(s0, 1);
    expect(r.state.decision).toMatchObject({ k: 'offer', seats: [0] });
    expect(hasSkill(r.state, 0, 'c21.b1')).toBe(false);
  });

  it('沒有手牌、或自己的回合結束時不開窗', () => {
    const { s: s0 } = setup(1);
    const empty = structuredClone(s0);
    empty.players[0]!.hand = [];
    const r = turnEndEvent(empty, 1);
    expect(r.state.decision?.k).toBe('main');
    const own = turnEndEvent(s0, 0);
    expect(own.state.decision?.k).toBe('main');
  });
});

describe('c24.b2 抽牌階段改抽他人手牌（輕快，蓋著可用）', () => {
  function setup(hand1 = 2, hand2 = 1) {
    const p = picker('brisk');
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c24', null, null, null],
      faceUp: [false],
      first: 0,
      hands: [[], sizeArray(p, hand1), sizeArray(p, hand2), []],
      deckTop: Array.from({ length: 6 }, () => p()),
    });
    return { s };
  }

  it('抽一人最多 2 張手牌，取代本回合抽牌；發動後翻開', () => {
    const { s: s0 } = setup();
    expect(s0.decision).toMatchObject({ k: 'offer', seats: [0] });
    expect(hasLegal(s0, 0, { t: 'skill', skill: 'c24.b2', opt: 'one', targets: [1] })).toBe(true);
    const evs: FEvent[] = [];
    const s = offerAll(s0, [[0, { t: 'skill', skill: 'c24.b2', opt: 'one', targets: [1] }]], evs);
    expect(s.players[0]!.hand).toHaveLength(2);
    expect(s.players[1]!.hand).toHaveLength(0);
    expect(s.players[0]!.faceUp).toBe(true);
    expect(s.players[0]!.turnFlags).toContain('skipDraw');
    expect(evs.filter((e) => e.t === 'draw')).toHaveLength(0);
    assertNoLeak(s, evs);
  });

  it('抽兩人各 1 張', () => {
    const { s: s0 } = setup();
    let s = offerAll(s0, [[0, { t: 'skill', skill: 'c24.b2', opt: 'two' }]]);
    s = choose(s, 0, [1, 2]);
    expect(s.players[0]!.hand).toHaveLength(2);
    expect(s.players[1]!.hand).toHaveLength(1);
    expect(s.players[2]!.hand).toHaveLength(0);
  });

  it('他人沒有手牌時不開窗（沒有合法目標）；照常抽 2 張', () => {
    const { s: s0 } = setup(0, 0);
    expect(s0.decision).toMatchObject({ k: 'main' });
    expect(s0.players[0]!.hand).toHaveLength(2);
    expect(s0.players[0]!.faceUp).toBe(false);
  });
});

describe('c25.b1 抽 3 張再放回 1 張手牌到牌庫頂（輕快）', () => {
  function setup() {
    const p = picker('brisk');
    const s = start({ ruleset: 'brisk', n: 4, chars: ['c25', null, null, null], first: 0, hands: [[], [], [], []], deckTop: Array.from({ length: 8 }, () => p()) });
    return { s };
  }

  it('抽牌時額外抽 1 張（共 3 張），強制放回 1 張到牌庫頂', () => {
    const { s: s0 } = setup();
    expect(s0.decision).toMatchObject({ k: 'choose', q: { label: 'drawThreeReturnOne' } });
    expect(s0.players[0]!.hand).toHaveLength(3);
    expect(drawCountFor(s0, 0, 2)).toBe(3);
    expect(drawCountFor(s0, 1, 2)).toBe(2);
    const card = s0.players[0]!.hand[0]!;
    const s = choose(s0, 0, [card]);
    expect(s.players[0]!.hand).toHaveLength(2);
    expect(s.deck[s.deck.length - 1]).toBe(card);
  });

  it('放回的牌由本人選擇，其他人不知道是哪張', () => {
    const { s: s0 } = setup();
    const card = s0.players[0]!.hand[2]!;
    const evs: FEvent[] = [];
    const s = choose(s0, 0, [card]);
    evs.push(...eventsOf(s));
    assertNoLeak(s, evs);
  });
});

describe('c25.b2 回合結束指定自己情報，其他人展示同色手牌或棄 1 張（輕快）', () => {
  function setup(area: 'real' | 'none' = 'real') {
    const p = picker('brisk');
    const ref = p(single('tide'));
    const same = p(single('tide'));
    const diff = p(single('amber'));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c25', null, null, null],
      first: 0,
      hands: [[], [same], [diff], []],
      areas: [area === 'real' ? [{ card: ref }] : [], [], [], []],
      deckTop: Array.from({ length: 6 }, () => p()),
    });
    return { s, ref, same, diff };
  }

  it('同色者展示、沒有同色者棄 1 張、沒有手牌者不受影響', () => {
    // 先處理 c25.b1 的抽牌後放回
    const { s: base, ref, same, diff } = setup();
    const s0 = choose(base, 0, [base.players[0]!.hand[0]!]);
    const r = turnEndEvent(s0, 0);
    expect(r.state.decision).toMatchObject({ k: 'offer', seats: [0] });
    let s = offerAll(r.state, [[0, { t: 'skill', skill: 'c25.b2', ref }]], r.events);
    expect(s.decision).toMatchObject({ k: 'choose', q: { label: 'colorTaxShow' } });
    s = choose(s, 1, [same]);
    r.events.push(...eventsOf(s));
    expect(s.decision).toMatchObject({ k: 'choose', q: { label: 'colorTaxDiscard' } });
    s = choose(s, 2, [diff]);
    r.events.push(...eventsOf(s));
    expect(r.events.some((e) => e.t === 'show' && e.seat === 1 && e.cards.includes(same))).toBe(true);
    expect(s.players[1]!.hand).toContain(same);
    expect(s.players[2]!.hand).toEqual([]);
    expect(s.discard).toContain(diff);
    assertNoLeak(s, r.events);
  });

  it('自己情報區為空時不開窗', () => {
    const { s: base } = setup('none');
    const s0 = choose(base, 0, [base.players[0]!.hand[0]!]);
    const r = turnEndEvent(s0, 0);
    expect(r.state.decision?.k).toBe('main');
  });

  it('可選擇不發動', () => {
    const { s: base } = setup();
    const s0 = choose(base, 0, [base.players[0]!.hand[0]!]);
    const r = turnEndEvent(s0, 0);
    const s = offerAll(r.state, []);
    expect(s.players[1]!.hand).toHaveLength(1);
    expect(s.discard).toEqual([]);
  });
});

describe('c11.k1 回合開始鎖定任意位玩家（經典，翻開時）', () => {
  function setup() {
    const p = picker('classic');
    const x = p(and(single('tide')));
    const s = start({ ruleset: 'classic', n: 4, chars: ['c11', null, null, null], first: 0, hands: [[x], [], [], []], deckTop: [p(filler), p(filler)] });
    return { s, x };
  }

  it('抽牌前選任意位玩家，本回合傳出時套用到 must', () => {
    const { s: s0 } = setup();
    expect(s0.decision).toMatchObject({ k: 'offer', seats: [0] });
    expect(hasSkill(s0, 0, 'c11.k1')).toBe(true);
    let s = offerAll(s0, [[0, { t: 'skill', skill: 'c11.k1' }]]);
    expect(s.decision).toMatchObject({ k: 'choose', q: { q: 'seats' } });
    s = choose(s, 0, [1]);
    s = choose(s, 0, [2]);
    s = choose(s, 0, []);
    expect(s.turnLocks).toEqual([1, 2]);
    expect(s.decision).toMatchObject({ k: 'main' });
    s = act(s, 0, { t: 'end' });
    expect(s.decision).toMatchObject({ k: 'transmit' });
    const tx = legalFor(s, 0).find((c): c is Extract<FCmd, { t: 'transmit' }> => c.t === 'transmit')!;
    s = act(s, 0, tx);
    expect(s.xmit!.must).toEqual(expect.arrayContaining([1, 2]));
  });

  it('不發動時不鎖定任何玩家', () => {
    const { s: s0 } = setup();
    const s = offerAll(s0, []);
    expect(s.turnLocks).toEqual([]);
    expect(s.decision).toMatchObject({ k: 'main' });
  });

  it('輕快規則組沒有這個技能', () => {
    const p = picker('brisk');
    const s = start({ ruleset: 'brisk', n: 4, chars: ['c11', null, null, null], faceUp: [true], hands: [[p(single('tide'))], [], [], []], deckTop: [p(filler), p(filler)] });
    expect(hasLegal(s, 0, { t: 'skill', skill: 'c11.k1' })).toBe(false);
  });
});
