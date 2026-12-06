import { cardDef, type CardDef } from '@fogport/content';
import { seatViewer } from '@platform/game-sdk';
import { describe, expect, it } from 'vitest';
import { act, and, assertNoLeak, choose, effect, eventsOf, filler, hasLegal, hasSkill, offerAll, passAll, picker, respond, sealedCw, single, start } from '../fixtures/kit';
import type { FEvent, FState } from '../types';
import { view } from '../view';

// 批次 C 測試：傳遞干擾（替換、改由自己收下、抵達與傳回時機、額外傳出、傳出方式修飾）。
// 每個技能至少一個「成立」與一個「不成立」；涉及隱藏資訊的另外檢查 view／hiddenFacts。

const plain = (cls: 'tide' | 'amber' | 'forgery') => (c: CardDef) =>
  c.intel.classes.length === 1 && c.intel.classes[0] === cls && !c.intel.markers.includes('encrypted');

/** 批次 B 的 c14.b1 會在開局問仇敵選擇：先回答，讓測試從主要流程開始 */
function settleSetup(s: FState): FState {
  if (s.decision?.k !== 'setup') return s;
  const opts = (s.decision.q as { options?: number[] }).options ?? [];
  return act(s, s.decision.seat, { t: 'choose', pick: [opts[0]!] });
}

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

/** 結束目前的出牌階段並傳出；停在傳出宣告後的第一個決策 */
function beginTransmit(s: FState, card: string, o: { mode?: 'sealed' | 'open' | 'courier'; target?: number; dir?: 'cw' | 'ccw' } = {}): FState {
  let t = s;
  // 空手牌之類的詢問窗口先全部略過
  while (t.decision?.k === 'offer') t = offerAll(t, []);
  t = act(t, t.active, { t: 'end' });
  const intel = cardDef(card).intel;
  const cmd =
    o.mode === 'courier'
      ? ({ t: 'transmit', card, mode: 'courier', target: o.target! } as const)
      : ({ t: 'transmit', card, dir: o.dir ?? intel.dir, ...(o.mode ? { mode: o.mode } : {}) } as const);
  return act(t, t.active, cmd);
}

/** 測試接縫：直接讓某人翻開（省去等他自己的回合） */
function reveal(s: FState, seat: number): FState {
  const t = structuredClone(s);
  const p = t.players[seat]!;
  p.faceUp = true;
  p.charPublic = true;
  return t;
}

/** 已經用掉某個限定技 */
function used(s: FState, seat: number, id: string): FState {
  const t = structuredClone(s);
  t.players[seat]!.gameUses.push(id);
  return t;
}

describe('c02.b2 接收宣告時交換真情報（輕快，固定）', () => {
  function atRecv() {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const mine = pick(plain('amber'));
    const theirs = pick(plain('tide'));
    let s = start({
      ruleset: 'brisk',
      n: 4,
      chars: [null, null, 'c02', null],
      hands: [[x], [], [], []],
      areas: [[], [{ card: theirs }], [{ card: mine }], []],
      deckTop: [pick(filler), pick(filler)],
    });
    s = beginTransmit(s, x);
    s = passWindows(s);
    s = act(s, 1, { t: 'accept' });
    return { s, x, mine, theirs };
  }

  it('他人的接收宣告中互換你的真情報與對方一張情報；傳遞不受影響', () => {
    const { s: s0, x, mine, theirs } = atRecv();
    expect(s0.decision).toMatchObject({ k: 'window', point: 'recv', actor: 1 });
    expect(hasSkill(s0, 2, 'c02.b2')).toBe(true);
    let s = respond(s0, [[2, { t: 'skill', skill: 'c02.b2', targets: [1], ref: mine }]]);
    expect(s.decision).toMatchObject({ k: 'choose', seat: 2 });
    s = choose(s, 2, [theirs]);
    expect(s.players[1]!.area.map((e) => e.card)).toEqual([mine]);
    expect(s.players[2]!.area.map((e) => e.card)).toEqual([theirs]);
    // 不算接收：原宣告仍在，之後照常收下
    expect(s.xmit).toMatchObject({ candidate: 1, declared: { seat: 1 } });
    assertNoLeak(s);
    s = passAll(s);
    expect(s.players[1]!.area.map((e) => e.card)).toEqual([mine, x]);
  });

  it('不是他人的接收宣告、沒有真情報、蓋著時都不可用', () => {
    const { s } = atRecv();
    // 尚未宣告收下
    const before = structuredClone(s);
    before.xmit!.declared = null;
    expect(hasSkill(before, 2, 'c02.b2')).toBe(false);
    // 沒有真情報
    const empty = structuredClone(s);
    empty.players[2]!.area = [];
    expect(hasSkill(empty, 2, 'c02.b2')).toBe(false);
    // 蓋著（固定人物被強制蓋起時）
    const covered = structuredClone(s);
    covered.players[2]!.faceUp = false;
    expect(hasSkill(covered, 2, 'c02.b2')).toBe(false);
  });
});

describe('c04.b1 接收宣告時焚毀對方情報（輕快，隱）', () => {
  function atRecv(faceUp: boolean) {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const pk = pick(effect('peek'));
    const extra = pick(filler);
    const victim = pick(plain('amber'));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: [null, null, 'c04', null],
      faceUp: [false, false, faceUp, false],
      hands: [[x], [], [pk, extra], []],
      areas: [[], [{ card: victim }], [], []],
      deckTop: [pick(filler), pick(filler)],
    });
    let t = beginTransmit(s, x);
    t = passWindows(t);
    t = act(t, 1, { t: 'accept' });
    return { s: t, pk, extra, victim };
  }

  it('棄 1 張窺鏡，蓋起人物並焚毀對手一張情報', () => {
    const { s, pk, victim } = atRecv(true);
    expect(hasSkill(s, 2, 'c04.b1')).toBe(true);
    let t = respond(s, [[2, { t: 'skill', skill: 'c04.b1', targets: [1], cards: [pk] }]]);
    expect(t.decision).toMatchObject({ k: 'choose', seat: 2 });
    t = choose(t, 2, [victim]);
    expect(t.players[1]!.area).toHaveLength(0);
    expect(t.discard).toContain(victim);
    expect(t.discard).toContain(pk);
    expect(t.players[2]!.faceUp).toBe(false);
    // 原宣告仍在
    expect(t.xmit).toMatchObject({ declared: { seat: 1 } });
    assertNoLeak(t);
  });

  it('棄 2 張手牌也可以發動', () => {
    const { s, pk, extra } = atRecv(true);
    let t = respond(s, [[2, { t: 'skill', skill: 'c04.b1', targets: [1], cards: [pk, extra] }]]);
    t = choose(t, 2, [t.players[1]!.area[0]!.card]);
    expect(t.discard).toContain(pk);
    expect(t.discard).toContain(extra);
  });

  it('蓋著、沒有足夠代價、對方沒有情報時不可用', () => {
    const { s, pk, extra } = atRecv(false);
    expect(hasSkill(s, 2, 'c04.b1')).toBe(false);
    const { s: up, pk: pk2, extra: extra2 } = atRecv(true);
    const poor = structuredClone(up);
    poor.players[2]!.hand = [extra2];
    expect(hasSkill(poor, 2, 'c04.b1')).toBe(false);
    const noVictim = structuredClone(up);
    noVictim.players[1]!.area = [];
    expect(hasSkill(noVictim, 2, 'c04.b1')).toBe(false);
    void pk;
    void pk2;
  });
});

describe('c04.b2 接收宣告時改由自己收下（輕快，顯）', () => {
  function atRecv() {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: [null, null, 'c04', null],
      hands: [[x], [], [], []],
      deckTop: [pick(filler), pick(filler)],
    });
    let t = beginTransmit(s, x);
    t = passWindows(t);
    t = act(t, 1, { t: 'accept' });
    return { s: t, x };
  }

  it('翻開並直接收下，原收下者什麼都拿不到', () => {
    const { s, x } = atRecv();
    expect(hasSkill(s, 2, 'c04.b2')).toBe(true);
    let t = respond(s, [[2, { t: 'skill', skill: 'c04.b2', targets: [1] }]]);
    expect(t.xmit).toBeNull();
    expect(t.players[2]!.faceUp).toBe(true);
    expect(t.players[2]!.area).toMatchObject([{ card: x, via: 'direct', sender: 2, origin: 2 }]);
    expect(t.players[1]!.area).toHaveLength(0);
    assertNoLeak(t);
    // 收下成立後的回應窗口可以照常關閉
    t = passAll(t);
    expect(t.players[1]!.area).toHaveLength(0);
  });

  it('自己是接收者、尚未宣告收下、人物翻開時都不可用', () => {
    const { s, x } = atRecv();
    // 尚未宣告：回到傳出宣告的窗口
    const pick2 = picker('brisk');
    const before = beginTransmit(start({ ruleset: 'brisk', n: 4, chars: [null, null, 'c04', null], hands: [[x], [], [], []], deckTop: [pick2(filler), pick2(filler)] }), x);
    expect(hasSkill(before, 2, 'c04.b2')).toBe(false);
    // 自己是接收者
    const own = structuredClone(s);
    own.xmit!.declared = { seat: 2, forced: false };
    expect(hasSkill(own, 2, 'c04.b2')).toBe(false);
    // 人物已翻開（顯＝蓋著時可用）
    const up = structuredClone(s);
    up.players[2]!.faceUp = true;
    expect(hasSkill(up, 2, 'c04.b2')).toBe(false);
  });
});

describe('c08.b2 他人回合檢視未翻開的情報（輕快，顯）', () => {
  function atXmit() {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: [null, null, 'c08', null],
      hands: [[x], [], [], []],
      deckTop: [pick(filler), pick(filler)],
    });
    return { s: beginTransmit(s, x), x };
  }

  it('先檢視，再選翻開並抽 1 張；只有自己看得到', () => {
    const { s, x } = atXmit();
    expect(hasSkill(s, 2, 'c08.b2')).toBe(true);
    let t = respond(s, [[2, { t: 'skill', skill: 'c08.b2' }]]);
    expect(t.decision).toMatchObject({ k: 'choose', seat: 2 });
    expect(view(t, seatViewer(2)).xmit?.card).toBe(x);
    expect(view(t, seatViewer(3)).xmit?.card).toBeNull();
    const handBefore = t.players[2]!.hand.length;
    t = choose(t, 2, ['reveal']);
    expect(t.xmit!.faceUp).toBe(true);
    expect(t.players[2]!.faceUp).toBe(true);
    expect(t.players[2]!.hand.length).toBe(handBefore + 1);
    assertNoLeak(t);
  });

  it('選「不翻開」時不抽牌，情報維持蓋著', () => {
    const { s } = atXmit();
    let t = respond(s, [[2, { t: 'skill', skill: 'c08.b2' }]]);
    const n = t.players[2]!.hand.length;
    t = choose(t, 2, ['keep']);
    expect(t.xmit!.faceUp).toBe(false);
    expect(t.players[2]!.hand.length).toBe(n);
  });

  it('自己的回合、情報已公開、人物已翻開時都不可用', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const open = pick((c) => c.intel.mode === 'open');
    const own = start({ ruleset: 'brisk', n: 4, chars: [null, null, 'c08', null], first: 2, hands: [[], [], [x], []], deckTop: [pick(filler), pick(filler)] });
    let t = act(own, 2, { t: 'end' });
    t = act(t, 2, { t: 'transmit', card: x, dir: 'cw' });
    expect(hasSkill(t, 2, 'c08.b2')).toBe(false);
    const { s } = atXmit();
    const faceUp = structuredClone(s);
    faceUp.xmit!.faceUp = true;
    expect(hasSkill(faceUp, 2, 'c08.b2')).toBe(false);
    const flipped = structuredClone(s);
    flipped.players[2]!.faceUp = true;
    expect(hasSkill(flipped, 2, 'c08.b2')).toBe(false);
    void open;
  });
});

describe('c11.b2 情報傳到面前時交給他人（輕快，顯）', () => {
  function atReceive() {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: [null, 'c11', null, null],
      hands: [[x], [], [], []],
      deckTop: [pick(filler), pick(filler)],
    });
    return { s: passWindows(beginTransmit(s, x)), x };
  }

  it('公開情報並交給另一人，對方不能拒收', () => {
    const { s, x } = atReceive();
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1 });
    expect(hasSkill(s, 1, 'c11.b2')).toBe(true);
    let t = act(s, 1, { t: 'skill', skill: 'c11.b2', targets: [2] });
    expect(t.xmit).toMatchObject({ faceUp: true, candidate: 2 });
    expect(t.xmit!.forcedBy).toEqual([{ seat: 2, by: 1, why: 'skill' }]);
    expect(t.decision).toMatchObject({ k: 'receive', seat: 2, canReject: false });
    expect(t.players[1]!.faceUp).toBe(true);
    t = passAll(act(t, 2, { t: 'accept' }));
    expect(t.players[2]!.area.map((e) => e.card)).toEqual([x]);
    assertNoLeak(t);
  });

  it('自己的回合、候選者不是自己時都不可用', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const own = start({ ruleset: 'brisk', n: 4, chars: [null, 'c11', null, null], first: 1, hands: [[], [x], [], []], deckTop: [pick(filler), pick(filler)] });
    let t = act(own, 1, { t: 'end' });
    t = act(t, 1, { t: 'transmit', card: x, dir: 'cw' });
    t = passWindows(t);
    expect(t.decision).toMatchObject({ k: 'receive', seat: 2 });
    expect(hasSkill(t, 1, 'c11.b2')).toBe(false);
    const { s } = atReceive();
    expect(hasSkill(s, 2, 'c11.b2')).toBe(false);
  });
});

describe('c13.b2 棄牌重抽與額外傳出（輕快，顯）', () => {
  function atMain() {
    const pick = picker('brisk');
    const a = pick(plain('tide'));
    const b = pick(plain('amber'));
    const c = pick(plain('forgery'));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c13', null, null, null],
      hands: [[a, b, c], [], [], []],
      deckTop: [pick(filler), pick(filler)],
    });
    return { s, a, b, c };
  }

  it('棄 2 張抽 4 張，本回合可再傳一次且方式任選', () => {
    const { s, a, b, c } = atMain();
    const handBefore = s.players[0]!.hand.length;
    expect(hasSkill(s, 0, 'c13.b2')).toBe(true);
    let t = act(s, 0, { t: 'skill', skill: 'c13.b2' });
    t = choose(t, 0, [a]);
    t = choose(t, 0, [b]);
    t = choose(t, 0, []);
    expect(t.decision).toMatchObject({ k: 'main', seat: 0 });
    expect(t.players[0]!.hand.length).toBe(handBefore - 2 + 4);
    expect(t.players[0]!.faceUp).toBe(true);
    expect(t.xmitLeft).toBe(2);
    expect(t.players[0]!.turnFlags).toContain('anyMode');
    // 第一次傳出照原本方式；之後多出一次，且可以任選方式
    t = beginTransmit(t, c);
    t = passWindows(t);
    t = act(t, 1, { t: 'accept' });
    t = passAll(t);
    expect(t.decision).toMatchObject({ k: 'transmit', seat: 0 });
    const next = t.players[0]!.hand.find((x) => cardDef(x).intel.mode !== 'courier' && !cardDef(x).intel.anyMode)!;
    expect(hasLegal(t, 0, { t: 'transmit', card: next, mode: 'courier', target: 2 })).toBe(true);
  });

  it('他人回合不可用', () => {
    const { s } = atMain();
    const other = structuredClone(s);
    other.active = 1;
    expect(hasSkill(other, 0, 'c13.b2')).toBe(false);
  });
});

describe('c14.b2 傳出時宣言（輕快，固定，必須執行）', () => {
  function atDeclare() {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const s = settleSetup(start({
      ruleset: 'brisk',
      n: 4,
      chars: ['c14', null, null, null],
      hands: [[x], [], [], []],
      deckTop: [pick(filler), pick(filler)],
    }));
    return { s, x };
  }

  it('宣言「接收者抽 2 張」：收下時才執行', () => {
    const { s, x } = atDeclare();
    let t = beginTransmit(s, x);
    expect(t.decision).toMatchObject({ k: 'choose', seat: 0, q: { q: 'option' } });
    t = choose(t, 0, ['give']);
    expect(t.players[0]!.turnFlags).toContain('declareGive');
    t = passWindows(t);
    t = act(t, 1, { t: 'reject' });
    t = passWindows(t);
    expect(t.decision).toMatchObject({ k: 'receive', seat: 2 });
    t = passAll(act(t, 2, { t: 'accept' }));
    expect(t.players[2]!.area.map((e) => e.card)).toEqual([x]);
    expect(t.players[2]!.hand.length).toBe(2);
  });

  it('宣言「你抽接收者 1 張手牌」', () => {
    const { s, x } = atDeclare();
    const pick = picker('brisk');
    const y = pick(plain('amber'));
    const t0 = structuredClone(s);
    t0.players[2]!.hand.push(y);
    let t = act(act(t0, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    t = choose(t, 0, ['take']);
    t = passWindows(t);
    t = act(t, 1, { t: 'reject' });
    t = passWindows(t);
    const events: FEvent[] = [];
    t = act(t, 2, { t: 'accept' });
    events.push(...eventsOf(t));
    t = passAll(t, events);
    expect(t.players[0]!.hand).toContain(y);
    expect(t.players[2]!.hand).not.toContain(y);
    expect(events).toContainEqual(expect.objectContaining({ t: 'take', seat: 0, from: 2, card: y }));
  });

  it('只有自己傳出情報時才宣言', () => {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const s = settleSetup(start({
      ruleset: 'brisk',
      n: 4,
      chars: [null, 'c14', null, null],
      hands: [[x], [], [], []],
      deckTop: [pick(filler), pick(filler)],
    }));
    const t = beginTransmit(s, x);
    expect(t.decision).toMatchObject({ k: 'window', point: 'xmit' });
  });
});

describe('c18.b2 洗混手牌與情報（輕快，固定）', () => {
  function atRecv() {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const p1 = pick(plain('amber'));
    const p2 = pick(plain('forgery'));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: [null, null, 'c18', null],
      hands: [[x], [], [p1, p2], []],
      deckTop: [pick(filler), pick(filler)],
    });
    let t = beginTransmit(s, x);
    t = passWindows(t);
    t = act(t, 1, { t: 'accept' });
    return { s: t, x, p1, p2 };
  }

  it('抽 1 張後選 2 張手牌與情報洗混，隨機 1 張成為新情報，其餘到牌庫底', () => {
    const { s, x, p1, p2 } = atRecv();
    expect(hasSkill(s, 2, 'c18.b2')).toBe(true);
    let t = respond(s, [[2, { t: 'skill', skill: 'c18.b2' }]]);
    expect(t.decision).toMatchObject({ k: 'choose', seat: 2, q: { q: 'cards', pickMin: 2, pickMax: 2 } });
    expect(t.players[2]!.hand.length).toBe(3); // 原本 2 張＋抽 1 張
    const picks = [p1, p2].sort();
    // 同一個狀態跑兩次，隨機結果必須相同
    const again = structuredClone(t);
    t = choose(t, 2, picks);
    const two = choose(again, 2, picks);
    expect(t.xmit!.card).toBe(two.xmit!.card);
    expect(t.deck.slice(-2)).toEqual(two.deck.slice(-2));
    const pool = [x, p1, p2];
    expect(pool).toContain(t.xmit!.card);
    expect(t.players[2]!.hand).not.toContain(p1);
    expect(t.players[2]!.hand).not.toContain(p2);
    const rest = pool.filter((c) => c !== t.xmit!.card);
    expect([...t.deck.slice(0, 2)].sort()).toEqual([...rest].sort());
    // 只有洗混的人看得到新的情報
    expect(view(t, seatViewer(2)).xmit?.card).toBe(t.xmit!.card);
    expect(view(t, seatViewer(3)).xmit?.card).toBeNull();
    assertNoLeak(t);
  });

  it('沒有手牌時不可用', () => {
    const { s } = atRecv();
    const empty = structuredClone(s);
    empty.players[2]!.hand = [];
    expect(hasSkill(empty, 2, 'c18.b2')).toBe(false);
  });
});

describe('c22.b1 接收宣告時與牌庫頂互換（輕快，固定）', () => {
  function atRecv() {
    const pick = picker('brisk');
    const x = pick(and(sealedCw, single('tide')));
    const a = pick(plain('amber'));
    const b = pick(plain('forgery'));
    const top = pick(plain('tide'));
    const s = start({
      ruleset: 'brisk',
      n: 4,
      chars: [null, null, 'c22', null],
      hands: [[x], [], [a, b], []],
      deckTop: [pick(filler), pick(filler), top],
    });
    let t = beginTransmit(s, x);
    t = passWindows(t);
    t = act(t, 1, { t: 'accept' });
    return { s: t, x, a, b, top };
  }

  it('棄 1 張手牌，檢視情報與牌庫頂後互換；責任歸屬變成替換者', () => {
    const { s, x, a, b, top } = atRecv();
    expect(s.deck[s.deck.length - 1]).toBe(top);
    expect(hasSkill(s, 2, 'c22.b1')).toBe(true);
    let t = respond(s, [[2, { t: 'skill', skill: 'c22.b1', targets: [1], cards: [a] }]]);
    expect(t.decision).toMatchObject({ k: 'choose', seat: 2, q: { q: 'option' } });
    expect(t.discard).toContain(a);
    expect(view(t, seatViewer(2)).xmit?.card).toBe(x);
    expect(view(t, seatViewer(3)).xmit?.card).toBeNull();
    t = choose(t, 2, ['swap']);
    expect(t.xmit).toMatchObject({ card: top, origin: 2, faceUp: false });
    expect(t.deck[t.deck.length - 1]).toBe(x);
    expect(t.players[2]!.hand).toEqual([b]);
    assertNoLeak(t);
  });

  it('沒有手牌、自己是接收者時不可用', () => {
    const { s } = atRecv();
    const empty = structuredClone(s);
    empty.players[2]!.hand = [];
    expect(hasSkill(empty, 2, 'c22.b1')).toBe(false);
    const own = structuredClone(s);
    own.xmit!.declared = { seat: 2, forced: false };
    expect(hasSkill(own, 2, 'c22.b1')).toBe(false);
  });
});

describe('c04.k1 視為使用攔截（經典，蓋著）', () => {
  function atXmit() {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const ic = pick(effect('intercept'));
    const vd = pick(effect('void'));
    const s = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c04', null], hands: [[x], [], [ic], [vd]], deckTop: [pick(filler), pick(filler)] });
    return { s: beginTransmit(s, x), x };
  }

  it('放上堆疊結算後改傳到自己面前；技能不能被作廢', () => {
    const { s } = atXmit();
    expect(hasSkill(s, 2, 'c04.k1')).toBe(true);
    let t = respond(s, [[2, { t: 'skill', skill: 'c04.k1' }]]);
    expect(t.decision).toMatchObject({ k: 'window', point: 'xmit', actor: 2 });
    expect(t.stack[t.stack.length - 1]).toMatchObject({ src: 'skill', effect: 'asIntercept' });
    expect(hasLegal(t, 3, { t: 'play', card: t.players[3]!.hand[0]! })).toBe(false);
    t = passWindow(t);
    expect(t.xmit).toMatchObject({ diverted: 2, candidate: 2 });
    expect(t.players[2]!.faceUp).toBe(true);
    // 技能結算後重開抵達窗口
    expect(t.decision).toMatchObject({ k: 'window', point: 'arrive', actor: 2 });
  });

  it('自己傳出、自己的回合、已翻開時都不可用', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const own = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c04', null], first: 2, hands: [[], [], [x], []], deckTop: [pick(filler), pick(filler)] });
    let t = act(own, 2, { t: 'end' });
    t = act(t, 2, { t: 'transmit', card: x, dir: 'cw' });
    expect(hasSkill(t, 2, 'c04.k1')).toBe(false);
    const { s } = atXmit();
    expect(hasSkill(s, 0, 'c04.k1')).toBe(false);
    const up = reveal(s, 2);
    expect(hasSkill(up, 2, 'c04.k1')).toBe(false);
  });
});

describe('c04.k2 攔截／換單你面前的情報時反制（經典，翻開）', () => {
  function atCounter(ownerSeat: number, faceUp = true) {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const ic = pick(effect('intercept'));
    const victim = pick(and(single('amber')));
    let s = start({
      ruleset: 'classic',
      n: 4,
      chars: ['c04', null, null, null],
      hands: [[x], [], [ic], []],
      areas: [[], [], [{ card: victim }], []],
      deckTop: [pick(filler), pick(filler)],
    });
    if (faceUp) s = reveal(s, 0);
    s = beginTransmit(s, x);
    if (ownerSeat !== 0) s = (() => {
      // 把技能擁有者換到別的座位（直接改人物，測試接縫）
      const t = structuredClone(s);
      t.players[0]!.character = null;
      t.players[ownerSeat]!.character = 'c04';
      t.players[ownerSeat]!.faceUp = faceUp;
      t.players[ownerSeat]!.charPublic = faceUp;
      return t;
    })();
    return { s, ic, victim };
  }

  it('他人攔截你面前的情報：抽 1 張並焚毀他一張情報', () => {
    const { s, ic, victim } = atCounter(0);
    const handBefore = s.players[0]!.hand.length;
    let t = respond(s, [[2, { t: 'play', card: ic }]]);
    expect(t.decision).toMatchObject({ k: 'offer' });
    const offer = t.decision;
    expect(offer?.k === 'offer' && offer.seats).toContain(0);
    t = offerAll(t, [[0, { t: 'skill', skill: 'c04.k2' }]]);
    expect(t.decision).toMatchObject({ k: 'choose', seat: 0 });
    t = choose(t, 0, [victim]);
    expect(t.players[2]!.area).toHaveLength(0);
    expect(t.discard).toContain(victim);
    expect(t.players[0]!.hand.length).toBe(handBefore + 1);
  });

  it('情報不在你面前、人物蓋著時沒有合法指令', () => {
    const { s, ic } = atCounter(3);
    const t = respond(s, [[2, { t: 'play', card: ic }]]);
    expect(hasSkill(t, 3, 'c04.k2')).toBe(false);
    const covered = atCounter(0, false);
    const u = respond(covered.s, [[2, { t: 'play', card: covered.ic }]]);
    expect(hasSkill(u, 0, 'c04.k2')).toBe(false);
  });
});

describe('c04.k3 攔截收下後從棄牌堆取不同色的牌（經典，限定）', () => {
  function atReceived() {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const ic = pick(effect('intercept'));
    const disc = pick(and(single('amber')));
    let s = start({
      ruleset: 'classic',
      n: 4,
      chars: [null, null, 'c04', null],
      hands: [[x], [], [ic], []],
      discard: [disc],
      deckTop: [pick(filler), pick(filler)],
    });
    s = reveal(s, 2);
    s = beginTransmit(s, x);
    s = respond(s, [[2, { t: 'play', card: ic }]]);
    s = passWindows(s); // 攔截結算 → 抵達 2
    s = act(s, 2, { t: 'accept' });
    s = passAll(s); // 收下 → received 觸發的詢問窗口
    return { s, x, disc };
  }

  it('收下後選一張不同色的棄牌當自己的情報（不算收下）', () => {
    const { s, x, disc } = atReceived();
    expect(s.decision).toMatchObject({ k: 'offer' });
    const offer = s.decision;
    expect(offer?.k === 'offer' && offer.seats).toContain(2);
    let t = offerAll(s, [[2, { t: 'skill', skill: 'c04.k3' }]]);
    expect(t.decision).toMatchObject({ k: 'choose', seat: 2 });
    t = choose(t, 2, [disc]);
    expect(t.players[2]!.area.map((e) => e.card)).toEqual([x, disc]);
    expect(t.players[2]!.area[1]).toMatchObject({ via: 'place' });
    expect(t.players[2]!.gameUses).toContain('c04.k3');
    expect(t.discard).not.toContain(disc);
  });

  it('沒有攔截就收下時不觸發', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    let s = start({
      ruleset: 'classic',
      n: 4,
      chars: [null, null, 'c04', null],
      hands: [[x], [], [], []],
      discard: [pick(and(single('amber')))],
      deckTop: [pick(filler), pick(filler)],
    });
    s = reveal(s, 2);
    s = beginTransmit(s, x);
    s = passWindows(s);
    // 1 號先收到；拒收後才輪到 2 號
    s = act(s, 1, { t: 'reject' });
    s = passWindows(s);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 2 });
    const events: FEvent[] = [];
    s = act(s, 2, { t: 'accept' });
    events.push(...eventsOf(s));
    s = passAll(s, events);
    expect(events.some((e) => e.t === 'trigger' && e.skill === 'c04.k3')).toBe(false);
  });
});

describe('c08.k1 傳遞時檢視並抽牌（經典，蓋著）', () => {
  function atXmit(faceUpCard = false) {
    const pick = picker('classic');
    const x = pick(faceUpCard ? (c) => c.intel.mode === 'open' && c.intel.classes.length === 1 : and(sealedCw, single('tide')));
    const s = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c08', null], hands: [[x], [], [], []], deckTop: [pick(filler), pick(filler)] });
    return { s: beginTransmit(s, x), x };
  }

  it('檢視傳遞中的暗傳並抽 1 張；只有檢視者知道', () => {
    const { s, x } = atXmit();
    expect(hasSkill(s, 2, 'c08.k1')).toBe(true);
    let t = respond(s, [[2, { t: 'skill', skill: 'c08.k1' }]]);
    expect(t.decision).toMatchObject({ k: 'window', point: 'xmit', actor: 2 });
    t = passWindows(t);
    expect(t.players[2]!.faceUp).toBe(true);
    expect(t.xmit!.faceUp).toBe(false);
    expect(view(t, seatViewer(2)).xmit?.card).toBe(x);
    expect(view(t, seatViewer(3)).xmit?.card).toBeNull();
    assertNoLeak(t);
  });

  it('已公開的情報、人物已翻開時不可用', () => {
    const { s } = atXmit(true);
    expect(hasSkill(s, 2, 'c08.k1')).toBe(false);
    const sealed = atXmit();
    const up = reveal(sealed.s, 2);
    expect(hasSkill(up, 2, 'c08.k1')).toBe(false);
  });
});

describe('c08.k3 本回合傳出的情報不受牌影響（經典，限定）', () => {
  function atShield() {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const ic = pick(effect('intercept'));
    const sw = pick(effect('swap'));
    const s = start({
      ruleset: 'classic',
      n: 4,
      chars: ['c08', 'c04', null, null],
      hands: [[x], [ic], [sw], []],
      deckTop: [pick(filler), pick(filler)],
    });
    return { s, x, ic, sw };
  }

  it('攔截與換單不能使用；技能仍然有效', () => {
    const { s, x, ic, sw } = atShield();
    let t = act(s, 0, { t: 'reveal' });
    expect(hasSkill(t, 0, 'c08.k3')).toBe(true);
    t = act(t, 0, { t: 'skill', skill: 'c08.k3' });
    expect(t.players[0]!.turnFlags).toContain('shieldXmit');
    t = beginTransmit(t, x);
    expect(hasLegal(t, 1, { t: 'play', card: ic })).toBe(false);
    expect(hasLegal(t, 2, { t: 'play', card: sw })).toBe(false);
    // 技能（c04.k1）仍然有效
    expect(hasSkill(t, 1, 'c04.k1')).toBe(true);
  });

  it('沒有發動時攔截照常可用；限定技不能再用', () => {
    const { s, x, ic } = atShield();
    let t = beginTransmit(s, x);
    expect(hasLegal(t, 1, { t: 'play', card: ic })).toBe(true);
    t = act(s, 0, { t: 'reveal' });
    t = act(t, 0, { t: 'skill', skill: 'c08.k3' });
    expect(hasSkill(t, 0, 'c08.k3')).toBe(false);
  });
});

describe('c09.k2 偽報當專遞並鎖定目標（經典，限定）', () => {
  function atMain() {
    const pick = picker('classic');
    const fg = pick((c) => c.intel.classes.includes('forgery'));
    const other = pick(plain('tide'));
    const s = start({ ruleset: 'classic', n: 4, chars: ['c09', null, null, null], hands: [[fg, other], [], [], []], deckTop: [pick(filler), pick(filler)] });
    return { s, fg, other };
  }

  it('把手中偽報當專遞傳出，目標視為被急件鎖定；不進入一般傳遞階段', () => {
    const { s, fg } = atMain();
    let t = act(s, 0, { t: 'reveal' });
    expect(hasSkill(t, 0, 'c09.k2')).toBe(true);
    t = act(t, 0, { t: 'skill', skill: 'c09.k2' });
    t = choose(t, 0, [fg]);
    t = choose(t, 0, [2]);
    expect(t.xmit).toMatchObject({ card: fg, mode: 'courier', target: 2, must: [2] });
    expect(t.xmitLeft).toBe(0);
    t = passWindows(t);
    expect(t.decision).toMatchObject({ k: 'receive', seat: 2, canReject: false });
    t = passAll(act(t, 2, { t: 'accept' }));
    expect(t.players[2]!.area.map((e) => e.card)).toEqual([fg]);
    expect(t.decision).toMatchObject({ k: 'main', seat: 0 });
  });

  it('手中沒有偽報、或已有傳遞中的情報時不可用', () => {
    const { s, fg } = atMain();
    const noForgery = structuredClone(s);
    noForgery.players[0]!.hand = [noForgery.players[0]!.hand.find((x) => x !== fg)!];
    expect(hasSkill(noForgery, 0, 'c09.k2')).toBe(false);
    const midXmit = structuredClone(s);
    midXmit.xmit = {
      id: 99, sender: 1, origin: 1, card: fg, mode: 'sealed', dir: 'cw', target: null, faceUp: false,
      candidate: null, pos: 1, delivered: false, returned: false, must: [], skip: [], forcedBy: [], declared: null,
      diverted: null, resumeAt: null, immune: [], nth: 1,
    };
    expect(hasSkill(midXmit, 0, 'c09.k2')).toBe(false);
  });
});

describe('c11.k3 偽報當專遞使用（經典，限定）', () => {
  function atMain() {
    const pick = picker('classic');
    const fg = pick((c) => c.intel.classes.includes('forgery') && c.intel.mode !== 'courier' && c.intel.classes.length === 1);
    const raw = start({ ruleset: 'classic', n: 4, chars: ['c11', null, null, null], hands: [[fg], [], [], []], deckTop: [pick(filler), pick(filler)] });
    // 批次 A 的 c11.k1 會在回合開始開詢問窗口：先略過
    const s = offerAll(raw, []);
    return { s, fg };
  }

  it('發動後本回合手牌中的偽報可選專遞', () => {
    const { s, fg } = atMain();
    const before = act(s, 0, { t: 'end' });
    expect(hasLegal(before, 0, { t: 'transmit', card: fg, mode: 'courier', target: 2 })).toBe(false);
    let t = act(s, 0, { t: 'skill', skill: 'c11.k3' });
    t = act(t, 0, { t: 'end' });
    expect(hasLegal(t, 0, { t: 'transmit', card: fg, mode: 'courier', target: 2 })).toBe(true);
    t = act(t, 0, { t: 'transmit', card: fg, mode: 'courier', target: 2 });
    expect(t.xmit).toMatchObject({ mode: 'courier', target: 2, card: fg });
  });

  it('他人回合、用過之後都不可用', () => {
    const { s } = atMain();
    const other = structuredClone(s);
    other.active = 1;
    expect(hasSkill(other, 0, 'c11.k3')).toBe(false);
    const usedUp = structuredClone(s);
    usedUp.players[0]!.gameUses.push('c11.k3');
    expect(hasSkill(usedUp, 0, 'c11.k3')).toBe(false);
  });
});

describe('c22.k2 與牌庫頂互換（經典，翻開時）', () => {
  function atArrive() {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const top = pick(and(single('amber')));
    let s = start({ ruleset: 'classic', n: 4, chars: [null, 'c22', null, null], hands: [[x]], deckTop: [pick(filler), pick(filler), top] });
    // 這組測試只驗證基本的偷龍轉鳳；把限定強化標成已用
    s.players[1]!.gameUses.push('c22.k3');
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = respond(s, []); // 傳出宣告的回應窗口
    return { s, x, top };
  }

  it('抵達自己面前時才可用；其他座位與其他時機不可用', () => {
    const { s } = atArrive();
    expect(s.decision).toMatchObject({ k: 'window', point: 'arrive', actor: 1 });
    expect(hasSkill(s, 1, 'c22.k2')).toBe(true);
    for (const seat of [0, 2, 3]) expect(hasSkill(s, seat, 'c22.k2')).toBe(false);
  });

  it('發動：傳遞中的情報換成牌庫頂，保持蓋著；原情報進牌庫頂；責任歸屬是換單者；窗口重開、不能再用', () => {
    const { s: s0, x, top } = atArrive();
    const deckTop = s0.deck[s0.deck.length - 1]!;
    let s = respond(s0, [[1, { t: 'skill', skill: 'c22.k2' }]]);
    // 不可回應：直接結算，之後重開抵達窗口
    expect(s.decision).toMatchObject({ k: 'window', point: 'arrive' });
    expect(s.xmit).toMatchObject({ card: deckTop, origin: 1, sender: 0, faceUp: false });
    expect(s.deck[s.deck.length - 1]).toBe(x);
    expect(hasSkill(s, 1, 'c22.k2')).toBe(false);
    expect(deckTop).toBe(top);
    // 只有換單者看得到換上的牌
    expect(view(s, seatViewer(1)).xmit?.card).toBe(deckTop);
    expect(view(s, seatViewer(0)).xmit?.card).toBeNull();
    assertNoLeak(s);
    // 之後仍可收下或拒收，收下的是換上的牌，責任歸屬 origin=1
    s = passAll(s);
    expect(s.decision).toMatchObject({ k: 'receive', seat: 1, canReject: true });
    s = passAll(act(s, 1, { t: 'accept' }));
    expect(s.players[1]!.area).toMatchObject([{ card: deckTop, origin: 1, sender: 0 }]);
  });

  it('人物蓋著時不可用', () => {
    const { s } = atArrive();
    const t = structuredClone(s);
    t.players[1]!.faceUp = false;
    expect(hasSkill(t, 1, 'c22.k2')).toBe(false);
  });
});

describe('c22.k3 先看牌庫頂 5 張再選 1 張換（經典，限定）', () => {
  it('使用偷龍轉鳳時檢視 5 張並選 1 張；消耗限定技，其餘放回牌庫頂', () => {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const top = [pick(and(single('amber'))), pick(and(single('tide'))), pick(and(single('forgery'))), pick(and(single('amber'))), pick(and(single('tide')))];
    let s = start({
      ruleset: 'classic',
      n: 4,
      chars: [null, 'c22', null, null],
      hands: [[x]],
      deckTop: [pick(filler), pick(filler), ...top],
    });
    s = act(act(s, 0, { t: 'end' }), 0, { t: 'transmit', card: x, dir: 'cw' });
    s = respond(s, []);
    expect(s.decision).toMatchObject({ k: 'window', point: 'arrive' });
    expect(hasSkill(s, 1, 'c22.k2')).toBe(true);
    const chosen = top[2]!;
    let t = respond(s, [[1, { t: 'skill', skill: 'c22.k2' }]]);
    expect(t.decision).toMatchObject({ k: 'choose', seat: 1, q: { q: 'cards', pickMin: 1, pickMax: 1 } });
    const deep = t.decision;
    expect(deep?.k === 'choose' && deep.q.q === 'cards' ? deep.q.options : []).toEqual(expect.arrayContaining(top));
    expect(t.players[1]!.gameUses).toContain('c22.k3');
    t = choose(t, 1, [chosen]);
    expect(t.xmit).toMatchObject({ card: chosen, origin: 1, faceUp: false });
    expect(t.deck[t.deck.length - 1]).toBe(x);
    expect(t.deck).not.toContain(chosen);
    expect(view(t, seatViewer(1)).xmit?.card).toBe(chosen);
    expect(view(t, seatViewer(0)).xmit?.card).toBeNull();
    assertNoLeak(t);
  });
});

describe('c23.k1 棄牌翻開暗傳（經典，翻開時）', () => {
  function atXmit(faceUpCard = false) {
    const pick = picker('classic');
    const x = pick(faceUpCard ? (c) => c.intel.mode === 'open' : and(sealedCw, single('forgery')));
    const hc = pick(plain('tide'));
    const s = start({
      ruleset: 'classic',
      n: 4,
      chars: [null, null, 'c23', null],
      hands: [[x], [], [hc], []],
      deckTop: [pick(filler), pick(filler)],
    });
    return { s: beginTransmit(s, x), x, hc };
  }

  it('棄 1 張手牌翻開暗傳；是偽報就抽 2 張', () => {
    const { s, x, hc } = atXmit();
    expect(hasSkill(s, 2, 'c23.k1')).toBe(true);
    let t = respond(s, [[2, { t: 'skill', skill: 'c23.k1', cards: [hc] }]]);
    expect(t.xmit!.faceUp).toBe(true);
    expect(view(t, seatViewer(3)).xmit?.card).toBe(x);
    expect(t.discard).toContain(hc);
    expect(t.players[2]!.hand.length).toBe(2);
    assertNoLeak(t);
  });

  it('已公開的情報、沒有手牌時不可用', () => {
    const { s } = atXmit(true);
    expect(hasSkill(s, 2, 'c23.k1')).toBe(false);
    const sealed = atXmit();
    const empty = structuredClone(sealed.s);
    empty.players[2]!.hand = [];
    expect(hasSkill(empty, 2, 'c23.k1')).toBe(false);
  });
});

describe('c24.k1 蓋起並視為封鎖（經典，翻開時）', () => {
  function atXmit() {
    const pick = picker('classic');
    const x = pick(and(sealedCw, single('tide')));
    const s = start({ ruleset: 'classic', n: 4, chars: [null, null, 'c24', null], hands: [[x], [], [], []], deckTop: [pick(filler), pick(filler)] });
    return { s: beginTransmit(s, x), x };
  }

  it('指定一人被封鎖，蓋起人物；技能直接結算不進堆疊', () => {
    const { s } = atXmit();
    expect(hasSkill(s, 2, 'c24.k1')).toBe(true);
    let t = respond(s, [[2, { t: 'skill', skill: 'c24.k1', targets: [1] }]]);
    expect(t.xmit!.skip).toContain(1);
    expect(t.players[2]!.faceUp).toBe(false);
    expect(t.players[2]!.charPublic).toBe(true);
    expect(t.stack).toHaveLength(0);
    expect(t.decision).toMatchObject({ k: 'window', point: 'xmit' });
    t = passWindows(t);
    expect(t.decision).toMatchObject({ k: 'receive', seat: 2 });
  });

  it('不能指定傳出者；沒有傳遞、人物蓋著時不可用', () => {
    const { s } = atXmit();
    expect(hasLegal(s, 2, { t: 'skill', skill: 'c24.k1', targets: [0] })).toBe(false);
    const noXmit = structuredClone(s);
    noXmit.xmit = null;
    expect(hasSkill(noXmit, 2, 'c24.k1')).toBe(false);
    const covered = structuredClone(s);
    covered.players[2]!.faceUp = false;
    expect(hasSkill(covered, 2, 'c24.k1')).toBe(false);
  });
});
